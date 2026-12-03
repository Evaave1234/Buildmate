"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import clsx from "clsx";
import {
  LayoutDashboard, FolderKanban, FileText, FolderOpen, Receipt, Wallet, Sparkles, Settings, Plus, Menu, X, LogOut, HardHat, ShieldAlert, TrendingUp,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useI18n } from "./I18nProvider";
import { LangSwitch } from "./LangSwitch";
import { NavProgress } from "./NavProgress";
import { Suspense } from "react";

const NAV = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/invoices", label: "Invoices", icon: FileText },
  { href: "/documents", label: "Documents", icon: FolderOpen },
  { href: "/expenses", label: "Expenses", icon: Receipt },
  { href: "/payments", label: "Payments", icon: Wallet },
  { href: "/assistant", label: "AI Assistant", icon: Sparkles },
  { href: "/risks", label: "Risk Management", icon: ShieldAlert },
  { href: "/roi", label: "Project ROI", icon: TrendingUp },
  { href: "/settings", label: "Settings", icon: Settings },
];

function isActive(path: string, href: string) {
  return href === "/" ? path === "/" : path === href || path.startsWith(href + "/");
}

export default function AppShell({ companyName, reviewCount, isDemo, children }: {
  companyName: string; reviewCount: number; isDemo?: boolean; children: React.ReactNode;
}) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const { t } = useI18n();

  async function signOut() {
    await createClient().auth.signOut();
    window.location.href = "/login";
  }

  /** Leave the demo and go to sign-up. The demo account and its sample data are cleaned up later. */
  async function leaveDemo() {
    await createClient().auth.signOut();
    window.location.href = "/login?signup=1";
  }

  const navList = (
    <nav className="flex flex-1 flex-col gap-1">
      {NAV.map(({ href, label, icon: Icon }) => (
        <Link key={href} href={href} onClick={() => setOpen(false)}
          className={clsx("flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition",
            isActive(path, href) ? "bg-white/10 text-white" : "text-slate-300 hover:bg-white/5 hover:text-white")}>
          <Icon className="h-4 w-4" />
          <span className="flex-1">{t(label)}</span>
          {href === "/invoices" && reviewCount > 0 && (
            <span className="rounded-full bg-brand px-1.5 text-xs font-semibold text-white">{reviewCount}</span>
          )}
        </Link>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen lg:pl-60 print:pl-0">
      <Suspense fallback={null}><NavProgress /></Suspense>
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col overflow-y-auto bg-navy p-4 lg:flex print:hidden">
        <Brand companyName={companyName} />
        <Link href="/invoices/upload" className="btn-primary mb-4 w-full"><Plus className="h-4 w-4" />{t("Upload invoice")}</Link>
        {navList}
        <button onClick={signOut} className="mt-2 flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-400 hover:text-white">
          <LogOut className="h-4 w-4" />{t("Sign out")}
        </button>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between bg-navy px-4 py-3 text-white lg:hidden print:hidden">
        <div className="flex items-center gap-2 font-semibold"><HardHat className="h-5 w-5 text-brand" />{companyName}</div>
        <div className="flex items-center gap-3">
          <LangSwitch dark />
          <button onClick={() => setOpen(true)} aria-label={t("Open menu")}><Menu className="h-6 w-6" /></button>
        </div>
      </header>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 right-0 flex w-72 flex-col bg-navy p-4">
            <button onClick={() => setOpen(false)} className="mb-4 self-end text-white" aria-label={t("Close menu")}><X className="h-6 w-6" /></button>
            {navList}
            <button onClick={signOut} className="mt-2 flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-400"><LogOut className="h-4 w-4" />{t("Sign out")}</button>
          </div>
        </div>
      )}

      {isDemo && (
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-brand px-4 py-2 text-center text-sm text-white print:hidden">
          <span>{t("You're exploring a demo with sample data. Changes are only kept for a few days.")}</span>
          <button onClick={leaveDemo} className="rounded-md bg-white px-2.5 py-1 text-xs font-semibold text-brand-dark hover:bg-brand-soft">{t("Create your own account")}</button>
        </div>
      )}
      <div className="hidden justify-end px-8 pt-4 lg:flex print:hidden"><LangSwitch /></div>
      <main className="mx-auto max-w-7xl px-4 pb-28 pt-6 sm:px-6 lg:px-8 lg:pb-10 lg:pt-2 print:max-w-none print:p-0">{children}</main>

      {/* Mobile bottom bar with a big upload button */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden">
        {[NAV[0], NAV[1]].map(({ href, label, icon: Icon }) => (
          <MobileTab key={href} href={href} label={t(label)} Icon={Icon} active={isActive(path, href)} />
        ))}
        <Link href="/invoices/upload" className="flex flex-col items-center justify-center">
          <span className="-mt-6 flex h-14 w-14 items-center justify-center rounded-full bg-brand text-white shadow-lg ring-4 ring-white">
            <Plus className="h-7 w-7" />
          </span>
          <span className="mt-0.5 text-[11px] font-medium text-ink-soft">{t("Invoice")}</span>
        </Link>
        {[NAV[5], NAV[6]].map(({ href, label, icon: Icon }) => (
          <MobileTab key={href} href={href} label={t(label === "AI Assistant" ? "Ask AI" : label)} Icon={Icon} active={isActive(path, href)} />
        ))}
      </nav>
    </div>
  );
}

function MobileTab({ href, label, Icon, active }: { href: string; label: string; Icon: React.ElementType; active: boolean }) {
  return (
    <Link href={href} className={clsx("flex flex-col items-center justify-center py-2 text-[11px] font-medium", active ? "text-brand-dark" : "text-ink-soft")}>
      <Icon className="mb-0.5 h-5 w-5" />{label}
    </Link>
  );
}

function Brand({ companyName }: { companyName: string }) {
  return (
    <div className="mb-6 flex items-center gap-2 px-1">
      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand"><HardHat className="h-5 w-5 text-white" /></div>
      <div className="min-w-0">
        <p className="text-sm font-bold text-white">BuildMate</p>
        <p className="truncate text-xs text-slate-400">{companyName}</p>
      </div>
    </div>
  );
}
