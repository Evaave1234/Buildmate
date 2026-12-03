import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Sets up a private demo for a visitor who chose "Try the demo" on the login page.
 * The visitor is a Supabase anonymous user (no email); they get their own demo company
 * filled with the sample projects, invoices and payments. Nobody else can see it.
 */
export async function GET(request: Request) {
  const origin = new URL(request.url).origin;
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return NextResponse.redirect(new URL("/login", origin));

  const { data: existing } = await supabase.from("companies").select("id").limit(1).maybeSingle();
  if (!existing) {
    const { error } = await supabase.rpc("create_company", { p_name: "Demo Builders Ltd", p_gst_number: "" });
    if (error) return NextResponse.redirect(new URL("/login?demo_error=1", origin));
    await supabase.rpc("seed_sample_data");
  }
  return NextResponse.redirect(new URL("/", origin));
}
