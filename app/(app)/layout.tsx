import AppShell from "@/components/AppShell";
import { requireCompany } from "@/lib/company";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { supabase, company, user } = await requireCompany();
  const { count } = await supabase.from("invoices").select("id", { count: "exact", head: true }).eq("status", "draft");
  return <AppShell companyName={company.name} reviewCount={count ?? 0} isDemo={user.isDemo}>{children}</AppShell>;
}
