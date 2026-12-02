"use server";
import { revalidatePath } from "next/cache";
import { requireCompany } from "@/lib/company";
import { errorMessage } from "@/lib/format";
import { getLang } from "@/lib/i18n/server";
import type { ActionResult } from "@/components/ActionForm";

export async function recordPayment(invoiceId: string, _: ActionResult, fd: FormData): Promise<ActionResult> {
  const { supabase, company, user } = await requireCompany();
  const amount = Number(String(fd.get("amount") ?? "").replace(/[$,\s]/g, ""));
  const payment_date = String(fd.get("payment_date") ?? "");
  if (!Number.isFinite(amount) || amount <= 0) return { error: "Enter a payment amount greater than zero." };
  if (!payment_date) return { error: "Enter the payment date." };
  const { error } = await supabase.from("payments").insert({
    company_id: company.id, invoice_id: invoiceId, amount: Math.round(amount * 100) / 100, payment_date,
    method: String(fd.get("method") ?? "") || null, reference: String(fd.get("reference") ?? "") || null,
    note: String(fd.get("note") ?? "") || null, created_by: user.id,
  });
  if (error) return { error: errorMessage(error, await getLang()) };
  revalidatePath("/", "layout");
  return { ok: "Payment recorded." };
}

export async function deletePayment(paymentId: string, _: ActionResult): Promise<ActionResult> {
  const { supabase } = await requireCompany();
  const { error } = await supabase.from("payments").delete().eq("id", paymentId);
  if (error) return { error: errorMessage(error, await getLang()) };
  revalidatePath("/", "layout");
  return { ok: "Payment removed." };
}
