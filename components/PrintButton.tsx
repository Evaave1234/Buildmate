"use client";
import { Printer } from "lucide-react";
import { useI18n } from "./I18nProvider";

/** Opens the browser's print dialog — choose "Save as PDF" to export. */
export function PrintButton() {
  const { t } = useI18n();
  return <button type="button" onClick={() => window.print()} className="btn-primary"><Printer className="h-4 w-4" />{t("Export PDF")}</button>;
}
