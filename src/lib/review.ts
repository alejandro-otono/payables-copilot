/**
 * Decides which extracted fields a person has to check. Plain code: the model reports a confidence,
 * but arithmetic and format checks don't depend on the model judging itself.
 */
import { ExtractedInvoiceSchema, SCORED_FIELDS, type ExtractedInvoice, type FieldResult, type ScoredField } from "./types";

export const CONFIDENCE_MIN = 0.85;
const CENT = 0.011; // one cent of rounding, plus float noise
const off = (a: number, b: number) => Math.abs(a - b) > CENT;
const eur = (n: number) => `€${n.toFixed(2)}`;

export type Confidence = Record<ScoredField, number>;

export function reviewFields(inv: ExtractedInvoice, confidence: Confidence): Record<ScoredField, FieldResult> {
  const out = Object.fromEntries(
    SCORED_FIELDS.map((f) => [f, { confidence: confidence[f], reviewReasons: [] as string[] }]),
  ) as Record<ScoredField, FieldResult>;

  for (const f of SCORED_FIELDS) {
    if (!(confidence[f] >= CONFIDENCE_MIN)) out[f].reviewReasons.push("Claude wasn't sure about this one.");
  }

  inv.lines.forEach((l) => {
    const expected = l.quantity * l.unitPrice;
    if (off(expected, l.lineTotal)) {
      out.lines.reviewReasons.push(`${l.description}: quantity × price is ${eur(expected)}, the line says ${eur(l.lineTotal)}.`);
    }
  });
  const sum = inv.lines.reduce((a, l) => a + l.lineTotal, 0);
  if (off(sum, inv.subtotal)) out.lines.reviewReasons.push(`Lines add up to ${eur(sum)}, the subtotal says ${eur(inv.subtotal)}.`);
  const vat = (inv.subtotal * inv.vatRate) / 100;
  if (off(vat, inv.vatAmount)) out.vatAmount.reviewReasons.push(`${inv.vatRate}% of ${eur(inv.subtotal)} is ${eur(vat)}, not ${eur(inv.vatAmount)}.`);
  if (off(inv.subtotal + inv.vatAmount, inv.total)) {
    out.total.reviewReasons.push(`Subtotal plus VAT is ${eur(inv.subtotal + inv.vatAmount)}, not ${eur(inv.total)}.`);
  }
  if (Number.isNaN(Date.parse(inv.invoiceDate))) out.invoiceDate.reviewReasons.push("Not a valid date.");
  return out;
}

/** Schema check on whatever the model returned. Returns the reason instead of throwing. */
export function parseInvoice(raw: unknown): { data: ExtractedInvoice } | { error: string } {
  const r = ExtractedInvoiceSchema.safeParse(raw);
  if (r.success) return { data: r.data };
  const i = r.error.issues[0];
  return { error: `Invalid ${i.path.join(".") || "response"}: ${i.message}` };
}
