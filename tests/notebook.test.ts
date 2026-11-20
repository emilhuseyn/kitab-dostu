import { describe, expect, it } from "vitest";
import { Notebook, type Store } from "../src/notebook.ts";

class MemStore implements Store {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
}

describe("Notebook", () => {
  it("adds once per word (Azerbaijani case), removes and orders the review", () => {
    const nb = new Notebook(new MemStore());
    nb.add({ word: "İstilik", meaning: "m", example: "e" }, "p1");
    nb.add({ word: "istilik", meaning: "m2", example: "e" }, "p2");
    nb.add({ word: "buxar", meaning: "m", example: "e" }, "p1");
    expect(nb.all().map((w) => w.word)).toEqual(["buxar", "İstilik"]);
    nb.markKnown("buxar");
    expect(nb.reviewQueue().map((w) => w.word)).toEqual(["İstilik", "buxar"]);
    nb.remove("İSTİLİK");
    expect(nb.all().map((w) => w.word)).toEqual(["buxar"]);
  });

  it("works with no storage or corrupt storage", () => {
    const none = new Notebook(null);
    none.add({ word: "a", meaning: "m", example: "e" }, "p");
    expect(none.all()).toEqual([]);
    const s = new MemStore();
    s.setItem("kitab-dostu.v1.words", "{broken");
    expect(new Notebook(s).all()).toEqual([]);
  });
});
