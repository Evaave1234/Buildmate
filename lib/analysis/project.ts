import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { calculateRoi, normalizeScenarios, type CostStatus, type RoiInput, type RoiResult, type Scenarios } from "@/lib/roi";
import { detectRisks, severityOf, type Evidence, type RiskDraft, type RuleInput } from "@/lib/risk/rules";
import { todayNZ } from "@/lib/format";
import type { ProjectFin } from "@/lib/types";

export type Analysis = {
  project_id: string; contingency_percent: number; monthly_holding_cost: number; equity_invested: number | null;
  scenarios: Scenarios; market_notes: string | null;
  risk_ai_at: string | null; risk_ai_model: string | null; risk_ai_summary: string | null;
  report_ai_at: string | null; report_ai_model: string | null; report_ai_text: string | null;
};
export type CostItem = { id: string; category: string; description: string; amount: number; status: CostStatus; cost_date: string | null; source_document_id: string | null };
export type RevenueItem = { id: string; label: string; property_type: string | null; quantity: number; price_base: number;
  price_conservative: number | null; price_optimistic: number | null; weekly_rent: number | null; price_source: string; price_note: string | null };
export type Comp = { id: string; address: string; area: string | null; property_type: string | null; price_kind: string; price: number;
  observed_date: string | null; bedrooms: number | null; floor_area: number | null; source: string; notes: string | null };
export type ProjectDoc = { id: string; title: string; doc_type: string | null; doc_date: string | null; from_party: string | null;
  summary: string | null; key_points: string[]; actions: { text: string; done?: boolean; due_date?: string | null }[];
  deadline: string | null; cost_impact: number | null; cost_note: string | null; time_impact: string | null;
  references_text: string | null; full_text: string | null; updated_at: string };
export type Risk = RiskDraft & { id: string; origin: "rule" | "ai"; severity: number; active: boolean; status: "open" | "reviewed" | "resolved";
  assignee: string | null; action_due: string | null; notes: string | null; project_id: string; first_detected_at: string; last_detected_at: string };

const n = (v: unknown) => { const x = Number(v ?? 0); return Number.isFinite(x) ? x : 0; };
const nn = (v: unknown) => (v === null || v === undefined || v === "" ? null : n(v));

export function defaultAnalysis(projectId: string): Analysis {
  return { project_id: projectId, contingency_percent: 5, monthly_holding_cost: 0, equity_invested: null, scenarios: normalizeScenarios(null),
    market_notes: null, risk_ai_at: null, risk_ai_model: null, risk_ai_summary: null, report_ai_at: null, report_ai_model: null, report_ai_text: null };
}

/**
 * Everything the ROI and risk features need for one project, read from the existing tables.
 * Nothing here calls AI. Documents are used as already extracted on upload — never re-read.
 */
export async function loadProject(supabase: SupabaseClient, projectId: string) {
  const [proj, an, costs, revs, comps, invs, items, docs] = await Promise.all([
    supabase.from("project_financials").select("*").eq("id", projectId).maybeSingle<ProjectFin>(),
    supabase.from("project_analysis").select("*").eq("project_id", projectId).maybeSingle(),
    supabase.from("project_cost_items").select("*").eq("project_id", projectId).order("created_at"),
    supabase.from("project_revenue_items").select("*").eq("project_id", projectId).order("created_at"),
    supabase.from("project_market_comps").select("*").eq("project_id", projectId).order("observed_date", { ascending: false, nullsFirst: false }),
    supabase.from("invoice_balances").select("id, supplier_display_name, invoice_number, invoice_date, due_date, subtotal, total, outstanding, payment_status, status, confirmed_at, created_at")
      .eq("project_id", projectId),
    supabase.from("invoice_items").select("invoice_id, description, unit_price, quantity, invoices!inner(project_id, status, invoice_date, supplier_name)")
      .eq("invoices.project_id", projectId).eq("invoices.status", "confirmed").limit(2000),
    supabase.from("project_documents").select("id, title, doc_type, doc_date, from_party, summary, key_points, actions, deadline, cost_impact, cost_note, time_impact, references_text, full_text, updated_at")
      .eq("project_id", projectId).eq("status", "done").order("created_at", { ascending: false }).limit(60),
  ]);
  const project = proj.data;
  if (!project) return null;

  const analysis: Analysis = an.data
    ? { ...defaultAnalysis(projectId), ...an.data, contingency_percent: n(an.data.contingency_percent), monthly_holding_cost: n(an.data.monthly_holding_cost),
        equity_invested: nn(an.data.equity_invested), scenarios: normalizeScenarios(an.data.scenarios) }
    : defaultAnalysis(projectId);
  const costItems: CostItem[] = (costs.data ?? []).map((c) => ({ ...c, amount: n(c.amount) }));
  const revenueItems: RevenueItem[] = (revs.data ?? []).map((r) => ({ ...r, quantity: n(r.quantity), price_base: n(r.price_base),
    price_conservative: nn(r.price_conservative), price_optimistic: nn(r.price_optimistic), weekly_rent: nn(r.weekly_rent) }));
  const compList: Comp[] = (comps.data ?? []).map((c) => ({ ...c, price: n(c.price), floor_area: nn(c.floor_area) }));
  const invoices = (invs.data ?? []).map((i) => ({
    id: i.id as string, supplier: (i.supplier_display_name as string | null) ?? "Unknown supplier", number: i.invoice_number as string | null,
    date: i.invoice_date as string | null, due_date: i.due_date as string | null, subtotal: n(i.subtotal), total: n(i.total),
    outstanding: n(i.outstanding), payment_status: i.payment_status as string, status: i.status as "draft" | "confirmed",
    changed_at: (i.confirmed_at ?? i.created_at) as string,
  }));
  type ItemRow = { invoice_id: string; description: string; unit_price: number | null; quantity: number | null; invoices: { invoice_date: string | null; supplier_name: string | null } };
  const itemRows = ((items.data ?? []) as unknown as ItemRow[]).map((r) => ({
    invoice_id: r.invoice_id, description: r.description, unit_price: nn(r.unit_price), quantity: nn(r.quantity),
    supplier: invoices.find((i) => i.id === r.invoice_id)?.supplier ?? r.invoices.supplier_name ?? "Unknown supplier", date: r.invoices.invoice_date,
  }));
  const documents: ProjectDoc[] = (docs.data ?? []).map((d) => ({ ...d, title: d.title ?? "Untitled document", key_points: d.key_points ?? [], actions: d.actions ?? [], cost_impact: nn(d.cost_impact) }));

  const recordedVariationIds = costItems.map((c) => c.source_document_id).filter(Boolean) as string[];
  const pendingVariations = documents
    .filter((d) => d.doc_type === "variation" && (d.cost_impact ?? 0) > 0 && !recordedVariationIds.includes(d.id))
    .map((d) => ({ id: d.id, title: d.title, amount: d.cost_impact! }));
  const confirmed = invoices.filter((i) => i.status === "confirmed");

  const roiInput: RoiInput = {
    budget: n(project.budget), contractValue: n(project.contract_value), completionPercent: n(project.completion_percent),
    invoicedExcl: confirmed.reduce((t, i) => t + i.subtotal, 0),
    draftInvoicesExcl: invoices.filter((i) => i.status === "draft").reduce((t, i) => t + i.subtotal, 0),
    costItems, pendingVariations, revenueItems,
    contingencyPercent: analysis.contingency_percent, monthlyHoldingCost: analysis.monthly_holding_cost,
    equityInvested: analysis.equity_invested, scenarios: analysis.scenarios,
  };
  const roi: RoiResult = calculateRoi(roiInput);

  const ruleInput: RuleInput = {
    today: todayNZ(),
    project: { id: project.id, name: project.name, budget: n(project.budget), contract_value: n(project.contract_value),
      completion_percent: n(project.completion_percent), status: project.status, is_delayed: !!project.is_delayed, expected_completion_date: project.expected_completion_date },
    roi, monthlyHoldingCost: analysis.monthly_holding_cost, invoices, items: itemRows, documents, recordedVariationIds,
    revenueItems, comps: compList,
  };

  // When did the project's information last change? Used to tell whether the AI assessment is out of date.
  const dataChangedAt = [(project as unknown as { updated_at: string }).updated_at, ...invoices.map((i) => i.changed_at), ...documents.map((d) => d.updated_at),
    ...costItems.map((c) => (c as unknown as { created_at: string }).created_at), ...revenueItems.map((r) => (r as unknown as { created_at: string }).created_at),
    ...compList.map((c) => (c as unknown as { created_at: string }).created_at)].filter(Boolean).sort().pop() ?? null;

  return { project, analysis, costItems, revenueItems, comps: compList, invoices, documents, pendingVariations, roiInput, roi, ruleInput, dataChangedAt };
}
export type ProjectBundle = NonNullable<Awaited<ReturnType<typeof loadProject>>>;

const RULE_FIELDS = ["category", "kind", "title", "description", "evidence", "root_cause", "probability", "impact", "financial_impact", "financial_note", "recommended_action", "horizon_days"] as const;

/**
 * Bring the rule-based risks for a project up to date. Same issue → same row (by fingerprint),
 * so nothing is duplicated and the user's status / assignee / notes are kept.
 * Risks that are no longer detected are marked inactive, not deleted.
 */
export async function syncRuleRisks(supabase: SupabaseClient, companyId: string, bundle: ProjectBundle) {
  const drafts = detectRisks(bundle.ruleInput);
  const { data: existing } = await supabase.from("project_risks").select("*").eq("project_id", bundle.project.id).eq("origin", "rule");
  const byFp = new Map((existing ?? []).map((r) => [r.fingerprint as string, r]));
  const now = new Date().toISOString();
  const changed = drafts.filter((d) => {
    const e = byFp.get(d.fingerprint);
    if (!e || !e.active) return true;
    return RULE_FIELDS.some((k) => stable(normalizeVal(e[k])) !== stable(normalizeVal(d[k])));
  });
  if (changed.length) {
    await supabase.from("project_risks").upsert(changed.map((d) => ({
      ...d, company_id: companyId, project_id: bundle.project.id, origin: "rule", severity: severityOf(d.probability, d.impact),
      active: true, last_detected_at: now,
    })), { onConflict: "project_id,fingerprint" });
  }
  const gone = (existing ?? []).filter((e) => e.active && !drafts.some((d) => d.fingerprint === e.fingerprint)).map((e) => e.id);
  if (gone.length) await supabase.from("project_risks").update({ active: false }).in("id", gone);
}

/** JSON with sorted keys — Postgres jsonb reorders keys, so plain JSON.stringify would always differ. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}

function normalizeVal(v: unknown) {
  if (typeof v === "number" || (typeof v === "string" && v !== "" && !isNaN(Number(v)) && /^-?\d+(\.\d+)?$/.test(v))) return Math.round(Number(v) * 100) / 100;
  return v ?? null;
}

export async function loadRisks(supabase: SupabaseClient, projectId?: string) {
  let q = supabase.from("project_risks").select("*, projects(name)").order("severity", { ascending: false }).order("financial_impact", { ascending: false, nullsFirst: false });
  if (projectId) q = q.eq("project_id", projectId);
  const { data } = await q;
  return (data ?? []).map((r) => ({ ...r, financial_impact: nn(r.financial_impact), evidence: (r.evidence ?? []) as Evidence[],
    project_name: (r.projects as { name: string } | null)?.name ?? "" })) as (Risk & { project_name: string })[];
}
