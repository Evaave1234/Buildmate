import Link from "next/link";
import clsx from "clsx";
import { requireCompany } from "@/lib/company";
import { getI18n } from "@/lib/i18n/server";
import { Badge, EmptyState, PageHeader, SectionCard } from "@/components/ui";
import { loadProject } from "@/lib/analysis/project";
import { money } from "@/lib/format";

export default async function RoiIndexPage() {
  const { supabase } = await requireCompany();
  const { t } = await getI18n();
  const { data: projects } = await supabase.from("projects").select("id").order("name");
  const bundles = (await Promise.all((projects ?? []).map((p) => loadProject(supabase, p.id)))).filter(Boolean) as NonNullable<Awaited<ReturnType<typeof loadProject>>>[];
  const basis = (b: string) => (b === "units" ? t("Unit sales (GDV)") : b === "contract" ? t("Contract value") : t("No revenue entered"));
  const pct = (v: number | null) => (v == null ? "—" : `${v.toFixed(1)}%`);

  return (
    <>
      <PageHeader title={t("Project ROI")} subtitle={t("Expected profit and return for each project, from recorded costs plus your revenue and cost assumptions. All figures excl. GST.")} />
      {bundles.length === 0 ? <SectionCard><EmptyState title={t("No projects yet")} /></SectionCard> : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {bundles.map(({ project: p, roi }) => (
            <Link key={p.id} href={`/roi/${p.id}`} className="card block p-4 transition hover:border-brand hover:shadow-md">
              <div className="mb-3 flex items-start justify-between gap-2">
                <p className="font-semibold leading-snug">{p.name}</p>
                <Badge status={p.is_delayed && p.status !== "completed" ? "delayed" : p.status} />
              </div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                <div><dt className="text-xs text-ink-soft">{t("Expected revenue")}</dt><dd className="font-semibold tabular-nums">{money(roi.revenue)}</dd></div>
                <div><dt className="text-xs text-ink-soft">{t("Forecast total cost")}</dt><dd className="font-semibold tabular-nums">{money(roi.totalCost)}</dd></div>
                <div><dt className="text-xs text-ink-soft">{t("Expected net profit")}</dt>
                  <dd className={clsx("font-semibold tabular-nums", roi.profit < 0 ? "text-red-700" : "text-emerald-700")}>{roi.revenueBasis === "none" ? "—" : money(roi.profit)}</dd></div>
                <div><dt className="text-xs text-ink-soft">{t("ROI · margin")}</dt><dd className="font-semibold tabular-nums">{roi.revenueBasis === "none" ? "—" : `${pct(roi.roi)} · ${pct(roi.margin)}`}</dd></div>
              </dl>
              <p className="mt-3 text-xs text-ink-faint">{basis(roi.revenueBasis)}{roi.missing.length > 0 && ` · ${t("{n} item(s) of information missing", { n: roi.missing.length })}`}</p>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
