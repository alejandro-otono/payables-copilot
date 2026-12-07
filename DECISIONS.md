# Decisions

Each entry: options considered → choice → why. Eval results are added in the "Eval" section once the eval runs.

## 1. Storage: JSON in the repo, decisions in the browser

- **Options:** SQLite file · hosted Postgres (Neon/Supabase) · JSON files + browser storage.
- **Choice:** Seed data (properties, suppliers, POs, receipts, invoices) is JSON produced by the seed script (see 2). A user's approve/reject/reassign decisions live in `localStorage`, with a "Reset demo" control.
- **Why:** Vercel functions have no writable persistent disk, so SQLite would be read-only there anyway. There is no auth, so a shared database would let one visitor's clicks change what the next visitor sees. Per-browser state gives every reviewer a clean inbox. A real product would put decisions in a database with an audit log; the `Decision` type is shaped for that.

## 2. Synthetic data is generated, not hand-written

- **Choice:** `scripts/seed.ts` builds all data deterministically (fixed seed) and writes the PDFs, the reference data and the answer key (`data/labels.json`) from the same source.
- **Generated at build time:** `prebuild` and `predev` run the seed script, so `data/` and `public/invoices/` aren't committed. The repo holds the recipe, not 30 binary files, and the PDFs, reference data and answer key always come from the same run.
- **Why:** The eval's labels can't drift from the PDFs, and adding a scenario is one line. Three PDF layouts in two languages (Spanish, Portuguese) keep extraction from being trivial; some suppliers print a different spelling of their name than the master data has (e.g. "Huerta Azahar Distrib. S.L." vs "Huerta Azahar Distribución S.L."), so supplier matching has to be fuzzy.
- **Planted problems (8 of 30, 27%):** quantity mismatch, 2× price mismatch, exact duplicate (re-sent invoice), same invoice billed to two hotels, wrong hotel, wrong cost centre, missing PO.
- **Simplifications:** one VAT rate per invoice; suppliers only invoice hotels in their own country (avoids intra-EU reverse charge); energy is bought against a monthly PO rather than as a non-PO utility invoice.

## 3. Explanations come from code templates, not the model

- **Options:** LLM writes each reason · code fills a template per flag type.
- **Choice:** Templates, e.g. "Billed 40 kg, receipt shows 32 kg."
- **Why:** Every number in an explanation comes from the matching code, so the model can't state a wrong figure. Zero cost and latency. The model is still used where judgement is needed (see below).

## 4. Exact versions plus lockfile

- **Choice:** Every dependency is pinned to an exact version in `package.json`, and `package-lock.json` is committed.
- **Why:** Reproducible installs on Vercel and locally; a dependency update is always a deliberate commit.

## 5. One master–detail screen, keyboard first

- **Options:** separate inbox and detail pages · one split view.
- **Choice:** Split view: list on the left, invoice with the original PDF on the right. `A` approve, `R` reject, `M` reassign, `U` undo, `J`/`K` next/previous. After a decision the view jumps to the next undecided invoice.
- **Why:** An AP clerk works through a queue; a page load per invoice is wasted time. Shortcuts are ignored while typing or in a dialog, and every one has a visible button. Statuses always carry a text label and a symbol (✓ ✕ →), not colour alone.

_To be completed as slices land: model choice, rules-vs-LLM split, confidence threshold, duplicate detection._
