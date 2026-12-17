# Payables Co-pilot

Supplier-invoice processing for a hotel group with three properties. Tested code runs a 3-way match against purchase orders and goods receipts, and a person makes every approve / reject / reassign decision. Reading the PDFs with Claude is built but hasn't been run yet.

> Independent concept by Sascha Herbst. Synthetic data. Not affiliated with any company.

**Live:** https://payables-copilot.vercel.app

## Status

- **Live:** inbox, 3-way matching, plain-language reasons, decisions.
- **Built, not run yet:** AI extraction and the model comparison. They are tested against a stand-in API, not the real one. Until the first run, the app shows the demo's answer key and labels it "Not read by AI yet".

## How it works

| Step | Who does it |
|---|---|
| Read the PDF into fields, with a confidence per field | Claude (not run yet) |
| Check the arithmetic and mark fields to verify | Code |
| Match supplier, PO, goods receipt, price, quantity, hotel, cost centre, duplicates | Code |
| Explain each problem in one sentence | Code |
| Approve, reject or reassign | A person |

Claude's readings will be made once and saved in `extractions/`, so visiting the demo makes no API calls.

Model comparison, accuracy and every mistake: `extractions/eval.md` (created by the first extraction run). Reasoning behind the architecture: [DECISIONS.md](./DECISIONS.md).

## Run locally

```bash
npm install
npm run dev                  # generates data/ and public/invoices/ first, then starts Next.js
npm test
```

To read the invoices with Claude (about 60 paid API calls):

```bash
export ANTHROPIC_API_KEY=... # never commit it
npm run extract
```

On GitHub: add `ANTHROPIC_API_KEY` as an Actions secret, then run **Actions → Read invoices with Claude**.

## Limits

30 clean, machine-generated PDFs in two languages. No scans or photos, no upload, and decisions are stored only in your browser.
