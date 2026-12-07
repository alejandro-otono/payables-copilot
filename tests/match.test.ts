import { test } from "node:test";
import assert from "node:assert/strict";
import reference from "../data/reference.json";
import invoices from "../data/invoices.json";
import labels from "../data/labels.json";
import { matchAll, nameScore, resolveSupplier, type Reference } from "../src/lib/match";
import type { ExtractedInvoice, FlagType } from "../src/lib/types";

const ref = reference as unknown as Reference;
const inbox = (invoices as unknown as { id: string; receivedAt: string; groundTruth: ExtractedInvoice }[]).map((i) => ({ ...i, data: i.groundTruth }));
const expected = labels as Record<string, { flags: FlagType[]; planted: string | null }>;

test("every planted problem is flagged, and nothing else (answer-key extraction)", () => {
  const results = matchAll(inbox, ref);
  for (const inv of inbox) {
    const got = [...new Set(results[inv.id].flags.map((f) => f.type))].sort();
    assert.deepEqual(got, [...expected[inv.id].flags].sort(), `${inv.id}: ${expected[inv.id].planted ?? "clean"}`);
  }
});

test("every flag has a one-sentence reason with no placeholders", () => {
  const results = matchAll(inbox, ref);
  for (const r of Object.values(results)) {
    for (const f of r.flags) {
      assert.match(f.reason, /^[A-Z€].*\.$/, f.reason);
      assert.doesNotMatch(f.reason, /undefined|null|NaN/, f.reason);
      assert.equal(f.reason.split(/\.\s+[A-Z]/).length, 1, `more than one sentence: ${f.reason}`);
    }
  }
});

test("quantity reason names billed and received amounts", () => {
  const r = matchAll(inbox, ref)["inv-04"];
  assert.equal(r.flags[0].reason, "Billed 40 kg of Pollo de corral, receipt GR-HVL-2611-004 shows 32 kg.");
});

test("supplier names match across abbreviations, accents and legal suffixes", () => {
  assert.ok(nameScore("Huerta Azahar Distrib. S.L.", "Huerta Azahar Distribución S.L.") >= 0.8);
  assert.ok(nameScore("PESCADOS RIA DOURADA, LDA", "Pescados Ria Dourada Lda.") === 1);
  assert.ok(nameScore("Lavandería Brisa Marina S.L.", "Huerta Azahar Distribución S.L.") < 0.3);
});

test("supplier resolves by name when the tax ID is missing", () => {
  const inv = { ...inbox[0].data, supplierTaxId: null, supplierName: "Corriente Clara Energia SA" };
  assert.equal(resolveSupplier(inv, ref)?.id, "S-COR");
});
