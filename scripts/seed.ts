/**
 * Synthetic data generator. Deterministic: same seed → same files.
 *
 *   npm run seed
 *
 * Writes:
 *   data/reference.json   properties, suppliers, purchase orders, goods receipts
 *   data/invoices.json    the inbox (30 invoices) + ground-truth extraction per invoice
 *   data/labels.json      expected flags per invoice (the eval's answer key)
 *   public/invoices/*.pdf one PDF per invoice, 3 different layouts
 *
 * All companies, people and numbers are invented.
 */
import fs from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import type {
  ExtractedInvoice,
  FlagType,
  GoodsReceipt,
  Property,
  PropertyId,
  PurchaseOrder,
  SeedInvoice,
  Supplier,
  SupplierCategory,
} from "../src/lib/types";

const ROOT = path.resolve(__dirname, "..");
const r2 = (n: number) => Math.round(n * 100) / 100;

// ---------- deterministic RNG ----------
let state = 20261207;
const rand = () => {
  state = (state * 1664525 + 1013904223) % 4294967296;
  return state / 4294967296;
};
const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
const sample = <T,>(xs: T[], n: number) => {
  const copy = [...xs];
  const out: T[] = [];
  while (out.length < n && copy.length) out.push(copy.splice(Math.floor(rand() * copy.length), 1)[0]);
  return out;
};
const addDays = (iso: string, d: number) => {
  const t = new Date(iso + "T00:00:00Z");
  t.setUTCDate(t.getUTCDate() + d);
  return t.toISOString().slice(0, 10);
};

// ---------- reference data ----------
const ccFor = (p: PropertyId) => [
  { code: `${p}-FB`, name: "F&B Kitchen" },
  { code: `${p}-HK`, name: "Housekeeping" },
  { code: `${p}-MT`, name: "Maintenance" },
  { code: `${p}-EN`, name: "Energy & Utilities" },
];

const properties: Property[] = [
  { id: "HVL", name: "Harbour Hotel Valencia", city: "Valencia", country: "ES", costCentres: ccFor("HVL") },
  { id: "OTL", name: "Old Town Lisbon", city: "Lisboa", country: "PT", costCentres: ccFor("OTL") },
  { id: "RSP", name: "Riverside Porto", city: "Porto", country: "PT", costCentres: ccFor("RSP") },
];
const propAddress: Record<PropertyId, string[]> = {
  HVL: ["Harbour Hotel Valencia", "Carrer del Moll 14", "46024 Valencia, España"],
  OTL: ["Old Town Lisbon", "Rua das Escadinhas 7", "1100-221 Lisboa, Portugal"],
  RSP: ["Riverside Porto", "Cais da Ribeira 52", "4050-510 Porto, Portugal"],
};

type CatalogItem = { sku: string; description: string; unit: string; price: number; qty: [number, number] };
type SupplierDef = Supplier & {
  vatRate: number;
  catalog: CatalogItem[];
  address: string[];
  numberFmt: (n: number) => string;
  layout: "classic" | "fatura" | "utility";
  lang: "es" | "pt";
  /** Spelling printed on invoices — deliberately not always the master-data name. */
  printedName: string;
};

const suppliers: SupplierDef[] = [
  {
    id: "S-HUE", name: "Huerta Azahar Distribución S.L.", aliases: ["Huerta Azahar"], taxId: "ESB98765432",
    category: "food", country: "ES", vatRate: 10, layout: "classic", lang: "es",
    printedName: "Huerta Azahar Distrib. S.L.",
    address: ["Polígono Mercavalencia, Nave 31", "46013 Valencia"],
    numberFmt: (n) => `HA-2026-${String(n).padStart(4, "0")}`,
    catalog: [
      { sku: "TOM-01", description: "Tomate pera", unit: "kg", price: 1.85, qty: [20, 60] },
      { sku: "NAR-02", description: "Naranja de Valencia", unit: "kg", price: 1.2, qty: [30, 80] },
      { sku: "LEC-03", description: "Lechuga romana", unit: "ud", price: 0.95, qty: [24, 60] },
      { sku: "ACE-04", description: "Aceite de oliva virgen extra 5 L", unit: "ud", price: 32.5, qty: [2, 8] },
      { sku: "ARR-05", description: "Arroz bomba", unit: "kg", price: 3.4, qty: [10, 30] },
      { sku: "POL-06", description: "Pollo de corral", unit: "kg", price: 6.9, qty: [15, 40] },
    ],
  },
  {
    id: "S-RIA", name: "Pescados Ria Dourada Lda.", aliases: ["Ria Dourada"], taxId: "PT509876123",
    category: "food", country: "PT", vatRate: 6, layout: "fatura", lang: "pt",
    printedName: "PESCADOS RIA DOURADA, LDA",
    address: ["Lota de Matosinhos, Armazém 4", "4450-718 Matosinhos"],
    numberFmt: (n) => `FT RD2026/${n}`,
    catalog: [
      { sku: "BAC-01", description: "Bacalhau demolhado", unit: "kg", price: 14.8, qty: [8, 25] },
      { sku: "SAR-02", description: "Sardinha fresca", unit: "kg", price: 6.2, qty: [10, 30] },
      { sku: "POL-03", description: "Polvo", unit: "kg", price: 16.5, qty: [5, 15] },
      { sku: "DOU-04", description: "Dourada de aquacultura", unit: "kg", price: 11.4, qty: [6, 20] },
      { sku: "CAM-05", description: "Camarão 30/40", unit: "kg", price: 19.9, qty: [3, 10] },
    ],
  },
  {
    id: "S-SBR", name: "Linhos Serra Branca Lda.", aliases: [], taxId: "PT514223877",
    category: "linen", country: "PT", vatRate: 23, layout: "fatura", lang: "pt",
    printedName: "Linhos Serra Branca Lda.",
    address: ["Rua da Fiação 88", "4800-123 Guimarães"],
    numberFmt: (n) => `SB-26-${String(n).padStart(4, "0")}`,
    catalog: [
      { sku: "LEN-01", description: "Lençol casal 240x280 percal", unit: "un", price: 18.5, qty: [20, 60] },
      { sku: "TOA-02", description: "Toalha de banho 600 g", unit: "un", price: 9.8, qty: [30, 90] },
      { sku: "FRO-03", description: "Fronha 50x80", unit: "un", price: 4.2, qty: [40, 120] },
      { sku: "ROU-04", description: "Roupão algodão", unit: "un", price: 24, qty: [10, 30] },
    ],
  },
  {
    id: "S-BRI", name: "Lavandería Brisa Marina S.L.", aliases: ["Brisa Marina"], taxId: "ESB46112233",
    category: "laundry", country: "ES", vatRate: 21, layout: "classic", lang: "es",
    printedName: "Lavandería Brisa Marina S.L.",
    address: ["Carrer de la Mar Xica 9", "46011 Valencia"],
    numberFmt: (n) => `BM/26/${String(n).padStart(3, "0")}`,
    catalog: [
      { sku: "LAV-01", description: "Lavado y planchado ropa de cama", unit: "kg", price: 1.45, qty: [300, 700] },
      { sku: "LAV-02", description: "Lavado toallas", unit: "kg", price: 1.3, qty: [200, 500] },
      { sku: "LAV-03", description: "Mantelería restaurante", unit: "kg", price: 1.6, qty: [60, 160] },
    ],
  },
  {
    id: "S-TEJ", name: "Oficina Tejo Manutenção Lda.", aliases: ["Oficina Tejo"], taxId: "PT516554090",
    category: "maintenance", country: "PT", vatRate: 23, layout: "classic", lang: "pt",
    printedName: "Oficina Tejo Manutenção Lda.",
    address: ["Av. Infante D. Henrique 301", "1950-421 Lisboa"],
    numberFmt: (n) => `FT OT2026/${n}`,
    catalog: [
      { sku: "MAN-01", description: "Mão de obra técnico", unit: "h", price: 32, qty: [4, 16] },
      { sku: "MAN-02", description: "Revisão AVAC trimestral", unit: "un", price: 180, qty: [1, 2] },
      { sku: "MAN-03", description: "Substituição de torneira", unit: "un", price: 65, qty: [1, 6] },
      { sku: "MAN-04", description: "Material elétrico diverso", unit: "un", price: 45, qty: [1, 4] },
    ],
  },
  {
    id: "S-COR", name: "Corriente Clara Energía S.A.", aliases: ["Corriente Clara"], taxId: "ESA28334455",
    category: "energy", country: "ES", vatRate: 21, layout: "utility", lang: "es",
    printedName: "CORRIENTE CLARA ENERGÍA, S.A.",
    address: ["Paseo de la Alameda 40", "46023 Valencia"],
    numberFmt: (n) => `CC-ES-26-${String(n).padStart(6, "0")}`,
    catalog: [
      { sku: "ENE-01", description: "Energía activa", unit: "kWh", price: 0.142, qty: [38000, 52000] },
      { sku: "ENE-02", description: "Término de potencia", unit: "kW/mes", price: 3.8, qty: [250, 250] },
    ],
  },
];
const sup = (id: string) => suppliers.find((s) => s.id === id)!;
const ccCode: Record<SupplierCategory, string> = { food: "FB", linen: "HK", laundry: "HK", maintenance: "MT", energy: "EN" };

// ---------- invoice specs ----------
type Problem =
  | { kind: "quantity"; sku: string; received: number; billed: number }
  | { kind: "price"; sku: string; billedPrice: number }
  | { kind: "duplicate_of"; of: string }
  | { kind: "cross_property_copy_of"; of: string; billTo: PropertyId }
  | { kind: "wrong_property"; billTo: PropertyId }
  | { kind: "wrong_cost_centre"; printed: string }
  | { kind: "missing_po" };

type Spec = { id: string; supplier: string; property: PropertyId; day: number; problem?: Problem; printCc?: boolean };

const specs: Spec[] = [
  // Harbour Hotel Valencia
  { id: "inv-01", supplier: "S-HUE", property: "HVL", day: 2 },
  { id: "inv-02", supplier: "S-COR", property: "HVL", day: 3 },
  { id: "inv-03", supplier: "S-BRI", property: "HVL", day: 4, printCc: true },
  { id: "inv-04", supplier: "S-HUE", property: "HVL", day: 6, problem: { kind: "quantity", sku: "POL-06", received: 32, billed: 40 } },
  { id: "inv-05", supplier: "S-BRI", property: "HVL", day: 9, problem: { kind: "price", sku: "LAV-01", billedPrice: 1.65 } },
  { id: "inv-06", supplier: "S-HUE", property: "HVL", day: 11 },
  { id: "inv-07", supplier: "S-COR", property: "HVL", day: 13 },
  { id: "inv-08", supplier: "S-BRI", property: "HVL", day: 15 },
  { id: "inv-09", supplier: "S-HUE", property: "HVL", day: 17, problem: { kind: "missing_po" } },
  { id: "inv-10", supplier: "S-COR", property: "HVL", day: 19 },
  // Old Town Lisbon
  { id: "inv-11", supplier: "S-RIA", property: "OTL", day: 2 },
  { id: "inv-12", supplier: "S-SBR", property: "OTL", day: 3 },
  { id: "inv-13", supplier: "S-TEJ", property: "OTL", day: 5, printCc: true },
  { id: "inv-14", supplier: "S-RIA", property: "OTL", day: 7, problem: { kind: "price", sku: "BAC-01", billedPrice: 15.9 } },
  { id: "inv-15", supplier: "S-TEJ", property: "OTL", day: 9, problem: { kind: "wrong_cost_centre", printed: "OTL-FB" } },
  { id: "inv-16", supplier: "S-SBR", property: "OTL", day: 10 },
  { id: "inv-17", supplier: "S-RIA", property: "OTL", day: 12 },
  { id: "inv-18", supplier: "S-TEJ", property: "OTL", day: 14 },
  { id: "inv-19", supplier: "S-RIA", property: "OTL", day: 16 },
  // Riverside Porto
  { id: "inv-21", supplier: "S-RIA", property: "RSP", day: 2 },
  { id: "inv-22", supplier: "S-SBR", property: "RSP", day: 4 },
  { id: "inv-23", supplier: "S-TEJ", property: "RSP", day: 5, printCc: true },
  { id: "inv-24", supplier: "S-RIA", property: "RSP", day: 8 },
  { id: "inv-25", supplier: "S-SBR", property: "RSP", day: 10 },
  { id: "inv-26", supplier: "S-TEJ", property: "RSP", day: 12 },
  { id: "inv-27", supplier: "S-RIA", property: "OTL", day: 13, problem: { kind: "wrong_property", billTo: "RSP" } },
  { id: "inv-28", supplier: "S-SBR", property: "RSP", day: 15 },
  { id: "inv-29", supplier: "S-RIA", property: "RSP", day: 18 },
  // Re-sent and cross-billed copies (no PO of their own)
  { id: "inv-20", supplier: "S-SBR", property: "RSP", day: 11, problem: { kind: "cross_property_copy_of", of: "inv-25", billTo: "OTL" } },
  { id: "inv-30", supplier: "S-TEJ", property: "RSP", day: 16, problem: { kind: "duplicate_of", of: "inv-23" } },
];

// ---------- build ----------
const pos: PurchaseOrder[] = [];
const receipts: GoodsReceipt[] = [];
const truth: Record<string, ExtractedInvoice> = {};
const inbox: SeedInvoice[] = [];
const labels: Record<string, { flags: FlagType[]; planted: string | null }> = {};
const counters: Record<string, number> = { "S-HUE": 412, "S-RIA": 1180, "S-SBR": 233, "S-BRI": 87, "S-TEJ": 640, "S-COR": 118432 };
const poCounter: Record<string, number> = {};
const pdfLayout: Record<string, SupplierDef> = {};

const day = (d: number) => `2026-11-${String(d).padStart(2, "0")}`;

for (const s of specs) {
  const S = sup(s.supplier);
  const p = s.problem;
  let invoice: ExtractedInvoice;
  let billTo: PropertyId = s.property;
  let receivedAt: string;
  let expected: FlagType[] = [];
  let planted: string | null = null;

  if (p?.kind === "duplicate_of" || p?.kind === "cross_property_copy_of") {
    const base = truth[p.of];
    billTo = p.kind === "cross_property_copy_of" ? p.billTo : s.property;
    invoice = { ...structuredClone(base), billToProperty: properties.find((x) => x.id === billTo)!.name };
    // Copies always arrive after the original, so "the later one is the duplicate" holds.
    receivedAt = addDays(inbox.find((i) => i.id === p.of)!.receivedAt, s.day % 3 + 2);
    if (p.kind === "duplicate_of") {
      expected = ["duplicate"];
      planted = `Re-sent copy of ${p.of} (same supplier, same invoice number, same property).`;
    } else {
      expected = ["cross_property_duplicate", "wrong_property"];
      planted = `Same invoice as ${p.of} (billed to ${s.property}), also sent to ${billTo}; the PO belongs to ${s.property}.`;
    }
  } else {
    const orderDate = day(s.day);
    const items = S.category === "energy" ? S.catalog : sample(S.catalog, int(2, Math.min(4, S.catalog.length)));
    const lines = items.map((it) => ({ sku: it.sku, description: it.description, unit: it.unit, quantity: int(...it.qty), unitPrice: it.price }));
    if (p?.kind === "quantity") {
      const l = lines.find((x) => x.sku === p.sku) ?? (lines.push({ ...S.catalog.find((c) => c.sku === p.sku)!, quantity: 0, unitPrice: S.catalog.find((c) => c.sku === p.sku)!.price }), lines[lines.length - 1]);
      l.quantity = p.billed;
    }
    if (p?.kind === "price" && !lines.find((x) => x.sku === p.sku)) {
      const c = S.catalog.find((x) => x.sku === p.sku)!;
      lines.push({ sku: c.sku, description: c.description, unit: c.unit, quantity: int(...c.qty), unitPrice: c.price });
    }

    const cc = `${s.property}-${ccCode[S.category]}`;
    let poId: string | null = null;
    if (p?.kind !== "missing_po") {
      poCounter[s.property] = (poCounter[s.property] ?? 0) + 1;
      poId = `PO-${s.property}-2611-${String(poCounter[s.property]).padStart(3, "0")}`;
      pos.push({ id: poId, supplierId: S.id, propertyId: s.property, costCentre: cc, date: orderDate, lines: lines.map((l) => ({ ...l })) });
      receipts.push({
        id: poId.replace("PO-", "GR-"),
        poId,
        propertyId: s.property,
        date: addDays(orderDate, int(1, 2)),
        lines: lines.map((l) => ({ sku: l.sku, quantityReceived: p?.kind === "quantity" && l.sku === p.sku ? p.received : l.quantity })),
      });
    }

    if (p?.kind === "wrong_property") billTo = p.billTo;
    const invLines = lines.map((l) => {
      const price = p?.kind === "price" && l.sku === p.sku ? p.billedPrice : l.unitPrice;
      return { description: l.description, sku: l.sku, quantity: l.quantity, unit: l.unit, unitPrice: price, lineTotal: r2(l.quantity * price) };
    });
    const subtotal = r2(invLines.reduce((a, l) => a + l.lineTotal, 0));
    const vatAmount = r2((subtotal * S.vatRate) / 100);
    counters[S.id] += int(3, 19);
    const invDate = addDays(orderDate, int(2, 5));
    receivedAt = addDays(invDate, int(1, 2));
    const printCc = s.printCc || p?.kind === "wrong_cost_centre";
    invoice = {
      supplierName: S.printedName,
      supplierTaxId: S.taxId,
      invoiceNumber: S.numberFmt(counters[S.id]),
      invoiceDate: invDate,
      billToProperty: properties.find((x) => x.id === billTo)!.name,
      poNumber: poId,
      costCentre: p?.kind === "wrong_cost_centre" ? p.printed : printCc ? cc : null,
      currency: "EUR",
      lines: invLines,
      subtotal,
      vatRate: S.vatRate,
      vatAmount,
      total: r2(subtotal + vatAmount),
    };

    if (p?.kind === "quantity") { expected = ["quantity_mismatch"]; planted = `Billed ${p.billed} ${p.sku}, received ${p.received}.`; }
    if (p?.kind === "price") { expected = ["price_mismatch"]; planted = `${p.sku} billed at ${p.billedPrice}, PO price lower.`; }
    if (p?.kind === "wrong_property") { expected = ["wrong_property"]; planted = `Billed to ${billTo}; PO and receipt are ${s.property}.`; }
    if (p?.kind === "wrong_cost_centre") { expected = ["wrong_cost_centre"]; planted = `Coded to ${p.printed}; PO cost centre is ${cc}.`; }
    if (p?.kind === "missing_po") { expected = ["missing_po"]; planted = "No PO reference and no open PO for this supplier."; }
  }

  truth[s.id] = invoice;
  pdfLayout[s.id] = S;
  inbox.push({ id: s.id, file: `/invoices/${s.id}.pdf`, receivedAt, inboxPropertyId: billTo });
  labels[s.id] = { flags: expected, planted };
}

inbox.sort((a, b) => a.receivedAt.localeCompare(b.receivedAt) || a.id.localeCompare(b.id));

// ---------- PDFs ----------
const T = {
  es: { invoice: "FACTURA", no: "Nº factura", date: "Fecha", billTo: "Facturar a", po: "Su pedido", cc: "Centro de coste", desc: "Descripción", ref: "Ref.", qty: "Cant.", unit: "Ud.", price: "Precio", amount: "Importe", sub: "Base imponible", vat: "IVA", total: "TOTAL", tax: "CIF", due: "Vencimiento: 30 días" },
  pt: { invoice: "FATURA", no: "Fatura n.º", date: "Data", billTo: "Cliente", po: "Ref. encomenda", cc: "Centro de custo", desc: "Descrição", ref: "Ref.", qty: "Qtd.", unit: "Un.", price: "Preço", amount: "Valor", sub: "Total ilíquido", vat: "IVA", total: "TOTAL", tax: "NIF", due: "Pagamento a 30 dias" },
};
const fmt = (n: number, lang: "es" | "pt", d = 2) => n.toLocaleString(lang === "es" ? "es-ES" : "pt-PT", { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtDate = (iso: string) => { const [y, m, d] = iso.split("-"); return `${d}/${m}/${y}`; };

function writePdf(id: string, inv: ExtractedInvoice, S: SupplierDef): Promise<void> {
  const out = path.join(ROOT, "public/invoices", `${id}.pdf`);
  const doc = new PDFDocument({ size: "A4", margin: 50, info: { Title: `${inv.invoiceNumber}`, Author: "Synthetic data — Payables Co-pilot" } });
  const stream = fs.createWriteStream(out);
  doc.pipe(stream);
  const t = T[S.lang];
  const L = S.lang;
  const billProp = properties.find((p) => p.name === inv.billToProperty)!;
  const priceDigits = S.category === "energy" ? 3 : 2;

  if (S.layout === "fatura") {
    doc.font("Helvetica-Bold").fontSize(15).text(inv.supplierName, 50, 50);
    doc.font("Helvetica").fontSize(9).text(S.address.join("\n")).text(`${t.tax} ${inv.supplierTaxId}`);
    doc.font("Helvetica-Bold").fontSize(20).text(t.invoice, 350, 50, { width: 195, align: "right" });
    doc.font("Helvetica").fontSize(10).text(`${t.no} ${inv.invoiceNumber}`, 350, 78, { width: 195, align: "right" })
      .text(`${t.date}: ${fmtDate(inv.invoiceDate)}`, { width: 195, align: "right" });
    doc.rect(330, 120, 215, 70).stroke("#999999");
    doc.fontSize(8).fillColor("#555555").text(t.billTo.toUpperCase(), 340, 127).fillColor("#000000");
    doc.fontSize(10).text(propAddress[billProp.id].join("\n"), 340, 140);
    let y = 210;
    if (inv.poNumber) { doc.fontSize(9).text(`${t.po}: ${inv.poNumber}`, 50, y); y += 14; }
    if (inv.costCentre) { doc.fontSize(9).text(`${t.cc}: ${inv.costCentre}`, 50, y); y += 14; }
    table(doc, inv, t, L, y + 16, priceDigits);
  } else if (S.layout === "utility") {
    doc.rect(0, 0, 595, 70).fill("#1f3a5f");
    doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(16).text(inv.supplierName, 50, 22);
    doc.font("Helvetica").fontSize(9).text(`${t.tax} ${inv.supplierTaxId} · ${S.address.join(", ")}`, 50, 44).fillColor("#000000");
    doc.font("Helvetica-Bold").fontSize(13).text(`${t.invoice} DE ELECTRICIDAD`, 50, 95);
    doc.font("Helvetica").fontSize(10)
      .text(`${t.no}: ${inv.invoiceNumber}`, 50, 118)
      .text(`${t.date}: ${fmtDate(inv.invoiceDate)}`)
      .text(`Periodo: 01/11/2026 – 30/11/2026`)
      .text(`CUPS: ES0021000012345678XY`);
    doc.text(`Titular: ${propAddress[billProp.id].join(", ")}`, 300, 118, { width: 245 });
    if (inv.poNumber) doc.text(`Pedido cliente: ${inv.poNumber}`, 300, 160, { width: 245 });
    table(doc, inv, t, L, 210, priceDigits);
  } else {
    doc.font("Helvetica-Bold").fontSize(22).text(t.invoice, 50, 50);
    doc.font("Helvetica").fontSize(10).text(`${t.no}: ${inv.invoiceNumber}`, 50, 80).text(`${t.date}: ${fmtDate(inv.invoiceDate)}`);
    if (inv.poNumber) doc.text(`${t.po}: ${inv.poNumber}`);
    if (inv.costCentre) doc.text(`${t.cc}: ${inv.costCentre}`);
    doc.font("Helvetica-Bold").fontSize(11).text(inv.supplierName, 330, 50, { width: 215, align: "right" });
    doc.font("Helvetica").fontSize(9).text([...S.address, `${t.tax}: ${inv.supplierTaxId}`].join("\n"), 330, 66, { width: 215, align: "right" });
    doc.font("Helvetica-Bold").fontSize(9).text(t.billTo, 50, 160);
    doc.font("Helvetica").fontSize(10).text(propAddress[billProp.id].join("\n"), 50, 173);
    table(doc, inv, t, L, 240, priceDigits);
  }

  doc.fontSize(7).fillColor("#888888").text("Synthetic invoice for a portfolio demo. Not a real company or transaction.", 50, 790, { width: 495, align: "center" });
  doc.end();
  return new Promise((res) => stream.on("finish", () => res()));
}

function table(doc: PDFKit.PDFDocument, inv: ExtractedInvoice, t: typeof T.es, L: "es" | "pt", y0: number, pd: number) {
  const cols = [50, 105, 300, 360, 400, 470];
  doc.font("Helvetica-Bold").fontSize(9);
  doc.text(t.ref, cols[0], y0).text(t.desc, cols[1], y0, { width: 190 })
    .text(t.qty, cols[2], y0, { width: 50, align: "right" }).text(t.unit, cols[3] + 8, y0)
    .text(t.price, cols[4], y0, { width: 60, align: "right" }).text(t.amount, cols[5], y0, { width: 75, align: "right" });
  doc.moveTo(50, y0 + 14).lineTo(545, y0 + 14).stroke("#cccccc");
  doc.font("Helvetica").fontSize(9);
  let y = y0 + 22;
  for (const l of inv.lines) {
    doc.text(l.sku ?? "", cols[0], y).text(l.description, cols[1], y, { width: 190 })
      .text(fmt(l.quantity, L, Number.isInteger(l.quantity) ? 0 : 2), cols[2], y, { width: 50, align: "right" })
      .text(l.unit ?? "", cols[3] + 8, y)
      .text(fmt(l.unitPrice, L, pd), cols[4], y, { width: 60, align: "right" })
      .text(fmt(l.lineTotal, L), cols[5], y, { width: 75, align: "right" });
    y += 18;
  }
  doc.moveTo(330, y + 6).lineTo(545, y + 6).stroke("#cccccc");
  y += 14;
  const row = (label: string, val: string, bold = false) => {
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(bold ? 11 : 9).text(label, 330, y, { width: 130 }).text(val, 460, y, { width: 85, align: "right" });
    y += bold ? 18 : 14;
  };
  row(t.sub, `${fmt(inv.subtotal, L)} €`);
  row(`${t.vat} ${inv.vatRate}%`, `${fmt(inv.vatAmount, L)} €`);
  row(t.total, `${fmt(inv.total, L)} €`, true);
  doc.font("Helvetica").fontSize(8).fillColor("#555555").text(t.due, 50, y + 20).fillColor("#000000");
}

async function main() {
  fs.mkdirSync(path.join(ROOT, "data"), { recursive: true });
  fs.mkdirSync(path.join(ROOT, "public/invoices"), { recursive: true });
  const masterSuppliers: Supplier[] = suppliers.map(({ id, name, aliases, taxId, category, country }) => ({ id, name, aliases, taxId, category, country }));
  fs.writeFileSync(path.join(ROOT, "data/reference.json"), JSON.stringify({ properties, suppliers: masterSuppliers, purchaseOrders: pos, goodsReceipts: receipts }, null, 2));
  fs.writeFileSync(path.join(ROOT, "data/invoices.json"), JSON.stringify(inbox.map((i) => ({ ...i, groundTruth: truth[i.id] })), null, 2));
  fs.writeFileSync(path.join(ROOT, "data/labels.json"), JSON.stringify(labels, null, 2));
  for (const i of inbox) await writePdf(i.id, truth[i.id], pdfLayout[i.id]);
  const problems = Object.values(labels).filter((l) => l.flags.length).length;
  console.log(`${inbox.length} invoices, ${pos.length} POs, ${receipts.length} receipts, ${problems} with planted problems (${Math.round((problems / inbox.length) * 100)}%)`);
}
main();
