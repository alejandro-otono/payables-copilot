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

## 6. Rules vs. model: the match is code

| Step | Who does it | Why |
|---|---|---|
| Read the PDF into fields | **Model** (see 8) | Layouts and languages vary; this needs reading, not rules. |
| Supplier → master data | **Code**: tax ID first, then name tokens | A tax ID is exact. Names use token overlap that folds accents, drops legal suffixes (S.L., Lda.) and treats abbreviations as matches ("Distrib." = "Distribución"). Below 80% the supplier is "not found"; a person decides. |
| PO, goods receipt, price, quantity | **Code** | Arithmetic and lookups. A model adds cost and risk, never accuracy. |
| Hotel and cost centre check | **Code** | Compare the invoice's hotel and cost centre with the PO's. |
| Duplicates | **Code** | See 7. |
| Explanations | **Code templates** | See 3. |

- **Tolerances:** price differences up to 0.5% of the PO price are accepted (rounding on supplier side); quantities must not exceed what the goods receipt shows. Both are constants in `src/lib/match.ts`.
- **Quantity is checked per invoice, not cumulatively.** A re-sent invoice would otherwise also show as "over-billed"; the duplicate check already explains it, and two flags for one cause make the reason harder to read.
- **Wrong hotel suppresses the cost-centre check,** for the same reason: the cost centre is wrong because the hotel is.
- **Tests:** `npm test` runs the match over all 30 seeded invoices against the answer key, and checks that every reason is one sentence with no empty values. Current result: all 8 planted problems found, 0 flags on the 22 clean invoices.

## 7. Duplicate detection across hotels

- **Options:** exact key (supplier + invoice number) · fuzzy only · both.
- **Choice:** Both, checked against every earlier invoice from the same supplier, **in any hotel**:
  1. **Exact:** same supplier and same invoice number after normalising (case, spaces, punctuation).
  2. **Near:** same supplier, totals within 1%, invoice dates within 14 days, and at least 80% of line items identical (item and quantity). This catches a re-issue under a new number.
- If the earlier one was billed to a different hotel, the flag is "Billed to two hotels"; same hotel, "Possible duplicate".
- **The later invoice carries the flag;** the earlier one is treated as the original. Invoices are processed in the order they were received.
- **Why not fuzzy only:** an exact invoice-number match is the strongest evidence there is, and it costs nothing. The near-match rule is deliberately strict (all four conditions) because a false duplicate blocks a legitimate payment.

## 8. Extraction: Claude reads the PDF into a fixed schema

- **Options:** OCR plus rules per supplier layout · Claude reading the PDF directly.
- **Choice:** Claude gets the PDF and must return the Zod schema in `src/lib/types.ts` (structured outputs). The prompt tells it to copy values as printed and never fix the arithmetic, because the later checks need the original figures.
- **Why:** three layouts and two languages already make per-supplier rules fragile, and a new supplier should need no new code.
- **If a reading fails** (cut-off, bad JSON, schema error), the app says so and counts it as an issue. It never silently shows something else.

## 9. What a person has to check

A field is marked "Check against the PDF" when:
1. the arithmetic doesn't add up (quantity × price, sum of lines, VAT, total), or the date isn't valid, or
2. the model's own confidence for it is below 0.85.

- **Why both:** a model can be confidently wrong. Arithmetic doesn't depend on the model judging itself, but it can't catch a misread PO number; confidence might.
- **0.85 is a starting value, not a measured one.** The eval counts wrong fields that were marked and correct fields that were marked needlessly; adjust it from those numbers.

## 10. Which model

- **Candidates:** Claude Haiku 5.5 and Claude Sonnet 5.5. `npm run extract` has both read all 30 invoices. Not run yet.
- **Rule, set before seeing results:** fewest flag errors (missed or false), then field accuracy, then price. A cheaper model only wins if it's as good.
- **Results:** none yet. The script will write them to `extractions/eval.md`, with every mistake listed.
- **Limits of this eval:** 30 clean, machine-generated PDFs. No scans, photos or handwriting. It can show that the pipeline works, not how it would do on a real hotel's mail.

## 11. Readings are saved, not live

- **Options:** call Claude on every visit · run once and commit the readings.
- **Choice:** run once through a manual GitHub Action and commit the result.
- **Why:** the demo is public with no login. Saved readings make it fast, free to visit and impossible to abuse. Each reading stores a hash of the record its PDF was generated from, so if the seed data changes, old readings are ignored.
- **Not built yet:** uploading your own invoice. That needs a shared rate limit first.
