import { requireCompany } from "@/lib/company";
import { aiLabel, companyAISettings } from "@/lib/ai/openai";
import { getI18n } from "@/lib/i18n/server";
import { PageHeader, SectionCard } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { loadSampleData, removeAIKey, resetData, saveAISettings, saveCompany } from "./actions";

export default async function SettingsPage() {
  const { company, user } = await requireCompany();
  const { t } = await getI18n();
  const [ai, label] = await Promise.all([companyAISettings(), aiLabel()]);
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title={t("Settings")} subtitle={user.isDemo ? t("Demo account — sample data") : `${t("Signed in as")} ${user.email}`} />

      <SectionCard title={t("Company")} bodyClassName="p-5">
        <ActionForm action={saveCompany} className="grid gap-4 sm:grid-cols-2">
          <F label={t("Company name")} name="name" v={company.name} className="sm:col-span-2" />
          <F label={t("GST number")} name="gst_number" v={company.gst_number} />
          <F label={t("Phone")} name="phone" v={company.phone} />
          <F label={t("Email")} name="email" v={company.email} />
          <F label={t("Address")} name="address" v={company.address} />
          <div><label className="label" htmlFor="currency">{t("Currency")}</label>
            <select id="currency" name="currency" className="input" defaultValue={company.currency}><option value="NZD">{t("NZD — New Zealand dollar")}</option></select></div>
          <F label={t("GST rate (%)")} name="gst_rate" v={String(Number(company.gst_rate) * 100)} type="number" step="0.01" />
          <F label={t("Default payment terms (days)")} name="default_payment_terms_days" v={String(company.default_payment_terms_days)} type="number" />
          <div className="flex items-end justify-end sm:col-span-2"><SubmitButton>{t("Save settings")}</SubmitButton></div>
        </ActionForm>
      </SectionCard>

      <SectionCard title={t("AI")} bodyClassName="p-5 text-sm space-y-4">
        <p>{t("Invoice reading & assistant:")} {label
          ? <span className="font-semibold text-emerald-700">{t("connected")} ({label})</span>
          : <span className="font-semibold text-red-700">{t("not set up — choose an AI service and add its API key below")}</span>}</p>
        <p className="text-ink-soft">{t("AI features use your own API key, so usage is billed to your own account — never to BuildMate.")}</p>
        <ActionForm action={saveAISettings} className="space-y-4" resetOnSuccess>
          <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="label">{t("AI service")}</legend>
            <ProviderOption value="gemini" checked={ai.provider === "gemini"} title={t("Google Gemini — free")}
              note={t("Free tier, no card needed. Can be slower and has daily limits.")} />
            <ProviderOption value="openai" checked={ai.provider === "openai"} title={t("OpenAI — paid, faster")}
              note={t("You buy credit on your OpenAI account. Usually faster, with higher limits.")} />
          </fieldset>
          <KeyInput name="gemini_api_key" label={t("Gemini API key")} saved={ai.geminiKey} placeholder="AIza..."
            help={<>{t("Free at")} <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="underline">aistudio.google.com/apikey</a></>}
            savedText={t("Saved")} replaceText={t("paste a new key to replace it")} />
          <KeyInput name="openai_api_key" label={t("OpenAI API key")} saved={ai.openaiKey} placeholder="sk-..."
            help={<>{t("Create one and add credit at")} <a href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer" className="underline">platform.openai.com/api-keys</a></>}
            savedText={t("Saved")} replaceText={t("paste a new key to replace it")} />
          <div className="flex justify-end"><SubmitButton pendingText={t("Checking…")}>{t("Save AI settings")}</SubmitButton></div>
        </ActionForm>
        {(ai.geminiKey || ai.openaiKey) && (
          <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
            {ai.geminiKey && <ActionForm action={removeAIKey}><input type="hidden" name="which" value="gemini" />
              <SubmitButton className="btn-secondary" pendingText={t("Removing…")}>{t("Remove Gemini key")}</SubmitButton></ActionForm>}
            {ai.openaiKey && <ActionForm action={removeAIKey}><input type="hidden" name="which" value="openai" />
              <SubmitButton className="btn-secondary" pendingText={t("Removing…")}>{t("Remove OpenAI key")}</SubmitButton></ActionForm>}
          </div>
        )}
        <p className="text-ink-soft">{t("AI results are always shown for review first. Nothing is added to your financial records until you confirm it.")}</p>
      </SectionCard>

      <SectionCard title={t("Sample data")} bodyClassName="p-5 space-y-5">
        <ActionForm action={loadSampleData}>
          <p className="mb-3 text-sm text-ink-soft">{t("Load five Auckland residential projects with invoices, payments and progress updates. Only works when you have no projects.")}</p>
          <SubmitButton className="btn-secondary" pendingText={t("Loading…")}>{t("Load sample data")}</SubmitButton>
        </ActionForm>
        <ActionForm action={resetData} className="border-t border-slate-100 pt-5">
          <p className="mb-3 text-sm text-ink-soft">{t("Delete all projects, invoices, payments, progress updates and suppliers for {company}. Type RESET to confirm.", { company: company.name })}</p>
          <div className="flex gap-2">
            <input name="confirm" className="input max-w-[10rem]" placeholder={t("RESET")} />
            <SubmitButton className="btn-danger" pendingText={t("Deleting…")}>{t("Reset all data")}</SubmitButton>
          </div>
        </ActionForm>
      </SectionCard>
    </div>
  );
}

function F({ label, name, v, className, ...rest }: { label: string; name: string; v: string | null; className?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className={className}>
      <label className="label" htmlFor={name}>{label}</label>
      <input id={name} name={name} defaultValue={v ?? ""} className="input" {...rest} />
    </div>
  );
}

function ProviderOption({ value, checked, title, note }: { value: string; checked: boolean; title: string; note: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 p-3 has-[:checked]:border-brand has-[:checked]:bg-brand/5">
      <input type="radio" name="provider" value={value} defaultChecked={checked} className="mt-1" />
      <span><span className="block font-semibold">{title}</span><span className="block text-xs text-ink-soft">{note}</span></span>
    </label>
  );
}

function KeyInput({ name, label, saved, placeholder, help, savedText, replaceText }: {
  name: string; label: string; saved: string | null; placeholder: string; help: React.ReactNode; savedText: string; replaceText: string;
}) {
  return (
    <div>
      <label className="label" htmlFor={name}>{label}</label>
      <input id={name} name={name} type="password" autoComplete="off" className="input"
        placeholder={saved ? `${savedText} ••••${saved.slice(-4)} — ${replaceText}` : placeholder} />
      <p className="mt-1 text-xs text-ink-soft">{help}</p>
    </div>
  );
}
