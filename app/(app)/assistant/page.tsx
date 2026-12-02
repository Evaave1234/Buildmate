import { requireCompany } from "@/lib/company";
import { aiConfigured } from "@/lib/ai/openai";
import { getI18n } from "@/lib/i18n/server";
import { Assistant } from "@/components/Assistant";

export default async function AssistantPage() {
  await requireCompany();
  const { t } = await getI18n();
  return (
    <>
      <div className="mb-4">
        <h1 className="text-2xl font-bold tracking-tight">{t("AI Assistant")}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t("Every answer is looked up from your database — the assistant never makes figures up.")}</p>
      </div>
      <Assistant aiReady={await aiConfigured()} />
    </>
  );
}
