# Payables Co-pilot

Supplier-invoice processing for a hotel group with three properties. Claude reads each invoice PDF, tested code runs a 3-way match against purchase orders and goods receipts, and a person makes every approve / reject / reassign decision.

> Independent concept by Sascha Herbst. Synthetic data. Not affiliated with any company.

**Live:** https://payables-copilot.vercel.app

## How it works

| Step | Who does it |
|---|---|
| Read the PDF into fields, with a confidence per field | Claude |
| Check the arithmetic and mark fields to verify | Code |
| Match supplier, PO, goods receipt, price, quantity, hotel, cost centre, duplicates | Code |
| Explain each problem in one sentence | Code |
| Approve, reject or reassign | A person |

Claude's readings are made once and saved in `extractions/`, so visiting the demo makes no API calls. An invoice without a saved reading shows the demo's answer key and is labelled that way.

Model comparison, accuracy and every mistake: `extractions/eval.md` (created by the first extraction run). Reasoning behind the architecture: [DECISIONS.md](./DECISIONS.md).

## Run locally

```bash
npm install
npm run dev                  # generates data/ and public/invoices/ first, then starts Next.js
npm test
```

To read the invoices again with Claude (about 60 paid API calls):

```bash
export ANTHROPIC_API_KEY=... # never commit it
npm run extract
```

On GitHub: add `ANTHROPIC_API_KEY` as an Actions secret, then run **Actions → Read invoices with Claude**.

## Limits

30 clean, machine-generated PDFs in two languages. No scans or photos, no upload, and decisions are stored only in your browser.
