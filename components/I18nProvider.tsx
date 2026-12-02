"use client";
import { createContext, useContext, useMemo } from "react";
import { makeT, type Lang } from "@/lib/i18n";
import { date, relative } from "@/lib/format";

const Ctx = createContext<Lang>("en");

export function I18nProvider({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return <Ctx.Provider value={lang}>{children}</Ctx.Provider>;
}

export function useI18n() {
  const lang = useContext(Ctx);
  return useMemo(() => ({
    lang,
    t: makeT(lang),
    d: (v: string | null | undefined) => date(v, lang),
    rel: (v: string | null | undefined) => relative(v, lang),
  }), [lang]);
}
