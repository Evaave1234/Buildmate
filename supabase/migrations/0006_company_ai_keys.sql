-- =============================================================================
-- Each company brings its own Google Gemini API key. AI calls (invoice reading,
-- document reading, AI Assistant) use the signed-in company's key, never a shared one.
-- Kept in its own table so the key is never pulled in by `select * from companies`.
-- =============================================================================

create table if not exists public.company_ai_keys (
  company_id     uuid primary key references public.companies(id) on delete cascade,
  gemini_api_key text not null,
  updated_at     timestamptz not null default now()
);

alter table public.company_ai_keys enable row level security;

drop policy if exists "company access" on public.company_ai_keys;
create policy "company access" on public.company_ai_keys for all
  using (company_id in (select public.user_company_ids()))
  with check (company_id in (select public.user_company_ids()));
