"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Camera, CheckCircle2, FileUp, Loader2, AlertCircle, FileText } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useI18n } from "./I18nProvider";

type Item = { key: string; name: string; status: "queued" | "uploading" | "reading" | "done" | "failed"; invoiceId?: string; error?: string };

const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif";
const MAX_PDF_MB = 20;

/** Shrink phone photos before upload: faster on mobile data and plenty for AI reading. */
async function prepareImage(file: File): Promise<{ blob: Blob; ext: string; type: string }> {
  if (file.type === "application/pdf") return { blob: file, ext: "pdf", type: file.type };
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 2200 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("encode failed"))), "image/jpeg", 0.85));
    return { blob, ext: "jpg", type: "image/jpeg" };
  } catch {
    if (["image/jpeg", "image/png", "image/webp"].includes(file.type)) return { blob: file, ext: file.type.split("/")[1].replace("jpeg", "jpg"), type: file.type };
    throw new Error("This photo format can't be read. Use JPG/PNG or take the photo with the camera button.");
  }
}

export function InvoiceUploader({ companyId, userId, hintProjectId, hintProjectName }: {
  companyId: string; userId: string; hintProjectId?: string | null; hintProjectName?: string | null;
}) {
  const router = useRouter();
  const { t } = useI18n();
  const [items, setItems] = useState<Item[]>([]);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);

  const update = (key: string, patch: Partial<Item>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  async function processOne(file: File, key: string): Promise<string | null> {
    const supabase = createClient();
    try {
      if (file.type === "application/pdf" && file.size > MAX_PDF_MB * 1024 * 1024) throw new Error(t("PDF is larger than {n} MB.", { n: MAX_PDF_MB }));
      if (!file.type.startsWith("image/") && file.type !== "application/pdf") throw new Error(t("Only PDF or image files are supported."));
      update(key, { status: "uploading" });
      const { blob, ext, type } = await prepareImage(file);
      const path = `${companyId}/${crypto.randomUUID()}.${ext}`;
      const { error: upErr } = await supabase.storage.from("documents").upload(path, blob, { contentType: type });
      if (upErr) throw new Error(t("Upload failed:") + " " + upErr.message);
      const { data: doc, error: docErr } = await supabase.from("documents")
        .insert({ company_id: companyId, storage_path: path, file_name: file.name || `photo.${ext}`, mime_type: type, size_bytes: blob.size, uploaded_by: userId })
        .select("id").single();
      if (docErr) throw docErr;
      const { data: inv, error: invErr } = await supabase.from("invoices")
        .insert({ company_id: companyId, document_id: doc.id, status: "draft", extraction_status: "processing", created_by: userId, project_id: hintProjectId ?? null })
        .select("id").single();
      if (invErr) throw invErr;
      update(key, { status: "reading", invoiceId: inv.id });
      const res = await fetch("/api/invoices/extract", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invoiceId: inv.id, hintProjectId: hintProjectId ?? null }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { update(key, { status: "failed", error: t(json.error ?? "AI could not read this document") + t(" — you can still enter it manually.") }); return inv.id; }
      update(key, { status: "done" });
      return inv.id;
    } catch (e) {
      update(key, { status: "failed", error: e instanceof Error ? e.message : String(e) });
      return null;
    }
  }

  async function handleFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    const files = Array.from(list);
    const newItems = files.map((f) => ({ key: crypto.randomUUID(), name: f.name || t("Photo"), status: "queued" as const }));
    setItems((xs) => [...newItems, ...xs]);
    const ids: (string | null)[] = [];
    // two at a time keeps things quick without hammering the AI API
    for (let i = 0; i < files.length; i += 2) {
      ids.push(...(await Promise.all(files.slice(i, i + 2).map((f, j) => processOne(f, newItems[i + j].key)))));
    }
    if (files.length === 1 && ids[0]) router.push(`/invoices/${ids[0]}`);
    router.refresh();
  }

  const busy = items.some((i) => ["queued", "uploading", "reading"].includes(i.status));
  const reviewable = items.filter((i) => i.invoiceId && (i.status === "done" || i.status === "failed"));

  return (
    <div className="space-y-6">
      {hintProjectName && <p className="rounded-lg bg-brand-soft px-3 py-2 text-sm text-brand-dark">{t("Uploading for")} <b>{hintProjectName}</b> {t("— the AI will still check the invoice matches.")}</p>}

      <div className="grid gap-3 sm:hidden">
        <button onClick={() => camRef.current?.click()} className="btn-primary py-4 text-base"><Camera className="h-5 w-5" />{t("Take a photo of an invoice")}</button>
        <button onClick={() => fileRef.current?.click()} className="btn-secondary py-4 text-base"><FileUp className="h-5 w-5" />{t("Choose PDF or photos")}</button>
      </div>

      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); handleFiles(e.dataTransfer.files); }}
        onClick={() => fileRef.current?.click()}
        className={`hidden cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-14 text-center transition sm:flex ${dragging ? "border-brand bg-brand-soft" : "border-slate-300 bg-white hover:border-brand/60"}`}>
        <FileUp className="h-10 w-10 text-brand" />
        <p className="mt-3 font-semibold">{t("Drop invoices here, or click to choose")}</p>
        <p className="mt-1 text-sm text-ink-soft">{t("PDF, JPG or PNG · several at once is fine")}</p>
      </div>

      <input ref={fileRef} type="file" accept={ACCEPT} multiple hidden onChange={(e) => { handleFiles(e.target.files); e.target.value = ""; }} />
      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { handleFiles(e.target.files); e.target.value = ""; }} />

      {items.length > 0 && (
        <div className="card divide-y divide-slate-100">
          {items.map((it) => (
            <div key={it.key} className="flex items-center gap-3 px-4 py-3">
              <FileText className="h-5 w-5 shrink-0 text-ink-faint" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{it.name}</p>
                <p className={`text-xs ${it.status === "failed" ? "text-red-700" : "text-ink-soft"}`}>
                  {t({ queued: "Waiting…", uploading: "Uploading…", reading: "AI is reading the invoice…", done: "Ready for review", failed: it.error }[it.status])}
                </p>
              </div>
              {["queued", "uploading", "reading"].includes(it.status) && <Loader2 className="h-5 w-5 animate-spin text-brand" />}
              {it.status === "done" && <CheckCircle2 className="h-5 w-5 text-emerald-600" />}
              {it.status === "failed" && <AlertCircle className="h-5 w-5 text-red-600" />}
              {it.invoiceId && !busy && <Link href={`/invoices/${it.invoiceId}`} className="btn-secondary px-3 py-1 text-xs">{t("Review")}</Link>}
            </div>
          ))}
        </div>
      )}
      {!busy && reviewable.length > 1 && (
        <div className="flex justify-end"><Link href="/invoices?tab=review" className="btn-primary">{t("Review {n} invoices", { n: reviewable.length })}</Link></div>
      )}
    </div>
  );
}
