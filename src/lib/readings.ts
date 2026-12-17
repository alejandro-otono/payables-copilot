/** Joins the inbox with Claude's saved readings. Runs on the server at build time; makes no API calls. */
import { createHash } from "node:crypto";
import saved from "../../extractions/active.json";
import type { InboxInvoice } from "./data";
import type { EvalResult, StoredReading } from "./evaluate";
import { reviewFields } from "./review";
import { SCORED_FIELDS, type Extraction, type ExtractedInvoice, type ScoredField } from "./types";

export interface ActiveReadings { model: string | null; readAt: string | null; eval: EvalResult | null; results: Record<string, StoredReading> }
export const active = saved as unknown as ActiveReadings;

export const recordHash = (inv: ExtractedInvoice) => createHash("sha256").update(JSON.stringify(inv)).digest("hex").slice(0, 16);

export function extractionFor(inv: InboxInvoice, from: ActiveReadings = active): Extraction {
  const r = from.results[inv.id];
  if (r?.data && r.confidence && r.hash === recordHash(inv.groundTruth)) {
    return { data: r.data, fields: reviewFields(r.data, r.confidence), source: "model", model: from.model ?? undefined, costUsd: r.costUsd, latencyMs: r.latencyMs };
  }
  const blank = Object.fromEntries(SCORED_FIELDS.map((f) => [f, { confidence: 1, reviewReasons: [] }])) as unknown as Record<ScoredField, Extraction["fields"][ScoredField]>;
  return { data: inv.groundTruth, fields: blank, source: "answer-key", error: r && !r.data ? r.error : undefined };
}
