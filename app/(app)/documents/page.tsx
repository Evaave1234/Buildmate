import Link from "next/link";
import { CalendarClock, FileText } from "lucide-react";
import { requireCompany } from "@/lib/company";
import { getI18n } from "@/lib/i18n/server";
import { EmptyState, PageHeader, SectionCard } from "@/components/ui";
import { DocumentUploader } from "@/components/DocumentUploader";
import { DOC_TYPE_LABEL } from "@/lib/constants";
import { todayNZ } from "@/lib/format";

type Row = { id: string; title: string | null; doc_type: string | null; status: string; doc_date: string | null; deadline: string | null;
  summary: string | null; actions: { done: boolean }[]; project_id: string | null; created_at: string; projects: { name: string } | null; error: string | null };

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const { project } = await searchParams;
  const { supabase, company, user } = await requireCompany();
  const { t, d } = await getI18n();
  const { data: projects } = await supabase.from("projects").select("id, name").order("name");
  let q = supabase.from("project_documents").select("id, title, doc_type, status, doc_date, deadline, summary, actions, project_id, created_at, error, projects(name)")
    .order("created_at", { ascending: false }).limit(200);
  if (project === "none") q = q.is("project_id", null);
  else if (project) q = q.eq("project_id", project);
  const { data } = await q;
  const rows = (data ?? []) as unknown as Row[];
  const today = todayNZ();
  const current = (projects ?? []).find((p) => p.id === project);

  return (
    <>
      <PageHeader title={t("Documents")} subtitle={t("Council letters, RFIs, variations and other project paperwork — summarised by AI, and searchable by the AI Assistant.")} />
      <div className="mb-6"><DocumentUploader companyId={company.id} userId={user.id} projectId={current?.id ?? null} /></div>

      <form className="mb-4 flex flex-wrap items-end gap-2">
        <div><label className="label" htmlFor="project">{t("Project")}</label>
          <select id="project" name="project" defaultValue={project ?? ""} className="input sm:w-72">
            <option value="">{t("All documents")}</option>
            <option value="none">{t("Not linked to a project")}</option>
            {(projects ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select></div>
        <button className="btn-secondary">{t("Apply")}</button>
      </form>

      <SectionCard>
        {rows.length === 0 ? <EmptyState title={t("No documents yet")} body={t("Upload a council letter, RFI or variation and the AI will summarise it.")} /> : (
          <ul className="divide-y divide-slate-100">
            {rows.map((r) => {
              const open = (r.actions ?? []).filter((a) => !a.done).length;
              const overdue = r.deadline && r.deadline < today && open > 0;
              return (
                <li key={r.id}>
                  <Link href={`/documents/${r.id}`} className="flex gap-3 px-4 py-3 hover:bg-slate-50">
                    <FileText className="mt-0.5 h-5 w-5 shrink-0 text-ink-faint" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-medium">{r.title ?? t("Untitled")}</p>
                        {r.doc_type && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-ink-soft">{t(DOC_TYPE_LABEL[r.doc_type] ?? r.doc_type)}</span>}
                        {r.status === "processing" && <span className="text-xs text-sky-700">{t("AI is reading and summarising…")}</span>}
                        {r.status === "failed" && <span className="text-xs text-red-700">{t("AI reading failed")}</span>}
                      </div>
                      {r.summary && <p className="mt-0.5 line-clamp-2 text-sm text-ink-soft">{r.summary}</p>}
                      <p className="mt-1 text-xs text-ink-faint">{[r.projects?.name ?? t("Not linked to a project"), r.doc_date && d(r.doc_date), open > 0 && t("{n} open action(s)", { n: open })].filter(Boolean).join(" · ")}</p>
                    </div>
                    {r.deadline && (
                      <span className={`flex h-fit items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${overdue ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"}`}>
                        <CalendarClock className="h-3.5 w-3.5" />{d(r.deadline)}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>
    </>
  );
}
