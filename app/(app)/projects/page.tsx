import Link from "next/link";
import { Plus } from "lucide-react";
import { requireCompany } from "@/lib/company";
import { getI18n } from "@/lib/i18n/server";
import { Badge, EmptyState, PageHeader, ProgressBar } from "@/components/ui";
import { money } from "@/lib/format";
import type { ProjectFin } from "@/lib/types";

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const { show = "active" } = await searchParams;
  const { supabase } = await requireCompany();
  const { t, d, rel } = await getI18n();
  let q = supabase.from("project_financials").select("*").order("name");
  if (show === "active") q = q.neq("status", "completed");
  if (show === "completed") q = q.eq("status", "completed");
  const { data } = await q;
  const projects = (data ?? []) as ProjectFin[];

  return (
    <>
      <PageHeader title={t("Projects")} subtitle={t("Budgets, spending and progress for every job.")}
        actions={<Link href="/projects/new" className="btn-primary"><Plus className="h-4 w-4" />{t("New project")}</Link>} />
      <div className="mb-4 flex gap-1 rounded-lg bg-slate-200/60 p-1 text-sm sm:w-fit">
        {[["active", "Active"], ["completed", "Completed"], ["all", "All"]].map(([v, l]) => (
          <Link key={v} href={`/projects?show=${v}`} className={`flex-1 rounded-md px-4 py-1.5 text-center font-medium ${show === v ? "bg-white shadow-sm" : "text-ink-soft"}`}>{t(l)}</Link>
        ))}
      </div>

      {projects.length === 0 ? (
        <div className="card"><EmptyState title={t("No projects here")} body={t("Create a project to start tracking its budget and invoices.")}
          action={<Link href="/projects/new" className="btn-primary">{t("New project")}</Link>} /></div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {projects.map((p) => {
            const used = p.budget > 0 ? (p.total_expenses / p.budget) * 100 : 0;
            return (
              <Link key={p.id} href={`/projects/${p.id}`} className="card block p-4 transition hover:border-brand/40 hover:shadow">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{p.name}</p>
                    <p className="truncate text-xs text-ink-faint">{[p.reference, p.client_name].filter(Boolean).join(" · ") || "—"}</p>
                  </div>
                  <Badge status={p.is_delayed && p.status !== "completed" ? "delayed" : p.status} />
                </div>
                <div className="mt-4">
                  <div className="mb-1 flex justify-between text-xs"><span className="text-ink-soft">{t(p.current_stage)}</span><span className="font-semibold">{p.completion_percent}%</span></div>
                  <ProgressBar value={p.completion_percent} />
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                  <div><dt className="text-xs text-ink-faint">{t("Budget")}</dt><dd className="font-medium tabular-nums">{money(p.budget)}</dd></div>
                  <div><dt className="text-xs text-ink-faint">{t("Spent")}</dt><dd className="font-medium tabular-nums">{money(p.total_expenses)}</dd></div>
                  <div><dt className="text-xs text-ink-faint">{t("Remaining")}</dt><dd className={`font-medium tabular-nums ${p.remaining_budget < 0 ? "text-red-700" : ""}`}>{money(p.remaining_budget)}</dd></div>
                  <div><dt className="text-xs text-ink-faint">{t("Outstanding bills")}</dt><dd className="font-medium tabular-nums">{money(p.outstanding_expenses)}</dd></div>
                </dl>
                <div className="mt-3">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div className={`h-full ${used > 100 ? "bg-red-500" : used > 85 ? "bg-amber-500" : "bg-slate-400"}`} style={{ width: `${Math.min(used, 100)}%` }} />
                  </div>
                  <p className="mt-1 text-xs text-ink-faint">{t("{pct}% of budget used · due {date}", { pct: used.toFixed(0), date: d(p.expected_completion_date) })}</p>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
