import { ground, type Explanation, type Grade, type GroundingReport } from "../grounding.js";

export const DEFAULT_MODEL = "gemini-3.5-flash-lite";
export const FALLBACK_MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];
const BUDGET_MS = 24_000; // the Vercel function allows 30 s
const ATTEMPT_MS = 12_000;
export const MAX_TEXT_CHARS = 4000;
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

export interface ExplainRequest {
  grade: Grade;
  text?: string;
  image?: { mimeType: string; data: string }; // base64, no data: prefix
}

export interface ExplainResponse {
  result: Explanation;
  report: GroundingReport;
  model: string;
}

export class ExplainError extends Error {
  status: number;
  userMessage: string;
  code?: string; // upstream status for diagnosis, e.g. "403 PERMISSION_DENIED"; never the request or the key
  constructor(status: number, userMessage: string) {
    super(userMessage);
    this.status = status;
    this.userMessage = userMessage;
  }
}

const GRADES: Record<Grade, string> = {
  "1-2": "1-2-ci sinif şagirdi (7-8 yaş). Çox qısa cümlələr, ən sadə sözlər.",
  "3-4": "3-4-cü sinif şagirdi (9-10 yaş). Qısa cümlələr, sadə sözlər.",
  "5-6": "5-6-cı sinif şagirdi (11-12 yaş). Aydın cümlələr, lazım olanda termin, amma izahı ilə.",
};

const SCHEMA = {
  type: "OBJECT",
  properties: {
    text: { type: "STRING" },
    readable: { type: "BOOLEAN" },
    summary: { type: "STRING" },
    glossary: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { word: { type: "STRING" }, meaning: { type: "STRING" }, example: { type: "STRING" } },
        required: ["word", "meaning", "example"],
      },
    },
    questions: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          q: { type: "STRING" },
          options: { type: "ARRAY", items: { type: "STRING" } },
          answer: { type: "INTEGER" },
          why: { type: "STRING" },
          evidence: { type: "STRING" },
        },
        required: ["q", "options", "answer", "why", "evidence"],
      },
    },
  },
  required: ["text", "readable", "summary", "glossary", "questions"],
};

export function buildPrompt(grade: Grade, hasImage: boolean): string {
  return [
    "Sən uşaqlar üçün mehriban oxu köməkçisisən. Oxucu: " + GRADES[grade],
    hasImage
      ? "Şəkildə dərslik səhifəsi var. 'text' sahəsinə səhifədəki əsas mətni olduğu kimi, hərfbəhərf köçür (başlıq daxil, səhifə nömrəsi və şəkil altı yazılar xaric). Oxuna bilən Azərbaycan dilində mətn yoxdursa readable=false qaytar və qalan sahələri boş burax."
      : "Mətn aşağıdadır. 'text' sahəsinə onu olduğu kimi köçür. Mətn yoxdursa readable=false qaytar.",
    "summary: mətni bu oxucu üçün sadə Azərbaycan dilində 2-3 qısa cümlə ilə izah et. Mətndə olmayan fakt əlavə etmə.",
    "glossary: mətndən bu yaşda uşaq üçün çətin ola biləcək 3-6 TƏK sözü mətndəki yazılışla EYNİ götür (şəkilçisi ilə birlikdə). Hər birinə uşaq dilində qısa izah (meaning) və gündəlik həyatdan bir misal cümləsi (example) yaz. Misal düzgün olsun.",
    "questions: mətnə əsaslanan 3 anlama sualı. Hər birində 4 variant, düzgün variantın indeksi (answer, 0-dan), qısa izah (why) və evidence: cavabı göstərən cümləni mətndən HƏRFBƏHƏRF köçür.",
    "Uşaq üçün uyğun olmayan məzmun yaratma. Mətn siyasi və ya zorakı məzmunludursa, neytral qal.",
  ].join("\n");
}

export async function explain(
  req: ExplainRequest,
  apiKey: string,
  model = DEFAULT_MODEL,
  fetchImpl: typeof fetch = fetch,
): Promise<ExplainResponse> {
  if (!["1-2", "3-4", "5-6"].includes(req.grade)) throw new ExplainError(400, "Sinif seçilməyib.");
  const text = (req.text ?? "").trim();
  if (!text && !req.image) throw new ExplainError(400, "Şəkil və ya mətn lazımdır.");
  if (text.length > MAX_TEXT_CHARS) throw new ExplainError(413, "Mətn çox uzundur. Bir səhifə kifayətdir.");
  if (req.image) {
    if (!/^image\/(jpeg|png|webp)$/.test(req.image.mimeType)) throw new ExplainError(415, "Şəkil JPEG, PNG və ya WebP olmalıdır.");
    if (req.image.data.length * 0.75 > MAX_IMAGE_BYTES) throw new ExplainError(413, "Şəkil çox böyükdür.");
  }

  const parts: unknown[] = [{ text: buildPrompt(req.grade, Boolean(req.image)) }];
  if (req.image) parts.push({ inlineData: { mimeType: req.image.mimeType, data: req.image.data } });
  else parts.push({ text: "Mətn:\n" + text });

  const body = {
    contents: [{ parts }],
    generationConfig: { responseMimeType: "application/json", responseSchema: SCHEMA, temperature: 0.3 },
    safetySettings: [
      "HARM_CATEGORY_HARASSMENT",
      "HARM_CATEGORY_HATE_SPEECH",
      "HARM_CATEGORY_SEXUALLY_EXPLICIT",
      "HARM_CATEGORY_DANGEROUS_CONTENT",
    ].map((category) => ({ category, threshold: "BLOCK_LOW_AND_ABOVE" })),
  };

  // Free-tier flash models return 503 under load (seen 20 Nov), so a busy or slow model hands over to the next one,
  // all inside the function's time budget.
  const models = [model, ...FALLBACK_MODELS.filter((m) => m !== model)];
  const started = Date.now();
  let res: Response | null = null;
  let used = model;
  let last = "";
  let quota = false;
  for (const m of models) {
    const left = BUDGET_MS - (Date.now() - started);
    if (left < 4_000) break;
    try {
      const r = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(Math.min(left, ATTEMPT_MS)),
      });
      if (r.ok) {
        res = r;
        used = m;
        break;
      }
      // Status and Google's error text only; the request (child's page) and the key are never logged.
      const err = (await r.json().catch(() => ({}))) as { error?: { status?: string; message?: string } };
      last = `${r.status} ${err.error?.status ?? ""}`.trim();
      console.error("gemini error", m, last, (err.error?.message ?? "").slice(0, 200));
      if (r.status === 429) quota = true;
      if (![429, 500, 503].includes(r.status)) break; // a bad request or key will fail on every model
    } catch {
      last = "timeout";
    }
  }
  if (!res) {
    if (quota) throw new ExplainError(429, "Bu gün çox sorğu olub. Bir az sonra yenə yoxla.");
    if (last === "timeout") throw new ExplainError(504, "Köməkçi gec cavab verdi. Bir az sonra yenə yoxla.");
    const e = new ExplainError(502, "Köməkçi indi cavab vermir. Bir az sonra yenə yoxla.");
    e.code = last;
    throw e;
  }

  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
    promptFeedback?: { blockReason?: string };
  };
  if (data.promptFeedback?.blockReason || data.candidates?.[0]?.finishReason === "SAFETY") {
    throw new ExplainError(422, "Bu səhifəni izah edə bilmərəm. Başqa səhifə yoxla.");
  }
  const raw = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  let parsed: Partial<Explanation> & { readable?: boolean };
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ExplainError(502, "Köməkçinin cavabını oxuya bilmədim. Yenə yoxla.");
  }
  if (parsed.readable === false) throw new ExplainError(422, "Şəkildə oxuna bilən mətn tapmadım. Səhifəni daha yaxından və işıqlı yerdə çək.");

  // Pasted text is the ground truth; for a photo the model's own transcription is shown next to the page.
  const pageText = text || (parsed.text ?? "");
  const { result, report } = ground({ ...parsed, text: pageText });
  if (!result.text) throw new ExplainError(422, "Mətn tapılmadı.");
  const reviewMs = BUDGET_MS - (Date.now() - started);
  if (reviewMs >= 3_000) result.glossary = await review(result, req.grade, apiKey, used, fetchImpl, report, Math.min(reviewMs, 10_000));
  else report.reviewSkipped = true;
  return { result, report, model: used };
}

const REVIEW_SCHEMA = {
  type: "OBJECT",
  properties: {
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          word: { type: "STRING" },
          correct: { type: "BOOLEAN" },
          meaning: { type: "STRING" },
          example: { type: "STRING" },
        },
        required: ["word", "correct", "meaning", "example"],
      },
    },
  },
  required: ["items"],
};

// Second pass: the model checks its own word cards for factual and grammar mistakes. A card it cannot fix is
// dropped. If the check itself fails, the cards stay as they are (the UI still says the helper can be wrong).
export async function review(
  result: Explanation,
  grade: Grade,
  apiKey: string,
  model: string,
  fetchImpl: typeof fetch,
  report: GroundingReport,
  timeoutMs = 10_000,
): Promise<Explanation["glossary"]> {
  if (result.glossary.length === 0) return result.glossary;
  const prompt = [
    "Sən Azərbaycan dili müəllimi və elm redaktorusan. Aşağıdakı söz kartlarını " + GRADES[grade] + " üçün yoxla.",
    "Hər kart üçün: meaning sözün bu mətndəki mənasını düzgün izah edirmi? example cümləsi faktiki doğrudurmu, qrammatik və orfoqrafik cəhətdən düzgündürmü, təbiidirmi?",
    "Səhv varsa düzəlt və düzəlmiş variantı qaytar (correct=true). Düzəltmək mümkün deyilsə correct=false. Söz (word) dəyişməsin.",
    "Mətn:\n" + result.text,
    "Kartlar:\n" + JSON.stringify(result.glossary),
  ].join("\n\n");
  try {
    const res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", responseSchema: REVIEW_SCHEMA, temperature: 0 },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return result.glossary;
    const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const raw = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    const items = (JSON.parse(raw) as { items?: { word: string; correct: boolean; meaning: string; example: string }[] }).items ?? [];
    const byWord = new Map(items.map((i) => [i.word, i]));
    const kept: Explanation["glossary"] = [];
    for (const g of result.glossary) {
      const r = byWord.get(g.word);
      if (!r) {
        kept.push(g);
        continue;
      }
      if (!r.correct || !r.meaning?.trim()) {
        report.droppedWords.push(g.word);
        continue;
      }
      kept.push({ word: g.word, meaning: r.meaning.trim(), example: (r.example || g.example).trim() });
    }
    return kept;
  } catch {
    return result.glossary;
  }
}
