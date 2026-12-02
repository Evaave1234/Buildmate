import Link from "next/link";
import { requireCompany } from "@/lib/company";
import { getI18n } from "@/lib/i18n/server";
import { Badge, EmptyState, PageHeader, SectionCard, StatCard } from "@/components/ui";
import { RecordPaymentButton } from "@/components/RecordPayment";
import { date, money, num, todayNZ } from "@/lib/format";
import type { InvoiceBal } from "@/lib/types";

const TABS = [
  ["outstanding", "Outstanding"], ["overdue", "Overdue"], ["partially_paid", "Partially paid"],
  ["unpaid", "Unpaid"], ["paid", "Paid"], ["all", "All"],
] as const;

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status = "outstanding" } = await searchParams;
  const { supabase } = await requireCompany();
  const { t, d } = await getI18n();

  const { data: all } = await supabase.from("invoice_balances").select("*").eq("status", "confirmed")
    .order("due_date", { ascending: true, nullsFirst: false });
  const invoices = (all ?? []) as InvoiceBal[];
  const rows = invoices.filter((i) =>
    status === "all" ? true : status === "outstanding" ? i.payment_status !== "paid" : i.payment_status === status);

  const today = todayNZ();
  const in14 = new Date(today); in14.setDate(in14.getDate() + 14);
  const in14s = in14.toISOString().slice(0, 10);
  const monthStart = today.slice(0, 8) + "01";
  const outstanding = invoices.reduce((s, i) => s + num(i.outstanding), 0);
  const overdue = invoices.filter((i) => i.payment_status === "overdue").reduce((s, i) => s + num(i.outstanding), 0);
  const dueSoon = invoices.filter((i) => i.payment_status !== "paid" && i.payment_status !== "overdue" && i.due_date && i.due_date <= in14s)
    .reduce((s, i) => s + num(i.outstanding), 0);

  const { data: history } = await supabase.from("payments")
    .select("id, amount, payment_date, method, reference, invoice_id, invoices(supplier_name, invoice_number, projects(name))")
    .order("payment_date", { ascending: false }).order("created_at", { ascending: false }).limit(25);
  const { data: monthPays } = await supabase.from("payments").select("amount").gte("payment_date", monthStart);
  const paidThisMonth = (monthPays ?? []).reduce((s, p) => s + num(p.amount), 0);

  return (
    <>
      <PageHeader title={t("Payments")} subtitle={t("What you owe, what's overdue, and what you've paid.")} />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={t("Total outstanding")} value={money(outstanding)} tone={outstanding > 0 ? "warn" : "default"} />
        <StatCard label={t("Overdue")} value={money(overdue)} tone={overdue > 0 ? "bad" : "default"} />
        <StatCard label={t("Due in next 14 days")} value={money(dueSoon)} />
        <StatCard label={t("Paid this month")} value={money(paidThisMonth)} tone="good" />
      </div>

      <div className="mb-4 flex gap-1 overflow-x-auto rounded-lg bg-slate-200/60 p-1 text-sm sm:w-fit">
        {TABS.map(([v, l]) => (
          <Link key={v} href={`/payments?status=${v}`} className={`whitespace-nowrap rounded-md px-3 py-1.5 font-medium ${status === v ? "bg-white shadow-sm" : "text-ink-soft"}`}>{t(l)}</Link>
        ))}
      </div>

      <SectionCard className="mb-6" bodyClassName="overflow-x-auto">
        {rows.length === 0 ? <EmptyState title={t("Nothing here")} body={status === "overdue" ? t("No overdue invoices — nice.") : undefined} /> : (
          <table className="table">
            <thead><tr><th>{t("Supplier")}</th><th>{t("Project")}</th><th>{t("Due")}</th><th className="num">{t("Total")}</th><th className="num">{t("Paid")}</th><th className="num">{t("Outstanding")}</th><th>{t("Status")}</th><th></th></tr></thead>
            <tbody>
              {rows.map((i) => (
                <tr key={i.id} className="hover:bg-slate-50">
                  <td><Link href={`/invoices/${i.id}`} className="font-medium hover:underline">{i.supplier_display_name}</Link>
                    <p className="text-xs text-ink-faint">{i.invoice_number ?? t("no number")}</p></td>
                  <td className="text-ink-soft">{i.project_name ?? <Badge status="company" />}</td>
                  <td className="whitespace-nowrap text-ink-soft">{d(i.due_date)}</td>
                  <td className="num">{money(i.total)}</td>
                  <td className="num">{money(i.paid_total)}</td>
                  <td className="num font-semibold">{money(i.outstanding)}</td>
                  <td><Badge status={i.payment_status} /></td>
                  <td className="text-right"><RecordPaymentButton small invoiceId={i.id} outstanding={num(i.outstanding)} label={`${i.supplier_display_name} ${i.invoice_number ?? ""}`} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </SectionCard>

      <SectionCard title={t("Payment history (latest 25)")} bodyClassName="overflow-x-auto">
        {(history ?? []).length === 0 ? <EmptyState title={t("No payments recorded yet")} /> : (
          <table className="table">
            <thead><tr><th>{t("Date")}</th><th>{t("Supplier")}</th><th>{t("Project")}</th><th>{t("Method")}</th><th className="num">{t("Amount")}</th></tr></thead>
            <tbody>
              {(history ?? []).map((p) => {
                const inv = p.invoices as unknown as { supplier_name: string | null; invoice_number: string | null; projects: { name: string } | null } | null;
                return (
                  <tr key={p.id}>
                    <td className="whitespace-nowrap">{d(p.payment_date)}</td>
                    <td><Link href={`/invoices/${p.invoice_id}`} className="hover:underline">{inv?.supplier_name}</Link> <span className="text-xs text-ink-faint">{inv?.invoice_number}</span></td>
                    <td className="text-ink-soft">{inv?.projects?.name ?? t("Company")}</td>
                    <td className="text-ink-soft">{p.method ? t(p.method) : "—"}{p.reference ? ` · ${p.reference}` : ""}</td>
                    <td className="num">{money(p.amount)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </SectionCard>
    </>
  );
}
