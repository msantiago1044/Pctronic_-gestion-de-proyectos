-- ============================================================================
-- MIGRACIÓN · Reunión 20 dic 2026 — Ajustes de roles, terceros, CRM,
-- trazabilidad exclusiva de Super Usuario, solo lectura en BD y Realtime
-- ----------------------------------------------------------------------------
-- Script IDEMPOTENTE y NO DESTRUCTIVO. Ejecutar en el SQL Editor de Supabase.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. SEPARAR RAZÓN SOCIAL (nombre) Y NOMBRE DE CONTACTO (contacto_nombre)
-- ----------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.terceros') is not null then
    alter table public.terceros add column if not exists contacto_nombre text;
  end if;
  if to_regclass('public.clientes') is not null then
    alter table public.clientes add column if not exists contacto_nombre text;
  end if;
  if to_regclass('public.proveedores') is not null then
    alter table public.proveedores add column if not exists contacto_nombre text;
  end if;
  if to_regclass('public.contratistas') is not null then
    alter table public.contratistas add column if not exists contacto_nombre text;
  end if;
end $$;

-- Backfill de contacto_nombre en terceros desde el primer contacto registrado
do $$
begin
  if to_regclass('public.terceros') is not null
     and to_regclass('public.terceros_contactos') is not null then
    with primeros as (
      select distinct on (tc.tercero_id)
        tc.tercero_id,
        btrim(tc.nombre) as nombre_contacto
      from public.terceros_contactos tc
      where tc.nombre is not null and btrim(tc.nombre) <> ''
      order by tc.tercero_id, tc.created_at asc nulls last, tc.id asc
    )
    update public.terceros t
    set contacto_nombre = p.nombre_contacto
    from primeros p
    where t.id = p.tercero_id
      and (t.contacto_nombre is null or btrim(t.contacto_nombre) = '');
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 2. PROYECCIÓN COMERCIAL: FORECAST, PREFORECAST Y TIPO DE CLIENTE EN CRM
-- ----------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.crm_oportunidades') is not null then
    alter table public.crm_oportunidades
      add column if not exists clasificacion_forecast text;
    alter table public.crm_oportunidades
      add column if not exists tipo_cliente_oportunidad text;
    alter table public.crm_oportunidades
      add column if not exists fecha_ultima_visita date;

    alter table public.crm_oportunidades
      drop constraint if exists crm_oportunidades_clasificacion_forecast_check;
    alter table public.crm_oportunidades
      add constraint crm_oportunidades_clasificacion_forecast_check
      check (clasificacion_forecast is null or clasificacion_forecast in ('descubrimiento', 'elaboracion', 'preforecast', 'forecast', 'ninguno'));

    if not exists (
      select 1 from pg_constraint
      where conrelid = 'public.crm_oportunidades'::regclass
        and conname = 'crm_oportunidades_tipo_cliente_oportunidad_check'
    ) then
      alter table public.crm_oportunidades
        add constraint crm_oportunidades_tipo_cliente_oportunidad_check
        check (tipo_cliente_oportunidad is null or tipo_cliente_oportunidad in ('nuevo', 'existente'));
    end if;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 3. SINCRONIZACIÓN PERMANENTE DE profiles.email DESDE auth.users
-- ----------------------------------------------------------------------------
alter table public.profiles add column if not exists email text;

update public.profiles p
set email = u.email
from auth.users u
where p.id = u.id
  and u.email is not null
  and (p.email is null or btrim(p.email) = '');

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, nombre_completo, rol, email)
  values (
    new.id,
    coalesce(nullif(btrim(new.raw_user_meta_data->>'nombre_completo'), ''), split_part(new.email, '@', 1)),
    'proyectos',
    new.email
  )
  on conflict (id) do update
    set email = coalesce(excluded.email, public.profiles.email),
        nombre_completo = coalesce(nullif(btrim(public.profiles.nombre_completo), ''), excluded.nombre_completo);
  return new;
end;
$$;

create or replace function public.sync_profile_email_from_auth()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is distinct from old.email then
    update public.profiles
    set email = new.email
    where id = new.id;
  end if;
  return new;
end;
$$;

do $$
begin
  if to_regclass('auth.users') is not null then
    drop trigger if exists on_auth_user_email_updated on auth.users;
    create trigger on_auth_user_email_updated
      after update of email on auth.users
      for each row execute function public.sync_profile_email_from_auth();
  end if;
exception when insufficient_privilege then
  raise notice 'Sin privilegios para crear trigger en auth.users; omitido.';
end $$;

-- ----------------------------------------------------------------------------
-- 4. TRAZABILIDAD (auditoria_cambios) EXCLUSIVA PARA SUPER USUARIO
-- ----------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.auditoria_cambios') is not null then
    alter table public.auditoria_cambios enable row level security;
    drop policy if exists "auditoria_select_super_directivo" on public.auditoria_cambios;
    drop policy if exists "auditoria_select_super_usuario" on public.auditoria_cambios;
    create policy "auditoria_select_super_usuario" on public.auditoria_cambios
      for select to authenticated
      using (public.es_super_usuario());
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 5. PERMISOS DE TERCEROS, CATÁLOGOS Y GERENTE (directivo)
-- ----------------------------------------------------------------------------
-- Gerente ('directivo') tiene acceso operativo completo excepto configuración/trazabilidad.
-- Creación estricta por área; edición general permitida a cualquier usuario autenticado.
create or replace function public.puede_registrar_clientes()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.es_super_usuario()
    or public.mi_rol() in ('directivo', 'director_comercial', 'jefe_comercial', 'comercial', 'preventa');
$$;

create or replace function public.puede_registrar_contratistas()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.es_super_usuario()
    or public.mi_rol() in ('directivo', 'director_proyectos', 'proyectos');
$$;

create or replace function public.puede_registrar_proveedores()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.es_super_usuario()
    or public.mi_rol() in ('directivo', 'director_comercial', 'director_proyectos', 'jefe_compras', 'compras');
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
    'directivo',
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
    'directivo',
    'director_comercial',
    'jefe_comercial',
    'preventa'
  );
$$;

-- 5.1 CLIENTES: creación por área comercial/gerente; edición abierta; borrado super_usuario
do $$
begin
  if to_regclass('public.clientes') is not null then
    drop policy if exists "clientes_area_insert" on public.clientes;
    create policy "clientes_area_insert" on public.clientes
      for insert to authenticated
      with check (public.puede_registrar_clientes());

    drop policy if exists "clientes_area_update" on public.clientes;
    create policy "clientes_area_update" on public.clientes
      for update to authenticated
      using (public.tiene_acceso_escritura())
      with check (public.tiene_acceso_escritura());

    drop policy if exists "solo_super_delete_clientes" on public.clientes;
    create policy "solo_super_delete_clientes" on public.clientes
      for delete to authenticated
      using (public.es_super_usuario());
  end if;

  if to_regclass('public.clientes_contactos') is not null then
    drop policy if exists "clientes_contactos_area_insert" on public.clientes_contactos;
    create policy "clientes_contactos_area_insert" on public.clientes_contactos
      for insert to authenticated
      with check (public.tiene_acceso_escritura());

    drop policy if exists "clientes_contactos_area_update" on public.clientes_contactos;
    create policy "clientes_contactos_area_update" on public.clientes_contactos
      for update to authenticated
      using (public.tiene_acceso_escritura())
      with check (public.tiene_acceso_escritura());
  end if;

  if to_regclass('public.contratistas') is not null then
    drop policy if exists "contratistas_area_insert" on public.contratistas;
    create policy "contratistas_area_insert" on public.contratistas
      for insert to authenticated
      with check (public.puede_registrar_contratistas());

    drop policy if exists "contratistas_area_update" on public.contratistas;
    create policy "contratistas_area_update" on public.contratistas
      for update to authenticated
      using (public.tiene_acceso_escritura())
      with check (public.tiene_acceso_escritura());
  end if;

  if to_regclass('public.proveedores') is not null then
    drop policy if exists "proveedores_area_insert" on public.proveedores;
    create policy "proveedores_area_insert" on public.proveedores
      for insert to authenticated
      with check (public.puede_registrar_proveedores());

    drop policy if exists "proveedores_area_update" on public.proveedores;
    create policy "proveedores_area_update" on public.proveedores
      for update to authenticated
      using (public.tiene_acceso_escritura())
      with check (public.tiene_acceso_escritura());
  end if;

  if to_regclass('public.proveedores_contactos') is not null then
    drop policy if exists "proveedores_contactos_area_insert" on public.proveedores_contactos;
    create policy "proveedores_contactos_area_insert" on public.proveedores_contactos
      for insert to authenticated
      with check (public.tiene_acceso_escritura());

    drop policy if exists "proveedores_contactos_area_update" on public.proveedores_contactos;
    create policy "proveedores_contactos_area_update" on public.proveedores_contactos
      for update to authenticated
      using (public.tiene_acceso_escritura())
      with check (public.tiene_acceso_escritura());
  end if;

  if to_regclass('public.terceros') is not null then
    drop policy if exists "terceros_auth_insert" on public.terceros;
    create policy "terceros_auth_insert" on public.terceros
      for insert to authenticated
      with check (
        (coalesce(es_cliente, false) or coalesce(es_proveedor, false) or coalesce(es_contratista, false))
        and (not coalesce(es_cliente, false) or public.puede_registrar_clientes())
        and (not coalesce(es_proveedor, false) or public.puede_registrar_proveedores())
        and (not coalesce(es_contratista, false) or public.puede_registrar_contratistas())
      );

    -- Cualquier usuario con acceso de escritura puede editar datos generales,
    -- mientras el trigger trg_terceros_validar_roles_area impide alterar los
    -- indicadores de área (es_cliente/es_proveedor/es_contratista) no autorizados.
    drop policy if exists "terceros_auth_update" on public.terceros;
    create policy "terceros_auth_update" on public.terceros
      for update to authenticated
      using (public.tiene_acceso_escritura())
      with check (public.tiene_acceso_escritura());
  end if;

  if to_regclass('public.terceros_contactos') is not null then
    drop policy if exists "terceros_contactos_auth_insert" on public.terceros_contactos;
    create policy "terceros_contactos_auth_insert" on public.terceros_contactos
      for insert to authenticated
      with check (public.tiene_acceso_escritura());

    drop policy if exists "terceros_contactos_auth_update" on public.terceros_contactos;
    create policy "terceros_contactos_auth_update" on public.terceros_contactos
      for update to authenticated
      using (public.tiene_acceso_escritura())
      with check (public.tiene_acceso_escritura());
  end if;
end $$;

-- 5.2 GERENTE (directivo) con acceso de escritura en CRM, Ofertas y Proyectos
do $$
begin
  if to_regclass('public.crm_oportunidades') is not null then
    drop policy if exists "crm_oportunidades_authenticated_insert" on public.crm_oportunidades;
    create policy "crm_oportunidades_authenticated_insert" on public.crm_oportunidades
      for insert to authenticated
      with check (
        public.es_super_usuario()
        or public.mi_rol() in ('directivo', 'director_comercial', 'jefe_comercial')
        or (
          public.mi_rol() = 'comercial'
          and (responsable_id is null or responsable_id = auth.uid() or creado_por = auth.uid())
        )
      );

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
      )
      with check (public.puede_editar_crm());
  end if;

  if to_regclass('public.crm_ofertas_preventa') is not null then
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
        or public.mi_rol() in ('directivo', 'director_comercial', 'jefe_comercial', 'preventa', 'comercial')
      );
  end if;

  if to_regclass('public.proyectos') is not null then
    drop policy if exists "proyectos_insert_policy" on public.proyectos;
    create policy "proyectos_insert_policy" on public.proyectos
      for insert to authenticated
      with check (
        public.es_super_usuario()
        or public.mi_rol() in ('directivo', 'director_proyectos', 'director_comercial', 'jefe_comercial', 'comercial')
      );
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 6. SOLO LECTURA EN BASE DE DATOS: COMPRAS (proyectos) Y SUMINISTROS
-- ----------------------------------------------------------------------------
do $$
begin
  -- Suministros: solo Compras, Jefe de Compras, Gerente y Super Usuario escriben
  if to_regclass('public.suministros') is not null then
    drop policy if exists "authenticated_insert" on public.suministros;
    drop policy if exists "escritura_insert_suministros" on public.suministros;
    drop policy if exists "suministros_area_insert" on public.suministros;
    create policy "suministros_area_insert" on public.suministros
      for insert to authenticated
      with check (
        public.es_super_usuario()
        or public.mi_rol() in ('directivo', 'jefe_compras', 'compras')
      );

    drop policy if exists "authenticated_update" on public.suministros;
    drop policy if exists "escritura_update_suministros" on public.suministros;
    drop policy if exists "suministros_area_update" on public.suministros;
    create policy "suministros_area_update" on public.suministros
      for update to authenticated
      using (
        public.es_super_usuario()
        or public.mi_rol() in ('directivo', 'jefe_compras', 'compras')
      )
      with check (
        public.es_super_usuario()
        or public.mi_rol() in ('directivo', 'jefe_compras', 'compras')
      );

    drop policy if exists "authenticated_delete" on public.suministros;
    drop policy if exists "solo_super_delete_suministros" on public.suministros;
    create policy "solo_super_delete_suministros" on public.suministros
      for delete to authenticated
      using (public.es_super_usuario());
  end if;

  -- Compras: Coordinador de Proyectos ('proyectos') es solo lectura en BD
  if to_regclass('public.compras_solicitudes') is not null then
    drop policy if exists "compras_sol_insert" on public.compras_solicitudes;
    create policy "compras_sol_insert" on public.compras_solicitudes
      for insert to authenticated
      with check (public.tiene_acceso_escritura() and public.mi_rol() <> 'proyectos');

    drop policy if exists "compras_sol_update" on public.compras_solicitudes;
    create policy "compras_sol_update" on public.compras_solicitudes
      for update to authenticated
      using (public.tiene_acceso_escritura() and public.mi_rol() <> 'proyectos')
      with check (public.tiene_acceso_escritura() and public.mi_rol() <> 'proyectos');
  end if;

  if to_regclass('public.compras_solicitud_items') is not null then
    drop policy if exists "compras_items_insert" on public.compras_solicitud_items;
    create policy "compras_items_insert" on public.compras_solicitud_items
      for insert to authenticated
      with check (public.tiene_acceso_escritura() and public.mi_rol() <> 'proyectos');

    drop policy if exists "compras_items_update" on public.compras_solicitud_items;
    create policy "compras_items_update" on public.compras_solicitud_items
      for update to authenticated
      using (public.tiene_acceso_escritura() and public.mi_rol() <> 'proyectos')
      with check (public.tiene_acceso_escritura() and public.mi_rol() <> 'proyectos');
  end if;

  if to_regclass('public.compras_ordenes') is not null then
    drop policy if exists "compras_ord_insert" on public.compras_ordenes;
    create policy "compras_ord_insert" on public.compras_ordenes
      for insert to authenticated
      with check (public.tiene_acceso_escritura() and public.mi_rol() <> 'proyectos');

    drop policy if exists "compras_ord_update" on public.compras_ordenes;
    create policy "compras_ord_update" on public.compras_ordenes
      for update to authenticated
      using (public.tiene_acceso_escritura() and public.mi_rol() <> 'proyectos')
      with check (public.tiene_acceso_escritura() and public.mi_rol() <> 'proyectos');
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 7. PUBLICACIÓN REALTIME PARA notificaciones Y profiles (actualización en vivo)
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if to_regclass('public.notificaciones') is not null
       and not exists (
         select 1 from pg_publication_tables
         where pubname = 'supabase_realtime'
           and schemaname = 'public'
           and tablename = 'notificaciones'
       ) then
      alter publication supabase_realtime add table public.notificaciones;
    end if;

    if to_regclass('public.profiles') is not null
       and not exists (
         select 1 from pg_publication_tables
         where pubname = 'supabase_realtime'
           and schemaname = 'public'
           and tablename = 'profiles'
       ) then
      alter publication supabase_realtime add table public.profiles;
    end if;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 8. RECARGA DE ESQUEMA EN POSTGREST
-- ----------------------------------------------------------------------------
notify pgrst, 'reload schema';
