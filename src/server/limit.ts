// Per-instance limits so a public demo cannot drain the free API quota. Serverless instances do not share memory,
// so these are soft caps; the API key's own quota is the hard stop.

export interface Limits {
  perMinute: number;
  perDay: number;
  globalPerDay: number;
}

export const DEFAULT_LIMITS: Limits = { perMinute: 6, perDay: 40, globalPerDay: 400 };

export class RateLimiter {
  private hits = new Map<string, number[]>();
  private day = "";
  private globalCount = 0;
  private limits: Limits;
  private now: () => number;

  constructor(limits: Limits = DEFAULT_LIMITS, now: () => number = Date.now) {
    this.limits = limits;
    this.now = now;
  }

  check(ip: string): { ok: true } | { ok: false; reason: "minute" | "day" | "global" } {
    const t = this.now();
    const today = new Date(t).toISOString().slice(0, 10);
    if (today !== this.day) {
      this.day = today;
      this.globalCount = 0;
      this.hits.clear();
    }
    if (this.globalCount >= this.limits.globalPerDay) return { ok: false, reason: "global" };
    const list = (this.hits.get(ip) ?? []).filter((h) => t - h < 86_400_000);
    if (list.length >= this.limits.perDay) return { ok: false, reason: "day" };
    if (list.filter((h) => t - h < 60_000).length >= this.limits.perMinute) return { ok: false, reason: "minute" };
    list.push(t);
    this.hits.set(ip, list);
    this.globalCount++;
    return { ok: true };
  }
}
