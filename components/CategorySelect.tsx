"use client";
import { useState, useTransition } from "react";
import { CATEGORIES } from "@/lib/constants";
import { updateItemCategory } from "@/app/(app)/expenses/actions";
import { useI18n } from "./I18nProvider";

export function CategorySelect({ itemId, value }: { itemId: string; value: string }) {
  const { t } = useI18n();
  const [v, setV] = useState(value);
  const [pending, start] = useTransition();
  return (
    <select value={v} disabled={pending} aria-label={t("Category")}
      className="rounded-md border border-transparent bg-transparent py-0.5 pr-6 text-sm hover:border-slate-300 focus:border-brand focus:outline-none"
      onChange={(e) => { const next = e.target.value; setV(next); start(async () => { const r = await updateItemCategory(itemId, next); if (r.error) { alert(r.error); setV(value); } }); }}>
      {!(CATEGORIES as readonly string[]).includes(v) && <option value={v}>{t(v)}</option>}
      {CATEGORIES.map((c) => <option key={c} value={c}>{t(c)}</option>)}
    </select>
  );
}
