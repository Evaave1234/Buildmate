import { translate, type Lang } from "@/lib/i18n";

const nzd = new Intl.NumberFormat("en-NZ", { style: "currency", currency: "NZD" });
const nzdShort = new Intl.NumberFormat("en-NZ", {
  style: "currency", currency: "NZD", notation: "compact", maximumFractionDigits: 1,
});

export function money(v: number | string | null | undefined): string {
  const n = Number(v ?? 0);
  return nzd.format(Number.isFinite(n) ? n : 0);
}

export function moneyShort(v: number | string | null | undefined): string {
  const n = Number(v ?? 0);
  return Math.abs(n) >= 100000 ? nzdShort.format(n) : money(n);
}

export function num(v: unknown): number {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export function date(v: string | null | undefined, lang: Lang = "en"): string {
  if (!v) return "—";
  const d = new Date(v.length === 10 ? v + "T00:00:00" : v);
  if (isNaN(d.getTime())) return v;
  return lang === "zh"
    ? d.toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric" })
    : d.toLocaleDateString("en-NZ", { day: "numeric", month: "short", year: "numeric" });
}

export function relative(v: string | null | undefined, lang: Lang = "en"): string {
  if (!v) return "";
  const diff = Date.now() - new Date(v).getTime();
  const mins = Math.round(diff / 60000);
  const zh = lang === "zh";
  if (mins < 1) return zh ? "刚刚" : "just now";
  if (mins < 60) return zh ? `${mins} 分钟前` : `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return zh ? `${hrs} 小时前` : `${hrs} h ago`;
  const days = Math.round(hrs / 24);
  if (days < 30) return zh ? `${days} 天前` : `${days} d ago`;
  return date(v, lang);
}

/** Today's date in New Zealand as YYYY-MM-DD. */
export function todayNZ(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Pacific/Auckland" }).format(new Date());
}

export function errorMessage(e: unknown, lang: Lang = "en"): string {
  const msg = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e);
  return friendlyDbError(msg, lang);
}

/** Turn database exception codes into plain-English messages. */
export function friendlyDbError(msg: string, lang: Lang = "en"): string {
  const map: [string, string][] = [
    ["DUPLICATE_INVOICE", "This invoice has already been recorded."],
    ["POSSIBLE_DUPLICATE", "This looks like an invoice that's already recorded."],
    ["OVERPAYMENT", "That payment is more than the outstanding balance."],
    ["PROJECT_REQUIRED", "Choose a project, or mark this as a company expense."],
    ["SUPPLIER_REQUIRED", "Supplier name is required."],
    ["PROJECT_HAS_INVOICES", "This project has invoices. Move or delete them before deleting the project."],
    ["SAMPLE_DATA_NEEDS_EMPTY_COMPANY", "Sample data can only be loaded when you have no projects yet. Reset your data first."],
    ["PAYMENT_ON_UNCONFIRMED_INVOICE", "Confirm the invoice before recording payments."],
    ["INVOICE_HAS_PAYMENTS", "This invoice has payments recorded. Remove them before editing the invoice."],
    ["ALREADY_CONFIRMED", "This invoice has already been confirmed."],
    ["INVALID_AMOUNT_APPLIED", "Amount already paid can't be more than the invoice total."],
  ];
  for (const [code, text] of map) {
    if (!msg.includes(code)) continue;
    const tt = translate(lang, text);
    if (code === "OVERPAYMENT") {
      const bal = msg.match(/outstanding balance of ([\d.]+)/)?.[1];
      return bal ? `${tt} ${translate(lang, "Outstanding balance:")} ${money(bal)}` : tt;
    }
    const detail = msg.split(code)[1]?.replace(/^:\s*/, "").trim();
    return detail ? `${tt} (${detail})` : tt;
  }
  return msg;
}
