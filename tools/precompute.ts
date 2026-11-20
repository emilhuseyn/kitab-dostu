// Builds src/samples.json: grounded results for the sample pages, so the demo works without any API call.
// Run: npm run precompute (reads GEMINI_API_KEY from .env, never prints it).
import { readFileSync, writeFileSync } from "node:fs";
import { explain } from "../src/server/explain.js";
import { SAMPLES } from "../src/samples.js";

const env = Object.fromEntries(
  readFileSync(".env", "utf8")
    .split(/\r?\n/)
    .filter((l) => l.includes("="))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
);

const out: Record<string, unknown> = {};
for (const s of SAMPLES) {
  const r = await explain({ grade: s.grade, text: s.text }, env.GEMINI_API_KEY);
  out[s.id] = r;
  console.log(
    s.id,
    "words",
    r.result.glossary.length,
    "questions",
    r.result.questions.length,
    "dropped",
    JSON.stringify(r.report),
  );
}
writeFileSync("src/samples.json", JSON.stringify(out, null, 2) + "\n");
