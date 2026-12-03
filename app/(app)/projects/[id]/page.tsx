import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil, ShieldAlert, TrendingUp, Upload } from "lucide-react";
import { requireCompany } from "@/lib/company";
import { Badge, EmptyState, PageHeader, ProgressBar, SectionCard, StatCard } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { DOC_TYPE_LABEL, STAGES } from "@/lib/constants";
import { money, num, todayNZ } from "@/lib/format";
import { addProgress } from "../actions";
import { getI18n } from "@/lib/i18n/server";
import type { InvoiceBal, ProjectFin } from "@/lib/types";

export default async function ProjectDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireCompany();
  const { t, d } = await getI18n();
  const [{ data: project }, { data: invoices }, { data: progress }, { data: cats }, { data: payments }] = await Promise.all([
    supabase.from("project_financials").select("*").eq("id", id).maybeSingle<ProjectFin>(),
    supabase.from("invoice_balances").select("*").eq("project_id", id).eq("status", "confirmed").order("invoice_date", { ascending: false }),
    supabase.from("project_progress").select("*").eq("project_id", id).order("update_date", { ascending: false }).order("created_at", { ascending: false }),
    supabase.rpc("spend_summary", { p_group: "category", p_project: id }),
    supabase.from("payments").select("*, invoices!inner(project_id, supplier_name, invoice_number)").eq("invoices.project_id", id).order("payment_date", { ascending: false }),
  ]);
  if (!project) notFound();
  const { data: docs } = await supabase.from("project_documents").select("id, title, doc_type, doc_date, deadline, actions, status")
    .eq("project_id", id).order("created_at", { ascending: false }).limit(20);
  const inv = (invoices ?? []) as InvoiceBal[];

  return (
    <>
      <PageHeader title={project.name}
        subtitle={<span className="flex flex-wrap items-center gap-2">
          <Badge status={project.is_delayed && project.status !== "completed" ? "delayed" : project.status} />
          {[project.address, project.client_name && `${t("Client:")} ${project.client_name}`, project.reference && `${t("Ref")} ${project.reference}`].filter(Boolean).join(" · ")}
        </span>}
        actions={<>
          <Link href={`/invoices/upload?project=${id}`} className="btn-primary"><Upload className="h-4 w-4" />{t("Upload invoice")}</Link>
          <Link href={`/projects/${id}/edit`} className="btn-secondary"><Pencil className="h-4 w-4" />{t("Edit")}</Link>
          <Link href={`/roi/${id}`} className="btn-secondary"><TrendingUp className="h-4 w-4" />{t("Project ROI")}</Link>
          <Link href={`/risks?project=${id}`} className="btn-secondary"><ShieldAlert className="h-4 w-4" />{t("Risks")}</Link>
        </>} />

      <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={t("Original budget")} value={money(project.budget)} />
        <StatCard label={t("Contract value")} value={money(project.contract_value)} hint={t("Expected revenue")} />
        <StatCard label={t("Total expenses")} value={money(project.total_expenses)} hint={t("{n} invoices · {amount} excl. GST", { n: project.invoice_count, amount: money(project.total_expenses_excl_gst) })} />
        <StatCard label={t("Paid")} value={money(project.total_paid)} tone="good" />
      </div>
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatCard label={t("Outstanding expenses")} value={money(project.outstanding_expenses)} tone={project.outstanding_expenses > 0 ? "warn" : "default"} />
        <StatCard label={t("Remaining budget")} value={money(project.remaining_budget)} tone={project.remaining_budget < 0 ? "bad" : "default"}
          hint={project.budget_used_percent != null ? t("{pct}% of budget used", { pct: project.budget_used_percent }) : undefined} estimate />
        <StatCard label={t("Estimated profit")} value={money(project.estimated_profit)} tone={project.estimated_profit < 0 ? "bad" : "good"}
          hint={t("Contract value − recorded expenses")} estimate />
      </div>

      <div className="mb-6 grid gap-6 lg:grid-cols-3">
        <SectionCard title={t("Construction progress")} className="lg:col-span-2" bodyClassName="p-4">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-xs uppercase tracking-wide text-ink-soft">{t("Current stage")}</p>
              <p className="text-lg font-semibold">{t(project.current_stage)}</p>
            </div>
            <p className="text-3xl font-bold tabular-nums">{project.completion_percent}%</p>
          </div>
          <ProgressBar value={project.completion_percent} className="h-3" />
          <ol className="mt-3 grid grid-cols-9 gap-1">
            {STAGES.map((s, i) => {
              const cur = STAGES.indexOf(project.current_stage as (typeof STAGES)[number]);
              return <li key={s} title={t(s)} className={`h-1.5 rounded ${i <= cur ? "bg-brand" : "bg-slate-200"}`} />;
            })}
          </ol>
          <div className="mt-2 flex justify-between text-xs text-ink-faint">
            <span>{t("Start")} {d(project.start_date)}</span>
            <span>{project.actual_completion_date ? `${t("Completed")} ${d(project.actual_completion_date)}` : `${t("Expected")} ${d(project.expected_completion_date)}`}</span>
          </div>

          <ActionForm action={addProgress.bind(null, id)} resetOnSuccess className="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-4">
            <p className="mb-3 text-sm font-semibold">{t("Post a progress update")}</p>
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="sm:col-span-2">
                <label className="label" htmlFor="stage">{t("Stage")}</label>
                <select id="stage" name="stage" className="input" defaultValue={project.current_stage}>
                  {STAGES.map((s, i) => <option key={s} value={s}>{i + 1}. {t(s)}</option>)}
                </select>
              </div>
              <div><label className="label" htmlFor="completion_percent">{t("Completion %")}</label>
                <input id="completion_percent" name="completion_percent" type="number" min={0} max={100} required className="input" defaultValue={project.completion_percent} /></div>
              <div><label className="label" htmlFor="update_date">{t("Date")}</label>
                <input id="update_date" name="update_date" type="date" className="input" defaultValue={todayNZ()} /></div>
              <div className="sm:col-span-4"><label className="label" htmlFor="note">{t("Note")}</label>
                <input id="note" name="note" className="input" placeholder={t("e.g. Roof framing completed.")} /></div>
            </div>
            <div className="mt-3 flex justify-end"><SubmitButton>{t("Save update")}</SubmitButton></div>
          </ActionForm>
        </SectionCard>

        <SectionCard title={t("Progress history")}>
          {(progress ?? []).length === 0 ? <EmptyState title={t("No updates yet")} /> : (
            <ul className="divide-y divide-slate-100">
              {(progress ?? []).map((u: { id: string; stage: string; completion_percent: number; note: string | null; update_date: string }) => (
                <li key={u.id} className="px-4 py-3">
                  <div className="flex justify-between text-sm"><span className="font-medium">{t(u.stage)}</span><span className="tabular-nums">{u.completion_percent}%</span></div>
                  {u.note && <p className="text-sm text-ink-soft">{u.note}</p>}
                  <p className="text-xs text-ink-faint">{d(u.update_date)}</p>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>

      <SectionCard title={t("Documents")} className="mb-6"
        action={<Link href={`/documents?project=${id}`} className="text-xs font-semibold text-brand-dark hover:underline">{t("Upload / view all")}</Link>}>
        {(docs ?? []).length === 0 ? <EmptyState title={t("No documents yet")} body={t("Upload a council letter, RFI or variation and the AI will summarise it.")} /> : (
          <ul className="divide-y divide-slate-100">
            {(docs ?? []).map((dc: { id: string; title: string | null; doc_type: string | null; doc_date: string | null; deadline: string | null; actions: { done: boolean }[]; status: string }) => {
              const openN = (dc.actions ?? []).filter((a) => !a.done).length;
              return (
                <li key={dc.id}>
                  <Link href={`/documents/${dc.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{dc.title ?? t("Untitled")}</p>
                      <p className="text-xs text-ink-faint">{[dc.doc_type && t(DOC_TYPE_LABEL[dc.doc_type] ?? dc.doc_type), dc.doc_date && d(dc.doc_date), openN > 0 && t("{n} open action(s)", { n: openN })].filter(Boolean).join(" · ")}</p>
                    </div>
                    {dc.deadline && openN > 0 && <span className="whitespace-nowrap rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">{t("Respond by")} {d(dc.deadline)}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>

      <div className="grid gap-6 lg:grid-cols-3">
        <SectionCard title={t("Invoices")} className="lg:col-span-2" bodyClassName="overflow-x-auto">
          {inv.length === 0 ? <EmptyState title={t("No invoices yet")} body={t("Upload a supplier invoice and assign it to this project.")} /> : (
            <table className="table">
              <thead><tr><th>{t("Supplier")}</th><th>{t("Invoice")}</th><th>{t("Date")}</th><th className="num">{t("Total")}</th><th className="num">{t("Outstanding")}</th><th>{t("Status")}</th></tr></thead>
              <tbody>
                {inv.map((i) => (
                  <tr key={i.id} className="hover:bg-slate-50">
                    <td><Link href={`/invoices/${i.id}`} className="font-medium hover:underline">{i.supplier_display_name}</Link></td>
                    <td className="text-ink-soft">{i.invoice_number ?? "—"}</td>
                    <td className="whitespace-nowrap text-ink-soft">{d(i.invoice_date)}</td>
                    <td className="num">{money(i.total)}</td>
                    <td className="num">{money(i.outstanding)}</td>
                    <td><Badge status={i.payment_status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </SectionCard>
        <div className="space-y-6">
          <SectionCard title={t("Spend by category")}>
            {(cats ?? []).length === 0 ? <EmptyState title={t("No expenses yet")} /> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {(cats ?? []).map((c: { group_key: string; amount_incl_gst: number }) => (
                  <li key={c.group_key} className="flex justify-between px-4 py-2"><span>{t(c.group_key)}</span><span className="tabular-nums">{money(c.amount_incl_gst)}</span></li>
                ))}
              </ul>
            )}
          </SectionCard>
          <SectionCard title={t("Payments")}>
            {(payments ?? []).length === 0 ? <EmptyState title={t("No payments yet")} /> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {(payments ?? []).slice(0, 10).map((p: { id: string; amount: number; payment_date: string; invoice_id: string; invoices: { supplier_name: string | null; invoice_number: string | null } }) => (
                  <li key={p.id} className="flex justify-between gap-2 px-4 py-2">
                    <Link href={`/invoices/${p.invoice_id}`} className="min-w-0 hover:underline">
                      <p className="truncate">{p.invoices.supplier_name}</p>
                      <p className="text-xs text-ink-faint">{d(p.payment_date)}</p>
                    </Link>
                    <span className="tabular-nums">{money(num(p.amount))}</span>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>
      </div>
    </>
  );
}
