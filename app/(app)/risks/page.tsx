import Link from "next/link";
import clsx from "clsx";
import { Sparkles, TrendingUp } from "lucide-react";
import { requireCompany } from "@/lib/company";
import { getI18n } from "@/lib/i18n/server";
import { EmptyState, PageHeader, SectionCard, StatCard } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { RiskCard } from "@/components/RiskCard";
import { loadProject, loadRisks, syncRuleRisks } from "@/lib/analysis/project";
import { aiLabel } from "@/lib/ai/openai";
import { money, relative } from "@/lib/format";
import { runAIAssessment } from "./actions";

type SP = { project?: string };

export default async function RisksPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const { supabase, company } = await requireCompany();
  const { t, lang } = await getI18n();
  const { data: projects } = await supabase.from("projects").select("id, name, status").order("name");
  const list = projects ?? [];
  const selected = list.find((p) => p.id === sp.project) ?? null;

  // Automatic checks (no AI): refresh the rule-based risks from current data.
  const targets = selected ? [selected] : list.filter((p) => p.status !== "completed");
  const bundles = (await Promise.all(targets.map((p) => loadProject(supabase, p.id)))).filter(Boolean) as NonNullable<Awaited<ReturnType<typeof loadProject>>>[];
  await Promise.all(bundles.map((b) => syncRuleRisks(supabase, company.id, b)));
  const all = await loadRisks(supabase, selected?.id);
  const scoped = selected ? all : all.filter((r) => targets.some((p) => p.id === r.project_id));
  const active = scoped.filter((r) => r.active && r.status !== "resolved");
  const closed = scoped.filter((r) => !r.active || r.status === "resolved");

  const high = active.filter((r) => r.severity >= 6);
  const financialNow = active.filter((r) => r.category === "financial" && r.kind === "existing");
  const exposure = active.filter((r) => ["financial", "contractual", "procurement", "market"].includes(r.category)).reduce((s, r) => s + (r.financial_impact ?? 0), 0);
  const forecast = [30, 60, 90].map((h) => ({ h, items: active.filter((r) => r.horizon_days === h && r.kind !== "existing") }));
  const actions = active.filter((r) => r.recommended_action).slice(0, 5);
  const bundle = selected ? bundles[0] : null;
  const label = await aiLabel();
  const aiStale = bundle?.analysis.risk_ai_at && bundle.dataChangedAt && bundle.dataChangedAt > bundle.analysis.risk_ai_at;
  const aiOld = bundle?.analysis.risk_ai_at && Date.now() - Date.parse(bundle.analysis.risk_ai_at) > 7 * 86_400_000;

  return (
    <>
      <PageHeader title={t("Risk Management")} subtitle={t("Problems happening now and risks ahead, found from your invoices, documents and project records.")}
        actions={selected && <Link href={`/roi/${selected.id}`} className="btn-secondary"><TrendingUp className="h-4 w-4" />{t("Project ROI")}</Link>} />

      <nav className="-mx-4 mb-6 flex gap-2 overflow-x-auto px-4 pb-1 text-sm sm:mx-0 sm:flex-wrap sm:px-0">
        <Pill href="/risks" active={!selected}>{t("All active projects")}</Pill>
        {list.map((p) => <Pill key={p.id} href={`/risks?project=${p.id}`} active={selected?.id === p.id}>{p.name}</Pill>)}
      </nav>

      {list.length === 0 ? <SectionCard><EmptyState title={t("No projects yet")} body={t("Create a project and upload its invoices and documents to see risks.")} /></SectionCard> : (<>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-6">
        <StatCard label={t("Open risks")} value={String(active.length)} />
        <StatCard label={t("Critical & high")} value={String(high.length)} tone={high.length ? "bad" : "default"} />
        <StatCard label={t("Current financial issues")} value={String(financialNow.length)} tone={financialNow.length ? "warn" : "default"} />
        <StatCard label={t("Potential cost exposure")} value={money(exposure)} tone={exposure > 0 ? "bad" : "default"} hint={t("Sum of estimated impacts")} estimate />
        <StatCard label={t("Contractual risks")} value={String(active.filter((r) => r.category === "contractual").length)} />
        <StatCard label={t("Market risks")} value={String(active.filter((r) => r.category === "market").length)} />
      </div>

      {selected && (
        <SectionCard className="mb-6" title={t("AI risk assessment")} bodyClassName="p-4 text-sm space-y-3">
          <p className="text-ink-soft">{t("Automatic checks run every time you open this page (free, no AI). The AI assessment reads the information already extracted from this project's contracts, variations and documents to find contract and cross-document risks. It only runs when you press the button.")}</p>
          {bundle?.analysis.risk_ai_at ? (
            <div className="rounded-lg border border-violet-200 bg-violet-50/60 p-3">
              <p className="text-xs text-violet-800">{t("Last assessed")} {relative(bundle.analysis.risk_ai_at, lang)} · {bundle.analysis.risk_ai_model}</p>
              {bundle.analysis.risk_ai_summary && <p className="mt-1">{bundle.analysis.risk_ai_summary}</p>}
              {(aiStale || aiOld) && <p className="mt-2 font-medium text-amber-800">{aiStale ? t("New information has been added since the last assessment — consider reassessing.") : t("Weekly reassessment is due.")}</p>}
            </div>
          ) : <p className="font-medium">{t("Not assessed by AI yet.")}</p>}
          {label ? (
            <ActionForm action={runAIAssessment.bind(null, selected.id)}>
              <SubmitButton pendingText={t("Assessing… (up to a minute)")}><Sparkles className="h-4 w-4" />{bundle?.analysis.risk_ai_at ? t("Reassess with AI") : t("Run AI assessment")}</SubmitButton>
              <span className="ml-2 text-xs text-ink-faint">{t("Uses")} {label}</span>
            </ActionForm>
          ) : <p className="text-amber-800">{t("Add your AI key in Settings → AI to run the AI assessment. Automatic checks still work without it.")}</p>}
        </SectionCard>
      )}

      <div className="mb-6 grid gap-6 lg:grid-cols-3">
        <SectionCard className="lg:col-span-2" title={t("Risks ranked by severity")}>
          {active.length === 0 ? <EmptyState title={t("No open risks found")} body={t("Nothing in the current records points to a problem. Keep uploading invoices and documents so the checks stay accurate.")} /> : (
            <ul className="divide-y divide-slate-100">{active.map((r) => <li key={r.id}><RiskCard risk={r} showProject={!selected} /></li>)}</ul>
          )}
        </SectionCard>
        <SectionCard title={t("Recommended management actions")}>
          {actions.length === 0 ? <EmptyState title={t("No actions right now")} /> : (
            <ol className="divide-y divide-slate-100 text-sm">
              {actions.map((r, k) => (
                <li key={r.id} className="flex gap-3 px-4 py-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-bold text-brand-dark">{k + 1}</span>
                  <div className="min-w-0"><p>{r.recommended_action}</p><p className="mt-0.5 truncate text-xs text-ink-faint">{r.title}{!selected && ` · ${r.project_name}`}</p></div>
                </li>
              ))}
            </ol>
          )}
        </SectionCard>
      </div>

      <SectionCard className="mb-6" title={t("Future Risk Forecast — what could go wrong?")}>
        <p className="border-b border-slate-100 px-4 py-2 text-xs text-ink-soft">{t("Only risks backed by your records or clearly stated assumptions. These are possibilities, not certainties.")}</p>
        <div className="grid divide-y divide-slate-100 md:grid-cols-3 md:divide-x md:divide-y-0">
          {forecast.map(({ h, items }) => (
            <div key={h} className="min-w-0 p-4">
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-soft">{t("Next {n} days", { n: h })}</p>
              {items.length === 0 ? <p className="text-sm text-ink-faint">{t("Nothing forecast.")}</p> : (
                <ul className="space-y-3">{items.map((r) => (
                  <li key={r.id} className="text-sm">
                    <p className="font-medium">{r.title}</p>
                    {r.financial_impact != null && <p className="text-xs font-semibold text-red-700">{t("Possible impact")} {money(r.financial_impact)}</p>}
                    <p className="text-xs text-ink-soft">{r.root_cause}{!selected && ` · ${r.project_name}`}</p>
                  </li>
                ))}</ul>
              )}
            </div>
          ))}
        </div>
      </SectionCard>

      {closed.length > 0 && (
        <SectionCard title={t("Resolved or no longer detected ({n})", { n: closed.length })}>
          <ul className="divide-y divide-slate-100 opacity-80">{closed.slice(0, 50).map((r) => <li key={r.id}><RiskCard risk={r} showProject={!selected} /></li>)}</ul>
        </SectionCard>
      )}
      </>)}
    </>
  );
}

function Pill({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return <Link href={href} className={clsx("shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 font-medium", active ? "border-brand bg-brand-soft text-brand-dark" : "border-slate-200 bg-white text-ink-soft hover:border-slate-300")}>{children}</Link>;
}
