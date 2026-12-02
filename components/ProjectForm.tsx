import { ActionForm, SubmitButton, type ActionResult } from "@/components/ActionForm";
import { PROJECT_STATUSES, STAGES } from "@/lib/constants";
import type { ProjectFin } from "@/lib/types";
import { getI18n } from "@/lib/i18n/server";

export async function ProjectForm({ action, project, submitLabel }: {
  action: (prev: ActionResult, fd: FormData) => Promise<ActionResult>;
  project?: Partial<ProjectFin>; submitLabel: string;
}) {
  const p = project ?? {};
  const { t } = await getI18n();
  return (
    <ActionForm action={action} className="card space-y-6 p-5">
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">{t("Basic information")}</legend>
        <Field label={t("Project name *")} name="name" defaultValue={p.name} required placeholder={t("e.g. 7 Bonito Place")} className="sm:col-span-2" />
        <Field label={t("Address")} name="address" defaultValue={p.address} className="sm:col-span-2" />
        <Field label={t("Client name")} name="client_name" defaultValue={p.client_name} />
        <Field label={t("Project reference / ID")} name="reference" defaultValue={p.reference} placeholder={t("e.g. AKL2022-0164")} />
        <Field label={t("Start date")} name="start_date" type="date" defaultValue={p.start_date} />
        <Field label={t("Expected completion")} name="expected_completion_date" type="date" defaultValue={p.expected_completion_date} />
        <div>
          <label className="label" htmlFor="status">{t("Status")}</label>
          <select id="status" name="status" className="input" defaultValue={p.status ?? "in_progress"}>
            {PROJECT_STATUSES.map((s) => <option key={s.value} value={s.value}>{t(s.label)}</option>)}
          </select>
        </div>
        {project && <Field label={t("Actual completion")} name="actual_completion_date" type="date" defaultValue={p.actual_completion_date} />}
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">{t("Financials (NZD)")}</legend>
        <Field label={t("Original budget")} name="budget" type="number" step="0.01" min="0" defaultValue={p.budget} placeholder="0.00" />
        <Field label={t("Contract value / expected revenue")} name="contract_value" type="number" step="0.01" min="0" defaultValue={p.contract_value} placeholder="0.00" />
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">{t("Progress")}</legend>
        <div>
          <label className="label" htmlFor="current_stage">{t("Current stage")}</label>
          <select id="current_stage" name="current_stage" className="input" defaultValue={p.current_stage ?? STAGES[0]}>
            {STAGES.map((s, i) => <option key={s} value={s}>{i + 1}. {t(s)}</option>)}
          </select>
        </div>
        <Field label={t("Completion %")} name="completion_percent" type="number" min="0" max="100" defaultValue={p.completion_percent ?? 0} />
        <div className="sm:col-span-2">
          <label className="label" htmlFor="notes">{t("Notes")}</label>
          <textarea id="notes" name="notes" rows={2} className="input" defaultValue={p.notes ?? ""} />
        </div>
      </fieldset>
      <div className="flex justify-end"><SubmitButton>{t(submitLabel)}</SubmitButton></div>
    </ActionForm>
  );
}

function Field({ label, name, className, defaultValue, ...rest }: {
  label: string; name: string; className?: string; defaultValue?: string | number | null;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "defaultValue">) {
  return (
    <div className={className}>
      <label className="label" htmlFor={name}>{label}</label>
      <input id={name} name={name} className="input" defaultValue={defaultValue ?? ""} {...rest} />
    </div>
  );
}
