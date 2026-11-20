import { normalize, type GlossaryItem } from "./grounding.ts";

export interface SavedWord extends GlossaryItem {
  page: string;
  addedAt: number;
  known: number; // times the child said "I know it" in review
}

const KEY = "kitab-dostu.v1.words";
const MAX = 500;

export interface Store {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

function safeStore(): Store | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export class Notebook {
  private store: Store | null;
  constructor(store: Store | null = safeStore()) {
    this.store = store;
  }

  all(): SavedWord[] {
    try {
      const raw = this.store?.getItem(KEY);
      const list = raw ? (JSON.parse(raw) as SavedWord[]) : [];
      return Array.isArray(list) ? list.filter((w) => w && typeof w.word === "string") : [];
    } catch {
      return [];
    }
  }

  has(word: string): boolean {
    const k = normalize(word);
    return this.all().some((w) => normalize(w.word) === k);
  }

  add(item: GlossaryItem, page: string): void {
    if (this.has(item.word)) return;
    const list = [{ ...item, page, addedAt: Date.now(), known: 0 }, ...this.all()].slice(0, MAX);
    this.save(list);
  }

  remove(word: string): void {
    const k = normalize(word);
    this.save(this.all().filter((w) => normalize(w.word) !== k));
  }

  markKnown(word: string): void {
    const k = normalize(word);
    this.save(this.all().map((w) => (normalize(w.word) === k ? { ...w, known: w.known + 1 } : w)));
  }

  // Review order: least known first, then newest.
  reviewQueue(): SavedWord[] {
    return [...this.all()].sort((a, b) => a.known - b.known || b.addedAt - a.addedAt);
  }

  private save(list: SavedWord[]): void {
    try {
      this.store?.setItem(KEY, JSON.stringify(list));
    } catch {
      // Storage full or blocked: the notebook is a convenience, the page still works.
    }
  }
}
