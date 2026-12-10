/**
 * Per-worker rate control.
 *
 * Counts are held in memory for the run and may be seeded from persisted history
 * at startup, so restarting the extension cannot silently reset a daily cap.
 * A single global delay is not enough: a slow board and a strict board need
 * different limits, so one Throttle instance belongs to exactly one platform.
 */

export interface ThrottleLimits {
  maxPerHour: number;
  maxPerDay: number;
  minDelayMs: number;
  jitterPct: number;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export class Throttle {
  private readonly limits: ThrottleLimits;
  private timestamps: number[] = [];
  private lastAt: number | null = null;

  constructor(limits: ThrottleLimits) {
    this.limits = {
      maxPerHour: Math.max(1, limits.maxPerHour),
      maxPerDay: Math.max(1, limits.maxPerDay),
      minDelayMs: Math.max(0, limits.minDelayMs),
      jitterPct: Math.min(0.9, Math.max(0, limits.jitterPct)),
    };
  }

  /** Load prior submission times (epoch ms) — e.g. from the application ledger. */
  seed(timestamps: number[]): void {
    this.timestamps = [...timestamps].filter((t) => Number.isFinite(t)).sort((a, b) => a - b);
    this.lastAt = this.timestamps.length ? this.timestamps[this.timestamps.length - 1] : null;
  }

  record(atMs: number): void {
    this.timestamps.push(atMs);
    this.lastAt = this.lastAt === null ? atMs : Math.max(this.lastAt, atMs);
  }

  private countSince(atMs: number, windowMs: number): number {
    const from = atMs - windowMs;
    // Timestamps are appended out of order only by seed(); filter is fine here
    // and keeps the class robust to clock adjustments.
    return this.timestamps.filter((t) => t > from && t <= atMs).length;
  }

  canRun(atMs: number): boolean {
    return (
      this.countSince(atMs, HOUR_MS) < this.limits.maxPerHour &&
      this.countSince(atMs, DAY_MS) < this.limits.maxPerDay
    );
  }

  /** Milliseconds to wait before the next action may start. */
  nextDelayMs(atMs: number, random: () => number = Math.random): number {
    if (this.limits.minDelayMs <= 0) return 0;
    const sinceLast = this.lastAt === null ? Infinity : atMs - this.lastAt;
    const base = Math.max(0, this.limits.minDelayMs - sinceLast);
    if (base === 0) return 0;
    const factorJitter = 1 + this.limits.jitterPct * (2 * random() - 1);
    return Math.max(0, Math.round(base * factorJitter));
  }

  remainingHour(atMs: number): number {
    return Math.max(0, this.limits.maxPerHour - this.countSince(atMs, HOUR_MS));
  }

  remainingDay(atMs: number): number {
    return Math.max(0, this.limits.maxPerDay - this.countSince(atMs, DAY_MS));
  }

  snapshot(): { used: number[]; limits: ThrottleLimits } {
    return { used: [...this.timestamps], limits: { ...this.limits } };
  }
}
