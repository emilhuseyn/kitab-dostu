import { createHash } from "node:crypto";
import { explain, ExplainError, MAX_IMAGE_BYTES, type ExplainRequest } from "./explain.js";
import { RateLimiter } from "./limit.js";
import { speak, SpeakError, MAX_SPEAK_CHARS } from "./speak.js";

const limiter = new RateLimiter();
const speakLimiter = new RateLimiter({ perMinute: 10, perDay: 80, globalPerDay: 800 });
const speakCache = new Map<string, { mimeType: string; data: string }>(); // per instance, text hash -> audio
const SPEAK_CACHE_MAX = 60;

export function textKey(text: string): string {
  return createHash("sha1").update(text.trim(), "utf8").digest("hex");
}

export async function handleSpeak(
  method: string,
  ip: string,
  rawBody: string,
  env: { GEMINI_API_KEY?: string },
  fetchImpl: typeof fetch = fetch,
): Promise<{ status: number; body: unknown }> {
  if (method !== "POST") return { status: 405, body: { error: "POST lazımdır." } };
  if (!env.GEMINI_API_KEY) return { status: 503, body: { error: "Səs hələ qurulmayıb." } };
  if (rawBody.length > MAX_SPEAK_CHARS * 4 + 256) return { status: 413, body: { error: "Sorğu çox böyükdür." } };
  let text = "";
  try {
    text = String(JSON.parse(rawBody).text ?? "");
  } catch {
    return { status: 400, body: { error: "Sorğu oxunmadı." } };
  }
  const key = textKey(text);
  const hit = speakCache.get(key);
  if (hit) return { status: 200, body: hit };
  const gate = speakLimiter.check(ip || "unknown");
  if (!gate.ok) return { status: 429, body: { error: "Səs limiti bitdi. Bir az sonra yenə yoxla." } };
  try {
    const audio = await speak(text, env.GEMINI_API_KEY, fetchImpl);
    if (speakCache.size >= SPEAK_CACHE_MAX) speakCache.delete(speakCache.keys().next().value as string);
    speakCache.set(key, audio);
    return { status: 200, body: audio };
  } catch (e) {
    if (e instanceof SpeakError) return { status: e.status, body: { error: e.userMessage } };
    return { status: 500, body: { error: "Gözlənilməz xəta." } };
  }
}
const MAX_BODY = Math.ceil(MAX_IMAGE_BYTES * 1.4) + 8192;

// Framework-free core used by the Vercel function and the Vite dev server. The request body is never logged.
export async function handleExplain(
  method: string,
  ip: string,
  rawBody: string,
  env: { GEMINI_API_KEY?: string; GEMINI_MODEL?: string },
): Promise<{ status: number; body: unknown }> {
  if (method !== "POST") return { status: 405, body: { error: "POST lazımdır." } };
  if (!env.GEMINI_API_KEY) return { status: 503, body: { error: "Köməkçi hələ qurulmayıb." } };
  if (rawBody.length > MAX_BODY) return { status: 413, body: { error: "Sorğu çox böyükdür." } };
  const gate = limiter.check(ip || "unknown");
  if (!gate.ok) {
    const msg = gate.reason === "minute" ? "Bir dəqiqə gözlə, sonra yenə yoxla." : "Bugünkü limit bitdi. Nümunə səhifələrə bax və ya sabah yoxla.";
    return { status: 429, body: { error: msg } };
  }
  let req: ExplainRequest;
  try {
    req = JSON.parse(rawBody);
  } catch {
    return { status: 400, body: { error: "Sorğu oxunmadı." } };
  }
  try {
    return { status: 200, body: await explain(req, env.GEMINI_API_KEY, env.GEMINI_MODEL || undefined) };
  } catch (e) {
    if (e instanceof ExplainError) return { status: e.status, body: { error: e.userMessage, ...(e.code ? { code: e.code } : {}) } };
    return { status: 500, body: { error: "Gözlənilməz xəta. Yenə yoxla." } };
  }
}
