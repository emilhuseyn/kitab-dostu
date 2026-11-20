// Makes public/audio/<sha1(text)>.mp3 for every read-aloud button on the sample pages, so the demo plays instantly
// in any browser without spending the API quota. The strings must match what src/main.ts passes to speakButton.
// Run: npm run precompute:audio (needs ffmpeg and GEMINI_API_KEY in .env).
import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { speak } from "../src/server/speak.js";
import { textKey } from "../src/server/handler.js";

const env = Object.fromEntries(
  readFileSync(".env", "utf8")
    .split(/\r?\n/)
    .filter((l) => l.includes("="))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
);
type Card = { word: string; meaning: string };
const samples = JSON.parse(readFileSync("src/samples.json", "utf8")) as Record<string, { result: { text: string; summary: string; glossary: Card[] } }>;

mkdirSync("public/audio", { recursive: true });
let made = 0;
let kept = 0;
for (const [id, s] of Object.entries(samples)) {
  const texts = [s.result.text, s.result.summary, ...s.result.glossary.map((g) => `${g.word}. ${g.meaning}`)];
  for (const text of texts) {
    const out = `public/audio/${textKey(text)}.mp3`;
    if (existsSync(out)) {
      kept++;
      continue;
    }
    // The free TTS quota is per minute (429 after ~8 clips on 20 Nov): wait and retry a few times.
    let audio: { mimeType: string; data: string } | null = null;
    for (let attempt = 0; attempt < 4 && !audio; attempt++) {
      try {
        audio = await speak(text, env.GEMINI_API_KEY);
      } catch (e) {
        if ((e as { status?: number }).status !== 429 || attempt === 3) throw e;
        console.log("429, waiting 35 s");
        await new Promise((r) => setTimeout(r, 35_000));
      }
    }
    if (!audio) continue;
    const wav = out.replace(/\.mp3$/, ".wav");
    writeFileSync(wav, Buffer.from(audio.data, "base64"));
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", wav, "-ac", "1", "-b:a", "64k", out]);
    unlinkSync(wav);
    made++;
    console.log(id, out, text.slice(0, 40));
  }
}
console.log(`made ${made}, kept ${kept}`);
