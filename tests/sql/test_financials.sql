-- Database tests (PRD Phase 5). Run with:  npm run test:db
-- Each check raises an exception on failure, so the run stops at the first error.
\set ON_ERROR_STOP 1
grant all on all tables in schema public to authenticated;
grant all on all sequences in schema public to authenticated;
grant all on storage.objects, storage.buckets to authenticated;

insert into auth.users values
  ('11111111-1111-1111-1111-111111111111', 'owner@kiwibuild.co.nz'),
  ('22222222-2222-2222-2222-222222222222', 'other@elsewhere.co.nz');

create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: %', msg; end if;
  raise notice 'pass: %', msg;
end $$;

-- ---------- act as user A ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);

select pg_temp.ok(public.create_company('Kiwi Build Ltd', '123-456-789') is not null, 'company created');
select pg_temp.ok((select count(*) from public.companies) = 1, 'user sees exactly one company');
select public.seed_sample_data();
select pg_temp.ok((select count(*) from public.projects) = 5, 'sample data: 5 projects');
select pg_temp.ok((select current_stage from public.projects where reference = 'AKL2022-0164') = 'Framing'
                  and (select completion_percent from public.projects where reference = 'AKL2022-0164') = 35,
                  'latest progress update sets stage Framing / 35%');
select pg_temp.ok((select status from public.projects where reference = 'AKL2024-0098') = 'completed',
                  'Completed stage marks project completed');
select pg_temp.ok((select is_delayed from public.project_financials where reference = 'AKL2025-0187'),
                  'project past expected completion is delayed');

-- remember project 1 totals before the test invoices
create temp table before as
  select total_expenses, total_paid, budget, contract_value from public.project_financials where reference = 'AKL2022-0164';

-- ---------- Example 1: CMW Geotechnical (project invoice) ----------
insert into public.invoices(id, company_id, supplier_name, invoice_number, status)
select 'aaaaaaaa-0000-0000-0000-000000000001', id, 'CMW Geotechnical NZ Limited', '00067784', 'draft' from public.companies;

select pg_temp.ok((select count(*) from public.invoice_balances where status='confirmed'
                   and id='aaaaaaaa-0000-0000-0000-000000000001') = 0, 'draft is not a financial record');

select public.confirm_invoice('aaaaaaaa-0000-0000-0000-000000000001', jsonb_build_object(
  'supplier_name','CMW Geotechnical NZ Limited','invoice_number','00067784',
  'invoice_date','2026-11-16','due_date','2026-12-06','payment_terms','20 Days',
  'project_reference_text','7 Bonito & 9 Cantina, Bayview — AKL2022-0164','description','Professional services',
  'allocation','project','project_id',(select id from public.projects where reference='AKL2022-0164'),
  'subtotal',1500,'gst_amount',225,'gst_rate',0.15,'total',1725,'amount_applied',0,
  'items', jsonb_build_array(jsonb_build_object('description','Professional services','line_total',1500,'category','Professional Services'))));

select pg_temp.ok((select payment_status from public.invoice_balances where invoice_number='00067784') = 'unpaid'
                  or (select payment_status from public.invoice_balances where invoice_number='00067784') = 'overdue',
                  'CMW invoice is unpaid (or overdue after 6 Dec 2026)');
select pg_temp.ok((select outstanding from public.invoice_balances where invoice_number='00067784') = 1725, 'CMW outstanding 1725');
select pg_temp.ok((select total_expenses from public.project_financials where reference='AKL2022-0164')
                  = (select total_expenses from before) + 1725, 'project total expenses +1725');
select pg_temp.ok((select remaining_budget from public.project_financials where reference='AKL2022-0164')
                  = (select budget - total_expenses - 1725 from before), 'remaining budget = budget - expenses');
select pg_temp.ok((select estimated_profit from public.project_financials where reference='AKL2022-0164')
                  = (select contract_value - total_expenses - 1725 from before), 'estimated profit = revenue - expenses');

-- partial payment: 500 of 1725
insert into public.payments(company_id, invoice_id, payment_date, amount)
select company_id, id, '2026-11-25', 500 from public.invoices where invoice_number='00067784';
select pg_temp.ok((select outstanding from public.invoice_balances where invoice_number='00067784') = 1225, 'partial payment: outstanding 1225');
select pg_temp.ok((select payment_status from public.invoice_balances where invoice_number='00067784') = 'partially_paid', 'status partially_paid');

-- overpayment is rejected
do $$ begin
  insert into public.payments(company_id, invoice_id, payment_date, amount)
  select company_id, id, '2026-11-25', 1300 from public.invoices where invoice_number='00067784';
  raise exception 'FAIL: overpayment accepted';
exception when others then
  if sqlerrm not like 'OVERPAYMENT%' then raise; end if;
  raise notice 'pass: overpayment rejected';
end $$;

-- pay the rest -> paid
insert into public.payments(company_id, invoice_id, payment_date, amount)
select company_id, id, '2026-11-26', 1225 from public.invoices where invoice_number='00067784';
select pg_temp.ok((select payment_status from public.invoice_balances where invoice_number='00067784') = 'paid', 'fully paid -> paid');

-- ---------- duplicates ----------
insert into public.invoices(id, company_id, supplier_name, invoice_number, status)
select 'aaaaaaaa-0000-0000-0000-000000000002', id, 'CMW Geotechnical NZ Ltd', '00067784', 'draft' from public.companies;
select pg_temp.ok((select match_type from public.find_duplicate_invoices('aaaaaaaa-0000-0000-0000-000000000002',
                   'CMW Geotechnical NZ Ltd','00067784','2026-11-16',1725) limit 1) = 'exact',
                  'duplicate found despite "Ltd" vs "Limited"');
do $$ begin
  perform public.confirm_invoice('aaaaaaaa-0000-0000-0000-000000000002',
    '{"supplier_name":"CMW Geotechnical NZ Ltd","invoice_number":"00067784","invoice_date":"2026-11-16","total":1725,"subtotal":1500,"gst_amount":225,"allocation":"company"}', true);
  raise exception 'FAIL: exact duplicate confirmed';
exception when others then
  if sqlerrm not like 'DUPLICATE_INVOICE%' then raise; end if;
  raise notice 'pass: exact duplicate blocked even with force';
end $$;
-- same supplier/date/total but a different number -> warning, overridable
do $$ begin
  perform public.confirm_invoice('aaaaaaaa-0000-0000-0000-000000000002',
    '{"supplier_name":"CMW Geotechnical NZ Ltd","invoice_number":"00067785","invoice_date":"2026-11-16","total":1725,"subtotal":1500,"gst_amount":225,"allocation":"company"}', false);
  raise exception 'FAIL: possible duplicate not flagged';
exception when others then
  if sqlerrm not like 'POSSIBLE_DUPLICATE%' then raise; end if;
  raise notice 'pass: possible duplicate flagged';
end $$;
select public.confirm_invoice('aaaaaaaa-0000-0000-0000-000000000002',
  '{"supplier_name":"CMW Geotechnical NZ Ltd","invoice_number":"00067785","invoice_date":"2026-11-16","total":1725,"subtotal":1500,"gst_amount":225,"allocation":"company"}', true);
select pg_temp.ok((select count(*) from public.suppliers where normalized_name = public.normalize_name('CMW Geotechnical NZ Limited')) = 1,
                  'supplier name variants map to one supplier');
delete from public.invoices where invoice_number = '00067785';

-- ---------- Example 2: R CM C (company expense, two categories) ----------
insert into public.invoices(id, company_id, supplier_name, invoice_number, status)
select 'aaaaaaaa-0000-0000-0000-000000000003', id, 'R CM C Limited', 'INV-008425', 'draft' from public.companies;
select public.confirm_invoice('aaaaaaaa-0000-0000-0000-000000000003', jsonb_build_object(
  'supplier_name','R CM C Limited','invoice_number','INV-008425','invoice_date','2026-10-28','due_date','2026-11-11',
  'description','GST Aug-Sept & Disbursement','allocation','company',
  'subtotal',422,'gst_amount',63.30,'gst_rate',0.15,'total',485.30,'amount_applied',0,
  'items', jsonb_build_array(
     jsonb_build_object('description','Preparation of GST return for the period 1/8/2026 to 30/9/2026','line_total',352,'category','Accounting Services'),
     jsonb_build_object('description','Xero Subscriptions ($35.00 x 2)','quantity',2,'unit_price',35,'line_total',70,'category','Software Subscriptions'))));
select pg_temp.ok((select project_id is null and allocation='company' from public.invoices where invoice_number='INV-008425'), 'R CM C is a company expense');
select pg_temp.ok((select sum(amount_incl_gst) from public.expense_lines where invoice_number='INV-008425') = 485.30, 'expense lines reconcile to 485.30');
select pg_temp.ok((select amount_excl_gst from public.expense_lines where invoice_number='INV-008425' and category='Accounting Services') = 352, 'accounting 352 ex GST');
select pg_temp.ok((select gst_amount from public.expense_lines where invoice_number='INV-008425' and category='Software Subscriptions') = 10.50, 'software share of GST 10.50');
select pg_temp.ok((select payment_status from public.invoice_balances where invoice_number='INV-008425') in ('unpaid','overdue'), 'R CM C unpaid/overdue');
select pg_temp.ok((select count(*) from public.project_financials where total_expenses::text like '%485.3%') = 0, 'company expense not in any project');

-- amount already applied on the invoice becomes a payment
insert into public.invoices(id, company_id, supplier_name, invoice_number, status)
select 'aaaaaaaa-0000-0000-0000-000000000004', id, 'Bunnings Warehouse', 'BW-77777', 'draft' from public.companies;
select public.confirm_invoice('aaaaaaaa-0000-0000-0000-000000000004',
  '{"supplier_name":"Bunnings Warehouse","invoice_number":"BW-77777","invoice_date":"2026-11-20","subtotal":100,"gst_amount":15,"total":115,"amount_applied":40,"allocation":"company"}');
select pg_temp.ok((select outstanding from public.invoice_balances where invoice_number='BW-77777') = 75, 'amount applied 40 -> outstanding 75');
select pg_temp.ok((select count(*) from public.invoice_items where invoice_id='aaaaaaaa-0000-0000-0000-000000000004') = 1, 'invoice without line items gets one expense line');

-- project with invoices cannot be deleted
do $$ begin
  delete from public.projects where reference = 'AKL2022-0164';
  raise exception 'FAIL: project with invoices deleted';
exception when others then
  if sqlerrm not like 'PROJECT_HAS_INVOICES%' then raise; end if;
  raise notice 'pass: project with invoices protected';
end $$;

-- project invoice without a project is rejected
insert into public.invoices(id, company_id, supplier_name, status)
select 'aaaaaaaa-0000-0000-0000-000000000005', id, 'Mystery Supplier', 'draft' from public.companies;
do $$ begin
  perform public.confirm_invoice('aaaaaaaa-0000-0000-0000-000000000005','{"supplier_name":"Mystery","total":10,"allocation":"project"}');
  raise exception 'FAIL: project allocation without project accepted';
exception when others then
  if sqlerrm not like 'PROJECT_REQUIRED%' then raise; end if;
  raise notice 'pass: project allocation requires a project';
end $$;

-- dashboard totals reconcile
select pg_temp.ok(
  (select sum(total) from public.invoice_balances where status='confirmed')
  = (select sum(amount_incl_gst) from public.expense_lines) , 'expense lines reconcile to invoice totals');
select pg_temp.ok(
  (select sum(outstanding) from public.invoice_balances where status='confirmed')
  = (select sum(total) from public.invoices where status='confirmed') - (select sum(amount) from public.payments),
  'outstanding = invoices - payments');

-- ---------- act as user B: isolation ----------
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
select pg_temp.ok((select count(*) from public.invoices) = 0, 'RLS: other user sees no invoices');
select pg_temp.ok((select count(*) from public.project_financials) = 0, 'RLS: other user sees no projects (via view)');
select pg_temp.ok((select count(*) from public.expense_lines) = 0, 'RLS: other user sees no expenses (via view)');
select public.create_company('Other Builders', null);
do $$ begin
  insert into public.payments(company_id, invoice_id, payment_date, amount)
  values ((select id from public.companies), 'aaaaaaaa-0000-0000-0000-000000000003', current_date, 10);
  raise exception 'FAIL: cross-company payment accepted';
exception when others then
  if sqlerrm like 'FAIL%' then raise; end if;
  raise notice 'pass: cannot pay another company''s invoice (%)', split_part(sqlerrm, ':', 1);
end $$;

-- ---------- reset ----------
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
select public.reset_company_data();
select pg_temp.ok((select count(*) from public.projects) = 0 and (select count(*) from public.invoices) = 0, 'reset clears company data');
select public.seed_sample_data();
reset role;
\echo ALL DATABASE TESTS PASSED

-- ---------- reporting functions ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
select pg_temp.ok((select amount_incl_gst from public.spend_summary('none')) =
                  (select sum(total) from public.invoices where status='confirmed'), 'spend_summary total = invoice totals');
select pg_temp.ok((select sum(amount_incl_gst) from public.spend_summary('category')) =
                  (select amount_incl_gst from public.spend_summary('none')), 'category breakdown sums to total');
select pg_temp.ok((select count(*) from public.spend_summary('none', null, null, 'Bonito')) = 1
                  and (select amount_incl_gst from public.spend_summary('none', null, null, 'Bonito')) =
                      (select total_expenses from public.project_financials where reference='AKL2022-0164'), 'project filter by name matches project total');
select pg_temp.ok(((public.dashboard_summary())->>'total_expenses')::numeric =
                  ((public.dashboard_summary())->>'project_expenses')::numeric + ((public.dashboard_summary())->>'company_expenses')::numeric,
                  'dashboard: total = project + company expenses');
select pg_temp.ok(((public.dashboard_summary())->>'delayed_projects')::int = 1, 'dashboard: 1 delayed project');
reset role;
\echo REPORTING TESTS PASSED

-- ---------- reopen / reallocate ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
insert into public.invoices(id, company_id, supplier_name, invoice_number, status)
select 'aaaaaaaa-0000-0000-0000-000000000009', id, 'Test Supplier', 'T-1', 'draft' from public.companies;
select public.confirm_invoice('aaaaaaaa-0000-0000-0000-000000000009',
  '{"supplier_name":"Test Supplier","invoice_number":"T-1","invoice_date":"2026-11-20","subtotal":100,"gst_amount":15,"total":115,"amount_applied":15,"allocation":"company"}');
select public.reallocate_invoice('aaaaaaaa-0000-0000-0000-000000000009', (select id from public.projects where reference='AKL2025-0211'));
select pg_temp.ok((select allocation from public.invoices where id='aaaaaaaa-0000-0000-0000-000000000009') = 'project', 'reallocate to project');
select public.reopen_invoice('aaaaaaaa-0000-0000-0000-000000000009');
select pg_temp.ok((select status from public.invoices where id='aaaaaaaa-0000-0000-0000-000000000009') = 'draft'
  and (select count(*) from public.payments where invoice_id='aaaaaaaa-0000-0000-0000-000000000009') = 0, 'reopen returns invoice to review and drops applied amount');
select public.confirm_invoice('aaaaaaaa-0000-0000-0000-000000000009',
  '{"supplier_name":"Test Supplier","invoice_number":"T-1","invoice_date":"2026-11-20","subtotal":100,"gst_amount":15,"total":115,"amount_applied":0,"allocation":"company"}');
insert into public.payments(company_id, invoice_id, payment_date, amount) select company_id, id, current_date, 50 from public.invoices where id='aaaaaaaa-0000-0000-0000-000000000009';
do $$ begin
  perform public.reopen_invoice('aaaaaaaa-0000-0000-0000-000000000009');
  raise exception 'FAIL: reopened invoice with payments';
exception when others then
  if sqlerrm not like 'INVOICE_HAS_PAYMENTS%' then raise; end if;
  raise notice 'pass: cannot reopen invoice with payments';
end $$;
reset role;
\echo INVOICE OPS TESTS PASSED
