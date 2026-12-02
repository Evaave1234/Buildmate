"use client";
import { useState, useTransition } from "react";
import clsx from "clsx";
import { toggleDocAction } from "@/app/(app)/documents/actions";
import { useI18n } from "./I18nProvider";

type A = { text: string; due_date: string | null; who: string | null; done: boolean };

export function DocActionList({ docId, actions }: { docId: string; actions: A[] }) {
  const { t, d } = useI18n();
  const [list, setList] = useState(actions);
  const [, start] = useTransition();
  if (!list.length) return <p className="px-4 py-3 text-sm text-ink-soft">{t("No actions found in this document.")}</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {list.map((a, i) => (
        <li key={i} className="flex items-start gap-3 px-4 py-3">
          <input type="checkbox" checked={a.done} className="mt-1 h-4 w-4 accent-[#d9771e]" aria-label={a.text}
            onChange={(e) => { const done = e.target.checked; setList((xs) => xs.map((x, j) => (j === i ? { ...x, done } : x))); start(() => { toggleDocAction(docId, i, done); }); }} />
          <div className="min-w-0 flex-1">
            <p className={clsx("text-sm", a.done && "text-ink-faint line-through")}>{a.text}</p>
            {(a.who || a.due_date) && <p className="text-xs text-ink-faint">{[a.who, a.due_date && `${t("Due")} ${d(a.due_date)}`].filter(Boolean).join(" · ")}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}
