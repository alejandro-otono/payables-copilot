/** Scores a set of readings against the answer key. Pure functions, so the scoring itself is tested. */
import { matchAll, type Reference } from "./match";
import { reviewFields, type Confidence } from "./review";
import { SCORED_FIELDS, type ExtractedInvoice, type FlagType, type ScoredField } from "./types";

export interface StoredReading {
  /** Hash of the answer-key record the PDF was generated from; a changed seed makes the reading stale. */
  hash: string;
  data: ExtractedInvoice | null;
  confidence: Confidence | null;
  error?: string;
  costUsd: number;
  latencyMs: number;
}
export interface EvalInvoice { id: string; receivedAt: string; groundTruth: ExtractedInvoice }

export interface EvalResult {
  model: string;
  invoices: number;
  failed: number;
  fieldAccuracy: number;
  perField: Record<ScoredField, number>;
  /** Flags raised from the model's readings vs. the planted problems. */
  flags: { expected: number; found: number; falseAlarms: number };
  /** Wrongly read fields, and how many of those were marked for review. */
  errors: { wrong: number; caught: number; needlessReviews: number };
  costPerInvoiceUsd: number;
  medianLatencyMs: number;
  mistakes: string[];
}

const same = (a: unknown, b: unknown): boolean => {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < 0.0005;
  if (typeof a === "string" && typeof b === "string") return a.trim() === b.trim();
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (a && b && typeof a === "object" && typeof b === "object") {
    return Object.keys(b).every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
  }
  return a === b;
};

export function evaluate(model: string, inbox: EvalInvoice[], readings: Record<string, StoredReading>, labels: Record<string, { flags: FlagType[] }>, ref: Reference): EvalResult {
  const right = Object.fromEntries(SCORED_FIELDS.map((f) => [f, 0])) as Record<ScoredField, number>;
  const errors = { wrong: 0, caught: 0, needlessReviews: 0 };
  const mistakes: string[] = [];
  let failed = 0;

  for (const inv of inbox) {
    const r = readings[inv.id];
    if (!r?.data || !r.confidence) {
      failed++;
      mistakes.push(`${inv.id}: no reading (${r?.error ?? "missing"})`);
      continue;
    }
    const review = reviewFields(r.data, r.confidence);
    for (const f of SCORED_FIELDS) {
      const ok = same(r.data[f], inv.groundTruth[f]);
      const marked = review[f].reviewReasons.length > 0;
      if (ok) {
        right[f]++;
        if (marked) errors.needlessReviews++;
      } else {
        errors.wrong++;
        if (marked) errors.caught++;
        mistakes.push(`${inv.id} ${f}: read ${JSON.stringify(r.data[f])}, printed ${JSON.stringify(inv.groundTruth[f])}${marked ? " (marked for review)" : ""}`);
      }
    }
  }

  // End to end: do the readings lead to the right flags? Failed readings raise none, so they count as misses.
  const got = matchAll(inbox.filter((i) => readings[i.id]?.data).map((i) => ({ id: i.id, receivedAt: i.receivedAt, data: readings[i.id].data! })), ref);
  const flags = { expected: 0, found: 0, falseAlarms: 0 };
  for (const inv of inbox) {
    const want = new Set(labels[inv.id].flags);
    const have = new Set(got[inv.id]?.flags.map((f) => f.type) ?? []);
    flags.expected += want.size;
    for (const f of want) if (have.has(f)) flags.found++; else mistakes.push(`${inv.id}: missed flag ${f}`);
    for (const f of have) if (!want.has(f)) { flags.falseAlarms++; mistakes.push(`${inv.id}: false flag ${f}`); }
  }

  const all = inbox.map((i) => readings[i.id]).filter(Boolean);
  const lat = all.map((r) => r.latencyMs).sort((a, b) => a - b);
  const total = SCORED_FIELDS.reduce((a, f) => a + right[f], 0);
  return {
    model, invoices: inbox.length, failed,
    fieldAccuracy: total / (inbox.length * SCORED_FIELDS.length),
    perField: Object.fromEntries(SCORED_FIELDS.map((f) => [f, right[f] / inbox.length])) as Record<ScoredField, number>,
    flags, errors,
    costPerInvoiceUsd: all.reduce((a, r) => a + r.costUsd, 0) / Math.max(1, all.length),
    medianLatencyMs: lat[Math.floor(lat.length / 2)] ?? 0,
    mistakes,
  };
}

/** Fewest wrong or missing flags wins, then field accuracy, then price: a cheaper model only wins if it's as good. */
export function pickModel(results: EvalResult[]): EvalResult {
  const flagErrors = (r: EvalResult) => r.flags.expected - r.flags.found + r.flags.falseAlarms;
  return [...results].sort((a, b) => flagErrors(a) - flagErrors(b) || b.fieldAccuracy - a.fieldAccuracy || a.costPerInvoiceUsd - b.costPerInvoiceUsd)[0];
}
