-- ============================================================================
-- MIGRACIÓN · Diciembre 2026 — Trazabilidad Global (Auditoría) y Permisos por Área en Terceros
-- ----------------------------------------------------------------------------
-- Script 100% aditivo e idempotente (puede ejecutarse múltiples veces sin error).
-- Incluye:
--   1. Tabla `public.auditoria_cambios` (inmutable para usuarios; solo lectura
--      para Super Usuario y Directivo).
--   2. Función helper `public.fn_auditoria_modulo(text)` y trigger genérico
--      `public.fn_auditar_cambio()` adjunto automáticamente a todas las tablas
--      de `public` (excepto `auditoria_cambios` y `notificaciones`).
--   3. Funciones helper RLS por área para Terceros:
--        - `public.puede_registrar_clientes()`      → Área Comercial (+ Super Usuario)
--        - `public.puede_registrar_contratistas()`  → Área de Proyectos (+ Super Usuario)
--        - `public.puede_registrar_proveedores()`   → Área de Compras (+ Super Usuario)
--   4. Políticas RLS actualizadas en `clientes`, `clientes_contactos`,
--      `contratistas`, `proveedores`, `proveedores_contactos`, `terceros` y
--      `terceros_contactos`, más trigger `BEFORE UPDATE` en `public.terceros`
--      para impedir alterar flags de rol (`es_cliente`, `es_proveedor`,
--      `es_contratista`) fuera del área autorizada.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. TABLA DE AUDITORÍA / TRAZABILIDAD GLOBAL
-- ----------------------------------------------------------------------------
create table if not exists public.auditoria_cambios (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  usuario_id uuid,
  usuario_nombre text not null,
  usuario_email text,
  usuario_rol text,
  tabla text not null,
  modulo text not null,
  accion text not null check (accion in ('INSERT', 'UPDATE', 'DELETE')),
  registro_id text,
  resumen text,
  campos_modificados text[],
  datos_anteriores jsonb,
  datos_nuevos jsonb
);

create index if not exists idx_auditoria_created_at
  on public.auditoria_cambios (created_at desc);

create index if not exists idx_auditoria_usuario_created_at
  on public.auditoria_cambios (usuario_id, created_at desc);

create index if not exists idx_auditoria_modulo_created_at
  on public.auditoria_cambios (modulo, created_at desc);

create index if not exists idx_auditoria_tabla_created_at
  on public.auditoria_cambios (tabla, created_at desc);

create index if not exists idx_auditoria_accion_created_at
  on public.auditoria_cambios (accion, created_at desc);

alter table public.auditoria_cambios enable row level security;

drop policy if exists "auditoria_select_super_directivo" on public.auditoria_cambios;
drop policy if exists "auditoria_insert" on public.auditoria_cambios;
drop policy if exists "auditoria_update" on public.auditoria_cambios;
drop policy if exists "auditoria_delete" on public.auditoria_cambios;

create policy "auditoria_select_super_directivo" on public.auditoria_cambios
  for select to authenticated
  using (
    public.es_super_usuario()
    or public.mi_rol() = 'directivo'
  );

-- ----------------------------------------------------------------------------
-- 2. MAPEO DE TABLAS A MÓDULOS LEGIBLES
-- ----------------------------------------------------------------------------
create or replace function public.fn_auditoria_modulo(p_tabla text)
returns text
language sql
immutable
as $$
  select case lower(coalesce(p_tabla, ''))
    when 'proyectos' then 'Proyectos'
    when 'presupuesto_items' then 'Proyectos'
    when 'avance_registros' then 'Proyectos'
    when 'avance_items' then 'Proyectos'
    when 'cortes_cliente' then 'Proyectos'
    when 'cortes_cliente_items' then 'Proyectos'
    when 'cortes_mo' then 'Proyectos'
    when 'cortes_mo_items' then 'Proyectos'
    when 'cortes_pago' then 'Proyectos'
    when 'registro_mo_propia' then 'Proyectos'
    when 'gastos' then 'Proyectos'
    when 'cronograma_actividades' then 'Proyectos'
    when 'proyecto_cronograma' then 'Proyectos'
    when 'proyecto_contratistas' then 'Proyectos'
    when 'documentos' then 'Proyectos'
    when 'tarifas_tecnicos' then 'Proyectos'
    when 'crm_oportunidades' then 'CRM Comercial'
    when 'crm_actividades' then 'CRM Comercial'
    when 'crm_ofertas_preventa' then 'Ofertas Pre-venta'
    when 'compras' then 'Compras'
    when 'compras_solicitudes' then 'Compras'
    when 'compras_solicitud_items' then 'Compras'
    when 'compras_ordenes' then 'Compras'
    when 'terceros' then 'Terceros'
    when 'terceros_contactos' then 'Terceros'
    when 'clientes' then 'Terceros'
    when 'clientes_contactos' then 'Terceros'
    when 'proveedores' then 'Terceros'
    when 'proveedores_contactos' then 'Terceros'
    when 'contratistas' then 'Terceros'
    when 'facturas' then 'Facturación'
    when 'suministros' then 'Suministros'
    when 'empresas' then 'Empresas'
    when 'profiles' then 'Usuarios'
    when 'configuracion_plataforma' then 'Configuración'
    when 'feedback_plataforma' then 'Mejoras Plataforma'
    else initcap(replace(coalesce(p_tabla, 'sistema'), '_', ' '))
  end;
$$;

-- ----------------------------------------------------------------------------
-- 3. FUNCIÓN TRIGGER DE AUDITORÍA GENÉRICA (SECURITY DEFINER)
-- ----------------------------------------------------------------------------
create or replace function public.fn_auditar_cambio()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_nombre text;
  v_email text;
  v_rol text;
  v_old jsonb;
  v_new jsonb;
  v_ref jsonb;
  v_diff_old jsonb := '{}'::jsonb;
  v_diff_new jsonb := '{}'::jsonb;
  v_campos text[] := array[]::text[];
  v_key text;
  v_registro_id text;
  v_resumen text;
  v_modulo text;
begin
  begin
    v_uid := auth.uid();

    if v_uid is not null then
      select p.nombre_completo, p.email, p.rol
        into v_nombre, v_email, v_rol
      from public.profiles p
      where p.id = v_uid
      limit 1;

      if v_email is null or btrim(v_email) = '' then
        begin
          v_email := nullif(btrim(coalesce(auth.jwt()->>'email', '')), '');
        exception when others then
          v_email := null;
        end;
      end if;

      v_nombre := coalesce(nullif(btrim(v_nombre), ''), v_email, v_uid::text);
      v_rol := coalesce(nullif(btrim(v_rol), ''), 'sin_rol');
    else
      v_nombre := coalesce(nullif(btrim(current_user), ''), 'Sistema / SQL');
      v_email := null;
      v_rol := 'sistema';
    end if;

    if TG_OP = 'INSERT' then
      v_new := to_jsonb(NEW);
      v_old := null;
      v_ref := v_new;
      v_diff_old := null;
      v_diff_new := v_new;
      select coalesce(array_agg(k order by k), array[]::text[])
        into v_campos
      from jsonb_object_keys(v_new) as k
      where k <> 'updated_at';
    elsif TG_OP = 'DELETE' then
      v_old := to_jsonb(OLD);
      v_new := null;
      v_ref := v_old;
      v_diff_old := v_old;
      v_diff_new := null;
      v_campos := null;
    elsif TG_OP = 'UPDATE' then
      v_old := to_jsonb(OLD);
      v_new := to_jsonb(NEW);
      v_ref := v_new;

      for v_key in
        select distinct k
        from (
          select jsonb_object_keys(v_old) as k
          union
          select jsonb_object_keys(v_new) as k
        ) keys
        where k <> 'updated_at'
        order by k
      loop
        if (v_old -> v_key) is distinct from (v_new -> v_key) then
          v_campos := array_append(v_campos, v_key);
          v_diff_old := jsonb_set(v_diff_old, array[v_key], coalesce(v_old -> v_key, 'null'::jsonb), true);
          v_diff_new := jsonb_set(v_diff_new, array[v_key], coalesce(v_new -> v_key, 'null'::jsonb), true);
        end if;
      end loop;

      -- Si solo cambió updated_at (o ningún campo cambió), no duplicar registro
      if coalesce(array_length(v_campos, 1), 0) = 0 then
        return NEW;
      end if;
    end if;

    v_registro_id := coalesce(
      nullif(btrim(v_ref->>'id'), ''),
      nullif(btrim(v_ref->>'clave'), ''),
      ''
    );

    v_resumen := left(
      coalesce(
        nullif(btrim(v_ref->>'nombre'), ''),
        nullif(btrim(v_ref->>'titulo'), ''),
        nullif(btrim(v_ref->>'nombre_completo'), ''),
        nullif(btrim(v_ref->>'numero_factura'), ''),
        nullif(btrim(v_ref->>'numero_orden'), ''),
        nullif(btrim(v_ref->>'codigo'), ''),
        nullif(btrim(v_ref->>'descripcion'), ''),
        nullif(btrim(v_ref->>'concepto'), ''),
        nullif(btrim(v_ref->>'clave'), ''),
        nullif(btrim(v_ref->>'email'), ''),
        ''
      ),
      180
    );

    v_modulo := public.fn_auditoria_modulo(TG_TABLE_NAME);

    insert into public.auditoria_cambios (
      usuario_id,
      usuario_nombre,
      usuario_email,
      usuario_rol,
      tabla,
      modulo,
      accion,
      registro_id,
      resumen,
      campos_modificados,
      datos_anteriores,
      datos_nuevos
    ) values (
      v_uid,
      v_nombre,
      v_email,
      v_rol,
      TG_TABLE_NAME,
      v_modulo,
      TG_OP,
      nullif(v_registro_id, ''),
      nullif(v_resumen, ''),
      v_campos,
      v_diff_old,
      v_diff_new
    );
  exception when others then
    raise warning 'fn_auditar_cambio falló en %.%: %', TG_TABLE_SCHEMA, TG_TABLE_NAME, SQLERRM;
  end;

  if TG_OP = 'DELETE' then
    return OLD;
  end if;
  return NEW;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. ADJUNTAR TRIGGER A TODAS LAS TABLAS DE PUBLIC
-- ----------------------------------------------------------------------------
do $$
declare
  v_tabla text;
begin
  for v_tabla in
    select tablename
    from pg_tables
    where schemaname = 'public'
      and tablename not in ('auditoria_cambios', 'notificaciones')
    order by tablename
  loop
    execute format('drop trigger if exists trg_auditoria_cambios on public.%I;', v_tabla);
    execute format(
      'create trigger trg_auditoria_cambios after insert or update or delete on public.%I for each row execute function public.fn_auditar_cambio();',
      v_tabla
    );
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 5. HELPERS RLS POR ÁREA PARA TERCEROS
-- ----------------------------------------------------------------------------
create or replace function public.puede_registrar_clientes()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.es_super_usuario()
    or public.mi_rol() in ('director_comercial', 'jefe_comercial', 'comercial', 'preventa');
$$;

create or replace function public.puede_registrar_contratistas()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.es_super_usuario()
    or public.mi_rol() in ('director_proyectos', 'proyectos');
$$;

create or replace function public.puede_registrar_proveedores()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.es_super_usuario()
    or public.mi_rol() in ('jefe_compras', 'compras');
$$;

-- ----------------------------------------------------------------------------
-- 6. POLÍTICAS RLS · CLIENTES, CONTRATISTAS, PROVEEDORES Y TERCEROS
-- ----------------------------------------------------------------------------

-- 6.1 CLIENTES (solo área comercial + super_usuario)
do $$
begin
  if to_regclass('public.clientes') is not null then
    alter table public.clientes enable row level security;

    drop policy if exists "authenticated_insert" on public.clientes;
    drop policy if exists "escritura_insert_clientes" on public.clientes;
    drop policy if exists "clientes_area_insert" on public.clientes;
    create policy "clientes_area_insert" on public.clientes
      for insert to authenticated
      with check (public.puede_registrar_clientes());

    drop policy if exists "authenticated_update" on public.clientes;
    drop policy if exists "escritura_update_clientes" on public.clientes;
    drop policy if exists "clientes_area_update" on public.clientes;
    create policy "clientes_area_update" on public.clientes
      for update to authenticated
      using (public.puede_registrar_clientes())
      with check (public.puede_registrar_clientes());

    drop policy if exists "authenticated_delete" on public.clientes;
    drop policy if exists "solo_admin_delete_clientes" on public.clientes;
    drop policy if exists "solo_super_delete_clientes" on public.clientes;
    create policy "solo_super_delete_clientes" on public.clientes
      for delete to authenticated
      using (public.es_super_usuario());
  end if;
end $$;

-- 6.2 CLIENTES_CONTACTOS (solo área comercial + super_usuario)
do $$
begin
  if to_regclass('public.clientes_contactos') is not null then
    alter table public.clientes_contactos enable row level security;

    drop policy if exists "authenticated_insert" on public.clientes_contactos;
    drop policy if exists "escritura_insert_clientes_contactos" on public.clientes_contactos;
    drop policy if exists "clientes_contactos_area_insert" on public.clientes_contactos;
    create policy "clientes_contactos_area_insert" on public.clientes_contactos
      for insert to authenticated
      with check (public.puede_registrar_clientes());

    drop policy if exists "authenticated_update" on public.clientes_contactos;
    drop policy if exists "escritura_update_clientes_contactos" on public.clientes_contactos;
    drop policy if exists "clientes_contactos_area_update" on public.clientes_contactos;
    create policy "clientes_contactos_area_update" on public.clientes_contactos
      for update to authenticated
      using (public.puede_registrar_clientes())
      with check (public.puede_registrar_clientes());

    drop policy if exists "authenticated_delete" on public.clientes_contactos;
    drop policy if exists "solo_super_delete_clientes_contactos" on public.clientes_contactos;
    create policy "solo_super_delete_clientes_contactos" on public.clientes_contactos
      for delete to authenticated
      using (public.es_super_usuario());
  end if;
end $$;

-- 6.3 CONTRATISTAS (solo área de proyectos + super_usuario)
do $$
begin
  if to_regclass('public.contratistas') is not null then
    alter table public.contratistas enable row level security;

    drop policy if exists "authenticated_insert" on public.contratistas;
    drop policy if exists "escritura_insert_contratistas" on public.contratistas;
    drop policy if exists "contratistas_area_insert" on public.contratistas;
    create policy "contratistas_area_insert" on public.contratistas
      for insert to authenticated
      with check (public.puede_registrar_contratistas());

    drop policy if exists "authenticated_update" on public.contratistas;
    drop policy if exists "escritura_update_contratistas" on public.contratistas;
    drop policy if exists "contratistas_area_update" on public.contratistas;
    create policy "contratistas_area_update" on public.contratistas
      for update to authenticated
      using (public.puede_registrar_contratistas())
      with check (public.puede_registrar_contratistas());

    drop policy if exists "authenticated_delete" on public.contratistas;
    drop policy if exists "solo_super_delete_contratistas" on public.contratistas;
    create policy "solo_super_delete_contratistas" on public.contratistas
      for delete to authenticated
      using (public.es_super_usuario());
  end if;
end $$;

-- 6.4 PROVEEDORES (solo área de compras + super_usuario)
do $$
begin
  if to_regclass('public.proveedores') is not null then
    alter table public.proveedores enable row level security;

    drop policy if exists "authenticated_insert" on public.proveedores;
    drop policy if exists "escritura_insert_proveedores" on public.proveedores;
    drop policy if exists "proveedores_area_insert" on public.proveedores;
    create policy "proveedores_area_insert" on public.proveedores
      for insert to authenticated
      with check (public.puede_registrar_proveedores());

    drop policy if exists "authenticated_update" on public.proveedores;
    drop policy if exists "escritura_update_proveedores" on public.proveedores;
    drop policy if exists "proveedores_area_update" on public.proveedores;
    create policy "proveedores_area_update" on public.proveedores
      for update to authenticated
      using (public.puede_registrar_proveedores())
      with check (public.puede_registrar_proveedores());

    drop policy if exists "authenticated_delete" on public.proveedores;
    drop policy if exists "solo_super_delete_proveedores" on public.proveedores;
    create policy "solo_super_delete_proveedores" on public.proveedores
      for delete to authenticated
      using (public.es_super_usuario());
  end if;
end $$;

-- 6.5 PROVEEDORES_CONTACTOS (solo área de compras + super_usuario)
do $$
begin
  if to_regclass('public.proveedores_contactos') is not null then
    alter table public.proveedores_contactos enable row level security;

    drop policy if exists "authenticated_insert" on public.proveedores_contactos;
    drop policy if exists "escritura_insert_proveedores_contactos" on public.proveedores_contactos;
    drop policy if exists "proveedores_contactos_area_insert" on public.proveedores_contactos;
    create policy "proveedores_contactos_area_insert" on public.proveedores_contactos
      for insert to authenticated
      with check (public.puede_registrar_proveedores());

    drop policy if exists "authenticated_update" on public.proveedores_contactos;
    drop policy if exists "escritura_update_proveedores_contactos" on public.proveedores_contactos;
    drop policy if exists "proveedores_contactos_area_update" on public.proveedores_contactos;
    create policy "proveedores_contactos_area_update" on public.proveedores_contactos
      for update to authenticated
      using (public.puede_registrar_proveedores())
      with check (public.puede_registrar_proveedores());

    drop policy if exists "authenticated_delete" on public.proveedores_contactos;
    drop policy if exists "solo_super_delete_proveedores_contactos" on public.proveedores_contactos;
    create policy "solo_super_delete_proveedores_contactos" on public.proveedores_contactos
      for delete to authenticated
      using (public.es_super_usuario());
  end if;
end $$;

-- 6.6 TERCEROS + TRIGGER ANTI-ESCALAMIENTO DE ROLES DE ÁREA
create or replace function public.fn_terceros_validar_roles_area()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.es_super_usuario() then
    if NEW.es_cliente is distinct from OLD.es_cliente and not public.puede_registrar_clientes() then
      raise exception 'Solo el área comercial o un Super Usuario puede modificar el tipo Cliente.';
    end if;
    if NEW.es_proveedor is distinct from OLD.es_proveedor and not public.puede_registrar_proveedores() then
      raise exception 'Solo el área de compras o un Super Usuario puede modificar el tipo Proveedor.';
    end if;
    if NEW.es_contratista is distinct from OLD.es_contratista and not public.puede_registrar_contratistas() then
      raise exception 'Solo el área de proyectos o un Super Usuario puede modificar el tipo Contratista.';
    end if;
  end if;
  return NEW;
end;
$$;

do $$
begin
  if to_regclass('public.terceros') is not null then
    alter table public.terceros enable row level security;

    drop trigger if exists trg_terceros_validar_roles_area on public.terceros;
    create trigger trg_terceros_validar_roles_area
      before update on public.terceros
      for each row execute function public.fn_terceros_validar_roles_area();

    drop policy if exists "terceros_auth_insert" on public.terceros;
    create policy "terceros_auth_insert" on public.terceros
      for insert to authenticated
      with check (
        (coalesce(es_cliente, false) or coalesce(es_proveedor, false) or coalesce(es_contratista, false))
        and (not coalesce(es_cliente, false) or public.puede_registrar_clientes())
        and (not coalesce(es_proveedor, false) or public.puede_registrar_proveedores())
        and (not coalesce(es_contratista, false) or public.puede_registrar_contratistas())
      );

    drop policy if exists "terceros_auth_update" on public.terceros;
    create policy "terceros_auth_update" on public.terceros
      for update to authenticated
      using (
        public.es_super_usuario()
        or (coalesce(es_cliente, false) and public.puede_registrar_clientes())
        or (coalesce(es_proveedor, false) and public.puede_registrar_proveedores())
        or (coalesce(es_contratista, false) and public.puede_registrar_contratistas())
      )
      with check (
        public.es_super_usuario()
        or (coalesce(es_cliente, false) and public.puede_registrar_clientes())
        or (coalesce(es_proveedor, false) and public.puede_registrar_proveedores())
        or (coalesce(es_contratista, false) and public.puede_registrar_contratistas())
      );

    drop policy if exists "terceros_super_delete" on public.terceros;
    drop policy if exists "solo_super_delete_terceros" on public.terceros;
    create policy "solo_super_delete_terceros" on public.terceros
      for delete to authenticated
      using (public.es_super_usuario());
  end if;
end $$;

-- 6.7 TERCEROS_CONTACTOS
do $$
begin
  if to_regclass('public.terceros_contactos') is not null then
    alter table public.terceros_contactos enable row level security;

    drop policy if exists "terceros_contactos_auth_insert" on public.terceros_contactos;
    create policy "terceros_contactos_auth_insert" on public.terceros_contactos
      for insert to authenticated
      with check (
        public.es_super_usuario()
        or exists (
          select 1
          from public.terceros t
          where t.id = tercero_id
            and (
              (coalesce(t.es_cliente, false) and public.puede_registrar_clientes())
              or (coalesce(t.es_proveedor, false) and public.puede_registrar_proveedores())
              or (coalesce(t.es_contratista, false) and public.puede_registrar_contratistas())
            )
        )
      );

    drop policy if exists "terceros_contactos_auth_update" on public.terceros_contactos;
    create policy "terceros_contactos_auth_update" on public.terceros_contactos
      for update to authenticated
      using (
        public.es_super_usuario()
        or exists (
          select 1
          from public.terceros t
          where t.id = tercero_id
            and (
              (coalesce(t.es_cliente, false) and public.puede_registrar_clientes())
              or (coalesce(t.es_proveedor, false) and public.puede_registrar_proveedores())
              or (coalesce(t.es_contratista, false) and public.puede_registrar_contratistas())
            )
        )
      )
      with check (
        public.es_super_usuario()
        or exists (
          select 1
          from public.terceros t
          where t.id = tercero_id
            and (
              (coalesce(t.es_cliente, false) and public.puede_registrar_clientes())
              or (coalesce(t.es_proveedor, false) and public.puede_registrar_proveedores())
              or (coalesce(t.es_contratista, false) and public.puede_registrar_contratistas())
            )
        )
      );

    drop policy if exists "terceros_contactos_auth_delete" on public.terceros_contactos;
    drop policy if exists "solo_super_delete_terceros_contactos" on public.terceros_contactos;
    create policy "solo_super_delete_terceros_contactos" on public.terceros_contactos
      for delete to authenticated
      using (public.es_super_usuario());
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 7. RECARGA DE ESQUEMA EN POSTGREST
-- ----------------------------------------------------------------------------
notify pgrst, 'reload schema';
