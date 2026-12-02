import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarClock, ExternalLink, Loader2, Sparkles } from "lucide-react";
import { requireCompany } from "@/lib/company";
import { getI18n } from "@/lib/i18n/server";
import { translateMessage } from "@/lib/i18n/messages";
import { PageHeader, SectionCard } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { DocActionList } from "@/components/DocActionList";
import { DocReread } from "@/components/DocReread";
import { DOC_TYPE_LABEL } from "@/lib/constants";
import { money, todayNZ } from "@/lib/format";
import { deleteProjectDocument, saveDocNotes, setDocProject } from "../actions";

type Doc = {
  id: string; status: string; error: string | null; doc_type: string | null; title: string | null; from_party: string | null; to_party: string | null;
  doc_date: string | null; references_text: string | null; site_address: string | null; summary: string | null; key_points: string[];
  actions: { text: string; due_date: string | null; who: string | null; done: boolean }[]; deadline: string | null; cost_impact: number | null;
  cost_note: string | null; time_impact: string | null; full_text: string | null; notes: string | null; project_id: string | null;
  document_id: string | null; ai_data: { project_reason?: string } | null; created_at: string;
};

export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireCompany();
  const { t, d, lang } = await getI18n();
  const { data: doc } = await supabase.from("project_documents").select("*").eq("id", id).maybeSingle<Doc>();
  if (!doc) notFound();
  const [{ data: projects }, { data: file }] = await Promise.all([
    supabase.from("projects").select("id, name").order("name"),
    doc.document_id ? supabase.from("documents").select("storage_path, mime_type, file_name").eq("id", doc.document_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const signed = file ? (await supabase.storage.from("documents").createSignedUrl(file.storage_path, 3600)).data?.signedUrl : null;
  const project = (projects ?? []).find((p) => p.id === doc.project_id);
  const open = (doc.actions ?? []).filter((a) => !a.done).length;
  const overdue = doc.deadline && doc.deadline < todayNZ() && open > 0;

  if (doc.status === "processing") {
    return (
      <div className="card flex flex-col items-center gap-3 px-6 py-16 text-center">
        <Loader2 className="h-8 w-8 animate-spin text-brand" />
        <p className="font-semibold">{t("AI is reading and summarising…")}</p>
        <p className="text-sm text-ink-soft">{t("Longer documents can take up to a minute.")}</p>
        <DocReread id={id} processing label="Try again" />
      </div>
    );
  }

  return (
    <>
      <PageHeader title={doc.title ?? file?.file_name ?? t("Document")}
        subtitle={<span className="flex flex-wrap items-center gap-2">
          {doc.doc_type && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-semibold">{t(DOC_TYPE_LABEL[doc.doc_type] ?? doc.doc_type)}</span>}
          {project ? <Link href={`/projects/${project.id}`} className="font-medium text-brand-dark hover:underline">{project.name}</Link> : <span>{t("Not linked to a project")}</span>}
          {doc.doc_date && <span>· {d(doc.doc_date)}</span>}
        </span>}
        actions={signed ? <a href={signed} target="_blank" rel="noreferrer" className="btn-secondary"><ExternalLink className="h-4 w-4" />{t("View original document")}</a> : undefined} />

      {doc.status === "failed" && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <p className="font-semibold">{t("The AI couldn't read this document.")}</p><p>{doc.error}</p>
          <div className="mt-2"><DocReread id={id} /></div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {doc.summary && (
            <SectionCard title={t("Summary")} bodyClassName="p-4">
              <p className="flex gap-2 text-sm leading-relaxed"><Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-brand" />{doc.summary}</p>
              <p className="mt-3 text-xs text-ink-faint">{t("Written by AI from the document — check the original for anything important.")}</p>
            </SectionCard>
          )}
          {(doc.key_points ?? []).length > 0 && (
            <SectionCard title={t("Key points")} bodyClassName="p-4">
              <ul className="list-disc space-y-1.5 pl-5 text-sm">{doc.key_points.map((k, i) => <li key={i}>{k}</li>)}</ul>
            </SectionCard>
          )}
          <SectionCard title={`${t("Actions")}${open ? ` · ${t("{n} open action(s)", { n: open })}` : ""}`}>
            <DocActionList docId={id} actions={doc.actions ?? []} />
          </SectionCard>
          {doc.full_text && (
            <SectionCard title={t("Full text")} bodyClassName="p-4">
              <details>
                <summary className="cursor-pointer text-sm font-medium text-brand-dark">{t("Show the document text the AI read")}</summary>
                <pre className="mt-3 max-h-[28rem] overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3 font-sans text-xs leading-relaxed text-ink-soft">{doc.full_text}</pre>
              </details>
            </SectionCard>
          )}
        </div>

        <div className="space-y-6">
          {(doc.deadline || doc.cost_impact != null || doc.cost_note || doc.time_impact) && (
            <SectionCard title={t("Deadline & impact")} bodyClassName="p-4 space-y-3 text-sm">
              {doc.deadline && (
                <div className={`flex items-center gap-2 rounded-lg px-3 py-2 font-medium ${overdue ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"}`}>
                  <CalendarClock className="h-4 w-4" />{t("Respond by")} {d(doc.deadline)}{overdue ? ` · ${t("Overdue")}` : ""}
                </div>
              )}
              {doc.cost_impact != null && <p><span className="text-ink-soft">{t("Cost impact")}:</span> <b>{money(doc.cost_impact)}</b></p>}
              {doc.cost_note && <p className="text-ink-soft">{doc.cost_note}</p>}
              {doc.time_impact && <p><span className="text-ink-soft">{t("Time impact")}:</span> {doc.time_impact}</p>}
            </SectionCard>
          )}
          <SectionCard title={t("Details")} bodyClassName="p-4">
            <dl className="space-y-2 text-sm">
              {([["From", doc.from_party], ["To", doc.to_party], ["Reference", doc.references_text], ["Site address", doc.site_address]] as [string, string | null][])
                .filter(([, v]) => v).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3"><dt className="text-ink-soft">{t(k)}</dt><dd className="text-right">{v}</dd></div>
                ))}
            </dl>
          </SectionCard>
          <SectionCard title={t("Project")} bodyClassName="p-4">
            {doc.ai_data?.project_reason && <p className="mb-2 text-xs text-ink-faint">{translateMessage(lang, doc.ai_data.project_reason)}</p>}
            <ActionForm action={setDocProject.bind(null, id)}>
              <select name="project_id" defaultValue={doc.project_id ?? ""} className="input">
                <option value="">{t("Not linked to a project")}</option>
                {(projects ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <div className="mt-2 flex justify-end"><SubmitButton className="btn-secondary">{t("Update")}</SubmitButton></div>
            </ActionForm>
          </SectionCard>
          <SectionCard title={t("My notes")} bodyClassName="p-4">
            <ActionForm action={saveDocNotes.bind(null, id)}>
              <textarea name="notes" rows={3} defaultValue={doc.notes ?? ""} className="input" placeholder={t("e.g. Sent to engineer 2 Dec")} />
              <div className="mt-2 flex justify-end"><SubmitButton className="btn-secondary">{t("Save")}</SubmitButton></div>
            </ActionForm>
          </SectionCard>
          <div className="flex flex-wrap items-start justify-between gap-2">
            {doc.status === "done" && <DocReread id={id} />}
            <ActionForm action={deleteProjectDocument.bind(null, id)}>
              <SubmitButton className="btn-danger" pendingText="Deleting…" confirm={t("Delete this document and its file?")}>{t("Delete")}</SubmitButton>
            </ActionForm>
          </div>
        </div>
      </div>
    </>
  );
}
