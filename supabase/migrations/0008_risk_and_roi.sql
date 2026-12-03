-- =============================================================================
-- Risk Management & Project ROI.
-- Reuses existing projects / invoices / project_documents data. New tables hold only
-- what BuildMate didn't have yet: extra costs, expected revenue, comparable sales,
-- scenario assumptions, the risk register and cached AI results.
-- All amounts are NZD excluding GST unless a column says otherwise.
-- =============================================================================

-- One row per project: ROI assumptions + cached AI results.
create table if not exists public.project_analysis (
  project_id           uuid primary key references public.projects(id) on delete cascade,
  company_id           uuid not null references public.companies(id) on delete cascade,
  contingency_percent  numeric(5,2) not null default 5 check (contingency_percent between 0 and 100),
  monthly_holding_cost numeric(14,2) not null default 0 check (monthly_holding_cost >= 0), -- interest + holding costs per month of delay
  equity_invested      numeric(14,2) check (equity_invested >= 0),
  scenarios            jsonb not null default '{
    "optimistic":  {"price_change_pct": 5,   "cost_change_pct": -5, "delay_months": 0},
    "base":        {"price_change_pct": 0,   "cost_change_pct": 0,  "delay_months": 0},
    "pessimistic": {"price_change_pct": -10, "cost_change_pct": 10, "delay_months": 6}
  }'::jsonb,
  market_notes         text,           -- user's own market assumptions
  risk_ai_at           timestamptz,    -- last AI risk assessment
  risk_ai_model        text,
  risk_ai_summary      text,
  report_ai_at         timestamptz,    -- last AI overall assessment for the report
  report_ai_model      text,
  report_ai_text       text,
  updated_at           timestamptz not null default now()
);

-- Costs that aren't in uploaded invoices: land, finance, marketing, legal, contingency…
create table if not exists public.project_cost_items (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid not null references public.companies(id) on delete cascade,
  project_id         uuid not null references public.projects(id) on delete cascade,
  category           text not null check (category in ('land','construction','subcontractor','professional','council',
                       'infrastructure','finance','marketing','legal','other')),
  description        text not null,
  amount             numeric(14,2) not null check (amount >= 0),
  status             text not null check (status in ('actual','committed','pending','forecast')),
  cost_date          date,
  source_document_id uuid references public.project_documents(id) on delete set null, -- e.g. the variation it came from
  created_at         timestamptz not null default now()
);
create index if not exists project_cost_items_project_idx on public.project_cost_items(project_id);

-- Expected revenue: units for sale (different prices per type) or other income.
create table if not exists public.project_revenue_items (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid not null references public.companies(id) on delete cascade,
  project_id         uuid not null references public.projects(id) on delete cascade,
  label              text not null,                       -- e.g. "Townhouse A"
  property_type      text,                                -- e.g. "townhouse", "apartment"
  quantity           int  not null default 1 check (quantity > 0),
  price_base         numeric(14,2) not null check (price_base >= 0),
  price_conservative numeric(14,2) check (price_conservative >= 0),
  price_optimistic   numeric(14,2) check (price_optimistic >= 0),
  weekly_rent        numeric(14,2) check (weekly_rent >= 0),
  price_source       text not null default 'manual' check (price_source in ('manual','comps','ai')),
  price_note         text,                                -- AI justification / user note
  created_at         timestamptz not null default now()
);
create index if not exists project_revenue_items_project_idx on public.project_revenue_items(project_id);

-- Comparable sales / asking prices / rents the user entered (no live market feed is connected).
create table if not exists public.project_market_comps (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies(id) on delete cascade,
  project_id    uuid not null references public.projects(id) on delete cascade,
  address       text not null,
  area          text,                 -- suburb / city
  property_type text,
  price_kind    text not null default 'sold' check (price_kind in ('sold','asking','weekly_rent')),
  price         numeric(14,2) not null check (price > 0),
  observed_date date,
  bedrooms      int,
  floor_area    numeric(8,1),
  source        text not null,        -- where the figure came from (e.g. "OneRoof listing", "REINZ report")
  notes         text,
  created_at    timestamptz not null default now()
);
create index if not exists project_market_comps_project_idx on public.project_market_comps(project_id);

-- The risk register. `fingerprint` stops the same issue being recorded twice:
-- rules use a stable key (e.g. "rule:overdue_invoices"), AI risks reuse the id of the
-- existing risk they match. User fields (status, assignee, notes) are never overwritten.
create table if not exists public.project_risks (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid not null references public.companies(id) on delete cascade,
  project_id         uuid not null references public.projects(id) on delete cascade,
  fingerprint        text not null,
  origin             text not null check (origin in ('rule','ai')),
  category           text not null check (category in ('financial','contractual','procurement','operational','market')),
  kind               text not null check (kind in ('existing','emerging','predicted')),
  title              text not null,
  description        text not null,
  evidence           jsonb not null default '[]'::jsonb,  -- [{label, type: invoice|document|project|comp, id}]
  root_cause         text,
  probability        text not null check (probability in ('low','medium','high')),
  impact             text not null check (impact in ('low','medium','high')),
  severity           int  not null check (severity between 1 and 9),  -- probability × impact (1–3 each)
  financial_impact   numeric(14,2),
  financial_note     text,
  recommended_action text,
  horizon_days       int check (horizon_days in (30, 60, 90)),  -- for the Future Risk Forecast
  active             boolean not null default true,              -- false = no longer detected
  status             text not null default 'open' check (status in ('open','reviewed','resolved')),
  assignee           text,
  action_due         date,
  notes              text,
  first_detected_at  timestamptz not null default now(),
  last_detected_at   timestamptz not null default now(),
  resolved_at        timestamptz,
  updated_at         timestamptz not null default now(),
  unique (project_id, fingerprint)
);
create index if not exists project_risks_company_idx on public.project_risks(company_id, severity desc);

-- Row-level security: same "company access" rule as every other table.
do $$
declare t text;
begin
  foreach t in array array['project_analysis','project_cost_items','project_revenue_items','project_market_comps','project_risks']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "company access" on public.%I', t);
    execute format(
      'create policy "company access" on public.%I for all to authenticated
         using (company_id in (select public.user_company_ids()))
         with check (company_id in (select public.user_company_ids()))', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

drop trigger if exists project_analysis_touch on public.project_analysis;
create trigger project_analysis_touch before update on public.project_analysis
for each row execute function public.touch_updated_at();
drop trigger if exists project_risks_touch on public.project_risks;
create trigger project_risks_touch before update on public.project_risks
for each row execute function public.touch_updated_at();

-- Include the new tables when resetting company data.
create or replace function public.reset_company_data()
returns void
language plpgsql security invoker set search_path = public
as $$
declare c uuid;
begin
  select company_id into c from public.company_members where user_id = auth.uid() limit 1;
  if c is null then raise exception 'NO_COMPANY'; end if;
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
end $$;
