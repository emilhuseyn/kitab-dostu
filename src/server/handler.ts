import { explain, ExplainError, MAX_IMAGE_BYTES, type ExplainRequest } from "./explain.js";
import { RateLimiter } from "./limit.js";

const limiter = new RateLimiter();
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
