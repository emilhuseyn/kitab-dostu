import { describe, expect, it } from "vitest";
import { azLower, containsPassage, containsWord, ground, markWords, normalize } from "../src/grounding.ts";

const TEXT =
  "Su dövranı təbiətdə suyun daim hərəkət etməsidir. Günəş dənizlərin və çayların suyunu qızdırır, su buxarlanır " +
  "və havaya qalxır. İnsanlar İsmayıllıda yağışı sevir.";

describe("Azerbaijani lower case", () => {
  it("keeps dotless and dotted i apart", () => {
    expect(azLower("ISTI")).toBe("ıstı");
    expect(azLower("İsmayıllı")).toBe("ismayıllı");
    expect("ISTI".toLowerCase()).toBe("isti"); // the plain mapping a naive check would use
  });
  it("normalizes punctuation and spaces", () => {
    expect(normalize("  Günəş,  «dənizlər»!  ")).toBe("günəş dənizlər");
  });
});

describe("containsWord", () => {
  it("matches whole words only, with Azerbaijani case", () => {
    expect(containsWord(TEXT, "buxarlanır")).toBe(true);
    expect(containsWord(TEXT, "Buxarlanır")).toBe(true);
    expect(containsWord(TEXT, "buxar")).toBe(false);
    expect(containsWord(TEXT, "Buxarlanma")).toBe(false);
    expect(containsWord(TEXT, "İsmayıllıda")).toBe(true);
    expect(containsWord(TEXT, "")).toBe(false);
  });
});

describe("containsPassage", () => {
  it("needs a real quote of at least 12 characters", () => {
    expect(containsPassage(TEXT, "Su dövranı təbiətdə suyun daim hərəkət etməsidir.")).toBe(true);
    expect(containsPassage(TEXT, "su buxarlanır")).toBe(true);
    expect(containsPassage(TEXT, "Su")).toBe(false);
    expect(containsPassage(TEXT, "Su dövranı yalnız yayda olur.")).toBe(false);
  });
});

describe("ground", () => {
  const q = (over: Record<string, unknown> = {}) => ({
    q: "Suyu nə qızdırır?",
    options: ["Ay", "Günəş", "Külək", "Qar"],
    answer: 1,
    why: "Mətndə yazılıb.",
    evidence: "Günəş dənizlərin və çayların suyunu qızdırır",
    ...over,
  });

  it("drops words that are not on the page and keeps the rest", () => {
    const { result, report } = ground({
      text: TEXT,
      summary: "x",
      glossary: [
        { word: "buxarlanır", meaning: "qaza çevrilir", example: "e" },
        { word: "Buxarlanma", meaning: "m", example: "e" },
        { word: "buxarlanır", meaning: "dup", example: "e" },
        { word: "dövranı", meaning: "", example: "e" },
      ],
      questions: [],
    });
    expect(result.glossary.map((g) => g.word)).toEqual(["buxarlanır"]);
    expect(report.droppedWords).toEqual(["Buxarlanma", "buxarlanır", "dövranı"]);
  });

  it("drops questions with invented evidence, bad answers or duplicate options", () => {
    const { result, report } = ground({
      text: TEXT,
      summary: "x",
      glossary: [],
      questions: [
        q(),
        q({ q: "invented", evidence: "Günəş gecə də parlayır və suyu qızdırır" }),
        q({ q: "bad index", answer: 4 }),
        q({ q: "float index", answer: 1.5 }),
        q({ q: "dup options", options: ["Günəş", "günəş", "Ay"] }),
        q({ q: "two options", options: ["Ay", "Günəş"] }),
      ],
    });
    expect(result.questions.map((x) => x.q)).toEqual(["Suyu nə qızdırır?"]);
    expect(report.droppedQuestions).toEqual(["invented", "bad index", "float index", "dup options", "two options"]);
  });

  it("survives garbage from the model", () => {
    const { result } = ground({ text: TEXT, glossary: "nope" as never, questions: [null, 3] as never });
    expect(result).toEqual({ text: TEXT, summary: "", glossary: [], questions: [] });
  });

  it("caps the number of words and questions", () => {
    const many = Array.from({ length: 10 }, () => "buxarlanır");
    const words = ["Su", "dövranı", "təbiətdə", "suyun", "daim", "hərəkət", "etməsidir", "Günəş"];
    const { result } = ground({
      text: TEXT,
      glossary: words.map((w) => ({ word: w, meaning: "m", example: "e" })),
      questions: many.map((_, i) => q({ q: `q${i}` })),
    });
    expect(result.glossary).toHaveLength(6);
    expect(result.questions).toHaveLength(3);
  });
});

describe("markWords", () => {
  it("marks glossary words and leaves punctuation outside the mark", () => {
    const text = "Su buxarlanır, sonra «İstilik» qalxır.";
    const parts = markWords(text, [
      { word: "buxarlanır", meaning: "m", example: "e" },
      { word: "istilik", meaning: "m", example: "e" },
    ]);
    expect(parts.filter((p) => p.word)).toEqual([
      { token: "buxarlanır", word: "buxarlanır" },
      { token: "İstilik", word: "istilik" },
    ]);
    expect(parts.map((p) => p.token).join("")).toBe(text);
  });
});
