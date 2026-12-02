"use client";
import { useState } from "react";
import { HardHat } from "lucide-react";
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
      </div>
    </div>
  );
}
