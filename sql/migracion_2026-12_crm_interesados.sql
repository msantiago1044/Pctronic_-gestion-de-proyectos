-- ============================================================================
-- MIGRACIÓN · Usuarios interesados para seguimiento en CRM Oportunidades
-- ----------------------------------------------------------------------------
-- Script aditivo e idempotente (puede ejecutarse múltiples veces sin error).
-- ============================================================================

do $$
begin
  if to_regclass('public.crm_oportunidades') is not null then
    alter table public.crm_oportunidades
      add column if not exists interesados uuid[] default '{}'::uuid[];

    create index if not exists idx_crm_oportunidades_interesados
      on public.crm_oportunidades using gin (interesados);

    alter table public.crm_oportunidades enable row level security;

    drop policy if exists "crm_oportunidades_authenticated_select" on public.crm_oportunidades;
    create policy "crm_oportunidades_authenticated_select" on public.crm_oportunidades
      for select to authenticated
      using (
        public.es_super_usuario()
        or public.mi_rol() in ('super_usuario', 'directivo', 'jefe_comercial', 'preventa')
        or exists (
          select 1
          from public.profiles p
          where p.id = auth.uid()
            and p.rol in ('super_usuario', 'admin', 'directivo', 'jefe_comercial', 'preventa')
        )
        or responsable_id = auth.uid()
        or creado_por = auth.uid()
        or auth.uid() = any(coalesce(interesados, '{}'::uuid[]))
      );
  end if;
end $$;
