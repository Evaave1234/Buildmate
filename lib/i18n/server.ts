import "server-only";
import { cookies, headers } from "next/headers";
import { LANG_COOKIE, makeT, normalizeLang, type Lang } from "./index.ts";
import { date, relative } from "@/lib/format";

/** Language from the cookie; first visit falls back to the browser's language. */
export async function getLang(): Promise<Lang> {
  const c = (await cookies()).get(LANG_COOKIE)?.value;
  if (c) return normalizeLang(c);
  const accept = (await headers()).get("accept-language") ?? "";
  return /^zh/i.test(accept) ? "zh" : "en";
}

export async function getI18n() {
  const lang = await getLang();
  return {
    lang,
    t: makeT(lang),
    d: (v: string | null | undefined) => date(v, lang),
    rel: (v: string | null | undefined) => relative(v, lang),
  };
}
