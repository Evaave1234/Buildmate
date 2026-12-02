# BuildMate: AI construction finance assistant (MVP)

BuildMate is a web app for small NZ residential builders. It tracks project budgets, supplier invoices, payments and construction progress. AI reads uploaded invoices, and an assistant answers questions from the real database.

**Stack:** Next.js 15 (App Router) · React 19 · TypeScript · Tailwind · Supabase (Postgres, Auth, Storage, RLS) · OpenAI (vision + tool calling)

---

## Setup (about 15 minutes)

### 1. Create a Supabase project
1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** and run the four files in `supabase/migrations/` **in order**:
   `0001_schema.sql` → `0002_sample_data.sql` → `0003_reporting.sql` → `0004_invoice_ops.sql`
   (paste each file in and click **Run**). These create the tables, views, security policies, the private `documents` storage bucket and the functions.
3. **Authentication → Providers → Email**: email sign-in is on by default. For quick testing, turn off **Confirm email**. If you leave it on, add your site URL plus `/auth/callback` to **Authentication → URL Configuration → Redirect URLs**.
4. **Project Settings → API**: copy the project URL and the `anon` public key.

### 2. Get an OpenAI API key
Create a key at [platform.openai.com](https://platform.openai.com/api-keys). The default model `gpt-4o` reads both PDFs and photos. Each invoice costs about 1–3 US cents to read.

### 3. Run locally
```bash
cp .env.example .env.local      # then fill in the four values
npm install
npm run dev                     # http://localhost:3000
```
Sign up and name your company. Tick **Load sample data** to explore with five Auckland projects. You can reset everything later in **Settings**.

### 4. Deploy
**Vercel (recommended):** import the repo and add the same four environment variables. Invoice reading can take 10–30 seconds, and the API routes allow up to 60 seconds (`maxDuration = 60`).
**Netlify** also works, but its default function timeout (10 s) can cut off AI reading on long PDFs, so raise the timeout if your plan allows it.

---

## How it works

| Area | Where |
|---|---|
| Database schema, RLS, financial views, `confirm_invoice` | `supabase/migrations/0001_schema.sql` |
| Dashboard and assistant aggregations (`spend_summary`, `dashboard_summary`) | `0003_reporting.sql` |
| AI invoice reading (one strict JSON schema for every supplier layout) | `lib/ai/extract.ts`, `app/api/invoices/extract/route.ts` |
| Normalisation, validation, category mapping, project matching | `lib/invoice/normalize.ts` |
| Review & confirm screen | `components/InvoiceReview.tsx` |
| Assistant tools (database queries, totals calculated in code) | `lib/ai/tools.ts`, `app/api/chat/route.ts` |

**Key rules the code enforces**
- **AI output never goes straight into your books.** Uploads become *draft* invoices. Only invoices you've reviewed and confirmed count in any figure.
- **Invoices and payments are separate tables.** Balances and payment status (Unpaid / Partially paid / Paid / Overdue) are always calculated, never stored. The database rejects overpayments. An "Amount applied" printed on an invoice is recorded as a payment.
- **Duplicate invoices:** the same supplier + invoice number is blocked, even with variations like "Ltd" vs "Limited". If the supplier, date and total match, or the number and total match, you get a warning that you have to tick before saving.
- **Projects:** a project is only pre-selected when the invoice's printed project name, number or address clearly matches. Otherwise the review screen asks you. Accounting and software costs with no project are suggested as **company expenses**.
- **Financial formulas** (in the `project_financials` view):
  Total expenses = confirmed invoice totals (incl. GST) · Outstanding = expenses − payments · Remaining budget = budget − expenses · Estimated profit = contract value − expenses. The last two are labelled *Estimate* throughout.
- **The assistant** can only answer by calling database tools that run under your login (RLS). It is instructed never to invent figures, and each answer shows which lookups it used. Chat history is never used as a data source.
- **Security:** each company sees only its own rows (enforced in Postgres). Uploaded files live in a private bucket under the company's folder. The OpenAI key stays on the server.

---

## Tests
```bash
npm test          # invoice normalisation unit tests (both PRD reference invoices + edge cases)
npm run test:db   # 45+ database checks on a local PostgreSQL
```
`tests/fixtures/` contains sample PDFs that mirror the two PRD invoices (CMW Geotechnical 00067784 and R CM C INV-008425). Upload them to try real AI reading. `npm run test:db` expects a local Postgres at socket `/tmp/pg`, port 54322. Override it with `PGARGS="-h localhost -p 5432 -U postgres"`.

## Known MVP limits
- Lists show the latest 200–300 rows; totals are always complete (calculated in SQL).
- iPhone HEIC files from the photo library may not open in every browser. The in-app **Take a photo** button always produces JPEG.
- Single user per company (the schema already supports more members through `company_members`).
- Deleting an invoice removes its file. **Reset data** in Settings leaves uploaded files in storage.
