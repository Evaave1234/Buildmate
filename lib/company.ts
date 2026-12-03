import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type Company = {
  id: string;
  name: string;
  gst_number: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  currency: string;
  gst_rate: number;
  timezone: string;
  default_payment_terms_days: number;
};

/**
 * Signed-in user + their company. Redirects to login / onboarding when missing.
 * Wrapped in React cache(): the layout and the page share one lookup per request.
 * getClaims() checks the login token locally when the project uses signing keys
 * (no round trip to Supabase), and falls back to a server check otherwise.
 * Data access is still protected by row-level security in the database.
 */
export const requireCompany = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) redirect("/login");
  const user = { id: claims.sub as string, email: (claims.email as string | undefined) || null, isDemo: claims.is_anonymous === true };
  const { data: company } = await supabase.from("companies").select("*").limit(1).maybeSingle<Company>();
  if (!company) redirect("/onboarding");
  return { supabase, user, company };
});
