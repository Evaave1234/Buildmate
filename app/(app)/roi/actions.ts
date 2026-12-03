"use server";
import { revalidatePath } from "next/cache";
import { requireCompany } from "@/lib/company";
import { errorMessage } from "@/lib/format";
import { getLang } from "@/lib/i18n/server";
import { compPriceRange, normalizeScenarios, SCENARIO_KEYS } from "@/lib/roi";
import { loadProject, loadRisks } from "@/lib/analysis/project";
import { estimatePricesWithAI, writeReportWithAI } from "@/lib/ai/analysis";
import type { ActionResult } from "@/components/ActionForm";

const str = (fd: FormData, k: string) => { const v = String(fd.get(k) ?? "").trim(); return v === "" ? null : v; };
const numOrNull = (fd: FormData, k: string) => { const v = str(fd, k); if (v === null) return null; const x = Number(v.replace(/[$,\s]/g, "")); return Number.isFinite(x) ? x : NaN; };
const COST_CATEGORIES = ["land", "construction", "subcontractor", "professional", "council", "infrastructure", "finance", "marketing", "legal", "other"];
const COST_STATUSES = ["actual", "committed", "pending", "forecast"];

async function done(projectId: string, ok: string): Promise<ActionResult> {
  revalidatePath(`/roi/${projectId}`); revalidatePath("/roi"); revalidatePath("/risks");
  return { ok };
}
async function fail(e: unknown): Promise<ActionResult> { return { error: errorMessage(e, await getLang()) }; }

export async function saveAssumptions(projectId: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const { supabase, company } = await requireCompany();
  const contingency = numOrNull(fd, "contingency_percent") ?? 0;
  const holding = numOrNull(fd, "monthly_holding_cost") ?? 0;
  const equity = numOrNull(fd, "equity_invested");
  if ([contingency, holding].some((x) => Number.isNaN(x)) || Number.isNaN(equity)) return { error: "Please enter numbers only." };
  if (contingency < 0 || contingency > 100) return { error: "Contingency must be between 0 and 100%." };
  const raw: Record<string, Record<string, unknown>> = {};
  for (const k of SCENARIO_KEYS) raw[k] = { price_change_pct: str(fd, `${k}_price`), cost_change_pct: str(fd, `${k}_cost`), delay_months: str(fd, `${k}_delay`) };
  const { error } = await supabase.from("project_analysis").upsert({
    project_id: projectId, company_id: company.id, contingency_percent: contingency, monthly_holding_cost: holding,
    equity_invested: equity, market_notes: str(fd, "market_notes"), scenarios: normalizeScenarios(raw),
  });
  if (error) return fail(error);
  return done(projectId, "Assumptions saved.");
}

export async function addCostItem(projectId: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const { supabase, company } = await requireCompany();
  const amount = numOrNull(fd, "amount");
  const category = str(fd, "category"); const status = str(fd, "status"); const description = str(fd, "description");
  if (!description) return { error: "Add a description." };
  if (amount === null || Number.isNaN(amount) || amount < 0) return { error: "Enter the amount excl. GST." };
  if (!COST_CATEGORIES.includes(category ?? "") || !COST_STATUSES.includes(status ?? "")) return { error: "Choose a category and status." };
  const { error } = await supabase.from("project_cost_items").insert({ company_id: company.id, project_id: projectId, category, status, description, amount, cost_date: str(fd, "cost_date") });
  if (error) return fail(error);
  return done(projectId, "Cost added.");
}

export async function recordVariation(projectId: string, documentId: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const { supabase, company } = await requireCompany();
  const { data: doc } = await supabase.from("project_documents").select("title, cost_impact").eq("id", documentId).maybeSingle();
  if (!doc?.cost_impact) return { error: "Variation not found." };
  const status = str(fd, "status") === "pending" ? "pending" : "committed";
  const { error } = await supabase.from("project_cost_items").insert({ company_id: company.id, project_id: projectId, category: "construction",
    status, description: `Variation: ${doc.title}`, amount: doc.cost_impact, source_document_id: documentId });
  if (error) return fail(error);
  return done(projectId, status === "committed" ? "Variation recorded as an approved cost." : "Variation recorded as a pending claim.");
}

export async function deleteCostItem(projectId: string, id: string): Promise<ActionResult> {
  const { supabase } = await requireCompany();
  const { error } = await supabase.from("project_cost_items").delete().eq("id", id);
  if (error) return fail(error);
  return done(projectId, "Cost removed.");
}

export async function addRevenueItem(projectId: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const { supabase, company } = await requireCompany();
  const label = str(fd, "label"); const qty = numOrNull(fd, "quantity"); const price = numOrNull(fd, "price_base");
  const rent = numOrNull(fd, "weekly_rent");
  if (!label) return { error: "Name the unit type, e.g. Townhouse A." };
  if (!qty || Number.isNaN(qty) || qty < 1) return { error: "Quantity must be at least 1." };
  if (price === null || Number.isNaN(price) || price < 0) return { error: "Enter the expected selling price per unit." };
  if (Number.isNaN(rent)) return { error: "Weekly rent must be a number." };
  const { error } = await supabase.from("project_revenue_items").insert({ company_id: company.id, project_id: projectId, label,
    property_type: str(fd, "property_type")?.toLowerCase() ?? null, quantity: Math.round(qty), price_base: price, weekly_rent: rent });
  if (error) return fail(error);
  return done(projectId, "Unit type added.");
}

export async function updateRevenuePrices(projectId: string, id: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const { supabase } = await requireCompany();
  const [lo, base, hi] = ["price_conservative", "price_base", "price_optimistic"].map((k) => numOrNull(fd, k));
  if ([lo, base, hi].some((x) => Number.isNaN(x)) || base === null || base < 0) return { error: "Enter prices as numbers (base price is required)." };
  const { error } = await supabase.from("project_revenue_items").update({ price_conservative: lo, price_base: base, price_optimistic: hi,
    price_source: "manual", price_note: str(fd, "price_note") }).eq("id", id);
  if (error) return fail(error);
  return done(projectId, "Prices saved.");
}

export async function deleteRevenueItem(projectId: string, id: string): Promise<ActionResult> {
  const { supabase } = await requireCompany();
  const { error } = await supabase.from("project_revenue_items").delete().eq("id", id);
  if (error) return fail(error);
  return done(projectId, "Unit type removed.");
}

export async function addComp(projectId: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const { supabase, company } = await requireCompany();
  const price = numOrNull(fd, "price"); const address = str(fd, "address"); const source = str(fd, "source");
  if (!address) return { error: "Add the address of the comparable property." };
  if (!price || Number.isNaN(price) || price <= 0) return { error: "Enter the price." };
  if (!source) return { error: "Add where the figure came from (e.g. a listing site or valuation report)." };
  const beds = numOrNull(fd, "bedrooms"); const area = numOrNull(fd, "floor_area");
  const kind = str(fd, "price_kind");
  const { error } = await supabase.from("project_market_comps").insert({ company_id: company.id, project_id: projectId, address, source, price,
    price_kind: kind === "asking" || kind === "weekly_rent" ? kind : "sold", area: str(fd, "area"), property_type: str(fd, "property_type")?.toLowerCase() ?? null,
    observed_date: str(fd, "observed_date"), bedrooms: beds && !Number.isNaN(beds) ? Math.round(beds) : null,
    floor_area: area && !Number.isNaN(area) ? area : null, notes: str(fd, "notes") });
  if (error) return fail(error);
  return done(projectId, "Comparable added.");
}

export async function deleteComp(projectId: string, id: string): Promise<ActionResult> {
  const { supabase } = await requireCompany();
  const { error } = await supabase.from("project_market_comps").delete().eq("id", id);
  if (error) return fail(error);
  return done(projectId, "Comparable removed.");
}

/** No AI: conservative / base / optimistic = 25th percentile / median / 75th percentile of matching sold comparables. */
export async function fillPricesFromComps(projectId: string): Promise<ActionResult> {
  const { supabase } = await requireCompany();
  const b = await loadProject(supabase, projectId);
  if (!b) return { error: "Project not found." };
  let updated = 0; const skipped: string[] = [];
  for (const u of b.revenueItems) {
    const range = compPriceRange(b.comps.filter((c) => c.price_kind === "sold" && u.property_type && c.property_type === u.property_type).map((c) => c.price));
    if (!range) { skipped.push(u.label); continue; }
    const { error } = await supabase.from("project_revenue_items").update({ price_conservative: range.conservative, price_base: range.base, price_optimistic: range.optimistic,
      price_source: "comps", price_note: `From ${range.n} comparable ${u.property_type} sale(s): 25th percentile / median / 75th percentile.${range.n < 3 ? " Preliminary — fewer than 3 comparables." : ""}` }).eq("id", u.id);
    if (error) return fail(error);
    updated++;
  }
  if (!updated) return { error: "No sold comparables match the property types of your units. Add comparables with the same property type." };
  await done(projectId, "");
  return { ok: `Prices filled from comparables for ${updated} unit type(s).${skipped.length ? ` No matching comparables for: ${skipped.join(", ")}.` : ""}` };
}

export async function estimatePricesAI(projectId: string): Promise<ActionResult> {
  const { supabase } = await requireCompany();
  const b = await loadProject(supabase, projectId);
  if (!b) return { error: "Project not found." };
  if (!b.revenueItems.length) return { error: "Add the unit types first." };
  if (!b.comps.some((c) => c.price_kind === "sold")) return { error: "Add at least one comparable sale first — the AI only estimates from real comparables." };
  try {
    const { estimates } = await estimatePricesWithAI(b, await getLang());
    if (!estimates.length) return { error: "The AI couldn't make an estimate from these comparables. Add closer matches (same suburb and property type)." };
    for (const e of estimates) {
      await supabase.from("project_revenue_items").update({ price_conservative: e.conservative, price_base: e.base, price_optimistic: e.optimistic,
        price_source: "ai", price_note: `${e.preliminary ? "Preliminary. " : ""}${e.justification}` }).eq("id", e.revenue_item_id);
    }
    await done(projectId, "");
    return { ok: `AI estimated prices for ${estimates.length} unit type(s). Review and adjust them if needed.` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

export async function generateReportAI(projectId: string): Promise<ActionResult> {
  const { supabase, company } = await requireCompany();
  const b = await loadProject(supabase, projectId);
  if (!b) return { error: "Project not found." };
  if (b.analysis.report_ai_at && Date.now() - Date.parse(b.analysis.report_ai_at) < 60_000) return { error: "The summary was just generated. Please wait a minute before running it again." };
  try {
    const risks = await loadRisks(supabase, projectId);
    const { data, model } = await writeReportWithAI(b, risks, await getLang());
    const { error } = await supabase.from("project_analysis").upsert({ project_id: projectId, company_id: company.id,
      report_ai_text: JSON.stringify(data), report_ai_model: model, report_ai_at: new Date().toISOString() });
    if (error) return fail(error);
    revalidatePath(`/roi/${projectId}/report`);
    return { ok: "Management summary updated." };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) }; // the previous summary is kept
  }
}
