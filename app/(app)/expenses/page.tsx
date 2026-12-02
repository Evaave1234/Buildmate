import Link from "next/link";
import { requireCompany } from "@/lib/company";
import { getI18n } from "@/lib/i18n/server";
import { Badge, EmptyState, PageHeader, SectionCard, StatCard } from "@/components/ui";
import { CategorySelect } from "@/components/CategorySelect";
import { CATEGORIES } from "@/lib/constants";
import { date, money, num } from "@/lib/format";

type SP = { group?: string; from?: string; to?: string; project?: string; supplier?: string; category?: string };
const GROUPS = [["category", "Category"], ["supplier", "Supplier"], ["project", "Project"], ["month", "Month"]] as const;

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const group = sp.group ?? "category";
  const { supabase } = await requireCompany();
  const { t, d } = await getI18n();
  const { data: projects } = await supabase.from("projects").select("id, name").order("name");

  const isCompany = sp.project === "company";
  const filters = {
    p_from: sp.from || null, p_to: sp.to || null,
    p_project: sp.project && !isCompany ? sp.project : null,
    p_supplier: sp.supplier || null, p_category: sp.category || null,
    p_allocation: isCompany ? "company" : null,
  };
  const [{ data: groups }, { data: totalRow }] = await Promise.all([
    supabase.rpc("spend_summary", { p_group: group, ...filters }),
    supabase.rpc("spend_summary", { p_group: "none", ...filters }),
  ]);
  const total = (totalRow ?? [])[0] ?? { amount_incl_gst: 0, amount_excl_gst: 0, gst_amount: 0, invoice_count: 0 };

  let lq = supabase.from("expense_lines").select("*").order("invoice_date", { ascending: false }).limit(300);
  if (sp.from) lq = lq.gte("invoice_date", sp.from);
  if (sp.to) lq = lq.lte("invoice_date", sp.to);
  if (isCompany) lq = lq.eq("allocation", "company");
  else if (sp.project) lq = lq.eq("project_id", sp.project);
  if (sp.supplier) lq = lq.ilike("supplier_name", `%${sp.supplier}%`);
  if (sp.category) lq = lq.eq("category", sp.category);
  const { data: lines } = await lq;

  const qs = (extra: Partial<SP>) => "?" + new URLSearchParams(Object.entries({ ...sp, ...extra }).filter(([, v]) => v) as [string, string][]).toString();
  const groupTotal = num(total.amount_incl_gst) || 1;

  return (
    <>
      <PageHeader title={t("Expenses")} subtitle={t("Every confirmed invoice line, by category, supplier, project and date.")} />

      <form className="card mb-6 grid grid-cols-2 gap-3 p-4 lg:grid-cols-6">
        <input type="hidden" name="group" value={group} />
        <div className="min-w-0"><label className="label" htmlFor="from">{t("From")}</label><input id="from" name="from" type="date" className="input" defaultValue={sp.from} /></div>
        <div className="min-w-0"><label className="label" htmlFor="to">{t("To")}</label><input id="to" name="to" type="date" className="input" defaultValue={sp.to} /></div>
        <div className="col-span-2 sm:col-span-1"><label className="label" htmlFor="project">{t("Project")}</label>
          <select id="project" name="project" className="input" defaultValue={sp.project ?? ""}>
            <option value="">{t("All projects & company")}</option><option value="company">{t("Company expenses only")}</option>
            {(projects ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select></div>
        <div className="col-span-2 sm:col-span-1"><label className="label" htmlFor="supplier">{t("Supplier")}</label><input id="supplier" name="supplier" className="input" placeholder={t("e.g. Bunnings")} defaultValue={sp.supplier} /></div>
        <div className="col-span-2 sm:col-span-1"><label className="label" htmlFor="category">{t("Category")}</label>
          <select id="category" name="category" className="input" defaultValue={sp.category ?? ""}>
            <option value="">{t("All categories")}</option>{CATEGORIES.map((c) => <option key={c} value={c}>{t(c)}</option>)}
          </select></div>
        <div className="col-span-2 flex items-end gap-2 sm:col-span-1"><button className="btn-primary flex-1">{t("Apply")}</button><Link href="/expenses" className="btn-ghost">{t("Clear")}</Link></div>
      </form>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={t("Total incl. GST")} value={money(total.amount_incl_gst)} />
        <StatCard label={t("Total excl. GST")} value={money(total.amount_excl_gst)} />
        <StatCard label={t("GST")} value={money(total.gst_amount)} />
        <StatCard label={t("Invoices")} value={String(num(total.invoice_count))} />
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <SectionCard className="lg:col-span-2" title={t("Breakdown")}
          action={<div className="flex flex-wrap gap-1 text-xs">{GROUPS.map(([v, l]) => (
            <Link key={v} href={qs({ group: v })} className={`rounded px-2 py-1 font-medium ${group === v ? "bg-brand-soft text-brand-dark" : "text-ink-soft hover:bg-slate-100"}`}>{t(l)}</Link>))}</div>}>
          {(groups ?? []).length === 0 ? <EmptyState title={t("No expenses match")} /> : (
            <ul className="divide-y divide-slate-100">
              {(groups ?? []).map((g: { group_key: string; amount_incl_gst: number; invoice_count: number }) => (
                <li key={g.group_key} className="px-4 py-2.5">
                  <div className="flex justify-between gap-2 text-sm"><span className="truncate">{group === "category" || group === "project" ? t(g.group_key) : g.group_key}</span><span className="font-medium tabular-nums">{money(g.amount_incl_gst)}</span></div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-brand" style={{ width: `${(num(g.amount_incl_gst) / groupTotal) * 100}%` }} /></div>
                  <p className="mt-0.5 text-xs text-ink-faint">{t("{n} invoice(s)", { n: num(g.invoice_count) })}</p>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard className="lg:col-span-3" title={`${t("Expense lines")}${(lines ?? []).length === 300 ? ` (${t("latest 300")})` : ""}`} >
          {(lines ?? []).length === 0 ? <EmptyState title={t("No expense lines")} /> : (
            <>
            {/* Phone: one card per line */}
            <ul className="divide-y divide-slate-100 sm:hidden">
              {(lines ?? []).map((l) => (
                <li key={l.id} className="space-y-2 px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link href={`/invoices/${l.invoice_id}`} className="block truncate font-medium hover:underline">{l.supplier_name}</Link>
                      {l.description && <p className="truncate text-xs text-ink-faint">{l.description}</p>}
                    </div>
                    <span className="shrink-0 font-semibold tabular-nums">{money(l.amount_incl_gst)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-soft">
                    <span>{d(l.invoice_date)}</span><span aria-hidden>·</span>
                    <span className="min-w-0 break-words">{l.project_name ?? <Badge status="company" />}</span>
                  </div>
                  <CategorySelect itemId={l.id} value={l.category} />
                </li>
              ))}
            </ul>
            {/* Tablet & desktop: table */}
            <div className="hidden overflow-x-auto sm:block">
            <table className="table">
                <thead><tr><th>{t("Date")}</th><th>{t("Supplier / item")}</th><th>{t("Category")}</th><th>{t("Project")}</th><th className="num">{t("Incl. GST")}</th></tr></thead>
                <tbody>
                  {(lines ?? []).map((l) => (
                    <tr key={l.id}>
                      <td className="whitespace-nowrap text-ink-soft">{d(l.invoice_date)}</td>
                      <td><Link href={`/invoices/${l.invoice_id}`} className="font-medium hover:underline">{l.supplier_name}</Link>
                        <p className="max-w-xs truncate text-xs text-ink-faint">{l.description}</p></td>
                      <td><CategorySelect itemId={l.id} value={l.category} /></td>
                      <td className="text-ink-soft">{l.project_name ?? <Badge status="company" />}</td>
                      <td className="num">{money(l.amount_incl_gst)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </SectionCard>
      </div>
    </>
  );
}
