import Link from "next/link";
import { notFound } from "next/navigation";
import clsx from "clsx";
import { ArrowLeft, Sparkles } from "lucide-react";
import { requireCompany } from "@/lib/company";
import { getI18n } from "@/lib/i18n/server";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { PrintButton } from "@/components/PrintButton";
import { CATEGORY_LABEL, KIND_LABEL, severityLabel, severityStyle } from "@/components/RiskCard";
import { loadProject, loadRisks, syncRuleRisks } from "@/lib/analysis/project";
import { aiLabel } from "@/lib/ai/openai";
import { compPriceRange } from "@/lib/roi";
import { money, relative } from "@/lib/format";
import type { ReportAI } from "@/lib/ai/analysis";
import { generateReportAI } from "../../actions";

const pct = (v: number | null) => (v == null ? "—" : `${v.toFixed(1)}%`);

export default async function ProjectReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, company } = await requireCompany();
  const { t, d, lang } = await getI18n();
  const b = await loadProject(supabase, id);
  if (!b) notFound();
  await syncRuleRisks(supabase, company.id, b);
  const risks = (await loadRisks(supabase, id)).filter((r) => r.active && r.status !== "resolved");
  const { project: p, roi, analysis: a } = b;
  const label = await aiLabel();
  let ai: ReportAI | null = null;
  try { ai = a.report_ai_text ? JSON.parse(a.report_ai_text) : null; } catch { ai = null; }
  const current = risks.filter((r) => r.kind === "existing").slice(0, 8);
  const future = risks.filter((r) => r.kind !== "existing").slice(0, 8);
  const noRevenue = roi.revenueBasis === "none";
  const types = [...new Set(b.comps.map((c) => c.property_type).filter(Boolean))] as string[];
  const ruleActions = risks.filter((r) => r.recommended_action).slice(0, 5).map((r) => r.recommended_action!);

  return (
    <article className="mx-auto max-w-4xl print:max-w-none">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href={`/roi/${id}`} className="btn-ghost"><ArrowLeft className="h-4 w-4" />{t("Back to Project ROI")}</Link>
        <div className="flex flex-wrap gap-2">
          {label && <ActionForm action={generateReportAI.bind(null, id)}><SubmitButton className="btn-secondary" pendingText={t("Writing summary…")}><Sparkles className="h-4 w-4" />{ai ? t("Refresh AI summary") : t("Write AI summary")}</SubmitButton></ActionForm>}
          <PrintButton />
        </div>
      </div>

      <header className="mb-6 border-b-2 border-navy pb-4">
        <p className="text-xs font-semibold uppercase tracking-widest text-brand-dark">{t("Project Intelligence Summary")}</p>
        <h1 className="mt-1 text-2xl font-bold">{p.name}</h1>
        <p className="text-sm text-ink-soft">{[p.address, company.name, `${t("Prepared")} ${d(new Date().toISOString())}`].filter(Boolean).join(" · ")}</p>
        <p className="mt-1 text-xs text-ink-faint">{t("NZD, excl. GST. Figures are calculated from BuildMate records and the stated assumptions; forecasts are estimates, not guarantees.")}</p>
      </header>

      <Section title={t("Project overview")}>
        <Grid items={[
          [t("Status"), `${t(p.status === "in_progress" ? "In progress" : p.status[0].toUpperCase() + p.status.slice(1).replace("_", " "))} · ${p.completion_percent}%`],
          [t("Stage"), t(p.current_stage)],
          [t("Expected completion"), d(p.expected_completion_date)],
          [t("Original budget"), p.budget > 0 ? money(p.budget) : "—"],
          [t("Current forecast cost"), money(roi.totalCost)],
          [t("Expected total revenue"), noRevenue ? "—" : money(roi.revenue)],
        ]} />
      </Section>

      <Section title={t("Financial performance")}>
        <Grid items={[
          [t("Actual costs to date"), money(roi.costs.actual)],
          [t("Committed"), money(roi.costs.committed)],
          [t("Pending claims"), money(roi.costs.pending)],
          [t("Forecast (incl. contingency)"), money(roi.costs.forecast)],
          [t("Forecast total development cost"), money(roi.totalCost)],
          [t("Budget variance"), roi.budgetVariance == null ? "—" : money(roi.budgetVariance)],
          [t("Expected net profit"), noRevenue ? "—" : money(roi.profit)],
          [t("Expected ROI"), noRevenue ? "—" : pct(roi.roi)],
          [t("Profit margin"), noRevenue ? "—" : pct(roi.margin)],
        ]} />
        <table className="mt-4 w-full text-sm">
          <thead><tr className="border-b border-slate-300 text-left text-xs uppercase tracking-wide text-ink-soft"><th className="py-1">{t("Scenario")}</th><th className="py-1 text-right">{t("Revenue")}</th><th className="py-1 text-right">{t("Cost")}</th><th className="py-1 text-right">{t("Profit")}</th><th className="py-1 text-right">{t("ROI")}</th></tr></thead>
          <tbody>{roi.scenarios.map((s) => (
            <tr key={s.key} className="border-b border-slate-100">
              <td className="py-1.5">{t(s.key[0].toUpperCase() + s.key.slice(1))} <span className="text-xs text-ink-faint">({s.assumptions.price_change_pct}% {t("price")}, {s.assumptions.cost_change_pct}% {t("cost")}, {s.assumptions.delay_months} {t("mo delay")})</span></td>
              <td className="py-1.5 text-right tabular-nums">{money(s.revenue)}</td><td className="py-1.5 text-right tabular-nums">{money(s.cost)}</td>
              <td className={clsx("py-1.5 text-right tabular-nums", s.profit < 0 && "text-red-700")}>{noRevenue ? "—" : money(s.profit)}</td><td className="py-1.5 text-right tabular-nums">{noRevenue ? "—" : pct(s.roi)}</td>
            </tr>
          ))}</tbody>
        </table>
      </Section>

      <Section title={t("Current problems")}><RiskTable risks={current} empty={t("No current problems found in the records.")} /></Section>
      <Section title={t("Future risks")}><RiskTable risks={future} empty={t("No supported future risks identified.")} /></Section>

      <Section title={t("Market outlook")}>
        {types.length > 0 ? (
          <ul className="mb-2 list-disc pl-5 text-sm">{types.map((ty) => { const r = compPriceRange(b.comps.filter((c) => c.property_type === ty && c.price_kind === "sold").map((c) => c.price)); return r && (
            <li key={ty}>{ty}: {t("median sold price")} {money(r.base)} ({money(r.conservative)}–{money(r.optimistic)}) {t("from {n} comparable(s) entered by the user", { n: r.n })}</li>); })}</ul>
        ) : <p className="mb-2 text-sm text-ink-soft">{t("No comparable sales have been entered, so expected sale prices are unverified.")}</p>}
        {a.market_notes && <p className="mb-2 text-sm"><b>{t("User assumptions")}:</b> {a.market_notes}</p>}
        {ai?.market_outlook && <p className="text-sm"><AiTag />{ai.market_outlook}</p>}
      </Section>

      <Section title={t("Recommended actions")}>
        <ol className="list-decimal space-y-1 pl-5 text-sm">{(ai?.recommended_actions?.length ? ai.recommended_actions : ruleActions).map((x, k) => <li key={k}>{x}</li>)}</ol>
        {!ai?.recommended_actions?.length && ruleActions.length === 0 && <p className="text-sm text-ink-soft">{t("No actions identified.")}</p>}
      </Section>

      <Section title={t("Overall project assessment")}>
        {ai ? <p className="text-sm"><AiTag />{ai.overall_assessment}</p> : <p className="text-sm text-ink-soft print:hidden">{t("Press “Write AI summary” for a written assessment (optional — all figures above are already complete).")}</p>}
        {a.report_ai_at && <p className="mt-1 text-xs text-ink-faint">{t("AI summary written")} {relative(a.report_ai_at, lang)} · {a.report_ai_model}</p>}
        {roi.missing.length > 0 && (
          <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <p className="font-semibold">{t("Missing information that limits this analysis")}</p>
            <ul className="list-disc pl-5">{roi.missing.map((m) => <li key={m}>{t(m)}</li>)}</ul>
          </div>
        )}
      </Section>
    </article>
  );

  async function RiskTable({ risks: rs, empty }: { risks: typeof risks; empty: string }) {
    if (!rs.length) return <p className="text-sm text-ink-soft">{empty}</p>;
    return (
      <ul className="space-y-2">{rs.map((r) => (
        <li key={r.id} className="break-inside-avoid rounded-lg border border-slate-200 p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className={clsx("rounded px-1.5 py-0.5 text-[10px] font-bold uppercase", severityStyle(r.severity))}>{t(severityLabel(r.severity))}</span>
            <b>{r.title}</b>
            {r.financial_impact != null && <span className="ml-auto font-semibold tabular-nums text-red-700">{money(r.financial_impact)}</span>}
          </div>
          <p className="mt-1 text-xs text-ink-soft">{t(KIND_LABEL[r.kind])} · {t(CATEGORY_LABEL[r.category])}{r.horizon_days ? ` · ${t("Next {n} days", { n: r.horizon_days })}` : ""}{r.origin === "ai" ? " · AI" : ""}</p>
          <p className="mt-1">{r.description.split("\n")[0]}</p>
          {r.evidence.length > 0 && <p className="mt-1 text-xs text-ink-faint">{t("Evidence")}: {r.evidence.map((e) => e.label).join("; ")}</p>}
        </li>
      ))}</ul>
    );
  }
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="mb-6 break-inside-avoid-page"><h2 className="mb-2 border-b border-slate-200 pb-1 text-base font-bold">{title}</h2>{children}</section>;
}
function Grid({ items }: { items: [string, string][] }) {
  return <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">{items.map(([k, v]) => <div key={k}><dt className="text-xs text-ink-soft">{k}</dt><dd className="font-semibold tabular-nums">{v}</dd></div>)}</dl>;
}
function AiTag() {
  return <span className="mr-1 inline-flex items-center gap-0.5 rounded bg-violet-50 px-1 text-[10px] font-semibold uppercase text-violet-700"><Sparkles className="h-3 w-3" />AI</span>;
}
