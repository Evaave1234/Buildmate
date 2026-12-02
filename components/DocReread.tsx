"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RefreshCw } from "lucide-react";
import { useI18n } from "./I18nProvider";

/** Polls while the AI is reading; also a "Re-read with AI" button. */
export function DocReread({ id, processing, label }: { id: string; processing?: boolean; label?: string }) {
  const router = useRouter();
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!processing) return;
    const i = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(i);
  }, [processing, router]);
  async function run() {
    setBusy(true); setErr(null);
    const res = await fetch("/api/documents/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) setErr(t(j.error ?? "AI reading failed"));
    setBusy(false); router.refresh();
  }
  return (
    <div className="flex flex-col items-start gap-1">
      <button onClick={run} disabled={busy} className="btn-secondary">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}{t(label ?? "Re-read with AI")}
      </button>
      {err && <p className="text-xs text-red-700">{err}</p>}
    </div>
  );
}
