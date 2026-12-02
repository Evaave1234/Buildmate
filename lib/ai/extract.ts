import "server-only";
import { aiProvider, chatCompletion, friendlyAIError, geminiWithRetry, type ContentPart } from "./openai";
import { CATEGORIES } from "@/lib/constants";
import type { ProjectRef, RawExtraction } from "@/lib/invoice/normalize";

const str = { type: ["string", "null"] };
const numOrNull = { type: ["number", "null"] };

/** Strict JSON schema the model must fill. One schema for every supplier layout. */
const SCHEMA = {
  name: "invoice_extraction",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: [
      "document_type", "supplier_name", "supplier_gst_number", "invoice_number", "invoice_date", "due_date",
      "customer_name", "project_name", "project_reference", "site_address", "description", "payment_terms",
      "currency", "subtotal", "gst_amount", "gst_rate", "total", "amount_paid", "amount_due",
      "line_amounts_include_gst", "line_items", "allocation_suggestion", "allocation_reason",
      "matched_project_id", "confidence", "uncertain_fields", "notes",
    ],
    properties: {
      document_type: { type: "string", enum: ["invoice", "receipt", "credit_note", "statement", "quote", "other"] },
      supplier_name: { ...str, description: "Business that issued the document (the seller), not the customer." },
      supplier_gst_number: { ...str, description: "Supplier's NZ GST number, e.g. 123-456-789." },
      invoice_number: str,
      invoice_date: { ...str, description: "Issue date as YYYY-MM-DD. NZ documents write dates day-first (16/11/2026 = 2026-11-16)." },
      due_date: { ...str, description: "YYYY-MM-DD if printed, otherwise null." },
      customer_name: { ...str, description: "Who the invoice is billed to." },
      project_name: { ...str, description: "Job / project / site name as printed, e.g. '7 Bonito & 9 Cantina, Bayview'." },
      project_reference: { ...str, description: "Job number, project number, PO or customer reference identifying a job, e.g. 'AKL2022-0164'. Null if the reference only describes the work (e.g. 'GST Aug-Sept')." },
      site_address: { ...str, description: "Delivery or site address if different from the customer's postal address." },
      description: { ...str, description: "Short summary of what the invoice is for." },
      payment_terms: { ...str, description: "As printed, e.g. '20 Days' or '20th of the month following'." },
      currency: { ...str, description: "ISO code; NZD unless stated otherwise." },
      subtotal: { ...numOrNull, description: "Total excluding GST." },
      gst_amount: numOrNull,
      gst_rate: { ...numOrNull, description: "As a fraction, e.g. 0.15." },
      total: { ...numOrNull, description: "Total including GST." },
      amount_paid: { ...numOrNull, description: "Amount already paid, applied or credited (e.g. 'Amount Applied', 'Less paid')." },
      amount_due: { ...numOrNull, description: "Balance / amount due as printed." },
      line_amounts_include_gst: { type: "boolean", description: "True only if line totals are printed GST-inclusive (common on retail receipts)." },
      line_items: {
        type: "array",
        items: {
          type: "object", additionalProperties: false,
          required: ["description", "quantity", "unit_price", "line_total", "category"],
          properties: {
            description: { type: "string" },
            quantity: numOrNull,
            unit_price: numOrNull,
            line_total: numOrNull,
            category: { type: "string", enum: [...CATEGORIES] },
          },
        },
      },
      allocation_suggestion: { type: "string", enum: ["project", "company", "unknown"],
        description: "'project' if the invoice is clearly for a construction job, 'company' for general business overheads (accounting, software, phone, insurance) with no job mentioned, else 'unknown'." },
      allocation_reason: str,
      matched_project_id: { ...str, description: "id from the provided project list ONLY if the invoice clearly refers to that project; otherwise null. Never guess." },
      confidence: { type: "string", enum: ["high", "medium", "low"], description: "Overall reading confidence (low for blurry, cropped or handwritten documents)." },
      uncertain_fields: { type: "array", items: { type: "string" }, description: "Names of fields you could not read confidently." },
      notes: str,
    },
  },
} as const;

const SYSTEM = `You read supplier invoices and receipts for a small New Zealand residential construction company and return structured data.
Rules:
- Read exactly what is printed. Never invent values; use null when a field is not on the document.
- Amounts are plain numbers in dollars (1725.00 not "$1,725.00"). NZ GST is normally 15%.
- Dates are day-first in NZ. Return YYYY-MM-DD.
- The supplier is the business issuing the invoice (logo/letterhead, GST number), not the customer it is addressed to.
- Extract every line item. If the document has only a summary line, return that as a single line item.
- Category per line, from the allowed list:
  * Use the document's own wording when it matches a category (a line described as "Professional services" → Professional Services).
  * Accounting, GST/tax returns, bookkeeping → Accounting Services. Xero/MYOB/software subscriptions and their disbursements → Software Subscriptions.
  * Timber/framing/LVL → Timber; ready-mix/concrete → Concrete; geotechnical/structural design → Engineering Services; consents/council → Council Fees;
    hire/scaffold → Equipment Rental; freight/delivery/fuel → Transport; trade labour invoices from a subcontracting business → Subcontractors.
- For project identification, report the job/site/project name and number exactly as printed, and only fill matched_project_id when the document clearly names one of the company's projects.`;

/** Parse model JSON, tolerating ```json fences or text around the object. */
function parseJson(text: string): RawExtraction {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
  try { return JSON.parse(cleaned); } catch { /* fall through */ }
  const m = cleaned.match(/\{[\s\S]*\}/);
  if (m) return JSON.parse(m[0]);
  throw new Error("The AI's answer wasn't valid data. Try “Re-read with AI”.");
}

/** Google Gemini (native API): reads PDFs and images directly via inline data. */
async function extractWithGemini(key: string, model: string, file: { data: Buffer; mimeType: string }, prompt: string): Promise<RawExtraction> {
  const base = process.env.GEMINI_BASE_URL ?? "https://generativelanguage.googleapis.com/v1beta";
  const thinking = [{ thinkingConfig: { thinkingLevel: "low" } }, { thinkingConfig: { thinkingBudget: 0 } }, {}];
  let level = 0;
  const call = async (withSchema: boolean) => geminiWithRetry(model, (m) => fetch(`${base}/models/${encodeURIComponent(m)}:generateContent`, {
    method: "POST",
    signal: AbortSignal.timeout(50_000),
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: "user", parts: [
        { text: withSchema ? prompt : `${prompt}\n\nReturn ONLY a JSON object matching this JSON Schema:\n${JSON.stringify(SCHEMA.schema)}` },
        { inline_data: { mime_type: file.mimeType, data: file.data.toString("base64") } },
      ] }],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
        ...(withSchema ? { responseJsonSchema: SCHEMA.schema } : {}),
        ...thinking[level],
      },
    }),
  }));
  let res = await call(true);
  while (res.status === 400 && level < thinking.length - 1) { level++; res = await call(true); }
  if (res.status === 400) res = await call(false); // older models don't accept a JSON schema
  if (!res.ok) {
    const text = await res.text();
    let detail = text;
    try { detail = JSON.parse(text).error?.message ?? text; } catch { /* keep raw */ }
    throw new Error(friendlyAIError(res.status, detail));
  }
  const json = await res.json();
  const text = (json.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("");
  if (!text) throw new Error("The AI returned no data for this document" + (json.promptFeedback?.blockReason ? ` (${json.promptFeedback.blockReason})` : "") + ".");
  return parseJson(text);
}

/** Turn a timeout into a plain message. */
async function withTimeoutMessage<T>(p: Promise<T>): Promise<T> {
  try { return await p; } catch (e) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) throw new Error("The AI took too long to respond. Try “Re-read with AI” again in a moment.");
    throw e;
  }
}

export async function extractInvoice(file: { data: Buffer; mimeType: string; fileName: string }, projects: ProjectRef[]): Promise<RawExtraction> {
  const b64 = file.data.toString("base64");
  const docPart: ContentPart = file.mimeType === "application/pdf"
    ? { type: "file", file: { filename: file.fileName || "invoice.pdf", file_data: `data:application/pdf;base64,${b64}` } }
    : { type: "image_url", image_url: { url: `data:${file.mimeType};base64,${b64}`, detail: "high" } };

  const projectList = projects.length
    ? projects.map((p) => `- id=${p.id} | name=${p.name} | reference=${p.reference ?? "-"} | address=${p.address ?? "-"} | client=${p.client_name ?? "-"}`).join("\n")
    : "(no projects yet)";

  const provider = await aiProvider();
  if (provider?.name === "gemini") {
    return withTimeoutMessage(extractWithGemini(provider.key, provider.model, file, `The company's current projects:\n${projectList}\n\nExtract this document.`));
  }

  const { message } = await chatCompletion({
    messages: [
      { role: "system", content: SYSTEM },
      { role: "user", content: [
        { type: "text", text: `The company's current projects:\n${projectList}\n\nExtract this document.` },
        docPart,
      ] },
    ],
    response_format: { type: "json_schema", json_schema: SCHEMA },
    max_tokens: 4000,
  });
  if (!message.content) throw new Error("The AI returned no data for this document.");
  return parseJson(message.content);
}
