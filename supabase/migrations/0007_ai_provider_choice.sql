-- =============================================================================
-- Let each company choose its AI service: Google Gemini (free tier) or OpenAI (paid,
-- usually faster). Both keys can be saved; `provider` says which one is used.
-- =============================================================================

alter table public.company_ai_keys alter column gemini_api_key drop not null;
alter table public.company_ai_keys add column if not exists openai_api_key text;
alter table public.company_ai_keys add column if not exists provider text not null default 'gemini';

alter table public.company_ai_keys drop constraint if exists company_ai_keys_provider_check;
alter table public.company_ai_keys add constraint company_ai_keys_provider_check
  check (provider in ('gemini', 'openai'));
