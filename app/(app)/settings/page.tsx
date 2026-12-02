import { requireCompany } from "@/lib/company";
import { aiConfigured, aiLabel } from "@/lib/ai/openai";
import { getI18n } from "@/lib/i18n/server";
import { PageHeader, SectionCard } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { loadSampleData, resetData, saveCompany } from "./actions";

export default async function SettingsPage() {
  const { company, user } = await requireCompany();
  const { t } = await getI18n();
  const aiReady = aiConfigured();
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title={t("Settings")} subtitle={`${t("Signed in as")} ${user.email}`} />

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

      <SectionCard title={t("AI")} bodyClassName="p-5 text-sm">
        <p>{t("Invoice reading & assistant:")} {aiReady
          ? <span className="font-semibold text-emerald-700">{t("connected")} ({aiLabel()})</span>
          : <span className="font-semibold text-red-700">{t("not configured — add GEMINI_API_KEY (free) or OPENAI_API_KEY to .env.local")}</span>}</p>
        <p className="mt-2 text-ink-soft">{t("AI results are always shown for review first. Nothing is added to your financial records until you confirm it.")}</p>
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
