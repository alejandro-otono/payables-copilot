/**
 * 3-way match: invoice ↔ purchase order ↔ goods receipt. Deterministic, no model calls.
 * Every number in a flag's reason is computed here, so explanations can't contain invented figures.
 */
import type { ExtractedInvoice, Flag, GoodsReceipt, Property, PropertyId, PurchaseOrder, Supplier } from "./types";

export interface Reference {
  properties: Property[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  goodsReceipts: GoodsReceipt[];
}

/** Another invoice already in the inbox, for duplicate checks. */
export interface PriorInvoice {
  id: string;
  receivedAt: string;
  data: ExtractedInvoice;
}

export interface LineCheck {
  description: string;
  unit: string | null;
  billedQty: number;
  billedPrice: number;
  orderedQty: number | null;
  receivedQty: number | null;
  poPrice: number | null;
  priceOk: boolean;
  qtyOk: boolean;
}

export interface MatchResult {
  supplier: { id: string; name: string; method: "tax-id" | "name"; score: number } | null;
  billedPropertyId: PropertyId | null;
  po: PurchaseOrder | null;
  receipt: GoodsReceipt | null;
  lines: LineCheck[];
  flags: Flag[];
}

// ---------- tolerances (see DECISIONS.md) ----------
export const PRICE_TOLERANCE = 0.005; // 0.5 % of the PO unit price
export const NEAR_DUP_AMOUNT = 0.01; // totals within 1 %
export const NEAR_DUP_DAYS = 14;
export const NEAR_DUP_LINE_OVERLAP = 0.8;
export const NAME_MATCH_MIN = 0.8;

export const FLAG_ORDER: Flag["type"][] = ["duplicate", "cross_property_duplicate", "wrong_property", "wrong_cost_centre", "missing_po", "price_mismatch", "quantity_mismatch"];
export const FLAG_LABEL: Record<Flag["type"], string> = {
  duplicate: "Possible duplicate",
  cross_property_duplicate: "Billed to two hotels",
  wrong_property: "Wrong hotel",
  wrong_cost_centre: "Wrong cost centre",
  missing_po: "Missing PO",
  price_mismatch: "Price differs from PO",
  quantity_mismatch: "Quantity differs from receipt",
};

// ---------- normalisation ----------
const LEGAL = new Set(["sl", "sa", "slu", "lda", "ltda", "unipessoal", "sociedad", "limitada", "anonima"]);
export const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
export const nameTokens = (s: string) =>
  fold(s)
    .replace(/\b(s\.?\s?l\.?u?|s\.?\s?a\.?|lda\.?)(?=\s|,|$)/g, (m) => m.replace(/[.\s]/g, ""))
    .split(/[^a-z0-9]+/)
    .filter((t) => t && !LEGAL.has(t));
export const normInvoiceNo = (s: string) => fold(s).replace(/[^a-z0-9]/g, "");
const normTaxId = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Token overlap where an abbreviation ("distrib") counts as a match for its full form ("distribucion"). */
export function nameScore(a: string, b: string): number {
  const ta = nameTokens(a), tb = nameTokens(b);
  if (!ta.length || !tb.length) return 0;
  const hit = (x: string, ys: string[]) => ys.some((y) => y === x || (x.length >= 4 && y.startsWith(x)) || (y.length >= 4 && x.startsWith(y)));
  const matched = ta.filter((x) => hit(x, tb)).length + tb.filter((y) => hit(y, ta)).length;
  return matched / (ta.length + tb.length);
}

export function resolveSupplier(inv: ExtractedInvoice, ref: Reference): MatchResult["supplier"] {
  if (inv.supplierTaxId) {
    const byTax = ref.suppliers.find((s) => normTaxId(s.taxId) === normTaxId(inv.supplierTaxId!));
    if (byTax) return { id: byTax.id, name: byTax.name, method: "tax-id", score: 1 };
  }
  let best: { s: Supplier; score: number } | null = null;
  for (const s of ref.suppliers) {
    const score = Math.max(nameScore(inv.supplierName, s.name), ...s.aliases.map((a) => nameScore(inv.supplierName, a)));
    if (!best || score > best.score) best = { s, score };
  }
  return best && best.score >= NAME_MATCH_MIN ? { id: best.s.id, name: best.s.name, method: "name", score: best.score } : null;
}

export function resolveProperty(name: string, ref: Reference): PropertyId | null {
  const f = fold(name);
  return ref.properties.find((p) => fold(p.name) === f || f.includes(fold(p.name)) || f.includes(fold(p.city)))?.id ?? null;
}

// ---------- formatting for reasons ----------
const money = (n: number) => `€${n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 3 })}`;
const qty = (n: number, unit: string | null) => `${n.toLocaleString("en-GB")}${unit ? ` ${unit}` : ""}`;
const day = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const pct = (a: number, b: number) => `${a > b ? "+" : ""}${(((a - b) / b) * 100).toFixed(1)}%`;
const daysBetween = (a: string, b: string) => Math.abs(new Date(a).getTime() - new Date(b).getTime()) / 86_400_000;

// ---------- the match ----------
export function matchInvoice(inv: ExtractedInvoice, ref: Reference, earlier: PriorInvoice[] = []): MatchResult {
  const flags: Flag[] = [];
  const supplier = resolveSupplier(inv, ref);
  const billedPropertyId = resolveProperty(inv.billToProperty, ref);
  const propName = (id: PropertyId | null) => ref.properties.find((p) => p.id === id)?.name ?? "an unknown hotel";
  const ccName = (code: string) => ref.properties.flatMap((p) => p.costCentres).find((c) => c.code === code)?.name;

  // --- PO ---
  const po = inv.poNumber ? ref.purchaseOrders.find((p) => normInvoiceNo(p.id) === normInvoiceNo(inv.poNumber!)) ?? null : null;
  if (!po) {
    const supplierName = supplier?.name ?? inv.supplierName;
    flags.push({
      type: "missing_po",
      reason: inv.poNumber
        ? `PO ${inv.poNumber} doesn't exist; there's nothing to match this invoice against.`
        : `No PO number on the invoice, so there's nothing to check ${supplierName}'s prices and quantities against.`,
    });
  }
  const receipt = po ? ref.goodsReceipts.find((g) => g.poId === po.id) ?? null : null;

  // --- hotel and cost centre ---
  if (po && billedPropertyId && po.propertyId !== billedPropertyId) {
    flags.push({
      type: "wrong_property",
      reason: `Billed to ${propName(billedPropertyId)}, but ${po.id}${receipt ? " and its goods receipt are" : " is"} for ${propName(po.propertyId)}.`,
      refs: [po.id],
    });
  } else if (po && inv.costCentre && inv.costCentre.toUpperCase() !== po.costCentre) {
    flags.push({
      type: "wrong_cost_centre",
      reason: `Coded to ${inv.costCentre}${ccName(inv.costCentre) ? ` (${ccName(inv.costCentre)})` : ""}, but ${po.id} is for ${po.costCentre} (${ccName(po.costCentre)}).`,
      refs: [po.id],
    });
  }

  // --- lines: price vs PO, quantity vs goods receipt ---
  const lines: LineCheck[] = inv.lines.map((l) => {
    const poLine =
      po?.lines.find((p) => l.sku && p.sku === l.sku) ??
      po?.lines.find((p) => nameScore(p.description, l.description) >= NAME_MATCH_MIN) ??
      null;
    const received = poLine && receipt ? receipt.lines.find((r) => r.sku === poLine.sku)?.quantityReceived ?? 0 : null;
    const priceOk = !poLine || Math.abs(l.unitPrice - poLine.unitPrice) <= poLine.unitPrice * PRICE_TOLERANCE;
    const qtyOk = !poLine || (received !== null ? l.quantity <= received : l.quantity <= poLine.quantity);
    if (!priceOk) {
      flags.push({
        type: "price_mismatch",
        reason: `${l.description} billed at ${money(l.unitPrice)}${l.unit ? `/${l.unit}` : ""}; ${po!.id} agreed ${money(poLine!.unitPrice)}${l.unit ? `/${l.unit}` : ""} (${pct(l.unitPrice, poLine!.unitPrice)}).`,
        refs: [po!.id],
      });
    }
    if (!qtyOk) {
      flags.push({
        type: "quantity_mismatch",
        reason:
          received !== null
            ? `Billed ${qty(l.quantity, l.unit)} of ${l.description}, receipt ${receipt!.id} shows ${qty(received, l.unit)}.`
            : `Billed ${qty(l.quantity, l.unit)} of ${l.description}, ${po!.id} ordered ${qty(poLine!.quantity, l.unit)} and nothing is received yet.`,
        refs: [receipt?.id ?? po!.id],
      });
    }
    if (po && !poLine) {
      flags.push({ type: "quantity_mismatch", reason: `${l.description} (${qty(l.quantity, l.unit)}) isn't on ${po.id}.`, refs: [po.id] });
    }
    return {
      description: l.description, unit: l.unit, billedQty: l.quantity, billedPrice: l.unitPrice,
      orderedQty: poLine?.quantity ?? null, receivedQty: received, poPrice: poLine?.unitPrice ?? null, priceOk, qtyOk,
    };
  });

  // --- duplicates, including the same invoice sent to another hotel ---
  if (supplier) {
    for (const prev of earlier) {
      const p = prev.data;
      if (resolveSupplier(p, ref)?.id !== supplier.id) continue;
      const prevProp = resolveProperty(p.billToProperty, ref);
      const sameNumber = normInvoiceNo(p.invoiceNumber) === normInvoiceNo(inv.invoiceNumber);
      const near =
        !sameNumber &&
        Math.abs(p.total - inv.total) <= Math.max(p.total, inv.total) * NEAR_DUP_AMOUNT &&
        daysBetween(p.invoiceDate, inv.invoiceDate) <= NEAR_DUP_DAYS &&
        lineOverlap(p, inv) >= NEAR_DUP_LINE_OVERLAP;
      if (!sameNumber && !near) continue;
      const what = sameNumber ? `Same invoice number (${inv.invoiceNumber})` : `Same supplier, amount (${money(inv.total)}) and items as ${p.invoiceNumber}`;
      if (prevProp && billedPropertyId && prevProp !== billedPropertyId) {
        flags.push({ type: "cross_property_duplicate", reason: `${what} was already billed to ${propName(prevProp)} on ${day(prev.receivedAt)}.`, refs: [prev.id] });
      } else {
        flags.push({ type: "duplicate", reason: `${what} already received on ${day(prev.receivedAt)} for the same hotel.`, refs: [prev.id] });
      }
      break; // one duplicate flag is enough; the earliest match is the original
    }
  }

  // Most decisive first: a duplicate decides the outcome regardless of anything else.
  flags.sort((a, b) => FLAG_ORDER.indexOf(a.type) - FLAG_ORDER.indexOf(b.type));
  return { supplier, billedPropertyId, po, receipt, lines, flags };
}

/** Share of line items (by SKU or description, with quantity) that appear on both invoices. */
function lineOverlap(a: ExtractedInvoice, b: ExtractedInvoice): number {
  const key = (l: ExtractedInvoice["lines"][number]) => `${l.sku ?? fold(l.description)}|${l.quantity}`;
  const ka = new Set(a.lines.map(key));
  const shared = b.lines.filter((l) => ka.has(key(l))).length;
  return shared / Math.max(a.lines.length, b.lines.length);
}

/** Run the match over a whole inbox, oldest first, so duplicates are always flagged on the later copy. */
export function matchAll<T extends { id: string; receivedAt: string; data: ExtractedInvoice }>(items: T[], ref: Reference): Record<string, MatchResult> {
  const sorted = [...items].sort((a, b) => a.receivedAt.localeCompare(b.receivedAt) || a.id.localeCompare(b.id));
  const out: Record<string, MatchResult> = {};
  sorted.forEach((it, i) => {
    out[it.id] = matchInvoice(it.data, ref, sorted.slice(0, i));
  });
  return out;
}
