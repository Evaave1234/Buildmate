-- =============================================================================
-- Reporting functions shared by the dashboard, Expenses page and AI assistant.
-- Aggregation happens in the database (not in the browser or the AI model), so
-- totals are exact and not limited by API row limits.
-- =============================================================================

-- Spending grouped by category / supplier / project / month / allocation / none.
create or replace function public.spend_summary(
  p_group      text default 'none',
  p_from       date default null,
  p_to         date default null,
  p_project    text default null,   -- project id, name, reference or address (partial match)
  p_supplier   text default null,   -- partial supplier name
  p_category   text default null,   -- partial category name
  p_allocation text default null    -- 'project' | 'company'
)
returns table (group_key text, amount_incl_gst numeric, amount_excl_gst numeric,
               gst_amount numeric, invoice_count bigint, line_count bigint)
language sql stable security invoker set search_path = public
as $$
  select
    case p_group
      when 'category'   then e.category
      when 'supplier'   then e.supplier_name
      when 'project'    then coalesce(e.project_name, 'Company expenses')
      when 'month'      then to_char(e.invoice_date, 'YYYY-MM')
      when 'allocation' then e.allocation
      else 'Total'
    end as group_key,
    sum(e.amount_incl_gst), sum(e.amount_excl_gst), sum(e.gst_amount),
    count(distinct e.invoice_id), count(*)
  from public.expense_lines e
  left join public.projects p on p.id = e.project_id
  where (p_from is null or e.invoice_date >= p_from)
    and (p_to   is null or e.invoice_date <= p_to)
    and (p_supplier is null or e.supplier_name ilike '%' || p_supplier || '%')
    and (p_category is null or e.category ilike '%' || p_category || '%')
    and (p_allocation is null or e.allocation = p_allocation)
    and (p_project is null
         or p.id::text = p_project
         or p.name ilike '%' || p_project || '%'
         or p.reference ilike '%' || p_project || '%'
         or p.address ilike '%' || p_project || '%')
  group by 1
  order by 2 desc nulls last
$$;

-- Company-wide headline numbers for the dashboard.
create or replace function public.dashboard_summary()
returns jsonb
language sql stable security invoker set search_path = public
as $$
  select jsonb_build_object(
    'total_budget',         coalesce((select sum(budget) from public.projects), 0),
    'total_revenue',        coalesce((select sum(contract_value) from public.projects), 0),
    'project_expenses',     coalesce((select sum(total) from public.invoices where status='confirmed' and allocation='project'), 0),
    'company_expenses',     coalesce((select sum(total) from public.invoices where status='confirmed' and allocation='company'), 0),
    'total_expenses',       coalesce((select sum(total) from public.invoices where status='confirmed'), 0),
    'total_gst',            coalesce((select sum(gst_amount) from public.invoices where status='confirmed'), 0),
    'total_paid',           coalesce((select sum(paid_total) from public.invoice_balances where status='confirmed'), 0),
    'total_outstanding',    coalesce((select sum(outstanding) from public.invoice_balances where status='confirmed'), 0),
    'overdue_amount',       coalesce((select sum(outstanding) from public.invoice_balances where status='confirmed' and payment_status='overdue'), 0),
    'overdue_count',        (select count(*) from public.invoice_balances where status='confirmed' and payment_status='overdue'),
    'unpaid_count',         (select count(*) from public.invoice_balances where status='confirmed' and payment_status <> 'paid'),
    'draft_count',          (select count(*) from public.invoices where status='draft'),
    'active_projects',      (select count(*) from public.projects where status <> 'completed'),
    'completed_projects',   (select count(*) from public.projects where status = 'completed'),
    'in_progress_projects', (select count(*) from public.projects where status = 'in_progress'),
    'delayed_projects',     (select count(*) from public.project_financials where is_delayed),
    'remaining_budget',     coalesce((select sum(remaining_budget) from public.project_financials), 0),
    'estimated_profit',     coalesce((select sum(contract_value) from public.projects), 0)
                            - coalesce((select sum(total) from public.invoices where status='confirmed'), 0)
  )
$$;

grant execute on function public.spend_summary(text, date, date, text, text, text, text) to authenticated;
grant execute on function public.dashboard_summary() to authenticated;
