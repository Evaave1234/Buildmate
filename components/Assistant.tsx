"use client";
import { useEffect, useRef, useState } from "react";
import { Send, Sparkles, Database, Loader2, Zap, Target } from "lucide-react";
import { useI18n } from "./I18nProvider";

type Mode = "fast" | "accurate";
type Msg = { role: "user" | "assistant"; content: string; lookups?: string[]; error?: boolean; mode?: Mode };

const SUGGESTIONS = [
  "How much have I spent this month?",
  "Which invoices are still unpaid?",
  "How much money is left in each project?",
  "What is the current progress of 7 Bonito?",
  "Which suppliers have not been paid?",
  "How much GST have I paid this year?",
  "Which projects are delayed?",
  "How much did I spend on engineering services?",
  "What does council still need from me for 7 Bonito?",
  "Are there any document deadlines coming up?",
];

/** Very small markdown renderer: bold, bullet lists, simple tables. */
function Markdown({ text }: { text: string }) {
  const lines = text.split("\n");
  const out: React.ReactNode[] = [];
  const inline = (s: string) => s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => p.startsWith("**") ? <b key={i}>{p.slice(2, -2)}</b> : p);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*\|/.test(l)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        if (!/^\s*\|[\s:\-|]+\|\s*$/.test(lines[i])) rows.push(lines[i].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
        i++;
      }
      i--;
      out.push(
        <div key={i} className="my-2 overflow-x-auto"><table className="table text-xs">
          <thead><tr>{rows[0]?.map((c, j) => <th key={j}>{inline(c)}</th>)}</tr></thead>
          <tbody>{rows.slice(1).map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j} className={/^-?\$|^\d/.test(c) ? "num" : ""}>{inline(c)}</td>)}</tr>)}</tbody>
        </table></div>);
    } else if (/^\s*([-*•]|\d+\.)\s+/.test(l)) {
      out.push(<li key={i} className="ml-5 list-disc">{inline(l.replace(/^\s*([-*•]|\d+\.)\s+/, ""))}</li>);
    } else if (/^#{1,4}\s/.test(l)) {
      out.push(<p key={i} className="mt-2 font-semibold">{inline(l.replace(/^#+\s/, ""))}</p>);
    } else if (l.trim()) {
      out.push(<p key={i} className="my-1">{inline(l)}</p>);
    }
  }
  return <div className="text-sm leading-relaxed">{out}</div>;
}

export function Assistant({ aiReady }: { aiReady: boolean }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const { t, lang } = useI18n();
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setModeState] = useState<Mode>("fast");
  useEffect(() => { try { const m = localStorage.getItem("assistantMode"); if (m === "fast" || m === "accurate") setModeState(m); } catch { /* storage unavailable */ } }, []);
  const setMode = (m: Mode) => { setModeState(m); try { localStorage.setItem("assistantMode", m); } catch { /* ignore */ } };
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs, busy]);

  async function ask(q: string) {
    const question = q.trim();
    if (!question || busy) return;
    const next = [...msgs, { role: "user" as const, content: question }];
    setMsgs(next); setInput(""); setBusy(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lang, mode, messages: next.filter((m) => !m.error).map(({ role, content }) => ({ role, content })) }),
      });
      const json = await res.json();
      setMsgs((m) => [...m, res.ok ? { role: "assistant", content: json.reply, lookups: json.lookups, mode: json.mode } : { role: "assistant", content: t(json.error ?? "Something went wrong."), error: true }]);
    } catch {
      setMsgs((m) => [...m, { role: "assistant", content: t("Couldn't reach the server. Check your connection and try again."), error: true }]);
    } finally { setBusy(false); }
  }

  return (
    <div className="card flex h-[calc(100vh-13rem)] flex-col lg:h-[calc(100vh-9rem)]">
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {msgs.length === 0 && (
          <div className="mx-auto max-w-xl py-6 text-center">
            <Sparkles className="mx-auto h-8 w-8 text-brand" />
            <p className="mt-2 font-semibold">{t("Ask about your projects and money")}</p>
            <p className="mt-1 text-sm text-ink-soft">{t("Answers come straight from your recorded invoices, payments and projects.")}</p>
            {!aiReady && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{t("AI isn't set up yet — add your own free Google Gemini API key in Settings → AI.")}</p>}
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((s) => t(s)).map((s) => <button key={s} onClick={() => ask(s)} className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-sm hover:border-brand hover:text-brand-dark">{s}</button>)}
            </div>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
            <div className={m.role === "user" ? "max-w-[85%] rounded-2xl rounded-br-sm bg-navy px-4 py-2 text-sm text-white"
              : `max-w-[92%] rounded-2xl rounded-bl-sm px-4 py-2 ${m.error ? "bg-red-50 text-red-800" : "bg-slate-100"}`}>
              {m.role === "user" ? m.content : <Markdown text={m.content} />}
              {m.role === "assistant" && !m.error && (m.mode || (m.lookups && m.lookups.length > 0)) && (
                <div className="mt-2 flex flex-wrap gap-1 border-t border-slate-200 pt-2">
                  {m.mode && <span className="inline-flex items-center gap-1 rounded bg-white px-1.5 py-0.5 text-[11px] font-medium text-ink-soft">{m.mode === "fast" ? <Zap className="h-3 w-3" /> : <Target className="h-3 w-3" />}{t(m.mode === "fast" ? "Fast" : "Accurate")}</span>}
                  {(m.lookups ?? []).map((l, j) => <span key={j} className="inline-flex items-center gap-1 rounded bg-white px-1.5 py-0.5 text-[11px] text-ink-soft"><Database className="h-3 w-3" />{l}</span>)}
                </div>
              )}
            </div>
          </div>
        ))}
        {busy && <div className="flex items-center gap-2 text-sm text-ink-soft"><Loader2 className="h-4 w-4 animate-spin" />{t(mode === "accurate" ? "Checking your records carefully…" : "Checking your records…")}</div>}
        <div ref={endRef} />
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 px-3 pt-3 text-xs">
        <span className="text-ink-soft">{t("Answer mode")}:</span>
        <div className="inline-flex rounded-lg bg-slate-100 p-0.5" role="group" aria-label={t("Answer mode")}>
          {(["fast", "accurate"] as Mode[]).map((m) => (
            <button key={m} type="button" onClick={() => setMode(m)} aria-pressed={mode === m}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition ${mode === m ? "bg-white text-ink shadow-sm" : "text-ink-soft hover:text-ink"}`}>
              {m === "fast" ? <Zap className="h-3.5 w-3.5" /> : <Target className="h-3.5 w-3.5" />}{t(m === "fast" ? "Fast" : "Accurate")}
            </button>
          ))}
        </div>
        <span className="text-ink-faint">{t(mode === "fast" ? "Quick answers — good for simple questions." : "Slower, more careful — best for documents and detailed questions.")}</span>
      </div>
      <form onSubmit={(e) => { e.preventDefault(); ask(input); }} className="flex gap-2 p-3">
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder={t("e.g. How much have I spent at Bunnings?")} className="input flex-1" disabled={busy} />
        <button className="btn-primary px-3" disabled={busy || !input.trim()} aria-label={t("Send")}><Send className="h-4 w-4" /></button>
      </form>
    </div>
  );
}
