/**
 * Tiny i18n: English text is the key, Chinese comes from ZH. Missing entries fall back to English.
 * The chosen language lives in the "lang" cookie so server and client render the same thing.
 */
import { ZH } from "./zh.ts";

export type Lang = "en" | "zh";
export const LANG_COOKIE = "lang";
export type TFn = (s: string | null | undefined, vars?: Record<string, string | number>) => string;

export function translate(lang: Lang, s: string | null | undefined, vars?: Record<string, string | number>): string {
  if (s === null || s === undefined) return "";
  let out = lang === "zh" ? (ZH[s] ?? s) : s;
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v));
  return out;
}

export function makeT(lang: Lang): TFn {
  return (s, vars) => translate(lang, s, vars);
}

export function normalizeLang(v: string | null | undefined): Lang {
  return v === "zh" ? "zh" : "en";
}
