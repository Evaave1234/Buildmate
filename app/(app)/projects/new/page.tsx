import { PageHeader } from "@/components/ui";
import { ProjectForm } from "@/components/ProjectForm";
import { createProject } from "../actions";
import { getI18n } from "@/lib/i18n/server";

export default async function NewProjectPage() {
  const { t } = await getI18n();
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={t("New project")} subtitle={t("Set up the project and its budget. You can change any of this later.")} />
      <ProjectForm action={createProject} submitLabel="Create project" />
    </div>
  );
}
