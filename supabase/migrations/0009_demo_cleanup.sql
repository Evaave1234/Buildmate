-- =============================================================================
-- Demo accounts ("Try the demo" on the login page) are Supabase anonymous users.
-- This removes demo accounts older than a few days, together with their sample data,
-- so they don't pile up. Runs nightly via pg_cron when that extension is available.
-- Real (email) accounts are never touched.
-- =============================================================================

create or replace function public.cleanup_demo_accounts(p_days int default 3)
returns int
language plpgsql security definer set search_path = public
as $$
declare
  c uuid;
  n int := 0;
  cutoff timestamptz := now() - make_interval(days => greatest(p_days, 1));
begin
  -- Companies whose members are all old anonymous users.
  for c in
    select m.company_id from public.company_members m
    join auth.users u on u.id = m.user_id
    group by m.company_id
    having bool_and(coalesce(u.is_anonymous, false) and u.created_at < cutoff)
  loop
    delete from public.project_risks where company_id = c;
    delete from public.project_market_comps where company_id = c;
    delete from public.project_revenue_items where company_id = c;
    delete from public.project_cost_items where company_id = c;
    delete from public.project_analysis where company_id = c;
    delete from public.project_documents where company_id = c;
    delete from public.payments where company_id = c;
    delete from public.invoice_items where company_id = c;
    delete from public.invoices where company_id = c;
    delete from public.documents where company_id = c;
    delete from public.project_progress where company_id = c;
    delete from public.projects where company_id = c;
    delete from public.suppliers where company_id = c;
    delete from public.companies where id = c;
    n := n + 1;
  end loop;
  delete from auth.users where is_anonymous and created_at < cutoff;
  return n;
end $$;

-- Only the database itself (cron / SQL editor) may run it — never the app's users.
revoke all on function public.cleanup_demo_accounts(int) from public, anon, authenticated;

-- Schedule it nightly at 3am UTC if pg_cron can be enabled; otherwise skip quietly
-- (it can still be run by hand: select public.cleanup_demo_accounts();).
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('cleanup-demo-accounts', '0 3 * * *', 'select public.cleanup_demo_accounts()');
exception when others then
  raise notice 'pg_cron not available; run select public.cleanup_demo_accounts(); manually when needed.';
end $$;
