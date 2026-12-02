import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { analyzeDocument } from "@/lib/ai/document";
import { AIConfigError } from "@/lib/ai/openai";
import { getLang } from "@/lib/i18n/server";
import type { ProjectRef } from "@/lib/invoice/normalize";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Read a project document with AI: summary, actions, deadline, cost impact and full text. */
export async function POST(req: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { id, hintProjectId } = (await req.json()) as { id?: string; hintProjectId?: string | null };
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  const { data: row } = await supabase.from("project_documents")
    .select("id, project_id, documents(storage_path, mime_type, file_name)").eq("id", id).maybeSingle();
  if (!row) return NextResponse.json({ error: "Document not found" }, { status: 404 });
  const file = row.documents as unknown as { storage_path: string; mime_type: string; file_name: string } | null;
  if (!file) return NextResponse.json({ error: "No file attached to this document." }, { status: 400 });

  await supabase.from("project_documents").update({ status: "processing", error: null }).eq("id", id);
  try {
    const lang = await getLang();
    const [{ data: blob, error: dlErr }, { data: projects }] = await Promise.all([
      supabase.storage.from("documents").download(file.storage_path),
      supabase.from("projects").select("id, name, reference, address, client_name").order("name"),
    ]);
    if (dlErr || !blob) throw new Error("Could not read the uploaded file: " + (dlErr?.message ?? "missing"));
    const a = await analyzeDocument(
      { data: Buffer.from(await blob.arrayBuffer()), mimeType: file.mime_type, fileName: file.file_name },
      (projects ?? []) as ProjectRef[], lang, hintProjectId ?? row.project_id,
    );
    const { error } = await supabase.from("project_documents").update({
      status: "done", doc_type: a.doc_type, title: a.title, from_party: a.from_party, to_party: a.to_party,
      doc_date: a.doc_date, references_text: a.references_text, site_address: a.site_address, summary: a.summary,
      key_points: a.key_points, actions: a.actions, deadline: a.deadline, cost_impact: a.cost_impact,
      cost_note: a.cost_note, time_impact: a.time_impact, full_text: a.full_text, language: lang,
      project_id: row.project_id ?? a.project_id, ai_data: { project_reason: a.project_reason, raw: a.raw },
    }).eq("id", id);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await supabase.from("project_documents").update({ status: "failed", error: message }).eq("id", id);
    return NextResponse.json({ error: message }, { status: e instanceof AIConfigError ? 503 : 500 });
  }
}
