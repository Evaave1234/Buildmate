"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import clsx from "clsx";
import { Languages } from "lucide-react";
import { LANG_COOKIE, type Lang } from "@/lib/i18n";
import { useI18n } from "./I18nProvider";

/** English / 中文 toggle. Saves the choice in a cookie and re-renders the page. */
export function LangSwitch({ dark }: { dark?: boolean }) {
  const { lang } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  function set(l: Lang) {
    if (l === lang) return;
    document.cookie = `${LANG_COOKIE}=${l}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.lang = l === "zh" ? "zh-CN" : "en-NZ";
    start(() => router.refresh());
  }
  return (
    <div className={clsx("inline-flex items-center gap-1 rounded-lg p-0.5 text-xs font-semibold", dark ? "bg-white/10" : "bg-slate-200/70", pending && "opacity-60")}
      role="group" aria-label="Language">
      <Languages className={clsx("ml-1 h-3.5 w-3.5", dark ? "text-slate-300" : "text-ink-soft")} />
      {(["en", "zh"] as Lang[]).map((l) => (
        <button key={l} type="button" onClick={() => set(l)} aria-pressed={lang === l}
          className={clsx("rounded-md px-2 py-1 transition",
            lang === l ? (dark ? "bg-white text-navy" : "bg-white text-ink shadow-sm") : (dark ? "text-slate-300 hover:text-white" : "text-ink-soft hover:text-ink"))}>
          {l === "en" ? "EN" : "中文"}
        </button>
      ))}
    </div>
  );
}
