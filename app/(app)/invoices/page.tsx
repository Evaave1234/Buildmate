import Link from "next/link";
import { Upload, Search, Loader2 } from "lucide-react";
import { requireCompany } from "@/lib/company";
import { getI18n } from "@/lib/i18n/server";
import { Badge, EmptyState, PageHeader, SectionCard } from "@/components/ui";
import { date, money, relative } from "@/lib/format";
import type { InvoiceBal } from "@/lib/types";

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string; status?: string; saved?: string }> }) {
  const sp = await searchParams;
  const { supabase } = await requireCompany();
  const { t, d: fmtDate, rel } = await getI18n();
  const { data: drafts } = await supabase.from("invoice_balances").select("*").eq("status", "draft").order("created_at", { ascending: true });
  const tab = sp.tab ?? ((drafts ?? []).length ? "review" : "all");

  let q = supabase.from("invoice_balances").select("*").eq("status", "confirmed").order("invoice_date", { ascending: false, nullsFirst: false }).limit(200);
  if (sp.q) {
    const term = sp.q.replace(/[%,()]/g, " ").trim();
    q = q.or(`supplier_name.ilike.%${term}%,invoice_number.ilike.%${term}%,description.ilike.%${term}%,project_reference_text.ilike.%${term}%`);
  }
  if (sp.status) q = q.eq("payment_status", sp.status);
  const { data: confirmed } = tab === "all" ? await q : { data: [] };

  return (
    <>
      <PageHeader title={t("Invoices")} subtitle={t("Upload, review and search supplier invoices.")}
        actions={<Link href="/invoices/upload" className="btn-primary"><Upload className="h-4 w-4" />{t("Upload invoices")}</Link>} />
      {sp.saved && <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{t("All caught up — every uploaded invoice has been reviewed.")}</p>}

      <div className="mb-4 flex gap-1 rounded-lg bg-slate-200/60 p-1 text-sm sm:w-fit">
        <Link href="/invoices?tab=review" className={`flex-1 whitespace-nowrap rounded-md px-4 py-1.5 text-center font-medium ${tab === "review" ? "bg-white shadow-sm" : "text-ink-soft"}`}>
          Needs review {(drafts ?? []).length > 0 && <span className="ml-1 rounded-full bg-brand px-1.5 text-xs text-white">{(drafts ?? []).length}</span>}
        </Link>
        <Link href="/invoices?tab=all" className={`flex-1 whitespace-nowrap rounded-md px-4 py-1.5 text-center font-medium ${tab === "all" ? "bg-white shadow-sm" : "text-ink-soft"}`}>{t("All invoices")}</Link>
      </div>

      {tab === "review" ? (
        <SectionCard>
          {(drafts ?? []).length === 0 ? (
            <EmptyState title={t("Nothing to review")} body={t("Uploaded invoices appear here after the AI reads them.")} action={<Link href="/invoices/upload" className="btn-primary">{t("Upload invoices")}</Link>} />
          ) : (
            <ul className="divide-y divide-slate-100">
              {((drafts ?? []) as InvoiceBal[]).map((d) => {
                const match = (d.extracted_data as { draft?: { match?: { allocation: string | null } } } | null)?.draft?.match;
                return (
                  <li key={d.id}>
                    <Link href={`/invoices/${d.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{d.supplier_name ?? t(d.extraction_status === "processing" ? "Reading…" : d.extraction_status === "manual" ? "Manual entry" : "Unknown supplier")}</p>
                        <p className="text-xs text-ink-faint">
                          {d.invoice_number ? `#${d.invoice_number} · ` : ""}{d.invoice_date ? fmtDate(d.invoice_date) + " · " : ""}{t("uploaded")} {rel(d.created_at)}
                          {d.extraction_status === "done" && !match?.allocation ? ` · ${t("project needs choosing")}` : ""}
                        </p>
                      </div>
                      {d.extraction_status === "processing" && <Loader2 className="h-4 w-4 animate-spin text-brand" />}
                      {d.extraction_status === "failed" && <Badge status="overdue">{t("AI failed")}</Badge>}
                      {d.total > 0 && <span className="font-medium tabular-nums">{money(d.total)}</span>}
                      <span className="btn-secondary px-3 py-1 text-xs">{t("Review")}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>
      ) : (
        <>
          <form className="mb-4 flex flex-col gap-2 sm:flex-row">
            <input type="hidden" name="tab" value="all" />
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-faint" />
              <input name="q" defaultValue={sp.q} placeholder={t("Search supplier, invoice number, description…")} className="input pl-9" />
            </div>
            <select name="status" defaultValue={sp.status ?? ""} className="input sm:w-44">
              <option value="">{t("Any status")}</option><option value="unpaid">{t("Unpaid")}</option><option value="partially_paid">{t("Partially paid")}</option>
              <option value="overdue">{t("Overdue")}</option><option value="paid">{t("Paid")}</option>
            </select>
            <button className="btn-secondary">{t("Search")}</button>
          </form>
          <SectionCard bodyClassName="overflow-x-auto">
            {(confirmed ?? []).length === 0 ? <EmptyState title={t("No invoices found")} /> : (
              <table className="table">
                <thead><tr><th>{t("Supplier")}</th><th>{t("Invoice")}</th><th>{t("Date")}</th><th>{t("Project")}</th><th className="num">{t("Total")}</th><th className="num">{t("Outstanding")}</th><th>{t("Status")}</th></tr></thead>
                <tbody>
                  {((confirmed ?? []) as InvoiceBal[]).map((i) => (
                    <tr key={i.id} className="hover:bg-slate-50">
                      <td><Link href={`/invoices/${i.id}`} className="font-medium hover:underline">{i.supplier_display_name}</Link></td>
                      <td className="text-ink-soft">{i.invoice_number ?? "—"}</td>
                      <td className="whitespace-nowrap text-ink-soft">{fmtDate(i.invoice_date)}</td>
                      <td className="text-ink-soft">{i.project_name ?? <Badge status="company" />}</td>
                      <td className="num">{money(i.total)}</td>
                      <td className="num">{money(i.outstanding)}</td>
                      <td><Badge status={i.payment_status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </SectionCard>
        </>
      )}
    </>
  );
}
