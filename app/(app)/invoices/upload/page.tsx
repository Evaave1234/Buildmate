import { requireCompany } from "@/lib/company";
import { aiConfigured } from "@/lib/ai/openai";
import { getI18n } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui";
import { InvoiceUploader } from "@/components/InvoiceUploader";
import { createManualDraft } from "../actions";

export default async function UploadPage({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const { project } = await searchParams;
  const { supabase, company, user } = await requireCompany();
  const { t } = await getI18n();
  const { data: p } = project ? await supabase.from("projects").select("id, name").eq("id", project).maybeSingle() : { data: null };
  const aiReady = await aiConfigured();
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={t("Upload invoices")} subtitle={t("The AI reads supplier, amounts, GST and line items. You check everything before it's saved.")} />
      {!aiReady && <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{t("AI reading isn't set up — add your own free Google Gemini API key in Settings → AI. Uploads will be saved and you can enter details manually.")}</p>}
      <InvoiceUploader companyId={company.id} userId={user.id} hintProjectId={p?.id ?? null} hintProjectName={p?.name ?? null} />
      <form action={createManualDraft} className="mt-8 text-center">
        <button className="text-sm font-medium text-ink-soft underline-offset-2 hover:text-ink hover:underline">{t("No document? Enter an invoice manually")}</button>
      </form>
    </div>
  );
}
