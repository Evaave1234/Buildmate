import { getI18n } from "@/lib/i18n/server";
import { LangSwitch } from "@/components/LangSwitch";

export default async function SetupPage() {
  const { t } = await getI18n();
  return (
    <div className="mx-auto max-w-xl px-6 py-16">
      <div className="mb-6 flex justify-end"><LangSwitch /></div>
      <h1 className="text-2xl font-bold">{t("BuildMate needs configuring")}</h1>
      <p className="mt-2 text-ink-soft">{t("Add your Supabase and OpenAI keys to")} <code>{t(".env.local")}</code>{t(", then restart the app:")}</p>
      <pre className="mt-4 overflow-x-auto rounded-lg bg-navy p-4 text-sm text-slate-100">{`NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
GEMINI_API_KEY=...   (free — or OPENAI_API_KEY=sk-...)`}</pre>
      <p className="mt-4 text-sm text-ink-soft">{t("See README.md for the full setup steps.")}</p>
    </div>
  );
}
