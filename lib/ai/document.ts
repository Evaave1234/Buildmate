import "server-only";
import { readDocumentJson } from "./vision";
import { extractText, getDocumentProxy } from "unpdf";
import { parseDate, parseMoney, scoreProjects, type ProjectRef } from "@/lib/invoice/normalize";

export const DOC_TYPES = [
  "council_rfi", "council_letter", "building_consent", "variation", "site_instruction", "engineer_letter",
  "inspection_report", "quote", "contract", "drawing", "producer_statement", "invoice", "email_or_letter", "other",
] as const;

const S = { type: ["string", "null"] };
const SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["doc_type", "title", "from_party", "to_party", "doc_date", "references", "site_address", "project_name",
    "project_reference", "matched_project_id", "summary", "key_points", "actions", "deadline", "cost_impact_amount",
    "cost_impact_note", "time_impact", "full_text"],
  properties: {
    doc_type: { type: "string", enum: [...DOC_TYPES] },
    title: { type: "string", description: "Short descriptive title, e.g. 'PBC RFI 5 – stormwater tanks & drainage, 7 Bonito Place'." },
    from_party: { ...S, description: "Organisation/person who sent or wrote it." },
    to_party: { ...S, description: "Who it is addressed to." },
    doc_date: { ...S, description: "Document date as YYYY-MM-DD (NZ dates are day-first)." },
    references: { ...S, description: "Consent numbers, reference numbers, RFI numbers, job numbers — comma separated." },
    site_address: S,
    project_name: S,
    project_reference: S,
    matched_project_id: { ...S, description: "id from the provided project list ONLY if the document clearly refers to that project (address/reference/name match). Otherwise null." },
    summary: { type: "string", description: "3–6 sentence plain-language summary: what this is, what it says and why it matters to the builder." },
    key_points: { type: "array", items: { type: "string" }, description: "Each requirement, finding or decision as one short bullet. Keep lot numbers, quantities and clause references." },
    actions: {
      type: "array",
      description: "Things the builder (or their designer/engineer) must do, each as a separate item.",
      items: { type: "object", additionalProperties: false, required: ["text", "due_date", "who"],
        properties: { text: { type: "string" }, due_date: { ...S, description: "YYYY-MM-DD if stated or clearly calculable, else null." }, who: { ...S, description: "Who should do it, e.g. 'Structural engineer', 'Designer'." } } },
    },
    deadline: { ...S, description: "Overall response deadline as YYYY-MM-DD. If given as N working days from the document date, calculate it (skip weekends and NZ public holidays)." },
    cost_impact_amount: { type: ["number", "null"], description: "Dollar amount of any cost change stated (positive = extra cost). Null if none stated." },
    cost_impact_note: S,
    time_impact: { ...S, description: "Any programme/time impact stated, e.g. 'adds 5 working days'." },
    full_text: { type: "string", description: "The document's readable text, transcribed faithfully (no repeated headers/footers). Max ~8,000 characters." },
  },
};

function system(lang: "en" | "zh") {
  return `You read construction project documents for a small New Zealand residential builder: council RFIs and letters, building consent documents, variations, site instructions, engineer letters, inspection reports, quotes, contracts and producer statements (PS1/PS4).
Rules:
- Only use what is in the document. Never invent requirements, amounts or dates. Use null when something isn't there.
- Keep NZ terms as written (building consent, CCC, PS1, RFI, B1/E1, VM2, lot numbers).
- Write title, summary, key_points, actions, cost_impact_note and time_impact in ${lang === "zh" ? "Simplified Chinese (简体中文), keeping names, addresses, reference numbers and technical codes in their original form" : "English"}.
- full_text must stay in the document's original language.`;
}

export type DocAnalysis = {
  doc_type: string; title: string; from_party: string | null; to_party: string | null; doc_date: string | null;
  references_text: string | null; site_address: string | null; summary: string; key_points: string[];
  actions: { text: string; due_date: string | null; who: string | null; done: boolean }[];
  deadline: string | null; cost_impact: number | null; cost_note: string | null; time_impact: string | null;
  full_text: string; project_id: string | null; project_reason: string; raw: unknown;
};

type Raw = {
  doc_type: string; title: string; from_party: string | null; to_party: string | null; doc_date: string | null;
  references: string | null; site_address: string | null; project_name: string | null; project_reference: string | null;
  matched_project_id: string | null; summary: string; key_points: string[];
  actions: { text: string; due_date: string | null; who: string | null }[]; deadline: string | null;
  cost_impact_amount: number | null; cost_impact_note: string | null; time_impact: string | null; full_text: string;
};

/** Text layer of a PDF, read locally in milliseconds. Empty for scanned PDFs. */
async function pdfText(data: Buffer): Promise<string> {
  try {
    const pdf = await getDocumentProxy(new Uint8Array(data));
    const { text } = await extractText(pdf, { mergePages: true });
    return (Array.isArray(text) ? text.join("\n") : text).replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  } catch { return ""; }
}

export async function analyzeDocument(file: { data: Buffer; mimeType: string; fileName: string }, projects: ProjectRef[], lang: "en" | "zh", hintProjectId?: string | null): Promise<DocAnalysis> {
  // Text PDFs: we already have the words, so the AI only summarises (much faster).
  // Scans/photos: the AI also transcribes the text.
  const localText = file.mimeType === "application/pdf" ? await pdfText(file.data) : "";
  const haveText = localText.length >= 200;
  const schema = haveText
    ? { ...SCHEMA, required: SCHEMA.required.filter((k) => k !== "full_text"), properties: Object.fromEntries(Object.entries(SCHEMA.properties).filter(([k]) => k !== "full_text")) }
    : SCHEMA;
  const list = projects.length
    ? projects.map((p) => `- id=${p.id} | name=${p.name} | reference=${p.reference ?? "-"} | address=${p.address ?? "-"}`).join("\n")
    : "(no projects yet)";
  const raw = await readDocumentJson<Raw>({
    file, system: system(lang), schemaName: "project_document", schema, maxTokens: haveText ? 3000 : 8000,
    prompt: `File name: ${file.fileName}\nThe builder's projects:\n${list}\n\nRead this document.`,
  });

  // Project: printed address/reference match first, then the AI's pick, then the page it was uploaded from.
  const scored = scoreProjects({ project_name: raw.project_name, project_reference: raw.project_reference, site_address: raw.site_address, customer_name: null, description: raw.title }, projects);
  const best = scored[0];
  let project_id: string | null = null;
  let project_reason = "";
  if (best && best.score >= 0.6) { project_id = best.id; project_reason = `Matched "${best.name}" from the address/reference in the document.`; }
  else if (raw.matched_project_id && projects.some((p) => p.id === raw.matched_project_id)) { project_id = raw.matched_project_id; project_reason = "Matched by the AI — please check."; }
  else if (hintProjectId && projects.some((p) => p.id === hintProjectId)) { project_id = hintProjectId; project_reason = "Uploaded from this project's page."; }

  return {
    doc_type: (DOC_TYPES as readonly string[]).includes(raw.doc_type) ? raw.doc_type : "other",
    title: (raw.title || file.fileName).slice(0, 300),
    from_party: raw.from_party, to_party: raw.to_party, doc_date: parseDate(raw.doc_date),
    references_text: raw.references, site_address: raw.site_address,
    summary: raw.summary ?? "", key_points: (raw.key_points ?? []).filter(Boolean).slice(0, 40),
    actions: (raw.actions ?? []).filter((a) => a?.text).slice(0, 40).map((a) => ({ text: a.text, due_date: parseDate(a.due_date), who: a.who ?? null, done: false })),
    deadline: parseDate(raw.deadline), cost_impact: parseMoney(raw.cost_impact_amount), cost_note: raw.cost_impact_note,
    time_impact: raw.time_impact, full_text: (haveText ? localText : raw.full_text ?? "").slice(0, 60000),
    project_id, project_reason, raw,
  };
}
