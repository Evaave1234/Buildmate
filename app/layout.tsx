import type { Metadata, Viewport } from "next";
import "./globals.css";
import { I18nProvider } from "@/components/I18nProvider";
import { getLang } from "@/lib/i18n/server";

export const metadata: Metadata = {
  title: "BuildMate — construction finance assistant",
  description: "Project finances, invoices and progress for small NZ residential builders.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#16202d" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await getLang();
  return (
    <html lang={lang === "zh" ? "zh-CN" : "en-NZ"}>
      <body className={lang === "zh" ? "lang-zh" : undefined}>
        <I18nProvider lang={lang}>{children}</I18nProvider>
      </body>
    </html>
  );
}
