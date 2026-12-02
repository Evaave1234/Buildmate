import Link from "next/link";
import { AlertTriangle, FileText, Wallet, HardHat, Upload } from "lucide-react";
import { requireCompany } from "@/lib/company";
import { Badge, PageHeader, ProgressBar, SectionCard, StatCard, EmptyState } from "@/components/ui";
import { BudgetChart, CategoryChart, MonthlySpendChart } from "@/components/charts";
import { money, num, todayNZ } from "@/lib/format";
import type { DashboardSummary, ProjectFin } from "@/lib/types";
import { getI18n } from "@/lib/i18n/server";

export default async function DashboardPage() {
  const { supabase } = await requireCompany();
  const { t, d, rel, lang } = await getI18n();

  const sixMonthsAgo = new Date(todayNZ());
  sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5, 1);
  const from = sixMonthsAgo.toISOString().slice(0, 10);

  const [summaryRes, projectsRes, activityRes, monthRes, catRes] = await Promise.all([
    supabase.rpc("dashboard_summary"),
    supabase.from("project_financials").select("*").order("status").order("name"),
    supabase.from("recent_activity").select("*").order("occurred_at", { ascending: false }).limit(10),
    supabase.rpc("spend_summary", { p_group: "month", p_from: from }),
    supabase.rpc("spend_summary", { p_group: "category" }),
  ]);

  const s = (summaryRes.data ?? {}) as DashboardSummary;
  const projects = (projectsRes.data ?? []) as ProjectFin[];
  const activity = activityRes.data ?? [];

  // fill all six months, including ones with no spend
  const months: { month: string; amount: number }[] = [];
  for (let i = 0; i < 6; i++) {
    const md = new Date(sixMonthsAgo); md.setMonth(sixMonthsAgo.getMonth() + i);
    const key = md.toISOString().slice(0, 7);
    const row = (monthRes.data ?? []).find((r: { group_key: string }) => r.group_key === key);
    months.push({ month: md.toLocaleDateString(lang === "zh" ? "zh-CN" : "en-NZ", { month: "short" }), amount: num(row?.amount_incl_gst) });
  }
  const categories = (catRes.data ?? []).map((r: { group_key: string; amount_incl_gst: number }) => ({ name: r.group_key, amount: num(r.amount_incl_gst) }));
  const active = projects.filter((p) => p.status !== "completed");

  if (projects.length === 0 && num(s.total_expenses) === 0) {
    return (
      <>
        <PageHeader title={t("Dashboard")} />
        <div className="card">
          <EmptyState title={t("Welcome to BuildMate")}
            body={t("Create your first project, then upload a supplier invoice — the AI reads it and updates your figures.")}
            action={<div className="flex flex-wrap justify-center gap-2">
              <Link href="/projects/new" className="btn-primary">{t("Create a project")}</Link>
              <Link href="/settings" className="btn-secondary">{t("Load sample data")}</Link>
            </div>} />
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader title={t("Dashboard")} subtitle={`${t("Business overview")} · ${d(todayNZ())}`}
        actions={<Link href="/invoices/upload" className="btn-primary"><Upload className="h-4 w-4" />{t("Upload invoice")}</Link>} />

      {(num(s.draft_count) > 0 || num(s.overdue_count) > 0) && (
        <div className="mb-6 grid gap-3 sm:grid-cols-2">
          {num(s.draft_count) > 0 && (
            <Link href="/invoices?tab=review" className="card flex items-center gap-3 border-sky-200 bg-sky-50 p-4 hover:bg-sky-100">
              <FileText className="h-5 w-5 text-sky-700" />
              <p className="text-sm">{t("{n} invoice(s) waiting for your review", { n: num(s.draft_count) })}</p>
            </Link>
          )}
          {num(s.overdue_count) > 0 && (
            <Link href="/payments?status=overdue" className="card flex items-center gap-3 border-red-200 bg-red-50 p-4 hover:bg-red-100">
              <AlertTriangle className="h-5 w-5 text-red-700" />
              <p className="text-sm">{t("{n} overdue invoice(s) · {amount} past due", { n: num(s.overdue_count), amount: money(s.overdue_amount) })}</p>
            </Link>
          )}
        </div>
      )}

      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-soft">{t("Actual figures")}</h2>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={t("Total expenses")} value={money(s.total_expenses)}
          hint={`${t("Projects")} ${money(s.project_expenses)} · ${t("Company")} ${money(s.company_expenses)}`} />
        <StatCard label={t("Total paid")} value={money(s.total_paid)} tone="good" />
        <StatCard label={t("Outstanding")} value={money(s.total_outstanding)} tone={num(s.total_outstanding) > 0 ? "warn" : "default"}
          hint={t("{n} unpaid invoice(s)", { n: num(s.unpaid_count) })} />
        <StatCard label={t("GST on expenses")} value={money(s.total_gst)} hint={t("From confirmed invoices")} />
      </div>
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-soft">{t("Budgets & estimates")}</h2>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={t("Total project budget")} value={money(s.total_budget)} />
        <StatCard label={t("Contract value (revenue)")} value={money(s.total_revenue)} hint={t("Expected revenue from contracts")} />
        <StatCard label={t("Remaining budget")} value={money(s.remaining_budget)} tone={num(s.remaining_budget) < 0 ? "bad" : "default"} estimate />
        <StatCard label={t("Estimated profit")} value={money(s.estimated_profit)} tone={num(s.estimated_profit) < 0 ? "bad" : "good"}
          hint={t("Contract value − all recorded expenses")} estimate />
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MiniStat icon={<HardHat className="h-4 w-4" />} label={t("Active projects")} value={s.active_projects} />
        <MiniStat icon={<HardHat className="h-4 w-4" />} label={t("In progress")} value={s.in_progress_projects} />
        <MiniStat icon={<HardHat className="h-4 w-4" />} label={t("Completed")} value={s.completed_projects} />
        <MiniStat icon={<AlertTriangle className="h-4 w-4" />} label={t("Delayed")} value={s.delayed_projects} danger={num(s.delayed_projects) > 0} />
      </div>

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <SectionCard title={t("Monthly spend (last 6 months)")} bodyClassName="p-4"><MonthlySpendChart data={months} /></SectionCard>
        <SectionCard title={t("Spend by category")} bodyClassName="p-4">
          {categories.length ? <CategoryChart data={categories} /> : <EmptyState title={t("No expenses yet")} />}
        </SectionCard>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <SectionCard title={t("Active project progress")} className="lg:col-span-2"
          action={<Link href="/projects" className="text-xs font-semibold text-brand-dark hover:underline">{t("All projects")}</Link>}>
          {active.length === 0 ? <EmptyState title={t("No active projects")} /> : (
            <ul className="divide-y divide-slate-100">
              {active.map((p) => (
                <li key={p.id}>
                  <Link href={`/projects/${p.id}`} className="block px-4 py-3 hover:bg-slate-50">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium">{p.name}</p>
                      <div className="flex items-center gap-2">
                        {p.is_delayed && <Badge status="delayed" />}
                        <span className="text-xs text-ink-soft">{t(p.current_stage)}</span>
                      </div>
                    </div>
                    <div className="mt-2 flex items-center gap-3">
                      <ProgressBar value={p.completion_percent} />
                      <span className="w-10 text-right text-xs font-semibold tabular-nums">{p.completion_percent}%</span>
                    </div>
                    <div className="mt-1 flex flex-wrap justify-between gap-2 text-xs text-ink-faint">
                      <span>{p.latest_progress_note ? `${t("Latest:")} ${p.latest_progress_note}` : t("No progress notes yet")}</span>
                      <span>{t("Spent {spent} of {budget}", { spent: money(p.total_expenses), budget: money(p.budget) })}</span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard title={t("Recent activity")}>
          {activity.length === 0 ? <EmptyState title={t("Nothing yet")} /> : (
            <ul className="divide-y divide-slate-100">
              {activity.map((a: { kind: string; ref_id: string; title: string; amount: number | null; occurred_at: string; project_name: string | null }, i: number) => (
                <li key={i}>
                  <Link href={a.kind === "progress" ? `/projects/${a.ref_id}` : `/invoices/${a.ref_id}`} className="flex gap-3 px-4 py-3 hover:bg-slate-50">
                    <span className="mt-0.5 text-ink-faint">
                      {a.kind === "invoice" ? <FileText className="h-4 w-4" /> : a.kind === "payment" ? <Wallet className="h-4 w-4" /> : <HardHat className="h-4 w-4" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">{activityTitle(a.kind, a.title, t)}</p>
                      <p className="text-xs text-ink-faint">{a.project_name ?? t("Company")} · {rel(a.occurred_at)}</p>
                    </div>
                    {a.amount != null && <span className="text-sm font-medium tabular-nums">{money(a.amount)}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>

      {projects.length > 0 && (
        <SectionCard title={t("Budget vs spend by project")} className="mt-6" bodyClassName="p-4">
          <BudgetChart data={projects.map((p) => ({ name: p.name, budget: num(p.budget), spent: num(p.total_expenses) }))} />
        </SectionCard>
      )}
    </>
  );
}

function activityTitle(kind: string, title: string, t: (s: string) => string) {
  if (kind === "payment") return title.replace(/^Payment to /, t("Payment to") + " ");
  if (kind === "progress") { const [stage, ...rest] = title.split(" · "); return [t(stage), ...rest].join(" · "); }
  return title;
}

function MiniStat({ icon, label, value, danger }: { icon: React.ReactNode; label: string; value: number; danger?: boolean }) {
  return (
    <div className="card flex items-center gap-3 px-4 py-3">
      <span className={danger ? "text-red-600" : "text-ink-faint"}>{icon}</span>
      <span className="flex-1 text-sm text-ink-soft">{label}</span>
      <span className={`text-lg font-bold tabular-nums ${danger ? "text-red-700" : ""}`}>{num(value)}</span>
    </div>
  );
}
