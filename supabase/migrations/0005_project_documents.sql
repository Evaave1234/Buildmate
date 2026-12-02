-- =============================================================================
-- Project documents: council RFIs, variations, engineer letters, site instructions…
-- The AI reads each upload and stores a summary, action items, deadlines and the
-- document's text, so the AI Assistant can answer questions from them.
-- =============================================================================

create table if not exists public.project_documents (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid not null references public.companies(id) on delete cascade,
  project_id     uuid references public.projects(id) on delete set null,   -- null = not linked to a project
  document_id    uuid references public.documents(id) on delete set null,  -- the uploaded file
  status         text not null default 'processing' check (status in ('processing','done','failed')),
  error          text,
  doc_type       text,          -- council_rfi, variation, site_instruction, engineer_letter, quote, ...
  title          text,
  from_party     text,
  to_party       text,
  doc_date       date,
  references_text text,         -- consent numbers, reference numbers, etc.
  site_address   text,
  summary        text,
  key_points     jsonb not null default '[]'::jsonb,   -- ["...", ...]
  actions        jsonb not null default '[]'::jsonb,   -- [{text, due_date, done}]
  deadline       date,
  cost_impact    numeric(14,2),
  cost_note      text,
  time_impact    text,
  full_text      text,          -- the document's text, used by the AI Assistant
  language       text not null default 'en',
  notes          text,
  ai_data        jsonb,
  created_by     uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists project_documents_company_idx on public.project_documents(company_id, created_at desc);
create index if not exists project_documents_project_idx on public.project_documents(project_id);

alter table public.project_documents enable row level security;
drop policy if exists "company access" on public.project_documents;
create policy "company access" on public.project_documents for all to authenticated
  using (company_id in (select public.user_company_ids()))
  with check (company_id in (select public.user_company_ids()));

grant select, insert, update, delete on public.project_documents to authenticated;

drop trigger if exists project_documents_touch on public.project_documents;
create trigger project_documents_touch before update on public.project_documents
for each row execute function public.touch_updated_at();

-- Include documents when resetting company data.
create or replace function public.reset_company_data()
returns void
language plpgsql security invoker set search_path = public
as $$
declare c uuid;
begin
  select company_id into c from public.company_members where user_id = auth.uid() limit 1;
  if c is null then raise exception 'NO_COMPANY'; end if;
  delete from public.project_documents where company_id = c;
  delete from public.payments where company_id = c;
  delete from public.invoice_items where company_id = c;
  delete from public.invoices where company_id = c;
  delete from public.documents where company_id = c;
  delete from public.project_progress where company_id = c;
  delete from public.projects where company_id = c;
  delete from public.suppliers where company_id = c;
end $$;

-- Search documents for the AI Assistant (title, summary, people, references, full text).
create or replace function public.search_project_documents(p_query text default null, p_project text default null, p_limit int default 8)
returns table (id uuid, title text, doc_type text, project_name text, doc_date date, from_party text,
               references_text text, summary text, key_points jsonb, actions jsonb, deadline date,
               cost_impact numeric, cost_note text, time_impact text, excerpt text)
language sql stable security invoker set search_path = public
as $$
  with words as (
    select w from regexp_split_to_table(lower(coalesce(p_query, '')), '[^[:alnum:]\-]+') w where length(w) >= 3
  ),
  docs as (
    select d.*, p.name as project_name,
           lower(concat_ws(' ', d.title, d.summary, d.from_party, d.to_party, d.references_text, d.site_address,
                           d.doc_type, d.key_points::text, d.actions::text, d.full_text, p.name, p.address, p.reference)) as hay
    from public.project_documents d
    left join public.projects p on p.id = d.project_id
    where d.status = 'done'
      and (p_project is null or p.id::text = p_project or p.name ilike '%' || p_project || '%'
           or p.address ilike '%' || p_project || '%' or p.reference ilike '%' || p_project || '%'
           or d.site_address ilike '%' || p_project || '%')
  ),
  scored as (
    select docs.*, (select count(*) from words where position(words.w in docs.hay) > 0) as hits,
           (select count(*) from words) as nwords
    from docs
  )
  select s.id, s.title, s.doc_type, s.project_name, s.doc_date, s.from_party, s.references_text, s.summary,
         s.key_points, s.actions, s.deadline, s.cost_impact, s.cost_note, s.time_impact,
         left(s.full_text, 6000) as excerpt
  from scored s
  where s.nwords = 0 or s.hits > 0
  order by s.hits desc, s.created_at desc
  limit greatest(1, least(coalesce(p_limit, 8), 20))
$$;

grant execute on function public.search_project_documents(text, text, int) to authenticated;
