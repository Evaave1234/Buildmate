"use client";
import { useEffect, useState } from "react";
import { HardHat, PlayCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useI18n } from "@/components/I18nProvider";
import { LangSwitch } from "@/components/LangSwitch";

export default function LoginPage() {
  const { t } = useI18n();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "error" | "info"; text: string } | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("signup")) setMode("signup");
    if (q.get("demo_error")) setMsg({ kind: "error", text: "The demo couldn't be started. Please try again." });
  }, []);

  /** Private demo: an anonymous account (no email) filled with sample data. */
  async function startDemo() {
    setDemoBusy(true); setMsg(null);
    const { error } = await createClient().auth.signInAnonymously();
    if (error) {
      setMsg({ kind: "error", text: error.message.toLowerCase().includes("anonymous") ? "The demo is not available right now." : error.message });
      setDemoBusy(false); return;
    }
    window.location.href = "/demo/start";
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const supabase = createClient();
    if (mode === "signin") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) { setMsg({ kind: "error", text: error.message }); setBusy(false); return; }
      window.location.href = "/";
    } else {
      const { data, error } = await supabase.auth.signUp({
        email, password, options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) { setMsg({ kind: "error", text: error.message }); setBusy(false); return; }
      if (data.session) { window.location.href = "/onboarding"; return; }
      setMsg({ kind: "info", text: "Check your email to confirm your account, then sign in." });
      setBusy(false); setMode("signin");
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-navy px-4">
      <div className="absolute right-4 top-4"><LangSwitch dark /></div>
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center justify-center gap-2 text-white">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand"><HardHat className="h-6 w-6" /></div>
          <span className="text-xl font-bold">BuildMate</span>
        </div>
        <form onSubmit={submit} className="card space-y-4 p-6">
          <div>
            <h1 className="text-lg font-bold">{t(mode === "signin" ? "Sign in" : "Create your account")}</h1>
            <p className="text-sm text-ink-soft">{t("Project finances and invoices, sorted.")}</p>
          </div>
          <div><label className="label" htmlFor="email">{t("Email")}</label>
            <input id="email" type="email" required autoComplete="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div><label className="label" htmlFor="password">{t("Password")}</label>
            <input id="password" type="password" required minLength={6} autoComplete={mode === "signin" ? "current-password" : "new-password"} className="input" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
          {msg && <p className={msg.kind === "error" ? "text-sm text-red-700" : "text-sm text-emerald-700"}>{t(msg.text)}</p>}
          <button className="btn-primary w-full" disabled={busy}>{t(busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account")}</button>
          <button type="button" className="w-full text-sm text-ink-soft hover:text-ink" onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setMsg(null); }}>
            {t(mode === "signin" ? "New here? Create an account" : "Already have an account? Sign in")}
          </button>
        </form>
        <div className="mt-4 rounded-xl border border-white/15 bg-white/5 p-4 text-center text-white">
          <p className="text-sm font-semibold">{t("Not ready to sign up?")}</p>
          <p className="mt-0.5 text-xs text-slate-300">{t("Explore BuildMate with sample projects, invoices and payments. No email needed.")}</p>
          <button type="button" onClick={startDemo} disabled={demoBusy || busy}
            className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-navy hover:bg-slate-100 disabled:opacity-60">
            <PlayCircle className="h-4 w-4 text-brand" />{t(demoBusy ? "Setting up your demo…" : "Try the demo with sample data")}
          </button>
        </div>
      </div>
    </div>
  );
}
