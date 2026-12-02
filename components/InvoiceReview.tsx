"use client";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, Plus, RefreshCw, Sparkles, Trash2, Building2, HardHat, Eye, EyeOff } from "lucide-react";
import { CATEGORIES } from "@/lib/constants";
import { money } from "@/lib/format";
import { validateDraft, round2, type ProjectMatch } from "@/lib/invoice/normalize";
import { checkDuplicates, confirmInvoice, type ConfirmPayload } from "@/app/(app)/invoices/actions";
import { useI18n } from "./I18nProvider";
import { convertInvoiceToDocument } from "@/app/(app)/documents/actions";
import { translateMessage } from "@/lib/i18n/messages";

type Item = { description: string; quantity: string; unit_price: string; line_total: string; category: string };
type Dup = Awaited<ReturnType<typeof checkDuplicates>>[number];

export type ReviewProps = {
  invoice: {
    id: string; extraction_status: string; extraction_error: string | null;
    supplier_name: string | null; supplier_gst_number: string | null; invoice_number: string | null;
    invoice_date: string | null; due_date: string | null; customer_name: string | null;
    project_reference_text: string | null; description: string | null; payment_terms: string | null;
    allocation: "project" | "company"; project_id: string | null;
    subtotal: number; gst_amount: number; gst_rate: number | null; total: number; amount_applied: number;
    extracted_data: { reopened?: boolean; draft?: { match?: ProjectMatch; warnings?: string[]; uncertain_fields?: string[]; confidence?: string; document_type?: string } } | null;
  };
  items: { description: string; quantity: number | null; unit_price: number | null; line_total: number; category: string }[];
  projects: { id: string; name: string; reference: string | null }[];
  document: { url: string; mimeType: string; fileName: string } | null;
  queue: { position: number; total: number };
  defaultGstRate: number;
};

const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const n = (v: string) => { const x = Number(String(v).replace(/[$,\s]/g, "")); return Number.isFinite(x) ? x : 0; };
const nOrNull = (v: string) => (v.trim() === "" ? null : n(v));

export function InvoiceReview({ invoice, items: initialItems, projects, document, queue, defaultGstRate }: ReviewProps) {
  const router = useRouter();
  const { t, lang, d } = useI18n();
  const tm = (m: string) => translateMessage(lang, m);
  const draft = invoice.extracted_data?.draft;
  const match = draft?.match;
  const uncertain = new Set(draft?.uncertain_fields ?? []);
  const reopened = Boolean(invoice.extracted_data?.reopened);
  // arithmetic checks are re-run live below, so only keep the AI's other notes here
  const aiNotes = reopened ? [] : (draft?.warnings ?? []).filter((w) => !/doesn't equal|add up to|not the usual|before the invoice date/.test(w));

  const [f, setF] = useState({
    supplier_name: s(invoice.supplier_name), supplier_gst_number: s(invoice.supplier_gst_number),
    invoice_number: s(invoice.invoice_number), invoice_date: s(invoice.invoice_date), due_date: s(invoice.due_date),
    customer_name: s(invoice.customer_name), project_reference_text: s(invoice.project_reference_text),
    description: s(invoice.description), payment_terms: s(invoice.payment_terms),
    subtotal: s(invoice.subtotal || ""), gst_amount: s(invoice.gst_amount || ""), total: s(invoice.total || ""),
    amount_applied: s(invoice.amount_applied || ""),
  });
  // Allocation is only pre-selected when the AI was confident (or the user already chose it before).
  const initialAlloc: "project" | "company" | null = reopened
    ? invoice.allocation
    : invoice.extraction_status === "done" ? (match?.allocation ?? null) : null;
  const [allocation, setAllocation] = useState<"project" | "company" | null>(initialAlloc);
  const [projectId, setProjectId] = useState<string>(invoice.project_id ?? match?.project_id ?? "");
  const [items, setItems] = useState<Item[]>(initialItems.length ? initialItems.map((i) => ({
    description: i.description, quantity: s(i.quantity), unit_price: s(i.unit_price), line_total: s(i.line_total), category: i.category,
  })) : [{ description: "", quantity: "", unit_price: "", line_total: "", category: "Other Expenses" }]);
  const [dups, setDups] = useState<Dup[]>([]);
  const [notDuplicate, setNotDuplicate] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [rereading, setRereading] = useState(false);
  const [showDoc, setShowDoc] = useState(false);
  const [slow, setSlow] = useState(false);
  const [forceForm, setForceForm] = useState(false);

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const setItem = (i: number, k: keyof Item, v: string) => setItems((xs) => xs.map((x, j) => {
    if (j !== i) return x;
    const next = { ...x, [k]: v };
    if ((k === "quantity" || k === "unit_price") && next.quantity && next.unit_price) next.line_total = round2(n(next.quantity) * n(next.unit_price)).toFixed(2);
    return next;
  }));

  // poll while the AI is still reading
  useEffect(() => {
    if (invoice.extraction_status !== "processing") return;
    const t = setInterval(() => router.refresh(), 3000);
    const s = setTimeout(() => setSlow(true), 90_000); // don't spin forever
    return () => { clearInterval(t); clearTimeout(s); };
  }, [invoice.extraction_status, router]);

  // duplicate check as the key fields change
  useEffect(() => {
    const t = setTimeout(async () => {
      const r = await checkDuplicates(invoice.id, { supplier_name: f.supplier_name, invoice_number: f.invoice_number, invoice_date: f.invoice_date, total: n(f.total) });
      setDups(r); setNotDuplicate(false);
    }, 600);
    return () => clearTimeout(t);
  }, [invoice.id, f.supplier_name, f.invoice_number, f.invoice_date, f.total]);

  const nums = { subtotal: n(f.subtotal), gst: n(f.gst_amount), total: n(f.total), applied: n(f.amount_applied) };
  const itemsSum = round2(items.reduce((acc, i) => acc + n(i.line_total), 0));
  const issues = useMemo(() => validateDraft({
    subtotal: nums.subtotal, gst_amount: nums.gst, total: nums.total, amount_applied: nums.applied,
    items: items.filter((i) => i.description || i.line_total).map((i) => ({ line_total: n(i.line_total) })),
    invoice_date: f.invoice_date, due_date: f.due_date, supplier_name: f.supplier_name,
  }), [nums.subtotal, nums.gst, nums.total, nums.applied, items, f.invoice_date, f.due_date, f.supplier_name]);
  const exactDup = dups.find((d) => d.match_type === "exact");
  const possibleDup = dups.find((d) => d.match_type === "possible");
  const allocationMissing = allocation === null || (allocation === "project" && !projectId);
  const canSave = !pending && !exactDup && !allocationMissing && f.supplier_name.trim() !== "" && (!possibleDup || notDuplicate);

  function save(next: "detail" | "queue") {
    setError(null);
    const payload: ConfirmPayload = {
      supplier_name: f.supplier_name, supplier_gst_number: f.supplier_gst_number, invoice_number: f.invoice_number,
      invoice_date: f.invoice_date, due_date: f.due_date, customer_name: f.customer_name,
      project_reference_text: f.project_reference_text, description: f.description, payment_terms: f.payment_terms,
      allocation: allocation!, project_id: allocation === "project" ? projectId : null,
      subtotal: nums.subtotal, gst_amount: nums.gst, gst_rate: nums.subtotal ? round2((nums.gst / nums.subtotal) * 10000) / 10000 : null,
      total: nums.total, amount_applied: nums.applied,
      items: items.filter((i) => i.description.trim() || n(i.line_total)).map((i) => ({
        description: i.description, quantity: nOrNull(i.quantity), unit_price: nOrNull(i.unit_price), line_total: n(i.line_total), category: i.category,
      })),
    };
    start(async () => {
      const r = await confirmInvoice(invoice.id, payload, notDuplicate, next);
      if (r?.error) setError(r.error);
    });
  }

  const notInvoice = Boolean(document && draft?.document_type && !["invoice", "receipt"].includes(draft.document_type));
  const [moving, setMoving] = useState(false);
  async function moveToDocuments() {
    setMoving(true); setError(null);
    const r = await convertInvoiceToDocument(invoice.id);
    if ("error" in r && r.error) { setError(r.error); setMoving(false); return; }
    const id = (r as { id: string }).id;
    fetch("/api/documents/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
    router.push(`/documents/${id}`);
  }

  async function reread() {
    setRereading(true); setError(null);
    const res = await fetch("/api/invoices/extract", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ invoiceId: invoice.id }) });
    if (!res.ok) { const j = await res.json().catch(() => ({})); setError(j.error ?? t("AI reading failed")); setRereading(false); return; }
    window.location.reload();
  }

  if (invoice.extraction_status === "processing" && !forceForm) {
    return (
      <div className="card flex flex-col items-center gap-3 px-6 py-16 text-center">
        {!slow ? <>
          <Loader2 className="h-8 w-8 animate-spin text-brand" />
          <p className="font-semibold">{t("The AI is reading this invoice…")}</p>
          <p className="text-sm text-ink-soft">{t("This usually takes 5–20 seconds.")}</p>
        </> : <>
          <AlertTriangle className="h-8 w-8 text-amber-600" />
          <p className="font-semibold">{t("This is taking longer than usual.")}</p>
          <p className="max-w-md text-sm text-ink-soft">{t("The AI service may be busy, or the reading was interrupted. Try again, or enter the details yourself.")}</p>
          {error && <p className="text-sm text-red-700">{t(error)}</p>}
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            <button onClick={reread} disabled={rereading} className="btn-primary">
              {rereading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}{t("Try again")}
            </button>
            <button onClick={() => setForceForm(true)} className="btn-secondary">{t("Enter manually")}</button>
          </div>
        </>}
      </div>
    );
  }

  const inp = (k: keyof typeof f, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, className = "") => (
    <div className={className}>
      <label className="label" htmlFor={k}>{t(label)}{uncertain.has(k) && <span className="ml-1 normal-case text-amber-700">{t("· check")}</span>}</label>
      <input id={k} value={f[k]} onChange={set(k)} className={clsx("input", uncertain.has(k) && "border-amber-400 bg-amber-50")} {...props} />
    </div>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Original document */}
      <div className="lg:sticky lg:top-6 lg:self-start">
        {document ? (
          <div className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2 text-sm">
              <span className="truncate font-medium">{document.fileName}</span>
              <div className="flex items-center gap-3">
                <button onClick={() => setShowDoc((v) => !v)} className="flex items-center gap-1 text-ink-soft lg:hidden">{showDoc ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}{t(showDoc ? "Hide" : "Show")}</button>
                <a href={document.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-brand-dark hover:underline">{t("Open")} <ExternalLink className="h-3.5 w-3.5" /></a>
              </div>
            </div>
            <div className={clsx(!showDoc && "hidden", "lg:block")}>
              {document.mimeType === "application/pdf"
                ? <iframe src={document.url} title={t("Original invoice")} className="h-[60vh] w-full lg:h-[calc(100vh-10rem)]" />
                : <img src={document.url} alt={t("Original invoice")} className="max-h-[calc(100vh-10rem)] w-full bg-slate-50 object-contain" />}
            </div>
          </div>
        ) : (
          <div className="card p-6 text-sm text-ink-soft">{t("No document attached — manual entry.")}</div>
        )}
      </div>

      {/* Extracted data */}
      <div className="space-y-4">
        {invoice.extraction_status === "failed" && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            <p className="font-semibold">{t("The AI couldn't read this document.")}</p>
            <p>{invoice.extraction_error}</p>
            <p className="mt-1">{t("Enter the details manually, or try reading it again.")}</p>
          </div>
        )}
        {notInvoice && (
          <div className="rounded-lg border border-violet-200 bg-violet-50 p-3 text-sm text-violet-900">
            <p className="font-semibold">{t("This doesn't look like an invoice.")}</p>
            <p className="mt-0.5">{t("Save it as a project document instead? The AI will summarise it and list any actions and deadlines.")}</p>
            <button type="button" onClick={moveToDocuments} disabled={moving} className="btn-primary mt-2">
              {moving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{t("Move to Documents")}
            </button>
          </div>
        )}
        {invoice.extraction_status === "done" && (
          <div className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p><b>{t("AI extracted these details")}</b>{draft?.confidence ? ` (${t("confidence")}: ${t(draft.confidence)})` : ""}{t(". Check them against the original, then confirm.")}</p>
              {uncertain.size > 0 && <p className="mt-1">{t("Fields marked")} <span className="rounded bg-amber-100 px-1">{t("check")}</span> {t("were hard to read.")}</p>}
            </div>
          </div>
        )}
        {aiNotes.length > 0 && (
          <ul className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            {aiNotes.map((w) => <li key={w} className="flex gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{tm(w)}</li>)}
          </ul>
        )}

        {/* Duplicate warning */}
        {exactDup && (
          <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">
            <p className="font-semibold">{t("Duplicate invoice")}</p>
            <p>{t("{supplier} invoice {number} ({amount}) is already recorded.", { supplier: exactDup.supplier_name, number: exactDup.invoice_number ?? "", amount: money(exactDup.total) })} <a className="underline" href={`/invoices/${exactDup.id}`}>{t("View it")}</a>{t(". Delete this draft, or correct the invoice number if it was misread.")}</p>
          </div>
        )}
        {!exactDup && possibleDup && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <p className="font-semibold">{t("Possible duplicate")}</p>
            <p>{t("Similar to {supplier} invoice {number} dated {date} for {amount}.", { supplier: possibleDup.supplier_name, number: possibleDup.invoice_number ?? t("(no number)"), date: d(possibleDup.invoice_date), amount: money(possibleDup.total) })} <a className="underline" href={`/invoices/${possibleDup.id}`} target="_blank" rel="noreferrer">{t("Compare")}</a></p>
            <label className="mt-2 flex items-center gap-2 font-medium"><input type="checkbox" checked={notDuplicate} onChange={(e) => setNotDuplicate(e.target.checked)} />{t("I've checked — this is a different invoice")}</label>
          </div>
        )}

        {/* Project allocation */}
        <section className="card p-4">
          <h3 className="mb-1 text-sm font-semibold">{t("Who is this cost for?")}</h3>
          {match?.reason && !reopened && (
            <p className={clsx("mb-3 text-sm", allocation ? "text-ink-soft" : "font-medium text-amber-800")}>{tm(match.reason)}</p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setAllocation("project")}
              className={clsx("flex items-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-medium", allocation === "project" ? "border-brand bg-brand-soft text-brand-dark" : "border-slate-300")}>
              <HardHat className="h-4 w-4" />{t("A project")}
            </button>
            <button type="button" onClick={() => setAllocation("company")}
              className={clsx("flex items-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-medium", allocation === "company" ? "border-violet-500 bg-violet-50 text-violet-800" : "border-slate-300")}>
              <Building2 className="h-4 w-4" />{t("Company expense")}
            </button>
          </div>
          {allocation === "project" && (
            <select value={projectId} onChange={(e) => setProjectId(e.target.value)} className={clsx("input mt-3", !projectId && "border-amber-400")}>
              <option value="">{t("Choose project…")}</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}{p.reference ? ` (${p.reference})` : ""}{match?.candidates?.some((c) => c.id === p.id && c.id === match.project_id) ? ` — ${t("AI suggestion")}` : ""}</option>)}
            </select>
          )}
          {allocation === null && <p className="mt-2 text-xs text-amber-800">{t("Please choose before saving.")}</p>}
          {f.project_reference_text && <p className="mt-2 text-xs text-ink-faint">{t("Printed on invoice:")} {f.project_reference_text}</p>}
        </section>

        {/* Invoice details */}
        <section className="card grid gap-3 p-4 sm:grid-cols-2">
          <h3 className="text-sm font-semibold sm:col-span-2">{t("Invoice details")}</h3>
          {inp("supplier_name", "Supplier *", { required: true }, "sm:col-span-2")}
          {inp("supplier_gst_number", "Supplier GST number")}
          {inp("invoice_number", "Invoice number")}
          {inp("invoice_date", "Invoice date", { type: "date" })}
          {inp("due_date", "Due date", { type: "date" })}
          {inp("payment_terms", "Payment terms")}
          {inp("customer_name", "Billed to")}
          {inp("project_reference_text", "Project name / ref (as printed)", {}, "sm:col-span-2")}
          {inp("description", "Description", {}, "sm:col-span-2")}
        </section>

        {/* Line items */}
        <section className="card p-4">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold">{t("Line items & categories")}</h3>
            <span className={clsx("text-xs", Math.abs(itemsSum - nums.subtotal) <= 0.05 || Math.abs(itemsSum - nums.total) <= 0.05 ? "text-emerald-700" : "text-amber-700")}>
              {t("Lines total")} {money(itemsSum)}
            </span>
          </div>
          <div className="space-y-3">
            {items.map((it, i) => (
              <div key={i} className="rounded-lg border border-slate-200 p-3">
                <div className="flex gap-2">
                  <input aria-label={t("Description")} placeholder={t("Description")} value={it.description} onChange={(e) => setItem(i, "description", e.target.value)} className="input flex-1" />
                  <button type="button" onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))} className="btn-ghost px-2" aria-label={t("Remove line")}><Trash2 className="h-4 w-4" /></button>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-[1fr_1fr_1fr_1.6fr]">
                  <input aria-label={t("Quantity")} placeholder={t("Qty")} inputMode="decimal" value={it.quantity} onChange={(e) => setItem(i, "quantity", e.target.value)} className="input" />
                  <input aria-label={t("Unit price")} placeholder={t("Unit $")} inputMode="decimal" value={it.unit_price} onChange={(e) => setItem(i, "unit_price", e.target.value)} className="input" />
                  <input aria-label={t("Line total")} placeholder={t("Total $")} inputMode="decimal" value={it.line_total} onChange={(e) => setItem(i, "line_total", e.target.value)} className="input font-medium" />
                  <select aria-label={t("Category")} value={it.category} onChange={(e) => setItem(i, "category", e.target.value)} className="input col-span-3 sm:col-span-1">
                    {CATEGORIES.map((c) => <option key={c} value={c}>{t(c)}</option>)}
                  </select>
                </div>
              </div>
            ))}
          </div>
          <button type="button" onClick={() => setItems((xs) => [...xs, { description: "", quantity: "", unit_price: "", line_total: "", category: xs[xs.length - 1]?.category ?? "Other Expenses" }])}
            className="btn-ghost mt-2 px-2 text-xs"><Plus className="h-4 w-4" />{t("Add line")}</button>
        </section>

        {/* Amounts */}
        <section className="card p-4">
          <h3 className="mb-3 text-sm font-semibold">{t("Amounts (NZD)")}</h3>
          <div className="grid grid-cols-2 gap-3">
            {inp("subtotal", "Subtotal (excl. GST)", { inputMode: "decimal" })}
            {inp("gst_amount", "GST", { inputMode: "decimal" })}
            {inp("total", "Total incl. GST *", { inputMode: "decimal" })}
            {inp("amount_applied", "Already paid / applied", { inputMode: "decimal" })}
          </div>
          <div className="mt-2 flex flex-wrap gap-2 text-xs">
            {items.length > 0 && Math.abs(itemsSum - nums.subtotal) > 0.05 && (
              <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setF((x) => ({ ...x, subtotal: itemsSum.toFixed(2) }))}>{t("Use line total as subtotal")}</button>
            )}
            {nums.subtotal > 0 && Math.abs(nums.gst - nums.subtotal * defaultGstRate) > 0.01 && (
              <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setF((x) => ({ ...x, gst_amount: round2(nums.subtotal * defaultGstRate).toFixed(2) }))}>{t("GST = {n}% of subtotal", { n: Math.round(defaultGstRate * 100) })}</button>
            )}
            {Math.abs(nums.subtotal + nums.gst - nums.total) > 0.02 && (
              <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => setF((x) => ({ ...x, total: round2(nums.subtotal + nums.gst).toFixed(2) }))}>{t("Total = subtotal + GST")}</button>
            )}
          </div>
          <div className="mt-3 flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
            <span className="text-sm text-ink-soft">{t("Outstanding after saving")}</span>
            <span className="text-lg font-bold tabular-nums">{money(round2(nums.total - nums.applied))}</span>
          </div>
        </section>

        {issues.length > 0 && (
          <ul className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            {issues.map((w) => <li key={w} className="flex gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{tm(w)}</li>)}
            <li className="pl-6 text-xs">{t("You can still save if the invoice really says this.")}</li>
          </ul>
        )}
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{t(error)}</p>}

        <div className="sticky bottom-20 z-10 flex flex-wrap items-center justify-end gap-2 rounded-xl border border-slate-200 bg-white/95 p-3 shadow-lg backdrop-blur lg:bottom-4">
          {document && (
            <button type="button" onClick={reread} disabled={rereading || pending} className="btn-ghost mr-auto">
              {rereading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}{t("Re-read with AI")}
            </button>
          )}
          {queue.total > 1 && (
            <button type="button" disabled={!canSave} onClick={() => save("queue")} className="btn-secondary">{t("Confirm & next ({n} left)", { n: queue.total - 1 })}</button>
          )}
          <button type="button" disabled={!canSave} onClick={() => save("detail")} className="btn-primary">
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}{t("Confirm & save")}
          </button>
        </div>
      </div>
    </div>
  );
}
