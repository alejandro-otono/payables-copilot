import { test } from "node:test";
import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import reference from "../data/reference.json";
import invoices from "../data/invoices.json";
import labels from "../data/labels.json";
import { evaluate, pickModel, type EvalInvoice, type StoredReading } from "../src/lib/evaluate";
import { extractInvoice } from "../src/lib/extract";
import type { Reference } from "../src/lib/match";
import { extractionFor, recordHash } from "../src/lib/readings";
import { reviewFields, type Confidence } from "../src/lib/review";
import { SCORED_FIELDS, type FlagType, type SeedInvoice } from "../src/lib/types";

const inbox = invoices as unknown as (EvalInvoice & SeedInvoice)[];
const ref = reference as unknown as Reference;
const want = labels as unknown as Record<string, { flags: FlagType[] }>;
const conf = (over: Partial<Confidence> = {}) => ({ ...Object.fromEntries(SCORED_FIELDS.map((f) => [f, 0.99])), ...over }) as Confidence;
const perfect = () => Object.fromEntries(inbox.map((i): [string, StoredReading] => [i.id, { hash: recordHash(i.groundTruth), data: structuredClone(i.groundTruth), confidence: conf(), costUsd: 0.001, latencyMs: 1000 }]));
const fake = (text: string, stop_reason = "end_turn") =>
  ({ messages: { create: async () => ({ stop_reason, content: [{ type: "text", text }], usage: { input_tokens: 4000, output_tokens: 1000 } }) } }) as unknown as Pick<Anthropic, "messages">;

test("no seeded invoice is marked for review when read correctly", () => {
  for (const i of inbox) for (const f of SCORED_FIELDS) assert.deepEqual(reviewFields(i.groundTruth, conf())[f].reviewReasons, [], `${i.id} ${f}`);
});

test("a misread total is caught by arithmetic even when the model is confident", () => {
  const inv = { ...inbox[0].groundTruth, total: inbox[0].groundTruth.total + 10 };
  assert.equal(reviewFields(inv, conf()).total.reviewReasons.length, 1);
});

test("low confidence marks the field", () => {
  assert.equal(reviewFields(inbox[0].groundTruth, conf({ poNumber: 0.5 })).poNumber.reviewReasons.length, 1);
});

test("a valid response becomes a reading with its cost", async () => {
  const r = await extractInvoice(fake(JSON.stringify({ invoice: inbox[0].groundTruth, confidence: conf() })), Buffer.from("x"), "claude-haiku-5-5");
  assert.deepEqual(r.data, inbox[0].groundTruth);
  assert.ok(Math.abs(r.costUsd - 0.0009) < 1e-9);
});

test("bad JSON, bad schema and cut-off responses fail without throwing", async () => {
  for (const c of [fake("nope"), fake(JSON.stringify({ invoice: { total: 1 } })), fake("{}", "max_tokens")]) {
    const r = await extractInvoice(c, Buffer.from("x"), "claude-haiku-5-5");
    assert.equal(r.data, null);
    assert.ok(r.error);
  }
});

test("eval: perfect readings score 100%, and mistakes are counted", () => {
  const good = evaluate("a", inbox, perfect(), want, ref);
  assert.equal(good.fieldAccuracy, 1);
  assert.deepEqual([good.flags.found, good.flags.falseAlarms, good.errors.wrong], [good.flags.expected, 0, 0]);

  const bad = perfect();
  bad["inv-04"].data = null; // a failed reading misses its planted flag
  bad["inv-01"].data!.poNumber = null; // misread, not marked
  const r = evaluate("b", inbox, bad, want, ref);
  assert.equal(r.failed, 1);
  assert.deepEqual([r.flags.expected - r.flags.found, r.flags.falseAlarms, r.errors.wrong, r.errors.caught], [1, 1, 1, 0]);
  assert.equal(pickModel([r, good]).model, "a");
});

test("equal quality picks the cheaper model", () => {
  const a = evaluate("dear", inbox, perfect(), want, ref);
  assert.equal(pickModel([a, { ...a, model: "cheap", costPerInvoiceUsd: 0.0001 }]).model, "cheap");
});

test("missing, failed and stale readings fall back to the answer key and say so", () => {
  const results = perfect();
  const base = { model: "claude-haiku-5-5", readAt: null, eval: null };
  assert.equal(extractionFor(inbox[0], { ...base, results }).source, "model");
  assert.equal(extractionFor(inbox[0], { ...base, results: {} }).source, "answer-key");
  results[inbox[0].id].hash = "old";
  assert.equal(extractionFor(inbox[0], { ...base, results }).source, "answer-key");
});
