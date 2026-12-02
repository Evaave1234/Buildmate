import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { extractInvoice } from "@/lib/ai/extract";
import { AIConfigError } from "@/lib/ai/openai";
import { normalizeExtraction, type ProjectRef } from "@/lib/invoice/normalize";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Read an uploaded invoice with AI and pre-fill its draft for review. Never confirms anything. */
export async function POST(req: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const { invoiceId, hintProjectId } = (await req.json()) as { invoiceId?: string; hintProjectId?: string | null };
  if (!invoiceId) return NextResponse.json({ error: "invoiceId required" }, { status: 400 });

  const { data: invoice } = await supabase.from("invoices")
    .select("id, company_id, status, document_id, documents(storage_path, mime_type, file_name)")
    .eq("id", invoiceId).maybeSingle();
  if (!invoice) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  if (invoice.status !== "draft") return NextResponse.json({ error: "Only invoices waiting for review can be re-read." }, { status: 409 });
  const doc = invoice.documents as unknown as { storage_path: string; mime_type: string; file_name: string } | null;
  if (!doc) return NextResponse.json({ error: "No document attached to this invoice." }, { status: 400 });

  await supabase.from("invoices").update({ extraction_status: "processing", extraction_error: null }).eq("id", invoiceId);

  try {
    const [{ data: file, error: dlError }, { data: projects }, { data: company }] = await Promise.all([
      supabase.storage.from("documents").download(doc.storage_path),
      supabase.from("projects").select("id, name, reference, address, client_name").order("name"),
      supabase.from("companies").select("gst_rate").eq("id", invoice.company_id).single(),
    ]);
    if (dlError || !file) throw new Error("Could not read the uploaded file: " + (dlError?.message ?? "missing"));

    const raw = await extractInvoice(
      { data: Buffer.from(await file.arrayBuffer()), mimeType: doc.mime_type, fileName: doc.file_name },
      (projects ?? []) as ProjectRef[],
    );
    const draft = normalizeExtraction(raw, (projects ?? []) as ProjectRef[], {
      defaultGstRate: Number(company?.gst_rate ?? 0.15), hintProjectId: hintProjectId ?? null,
    });

    const { error: upErr } = await supabase.from("invoices").update({
      extraction_status: "done",
      extracted_data: { raw, draft: { match: draft.match, warnings: draft.warnings, uncertain_fields: draft.uncertain_fields, confidence: draft.confidence, document_type: draft.document_type } },
      supplier_name: draft.supplier_name || null,
      supplier_gst_number: draft.supplier_gst_number || null,
      invoice_number: draft.invoice_number || null,
      invoice_date: draft.invoice_date || null,
      due_date: draft.due_date || null,
      customer_name: draft.customer_name || null,
      project_reference_text: draft.project_reference_text || null,
      description: draft.description || null,
      payment_terms: draft.payment_terms || null,
      allocation: draft.match.allocation ?? (draft.match.project_id ? "project" : "company"),
      project_id: draft.match.project_id,
      subtotal: draft.subtotal, gst_amount: draft.gst_amount, gst_rate: draft.gst_rate,
      total: draft.total, amount_applied: draft.amount_applied,
    }).eq("id", invoiceId);
    if (upErr) throw upErr;

    await supabase.from("invoice_items").delete().eq("invoice_id", invoiceId);
    if (draft.items.length) {
      const { error: itErr } = await supabase.from("invoice_items").insert(draft.items.map((it, i) => ({
        company_id: invoice.company_id, invoice_id: invoiceId, sort_order: i, description: it.description,
        quantity: it.quantity, unit_price: it.unit_price, line_total: it.line_total, category: it.category,
      })));
      if (itErr) throw itErr;
    }
    return NextResponse.json({ ok: true, warnings: draft.warnings, match: draft.match });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await supabase.from("invoices").update({ extraction_status: "failed", extraction_error: message }).eq("id", invoiceId);
    return NextResponse.json({ error: message }, { status: e instanceof AIConfigError ? 503 : 500 });
  }
}
