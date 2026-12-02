"use client";
import { useActionState, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import { useI18n } from "./I18nProvider";

export type ActionResult = { error?: string; ok?: string } | null;

/** A <form> bound to a server action that shows errors / success and a pending state. */
export function ActionForm({ action, children, className, resetOnSuccess }: {
  action: (prev: ActionResult, formData: FormData) => Promise<ActionResult>;
  children: React.ReactNode; className?: string; resetOnSuccess?: boolean;
}) {
  const { t } = useI18n();
  const [state, formAction] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok && resetOnSuccess) ref.current?.reset(); }, [state, resetOnSuccess]);
  return (
    <form ref={ref} action={formAction} className={className}>
      {children}
      {state?.error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{t(state.error)}</p>}
      {state?.ok && <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{t(state.ok)}</p>}
    </form>
  );
}

export function SubmitButton({ children, className = "btn-primary", pendingText = "Saving…", confirm }: {
  children: React.ReactNode; className?: string; pendingText?: string; confirm?: string;
}) {
  const { pending } = useFormStatus();
  const { t } = useI18n();
  return (
    <button type="submit" className={className} disabled={pending}
      onClick={(e) => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }}>
      {pending ? t(pendingText) : children}
    </button>
  );
}
