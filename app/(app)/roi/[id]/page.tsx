import Link from "next/link";
import { notFound } from "next/navigation";
import clsx from "clsx";
import { FileBarChart, ShieldAlert, Sparkles, Trash2, Calculator } from "lucide-react";
import { requireCompany } from "@/lib/company";
import { getI18n } from "@/lib/i18n/server";
import { EmptyState, PageHeader, SectionCard, StatCard } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { loadProject } from "@/lib/analysis/project";
import { aiLabel } from "@/lib/ai/openai";
import { compPriceRange, SCENARIO_KEYS } from "@/lib/roi";
import { money } from "@/lib/format";
import {
  addComp, addCostItem, addRevenueItem, deleteComp, deleteCostItem, deleteRevenueItem, estimatePricesAI,
  fillPricesFromComps, recordVariation, saveAssumptions, updateRevenuePrices,
} from "../actions";

const COST_CATEGORY_LABEL: Record<string, string> = {
  land: "Land", construction: "Construction", subcontractor: "Subcontractor", professional: "Professional & consultancy fees",
  council: "Consent & council", infrastructure: "Infrastructure", finance: "Finance & interest", marketing: "Marketing & selling",
  legal: "Legal & transaction", other: "Other",
};
const STATUS_LABEL: Record<string, string> = { actual: "Actual", committed: "Committed", pending: "Pending claim", forecast: "Forecast" };
const STATUS_HINT: Record<string, string> = {
  actual: "Already incurred: confirmed invoices + costs you marked actual.",
  committed: "Signed or approved, not yet invoiced.",
  pending: "Invoices awaiting review, claims and variations not yet approved.",
  forecast: "Estimate to complete the budgeted work, contingency and forecast costs.",
};
const STATUS_COLOR: Record<string, string> = { actual: "bg-navy", committed: "bg-brand", pending: "bg-amber-400", forecast: "bg-slate-300" };
const SCENARIO_LABEL: Record<string, string> = { optimistic: "Optimistic", base: "Base", pessimistic: "Pessimistic" };
const pct = (v: number | null) => (v == null ? "—" : `${v.toFixed(1)}%`);

export default async function RoiProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireCompany();
  const { t } = await getI18n();
  const b = await loadProject(supabase, id);
  if (!b) notFound();
  const { project: p, roi, analysis: a } = b;
  const label = await aiLabel();
  const noRevenue = roi.revenueBasis === "none";
  const types = [...new Set(b.comps.map((c) => c.property_type).filter(Boolean))] as string[];
  const maxAbsProfit = Math.max(1, ...roi.scenarios.map((s) => Math.abs(s.profit)));

  return (
    <>
      <PageHeader title={`${t("Project ROI")} — ${p.name}`}
        subtitle={t("All figures NZD excl. GST (GST is treated as claimable). Calculated from your records — no AI is used for the numbers.")}
        actions={<>
          <Link href={`/roi/${id}/report`} className="btn-primary"><FileBarChart className="h-4 w-4" />{t("Project report")}</Link>
          <Link href={`/risks?project=${id}`} className="btn-secondary"><ShieldAlert className="h-4 w-4" />{t("Risks")}</Link>
        </>} />

      <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={t("Expected revenue")} value={noRevenue ? "—" : money(roi.revenue)}
          hint={roi.revenueBasis === "units" ? t("Gross development value (GDV)") : roi.revenueBasis === "contract" ? t("Contract value") : t("Add units for sale below")} estimate />
        <StatCard label={t("Forecast total cost")} value={money(roi.totalCost)} hint={t("Actual + committed + pending + forecast")} estimate />
        <StatCard label={t("Expected net profit")} value={noRevenue ? "—" : money(roi.profit)} tone={noRevenue ? "default" : roi.profit < 0 ? "bad" : "good"} estimate />
        <StatCard label={t("Expected ROI · margin")} value={noRevenue ? "—" : `${pct(roi.roi)} · ${pct(roi.margin)}`} hint={t("Profit ÷ cost · profit ÷ revenue")} estimate />
      </div>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={t("Budget")} value={p.budget > 0 ? money(p.budget) : "—"} hint={t("For invoiced work")} />
        <StatCard label={t("Remaining budget")} value={roi.remainingBudget == null ? "—" : money(roi.remainingBudget)} tone={(roi.remainingBudget ?? 0) < 0 ? "bad" : "default"} />
        <StatCard label={t("Budget variance")} value={roi.budgetVariance == null ? "—" : money(roi.budgetVariance)}
          tone={(roi.budgetVariance ?? 0) > 0 ? "bad" : "default"} hint={t("Forecast final cost {c} − budget", { c: money(roi.forecastFinalBudgetedCost) })} estimate />
        <StatCard label={t("Return on equity")} value={pct(roi.returnOnEquity)} hint={a.equity_invested ? t("Equity {e}", { e: money(a.equity_invested) }) : t("Enter equity invested below")} estimate />
      </div>

      {roi.missing.length > 0 && (
        <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-semibold">{t("Information needed for a reliable forecast")}</p>
          <ul className="mt-1 list-disc pl-5">{roi.missing.map((m) => <li key={m}>{t(m)}</li>)}</ul>
        </div>
      )}

      {/* ---------------- Costs */}
      <SectionCard className="mb-6" title={t("Project costs")}>
        <div className="p-4">
          <div className="mb-3 flex h-3 overflow-hidden rounded-full bg-slate-100">
            {(["actual", "committed", "pending", "forecast"] as const).map((k) => roi.costTotal > 0 && roi.costs[k] > 0 && (
              <div key={k} className={STATUS_COLOR[k]} style={{ width: `${(roi.costs[k] / roi.costTotal) * 100}%` }} title={t(STATUS_LABEL[k])} />
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            {(["actual", "committed", "pending", "forecast"] as const).map((k) => (
              <div key={k} className="rounded-lg border border-slate-200 p-3">
                <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-soft"><span className={clsx("h-2.5 w-2.5 rounded-full", STATUS_COLOR[k])} />{t(STATUS_LABEL[k])}</p>
                <p className="mt-1 text-lg font-bold tabular-nums">{money(roi.costs[k])}</p>
                <p className="text-xs text-ink-faint">{t(STATUS_HINT[k])}</p>
              </div>
            ))}
          </div>
        </div>
        <ul className="divide-y divide-slate-100 border-t border-slate-100 text-sm">
          <CostRow label={t("Confirmed invoices on this project")} status="actual" amount={b.roiInput.invoicedExcl} note={t("{n} invoice(s)", { n: b.invoices.filter((i) => i.status === "confirmed").length })} />
          {b.roiInput.draftInvoicesExcl > 0 && <CostRow label={t("Invoices waiting for review")} status="pending" amount={b.roiInput.draftInvoicesExcl} />}
          {roi.estimateToComplete > 0 && <CostRow label={t("Estimate to complete budgeted work")} status="forecast" amount={roi.estimateToComplete}
            note={roi.eacMethod === "spend_trend" ? t("Based on the spending rate: spend ÷ {pct}% complete", { pct: p.completion_percent }) : t("Remaining budget")} />}
          {roi.contingency > 0 && <CostRow label={t("Contingency ({pct}% of estimate to complete)", { pct: a.contingency_percent })} status="forecast" amount={roi.contingency} />}
          {b.pendingVariations.map((v) => (
            <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
              <div className="min-w-0"><Link href={`/documents/${v.id}`} className="font-medium hover:underline">{t("Variation")}: {v.title}</Link>
                <p className="text-xs text-ink-faint">{t("Pending claim")} · {t("found in an uploaded document")}</p></div>
              <div className="flex items-center gap-2">
                <span className="tabular-nums">{money(v.amount)}</span>
                <ActionForm action={recordVariation.bind(null, id, v.id)}><input type="hidden" name="status" value="committed" />
                  <SubmitButton className="btn-secondary px-2 py-1 text-xs" pendingText="…">{t("Mark approved")}</SubmitButton></ActionForm>
              </div>
            </li>
          ))}
          {b.costItems.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-2 px-4 py-2.5">
              <div className="min-w-0"><p className="truncate font-medium">{c.description}</p>
                <p className="text-xs text-ink-faint">{t(COST_CATEGORY_LABEL[c.category])} · {t(STATUS_LABEL[c.status])}{c.cost_date && ` · ${c.cost_date}`}</p></div>
              <div className="flex items-center gap-2">
                <span className="tabular-nums">{money(c.amount)}</span>
                <ActionForm action={deleteCostItem.bind(null, id, c.id)}><SubmitButton className="btn-ghost p-1" pendingText="…"><Trash2 className="h-4 w-4" aria-label={t("Remove")} /></SubmitButton></ActionForm>
              </div>
            </li>
          ))}
        </ul>
        <ActionForm action={addCostItem.bind(null, id)} resetOnSuccess className="grid grid-cols-2 gap-3 border-t border-slate-100 bg-slate-50 p-4 sm:grid-cols-6">
          <p className="col-span-2 text-sm font-semibold sm:col-span-6">{t("Add a cost that isn't in your invoices or budget")} <span className="font-normal text-ink-soft">{t("(land, finance, marketing, legal… don't re-enter uploaded invoices)")}</span></p>
          <div className="col-span-2"><label className="label" htmlFor="description">{t("Description")}</label><input id="description" name="description" className="input" required placeholder={t("e.g. Land purchase")} /></div>
          <div><label className="label" htmlFor="category">{t("Category")}</label>
            <select id="category" name="category" className="input">{Object.entries(COST_CATEGORY_LABEL).map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}</select></div>
          <div><label className="label" htmlFor="status">{t("Status")}</label>
            <select id="status" name="status" className="input">{Object.entries(STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}</select></div>
          <div><label className="label" htmlFor="amount">{t("Amount excl. GST")}</label><input id="amount" name="amount" inputMode="decimal" className="input" required placeholder="0" /></div>
          <div className="flex items-end"><SubmitButton className="btn-primary w-full">{t("Add cost")}</SubmitButton></div>
        </ActionForm>
      </SectionCard>

      {/* ---------------- Revenue */}
      <SectionCard className="mb-6" title={t("Expected revenue")}
        action={b.revenueItems.length > 0 && <div className="flex flex-wrap gap-2">
          <ActionForm action={fillPricesFromComps.bind(null, id)}><SubmitButton className="btn-secondary px-2.5 py-1.5 text-xs" pendingText={t("Calculating…")}><Calculator className="h-3.5 w-3.5" />{t("Prices from comparables")}</SubmitButton></ActionForm>
          {label && <ActionForm action={estimatePricesAI.bind(null, id)}><SubmitButton className="btn-secondary px-2.5 py-1.5 text-xs" pendingText={t("Estimating…")}><Sparkles className="h-3.5 w-3.5" />{t("AI price estimate")}</SubmitButton></ActionForm>}
        </div>}>
        {b.revenueItems.length === 0 ? (
          <p className="px-4 py-4 text-sm text-ink-soft">{p.contract_value > 0
            ? t("No units entered, so revenue = the contract value ({v}). For a development, add each unit type and its expected selling price.", { v: money(p.contract_value) })
            : t("Add each unit type with its expected selling price to calculate the gross development value (GDV).")}</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {b.revenueItems.map((u) => (
              <li key={u.id} className="px-4 py-3 text-sm">
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-medium">{u.label} <span className="font-normal text-ink-soft">× {u.quantity}{u.property_type && ` · ${u.property_type}`}{u.weekly_rent ? ` · ${money(u.weekly_rent)}/${t("week rent")}` : ""}</span></p>
                  <p className="font-semibold tabular-nums">{money(u.quantity * u.price_base)}</p>
                </div>
                <ActionForm action={updateRevenuePrices.bind(null, id, u.id)} className="grid grid-cols-3 gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
                  <PriceInput name="price_conservative" label={t("Conservative")} v={u.price_conservative} />
                  <PriceInput name="price_base" label={t("Base")} v={u.price_base} required />
                  <PriceInput name="price_optimistic" label={t("Optimistic")} v={u.price_optimistic} />
                  <div className="col-span-3 flex items-end sm:col-span-1"><SubmitButton className="btn-secondary w-full px-3 py-2 text-xs">{t("Save prices")}</SubmitButton></div>
                </ActionForm>
                <div className="mt-1 flex items-start justify-between gap-2">
                  <p className="text-xs text-ink-faint">{u.price_source !== "manual" && <b className="mr-1 text-violet-700">{u.price_source === "ai" ? t("AI estimate") : t("From comparables")}</b>}{u.price_note ?? t("Per-unit prices. Conservative / optimistic are used in the scenarios.")}</p>
                  <ActionForm action={deleteRevenueItem.bind(null, id, u.id)}><SubmitButton className="btn-ghost p-1 text-xs" pendingText="…"><Trash2 className="h-3.5 w-3.5" aria-label={t("Remove")} /></SubmitButton></ActionForm>
                </div>
              </li>
            ))}
            <li className="flex justify-between bg-slate-50 px-4 py-2.5 text-sm font-semibold"><span>{t("Gross development value (GDV)")}</span><span className="tabular-nums">{money(roi.revenue)}</span></li>
            {roi.annualRent > 0 && <li className="flex justify-between px-4 py-2 text-sm"><span>{t("Annual rental income (if held)")}</span><span className="tabular-nums">{money(roi.annualRent)} · {t("gross yield")} {pct(roi.grossYield)}</span></li>}
          </ul>
        )}
        <ActionForm action={addRevenueItem.bind(null, id)} resetOnSuccess className="grid grid-cols-2 gap-3 border-t border-slate-100 bg-slate-50 p-4 sm:grid-cols-6">
          <div className="col-span-2"><label className="label" htmlFor="label">{t("Unit type")}</label><input id="label" name="label" className="input" required placeholder={t("e.g. Townhouse A")} /></div>
          <div><label className="label" htmlFor="property_type">{t("Property type")}</label><input id="property_type" name="property_type" className="input" placeholder={t("townhouse")} list="ptypes" /></div>
          <div><label className="label" htmlFor="quantity">{t("Quantity")}</label><input id="quantity" name="quantity" type="number" min={1} defaultValue={1} className="input" required /></div>
          <div><label className="label" htmlFor="price_base">{t("Price per unit")}</label><input id="price_base" name="price_base" inputMode="decimal" className="input" required placeholder="850000" /></div>
          <div><label className="label" htmlFor="weekly_rent">{t("Weekly rent (optional)")}</label><input id="weekly_rent" name="weekly_rent" inputMode="decimal" className="input" /></div>
          <div className="col-span-2 flex justify-end sm:col-span-6"><SubmitButton>{t("Add unit type")}</SubmitButton></div>
          <datalist id="ptypes">{["townhouse", "house", "apartment", "terrace", "duplex", ...types].filter((v, k, s) => s.indexOf(v) === k).map((v) => <option key={v} value={v} />)}</datalist>
        </ActionForm>
      </SectionCard>

      {/* ---------------- Market */}
      <SectionCard className="mb-6" title={t("Market comparables")}>
        <div id="comps" className="border-b border-slate-100 px-4 py-3 text-xs text-ink-soft">
          {t("No live property-market feed is connected. Enter recent comparable sales, asking prices or rents yourself, with their source — the price estimates and market risks only use what's entered here.")}
        </div>
        {types.length > 0 && (
          <div className="flex flex-wrap gap-2 border-b border-slate-100 px-4 py-3 text-xs">
            {types.map((ty) => { const r = compPriceRange(b.comps.filter((c) => c.property_type === ty && c.price_kind === "sold").map((c) => c.price)); return r && (
              <span key={ty} className="rounded-lg bg-slate-100 px-2 py-1"><b>{ty}</b>: {t("median")} {money(r.base)} ({money(r.conservative)}–{money(r.optimistic)}, {t("{n} sale(s)", { n: r.n })})</span>
            ); })}
          </div>
        )}
        {b.comps.length === 0 ? <EmptyState title={t("No comparables yet")} body={t("Add 3–5 recent sales of similar properties in the same suburb.")} /> : (
          <ul className="divide-y divide-slate-100 text-sm">
            {b.comps.map((c) => (
              <li key={c.id} className="flex items-start justify-between gap-3 px-4 py-2.5">
                <div className="min-w-0">
                  <p className="font-medium">{c.address}{c.area && <span className="font-normal text-ink-soft">, {c.area}</span>}</p>
                  <p className="text-xs text-ink-faint">{[c.property_type, c.bedrooms && `${c.bedrooms} ${t("bed")}`, c.floor_area && `${c.floor_area} m²`, c.observed_date, `${t("Source")}: ${c.source}`].filter(Boolean).join(" · ")}</p>
                  {c.notes && <p className="text-xs text-ink-soft">{c.notes}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <div className="text-right"><p className="font-semibold tabular-nums">{money(c.price)}</p>
                    <p className="text-[11px] text-ink-faint">{c.price_kind === "sold" ? t("Sold") : c.price_kind === "asking" ? t("Asking") : t("Weekly rent")}</p></div>
                  <ActionForm action={deleteComp.bind(null, id, c.id)}><SubmitButton className="btn-ghost p-1" pendingText="…"><Trash2 className="h-4 w-4" aria-label={t("Remove")} /></SubmitButton></ActionForm>
                </div>
              </li>
            ))}
          </ul>
        )}
        <ActionForm action={addComp.bind(null, id)} resetOnSuccess className="grid grid-cols-2 gap-3 border-t border-slate-100 bg-slate-50 p-4 sm:grid-cols-6">
          <div className="col-span-2"><label className="label" htmlFor="address">{t("Address")}</label><input id="address" name="address" className="input" required /></div>
          <div><label className="label" htmlFor="area">{t("Suburb")}</label><input id="area" name="area" className="input" /></div>
          <div><label className="label" htmlFor="c_type">{t("Property type")}</label><input id="c_type" name="property_type" className="input" list="ptypes" placeholder="townhouse" /></div>
          <div><label className="label" htmlFor="price_kind">{t("Price type")}</label>
            <select id="price_kind" name="price_kind" className="input"><option value="sold">{t("Sold")}</option><option value="asking">{t("Asking")}</option><option value="weekly_rent">{t("Weekly rent")}</option></select></div>
          <div><label className="label" htmlFor="price">{t("Price")}</label><input id="price" name="price" inputMode="decimal" className="input" required /></div>
          <div><label className="label" htmlFor="observed_date">{t("Date")}</label><input id="observed_date" name="observed_date" type="date" className="input" /></div>
          <div><label className="label" htmlFor="bedrooms">{t("Bedrooms")}</label><input id="bedrooms" name="bedrooms" type="number" min={0} className="input" /></div>
          <div><label className="label" htmlFor="floor_area">{t("Floor m²")}</label><input id="floor_area" name="floor_area" inputMode="decimal" className="input" /></div>
          <div className="col-span-2 sm:col-span-3"><label className="label" htmlFor="source">{t("Source")}</label><input id="source" name="source" className="input" required placeholder={t("e.g. OneRoof sold listing, REINZ report, valuer")} /></div>
          <div className="col-span-2 sm:col-span-5"><label className="label" htmlFor="c_notes">{t("Notes")}</label><input id="c_notes" name="notes" className="input" /></div>
          <div className="col-span-2 flex items-end sm:col-span-1"><SubmitButton className="btn-primary w-full">{t("Add")}</SubmitButton></div>
        </ActionForm>
      </SectionCard>

      {/* ---------------- Scenarios */}
      <SectionCard className="mb-6" title={t("Scenario analysis")} bodyClassName="overflow-hidden">
        <div className="grid gap-px bg-slate-100 sm:grid-cols-3">
          {roi.scenarios.map((s) => (
            <div key={s.key} className={clsx("bg-white p-4", s.key === "base" && "ring-2 ring-inset ring-brand/40")}>
              <p className="text-xs font-bold uppercase tracking-wide text-ink-soft">{t(SCENARIO_LABEL[s.key])}</p>
              <p className={clsx("mt-1 text-2xl font-bold tabular-nums", s.profit < 0 ? "text-red-700" : "text-emerald-700")}>{noRevenue ? "—" : money(s.profit)}</p>
              <div className="my-2 h-2 rounded-full bg-slate-100"><div className={clsx("h-full rounded-full", s.profit < 0 ? "bg-red-500" : "bg-emerald-500")} style={{ width: `${(Math.abs(s.profit) / maxAbsProfit) * 100}%` }} /></div>
              <dl className="space-y-1 text-sm">
                <Row k={t("Revenue")} v={money(s.revenue)} /><Row k={t("Total cost")} v={money(s.cost)} />
                <Row k={t("ROI · margin")} v={`${pct(s.roi)} · ${pct(s.margin)}`} />
                {s.key !== "base" && <Row k={t("vs base")} v={money(s.vsBase)} bad={s.vsBase < 0} />}
              </dl>
            </div>
          ))}
        </div>
        <ActionForm action={saveAssumptions.bind(null, id)} className="space-y-4 border-t border-slate-100 bg-slate-50 p-4">
          <p className="text-sm font-semibold">{t("Assumptions (all editable)")}</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[28rem] text-sm">
              <thead><tr className="text-left text-xs uppercase tracking-wide text-ink-soft"><th className="py-1 pr-2" />{SCENARIO_KEYS.map((k) => <th key={k} className="px-1 py-1">{t(SCENARIO_LABEL[k])}</th>)}</tr></thead>
              <tbody>
                <AssumptionRow label={t("Sale price change %")} hint={t("For units without their own conservative / optimistic price")} field="price" a={a.scenarios} />
                <AssumptionRow label={t("Change in costs not yet incurred %")} field="cost" a={a.scenarios} />
                <AssumptionRow label={t("Delay (months)")} field="delay" a={a.scenarios} />
              </tbody>
            </table>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div><label className="label" htmlFor="contingency_percent">{t("Contingency %")}</label><input id="contingency_percent" name="contingency_percent" inputMode="decimal" className="input" defaultValue={a.contingency_percent} /></div>
            <div><label className="label" htmlFor="monthly_holding_cost">{t("Holding & finance cost per month")}</label><input id="monthly_holding_cost" name="monthly_holding_cost" inputMode="decimal" className="input" defaultValue={a.monthly_holding_cost || ""} placeholder="0" /></div>
            <div><label className="label" htmlFor="equity_invested">{t("Equity invested")}</label><input id="equity_invested" name="equity_invested" inputMode="decimal" className="input" defaultValue={a.equity_invested ?? ""} /></div>
          </div>
          <div><label className="label" htmlFor="market_notes">{t("Your market assumptions")}</label>
            <textarea id="market_notes" name="market_notes" rows={2} className="input" defaultValue={a.market_notes ?? ""} placeholder={t("e.g. Agent expects 4–6 weeks to sell each townhouse; local supply is rising.")} /></div>
          <div className="flex justify-end"><SubmitButton>{t("Save assumptions")}</SubmitButton></div>
        </ActionForm>
        <p className="border-t border-slate-100 px-4 py-2 text-xs text-ink-faint">{t("Scenarios are illustrations based on the assumptions above, not guaranteed outcomes. IRR is not shown because BuildMate doesn't have reliable dates for future cash flows.")}</p>
      </SectionCard>
    </>
  );
}

function CostRow({ label, status, amount, note }: { label: string; status: string; amount: number; note?: string }) {
  return (
    <li className="flex items-center justify-between gap-2 px-4 py-2.5">
      <div className="flex min-w-0 items-center gap-2"><span className={clsx("h-2.5 w-2.5 shrink-0 rounded-full", STATUS_COLOR[status])} />
        <div className="min-w-0"><p className="font-medium">{label}</p>{note && <p className="text-xs text-ink-faint">{note}</p>}</div></div>
      <span className="tabular-nums">{money(amount)}</span>
    </li>
  );
}
function PriceInput({ name, label, v, required }: { name: string; label: string; v: number | null; required?: boolean }) {
  return <div><label className="label text-[10px]">{label}</label><input name={name} inputMode="decimal" className="input px-2" defaultValue={v ?? ""} required={required} /></div>;
}
function Row({ k, v, bad }: { k: string; v: string; bad?: boolean }) {
  return <div className="flex justify-between gap-2"><dt className="text-ink-soft">{k}</dt><dd className={clsx("tabular-nums", bad && "text-red-700")}>{v}</dd></div>;
}
function AssumptionRow({ label, hint, field, a }: { label: string; hint?: string; field: "price" | "cost" | "delay"; a: Record<string, { price_change_pct: number; cost_change_pct: number; delay_months: number }> }) {
  const key = field === "price" ? "price_change_pct" : field === "cost" ? "cost_change_pct" : "delay_months";
  return (
    <tr className="border-t border-slate-200">
      <td className="py-2 pr-2"><p className="font-medium">{label}</p>{hint && <p className="text-xs text-ink-faint">{hint}</p>}</td>
      {SCENARIO_KEYS.map((k) => <td key={k} className="px-1 py-2"><input name={`${k}_${field}`} inputMode="decimal" className="input px-2" defaultValue={a[k][key]} aria-label={`${label} ${k}`} /></td>)}
    </tr>
  );
}
