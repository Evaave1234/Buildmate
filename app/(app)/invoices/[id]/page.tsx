import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, CheckCircle2 } from "lucide-react";
import { requireCompany } from "@/lib/company";
import { Badge, PageHeader, SectionCard, StatCard, EmptyState } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { InvoiceReview, type ReviewProps } from "@/components/InvoiceReview";
import { RecordPaymentButton } from "@/components/RecordPayment";
import { CategorySelect } from "@/components/CategorySelect";
import { date, money, num } from "@/lib/format";
import { deleteInvoice, reallocateInvoice, reopenInvoice } from "../actions";
import { deletePayment } from "../../payments/actions";
import type { InvoiceBal } from "@/lib/types";
import { getI18n } from "@/lib/i18n/server";

export default async function InvoicePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const { supabase, company } = await requireCompany();
  const { t, d } = await getI18n();

  const { data: inv } = await supabase.from("invoice_balances").select("*").eq("id", id).maybeSingle<InvoiceBal>();
  if (!inv) notFound();

  const [{ data: items }, { data: doc }, { data: projects }] = await Promise.all([
    supabase.from("invoice_items").select("*").eq("invoice_id", id).order("sort_order"),
    inv.document_id ? supabase.from("documents").select("storage_path, mime_type, file_name").eq("id", inv.document_id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("projects").select("id, name, reference, status").order("name"),
  ]);
  let document: ReviewProps["document"] = null;
  if (doc) {
    const { data: signed } = await supabase.storage.from("documents").createSignedUrl(doc.storage_path, 3600);
    if (signed) document = { url: signed.signedUrl, mimeType: doc.mime_type, fileName: doc.file_name };
  }

  // ---------------- review (draft) ----------------
  if (inv.status === "draft") {
    const { data: queue } = await supabase.from("invoices").select("id").eq("status", "draft").order("created_at");
    const position = (queue ?? []).findIndex((q) => q.id === id) + 1;
    return (
      <>
        <PageHeader title={t("Review invoice")}
          subtitle={(queue ?? []).length > 1 ? t("Invoice {n} of {total} waiting for review", { n: position, total: (queue ?? []).length }) : t("Check the AI's reading, then confirm to add it to your records.")}
          actions={<ActionForm action={deleteInvoice.bind(null, id)}>
            <SubmitButton className="btn-danger" pendingText={t("Deleting…")} confirm={t("Delete this draft and its uploaded file?")}>{t("Delete draft")}</SubmitButton>
          </ActionForm>} />
        <InvoiceReview
          invoice={inv as unknown as ReviewProps["invoice"]}
          items={(items ?? []).map((i) => ({ description: i.description, quantity: i.quantity, unit_price: i.unit_price, line_total: num(i.line_total), category: i.category }))}
          projects={(projects ?? []).map((p) => ({ id: p.id, name: p.status === "completed" ? `${p.name} (${t("completed")})` : p.name, reference: p.reference }))}
          document={document}
          queue={{ position, total: (queue ?? []).length }}
          defaultGstRate={Number(company.gst_rate)}
        />
      </>
    );
  }

  // ---------------- confirmed invoice ----------------
  const { data: payments } = await supabase.from("payments").select("*").eq("invoice_id", id).order("payment_date");
  const label = `${inv.supplier_display_name} ${inv.invoice_number ?? ""}`.trim();

  return (
    <>
      {saved && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <CheckCircle2 className="h-4 w-4" />{inv.project_name ? t("Invoice saved. {name}'s figures are updated.", { name: inv.project_name }) : t("Invoice saved. Company figures are updated.")}
        </div>
      )}
      <PageHeader title={inv.supplier_display_name ?? t("Invoice")}
        subtitle={<span className="flex flex-wrap items-center gap-2">
          <Badge status={inv.payment_status} />
          {inv.allocation === "company" ? <Badge status="company" /> : inv.project_id && <Link href={`/projects/${inv.project_id}`} className="font-medium text-brand-dark hover:underline">{inv.project_name}</Link>}
          <span>{t("Invoice")} {inv.invoice_number ?? "—"} · {d(inv.invoice_date)}</span>
        </span>}
        actions={<RecordPaymentButton invoiceId={id} outstanding={num(inv.outstanding)} label={label} />} />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={t("Total incl. GST")} value={money(inv.total)} hint={`${money(inv.subtotal)} + GST ${money(inv.gst_amount)}`} />
        <StatCard label={t("Paid")} value={money(inv.paid_total)} tone="good" />
        <StatCard label={t("Outstanding")} value={money(inv.outstanding)} tone={num(inv.outstanding) > 0 ? (inv.payment_status === "overdue" ? "bad" : "warn") : "default"} />
        <StatCard label={t("Due date")} value={d(inv.due_date)} hint={inv.payment_terms ? `${t("Terms:")} ${inv.payment_terms}` : undefined} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <SectionCard title={t("Line items")} bodyClassName="overflow-x-auto">
            <table className="table">
              <thead><tr><th>{t("Description")}</th><th className="num">{t("Qty")}</th><th className="num">{t("Unit")}</th><th className="num">{t("Total")}</th><th>{t("Category")}</th></tr></thead>
              <tbody>
                {(items ?? []).map((it) => (
                  <tr key={it.id}>
                    <td>{it.description}</td>
                    <td className="num">{it.quantity ?? "—"}</td>
                    <td className="num">{it.unit_price != null ? money(it.unit_price) : "—"}</td>
                    <td className="num">{money(it.line_total)}</td>
                    <td><CategorySelect itemId={it.id} value={it.category} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </SectionCard>

          <SectionCard title={t("Payments")}>
            {(payments ?? []).length === 0 ? <EmptyState title={t("No payments recorded")} body={t("Record a payment when you pay this invoice.")} /> : (
              <ul className="divide-y divide-slate-100">
                {(payments ?? []).map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                    <div>
                      <p className="font-medium">{money(p.amount)}</p>
                      <p className="text-xs text-ink-faint">{d(p.payment_date)} · {p.method ? t(p.method) : "—"}{p.reference ? ` · ${p.reference}` : ""}</p>
                    </div>
                    <ActionForm action={deletePayment.bind(null, p.id)}>
                      <SubmitButton className="btn-ghost px-2 py-1 text-xs text-red-700" pendingText="…" confirm={t("Remove this payment?")}>{t("Remove")}</SubmitButton>
                    </ActionForm>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>

        <div className="space-y-6">
          <SectionCard title={t("Details")} bodyClassName="p-4">
            <dl className="space-y-2 text-sm">
              {([
                ["Supplier GST no.", inv.supplier_gst_number], ["Billed to", inv.customer_name], ["Project ref (printed)", inv.project_reference_text],
                ["Description", inv.description], ["GST rate", inv.gst_rate != null ? `${(Number(inv.gst_rate) * 100).toFixed(1)}%` : null],
                ["Amount applied on invoice", num(inv.amount_applied) ? money(inv.amount_applied) : null], ["Confirmed", inv.confirmed_at ? d(inv.confirmed_at) : null],
              ] as [string, string | null][]).filter(([, v]) => v).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3"><dt className="text-ink-soft">{t(k)}</dt><dd className="text-right">{v}</dd></div>
              ))}
            </dl>
            {document && <a href={document.url} target="_blank" rel="noreferrer" className="btn-secondary mt-4 w-full"><ExternalLink className="h-4 w-4" />{t("View original document")}</a>}
          </SectionCard>

          <SectionCard title={t("Allocation")} bodyClassName="p-4">
            <ActionForm action={reallocateInvoice.bind(null, id)}>
              <select name="project_id" className="input" defaultValue={inv.allocation === "company" ? "company" : inv.project_id ?? ""}>
                <option value="company">{t("Company expense")}</option>
                {(projects ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <div className="mt-2 flex justify-end"><SubmitButton className="btn-secondary">{t("Update")}</SubmitButton></div>
            </ActionForm>
          </SectionCard>

          <SectionCard title={t("Corrections")} bodyClassName="p-4 space-y-3">
            <ActionForm action={reopenInvoice.bind(null, id)}>
              <p className="mb-2 text-xs text-ink-soft">{t("Move back to review to fix amounts, dates or supplier. Not possible once payments are recorded.")}</p>
              <SubmitButton className="btn-secondary w-full" pendingText="…">{t("Edit invoice details")}</SubmitButton>
            </ActionForm>
            <ActionForm action={deleteInvoice.bind(null, id)}>
              <SubmitButton className="btn-danger w-full" pendingText={t("Deleting…")} confirm={t("Delete this invoice and its payments? This can't be undone.")}>{t("Delete invoice")}</SubmitButton>
            </ActionForm>
          </SectionCard>
        </div>
      </div>
    </>
  );
}
