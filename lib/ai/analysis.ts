import "server-only";
import { generateJson } from "./json";
import type { ProjectBundle, Risk } from "@/lib/analysis/project";
import type { Evidence, Level, RiskCategory, RiskKind } from "@/lib/risk/rules";
import { todayNZ } from "@/lib/format";

type Lang = "en" | "zh";
const langRule = (lang: Lang) => lang === "zh"
  ? "Write all text in Simplified Chinese (简体中文); keep names, addresses, amounts and reference numbers as written."
  : "Write in plain New Zealand English.";
const r0 = (x: number | null | undefined) => (x == null ? null : Math.round(x));
const nul = (t: string) => ({ type: [t, "null"] });

/** Compact, already-extracted project facts. No original files are sent. */
function projectFacts(b: ProjectBundle) {
  const p = b.project;
  const confirmed = b.invoices.filter((i) => i.status === "confirmed");
  const bySupplier = new Map<string, number>();
  for (const i of confirmed) bySupplier.set(i.supplier, (bySupplier.get(i.supplier) ?? 0) + i.subtotal);
  return {
    today: todayNZ(),
    project: { id: p.id, name: p.name, address: p.address, client: p.client_name, status: p.status, stage: p.current_stage,
      completion_percent: p.completion_percent, start_date: p.start_date, expected_completion_date: p.expected_completion_date,
      budget_excl_gst: r0(p.budget), contract_value: r0(p.contract_value), latest_progress_note: p.latest_progress_note },
    financials_excl_gst: {
      costs_by_status: b.roi.costs, total_cost_forecast: r0(b.roi.totalCost), forecast_final_budgeted_cost: r0(b.roi.forecastFinalBudgetedCost),
      forecast_method: b.roi.eacMethod, budget_variance: r0(b.roi.budgetVariance), revenue_basis: b.roi.revenueBasis, revenue: r0(b.roi.revenue),
      profit: r0(b.roi.profit), roi_percent: b.roi.roi, margin_percent: b.roi.margin, monthly_holding_cost: b.analysis.monthly_holding_cost,
    },
    top_suppliers: [...bySupplier.entries()].sort((a, c) => c[1] - a[1]).slice(0, 8).map(([name, amount]) => ({ name, amount: r0(amount) })),
    invoices: confirmed.slice(0, 40).map((i) => ({ id: i.id, supplier: i.supplier, number: i.number, date: i.date, due: i.due_date,
      excl_gst: r0(i.subtotal), outstanding: r0(i.outstanding), status: i.payment_status })),
    cost_items: b.costItems.map((c) => ({ category: c.category, description: c.description, amount: r0(c.amount), status: c.status })),
    documents: b.documents.slice(0, 25).map((d) => ({
      id: d.id, type: d.doc_type, title: d.title, date: d.doc_date, from: d.from_party, references: d.references_text,
      summary: d.summary, key_points: d.key_points.slice(0, 12), open_actions: d.actions.filter((a) => !a.done).map((a) => a.text).slice(0, 8),
      deadline: d.deadline, cost_impact: d.cost_impact, cost_note: d.cost_note, time_impact: d.time_impact,
      // Contracts / variations / quotes: include the start of the stored text so clauses can be cited.
      ...(["contract", "variation", "quote"].includes(d.doc_type ?? "") && d.full_text ? { text_excerpt: d.full_text.slice(0, 4000) } : {}),
    })),
    revenue_items: b.revenueItems.map((u) => ({ id: u.id, label: u.label, type: u.property_type, quantity: u.quantity, price_base: r0(u.price_base),
      price_conservative: r0(u.price_conservative), price_optimistic: r0(u.price_optimistic), weekly_rent: r0(u.weekly_rent) })),
    comparable_sales: b.comps.map((c) => ({ id: c.id, address: c.address, area: c.area, type: c.property_type, kind: c.price_kind, price: r0(c.price),
      date: c.observed_date, bedrooms: c.bedrooms, floor_area: c.floor_area, source: c.source, notes: c.notes })),
    user_market_notes: b.analysis.market_notes,
  };
}

// ---------------------------------------------------------------- Risk assessment
const RISK_SCHEMA = {
  type: "object", additionalProperties: false, required: ["summary", "risks"],
  properties: {
    summary: { type: "string", description: "2–4 sentences: the project's overall risk position." },
    risks: { type: "array", items: {
      type: "object", additionalProperties: false,
      required: ["match_existing_id", "title", "category", "kind", "description", "evidence_ids", "clause_reference", "root_cause",
        "probability", "impact", "financial_impact", "financial_note", "recommended_action", "horizon_days", "assumptions"],
      properties: {
        match_existing_id: { ...nul("string"), description: "id of an EXISTING AI risk (from existing_risks) that describes the same issue, else null." },
        title: { type: "string" },
        category: { type: "string", enum: ["financial", "contractual", "procurement", "operational", "market"] },
        kind: { type: "string", enum: ["existing", "emerging", "predicted"] },
        description: { type: "string" },
        evidence_ids: { type: "array", items: { type: "string" }, description: "ids of documents, invoices or comparable sales from the data that support this." },
        clause_reference: { ...nul("string"), description: "Contract clause number/heading and document title, when the risk comes from a contract." },
        root_cause: { type: "string" },
        probability: { type: "string", enum: ["low", "medium", "high"] },
        impact: { type: "string", enum: ["low", "medium", "high"] },
        financial_impact: { ...nul("number"), description: "Estimated NZD exposure if it can be estimated from the data, else null." },
        financial_note: { ...nul("string"), description: "How the amount was estimated." },
        recommended_action: { type: "string" },
        horizon_days: { ...nul("integer"), description: "30, 60 or 90 if this could happen in that window; null for existing issues." },
        assumptions: { ...nul("string"), description: "Assumptions behind a prediction, if any." },
      },
    } },
  },
};

type AiRisk = { match_existing_id: string | null; title: string; category: RiskCategory; kind: RiskKind; description: string; evidence_ids: string[];
  clause_reference: string | null; root_cause: string; probability: Level; impact: Level; financial_impact: number | null; financial_note: string | null;
  recommended_action: string; horizon_days: number | null; assumptions: string | null };

export async function assessRisksWithAI(b: ProjectBundle, existing: Risk[], lang: Lang) {
  const facts = projectFacts(b);
  const existingRisks = existing.filter((r) => r.active).map((r) => ({ id: r.id, origin: r.origin, title: r.title, category: r.category, status: r.status }));
  const system = `You are a construction risk analyst for a New Zealand residential builder / developer.
You receive structured facts already extracted from the company's invoices, contracts and project documents, plus its own ROI forecast.
Find practical, project-specific risks — not generic advice. Focus on what rule checks can't see: contract terms (payment terms, retentions,
liquidated damages, termination, extension-of-time, missing agreements), scope gaps, unresolved issues in documents, cross-document conflicts,
and how they could hit cost, programme or profit.
Rules:
- Every risk must cite evidence_ids from the data (document, invoice or comparable-sale ids). A contractual risk must give clause_reference.
- kind: "existing" = already happening, "emerging" = early warning sign, "predicted" = may happen. Never present a prediction as fact.
- Do NOT repeat risks already listed in existing_risks with origin "rule". If one of your risks is the same issue as an existing AI risk, set match_existing_id.
- Market risks only from the comparable sales and user notes provided. Never invent market statistics, prices or trends.
- Do not invent delays or site conditions without progress or document evidence.
- financial_impact only when it can be estimated from the data; explain how in financial_note. Otherwise null.
- Return at most 10 risks, most severe first. It is fine to return fewer, or none.
- ${langRule(lang)}`;
  const prompt = `existing_risks:\n${JSON.stringify(existingRisks)}\n\nproject_data:\n${JSON.stringify(facts)}`;
  const { data, model } = await generateJson<{ summary: string; risks: AiRisk[] }>({ system, prompt, schemaName: "risk_assessment", schema: RISK_SCHEMA, mode: "accurate", maxTokens: 8000 });

  // Keep only findings that trace back to real records.
  const labels = new Map<string, Evidence>();
  for (const d of b.documents) labels.set(d.id, { label: d.title, type: "document", id: d.id });
  for (const i of b.invoices) labels.set(i.id, { label: `${i.supplier}${i.number ? ` #${i.number}` : ""}`, type: "invoice", id: i.id });
  for (const c of b.comps) labels.set(c.id, { label: c.address, type: "comp", id: c.id });
  const aiIds = new Set(existing.filter((r) => r.origin === "ai").map((r) => r.id));
  const risks = (data.risks ?? []).slice(0, 10).map((r) => {
    const evidence = [...new Set(r.evidence_ids ?? [])].map((id) => labels.get(id)).filter(Boolean) as Evidence[];
    return { ...r, evidence, match_existing_id: r.match_existing_id && aiIds.has(r.match_existing_id) ? r.match_existing_id : null,
      horizon_days: [30, 60, 90].includes(Number(r.horizon_days)) ? (Number(r.horizon_days) as 30 | 60 | 90) : null,
      financial_impact: typeof r.financial_impact === "number" && Number.isFinite(r.financial_impact) && r.financial_impact > 0 ? r.financial_impact : null };
  }).filter((r) => r.evidence.length > 0 || (r.kind === "predicted" && r.assumptions));
  return { summary: data.summary, risks, model };
}

// ---------------------------------------------------------------- Sale price estimate
const PRICE_SCHEMA = {
  type: "object", additionalProperties: false, required: ["estimates"],
  properties: { estimates: { type: "array", items: {
    type: "object", additionalProperties: false,
    required: ["revenue_item_id", "conservative", "base", "optimistic", "comp_ids_used", "justification", "preliminary"],
    properties: {
      revenue_item_id: { type: "string" }, conservative: { type: "number" }, base: { type: "number" }, optimistic: { type: "number" },
      comp_ids_used: { type: "array", items: { type: "string" } },
      justification: { type: "string", description: "1–3 sentences referring to the comparables used and adjustments made." },
      preliminary: { type: "boolean", description: "true if fewer than 3 relevant comparables, or they are a poor match." },
    },
  } } },
};

export async function estimatePricesWithAI(b: ProjectBundle, lang: Lang) {
  const system = `You estimate expected selling prices for new residential units in New Zealand using ONLY the comparable sales provided.
For each revenue item give conservative, base and optimistic prices per unit (NZD, GST-inclusive sale prices as usually quoted).
Adjust for differences in property type, bedrooms, floor area, location and age (new builds usually sell above older comparables) and explain briefly.
Use comp_ids_used to list the comparables you relied on. Mark preliminary=true when evidence is thin. Never invent comparables or market data.
${langRule(lang)}`;
  const prompt = JSON.stringify({ project: { name: b.project.name, address: b.project.address },
    revenue_items: projectFacts(b).revenue_items, comparable_sales: projectFacts(b).comparable_sales, user_market_notes: b.analysis.market_notes });
  const { data, model } = await generateJson<{ estimates: { revenue_item_id: string; conservative: number; base: number; optimistic: number; comp_ids_used: string[]; justification: string; preliminary: boolean }[] }>(
    { system, prompt, schemaName: "price_estimates", schema: PRICE_SCHEMA, mode: "accurate", maxTokens: 3000 });
  const compIds = new Set(b.comps.map((c) => c.id));
  const items = new Set(b.revenueItems.map((u) => u.id));
  const estimates = (data.estimates ?? []).filter((e) => items.has(e.revenue_item_id) && e.base > 0 && (e.comp_ids_used ?? []).some((id) => compIds.has(id)))
    .map((e) => { const [lo, mid, hi] = [e.conservative, e.base, e.optimistic].map((x) => Math.round(x)).sort((a, c) => a - c); return { ...e, conservative: lo, base: mid, optimistic: hi }; });
  return { estimates, model };
}

// ---------------------------------------------------------------- Report summary
const REPORT_SCHEMA = {
  type: "object", additionalProperties: false, required: ["overall_assessment", "market_outlook", "recommended_actions"],
  properties: {
    overall_assessment: { type: "string", description: "One balanced paragraph on financial position and expected profitability; name missing information." },
    market_outlook: { type: "string", description: "What the comparable sales / user notes suggest for revenue. Say plainly if there is little market evidence." },
    recommended_actions: { type: "array", items: { type: "string" }, description: "3–6 most important actions for management, most important first." },
  },
};
export type ReportAI = { overall_assessment: string; market_outlook: string; recommended_actions: string[] };

export async function writeReportWithAI(b: ProjectBundle, risks: Risk[], lang: Lang) {
  const system = `You write the management summary of a construction project report for a New Zealand builder / developer.
Use only the figures and risks provided — all calculations are already done; do not recalculate or invent numbers.
Be balanced and specific. Clearly separate facts from forecasts. Mention information that is missing for a reliable forecast.
${langRule(lang)}`;
  const prompt = JSON.stringify({
    ...projectFacts(b), missing_information: b.roi.missing,
    scenarios: b.roi.scenarios.map((s) => ({ scenario: s.key, revenue: r0(s.revenue), cost: r0(s.cost), profit: r0(s.profit), roi_percent: s.roi, assumptions: s.assumptions })),
    risks: risks.filter((r) => r.active && r.status !== "resolved").slice(0, 15).map((r) => ({ title: r.title, category: r.category, kind: r.kind,
      severity: r.severity, financial_impact: r0(r.financial_impact), action: r.recommended_action })),
  });
  return generateJson<ReportAI>({ system, prompt, schemaName: "project_report", schema: REPORT_SCHEMA, mode: "fast", maxTokens: 2000 });
}
