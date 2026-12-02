-- =============================================================================
-- Sample data loader (Settings → "Load sample data").
-- Creates realistic Auckland residential projects, suppliers, confirmed invoices,
-- payments and progress updates for the caller's company. Dates are relative to
-- today so "this month" questions have answers.
-- The two PRD reference invoices (CMW Geotechnical 00067784 and R CM C INV-008425)
-- are deliberately NOT seeded, so you can upload them and test extraction.
-- =============================================================================

create or replace function public._seed_invoice(
  p_company uuid, p_supplier text, p_gst text, p_number text,
  p_days_ago int, p_terms_days int, p_project uuid,
  p_items jsonb, p_paid numeric default 0, p_desc text default null)
returns uuid
language plpgsql security invoker set search_path = public
as $$
declare
  v_id uuid;
  v_sub numeric;
  v_gst numeric;
  v_date date := current_date - p_days_ago;
begin
  select round(sum((x->>'line_total')::numeric), 2) into v_sub from jsonb_array_elements(p_items) x;
  v_gst := round(v_sub * 0.15, 2);
  insert into public.invoices(company_id, supplier_name, invoice_number, invoice_date, status, extraction_status)
  values (p_company, p_supplier, p_number, v_date, 'draft', 'manual') returning id into v_id;
  perform public.confirm_invoice(v_id, jsonb_build_object(
    'supplier_name', p_supplier, 'supplier_gst_number', p_gst,
    'invoice_number', p_number, 'invoice_date', v_date, 'due_date', v_date + p_terms_days,
    'payment_terms', p_terms_days || ' days', 'description', p_desc,
    'allocation', case when p_project is null then 'company' else 'project' end,
    'project_id', p_project,
    'subtotal', v_sub, 'gst_amount', v_gst, 'gst_rate', 0.15, 'total', v_sub + v_gst,
    'amount_applied', 0, 'items', p_items), false);
  if p_paid > 0 then
    insert into public.payments(company_id, invoice_id, payment_date, amount, method)
    values (p_company, v_id, least(current_date, v_date + greatest(p_terms_days - 3, 1)),
            least(p_paid, v_sub + v_gst), 'Bank transfer');
  end if;
  return v_id;
end $$;

create or replace function public.seed_sample_data()
returns void
language plpgsql security invoker set search_path = public
as $$
declare
  c uuid;
  p1 uuid; p2 uuid; p3 uuid; p4 uuid; p5 uuid;
  t date := current_date;
begin
  select company_id into c from public.company_members where user_id = auth.uid() limit 1;
  if c is null then raise exception 'NO_COMPANY'; end if;
  if exists (select 1 from public.projects where company_id = c) then
    raise exception 'SAMPLE_DATA_NEEDS_EMPTY_COMPANY: sample data can only be loaded into a company with no projects';
  end if;

  insert into public.projects(company_id, name, address, client_name, reference, start_date,
    expected_completion_date, status, budget, contract_value, current_stage, completion_percent)
  values (c, '7 Bonito & 9 Cantina, Bayview', '7 Bonito Place & 9 Cantina Avenue, Bayview, Auckland 0629',
          'Chen Family Trust', 'AKL2022-0164', t - 150, t + 190, 'in_progress', 1450000, 1680000, 'Planning and Consent', 0)
  returning id into p1;
  insert into public.projects(company_id, name, address, client_name, reference, start_date,
    expected_completion_date, status, budget, contract_value, current_stage, completion_percent)
  values (c, '12 Kauri Road, Glenfield', '12 Kauri Road, Glenfield, Auckland 0629',
          'Sarah & Tom Williams', 'AKL2025-0211', t - 200, t + 75, 'in_progress', 780000, 905000, 'Planning and Consent', 0)
  returning id into p2;
  insert into public.projects(company_id, name, address, client_name, reference, start_date,
    expected_completion_date, status, budget, contract_value, current_stage, completion_percent)
  values (c, '45 Puriri Street, Takapuna', '45 Puriri Street, Takapuna, Auckland 0622',
          'R. Patel', 'AKL2025-0187', t - 240, t - 10, 'in_progress', 420000, 495000, 'Planning and Consent', 0)
  returning id into p3;
  insert into public.projects(company_id, name, address, client_name, reference, start_date,
    expected_completion_date, status, budget, contract_value, current_stage, completion_percent)
  values (c, '3 Harbour View Lane, Hobsonville', '3 Harbour View Lane, Hobsonville Point, Auckland 0618',
          'Mere & James Ngata', 'AKL2024-0098', t - 330, t - 60, 'in_progress', 650000, 760000, 'Planning and Consent', 0)
  returning id into p4;
  insert into public.projects(company_id, name, address, client_name, reference, start_date,
    expected_completion_date, status, budget, contract_value, current_stage, completion_percent)
  values (c, '88 Rata Crescent, Albany', '88 Rata Crescent, Albany, Auckland 0632',
          'Li Wei', 'AKL2026-0032', t + 30, t + 400, 'planning', 890000, 1040000, 'Planning and Consent', 0)
  returning id into p5;

  -- progress history (the trigger keeps each project's current stage in sync)
  insert into public.project_progress(company_id, project_id, stage, completion_percent, note, update_date) values
    (c, p1, 'Site Preparation', 10, 'Site cleared, silt fences installed.', t - 120),
    (c, p1, 'Foundation', 22, 'Foundations poured and passed council inspection.', t - 60),
    (c, p1, 'Framing', 35, 'Roof framing completed.', t - 4),
    (c, p2, 'Framing', 40, 'Wall frames up on both levels.', t - 45),
    (c, p2, 'Roofing', 55, 'Roofing underlay on; long-run iron arriving next week.', t - 6),
    (c, p3, 'Plumbing and Electrical', 68, 'Pre-line plumbing and electrical inspection booked.', t - 9),
    (c, p4, 'Finishing', 95, 'Final painting and snag list.', t - 75),
    (c, p4, 'Completed', 100, 'Code Compliance Certificate issued, keys handed over.', t - 58),
    (c, p5, 'Planning and Consent', 5, 'Building consent lodged with Auckland Council.', t - 12);

  -- ---------------- project invoices ----------------
  perform public._seed_invoice(c, 'PlaceMakers Albany', '012-345-678', 'PM-558120', 95, 20, p1,
    '[{"description":"H1.2 Radiata 90x45 framing timber","quantity":420,"unit_price":8.95,"line_total":3759.00,"category":"Timber"},
      {"description":"Simpson strong-tie connectors","quantity":1,"unit_price":486.50,"line_total":486.50,"category":"Building Materials"}]', 4887.33);
  perform public._seed_invoice(c, 'Firth Industries', '045-118-902', 'F-2026-77431', 62, 20, p1,
    '[{"description":"25MPa ready-mix concrete","quantity":38,"unit_price":289.00,"line_total":10982.00,"category":"Concrete"},
      {"description":"Pump hire & delivery","quantity":1,"unit_price":1150.00,"line_total":1150.00,"category":"Transport"}]', 13951.80);
  perform public._seed_invoice(c, 'Bunnings Warehouse', '123-456-789', 'BW-90213', 18, 20, p1,
    '[{"description":"GIB Standard 13mm 2400x1200","quantity":60,"unit_price":28.50,"line_total":1710.00,"category":"Building Materials"},
      {"description":"Paslode framing nails 90mm (box)","quantity":6,"unit_price":79.00,"line_total":474.00,"category":"Building Materials"}]', 0);
  perform public._seed_invoice(c, 'North Shore Framing Ltd', '098-765-432', 'NSF-0412', 8, 14, p1,
    '[{"description":"Framing labour — stage 1 (wall & roof framing)","quantity":1,"unit_price":28500.00,"line_total":28500.00,"category":"Subcontractors"}]', 10000);

  perform public._seed_invoice(c, 'Carters Glenfield', '067-221-145', 'CRT-334509', 70, 20, p2,
    '[{"description":"LVL 240x45 beams","quantity":14,"unit_price":186.00,"line_total":2604.00,"category":"Timber"},
      {"description":"Treated plywood bracing 7mm","quantity":45,"unit_price":54.00,"line_total":2430.00,"category":"Timber"}]', 5789.10);
  perform public._seed_invoice(c, 'Roofing Industries', '076-554-301', 'RI-11872', 25, 20, p2,
    '[{"description":"Colorsteel long-run roofing, Ironsand","quantity":310,"unit_price":42.00,"line_total":13020.00,"category":"Building Materials"},
      {"description":"Flashings & fixings","quantity":1,"unit_price":1680.00,"line_total":1680.00,"category":"Building Materials"}]', 0);
  perform public._seed_invoice(c, 'Hirepool Glenfield', '055-009-873', 'HP-773016', 30, 20, p2,
    '[{"description":"Scaffold hire — 4 weeks","quantity":4,"unit_price":890.00,"line_total":3560.00,"category":"Equipment Rental"}]', 4094.00);

  perform public._seed_invoice(c, 'Shore Plumbing & Gas Ltd', '101-224-336', 'SPG-2291', 40, 20, p3,
    '[{"description":"Pre-line plumbing labour","quantity":46,"unit_price":95.00,"line_total":4370.00,"category":"Plumbing"},
      {"description":"PEX pipe, fittings & manifolds","quantity":1,"unit_price":2185.00,"line_total":2185.00,"category":"Plumbing"}]', 3000);
  perform public._seed_invoice(c, 'Bright Spark Electrical', '110-887-221', 'BSE-1054', 35, 14, p3,
    '[{"description":"Electrical rough-in labour","quantity":38,"unit_price":98.00,"line_total":3724.00,"category":"Electrical"},
      {"description":"TPS cable, boxes, switchboard","quantity":1,"unit_price":2960.00,"line_total":2960.00,"category":"Electrical"}]', 0);
  perform public._seed_invoice(c, 'Auckland Council', null, 'BC-2025-118734', 210, 30, p3,
    '[{"description":"Building consent fee — alterations","quantity":1,"unit_price":6420.00,"line_total":6420.00,"category":"Council Fees"}]', 7383.00);

  perform public._seed_invoice(c, 'ITM Hobsonville', '039-776-112', 'ITM-660218', 120, 20, p4,
    '[{"description":"Interior doors & hardware","quantity":11,"unit_price":395.00,"line_total":4345.00,"category":"Building Materials"},
      {"description":"Skirting & architraves","quantity":1,"unit_price":1890.00,"line_total":1890.00,"category":"Timber"}]', 7170.25);
  perform public._seed_invoice(c, 'Kiwi Paint Pros Ltd', '120-339-874', 'KPP-0877', 80, 14, p4,
    '[{"description":"Interior & exterior painting","quantity":1,"unit_price":18400.00,"line_total":18400.00,"category":"Labour"}]', 21160.00);

  perform public._seed_invoice(c, 'Auckland Council', null, 'BC-2026-120551', 12, 30, p5,
    '[{"description":"Building consent lodgement & processing deposit","quantity":1,"unit_price":4850.00,"line_total":4850.00,"category":"Council Fees"}]', 0);
  perform public._seed_invoice(c, 'Tonkin Structural Engineers', '088-412-660', 'TSE-3391', 20, 20, p5,
    '[{"description":"Structural design & PS1","quantity":1,"unit_price":6200.00,"line_total":6200.00,"category":"Engineering Services"}]', 0);

  -- larger progress-claim style invoices so budgets look realistic
  perform public._seed_invoice(c, 'Bayview Foundations Ltd', '130-552-778', 'BFL-2026-031', 75, 20, p1,
    '[{"description":"Foundation & slab subcontract — progress claim 1","quantity":1,"unit_price":168500.00,"line_total":168500.00,"category":"Subcontractors"}]', 193775.00);
  perform public._seed_invoice(c, 'Glenfield Building Crew Ltd', '140-662-119', 'GBC-118', 50, 20, p2,
    '[{"description":"Carpentry labour — framing stage","quantity":1,"unit_price":142000.00,"line_total":142000.00,"category":"Labour"}]', 163300.00);
  perform public._seed_invoice(c, 'Takapuna Renovations Crew', '150-118-447', 'TRC-0091', 100, 20, p3,
    '[{"description":"Demolition, structural alterations & carpentry labour","quantity":1,"unit_price":186000.00,"line_total":186000.00,"category":"Labour"}]', 213900.00);
  perform public._seed_invoice(c, 'Hobsonville Building Services', '160-330-552', 'HBS-2026-07', 160, 20, p4,
    '[{"description":"Main build labour — all stages","quantity":1,"unit_price":398000.00,"line_total":398000.00,"category":"Labour"},
      {"description":"Cladding, joinery & roofing supply","quantity":1,"unit_price":121500.00,"line_total":121500.00,"category":"Building Materials"}]', 597425.00);

  -- ---------------- company (overhead) invoices ----------------
  perform public._seed_invoice(c, 'Spark New Zealand', '011-223-344', 'SPK-88120412', 26, 20, null,
    '[{"description":"Mobile & broadband — monthly plan","quantity":1,"unit_price":189.00,"line_total":189.00,"category":"Other Expenses"}]', 217.35);
  perform public._seed_invoice(c, 'Z Energy Business', '090-554-112', 'ZB-4471209', 15, 20, null,
    '[{"description":"Fuel card — ute fleet","quantity":1,"unit_price":842.60,"line_total":842.60,"category":"Transport"}]', 0);
  perform public._seed_invoice(c, 'Buildertrend NZ', null, 'BTNZ-20261101', 24, 7, null,
    '[{"description":"Estimating software subscription","quantity":1,"unit_price":149.00,"line_total":149.00,"category":"Software Subscriptions"}]', 171.35);
end $$;

-- Delete every business record for the caller's company (Settings → "Reset data").
create or replace function public.reset_company_data()
returns void
language plpgsql security invoker set search_path = public
as $$
declare c uuid;
begin
  select company_id into c from public.company_members where user_id = auth.uid() limit 1;
  if c is null then raise exception 'NO_COMPANY'; end if;
  delete from public.payments where company_id = c;
  delete from public.invoice_items where company_id = c;
  delete from public.invoices where company_id = c;
  delete from public.documents where company_id = c;
  delete from public.project_progress where company_id = c;
  delete from public.projects where company_id = c;
  delete from public.suppliers where company_id = c;
end $$;

revoke execute on function public._seed_invoice(uuid, text, text, text, int, int, uuid, jsonb, numeric, text) from anon;
grant execute on function public.seed_sample_data() to authenticated;
grant execute on function public.reset_company_data() to authenticated;
