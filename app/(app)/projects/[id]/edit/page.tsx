import { notFound } from "next/navigation";
import { requireCompany } from "@/lib/company";
import { getI18n } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui";
import { ProjectForm } from "@/components/ProjectForm";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { deleteProject, updateProject } from "../../actions";
import type { ProjectFin } from "@/lib/types";

export default async function EditProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireCompany();
  const { t } = await getI18n();
  const { data: project } = await supabase.from("projects").select("*").eq("id", id).maybeSingle<ProjectFin>();
  if (!project) notFound();
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={`${t("Edit")} ${project.name}`} />
      <ProjectForm action={updateProject.bind(null, id)} project={project} submitLabel="Save changes" />
      <ActionForm action={deleteProject.bind(null, id)} className="mt-6 flex flex-col items-end">
        <SubmitButton className="btn-danger" pendingText={t("Deleting…")} confirm={t("Delete this project? This can't be undone.")}>{t("Delete project")}</SubmitButton>
      </ActionForm>
    </div>
  );
}
