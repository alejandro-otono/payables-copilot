# Payables Co-pilot

AI-assisted supplier-invoice processing for a hotel group with three properties. Claude reads each invoice, code runs a 3-way match against purchase orders and goods receipts, and a person makes every approve / reject / reassign decision.

> Independent concept by Sascha Herbst. Synthetic data. Not affiliated with any company.

_Work in progress. Pitch, screenshot and live link land with the last slice._

## Run locally

```bash
npm install
cp .env.example .env.local   # add your ANTHROPIC_API_KEY
npm run seed                 # regenerates data/ and public/invoices/ (already committed)
npm run dev
```

See [DECISIONS.md](./DECISIONS.md) for the architecture and model decisions.
