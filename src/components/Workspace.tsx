"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDecisions } from "@/lib/decisions";
import type { Decision, Extraction, Property, PropertyId, ScoredField, SeedInvoice } from "@/lib/types";
import { FLAG_LABEL, type MatchResult } from "@/lib/match";

type Inv = SeedInvoice & { extraction: Extraction };
type Filter = "open" | "flagged" | "decided" | "all";

const eur = (n: number) => n.toLocaleString("en-GB", { style: "currency", currency: "EUR" });
const shortDate = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" });

function StatusChip({ d, issues = 0 }: { d?: Decision; issues?: number }) {
  const base = "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium whitespace-nowrap";
  if (!d && issues > 0) return <span className={`${base} bg-amber-50 text-amber-900 ring-1 ring-inset ring-amber-700/40`}>⚠ {issues} {issues === 1 ? "issue" : "issues"}</span>;
  if (!d) return <span className={`${base} bg-stone-100 text-stone-700 ring-1 ring-inset ring-stone-300`}>Ready</span>;
  if (d.action === "approved") return <span className={`${base} bg-green-50 text-green-900 ring-1 ring-inset ring-green-700/30`}>✓ Approved</span>;
  if (d.action === "rejected") return <span className={`${base} bg-red-50 text-red-900 ring-1 ring-inset ring-red-700/30`}>✕ Rejected</span>;
  return <span className={`${base} bg-blue-50 text-blue-900 ring-1 ring-inset ring-blue-700/30`}>→ Reassigned to {d.reassignTo?.propertyId}</span>;
}

/** Fields to check. A failed reading counts as one, so it never shows up as ready. */
const needsReview = (x: Extraction) => (x.error ? 1 : 0) + Object.values(x.fields).filter((f) => f.reviewReasons.length > 0).length;

/** What the reading is based on. Never lets answer-key data pass as AI output. */
function SourceNote({ x, fieldAccuracy }: { x: Extraction; fieldAccuracy: number | null }) {
  if (x.source === "answer-key") {
    return <p className="mb-2 text-xs text-stone-600">{x.error ? "Claude couldn't read this invoice, so this is" : "Not read by AI yet:"} the demo&apos;s answer key.</p>;
  }
  const n = needsReview(x);
  return (
    <p className="mb-2 text-xs text-stone-600">
      Read from the PDF by {x.model}{x.costUsd !== undefined && <> for ${x.costUsd.toFixed(4)}</>}.{" "}
      {n === 0 ? "No fields need a second look." : `${n} ${n === 1 ? "field needs" : "fields need"} a second look.`}
      {fieldAccuracy !== null && <> Across all demo invoices, {(fieldAccuracy * 100).toFixed(1)}% of fields match the answer key.</>}
    </p>
  );
}

function ReviewNote({ reasons }: { reasons: string[] }) {
  if (!reasons.length) return null;
  return <span className="mt-0.5 block text-xs text-amber-900"><span className="font-medium">Check against the PDF:</span> {reasons.join(" ")}</span>;
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="ml-1.5 rounded border border-current/30 px-1 font-mono text-[11px] leading-4 opacity-80">{children}</kbd>;
}

export default function Workspace({ invoices, properties, matches, fieldAccuracy }: { invoices: Inv[]; properties: Property[]; matches: Record<string, MatchResult>; fieldAccuracy: number | null }) {
  /** Match flags plus fields Claude may have misread. Either way a person has to look. */
  const issuesOf = useCallback((i: Inv) => matches[i.id].flags.length + needsReview(i.extraction), [matches]);
  const { decisions, decide, undo, reset } = useDecisions();
  const [filter, setFilter] = useState<Filter>("open");
  const [hotel, setHotel] = useState<PropertyId | "all">("all");
  const [selectedId, setSelectedId] = useState<string>(invoices[0].id);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  // Deep link: ?inv=inv-04
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("inv");
    if (id && invoices.some((i) => i.id === id)) {
      setSelectedId(id);
      setFilter("all");
    }
  }, [invoices]);
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("inv", selectedId);
    window.history.replaceState(null, "", url);
  }, [selectedId]);

  const visible = useMemo(
    () =>
      invoices.filter((i) => {
        if (hotel !== "all" && i.inboxPropertyId !== hotel) return false;
        if (filter === "open") return !decisions[i.id] || i.id === selectedId; // keep the current one visible after deciding
        if (filter === "flagged") return (!decisions[i.id] && issuesOf(i) > 0) || i.id === selectedId;
        if (filter === "decided") return !!decisions[i.id];
        return true;
      }),
    [invoices, hotel, filter, decisions, selectedId, issuesOf],
  );

  const selected = invoices.find((i) => i.id === selectedId)!;
  const openCount = invoices.filter((i) => !decisions[i.id]).length;
  const flaggedCount = invoices.filter((i) => !decisions[i.id] && issuesOf(i) > 0).length;

  const move = useCallback(
    (dir: 1 | -1) => {
      const idx = visible.findIndex((i) => i.id === selectedId);
      const next = visible[idx + dir];
      if (next) setSelectedId(next.id);
    },
    [visible, selectedId],
  );

  /** After a decision, jump to the next undecided invoice in the current list. */
  const advance = useCallback(() => {
    const idx = visible.findIndex((i) => i.id === selectedId);
    const next = [...visible.slice(idx + 1), ...visible.slice(0, idx)].find((i) => !decisions[i.id] && i.id !== selectedId);
    if (next) setSelectedId(next.id);
  }, [visible, selectedId, decisions]);

  const approve = useCallback(() => { decide(selectedId, { action: "approved" }); advance(); }, [decide, selectedId, advance]);
  const reject = useCallback(() => { decide(selectedId, { action: "rejected" }); advance(); }, [decide, selectedId, advance]);
  const openReassign = useCallback(() => dialogRef.current?.showModal(), []);

  // Keyboard shortcuts. Ignored while typing or while the dialog is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (t.closest("input, select, textarea, dialog[open]")) return;
      const k = e.key.toLowerCase();
      if (k === "j" || e.key === "ArrowDown") { e.preventDefault(); move(1); }
      else if (k === "k" || e.key === "ArrowUp") { e.preventDefault(); move(-1); }
      else if (k === "a" && !decisions[selectedId]) approve();
      else if (k === "r" && !decisions[selectedId]) reject();
      else if (k === "m" && !decisions[selectedId]) { e.preventDefault(); openReassign(); }
      else if (k === "u" && decisions[selectedId]) undo(selectedId);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [move, approve, reject, openReassign, undo, decisions, selectedId]);

  // Keep the selected row in view.
  useEffect(() => {
    listRef.current?.querySelector(`[data-id="${selectedId}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  const x = selected.extraction;
  const g = x.data;
  const d = decisions[selectedId];
  const m = matches[selectedId];
  const propName = (id: PropertyId) => properties.find((p) => p.id === id)!.name;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(300px,360px)_1fr]">
      {/* ---------- list ---------- */}
      <section aria-labelledby="inbox-h" className="flex min-h-0 flex-col rounded border border-stone-200 bg-white lg:h-[calc(100vh-9rem)]">
        <div className="border-b border-stone-200 p-3">
          <div className="flex items-baseline justify-between">
            <h1 id="inbox-h" className="text-base font-semibold">Inbox</h1>
            <span className="text-xs text-stone-600">{openCount} to review · {flaggedCount} flagged</span>
          </div>
          <div className="mt-2 flex gap-2">
            <div role="group" aria-label="Status filter" className="flex rounded border border-stone-300 text-xs">
              {(["open", "flagged", "decided", "all"] as Filter[]).map((f) => (
                <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}
                  className={`px-2 py-1 first:rounded-l last:rounded-r ${filter === f ? "bg-stone-800 text-white" : "text-stone-700 hover:bg-stone-100"}`}>
                  {{ open: "To review", flagged: "Flagged", decided: "Decided", all: "All" }[f]}
                </button>
              ))}
            </div>
            <label className="sr-only" htmlFor="hotel">Hotel</label>
            <select id="hotel" value={hotel} onChange={(e) => setHotel(e.target.value as PropertyId | "all")}
              className="min-w-0 flex-1 rounded border border-stone-300 bg-white px-1.5 py-1 text-xs">
              <option value="all">All hotels</option>
              {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
        </div>
        <ul ref={listRef} className="min-h-0 flex-1 divide-y divide-stone-100 overflow-y-auto" aria-label="Invoices">
          {visible.length === 0 && <li className="p-4 text-sm text-stone-600">Nothing here. {filter === "open" && "All invoices are decided."}</li>}
          {visible.map((i) => (
            <li key={i.id} data-id={i.id}>
              <button type="button" onClick={() => setSelectedId(i.id)} aria-current={i.id === selectedId ? "true" : undefined}
                className={`grid w-full grid-cols-[1fr_auto] gap-x-2 gap-y-0.5 px-3 py-2 text-left text-sm ${i.id === selectedId ? "bg-blue-50 shadow-[inset_3px_0_0_#1d4ed8]" : "hover:bg-stone-50"}`}>
                <span className="truncate font-medium">{i.extraction.data.supplierName}</span>
                <span className="text-right">{eur(i.extraction.data.total)}</span>
                <span className="truncate text-xs text-stone-600">{i.inboxPropertyId} · {i.extraction.data.invoiceNumber} · {shortDate(i.receivedAt)}</span>
                <span className="text-right"><StatusChip d={decisions[i.id]} issues={issuesOf(i)} /></span>
              </button>
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between border-t border-stone-200 px-3 py-2 text-xs text-stone-600">
          <span><kbd className="font-mono">J</kbd>/<kbd className="font-mono">K</kbd> next / previous</span>
          <button type="button" onClick={reset} className="underline underline-offset-2 hover:text-stone-900">Reset demo</button>
        </div>
      </section>

      {/* ---------- detail ---------- */}
      <section aria-labelledby="detail-h" className="min-w-0 rounded border border-stone-200 bg-white">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-200 p-4">
          <div>
            <h2 id="detail-h" className="text-base font-semibold">{g.supplierName}</h2>
            <p className="text-sm text-stone-600">
              <span className="font-mono">{g.invoiceNumber}</span> · {g.billToProperty} · received {shortDate(selected.receivedAt)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-lg font-semibold">{eur(g.total)}</p>
            <StatusChip d={d} issues={issuesOf(selected)} />
          </div>
        </header>

        <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 bg-stone-50 px-4 py-2.5">
          {d ? (
            <>
              <p className="text-sm text-stone-700">
                Decided {new Date(d.at).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" })}
                {d.reassignTo && <> · moved to {propName(d.reassignTo.propertyId)}, {d.reassignTo.costCentre}</>}
              </p>
              <button type="button" onClick={() => undo(selectedId)} className="ml-auto rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:bg-stone-100">
                Undo<Kbd>U</Kbd>
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={approve} className="rounded bg-green-800 px-3 py-1.5 text-sm font-medium text-white hover:bg-green-900">Approve<Kbd>A</Kbd></button>
              <button type="button" onClick={reject} className="rounded border border-red-800 bg-white px-3 py-1.5 text-sm font-medium text-red-900 hover:bg-red-50">Reject<Kbd>R</Kbd></button>
              <button type="button" onClick={openReassign} className="rounded border border-stone-400 bg-white px-3 py-1.5 text-sm font-medium hover:bg-stone-100">Reassign<Kbd>M</Kbd></button>
              <p className="ml-auto text-xs text-stone-600">Nothing is posted without your decision.</p>
            </>
          )}
        </div>

        <MatchPanel m={m} toCheck={needsReview(x)} />

        <div className="grid gap-4 p-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div>
            <h3 className="mb-2 text-sm font-semibold">Extracted fields</h3>
            <SourceNote x={x} fieldAccuracy={fieldAccuracy} />
            <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-1.5 text-sm">
              {([
                ["Supplier", g.supplierName, "supplierName"],
                ["Tax ID", g.supplierTaxId ?? "—", null],
                ["Invoice no.", g.invoiceNumber, "invoiceNumber"],
                ["Date", g.invoiceDate, "invoiceDate"],
                ["Bill to", g.billToProperty, "billToProperty"],
                ["PO", g.poNumber ?? "none on invoice", "poNumber"],
                ["Cost centre", g.costCentre ?? "not stated", "costCentre"],
              ] as [string, string, ScoredField | null][]).map(([k, v, f]) => (
                <div key={k} className="contents">
                  <dt className="text-stone-600">{k}</dt>
                  <dd className="break-words">{v}{f && <ReviewNote reasons={x.fields[f].reviewReasons} />}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">Line items</caption>
                <thead className="border-b border-stone-200 text-left text-xs text-stone-600">
                  <tr>
                    <th scope="col" className="py-1 pr-2 font-medium">Item</th>
                    <th scope="col" className="py-1 pr-2 text-right font-medium">Billed</th>
                    <th scope="col" className="py-1 pr-2 text-right font-medium">Received</th>
                    <th scope="col" className="py-1 pr-2 text-right font-medium">Price</th>
                    <th scope="col" className="py-1 pr-2 text-right font-medium">PO price</th>
                    <th scope="col" className="py-1 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {g.lines.map((l, n) => {
                    const c = m.lines[n];
                    const bad = "bg-amber-50 font-semibold text-amber-950";
                    const num = (x: number | null, d = 0) => (x === null ? "—" : x.toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: 3 }));
                    return (
                    <tr key={n} className="border-b border-stone-100">
                      <td className="py-1 pr-2">{l.description} <span className="text-xs text-stone-500">{l.sku}</span></td>
                      <td className={`py-1 pr-2 text-right whitespace-nowrap ${c.qtyOk ? "" : bad}`}>{!c.qtyOk && <span aria-hidden="true">≠ </span>}{num(l.quantity)} {l.unit}</td>
                      <td className="py-1 pr-2 text-right whitespace-nowrap text-stone-600">{num(c.receivedQty)}</td>
                      <td className={`py-1 pr-2 text-right ${c.priceOk ? "" : bad}`}>{!c.priceOk && <span aria-hidden="true">≠ </span>}{num(l.unitPrice, 2)}</td>
                      <td className="py-1 pr-2 text-right text-stone-600">{num(c.poPrice, 2)}</td>
                      <td className="py-1 text-right">{eur(l.lineTotal)}</td>
                    </tr>
                    );
                  })}
                </tbody>
                <tfoot className="text-right">
                  <tr><td colSpan={5} className="pt-2 pr-2 text-stone-600">Subtotal</td><td className="pt-2">{eur(g.subtotal)}</td></tr>
                  <tr><td colSpan={5} className="pr-2 text-stone-600">VAT {g.vatRate}%</td><td>{eur(g.vatAmount)}</td></tr>
                  <tr className="font-semibold"><td colSpan={5} className="pr-2">Total</td><td>{eur(g.total)}</td></tr>
                </tfoot>
              </table>
            </div>
            <ReviewNote reasons={[...x.fields.lines.reviewReasons, ...x.fields.vatAmount.reviewReasons, ...x.fields.total.reviewReasons]} />
            <p className="mt-2 text-xs text-stone-600">Cells marked ≠ differ from the PO or goods receipt.</p>
          </div>
          <div className="min-h-[32rem]">
            <h3 className="mb-2 flex justify-between text-sm font-semibold">
              Original document
              <a href={selected.file} target="_blank" rel="noopener" className="font-normal text-blue-800 underline underline-offset-2">Open PDF</a>
            </h3>
            <iframe key={selected.file} src={`${selected.file}#view=FitH`} title={`Invoice PDF ${g.invoiceNumber}`} className="h-[32rem] w-full rounded border border-stone-200 xl:h-[calc(100%-1.75rem)]" />
          </div>
        </div>
      </section>

      <ReassignDialog
        ref={dialogRef}
        properties={properties}
        current={selected.inboxPropertyId}
        onConfirm={(propertyId, costCentre) => { decide(selectedId, { action: "reassigned", reassignTo: { propertyId, costCentre } }); advance(); }}
      />
    </div>
  );
}

function ReassignDialog({ ref, properties, current, onConfirm }: {
  ref: React.Ref<HTMLDialogElement>;
  properties: Property[];
  current: PropertyId;
  onConfirm: (p: PropertyId, cc: string) => void;
}) {
  const [prop, setProp] = useState<PropertyId>(current);
  const [cc, setCc] = useState("");
  const ccs = properties.find((p) => p.id === prop)!.costCentres;
  useEffect(() => { setProp(current); setCc(""); }, [current]);

  return (
    <dialog ref={ref} aria-labelledby="reassign-h" className="m-auto w-[22rem] rounded-lg border border-stone-300 p-0 shadow-xl backdrop:bg-stone-900/30">
      <form method="dialog" onSubmit={() => onConfirm(prop, cc || ccs[0].code)} className="space-y-3 p-4">
        <h2 id="reassign-h" className="text-base font-semibold">Reassign invoice</h2>
        <div>
          <label htmlFor="ra-prop" className="block text-sm text-stone-700">Hotel</label>
          <select id="ra-prop" value={prop} onChange={(e) => { setProp(e.target.value as PropertyId); setCc(""); }} className="mt-1 w-full rounded border border-stone-300 px-2 py-1.5 text-sm">
            {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="ra-cc" className="block text-sm text-stone-700">Cost centre</label>
          <select id="ra-cc" value={cc || ccs[0].code} onChange={(e) => setCc(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1.5 text-sm">
            {ccs.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}
          </select>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={(e) => (e.currentTarget.closest("dialog") as HTMLDialogElement).close()} className="rounded border border-stone-300 px-3 py-1.5 text-sm hover:bg-stone-100">Cancel</button>
          <button type="submit" className="rounded bg-stone-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-stone-800">Reassign</button>
        </div>
      </form>
    </dialog>
  );
}

function MatchPanel({ m, toCheck }: { m: MatchResult; toCheck: number }) {
  const checks = [
    m.supplier ? `Supplier matched to ${m.supplier.name} by ${m.supplier.method === "tax-id" ? "tax ID" : `name (${Math.round(m.supplier.score * 100)}% similar)`}` : "Supplier not found in master data",
    m.po ? `${m.po.id} found` : "No purchase order",
    m.receipt ? `Goods receipt ${m.receipt.id} found` : m.po ? "No goods receipt yet" : null,
  ].filter(Boolean);
  return (
    <div className="border-b border-stone-200 px-4 py-3">
      {m.flags.length > 0 ? (
        <div role="region" aria-labelledby="flags-h" className="rounded border border-amber-700/40 bg-amber-50 p-3">
          <h3 id="flags-h" className="text-sm font-semibold text-amber-950">⚠ {m.flags.length === 1 ? "1 thing to check" : `${m.flags.length} things to check`}</h3>
          <ul className="mt-1.5 space-y-1 text-sm text-stone-900">
            {m.flags.map((f, n) => (
              <li key={n}><span className="font-medium">{FLAG_LABEL[f.type]}:</span> {f.reason}</li>
            ))}
          </ul>
        </div>
      ) : toCheck > 0 ? (
        <p className="text-sm text-amber-950"><span aria-hidden="true">⚠ </span>No mismatches found, but {toCheck === 1 ? "1 field" : `${toCheck} fields`} below may be misread. Check {toCheck === 1 ? "it" : "them"} before you approve.</p>
      ) : (
        <p className="text-sm text-green-900"><span aria-hidden="true">✓ </span>3-way match passed: prices match the PO and quantities match the goods receipt.</p>
      )}
      <p className="mt-2 text-xs text-stone-600">{checks.join(" · ")}</p>
    </div>
  );
}
