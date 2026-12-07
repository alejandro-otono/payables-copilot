import reference from "../../data/reference.json";
import invoices from "../../data/invoices.json";
import type { ExtractedInvoice, GoodsReceipt, Property, PropertyId, PurchaseOrder, SeedInvoice, Supplier } from "./types";

export const properties = reference.properties as Property[];
export const suppliers = reference.suppliers as Supplier[];
export const purchaseOrders = reference.purchaseOrders as PurchaseOrder[];
export const goodsReceipts = reference.goodsReceipts as GoodsReceipt[];

export type InboxInvoice = SeedInvoice & { groundTruth: ExtractedInvoice };
export const inbox = invoices as InboxInvoice[];

export const propertyById = (id: PropertyId) => properties.find((p) => p.id === id)!;

export const eur = (n: number) => n.toLocaleString("en-GB", { style: "currency", currency: "EUR" });
