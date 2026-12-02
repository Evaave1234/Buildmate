"use client";
import { useState } from "react";
import { X } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { recordPayment } from "@/app/(app)/payments/actions";
import { PAYMENT_METHODS } from "@/lib/constants";
import { money, todayNZ } from "@/lib/format";
import { useI18n } from "./I18nProvider";

export function PaymentFields({ outstanding }: { outstanding: number }) {
  const { t } = useI18n();
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div><label className="label" htmlFor="amount">{t("Amount (NZD)")}</label>
        <input id="amount" name="amount" type="number" step="0.01" min="0.01" max={outstanding} required className="input" defaultValue={outstanding.toFixed(2)} /></div>
      <div><label className="label" htmlFor="payment_date">{t("Payment date")}</label>
        <input id="payment_date" name="payment_date" type="date" required className="input" defaultValue={todayNZ()} /></div>
      <div><label className="label" htmlFor="method">{t("Method")}</label>
        <select id="method" name="method" className="input" defaultValue="Bank transfer">{PAYMENT_METHODS.map((m) => <option key={m} value={m}>{t(m)}</option>)}</select></div>
      <div><label className="label" htmlFor="reference">{t("Reference")}</label>
        <input id="reference" name="reference" className="input" placeholder={t("optional")} /></div>
    </div>
  );
}

/** "Record payment" button that opens a small dialog. */
export function RecordPaymentButton({ invoiceId, outstanding, label, small }: {
  invoiceId: string; outstanding: number; label: string; small?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { t } = useI18n();
  if (outstanding <= 0) return null;
  return (
    <>
      <button onClick={() => setOpen(true)} className={small ? "btn-secondary px-2.5 py-1 text-xs" : "btn-primary"}>{t("Record payment")}</button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onClick={() => setOpen(false)}>
          <div className="w-full max-w-md rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-start justify-between">
              <div>
                <h3 className="font-semibold">{t("Record payment")}</h3>
                <p className="text-sm text-ink-soft">{label} · {t("outstanding")} {money(outstanding)}</p>
              </div>
              <button onClick={() => setOpen(false)} aria-label={t("Close")}><X className="h-5 w-5" /></button>
            </div>
            <ActionForm action={recordPayment.bind(null, invoiceId)}>
              <PaymentFields outstanding={outstanding} />
              <div className="mt-4 flex justify-end gap-2">
                <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>{t("Close")}</button>
                <SubmitButton>{t("Save payment")}</SubmitButton>
              </div>
            </ActionForm>
          </div>
        </div>
      )}
    </>
  );
}
