import clsx from "clsx";
import Link from "next/link";
import { PAYMENT_STATUS_LABEL } from "@/lib/constants";
import { getI18n } from "@/lib/i18n/server";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-ink-soft">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export async function StatCard({ label, value, hint, tone = "default", estimate }: {
  label: string; value: string; hint?: React.ReactNode; tone?: "default" | "good" | "bad" | "warn"; estimate?: boolean;
}) {
  const { t } = await getI18n();
  return (
    <div className="card p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{label}</p>
        {estimate && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-ink-soft">{t("Estimate")}</span>}
      </div>
      <p className={clsx("mt-2 break-words text-lg font-bold tabular-nums sm:text-2xl", {
        "text-ink": tone === "default", "text-emerald-700": tone === "good", "text-red-700": tone === "bad", "text-amber-700": tone === "warn",
      })}>{value}</p>
      {hint && <p className="mt-1 text-xs text-ink-faint">{hint}</p>}
    </div>
  );
}

const statusStyles: Record<string, string> = {
  paid: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  partially_paid: "bg-amber-50 text-amber-800 ring-amber-600/20",
  unpaid: "bg-slate-100 text-slate-700 ring-slate-500/20",
  overdue: "bg-red-50 text-red-700 ring-red-600/20",
  draft: "bg-sky-50 text-sky-700 ring-sky-600/20",
  planning: "bg-slate-100 text-slate-700 ring-slate-500/20",
  in_progress: "bg-sky-50 text-sky-700 ring-sky-600/20",
  on_hold: "bg-slate-100 text-slate-600 ring-slate-500/20",
  delayed: "bg-red-50 text-red-700 ring-red-600/20",
  completed: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  company: "bg-violet-50 text-violet-700 ring-violet-600/20",
};

const statusLabels: Record<string, string> = {
  ...PAYMENT_STATUS_LABEL,
  draft: "Needs review",
  planning: "Planning",
  in_progress: "In progress",
  on_hold: "On hold",
  delayed: "Delayed",
  completed: "Completed",
  company: "Company expense",
};

export async function Badge({ status, children }: { status: string; children?: React.ReactNode }) {
  const { t } = await getI18n();
  return (
    <span className={clsx("inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset", statusStyles[status] ?? statusStyles.unpaid)}>
      {children ?? t(statusLabels[status] ?? status)}
    </span>
  );
}

export function ProgressBar({ value, className }: { value: number; className?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className={clsx("h-2 w-full overflow-hidden rounded-full bg-slate-100", className)}>
      <div className={clsx("h-full rounded-full", v >= 100 ? "bg-emerald-500" : "bg-brand")} style={{ width: `${v}%` }} />
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <p className="font-semibold text-ink">{title}</p>
      {body && <p className="mt-1 max-w-sm text-sm text-ink-soft">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function SectionCard({ title, action, children, className, bodyClassName }: {
  title?: string; action?: React.ReactNode; children: React.ReactNode; className?: string; bodyClassName?: string;
}) {
  return (
    <section className={clsx("card min-w-0", className)}>
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          {title && <h2 className="text-sm font-semibold text-ink">{title}</h2>}
          {action}
        </div>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

export function TextLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <Link href={href} className="font-medium text-brand-dark hover:underline">{children}</Link>;
}
