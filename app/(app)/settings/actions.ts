"use server";
import { revalidatePath } from "next/cache";
import { requireCompany } from "@/lib/company";
import { errorMessage } from "@/lib/format";
import { getLang } from "@/lib/i18n/server";
import type { ActionResult } from "@/components/ActionForm";
import { companyAISettings, verifyGeminiKey, verifyOpenAIKey } from "@/lib/ai/openai";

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

export async function saveAISettings(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const provider = fd.get("provider") === "openai" ? "openai" : "gemini";
  const gemini = String(fd.get("gemini_api_key") ?? "").trim();
  const openai = String(fd.get("openai_api_key") ?? "").trim();
  const looksBad = (k: string) => k.length < 20 || /\s/.test(k);
  if (gemini && looksBad(gemini)) return { error: "That doesn't look like a Gemini API key. Copy it again from Google AI Studio." };
  if (openai && looksBad(openai)) return { error: "That doesn't look like an OpenAI API key. Copy it again from platform.openai.com/api-keys." };

  const saved = await companyAISettings();
  if (provider === "gemini" && !gemini && !saved.geminiKey) return { error: "Add a Gemini API key to use Google Gemini." };
  if (provider === "openai" && !openai && !saved.openaiKey) return { error: "Add an OpenAI API key to use OpenAI." };

  const [badGemini, badOpenAI] = await Promise.all([gemini ? verifyGeminiKey(gemini) : null, openai ? verifyOpenAIKey(openai) : null]);
  if (badGemini) return { error: badGemini };
  if (badOpenAI) return { error: badOpenAI };

  const { supabase, company } = await requireCompany();
  const { error } = await supabase.from("company_ai_keys").upsert({
    company_id: company.id, provider, updated_at: new Date().toISOString(),
    ...(gemini ? { gemini_api_key: gemini } : {}),
    ...(openai ? { openai_api_key: openai } : {}),
  });
  if (error) return { error: errorMessage(error, await getLang()) };
  revalidatePath("/", "layout");
  return { ok: provider === "openai" ? "Saved. AI features now use OpenAI with your key." : "Saved. AI features now use Google Gemini with your key." };
}

export async function removeAIKey(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const which = fd.get("which") === "openai" ? "openai" : "gemini";
  const { supabase, company } = await requireCompany();
  const saved = await companyAISettings();
  // Removing the OpenAI key while it's in use: switch back to free Gemini (never the other way,
  // so removing the Gemini key can't silently start paid OpenAI usage).
  const provider = which === "openai" && saved.provider === "openai" ? "gemini" : saved.provider;
  const { error } = await supabase.from("company_ai_keys")
    .update({ [which === "openai" ? "openai_api_key" : "gemini_api_key"]: null, provider, updated_at: new Date().toISOString() })
    .eq("company_id", company.id);
  if (error) return { error: errorMessage(error, await getLang()) };
  revalidatePath("/", "layout");
  return { ok: which === "openai" ? "OpenAI API key removed." : "Gemini API key removed." };
}
