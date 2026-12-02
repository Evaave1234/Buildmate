"use server";
import { revalidatePath } from "next/cache";
import { requireCompany } from "@/lib/company";
import { errorMessage } from "@/lib/format";
import { getLang } from "@/lib/i18n/server";
import type { ActionResult } from "@/components/ActionForm";
import { verifyGeminiKey } from "@/lib/ai/openai";

export async function saveCompany(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const { supabase, company } = await requireCompany();
  const s = (k: string) => { const v = String(fd.get(k) ?? "").trim(); return v || null; };
  const gst = Number(fd.get("gst_rate"));
  const terms = Number(fd.get("default_payment_terms_days"));
  if (!s("name")) return { error: "Company name is required." };
  if (!Number.isFinite(gst) || gst < 0 || gst > 50) return { error: "GST rate must be a percentage between 0 and 50." };
  const { error } = await supabase.from("companies").update({
    name: s("name"), gst_number: s("gst_number"), address: s("address"), phone: s("phone"), email: s("email"),
    currency: s("currency") ?? "NZD", gst_rate: gst / 100,
    default_payment_terms_days: Number.isFinite(terms) && terms >= 0 ? Math.round(terms) : 20,
  }).eq("id", company.id);
  if (error) return { error: errorMessage(error, await getLang()) };
  revalidatePath("/", "layout");
  return { ok: "Settings saved." };
}

export async function loadSampleData(_: ActionResult): Promise<ActionResult> {
  const { supabase } = await requireCompany();
  const { error } = await supabase.rpc("seed_sample_data");
  if (error) return { error: errorMessage(error, await getLang()) };
  revalidatePath("/", "layout");
  return { ok: "Sample projects, invoices and payments loaded." };
}

export async function resetData(_: ActionResult, fd: FormData): Promise<ActionResult> {
  if (String(fd.get("confirm") ?? "").trim().toUpperCase() !== "RESET") return { error: 'Type RESET to confirm.' };
  const { supabase } = await requireCompany();
  const { error } = await supabase.rpc("reset_company_data");
  if (error) return { error: errorMessage(error, await getLang()) };
  revalidatePath("/", "layout");
  return { ok: "All projects, invoices, payments and suppliers deleted." };
}

export async function saveAIKey(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const key = String(fd.get("gemini_api_key") ?? "").trim();
  if (key.length < 20 || /\s/.test(key)) return { error: "That doesn't look like a Gemini API key. Copy it again from Google AI Studio." };
  const bad = await verifyGeminiKey(key);
  if (bad) return { error: bad };
  const { supabase, company } = await requireCompany();
  const { error } = await supabase.from("company_ai_keys")
    .upsert({ company_id: company.id, gemini_api_key: key, updated_at: new Date().toISOString() });
  if (error) return { error: errorMessage(error, await getLang()) };
  revalidatePath("/", "layout");
  return { ok: "Gemini API key saved. AI features are ready." };
}

export async function removeAIKey(_: ActionResult): Promise<ActionResult> {
  const { supabase, company } = await requireCompany();
  const { error } = await supabase.from("company_ai_keys").delete().eq("company_id", company.id);
  if (error) return { error: errorMessage(error, await getLang()) };
  revalidatePath("/", "layout");
  return { ok: "Gemini API key removed." };
}
