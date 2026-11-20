// Read-aloud for browsers without an Azerbaijani voice (Chrome, most phones). Only the text is sent; the model reads
// whatever it gets, so no instruction is added to it (an instruction would be read aloud too, seen 20 Nov).

// Free tier allows 10 speech requests a day per model (quota GenerateRequestsPerDayPerProjectPerModel-FreeTier,
// seen 20 Nov), so a busy or exhausted model hands over to the next one.
export const TTS_MODELS = ["gemini-3.8-flash-tts", "gemini-3.1-flash-tts-preview"];
export const TTS_MODEL = TTS_MODELS[0];
export const TTS_VOICE = "Kore";
export const MAX_SPEAK_CHARS = 700;

export class SpeakError extends Error {
  status: number;
  userMessage: string;
  constructor(status: number, userMessage: string) {
    super(userMessage);
    this.status = status;
    this.userMessage = userMessage;
  }
}

export async function speak(
  text: string,
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ mimeType: string; data: string }> {
  const t = (text ?? "").trim();
  if (!t) throw new SpeakError(400, "Mətn yoxdur.");
  if (t.length > MAX_SPEAK_CHARS) throw new SpeakError(413, "Mətn səsləndirmək üçün çox uzundur.");
  let res: Response | null = null;
  let quota = false;
  let timedOut = false;
  for (const model of TTS_MODELS) {
    try {
      const r = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          contents: [{ parts: [{ text: t }] }],
          generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: TTS_VOICE } } },
          },
        }),
        signal: AbortSignal.timeout(14_000),
      });
      if (r.ok) {
        res = r;
        break;
      }
      if (r.status === 429) quota = true;
      if (![429, 500, 503].includes(r.status)) break;
    } catch {
      timedOut = true;
    }
  }
  if (!res) {
    if (quota) throw new SpeakError(429, "Bugünkü səs limiti bitdi. Nümunə səhifələrdə səs işləyir; Edge-də cihazın öz səsi də var.");
    if (timedOut) throw new SpeakError(504, "Səs gec gəldi. Yenə yoxla.");
    throw new SpeakError(502, "Səs indi alınmadı. Yenə yoxla.");
  }
  const data = (await res.json()) as { candidates?: { content?: { parts?: { inlineData?: { mimeType?: string; data?: string } }[] } }[] };
  const part = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
  if (!part?.data) throw new SpeakError(502, "Səs alınmadı.");
  // The API answers "audio/wav" with a RIFF header today; older replies were raw 24 kHz PCM, so wrap those.
  const bytes = Buffer.from(part.data, "base64");
  if (bytes.subarray(0, 4).toString("ascii") === "RIFF") return { mimeType: "audio/wav", data: part.data };
  return { mimeType: "audio/wav", data: wavFromPcm(bytes, 24_000).toString("base64") };
}

export function wavFromPcm(pcm: Buffer, rate: number): Buffer {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0, "ascii");
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write("WAVE", 8, "ascii");
  h.write("fmt ", 12, "ascii");
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36, "ascii");
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
