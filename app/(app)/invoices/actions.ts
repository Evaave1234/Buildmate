"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireCompany } from "@/lib/company";
import { errorMessage } from "@/lib/format";
import { getLang } from "@/lib/i18n/server";
import type { ActionResult } from "@/components/ActionForm";

export type ConfirmPayload = {
  supplier_name: string; supplier_gst_number: string; invoice_number: string; invoice_date: string; due_date: string;
  customer_name: string; project_reference_text: string; description: string; payment_terms: string;
  allocation: "project" | "company"; project_id: string | null;
  subtotal: number; gst_amount: number; gst_rate: number | null; total: number; amount_applied: number;
  items: { description: string; quantity: number | null; unit_price: number | null; line_total: number; category: string }[];
};

export async function confirmInvoice(invoiceId: string, payload: ConfirmPayload, force: boolean, next: "detail" | "queue") {
  const { supabase } = await requireCompany();
  const { error } = await supabase.rpc("confirm_invoice", { p_invoice_id: invoiceId, p: payload, p_force: force });
  if (error) return { error: errorMessage(error, await getLang()), code: error.message.split(":")[0] };
  revalidatePath("/", "layout");
  if (next === "queue") {
    const { data } = await supabase.from("invoices").select("id").eq("status", "draft").neq("extraction_status", "processing")
      .order("created_at").limit(1).maybeSingle();
    redirect(data ? `/invoices/${data.id}` : "/invoices?saved=1");
  }
  redirect(`/invoices/${invoiceId}?saved=1`);
}

export async function checkDuplicates(invoiceId: string, f: { supplier_name: string; invoice_number: string; invoice_date: string; total: number }) {
  const { supabase } = await requireCompany();
  if (!f.supplier_name && !f.invoice_number) return [];
  const { data } = await supabase.rpc("find_duplicate_invoices", {
    p_invoice_id: invoiceId, p_supplier_name: f.supplier_name || "", p_invoice_number: f.invoice_number || "",
    p_invoice_date: f.invoice_date || null, p_total: f.total || 0,
  });
  return (data ?? []) as { id: string; supplier_name: string; invoice_number: string | null; invoice_date: string | null; total: number; match_type: "exact" | "possible" }[];
}

export async function createManualDraft() {
  const { supabase, company, user } = await requireCompany();
  const { data, error } = await supabase.from("invoices")
    .insert({ company_id: company.id, status: "draft", extraction_status: "manual", created_by: user.id }).select("id").single();
  if (error) throw new Error(error.message);
  redirect(`/invoices/${data.id}`);
}

export async function deleteInvoice(invoiceId: string, _: ActionResult): Promise<ActionResult> {
  const { supabase } = await requireCompany();
  const { data: inv } = await supabase.from("invoices").select("document_id, documents(storage_path)").eq("id", invoiceId).maybeSingle();
  const { error } = await supabase.from("invoices").delete().eq("id", invoiceId);
  if (error) return { error: errorMessage(error, await getLang()) };
  const doc = inv?.documents as unknown as { storage_path: string } | null;
  if (doc?.storage_path) {
    await supabase.storage.from("documents").remove([doc.storage_path]);
    await supabase.from("documents").delete().eq("id", inv!.document_id!);
  }
  revalidatePath("/", "layout");
  redirect("/invoices");
}

export async function reopenInvoice(invoiceId: string, _: ActionResult): Promise<ActionResult> {
  const { supabase } = await requireCompany();
  const { error } = await supabase.rpc("reopen_invoice", { p_invoice_id: invoiceId });
  if (error) return { error: errorMessage(error, await getLang()) };
  revalidatePath("/", "layout");
  return { ok: "Invoice moved back to review." };
}

export async function reallocateInvoice(invoiceId: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const { supabase } = await requireCompany();
  const v = String(fd.get("project_id") ?? "");
  const { error } = await supabase.rpc("reallocate_invoice", { p_invoice_id: invoiceId, p_project_id: v === "company" || !v ? null : v });
  if (error) return { error: errorMessage(error, await getLang()) };
  revalidatePath("/", "layout");
  return { ok: "Allocation updated." };
}
