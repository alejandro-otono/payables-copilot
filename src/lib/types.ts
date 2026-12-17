import { z } from "zod";

// ---------- Reference data ----------

export type PropertyId = "HVL" | "OTL" | "RSP";

export interface Property {
  id: PropertyId;
  name: string;
  city: string;
  country: "ES" | "PT";
  costCentres: { code: string; name: string }[];
}

export type SupplierCategory = "food" | "linen" | "laundry" | "maintenance" | "energy";

export interface Supplier {
  id: string;
  name: string;
  /** Other spellings seen on invoices. Used by deterministic fuzzy matching. */
  aliases: string[];
  taxId: string;
  category: SupplierCategory;
  country: "ES" | "PT";
}

export interface POLine {
  sku: string;
  description: string;
  unit: string;
  quantity: number;
  unitPrice: number;
}

export interface PurchaseOrder {
  id: string; // e.g. PO-HVL-2611-004
  supplierId: string;
  propertyId: PropertyId;
  costCentre: string;
  date: string; // ISO
  lines: POLine[];
}

export interface GoodsReceipt {
  id: string;
  poId: string;
  propertyId: PropertyId;
  date: string;
  lines: { sku: string; quantityReceived: number }[];
}

// ---------- Invoice extraction (what Claude returns) ----------

export const InvoiceLineSchema = z.object({
  description: z.string().min(1),
  sku: z.string().nullable(),
  quantity: z.number().positive(),
  unit: z.string().nullable(),
  unitPrice: z.number().nonnegative(),
  lineTotal: z.number().nonnegative(),
});

export const ExtractedInvoiceSchema = z.object({
  supplierName: z.string().min(1),
  supplierTaxId: z.string().nullable(),
  invoiceNumber: z.string().min(1),
  invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "ISO date expected"),
  billToProperty: z.string().min(1),
  poNumber: z.string().nullable(),
  costCentre: z.string().nullable(),
  currency: z.string().length(3),
  lines: z.array(InvoiceLineSchema).min(1),
  subtotal: z.number().nonnegative(),
  vatRate: z.number().min(0).max(30),
  vatAmount: z.number().nonnegative(),
  total: z.number().nonnegative(),
});

export type ExtractedInvoice = z.infer<typeof ExtractedInvoiceSchema>;
export type InvoiceLine = z.infer<typeof InvoiceLineSchema>;

/** Field keys that carry a confidence score in the UI. */
export const SCORED_FIELDS = [
  "supplierName",
  "invoiceNumber",
  "invoiceDate",
  "billToProperty",
  "poNumber",
  "costCentre",
  "lines",
  "vatAmount",
  "total",
] as const;
export type ScoredField = (typeof SCORED_FIELDS)[number];

export interface FieldResult {
  confidence: number; // 0–1, model-reported. A hint, not a probability.
  /** Why this field needs a human look: failed schema, failed arithmetic, or low confidence. */
  reviewReasons: string[];
}

export interface Extraction {
  data: ExtractedInvoice;
  fields: Record<ScoredField, FieldResult>;
  /** "model": read from the PDF by Claude. "answer-key": no usable reading, so the demo shows the generator's data and says so. */
  source: "model" | "answer-key";
  /** Set when a reading was attempted and failed. */
  error?: string;
  model?: string;
  costUsd?: number;
  latencyMs?: number;
}

// ---------- Matching ----------

export type FlagType =
  | "price_mismatch"
  | "quantity_mismatch"
  | "duplicate"
  | "cross_property_duplicate"
  | "wrong_property"
  | "wrong_cost_centre"
  | "missing_po";

export interface Flag {
  type: FlagType;
  /** One plain-language sentence. Numbers come from code, never from the model. */
  reason: string;
  /** Ids of related records (PO, receipt, other invoice) to show as evidence. */
  refs?: string[];
}

// ---------- Invoices in the inbox ----------

export interface SeedInvoice {
  id: string; // internal id, e.g. inv-07
  file: string; // /invoices/inv-07.pdf
  receivedAt: string;
  /** Property whose inbox it landed in. */
  inboxPropertyId: PropertyId;
}

export type DecisionAction = "approved" | "rejected" | "reassigned";

export interface Decision {
  action: DecisionAction;
  reassignTo?: { propertyId: PropertyId; costCentre: string };
  note?: string;
  at: string;
}
