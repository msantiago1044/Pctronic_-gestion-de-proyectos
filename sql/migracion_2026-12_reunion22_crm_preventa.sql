-- ============================================================================
-- MIGRACIÓN · Reunión 22 Diciembre 2026 — Pre-venta para Directores + Usuario José Julio
-- ----------------------------------------------------------------------------
-- Script 100% aditivo e idempotente (puede ejecutarse múltiples veces sin error).
-- Ejecutar en el SQL Editor del proyecto de Supabase de Pctronic (`nokamuqwlsfkxfcvoyya`).
-- Incluye:
--   1. `public.puede_editar_ofertas()` ampliado con `director_proyectos`.
--   2. Políticas RLS de `public.crm_ofertas_preventa` y `public.crm_oportunidades`
--      para que `director_proyectos` (y `preventa`) puedan gestionar sus ofertas asignadas
--      y sincronizar el valor/etapa de la oportunidad vinculada.
--   3. Auto-asignación de rol `director_proyectos` y nombre `José Julio Salcedo`
--      para `jose.julio@pctronic.com.co` en `public.handle_new_user()` + backfill idempotente.
--      (Luego de correr este SQL, crea `jose.julio@pctronic.com.co` en
--      Authentication → Users → Add user con Auto Confirm User activado.)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. HELPER RLS: puede_editar_ofertas() incluye director_proyectos
-- ----------------------------------------------------------------------------
create or replace function public.puede_editar_ofertas()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.mi_rol() in (
    'super_usuario',
    'directivo',
    'director_comercial',
    'jefe_comercial',
    'preventa',
    'director_proyectos'
  );
$$;

-- ----------------------------------------------------------------------------
-- 2. RLS: crm_ofertas_preventa (preventa y director_proyectos sobre ofertas asignadas)
-- ----------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.crm_ofertas_preventa') is not null then
    alter table public.crm_ofertas_preventa enable row level security;

    drop policy if exists "ofertas_select" on public.crm_ofertas_preventa;
    create policy "ofertas_select" on public.crm_ofertas_preventa
      for select to authenticated
      using (
        public.es_super_usuario()
        or public.mi_rol() in ('directivo', 'director_comercial', 'jefe_comercial')
        or (
          public.mi_rol() in ('preventa', 'director_proyectos')
          and (responsable_id = auth.uid() or responsable_id is null or creado_por = auth.uid())
        )
        or (
          public.mi_rol() = 'comercial'
          and exists (
            select 1
            from public.crm_oportunidades o
            where (o.id = crm_ofertas_preventa.oportunidad_id or o.oferta_preventa_id = crm_ofertas_preventa.id)
              and (
                o.responsable_id = auth.uid()
                or o.creado_por = auth.uid()
                or auth.uid() = any(coalesce(o.interesados, '{}'::uuid[]))
              )
          )
        )
      );

    drop policy if exists "ofertas_insert" on public.crm_ofertas_preventa;
    create policy "ofertas_insert" on public.crm_ofertas_preventa
      for insert to authenticated
      with check (
        public.puede_editar_ofertas()
        or public.mi_rol() = 'comercial'
      );

    drop policy if exists "ofertas_update" on public.crm_ofertas_preventa;
    create policy "ofertas_update" on public.crm_ofertas_preventa
      for update to authenticated
      using (
        public.es_super_usuario()
        or public.mi_rol() in ('directivo', 'director_comercial', 'jefe_comercial')
        or (
          public.mi_rol() in ('preventa', 'director_proyectos')
          and (responsable_id = auth.uid() or responsable_id is null or creado_por = auth.uid())
        )
        or (
          public.mi_rol() = 'comercial'
          and exists (
            select 1
            from public.crm_oportunidades o
            where (o.id = crm_ofertas_preventa.oportunidad_id or o.oferta_preventa_id = crm_ofertas_preventa.id)
              and (
                o.responsable_id = auth.uid()
                or o.creado_por = auth.uid()
                or auth.uid() = any(coalesce(o.interesados, '{}'::uuid[]))
              )
          )
        )
      )
      with check (
        public.es_super_usuario()
        or public.mi_rol() in ('directivo', 'director_comercial', 'jefe_comercial', 'preventa', 'director_proyectos', 'comercial')
      );
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 3. RLS: crm_oportunidades UPDATE para sincronización desde Pre-venta / Dir. Proyectos
-- ----------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.crm_oportunidades') is not null then
    drop policy if exists "crm_oportunidades_authenticated_update" on public.crm_oportunidades;
    create policy "crm_oportunidades_authenticated_update" on public.crm_oportunidades
      for update to authenticated
      using (
        public.es_super_usuario()
        or public.mi_rol() in ('directivo', 'director_comercial', 'jefe_comercial')
        or (
          public.mi_rol() = 'comercial'
          and (
            responsable_id = auth.uid()
            or creado_por = auth.uid()
            or auth.uid() = any(coalesce(interesados, '{}'::uuid[]))
          )
        )
        or (
          public.mi_rol() in ('preventa', 'director_proyectos')
          and (
            preventa_responsable_id = auth.uid()
            or exists (
              select 1
              from public.crm_ofertas_preventa ofp
              where (ofp.oportunidad_id = crm_oportunidades.id or ofp.id = crm_oportunidades.oferta_preventa_id)
                and ofp.responsable_id = auth.uid()
            )
          )
        )
      )
      with check (
        public.puede_editar_crm()
        or public.mi_rol() = 'directivo'
        or (
          public.mi_rol() in ('preventa', 'director_proyectos')
          and (
            preventa_responsable_id = auth.uid()
            or exists (
              select 1
              from public.crm_ofertas_preventa ofp
              where (ofp.oportunidad_id = crm_oportunidades.id or ofp.id = crm_oportunidades.oferta_preventa_id)
                and ofp.responsable_id = auth.uid()
            )
          )
        )
      );
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 4. USUARIO JOSÉ JULIO SALCEDO (jose.julio@pctronic.com.co → director_proyectos)
-- ----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(coalesce(new.email, ''));
  v_nombre text;
  v_rol text;
begin
  if v_email = 'jose.julio@pctronic.com.co' then
    v_nombre := coalesce(nullif(btrim(new.raw_user_meta_data->>'nombre_completo'), ''), 'José Julio Salcedo');
    v_rol := 'director_proyectos';
  else
    v_nombre := coalesce(nullif(btrim(new.raw_user_meta_data->>'nombre_completo'), ''), new.email);
    v_rol := 'miembro';
  end if;

  insert into public.profiles (id, nombre_completo, email, rol)
  values (new.id, v_nombre, new.email, v_rol)
  on conflict (id) do update
    set email = excluded.email;
  return new;
end;
$$;

-- Backfill idempotente si jose.julio@pctronic.com.co ya fue creado en auth.users
do $$
declare
  v_user_id uuid;
begin
  if to_regclass('auth.users') is not null and to_regclass('public.profiles') is not null then
    select id into v_user_id
    from auth.users
    where lower(email) = 'jose.julio@pctronic.com.co'
    limit 1;

    if v_user_id is not null then
      insert into public.profiles (id, nombre_completo, email, rol)
      values (v_user_id, 'José Julio Salcedo', 'jose.julio@pctronic.com.co', 'director_proyectos')
      on conflict (id) do update
        set nombre_completo = 'José Julio Salcedo',
            email = 'jose.julio@pctronic.com.co',
            rol = 'director_proyectos';
    else
      update public.profiles
      set nombre_completo = 'José Julio Salcedo',
          rol = 'director_proyectos'
      where lower(coalesce(email, '')) = 'jose.julio@pctronic.com.co';
    end if;
  end if;
end $$;
