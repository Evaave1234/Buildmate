"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireCompany } from "@/lib/company";
import { errorMessage } from "@/lib/format";
import { getLang } from "@/lib/i18n/server";
import type { ActionResult } from "@/components/ActionForm";

type Action = { text: string; due_date: string | null; who: string | null; done: boolean };

export async function toggleDocAction(docId: string, index: number, done: boolean) {
  const { supabase } = await requireCompany();
  const { data } = await supabase.from("project_documents").select("actions").eq("id", docId).maybeSingle();
  if (!data) return { error: "Document not found" };
  const actions = ((data.actions ?? []) as Action[]).map((a, i) => (i === index ? { ...a, done } : a));
  const { error } = await supabase.from("project_documents").update({ actions }).eq("id", docId);
  if (error) return { error: error.message };
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function setDocProject(docId: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const { supabase } = await requireCompany();
  const v = String(fd.get("project_id") ?? "");
  const { error } = await supabase.from("project_documents").update({ project_id: v || null }).eq("id", docId);
  if (error) return { error: errorMessage(error, await getLang()) };
  revalidatePath("/", "layout");
  return { ok: "Saved." };
}

export async function saveDocNotes(docId: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const { supabase } = await requireCompany();
  const { error } = await supabase.from("project_documents").update({ notes: String(fd.get("notes") ?? "") || null }).eq("id", docId);
  if (error) return { error: errorMessage(error, await getLang()) };
  revalidatePath("/", "layout");
  return { ok: "Saved." };
}

export async function deleteProjectDocument(docId: string, _: ActionResult): Promise<ActionResult> {
  const { supabase } = await requireCompany();
  const { data } = await supabase.from("project_documents").select("document_id, documents(storage_path)").eq("id", docId).maybeSingle();
  const { error } = await supabase.from("project_documents").delete().eq("id", docId);
  if (error) return { error: errorMessage(error, await getLang()) };
  const file = data?.documents as unknown as { storage_path: string } | null;
  if (file?.storage_path) {
    await supabase.storage.from("documents").remove([file.storage_path]);
    await supabase.from("documents").delete().eq("id", data!.document_id!);
  }
  revalidatePath("/", "layout");
  redirect("/documents");
}

/** An upload that turned out not to be an invoice: move it to Documents (keeps the file). */
export async function convertInvoiceToDocument(invoiceId: string) {
  const { supabase, company, user } = await requireCompany();
  const { data: inv } = await supabase.from("invoices").select("document_id, project_id, status").eq("id", invoiceId).maybeSingle();
  if (!inv || inv.status !== "draft" || !inv.document_id) return { error: "Only uploaded drafts can be moved." };
  const { data: doc, error } = await supabase.from("project_documents")
    .insert({ company_id: company.id, document_id: inv.document_id, project_id: inv.project_id, status: "processing", created_by: user.id })
    .select("id").single();
  if (error) return { error: error.message };
  await supabase.from("invoices").delete().eq("id", invoiceId);
  revalidatePath("/", "layout");
  return { id: doc.id as string };
}
