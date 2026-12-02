"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { FileUp, Loader2, CheckCircle2, AlertCircle, FileText, Camera } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useI18n } from "./I18nProvider";

type Item = { key: string; name: string; status: "uploading" | "reading" | "done" | "failed"; id?: string; error?: string };

async function prepare(file: File): Promise<{ blob: Blob; ext: string; type: string }> {
  if (file.type === "application/pdf") return { blob: file, ext: "pdf", type: file.type };
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 2200 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("encode"))), "image/jpeg", 0.85));
    return { blob, ext: "jpg", type: "image/jpeg" };
  } catch {
    throw new Error("This photo format can't be read. Use JPG/PNG or take the photo with the camera button.");
  }
}

export function DocumentUploader({ companyId, userId, projectId }: { companyId: string; userId: string; projectId?: string | null }) {
  const router = useRouter();
  const { t } = useI18n();
  const [items, setItems] = useState<Item[]>([]);
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const update = (key: string, p: Partial<Item>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)));

  async function one(file: File, key: string) {
    const sb = createClient();
    try {
      if (!file.type.startsWith("image/") && file.type !== "application/pdf") throw new Error(t("Only PDF or image files are supported."));
      if (file.size > 20 * 1024 * 1024) throw new Error(t("PDF is larger than {n} MB.", { n: 20 }));
      const { blob, ext, type } = await prepare(file);
      const path = `${companyId}/${crypto.randomUUID()}.${ext}`;
      const up = await sb.storage.from("documents").upload(path, blob, { contentType: type });
      if (up.error) throw new Error(t("Upload failed:") + " " + up.error.message);
      const { data: d, error: e1 } = await sb.from("documents")
        .insert({ company_id: companyId, storage_path: path, file_name: file.name || `photo.${ext}`, mime_type: type, size_bytes: blob.size, uploaded_by: userId })
        .select("id").single();
      if (e1) throw e1;
      const { data: pd, error: e2 } = await sb.from("project_documents")
        .insert({ company_id: companyId, document_id: d.id, project_id: projectId ?? null, status: "processing", created_by: userId, title: file.name })
        .select("id").single();
      if (e2) throw e2;
      update(key, { status: "reading", id: pd.id });
      const res = await fetch("/api/documents/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: pd.id, hintProjectId: projectId ?? null }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { update(key, { status: "failed", error: t(j.error ?? "AI could not read this document") }); return pd.id as string; }
      update(key, { status: "done" });
      return pd.id as string;
    } catch (e) {
      update(key, { status: "failed", error: t(e instanceof Error ? e.message : String(e)) });
      return null;
    }
  }

  async function handle(list: FileList | null) {
    if (!list?.length) return;
    const files = Array.from(list);
    const its = files.map((f) => ({ key: crypto.randomUUID(), name: f.name || t("Photo"), status: "uploading" as const }));
    setItems((xs) => [...its, ...xs]);
    const ids: (string | null)[] = [];
    for (let i = 0; i < files.length; i++) ids.push(await one(files[i], its[i].key));
    if (files.length === 1 && ids[0]) router.push(`/documents/${ids[0]}`);
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:hidden">
        <button onClick={() => camRef.current?.click()} className="btn-primary py-3"><Camera className="h-5 w-5" />{t("Take a photo of a document")}</button>
        <button onClick={() => fileRef.current?.click()} className="btn-secondary py-3"><FileUp className="h-5 w-5" />{t("Choose PDF or photos")}</button>
      </div>
      <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); handle(e.dataTransfer.files); }}
        onClick={() => fileRef.current?.click()}
        className={`hidden cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition sm:flex ${drag ? "border-brand bg-brand-soft" : "border-slate-300 bg-white hover:border-brand/60"}`}>
        <FileUp className="h-8 w-8 text-brand" />
        <p className="mt-2 font-semibold">{t("Drop project documents here, or click to choose")}</p>
        <p className="mt-1 text-sm text-ink-soft">{t("Council letters & RFIs, variations, engineer letters, site instructions, reports…")}</p>
      </div>
      <input ref={fileRef} type="file" accept="application/pdf,image/*" multiple hidden onChange={(e) => { handle(e.target.files); e.target.value = ""; }} />
      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { handle(e.target.files); e.target.value = ""; }} />
      {items.length > 0 && (
        <div className="card divide-y divide-slate-100">
          {items.map((it) => (
            <div key={it.key} className="flex items-center gap-3 px-4 py-3">
              <FileText className="h-5 w-5 shrink-0 text-ink-faint" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{it.name}</p>
                <p className={`text-xs ${it.status === "failed" ? "text-red-700" : "text-ink-soft"}`}>
                  {{ uploading: t("Uploading…"), reading: t("AI is reading and summarising…"), done: t("Done"), failed: it.error }[it.status]}
                </p>
              </div>
              {(it.status === "uploading" || it.status === "reading") && <Loader2 className="h-5 w-5 animate-spin text-brand" />}
              {it.status === "done" && <CheckCircle2 className="h-5 w-5 text-emerald-600" />}
              {it.status === "failed" && <AlertCircle className="h-5 w-5 text-red-600" />}
              {it.id && it.status !== "uploading" && it.status !== "reading" && <Link href={`/documents/${it.id}`} className="btn-secondary px-3 py-1 text-xs">{t("Open")}</Link>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
