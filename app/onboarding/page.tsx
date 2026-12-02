import { redirect } from "next/navigation";
import { HardHat } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getI18n } from "@/lib/i18n/server";
import { LangSwitch } from "@/components/LangSwitch";
import { verifyGeminiKey } from "@/lib/ai/openai";

async function createCompany(formData: FormData) {
  "use server";
  const supabase = await createClient();
  const { data: companyId, error } = await supabase.rpc("create_company", {
    p_name: String(formData.get("name") ?? ""),
    p_gst_number: String(formData.get("gst") ?? ""),
  });
  if (error) throw new Error(error.message);
  if (formData.get("sample") === "on") await supabase.rpc("seed_sample_data");
  // Each account uses its own Gemini key. Save it if it works; otherwise send them to Settings to add one.
  const key = String(formData.get("gemini_api_key") ?? "").trim();
  let keySaved = false;
  if (key && !(await verifyGeminiKey(key))) {
    const { error: keyError } = await supabase.from("company_ai_keys").upsert({ company_id: companyId, gemini_api_key: key });
    keySaved = !keyError;
  }
  redirect(keySaved ? "/" : "/settings");
}

export default async function OnboardingPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: company } = await supabase.from("companies").select("id").limit(1).maybeSingle();
  if (company) redirect("/");
  const { t } = await getI18n();

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-navy px-4">
      <div className="absolute right-4 top-4"><LangSwitch dark /></div>
      <form action={createCompany} className="card w-full max-w-md space-y-4 p-6">
        <div className="flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand"><HardHat className="h-5 w-5 text-white" /></div>
          <h1 className="text-lg font-bold">{t("Set up your business")}</h1>
        </div>
        <div><label className="label" htmlFor="name">{t("Company name")}</label>
          <input id="name" name="name" required className="input" placeholder={t("e.g. Kiwi Build Ltd")} /></div>
        <div><label className="label" htmlFor="gst">{t("GST number (optional)")}</label>
          <input id="gst" name="gst" className="input" placeholder="123-456-789" /></div>
        <div><label className="label" htmlFor="gemini_api_key">{t("Your Google Gemini API key (for AI features)")}</label>
          <input id="gemini_api_key" name="gemini_api_key" type="password" autoComplete="off" className="input" placeholder="AIza..." />
          <p className="mt-1 text-xs text-ink-soft">{t("Free at")} <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="underline">aistudio.google.com/apikey</a>. {t("AI usage goes on your own Google account. You can add or change it later in Settings.")}</p></div>
        <label className="flex items-start gap-2 text-sm text-ink-soft">
          <input type="checkbox" name="sample" className="mt-0.5" />
          {t("Load sample projects and invoices so I can explore (you can reset this later in Settings)")}
        </label>
        <button className="btn-primary w-full">{t("Continue")}</button>
      </form>
    </div>
  );
}
