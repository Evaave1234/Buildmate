import Link from "next/link";
import clsx from "clsx";
import { ChevronDown, FileText, Receipt, FolderKanban, Home, Sparkles } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { getI18n } from "@/lib/i18n/server";
import { money } from "@/lib/format";
import { updateRisk } from "@/app/(app)/risks/actions";
import type { Risk } from "@/lib/analysis/project";
import type { Evidence } from "@/lib/risk/rules";

export const CATEGORY_LABEL: Record<string, string> = {
  financial: "Financial", contractual: "Contractual", procurement: "Procurement", operational: "Construction & operations", market: "Market",
};
export const KIND_LABEL: Record<string, string> = { existing: "Existing issue", emerging: "Emerging risk", predicted: "Predicted risk" };
const KIND_STYLE: Record<string, string> = {
  existing: "bg-red-50 text-red-700 ring-red-600/20", emerging: "bg-amber-50 text-amber-800 ring-amber-600/20", predicted: "bg-sky-50 text-sky-700 ring-sky-600/20",
};

export function severityLabel(s: number) { return s >= 9 ? "Critical" : s >= 6 ? "High" : s >= 3 ? "Medium" : "Low"; }
export function severityStyle(s: number) {
  return s >= 9 ? "bg-red-600 text-white" : s >= 6 ? "bg-red-100 text-red-800" : s >= 3 ? "bg-amber-100 text-amber-900" : "bg-slate-100 text-slate-700";
}

export function evidenceHref(e: Evidence, projectId: string) {
  return e.type === "invoice" ? `/invoices/${e.id}` : e.type === "document" ? `/documents/${e.id}` : e.type === "comp" ? `/roi/${projectId}#comps` : `/projects/${e.id}`;
}
const EV_ICON = { invoice: Receipt, document: FileText, project: FolderKanban, comp: Home };

export async function RiskCard({ risk, showProject, readOnly }: { risk: Risk & { project_name?: string }; showProject?: boolean; readOnly?: boolean }) {
  const { t, d } = await getI18n();
  const level = (v: string) => t(v[0].toUpperCase() + v.slice(1));
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-start gap-3 px-4 py-3 hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
        <span className={clsx("mt-0.5 w-16 shrink-0 rounded px-1.5 py-0.5 text-center text-[11px] font-bold uppercase", severityStyle(risk.severity))}>{t(severityLabel(risk.severity))}</span>
        <div className="min-w-0 flex-1">
          <p className="font-medium leading-snug">{risk.title}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-soft">
            <span className={clsx("rounded-full px-1.5 py-0.5 font-medium ring-1 ring-inset", KIND_STYLE[risk.kind])}>{t(KIND_LABEL[risk.kind])}</span>
            <span>{t(CATEGORY_LABEL[risk.category])}</span>
            {showProject && risk.project_name && <span>· {risk.project_name}</span>}
            {risk.origin === "ai" && <span className="inline-flex items-center gap-0.5 text-violet-700"><Sparkles className="h-3 w-3" />AI</span>}
            {risk.status !== "open" && <span className="font-semibold text-emerald-700">· {t(risk.status === "resolved" ? "Resolved" : "Reviewed")}</span>}
            {!risk.active && <span className="text-ink-faint">· {t("no longer detected")}</span>}
            {risk.assignee && <span>· {t("Assigned to")} {risk.assignee}</span>}
          </p>
        </div>
        <div className="shrink-0 text-right">
          {risk.financial_impact != null && <p className="text-sm font-semibold tabular-nums text-red-700">{money(risk.financial_impact)}</p>}
          <ChevronDown className="ml-auto mt-1 h-4 w-4 text-ink-faint transition group-open:rotate-180" />
        </div>
      </summary>

      <div className="space-y-3 border-t border-slate-100 bg-slate-50/60 px-4 py-4 text-sm">
        <p className="whitespace-pre-line">{risk.description}</p>
        <dl className="grid gap-3 sm:grid-cols-2">
          {risk.root_cause && <Field label={t("Why it's happening")}>{risk.root_cause}</Field>}
          <Field label={t("Probability · impact")}>{level(risk.probability)} · {level(risk.impact)}</Field>
          {(risk.financial_impact != null || risk.financial_note) && (
            <Field label={t("Potential financial impact")}>{risk.financial_impact != null && <b className="tabular-nums">{money(risk.financial_impact)} </b>}{risk.financial_note}</Field>
          )}
          {risk.horizon_days && <Field label={t("Time frame")}>{t("Next {n} days", { n: risk.horizon_days })}</Field>}
        </dl>
        {risk.recommended_action && (
          <div className="rounded-lg border border-brand/30 bg-brand-soft px-3 py-2"><p className="text-xs font-semibold uppercase tracking-wide text-brand-dark">{t("Recommended action")}</p><p>{risk.recommended_action}</p></div>
        )}
        {risk.evidence.length > 0 && (
          <div>
            <p className="label">{t("Evidence")}</p>
            <ul className="flex flex-wrap gap-2">
              {risk.evidence.map((e) => { const Icon = EV_ICON[e.type] ?? FileText; return (
                <li key={`${e.type}-${e.id}-${e.label}`}><Link href={evidenceHref(e, risk.project_id)} className="inline-flex max-w-full items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs hover:border-brand">
                  <Icon className="h-3.5 w-3.5 shrink-0 text-ink-soft" /><span className="truncate">{e.label}</span></Link></li>
              ); })}
            </ul>
          </div>
        )}
        <p className="text-xs text-ink-faint">{t("First detected")} {d(risk.first_detected_at)} · {t("last checked")} {d(risk.last_detected_at)}</p>

        {!readOnly && (
          <ActionForm action={updateRisk.bind(null, risk.id)} className="grid gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-4">
            <div><label className="label" htmlFor={`st-${risk.id}`}>{t("Status")}</label>
              <select id={`st-${risk.id}`} name="status" className="input" defaultValue={risk.status}>
                <option value="open">{t("Open")}</option><option value="reviewed">{t("Reviewed")}</option><option value="resolved">{t("Resolved")}</option>
              </select></div>
            <div><label className="label" htmlFor={`as-${risk.id}`}>{t("Assigned to")}</label>
              <input id={`as-${risk.id}`} name="assignee" className="input" defaultValue={risk.assignee ?? ""} placeholder={t("e.g. Site manager")} /></div>
            <div><label className="label" htmlFor={`due-${risk.id}`}>{t("Action due")}</label>
              <input id={`due-${risk.id}`} name="action_due" type="date" className="input" defaultValue={risk.action_due ?? ""} /></div>
            <div className="flex items-end"><SubmitButton className="btn-primary w-full">{t("Save")}</SubmitButton></div>
            <div className="sm:col-span-4"><label className="label" htmlFor={`n-${risk.id}`}>{t("Management notes")}</label>
              <textarea id={`n-${risk.id}`} name="notes" rows={2} className="input" defaultValue={risk.notes ?? ""} /></div>
          </ActionForm>
        )}
      </div>
    </details>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{label}</dt><dd className="mt-0.5">{children}</dd></div>;
}
