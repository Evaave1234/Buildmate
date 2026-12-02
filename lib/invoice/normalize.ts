/**
 * Turns raw AI extraction output (any supplier layout) into one consistent,
 * validated invoice draft. Pure functions — no I/O — so they are unit tested
 * against the PRD reference invoices in tests/normalize.test.ts.
 */
import { CATEGORIES, type Category } from "../constants.ts";

export type RawLineItem = {
  description: string | null;
  quantity: number | string | null;
  unit_price: number | string | null;
  line_total: number | string | null;
  category: string | null;
};

/** Shape the AI model is asked to return (see lib/ai/extract.ts). */
export type RawExtraction = {
  document_type?: string | null;
  supplier_name: string | null;
  supplier_gst_number: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  due_date: string | null;
  customer_name: string | null;
  project_name: string | null;
  project_reference: string | null;
  site_address: string | null;
  description: string | null;
  payment_terms: string | null;
  currency?: string | null;
  subtotal: number | string | null;
  gst_amount: number | string | null;
  gst_rate: number | string | null;
  total: number | string | null;
  amount_paid: number | string | null;
  amount_due: number | string | null;
  line_amounts_include_gst?: boolean | null;
  line_items: RawLineItem[];
  allocation_suggestion?: "project" | "company" | "unknown" | null;
  allocation_reason?: string | null;
  matched_project_id?: string | null;
  confidence?: "high" | "medium" | "low" | null;
  uncertain_fields?: string[] | null;
  notes?: string | null;
};

export type ProjectRef = { id: string; name: string; reference: string | null; address: string | null; client_name?: string | null };

export type DraftItem = { description: string; quantity: number | null; unit_price: number | null; line_total: number; category: Category };

export type ProjectMatch = {
  project_id: string | null;
  allocation: "project" | "company" | null;   // null = ask the user
  confidence: "high" | "medium" | "low" | "none";
  reason: string;
  candidates: { id: string; name: string; score: number }[];
};

export type Draft = {
  supplier_name: string;
  supplier_gst_number: string;
  invoice_number: string;
  invoice_date: string;
  due_date: string;
  customer_name: string;
  project_reference_text: string;
  description: string;
  payment_terms: string;
  subtotal: number;
  gst_amount: number;
  gst_rate: number | null;
  total: number;
  amount_applied: number;
  outstanding: number;
  items: DraftItem[];
  match: ProjectMatch;
  warnings: string[];
  uncertain_fields: string[];
  confidence: "high" | "medium" | "low";
  document_type: string;
};

// ---------------------------------------------------------------------------
// primitives
// ---------------------------------------------------------------------------
export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** "$1,725.00", "1 725", "(50.00)", 1725 → number; garbage → null. */
export function parseMoney(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? round2(v) : null;
  let s = String(v).trim();
  const negative = /^\(.*\)$/.test(s) || /^-/.test(s) || /CR$/i.test(s);
  s = s.replace(/[^0-9.]/g, "");
  if (!s || isNaN(Number(s))) return null;
  const n = round2(Number(s));
  return negative ? -n : n;
}

export function parseQty(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : null;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

function iso(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Accepts ISO dates and NZ formats (day first): 16/11/2026, 16-11-26, 16 November 2026, Nov 16, 2026. */
export function parseDate(v: unknown): string | null {
  if (!v) return null;
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
  if (m) return iso(+m[3], +m[2], +m[1]); // NZ: day/month/year
  m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s\-]+([A-Za-z]{3,9})[\s\-,]+(\d{2,4})$/);
  if (m) {
    const mon = MONTHS[m[2].slice(0, 4).toLowerCase()] ?? MONTHS[m[2].slice(0, 3).toLowerCase()];
    if (mon) return iso(+m[3], mon, +m[1]);
  }
  m = s.match(/^([A-Za-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{2,4})$/);
  if (m && MONTHS[m[1].slice(0, 3).toLowerCase()]) return iso(+m[3], MONTHS[m[1].slice(0, 3).toLowerCase()], +m[2]);
  return null;
}

export function addDays(isoDate: string, days: number): string {
  const d = new Date(isoDate + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "20 Days", "Net 20", "14 days from invoice" → 20 / 14. "20th of the month following" → special. */
export function dueDateFromTerms(invoiceDate: string | null, terms: string | null): string | null {
  if (!invoiceDate || !terms) return null;
  const t = terms.toLowerCase();
  const following = t.match(/(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(?:the\s+)?(?:month\s+following|following\s+month)/);
  if (following) {
    const d = new Date(invoiceDate + "T00:00:00Z");
    return iso(d.getUTCMonth() === 11 ? d.getUTCFullYear() + 1 : d.getUTCFullYear(), ((d.getUTCMonth() + 1) % 12) + 1, +following[1]);
  }
  const days = t.match(/(\d{1,3})\s*(?:days?|d\b)/) ?? t.match(/net\s*(\d{1,3})/);
  if (days) return addDays(invoiceDate, +days[1]);
  if (/due on receipt|immediate|cod|cash/.test(t)) return invoiceDate;
  return null;
}

// ---------------------------------------------------------------------------
// categories
// ---------------------------------------------------------------------------
const CATEGORY_RULES: [RegExp, Category][] = [
  [/gst return|accounting|bookkeep|financial statement|tax return|payroll service|year[- ]end/i, "Accounting Services"],
  [/xero|myob|subscription|software|licen[cs]e|saas|app fee/i, "Software Subscriptions"],
  [/building consent|council|consent fee|inspection fee|code compliance|\bccc\b|development contribution/i, "Council Fees"],
  [/geotech|structural|engineer|\bps1\b|\bps4\b|soil test|survey/i, "Engineering Services"],
  [/professional services?|consult|legal|architect|design fee|project management/i, "Professional Services"],
  [/concrete|ready[- ]?mix|\bmpa\b|cement|slab|grout/i, "Concrete"],
  [/timber|framing|\blvl\b|radiata|h1\.2|h3\.2|plywood|dressed|joist|rafter|truss|batten|decking/i, "Timber"],
  [/plumb|pipe|pex|drain|toilet|tap|hot water|cylinder|gasfit/i, "Plumbing"],
  [/electric|cable|\btps\b|switchboard|wiring|light fitting|power point|socket/i, "Electrical"],
  [/hire|rental|scaffold|excavator|digger|skip bin/i, "Equipment Rental"],
  [/freight|delivery|cartage|courier|transport|fuel|diesel|petrol|mileage/i, "Transport"],
  [/subcontract/i, "Subcontractors"],
  [/labou?r|hours|carpentry|install/i, "Labour"],
  [/gib|plasterboard|nails|screws|fixings|insulation|roofing|cladding|membrane|paint|sealant|adhesive|door|window|hardware/i, "Building Materials"],
];

/** Map anything the AI returns onto one of the fixed categories. */
export function normalizeCategory(raw: string | null | undefined, description = "", supplier = ""): Category {
  const r = (raw ?? "").trim().toLowerCase();
  const exact = CATEGORIES.find((c) => c.toLowerCase() === r);
  if (exact) return exact;
  const loose = CATEGORIES.find((c) => r && (c.toLowerCase().includes(r) || r.includes(c.toLowerCase())));
  if (loose) return loose;
  if (/software|disbursement/.test(r) && /xero|subscription|software/i.test(description)) return "Software Subscriptions";
  for (const text of [r, description, supplier]) {
    if (!text) continue;
    for (const [re, cat] of CATEGORY_RULES) if (re.test(text)) return cat;
  }
  return "Other Expenses";
}

// ---------------------------------------------------------------------------
// project matching
// ---------------------------------------------------------------------------
const STOP = new Set(["the", "and", "of", "nz", "new", "zealand", "auckland", "ltd", "limited", "project", "job", "site",
  "road", "rd", "street", "st", "place", "pl", "avenue", "ave", "drive", "dr", "lane", "crescent", "cres", "way", "terrace"]);

function tokens(s: string | null | undefined): Set<string> {
  return new Set((s ?? "").toLowerCase().replace(/&/g, " ").split(/[^a-z0-9]+/).filter((t) => t && !STOP.has(t)));
}

const compact = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Share of the project's identifying words that appear on the invoice. */
function overlap(projectTokens: Set<string>, invoiceTokens: Set<string>): number {
  if (!projectTokens.size || !invoiceTokens.size) return 0;
  let hit = 0;
  for (const t of projectTokens) if (invoiceTokens.has(t)) hit++;
  return hit / projectTokens.size;
}

/** Score how well the invoice's printed project info matches each project (0–1). */
export function scoreProjects(raw: Pick<RawExtraction, "project_name" | "project_reference" | "site_address" | "customer_name" | "description">, projects: ProjectRef[]) {
  const printedRef = compact(raw.project_reference);
  const text = [raw.project_name, raw.site_address, raw.project_reference].filter(Boolean).join(" ");
  const textTokens = tokens(text);
  const allText = compact(text + " " + (raw.description ?? ""));
  return projects.map((p) => {
    let score = 0;
    const ref = compact(p.reference);
    if (ref && ref.length >= 4 && (printedRef === ref || allText.includes(ref))) score = 1;
    else {
      const nameScore = overlap(tokens(p.name), textTokens);
      const addrScore = overlap(tokens(p.address), textTokens);
      score = Math.max(nameScore, addrScore * 0.95);
      // a shared street number + street name is strong evidence
      if (score < 1 && textTokens.size) {
        const nums = [...tokens(p.name + " " + p.address)].filter((t) => /^\d+$/.test(t));
        const words = [...tokens(p.name + " " + p.address)].filter((t) => !/^\d+$/.test(t) && t.length > 3);
        if (nums.some((n) => textTokens.has(n)) && words.some((w) => textTokens.has(w))) score = Math.max(score, 0.75);
      }
      if (p.client_name && raw.customer_name && compact(p.client_name) === compact(raw.customer_name)) score = Math.max(score, 0.5);
    }
    return { id: p.id, name: p.name, score: round2(score) };
  }).sort((a, b) => b.score - a.score);
}

const COMPANY_CATEGORIES: Category[] = ["Accounting Services", "Software Subscriptions"];

export function matchProject(raw: RawExtraction, projects: ProjectRef[], items: DraftItem[], hintProjectId?: string | null): ProjectMatch {
  const scored = scoreProjects(raw, projects);
  const best = scored[0];
  const second = scored[1];
  const hasProjectText = Boolean(raw.project_name || raw.project_reference || raw.site_address);
  const aiPick = raw.matched_project_id && projects.some((p) => p.id === raw.matched_project_id) ? raw.matched_project_id : null;
  const candidates = scored.filter((s) => s.score >= 0.3).slice(0, 3);

  // Strong match: printed reference/address matches one project clearly.
  if (best && best.score >= 0.75 && (!second || best.score - second.score >= 0.25)) {
    const agrees = !aiPick || aiPick === best.id;
    return {
      project_id: best.id, allocation: agrees ? "project" : null, confidence: agrees ? "high" : "medium",
      reason: agrees ? `Matched "${best.name}" from the project details printed on the invoice.`
                     : `The invoice looks like "${best.name}", but the AI suggested a different project — please confirm.`,
      candidates,
    };
  }
  // Uploaded from a project page, and the invoice doesn't contradict it.
  if (hintProjectId && projects.some((p) => p.id === hintProjectId) && (!hasProjectText || (best && best.id === hintProjectId && best.score > 0))) {
    const p = projects.find((x) => x.id === hintProjectId)!;
    return { project_id: p.id, allocation: "project", confidence: "medium", reason: `Uploaded from the "${p.name}" project page.`, candidates };
  }
  // Partial match → suggest, but ask.
  if (best && best.score >= 0.4) {
    return { project_id: best.id, allocation: null, confidence: "low",
      reason: `Possibly "${best.name}" — please confirm the project.`, candidates };
  }
  if (aiPick) {
    const p = projects.find((x) => x.id === aiPick)!;
    return { project_id: p.id, allocation: null, confidence: "low", reason: `The AI thinks this may be "${p.name}" — please confirm.`, candidates };
  }
  // No project on the invoice and it's overhead-type spending → suggest company expense.
  const overhead = items.length > 0 && items.every((i) => COMPANY_CATEGORIES.includes(i.category));
  if (!hasProjectText && (overhead || raw.allocation_suggestion === "company")) {
    return { project_id: null, allocation: "company", confidence: "medium",
      reason: raw.allocation_reason || "No project is mentioned and this looks like a general business cost, so it's suggested as a company expense.",
      candidates };
  }
  return { project_id: null, allocation: null, confidence: "none",
    reason: hasProjectText ? `The invoice mentions "${raw.project_name ?? raw.project_reference ?? raw.site_address}", which doesn't match any of your projects. Choose a project or mark it as a company expense.`
                           : "The AI couldn't identify a project. Choose a project or mark it as a company expense.",
    candidates };
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------
export function normalizeExtraction(raw: RawExtraction, projects: ProjectRef[], opts: { defaultGstRate?: number; hintProjectId?: string | null } = {}): Draft {
  const warnings: string[] = [];
  const uncertain = new Set((raw.uncertain_fields ?? []).filter(Boolean));
  const defaultRate = opts.defaultGstRate ?? 0.15;
  const supplier = (raw.supplier_name ?? "").trim();

  // line items
  let items: DraftItem[] = (raw.line_items ?? [])
    .map((li) => {
      const qty = parseQty(li.quantity);
      const unit = parseMoney(li.unit_price);
      let total = parseMoney(li.line_total);
      if (total === null && qty !== null && unit !== null) total = round2(qty * unit);
      return {
        description: (li.description ?? "").trim() || "Item",
        quantity: qty, unit_price: unit, line_total: total ?? 0,
        category: normalizeCategory(li.category, li.description ?? "", supplier),
      };
    })
    .filter((li) => li.line_total !== 0 || li.description !== "Item");

  // money: fill gaps from whatever was printed
  let subtotal = parseMoney(raw.subtotal);
  let gst = parseMoney(raw.gst_amount);
  let total = parseMoney(raw.total);
  let rate = parseQty(raw.gst_rate);
  if (rate !== null && rate > 1) rate = rate / 100;          // "15" → 0.15
  const itemsSum = round2(items.reduce((s, i) => s + i.line_total, 0));
  const inclusiveLines = raw.line_amounts_include_gst === true;

  if (subtotal === null && total !== null && gst !== null) subtotal = round2(total - gst);
  if (subtotal === null && items.length && !inclusiveLines) subtotal = itemsSum;
  if (total === null && subtotal !== null && gst !== null) total = round2(subtotal + gst);
  if (gst === null && subtotal !== null && total !== null) gst = round2(total - subtotal);
  if (subtotal === null && total !== null && gst === null) {
    // receipt showing only a GST-inclusive total
    gst = round2(total - total / (1 + (rate ?? defaultRate)));
    subtotal = round2(total - gst);
    warnings.push("Only a total was found; GST was calculated at " + Math.round((rate ?? defaultRate) * 100) + "%. Please check.");
    uncertain.add("gst_amount");
  }
  if (total === null && subtotal !== null && gst === null) {
    gst = round2(subtotal * (rate ?? defaultRate));
    total = round2(subtotal + gst);
    warnings.push("No GST or total was found; GST was calculated. Please check.");
    uncertain.add("total");
  }
  subtotal = subtotal ?? 0; gst = gst ?? 0; total = total ?? 0;
  if (rate === null && subtotal > 0) {
    const r = gst / subtotal;
    rate = Math.abs(r - 0.15) < 0.002 ? 0.15 : Math.abs(r) < 0.0005 ? 0 : round2(r * 10000) / 10000;
  }

  // checks
  if (Math.abs(subtotal + gst - total) > 0.02)
    warnings.push(`Subtotal (${subtotal.toFixed(2)}) + GST (${gst.toFixed(2)}) doesn't equal the total (${total.toFixed(2)}).`);
  if (subtotal > 0 && gst > 0 && Math.abs(gst - subtotal * 0.15) > Math.max(0.05, subtotal * 0.0015))
    warnings.push(`GST is ${((gst / subtotal) * 100).toFixed(1)}% of the subtotal, not the usual 15%.`);
  if (items.length) {
    const target = inclusiveLines ? total : subtotal;
    if (Math.abs(itemsSum - target) > 0.05)
      warnings.push(`Line items add up to ${itemsSum.toFixed(2)}, but the ${inclusiveLines ? "total" : "subtotal"} is ${target.toFixed(2)}.`);
  } else {
    items = [{ description: (raw.description ?? "").trim() || "Invoice total", quantity: null, unit_price: null,
      line_total: subtotal, category: normalizeCategory(null, raw.description ?? "", supplier) }];
  }

  // amounts paid / due
  let applied = parseMoney(raw.amount_paid) ?? 0;
  const due = parseMoney(raw.amount_due);
  if (applied === 0 && due !== null && due < total - 0.01 && due >= 0) applied = round2(total - due);
  if (due !== null && Math.abs(total - applied - due) > 0.02)
    warnings.push(`Amount due on the invoice (${due.toFixed(2)}) doesn't match total minus amount paid (${(total - applied).toFixed(2)}).`);
  applied = Math.min(Math.max(applied, 0), total);

  // dates
  const invoiceDate = parseDate(raw.invoice_date);
  let dueDate = parseDate(raw.due_date);
  if (!dueDate && invoiceDate) {
    dueDate = dueDateFromTerms(invoiceDate, raw.payment_terms);
    if (dueDate) warnings.push(`Due date calculated from payment terms "${raw.payment_terms}".`);
  }
  if (!invoiceDate) { warnings.push("Invoice date not found."); uncertain.add("invoice_date"); }
  if (invoiceDate && dueDate && dueDate < invoiceDate) warnings.push("Due date is before the invoice date.");
  if (!supplier) { warnings.push("Supplier name not found."); uncertain.add("supplier_name"); }
  if (!raw.invoice_number) { warnings.push("Invoice number not found."); uncertain.add("invoice_number"); }
  if (raw.document_type && !["invoice", "receipt"].includes(raw.document_type))
    warnings.push(`This looks like a ${raw.document_type.replace("_", " ")}, not an invoice.`);
  if (raw.currency && raw.currency.toUpperCase() !== "NZD") warnings.push(`Currency on the document is ${raw.currency}.`);

  const match = matchProject(raw, projects, items, opts.hintProjectId);
  const confidence = raw.confidence ?? (warnings.length ? "medium" : "high");

  return {
    supplier_name: supplier,
    supplier_gst_number: (raw.supplier_gst_number ?? "").trim(),
    invoice_number: (raw.invoice_number ?? "").trim(),
    invoice_date: invoiceDate ?? "",
    due_date: dueDate ?? "",
    customer_name: (raw.customer_name ?? "").trim(),
    project_reference_text: [raw.project_name, raw.project_reference].filter(Boolean).join(" — "),
    description: (raw.description ?? "").trim(),
    payment_terms: (raw.payment_terms ?? "").trim(),
    subtotal, gst_amount: gst, gst_rate: rate, total, amount_applied: applied,
    outstanding: round2(total - applied),
    items, match, warnings, uncertain_fields: [...uncertain], confidence,
    document_type: raw.document_type ?? "invoice",
  };
}

/** Live validation used by the review screen while the user edits. */
export function validateDraft(d: { subtotal: number; gst_amount: number; total: number; amount_applied: number; items: { line_total: number }[]; invoice_date: string; due_date: string; supplier_name: string }) {
  const issues: string[] = [];
  const sum = round2(d.items.reduce((s, i) => s + (Number(i.line_total) || 0), 0));
  if (!d.supplier_name.trim()) issues.push("Supplier name is required.");
  if (Math.abs(d.subtotal + d.gst_amount - d.total) > 0.02) issues.push(`Subtotal + GST = ${(d.subtotal + d.gst_amount).toFixed(2)}, but total is ${d.total.toFixed(2)}.`);
  if (d.items.length && Math.abs(sum - d.subtotal) > 0.05 && Math.abs(sum - d.total) > 0.05) issues.push(`Line items add up to ${sum.toFixed(2)}, which matches neither the subtotal nor the total.`);
  if (d.subtotal > 0 && d.gst_amount > 0 && Math.abs(d.gst_amount - d.subtotal * 0.15) > Math.max(0.05, d.subtotal * 0.0015)) issues.push(`GST is ${((d.gst_amount / d.subtotal) * 100).toFixed(1)}% of the subtotal (expected 15%).`);
  if (d.amount_applied > d.total + 0.005) issues.push("Amount already paid is more than the total.");
  if (d.invoice_date && d.due_date && d.due_date < d.invoice_date) issues.push("Due date is before the invoice date.");
  return issues;
}
