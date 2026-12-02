-- =============================================================================
-- Invoice maintenance operations
-- =============================================================================

-- Move a confirmed invoice back to "needs review" so it can be corrected.
-- Blocked when the user has recorded real payments against it.
create or replace function public.reopen_invoice(p_invoice_id uuid)
returns void
language plpgsql security invoker set search_path = public
as $$
begin
  if exists (select 1 from public.payments where invoice_id = p_invoice_id
             and coalesce(method,'') <> 'Applied on invoice') then
    raise exception 'INVOICE_HAS_PAYMENTS: delete its payments before editing the invoice';
  end if;
  delete from public.payments where invoice_id = p_invoice_id;
  update public.invoices set status = 'draft', confirmed_at = null,
         extracted_data = coalesce(extracted_data, '{}'::jsonb) || '{"reopened": true}'::jsonb
   where id = p_invoice_id and status = 'confirmed';
  if not found then raise exception 'INVOICE_NOT_FOUND'; end if;
end $$;

-- Re-assign a confirmed invoice to another project or to company expenses.
create or replace function public.reallocate_invoice(p_invoice_id uuid, p_project_id uuid)
returns void
language plpgsql security invoker set search_path = public
as $$
begin
  if p_project_id is not null and not exists (
     select 1 from public.projects p join public.invoices i on i.company_id = p.company_id
      where p.id = p_project_id and i.id = p_invoice_id) then
    raise exception 'PROJECT_NOT_FOUND';
  end if;
  update public.invoices
     set project_id = p_project_id,
         allocation = case when p_project_id is null then 'company' else 'project' end
   where id = p_invoice_id;
end $$;

grant execute on function public.reopen_invoice(uuid) to authenticated;
grant execute on function public.reallocate_invoice(uuid, uuid) to authenticated;
