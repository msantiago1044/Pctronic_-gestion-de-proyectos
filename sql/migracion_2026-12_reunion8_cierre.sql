-- ============================================================================
-- MIGRACIÓN · Reunión 8 Diciembre 2026 — Cierre de Flujos, Roles, Correo y Configuración
-- ----------------------------------------------------------------------------
-- Script 100% aditivo e idempotente (puede ejecutarse múltiples veces sin error).
-- Incluye:
--   1. Sincronización de `email` en `public.profiles` (trigger + backfill desde auth.users).
--   2. Nuevos roles (`director_comercial`, `director_proyectos`) y helpers RLS.
--   3. Estado `ganada` en `public.crm_ofertas_preventa`.
--   4. Políticas RLS actualizadas para `empresas`, `crm_oportunidades`,
--      `crm_ofertas_preventa` y `proyectos`.
--   5. Tabla `public.configuracion_plataforma` para parámetros globales.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. PROFILES · EMAIL SINCRONIZADO + ROLES AMPLIADOS (10 ROLES + LEGACY)
-- ----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists email text;

update public.profiles p
set email = u.email
from auth.users u
where p.id = u.id
  and (p.email is null or p.email <> u.email);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, nombre_completo, email, rol)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'nombre_completo', new.email),
    new.email,
    'miembro'
  )
  on conflict (id) do update
    set email = excluded.email;
  return new;
end;
$$;

do $$
declare
  c_name text;
begin
  if to_regclass('public.profiles') is not null then
    for c_name in
      select conname
      from pg_constraint
      where conrelid = 'public.profiles'::regclass
        and contype = 'c'
        and pg_get_constraintdef(oid) ilike '%rol%'
    loop
      execute format('alter table public.profiles drop constraint if exists %I;', c_name);
    end loop;

    alter table public.profiles
      add constraint profiles_rol_check
      check (rol in (
        'super_usuario',
        'directivo',
        'director_comercial',
        'jefe_comercial',
        'comercial',
        'preventa',
        'director_proyectos',
        'proyectos',
        'jefe_compras',
        'compras',
        'admin',
        'miembro'
      ));
  end if;
end $$;

create or replace function public.mi_rol()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select case
        when p.rol = 'admin' then 'super_usuario'
        when p.rol = 'miembro' then 'proyectos'
        when p.rol in (
          'super_usuario',
          'directivo',
          'director_comercial',
          'jefe_comercial',
          'comercial',
          'preventa',
          'director_proyectos',
          'proyectos',
          'jefe_compras',
          'compras'
        ) then p.rol
        else coalesce(p.rol, 'proyectos')
      end
      from public.profiles p
      where p.id = auth.uid()
      limit 1
    ),
    ''
  );
$$;

create or replace function public.tiene_acceso_escritura()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.role() = 'authenticated'
    and exists (
      select 1
      from public.profiles
      where id = auth.uid()
        and rol in (
          'super_usuario',
          'directivo',
          'director_comercial',
          'jefe_comercial',
          'comercial',
          'preventa',
          'director_proyectos',
          'proyectos',
          'jefe_compras',
          'compras',
          'admin',
          'miembro'
        )
    );
$$;

create or replace function public.puede_editar_crm()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.mi_rol() in (
    'super_usuario',
    'director_comercial',
    'jefe_comercial',
    'comercial'
  );
$$;

create or replace function public.puede_editar_ofertas()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.mi_rol() in (
    'super_usuario',
    'director_comercial',
    'jefe_comercial',
    'preventa'
  );
$$;

create or replace function public.puede_gestionar_proyectos()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.mi_rol() in (
    'super_usuario',
    'director_proyectos',
    'directivo'
  );
$$;

-- ----------------------------------------------------------------------------
-- 2. OFERTAS PRE-VENTA · ESTADO 'ganada'
-- ----------------------------------------------------------------------------
do $$
declare
  c_name text;
begin
  if to_regclass('public.crm_ofertas_preventa') is not null then
    for c_name in
      select conname
      from pg_constraint
      where conrelid = 'public.crm_ofertas_preventa'::regclass
        and contype = 'c'
        and pg_get_constraintdef(oid) ilike '%estado%'
    loop
      execute format('alter table public.crm_ofertas_preventa drop constraint if exists %I;', c_name);
    end loop;

    alter table public.crm_ofertas_preventa
      add constraint crm_ofertas_preventa_estado_check
      check (estado in (
        'levantamiento',
        'en_proceso',
        'finalizado',
        'enviado_comercial',
        'enviado_cliente',
        'ganada'
      ));
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 3. POLÍTICAS RLS ACTUALIZADAS
-- ----------------------------------------------------------------------------

-- 3.1 EMPRESAS: lectura autenticada; INSERT/UPDATE/DELETE solo Super Usuario
do $$
begin
  if to_regclass('public.empresas') is not null then
    alter table public.empresas enable row level security;

    drop policy if exists "authenticated_insert" on public.empresas;
    drop policy if exists "escritura_insert_empresas" on public.empresas;
    drop policy if exists "solo_super_insert_empresas" on public.empresas;
    create policy "solo_super_insert_empresas" on public.empresas
      for insert to authenticated
      with check (public.es_super_usuario());

    drop policy if exists "authenticated_update" on public.empresas;
    drop policy if exists "escritura_update_empresas" on public.empresas;
    drop policy if exists "solo_super_update_empresas" on public.empresas;
    create policy "solo_super_update_empresas" on public.empresas
      for update to authenticated
      using (public.es_super_usuario())
      with check (public.es_super_usuario());

    drop policy if exists "authenticated_delete" on public.empresas;
    drop policy if exists "solo_admin_delete_empresas" on public.empresas;
    drop policy if exists "solo_super_delete_empresas" on public.empresas;
    create policy "solo_super_delete_empresas" on public.empresas
      for delete to authenticated
      using (public.es_super_usuario());
  end if;
end $$;

-- 3.2 CRM OPORTUNIDADES: visibilidad estricta + Directivo solo lectura
do $$
begin
  if to_regclass('public.crm_oportunidades') is not null then
    alter table public.crm_oportunidades enable row level security;

    drop policy if exists "crm_oportunidades_authenticated_select" on public.crm_oportunidades;
    create policy "crm_oportunidades_authenticated_select" on public.crm_oportunidades
      for select to authenticated
      using (
        public.es_super_usuario()
        or public.mi_rol() in ('directivo', 'director_comercial', 'jefe_comercial')
        or responsable_id = auth.uid()
        or preventa_responsable_id = auth.uid()
        or creado_por = auth.uid()
        or auth.uid() = any(coalesce(interesados, '{}'::uuid[]))
      );

    drop policy if exists "authenticated_insert" on public.crm_oportunidades;
    drop policy if exists "crm_oportunidades_authenticated_insert" on public.crm_oportunidades;
    create policy "crm_oportunidades_authenticated_insert" on public.crm_oportunidades
      for insert to authenticated
      with check (
        public.es_super_usuario()
        or public.mi_rol() in ('director_comercial', 'jefe_comercial')
        or (
          public.mi_rol() = 'comercial'
          and (responsable_id is null or responsable_id = auth.uid() or creado_por = auth.uid())
        )
      );

    drop policy if exists "authenticated_update" on public.crm_oportunidades;
    drop policy if exists "crm_oportunidades_authenticated_update" on public.crm_oportunidades;
    create policy "crm_oportunidades_authenticated_update" on public.crm_oportunidades
      for update to authenticated
      using (
        public.es_super_usuario()
        or public.mi_rol() in ('director_comercial', 'jefe_comercial')
        or (
          public.mi_rol() = 'comercial'
          and (
            responsable_id = auth.uid()
            or creado_por = auth.uid()
            or auth.uid() = any(coalesce(interesados, '{}'::uuid[]))
          )
        )
      )
      with check (
        public.puede_editar_crm()
      );

    drop policy if exists "crm_oportunidades_authenticated_delete" on public.crm_oportunidades;
    drop policy if exists "solo_admin_delete_crm_oportunidades" on public.crm_oportunidades;
    drop policy if exists "solo_super_delete_crm_oportunidades" on public.crm_oportunidades;
    drop policy if exists "crm_oportunidades_delete_policy" on public.crm_oportunidades;
    create policy "crm_oportunidades_delete_policy" on public.crm_oportunidades
      for delete to authenticated
      using (public.es_super_usuario());
  end if;
end $$;

-- 3.3 OFERTAS PRE-VENTA: Preventa ve las suyas; Comercial solo vinculadas a sus oportunidades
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
          public.mi_rol() = 'preventa'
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
        or public.mi_rol() in ('director_comercial', 'jefe_comercial')
        or (
          public.mi_rol() = 'preventa'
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
        or public.mi_rol() in ('director_comercial', 'jefe_comercial', 'preventa', 'comercial')
      );

    drop policy if exists "ofertas_delete" on public.crm_ofertas_preventa;
    create policy "ofertas_delete" on public.crm_ofertas_preventa
      for delete to authenticated
      using (public.es_super_usuario());
  end if;
end $$;

-- 3.4 PROYECTOS: Coordinador solo actualiza sus proyectos asignados
do $$
begin
  if to_regclass('public.proyectos') is not null then
    alter table public.proyectos enable row level security;

    drop policy if exists "solo_admin_insert_proyectos" on public.proyectos;
    drop policy if exists "authenticated_insert" on public.proyectos;
    drop policy if exists "proyectos_insert_policy" on public.proyectos;
    create policy "proyectos_insert_policy" on public.proyectos
      for insert to authenticated
      with check (
        public.es_super_usuario()
        or public.mi_rol() in ('director_proyectos', 'director_comercial', 'jefe_comercial', 'comercial')
      );

    drop policy if exists "authenticated_update" on public.proyectos;
    drop policy if exists "proyectos_update_policy" on public.proyectos;
    create policy "proyectos_update_policy" on public.proyectos
      for update to authenticated
      using (
        public.es_super_usuario()
        or public.mi_rol() in ('director_proyectos', 'directivo')
        or (
          public.mi_rol() = 'proyectos'
          and (coordinador_id = auth.uid() or created_by = auth.uid())
        )
      )
      with check (
        public.es_super_usuario()
        or public.mi_rol() in ('director_proyectos', 'directivo')
        or (
          public.mi_rol() = 'proyectos'
          and (coordinador_id = auth.uid() or created_by = auth.uid())
        )
      );
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 4. CONFIGURACIÓN GLOBAL DE PLATAFORMA
-- ----------------------------------------------------------------------------
create table if not exists public.configuracion_plataforma (
  clave text primary key,
  valor jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

insert into public.configuracion_plataforma (clave, valor)
values (
  'parametros_generales',
  '{"iva_pct": 19, "admin_pct": 10, "imprevistos_pct": 5, "utilidad_pct": 10}'::jsonb
)
on conflict (clave) do nothing;

alter table public.configuracion_plataforma enable row level security;

drop policy if exists "configuracion_select" on public.configuracion_plataforma;
create policy "configuracion_select" on public.configuracion_plataforma
  for select to authenticated
  using (true);

drop policy if exists "configuracion_insert" on public.configuracion_plataforma;
create policy "configuracion_insert" on public.configuracion_plataforma
  for insert to authenticated
  with check (public.es_super_usuario());

drop policy if exists "configuracion_update" on public.configuracion_plataforma;
create policy "configuracion_update" on public.configuracion_plataforma
  for update to authenticated
  using (public.es_super_usuario())
  with check (public.es_super_usuario());

drop policy if exists "configuracion_delete" on public.configuracion_plataforma;
create policy "configuracion_delete" on public.configuracion_plataforma
  for delete to authenticated
  using (public.es_super_usuario());

-- Recargar esquema en PostgREST
notify pgrst, 'reload schema';
