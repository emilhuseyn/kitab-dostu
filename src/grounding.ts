// Shared by the browser and the server. Everything the model returns passes through ground() before a child sees it.

export type Grade = "1-2" | "3-4" | "5-6";

export interface GlossaryItem {
  word: string;
  meaning: string;
  example: string;
}

export interface Question {
  q: string;
  options: string[];
  answer: number;
  why: string;
  evidence: string;
}

export interface Explanation {
  text: string;
  summary: string;
  glossary: GlossaryItem[];
  questions: Question[];
}

export interface GroundingReport {
  droppedWords: string[];
  droppedQuestions: string[];
  reviewSkipped?: boolean; // the second check ran out of time; cards are shown as the first pass wrote them
}

export const MAX_WORDS = 6;
export const MAX_QUESTIONS = 3;
const MIN_EVIDENCE_CHARS = 12;

// Azerbaijani has dotted and dotless i (I/ı, İ/i); a plain toLowerCase maps I to i and breaks matching.
export function azLower(s: string): string {
  return s.toLocaleLowerCase("az");
}

const PUNCT = /[“”«»"'`.,!?;:()\[\]{}–—…\/\\-]/g;

export function normalize(s: string): string {
  return azLower(s.normalize("NFC")).replace(PUNCT, " ").replace(/\s+/g, " ").trim();
}

// Whole-word match: "buxar" must not match inside "buxarlanır".
export function containsWord(text: string, word: string): boolean {
  const w = normalize(word);
  if (!w) return false;
  return ` ${normalize(text)} `.includes(` ${w} `);
}

export function containsPassage(text: string, passage: string): boolean {
  const p = normalize(passage);
  if (p.length < MIN_EVIDENCE_CHARS) return false;
  return normalize(text).includes(p);
}

function cleanString(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

export function ground(raw: Partial<Explanation> & { text: string }): { result: Explanation; report: GroundingReport } {
  const text = cleanString(raw.text);
  const report: GroundingReport = { droppedWords: [], droppedQuestions: [] };

  const glossary: GlossaryItem[] = [];
  const seen = new Set<string>();
  for (const g of Array.isArray(raw.glossary) ? raw.glossary : []) {
    const word = cleanString(g?.word);
    const meaning = cleanString(g?.meaning);
    const example = cleanString(g?.example);
    const key = normalize(word);
    if (!word || !meaning || seen.has(key) || !containsWord(text, word)) {
      if (word) report.droppedWords.push(word);
      continue;
    }
    seen.add(key);
    glossary.push({ word, meaning, example });
    if (glossary.length === MAX_WORDS) break;
  }

  const questions: Question[] = [];
  for (const q of Array.isArray(raw.questions) ? raw.questions : []) {
    const stem = cleanString(q?.q);
    const options = (Array.isArray(q?.options) ? q.options : []).map(cleanString).filter(Boolean);
    const answer = q?.answer;
    const evidence = cleanString(q?.evidence);
    const unique = new Set(options.map(normalize)).size === options.length;
    const ok =
      stem.length > 0 &&
      options.length >= 3 &&
      options.length <= 4 &&
      unique &&
      Number.isInteger(answer) &&
      (answer as number) >= 0 &&
      (answer as number) < options.length &&
      containsPassage(text, evidence);
    if (!ok) {
      if (stem) report.droppedQuestions.push(stem);
      continue;
    }
    questions.push({ q: stem, options, answer: answer as number, why: cleanString(q?.why), evidence });
    if (questions.length === MAX_QUESTIONS) break;
  }

  return { result: { text, summary: cleanString(raw.summary), glossary, questions }, report };
}

// Splits page text into tokens and marks the ones that are glossary words, for highlighting.
export function markWords(text: string, glossary: GlossaryItem[]): { token: string; word?: string }[] {
  const lookup = new Map(glossary.map((g) => [normalize(g.word), g.word]));
  const out: { token: string; word?: string }[] = [];
  for (const token of text.split(/(\s+)/)) {
    // Keep punctuation outside the highlighted word: "duzludur." -> "duzludur" + ".".
    const m = token.match(/^([^\p{L}\p{N}]*)([\p{L}\p{N}][\p{L}\p{N}'-]*[\p{L}\p{N}]|[\p{L}\p{N}])([^\p{L}\p{N}]*)$/u);
    const hit = m && lookup.get(normalize(m[2]));
    if (m && hit) {
      if (m[1]) out.push({ token: m[1] });
      out.push({ token: m[2], word: hit });
      if (m[3]) out.push({ token: m[3] });
    } else out.push({ token });
  }
  return out;
}
