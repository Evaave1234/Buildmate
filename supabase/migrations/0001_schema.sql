-- =============================================================================
-- BuildMate — AI Construction Management Assistant
-- Database schema for Supabase (PostgreSQL 15+)
--
-- Design principles
--   * Every business table carries company_id; row-level security (RLS) limits
--     each user to the companies they belong to.
--   * An INVOICE is money owed. A PAYMENT is money actually paid. They are kept
--     in separate tables and balances are always derived, never stored.
--   * AI extraction results are stored as DRAFT invoices. Only invoices the user
--     has reviewed and confirmed (status = 'confirmed') count in any financial
--     figure.
--   * Financial figures are computed in views so the dashboard, project pages,
--     and AI assistant all read the same numbers.
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- Companies & membership
-- -----------------------------------------------------------------------------
create table public.companies (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  gst_number    text,
  address       text,
  phone         text,
  email         text,
  currency      text not null default 'NZD',
  gst_rate      numeric(5,4) not null default 0.15,
  timezone      text not null default 'Pacific/Auckland',
  default_payment_terms_days int not null default 20,
  created_at    timestamptz not null default now()
);

create table public.company_members (
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       text not null default 'owner' check (role in ('owner','member')),
  created_at timestamptz not null default now(),
  primary key (company_id, user_id)
);
create index on public.company_members(user_id);

-- Companies the signed-in user belongs to. SECURITY DEFINER so RLS policies can
-- call it without recursing into company_members' own policy.
create or replace function public.user_company_ids()
returns setof uuid
language sql stable security definer set search_path = public
as $$
  select company_id from public.company_members where user_id = auth.uid()
$$;

-- -----------------------------------------------------------------------------
-- Projects
-- -----------------------------------------------------------------------------
create table public.projects (
  id                       uuid primary key default gen_random_uuid(),
  company_id               uuid not null references public.companies(id) on delete cascade,
  name                     text not null,
  address                  text,
  client_name              text,
  reference                text,              -- project reference / job number
  start_date               date,
  expected_completion_date date,
  actual_completion_date   date,
  status                   text not null default 'in_progress'
                           check (status in ('planning','in_progress','on_hold','delayed','completed')),
  budget                   numeric(14,2) not null default 0 check (budget >= 0),
  contract_value           numeric(14,2) not null default 0 check (contract_value >= 0),
  current_stage            text not null default 'Planning and Consent',
  completion_percent       int  not null default 0 check (completion_percent between 0 and 100),
  notes                    text,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
create index on public.projects(company_id);

-- -----------------------------------------------------------------------------
-- Suppliers
-- -----------------------------------------------------------------------------
create or replace function public.normalize_name(p text)
returns text language sql immutable as $$
  select nullif(
    regexp_replace(
      regexp_replace(lower(coalesce(p,'')), '\m(limited|ltd|nz|new zealand|co|company|the)\M', '', 'g'),
      '[^a-z0-9]+', '', 'g'),
    '')
$$;

create table public.suppliers (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references public.companies(id) on delete cascade,
  name            text not null,
  normalized_name text generated always as (public.normalize_name(name)) stored,
  gst_number      text,
  email           text,
  phone           text,
  default_category text,
  created_at      timestamptz not null default now(),
  unique (company_id, normalized_name)
);

-- -----------------------------------------------------------------------------
-- Documents (uploaded files in Supabase Storage bucket "documents")
-- -----------------------------------------------------------------------------
create table public.documents (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies(id) on delete cascade,
  storage_path text not null unique,          -- "<company_id>/<uuid>.<ext>"
  file_name    text not null,
  mime_type    text not null,
  size_bytes   bigint,
  uploaded_by  uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index on public.documents(company_id);

-- -----------------------------------------------------------------------------
-- Invoices
-- -----------------------------------------------------------------------------
create table public.invoices (
  id                    uuid primary key default gen_random_uuid(),
  company_id            uuid not null references public.companies(id) on delete cascade,
  document_id           uuid references public.documents(id) on delete set null,
  status                text not null default 'draft' check (status in ('draft','confirmed')),
  extraction_status     text not null default 'pending'
                        check (extraction_status in ('pending','processing','done','failed','manual')),
  extraction_error      text,
  extracted_data        jsonb,                -- raw AI output, kept for audit
  -- who / what
  supplier_id           uuid references public.suppliers(id) on delete restrict,
  supplier_name         text,                 -- as read from the document (draft) / confirmed name
  supplier_gst_number   text,
  invoice_number        text,
  invoice_date          date,
  due_date              date,
  customer_name         text,
  project_reference_text text,                -- project name/number as printed on the invoice
  description           text,
  payment_terms         text,
  -- allocation: either a project, or a company (overhead) expense
  allocation            text not null default 'company' check (allocation in ('project','company')),
  project_id            uuid references public.projects(id) on delete set null,
  -- money (NZD)
  subtotal              numeric(14,2) not null default 0,
  gst_amount            numeric(14,2) not null default 0,
  gst_rate              numeric(5,4),
  total                 numeric(14,2) not null default 0,
  amount_applied        numeric(14,2) not null default 0,  -- already paid/credited per the invoice
  created_by            uuid references auth.users(id) on delete set null,
  created_at            timestamptz not null default now(),
  confirmed_at          timestamptz
);
create index on public.invoices(company_id, status);
create index on public.invoices(project_id);
create index on public.invoices(supplier_id);
-- Hard duplicate guard: the same supplier invoice number can only be confirmed once.
create unique index invoices_unique_supplier_number
  on public.invoices(company_id, supplier_id, lower(invoice_number))
  where status = 'confirmed' and invoice_number is not null;

create table public.invoice_items (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  invoice_id  uuid not null references public.invoices(id) on delete cascade,
  sort_order  int not null default 0,
  description text not null,
  quantity    numeric(14,4),
  unit_price  numeric(14,4),
  line_total  numeric(14,2) not null,
  category    text not null default 'Other Expenses'
);
create index on public.invoice_items(invoice_id);

-- -----------------------------------------------------------------------------
-- Payments (money actually paid against an invoice)
-- -----------------------------------------------------------------------------
create table public.payments (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies(id) on delete cascade,
  invoice_id   uuid not null references public.invoices(id) on delete cascade,
  payment_date date not null,
  amount       numeric(14,2) not null check (amount > 0),
  method       text,               -- bank transfer, card, cash...
  reference    text,
  note         text,
  created_by   uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index on public.payments(invoice_id);
create index on public.payments(company_id, payment_date);

-- Payments only against confirmed invoices, never more than the outstanding balance.
create or replace function public.check_payment()
returns trigger language plpgsql as $$
declare
  v_total  numeric;
  v_status text;
  v_company uuid;
  v_paid   numeric;
begin
  select total, status, company_id into v_total, v_status, v_company
  from public.invoices where id = new.invoice_id for update;
  if v_status is distinct from 'confirmed' then
    raise exception 'PAYMENT_ON_UNCONFIRMED_INVOICE: confirm the invoice before recording payments';
  end if;
  if new.company_id <> v_company then
    raise exception 'PAYMENT_COMPANY_MISMATCH';
  end if;
  select coalesce(sum(amount),0) into v_paid from public.payments
   where invoice_id = new.invoice_id and id <> new.id;
  if v_paid + new.amount > v_total + 0.005 then
    raise exception 'OVERPAYMENT: payment of % exceeds outstanding balance of %',
      new.amount, round(v_total - v_paid, 2);
  end if;
  return new;
end $$;

create trigger payments_check before insert or update on public.payments
for each row execute function public.check_payment();

-- -----------------------------------------------------------------------------
-- Project progress updates
-- -----------------------------------------------------------------------------
create table public.project_progress (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid not null references public.companies(id) on delete cascade,
  project_id         uuid not null references public.projects(id) on delete cascade,
  stage              text not null,
  completion_percent int not null check (completion_percent between 0 and 100),
  note               text,
  update_date        date not null default current_date,
  created_by         uuid references auth.users(id) on delete set null,
  created_at         timestamptz not null default now()
);
create index on public.project_progress(project_id, update_date desc);

-- The latest progress update becomes the project's current stage / percentage.
create or replace function public.apply_progress_update()
returns trigger language plpgsql as $$
begin
  if not exists (
    select 1 from public.project_progress
     where project_id = new.project_id and id <> new.id and update_date > new.update_date
  ) then
    update public.projects set
      current_stage      = new.stage,
      completion_percent = new.completion_percent,
      status = case
                 when new.stage = 'Completed' or new.completion_percent = 100 then 'completed'
                 when status in ('planning','completed') then 'in_progress'
                 else status end,
      actual_completion_date = case
                 when new.stage = 'Completed' or new.completion_percent = 100
                 then coalesce(actual_completion_date, new.update_date) else null end,
      updated_at = now()
    where id = new.project_id;
  end if;
  return new;
end $$;

create trigger project_progress_apply after insert on public.project_progress
for each row execute function public.apply_progress_update();

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger projects_touch before update on public.projects
for each row execute function public.touch_updated_at();

-- A project that has confirmed invoices cannot be deleted (its costs would be lost).
create or replace function public.guard_project_delete()
returns trigger language plpgsql as $$
begin
  -- deleting the whole company (cascade) is allowed
  if not exists (select 1 from public.companies where id = old.company_id) then return old; end if;
  if exists (select 1 from public.invoices where project_id = old.id and status = 'confirmed') then
    raise exception 'PROJECT_HAS_INVOICES: move or delete this project''s invoices first';
  end if;
  return old;
end $$;
create trigger projects_guard_delete before delete on public.projects
for each row execute function public.guard_project_delete();

-- =============================================================================
-- Views — the single source of truth for every financial figure.
-- security_invoker = true makes the views respect the caller's RLS.
-- =============================================================================

-- Per-invoice balance and payment status.
create or replace view public.invoice_balances with (security_invoker = true) as
select
  i.*,
  coalesce(s.name, i.supplier_name)                       as supplier_display_name,
  p.name                                                  as project_name,
  coalesce(pay.paid_total, 0)::numeric(14,2)              as paid_total,
  (i.total - coalesce(pay.paid_total, 0))::numeric(14,2)  as outstanding,
  pay.last_payment_date,
  case
    when i.total - coalesce(pay.paid_total, 0) <= 0.004 then 'paid'
    when i.due_date is not null
         and i.due_date < (now() at time zone c.timezone)::date then 'overdue'
    when coalesce(pay.paid_total, 0) > 0 then 'partially_paid'
    else 'unpaid'
  end as payment_status
from public.invoices i
join public.companies c on c.id = i.company_id
left join public.suppliers s on s.id = i.supplier_id
left join public.projects  p on p.id = i.project_id
left join lateral (
  select sum(amount) as paid_total, max(payment_date) as last_payment_date
  from public.payments where invoice_id = i.id
) pay on true;

-- Expense lines: confirmed invoice items with the invoice's GST shared out
-- proportionally, so category totals always reconcile to invoice totals.
create or replace view public.expense_lines with (security_invoker = true) as
with item_share as (
  select it.*,
         case when sum(it.line_total) over (partition by it.invoice_id) = 0 then 0
              else it.line_total / sum(it.line_total) over (partition by it.invoice_id)
         end as share
  from public.invoice_items it
)
select
  it.id, it.company_id, it.invoice_id, it.description, it.quantity, it.unit_price,
  it.line_total, it.category,
  round(i.subtotal * it.share, 2)    as amount_excl_gst,
  round(i.gst_amount * it.share, 2)  as gst_amount,
  round(i.total * it.share, 2)       as amount_incl_gst,
  i.invoice_number, i.invoice_date, i.allocation, i.project_id,
  p.name as project_name,
  i.supplier_id, coalesce(s.name, i.supplier_name) as supplier_name
from item_share it
join public.invoices i on i.id = it.invoice_id and i.status = 'confirmed'
left join public.projects p on p.id = i.project_id
left join public.suppliers s on s.id = i.supplier_id;

-- Per-project financials and progress.
create or replace view public.project_financials with (security_invoker = true) as
select
  p.*,
  coalesce(f.invoice_count, 0)                                   as invoice_count,
  coalesce(f.total_expenses, 0)::numeric(14,2)                   as total_expenses,
  coalesce(f.total_expenses_excl_gst, 0)::numeric(14,2)          as total_expenses_excl_gst,
  coalesce(f.total_paid, 0)::numeric(14,2)                       as total_paid,
  (coalesce(f.total_expenses, 0) - coalesce(f.total_paid, 0))::numeric(14,2) as outstanding_expenses,
  (p.budget - coalesce(f.total_expenses, 0))::numeric(14,2)      as remaining_budget,
  (p.contract_value - coalesce(f.total_expenses, 0))::numeric(14,2) as estimated_profit,
  case when p.budget > 0 then round(coalesce(f.total_expenses,0) / p.budget * 100, 1) end as budget_used_percent,
  (p.status = 'delayed'
    or (p.status <> 'completed' and p.expected_completion_date is not null
        and p.expected_completion_date < (now() at time zone c.timezone)::date)) as is_delayed,
  lp.note        as latest_progress_note,
  lp.update_date as latest_progress_date
from public.projects p
join public.companies c on c.id = p.company_id
left join lateral (
  select count(*) as invoice_count,
         sum(ib.total) as total_expenses,
         sum(ib.subtotal) as total_expenses_excl_gst,
         sum(ib.paid_total) as total_paid
  from public.invoice_balances ib
  where ib.project_id = p.id and ib.status = 'confirmed'
) f on true
left join lateral (
  select note, update_date from public.project_progress pp
  where pp.project_id = p.id order by update_date desc, created_at desc limit 1
) lp on true;

-- Recent activity feed.
create or replace view public.recent_activity with (security_invoker = true) as
select i.company_id, 'invoice'::text as kind, i.id as ref_id, i.confirmed_at as occurred_at,
       coalesce(i.supplier_name, 'Invoice') || ' — ' || coalesce(i.invoice_number, 'no number') as title,
       i.total as amount, i.project_id, p.name as project_name
from public.invoices i left join public.projects p on p.id = i.project_id
where i.status = 'confirmed'
union all
select pay.company_id, 'payment', pay.invoice_id, pay.created_at,
       'Payment to ' || coalesce(i.supplier_name, 'supplier') || ' (' || coalesce(i.invoice_number,'') || ')',
       pay.amount, i.project_id, p.name
from public.payments pay join public.invoices i on i.id = pay.invoice_id
left join public.projects p on p.id = i.project_id
union all
select pp.company_id, 'progress', pp.project_id, pp.created_at,
       pp.stage || ' · ' || pp.completion_percent || '%' || coalesce(' — ' || pp.note, ''),
       null, pp.project_id, p.name
from public.project_progress pp join public.projects p on p.id = pp.project_id;

-- =============================================================================
-- Row-level security
-- =============================================================================
alter table public.companies        enable row level security;
alter table public.company_members  enable row level security;
alter table public.projects         enable row level security;
alter table public.suppliers        enable row level security;
alter table public.documents        enable row level security;
alter table public.invoices         enable row level security;
alter table public.invoice_items    enable row level security;
alter table public.payments         enable row level security;
alter table public.project_progress enable row level security;

create policy "members read company" on public.companies
  for select using (id in (select public.user_company_ids()));
create policy "members update company" on public.companies
  for update using (id in (select public.user_company_ids()))
  with check (id in (select public.user_company_ids()));

create policy "read own memberships" on public.company_members
  for select using (user_id = auth.uid());

do $$
declare t text;
begin
  foreach t in array array['projects','suppliers','documents','invoices',
                           'invoice_items','payments','project_progress']
  loop
    execute format(
      'create policy "company access" on public.%I for all
         using (company_id in (select public.user_company_ids()))
         with check (company_id in (select public.user_company_ids()))', t);
  end loop;
end $$;

-- =============================================================================
-- RPC functions
-- =============================================================================

-- Onboarding: create a company and make the caller its owner.
create or replace function public.create_company(p_name text, p_gst_number text default null)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
  select company_id into v_id from public.company_members where user_id = auth.uid() limit 1;
  if v_id is not null then return v_id; end if;
  insert into public.companies(name, gst_number) values (trim(p_name), nullif(trim(p_gst_number),''))
  returning id into v_id;
  insert into public.company_members(company_id, user_id, role) values (v_id, auth.uid(), 'owner');
  return v_id;
end $$;

-- Find possible duplicates of an invoice before it is confirmed.
create or replace function public.find_duplicate_invoices(
  p_invoice_id uuid, p_supplier_name text, p_invoice_number text,
  p_invoice_date date, p_total numeric)
returns table (id uuid, supplier_name text, invoice_number text, invoice_date date,
               total numeric, match_type text)
language sql stable security invoker set search_path = public
as $$
  with me as (select company_id from public.invoices where id = p_invoice_id)
  select i.id, coalesce(s.name, i.supplier_name), i.invoice_number, i.invoice_date, i.total,
    case
      when public.normalize_name(coalesce(s.name, i.supplier_name)) = public.normalize_name(p_supplier_name)
       and lower(trim(i.invoice_number)) = lower(trim(p_invoice_number))
        then 'exact'          -- same supplier + same invoice number
      else 'possible'         -- same supplier/date/total, or same number + total
    end
  from public.invoices i
  join me on me.company_id = i.company_id
  left join public.suppliers s on s.id = i.supplier_id
  where i.status = 'confirmed' and i.id <> p_invoice_id
    and (
      (public.normalize_name(coalesce(s.name, i.supplier_name)) = public.normalize_name(p_supplier_name)
         and lower(trim(i.invoice_number)) = lower(trim(p_invoice_number)))
      or (public.normalize_name(coalesce(s.name, i.supplier_name)) = public.normalize_name(p_supplier_name)
         and i.invoice_date = p_invoice_date and abs(i.total - p_total) < 0.01)
      or (lower(trim(i.invoice_number)) = lower(trim(p_invoice_number))
         and abs(i.total - p_total) < 0.01)
    )
$$;

-- Confirm a reviewed draft invoice. Runs in one transaction:
-- supplier upsert -> duplicate check -> invoice update -> line items ->
-- "amount already applied" recorded as a payment.
-- p: { supplier_name, supplier_gst_number, invoice_number, invoice_date, due_date,
--      customer_name, project_reference_text, description, payment_terms,
--      allocation, project_id, subtotal, gst_amount, gst_rate, total,
--      amount_applied, items: [{description, quantity, unit_price, line_total, category}] }
create or replace function public.confirm_invoice(p_invoice_id uuid, p jsonb, p_force boolean default false)
returns uuid
language plpgsql security invoker set search_path = public
as $$
declare
  v_inv        public.invoices;
  v_supplier   uuid;
  v_project    uuid := nullif(p->>'project_id','')::uuid;
  v_alloc      text := coalesce(p->>'allocation', case when v_project is null then 'company' else 'project' end);
  v_total      numeric := round(coalesce((p->>'total')::numeric, 0), 2);
  v_applied    numeric := round(coalesce((p->>'amount_applied')::numeric, 0), 2);
  v_item       jsonb;
  v_n          int := 0;
  v_dup        record;
begin
  select * into v_inv from public.invoices where id = p_invoice_id for update;
  if not found then raise exception 'INVOICE_NOT_FOUND'; end if;
  if v_inv.status = 'confirmed' then raise exception 'ALREADY_CONFIRMED'; end if;
  if coalesce(trim(p->>'supplier_name'),'') = '' then raise exception 'SUPPLIER_REQUIRED'; end if;
  if v_total < 0 then raise exception 'INVALID_TOTAL'; end if;
  if v_applied < 0 or v_applied > v_total + 0.005 then raise exception 'INVALID_AMOUNT_APPLIED'; end if;
  if v_alloc = 'project' and v_project is null then raise exception 'PROJECT_REQUIRED'; end if;
  if v_alloc = 'company' then v_project := null; end if;
  if v_project is not null and not exists
     (select 1 from public.projects where id = v_project and company_id = v_inv.company_id) then
    raise exception 'PROJECT_NOT_FOUND';
  end if;

  -- duplicates
  for v_dup in select * from public.find_duplicate_invoices(
      p_invoice_id, p->>'supplier_name', p->>'invoice_number',
      nullif(p->>'invoice_date','')::date, v_total)
  loop
    if v_dup.match_type = 'exact' then
      raise exception 'DUPLICATE_INVOICE: % invoice % is already recorded', v_dup.supplier_name, v_dup.invoice_number;
    elsif not p_force then
      raise exception 'POSSIBLE_DUPLICATE: similar to % invoice % (% , $%)',
        v_dup.supplier_name, coalesce(v_dup.invoice_number,'?'), v_dup.invoice_date, v_dup.total;
    end if;
  end loop;

  -- supplier upsert (matched on normalised name, e.g. "CMW Geotechnical NZ Ltd" = "CMW Geotechnical NZ Limited")
  select id into v_supplier from public.suppliers
   where company_id = v_inv.company_id and normalized_name = public.normalize_name(p->>'supplier_name');
  if v_supplier is null then
    insert into public.suppliers(company_id, name, gst_number)
    values (v_inv.company_id, trim(p->>'supplier_name'), nullif(trim(p->>'supplier_gst_number'),''))
    returning id into v_supplier;
  else
    update public.suppliers set gst_number = coalesce(gst_number, nullif(trim(p->>'supplier_gst_number'),''))
     where id = v_supplier;
  end if;

  update public.invoices set
    status                 = 'confirmed',
    confirmed_at           = now(),
    supplier_id            = v_supplier,
    supplier_name          = trim(p->>'supplier_name'),
    supplier_gst_number    = nullif(trim(p->>'supplier_gst_number'),''),
    invoice_number         = nullif(trim(p->>'invoice_number'),''),
    invoice_date           = nullif(p->>'invoice_date','')::date,
    due_date               = nullif(p->>'due_date','')::date,
    customer_name          = nullif(trim(p->>'customer_name'),''),
    project_reference_text = nullif(trim(p->>'project_reference_text'),''),
    description            = nullif(trim(p->>'description'),''),
    payment_terms          = nullif(trim(p->>'payment_terms'),''),
    allocation             = v_alloc,
    project_id             = v_project,
    subtotal               = round(coalesce((p->>'subtotal')::numeric, 0), 2),
    gst_amount             = round(coalesce((p->>'gst_amount')::numeric, 0), 2),
    gst_rate               = nullif(p->>'gst_rate','')::numeric,
    total                  = v_total,
    amount_applied         = v_applied
  where id = p_invoice_id;

  delete from public.invoice_items where invoice_id = p_invoice_id;
  for v_item in select * from jsonb_array_elements(coalesce(p->'items','[]'::jsonb)) loop
    if coalesce(trim(v_item->>'description'),'') = '' and coalesce((v_item->>'line_total')::numeric,0) = 0 then
      continue;
    end if;
    insert into public.invoice_items(company_id, invoice_id, sort_order, description, quantity, unit_price, line_total, category)
    values (v_inv.company_id, p_invoice_id, v_n,
            coalesce(nullif(trim(v_item->>'description'),''), 'Item'),
            nullif(v_item->>'quantity','')::numeric,
            nullif(v_item->>'unit_price','')::numeric,
            round(coalesce((v_item->>'line_total')::numeric, 0), 2),
            coalesce(nullif(v_item->>'category',''), 'Other Expenses'));
    v_n := v_n + 1;
  end loop;
  -- every confirmed invoice has at least one expense line
  if v_n = 0 then
    insert into public.invoice_items(company_id, invoice_id, description, line_total, category)
    values (v_inv.company_id, p_invoice_id,
            coalesce(nullif(trim(p->>'description'),''), 'Invoice total'),
            round(coalesce((p->>'subtotal')::numeric, v_total), 2),
            coalesce(nullif(p->>'category',''), 'Other Expenses'));
  end if;

  -- money already paid/credited according to the invoice itself
  if v_applied > 0 then
    insert into public.payments(company_id, invoice_id, payment_date, amount, method, note, created_by)
    values (v_inv.company_id, p_invoice_id,
            coalesce(nullif(p->>'invoice_date','')::date, current_date),
            v_applied, 'Applied on invoice', 'Amount already paid/applied as shown on the invoice', auth.uid());
  end if;

  return p_invoice_id;
end $$;

-- =============================================================================
-- Storage: private "documents" bucket, files stored under "<company_id>/..."
-- =============================================================================
insert into storage.buckets (id, name, public)
values ('documents', 'documents', false)
on conflict (id) do nothing;

create policy "company read documents" on storage.objects for select
  using (bucket_id = 'documents'
         and (storage.foldername(name))[1] in (select c::text from public.user_company_ids() as c));
create policy "company upload documents" on storage.objects for insert
  with check (bucket_id = 'documents'
         and (storage.foldername(name))[1] in (select c::text from public.user_company_ids() as c));
create policy "company delete documents" on storage.objects for delete
  using (bucket_id = 'documents'
         and (storage.foldername(name))[1] in (select c::text from public.user_company_ids() as c));

grant execute on function public.create_company(text, text) to authenticated;
grant execute on function public.confirm_invoice(uuid, jsonb, boolean) to authenticated;
grant execute on function public.find_duplicate_invoices(uuid, text, text, date, numeric) to authenticated;
