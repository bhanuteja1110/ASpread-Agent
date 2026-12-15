-- Add 'nvidia' (NVIDIA NIM OpenAI-compatible inference) to supported business_settings.ai_provider values

do $$
begin
  if exists (
    select 1
    from pg_constraint
    where conname = 'business_settings_ai_provider_check'
      and conrelid = 'public.business_settings'::regclass
  ) then
    alter table public.business_settings
      drop constraint business_settings_ai_provider_check;
  end if;

  alter table public.business_settings
    add constraint business_settings_ai_provider_check
    check (ai_provider in ('mock', 'openai', 'anthropic', 'gemini', 'nvidia'));
end $$;
