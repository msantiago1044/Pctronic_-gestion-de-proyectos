-- ============================================================================
-- MIGRACIÓN · Reunión 13 Diciembre 2026 — Proyectos, Presupuesto, Avance, Gastos y Compras
-- ----------------------------------------------------------------------------
-- Script 100% aditivo e idempotente (puede ejecutarse múltiples veces sin error).
-- Incluye:
--   1. `public.proyectos`: columna `retencion_garantia_porcentaje` y actualización
--      de RLS `proyectos_update_policy` (permite editar proyectos sin asignar
--      al coordinador si puede abrirlos).
--   2. `public.presupuesto_items`: columnas `medible_avance`, `no_requiere_compra`
--      y `tipo_costo`.
--   3. `public.recalcular_proyecto(uuid)`: cálculo de avance físico real
--      respetando `medible_avance`.
--   4. `public.compras_solicitud_items`: columna `referencia`.
--   5. `public.gastos`: permitir `'Sin clasificar'` en `gastos.tipo`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. PROYECTOS · RETENCIÓN DE GARANTÍA Y RLS UPDATE
-- ----------------------------------------------------------------------------
alter table if exists public.proyectos
  add column if not exists retencion_garantia_porcentaje numeric(5,2) not null default 0;

do $$
begin
  if to_regclass('public.proyectos') is not null then
    drop policy if exists "proyectos_update_policy" on public.proyectos;
    create policy "proyectos_update_policy" on public.proyectos
      for update to authenticated
      using (
        public.es_super_usuario()
        or public.mi_rol() in ('director_proyectos', 'directivo')
        or (
          public.mi_rol() = 'proyectos'
          and (coordinador_id is null or coordinador_id = auth.uid() or created_by = auth.uid())
        )
      )
      with check (
        public.es_super_usuario()
        or public.mi_rol() in ('director_proyectos', 'directivo')
        or (
          public.mi_rol() = 'proyectos'
          and (coordinador_id is null or coordinador_id = auth.uid() or created_by = auth.uid())
        )
      );
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 2. PRESUPUESTO_ITEMS · MEDIBLE EN AVANCE, NO COMPRA Y TIPO DE COSTO
-- ----------------------------------------------------------------------------
alter table if exists public.presupuesto_items
  add column if not exists medible_avance boolean not null default true;

alter table if exists public.presupuesto_items
  add column if not exists no_requiere_compra boolean not null default false;

alter table if exists public.presupuesto_items
  add column if not exists tipo_costo text default null;

create or replace function public.recalcular_proyecto(p_proyecto uuid)
returns void
language plpgsql
as $$
declare
  v_cd numeric;
  v_medible numeric;
  v_ejec numeric;
begin
  -- El valor del contrato sigue incluyendo todos los ítems no adicionales
  select coalesce(sum(total_venta), 0) into v_cd
  from public.presupuesto_items
  where proyecto_id = p_proyecto
    and tipo = 'item'
    and not es_adicional;

  -- El avance físico real solo considera los ítems marcados como medibles en avance
  select coalesce(sum(total_venta), 0) into v_medible
  from public.presupuesto_items
  where proyecto_id = p_proyecto
    and tipo = 'item'
    and not es_adicional
    and coalesce(medible_avance, true) = true;

  select coalesce(sum(least(coalesce(e.cant, 0), i.cantidad) * i.pu_venta), 0)
  into v_ejec
  from public.presupuesto_items i
  left join (
    select presupuesto_item_id, sum(cantidad) as cant
    from public.avance_items
    where proyecto_id = p_proyecto
    group by presupuesto_item_id
  ) e on e.presupuesto_item_id = i.id
  where i.proyecto_id = p_proyecto
    and i.tipo = 'item'
    and not i.es_adicional
    and coalesce(i.medible_avance, true) = true;

  update public.proyectos
  set valor_antes_impuestos = v_cd,
      avance_porcentaje = case when v_medible > 0 then least(100, round(v_ejec / v_medible * 100)) else 0 end
  where id = p_proyecto;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. COMPRAS · REFERENCIA DE ÍTEM
-- ----------------------------------------------------------------------------
alter table if exists public.compras_solicitud_items
  add column if not exists referencia text default null;

-- ----------------------------------------------------------------------------
-- 4. GASTOS · PERMITIR 'Sin clasificar' EN tipo
-- ----------------------------------------------------------------------------
do $$
declare
  c_name text;
begin
  if to_regclass('public.gastos') is not null then
    for c_name in
      select conname
      from pg_constraint
      where conrelid = 'public.gastos'::regclass
        and contype = 'c'
        and pg_get_constraintdef(oid) ilike '%tipo%'
    loop
      execute format('alter table public.gastos drop constraint if exists %I;', c_name);
    end loop;

    alter table public.gastos
      add constraint gastos_tipo_check
      check (tipo in (
        'Sin clasificar',
        'Material',
        'Equipo',
        'Suministro',
        'Alquiler',
        'Transporte',
        'Mano de obra contratista'
      ));
  end if;
end $$;

notify pgrst, 'reload schema';
