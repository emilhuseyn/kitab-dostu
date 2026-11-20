import { describe, expect, it } from "vitest";
import { explain, ExplainError } from "../src/server/explain.ts";
import { RateLimiter } from "../src/server/limit.ts";
import { handleExplain } from "../src/server/handler.ts";

const TEXT = "Günəş dənizlərin və çayların suyunu qızdırır, su buxarlanır və havaya qalxır.";

function geminiReply(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }), { status });
}

function fakeFetch(...replies: Response[]): typeof fetch & { calls: unknown[] } {
  const calls: unknown[] = [];
  const f = (async (_url: string, init: RequestInit) => {
    calls.push(JSON.parse(String(init.body)));
    return replies.shift() ?? new Response("{}", { status: 500 });
  }) as unknown as typeof fetch & { calls: unknown[] };
  f.calls = calls;
  return f;
}

const MODEL_OUT = {
  text: TEXT,
  readable: true,
  summary: "Günəş suyu qızdırır.",
  glossary: [
    { word: "buxarlanır", meaning: "qaza çevrilir", example: "Çaydan buxar çıxır." },
    { word: "kondensasiya", meaning: "m", example: "e" },
  ],
  questions: [{ q: "Suyu nə qızdırır?", options: ["Ay", "Günəş", "Külək", "Qar"], answer: 1, why: "w", evidence: "Günəş dənizlərin və çayların suyunu qızdırır" }],
};

describe("explain", () => {
  it("grounds the model output and applies the review pass", async () => {
    const f = fakeFetch(
      geminiReply(MODEL_OUT),
      geminiReply({ items: [{ word: "buxarlanır", correct: true, meaning: "qaza çevrilir", example: "Qaynayan çaydan buxar qalxır." }] }),
    );
    const r = await explain({ grade: "3-4", text: TEXT }, "k", "m", f);
    expect(r.result.glossary).toEqual([{ word: "buxarlanır", meaning: "qaza çevrilir", example: "Qaynayan çaydan buxar qalxır." }]);
    expect(r.report.droppedWords).toEqual(["kondensasiya"]);
    expect(r.result.questions).toHaveLength(1);
    expect(r.result.text).toBe(TEXT);
    expect(f.calls).toHaveLength(2);
  });

  it("drops a card the reviewer cannot fix, keeps cards if the review fails", async () => {
    const bad = await explain(
      { grade: "3-4", text: TEXT },
      "k",
      "m",
      fakeFetch(geminiReply(MODEL_OUT), geminiReply({ items: [{ word: "buxarlanır", correct: false, meaning: "", example: "" }] })),
    );
    expect(bad.result.glossary).toEqual([]);
    const down = await explain({ grade: "3-4", text: TEXT }, "k", "m", fakeFetch(geminiReply(MODEL_OUT), new Response("x", { status: 500 })));
    expect(down.result.glossary.map((g) => g.word)).toEqual(["buxarlanır"]);
  });

  it("uses the pasted text, not the model's copy, as the page", async () => {
    const r = await explain(
      { grade: "1-2", text: TEXT },
      "k",
      "m",
      fakeFetch(geminiReply({ ...MODEL_OUT, text: "Günəş gecə də parlayır." }), geminiReply({ items: [] })),
    );
    expect(r.result.text).toBe(TEXT);
  });

  it("rejects bad input before calling the model", async () => {
    const f = fakeFetch();
    await expect(explain({ grade: "9-9" as never, text: TEXT }, "k", "m", f)).rejects.toBeInstanceOf(ExplainError);
    await expect(explain({ grade: "3-4" }, "k", "m", f)).rejects.toMatchObject({ status: 400 });
    await expect(explain({ grade: "3-4", text: "a".repeat(4001) }, "k", "m", f)).rejects.toMatchObject({ status: 413 });
    await expect(explain({ grade: "3-4", image: { mimeType: "image/gif", data: "AA" } }, "k", "m", f)).rejects.toMatchObject({ status: 415 });
    expect(f.calls).toHaveLength(0);
  });

  it("maps unreadable photos, safety blocks and quota errors to friendly messages", async () => {
    await expect(
      explain({ grade: "3-4", image: { mimeType: "image/jpeg", data: "AA" } }, "k", "m", fakeFetch(geminiReply({ ...MODEL_OUT, readable: false }))),
    ).rejects.toMatchObject({ status: 422 });
    const blocked = new Response(JSON.stringify({ promptFeedback: { blockReason: "SAFETY" } }), { status: 200 });
    await expect(explain({ grade: "3-4", text: TEXT }, "k", "m", fakeFetch(blocked))).rejects.toMatchObject({ status: 422 });
    await expect(explain({ grade: "3-4", text: TEXT }, "k", "m", fakeFetch(new Response("{}", { status: 429 })))).rejects.toMatchObject({ status: 429 });
  });

  it("hands a busy model over to the fallback, but not a bad request", async () => {
    const busy = new Response(JSON.stringify({ error: { status: "UNAVAILABLE", message: "high demand" } }), { status: 503 });
    const f = fakeFetch(busy, geminiReply(MODEL_OUT), geminiReply({ items: [] }));
    const r = await explain({ grade: "3-4", text: TEXT }, "k", "gemini-3.5-flash-lite", f);
    expect(r.model).toBe("gemini-3.1-flash-lite");
    expect(f.calls).toHaveLength(3);

    const bad = new Response(JSON.stringify({ error: { status: "INVALID_ARGUMENT" } }), { status: 400 });
    const g = fakeFetch(bad);
    await expect(explain({ grade: "3-4", text: TEXT }, "k", "gemini-3.5-flash-lite", g)).rejects.toMatchObject({ status: 502, code: "400 INVALID_ARGUMENT" });
    expect(g.calls).toHaveLength(1);
  });

  it("sends the strictest safety settings", async () => {
    const f = fakeFetch(geminiReply(MODEL_OUT), geminiReply({ items: [] }));
    await explain({ grade: "3-4", text: TEXT }, "k", "m", f);
    const body = f.calls[0] as { safetySettings: { threshold: string }[] };
    expect(body.safetySettings).toHaveLength(4);
    expect(body.safetySettings.every((s) => s.threshold === "BLOCK_LOW_AND_ABOVE")).toBe(true);
  });
});

describe("RateLimiter", () => {
  it("limits per minute, per day and globally, and resets each day", () => {
    let t = Date.UTC(2026, 10, 20, 10, 0, 0);
    const rl = new RateLimiter({ perMinute: 2, perDay: 3, globalPerDay: 4 }, () => t);
    expect(rl.check("a")).toEqual({ ok: true });
    expect(rl.check("a")).toEqual({ ok: true });
    expect(rl.check("a")).toEqual({ ok: false, reason: "minute" });
    t += 61_000;
    expect(rl.check("a")).toEqual({ ok: true });
    t += 61_000;
    expect(rl.check("a")).toEqual({ ok: false, reason: "day" });
    expect(rl.check("b")).toEqual({ ok: true });
    expect(rl.check("c")).toEqual({ ok: false, reason: "global" });
    t += 86_400_000;
    expect(rl.check("a")).toEqual({ ok: true });
  });
});

describe("handleExplain", () => {
  it("refuses without a key, wrong method or a huge body", async () => {
    expect((await handleExplain("POST", "ip", "{}", {})).status).toBe(503);
    expect((await handleExplain("GET", "ip", "{}", { GEMINI_API_KEY: "k" })).status).toBe(405);
    expect((await handleExplain("POST", "ip", "x".repeat(6_000_000), { GEMINI_API_KEY: "k" })).status).toBe(413);
    expect((await handleExplain("POST", "ip2", "not json", { GEMINI_API_KEY: "k" })).status).toBe(400);
  });
});

import { speak, SpeakError, wavFromPcm } from "../src/server/speak.js";
import { handleSpeak, textKey } from "../src/server/handler.js";

function audioReply(b64: string, status = 200): Response {
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: b64 } }] } }] }), { status });
}
const WAV_B64 = wavFromPcm(Buffer.alloc(480), 24_000).toString("base64");

describe("speak", () => {
  it("sends only the text, and falls back to the second model when the first is out of quota", async () => {
    const f = fakeFetch(new Response("{}", { status: 429 }), audioReply(WAV_B64));
    const r = await speak("  Su dövranı.  ", "k", f);
    expect(r.mimeType).toBe("audio/wav");
    expect(f.calls).toHaveLength(2);
    expect((f.calls[0] as { contents: { parts: { text: string }[] }[] }).contents[0].parts[0].text).toBe("Su dövranı.");
  });

  it("wraps raw PCM in a WAV header", async () => {
    const r = await speak("Salam", "k", fakeFetch(audioReply(Buffer.alloc(100).toString("base64"))));
    expect(Buffer.from(r.data, "base64").subarray(0, 4).toString("ascii")).toBe("RIFF");
  });

  it("refuses empty or long text and reports an exhausted quota", async () => {
    await expect(speak(" ", "k", fakeFetch())).rejects.toMatchObject({ status: 400 });
    await expect(speak("a".repeat(701), "k", fakeFetch())).rejects.toMatchObject({ status: 413 });
    await expect(speak("Salam", "k", fakeFetch(new Response("{}", { status: 429 }), new Response("{}", { status: 429 })))).rejects.toBeInstanceOf(SpeakError);
  });
});

describe("handleSpeak", () => {
  it("serves a repeated text from the cache without a second model call", async () => {
    const f = fakeFetch(audioReply(WAV_B64));
    const body = JSON.stringify({ text: "Bu mətn yalnız keş testi üçündür." });
    expect((await handleSpeak("POST", "t1", body, { GEMINI_API_KEY: "k" }, f)).status).toBe(200);
    expect((await handleSpeak("POST", "t1", body, { GEMINI_API_KEY: "k" }, f)).status).toBe(200);
    expect(f.calls).toHaveLength(1);
  });

  it("hashes text the same way as the browser (SHA-1 of the trimmed UTF-8 text)", () => {
    expect(textKey("  ə  ")).toBe(textKey("ə"));
    expect(textKey("ə")).toMatch(/^[0-9a-f]{40}$/);
  });
});
