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

    alter table public.crm_oportunidades
      add column if not exists preventa_responsable_id uuid references public.profiles(id) on delete set null;

    create index if not exists idx_crm_oportunidades_interesados
      on public.crm_oportunidades using gin (interesados);

    create index if not exists idx_crm_oportunidades_preventa_responsable
      on public.crm_oportunidades (preventa_responsable_id)
      where preventa_responsable_id is not null;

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
        or preventa_responsable_id = auth.uid()
        or creado_por = auth.uid()
        or auth.uid() = any(coalesce(interesados, '{}'::uuid[]))
      );
  end if;
end $$;
