// ============================================================================
// PROYECTOS · pestañas COTIZACIÓN y PRESUPUESTO DE COSTOS.
// Las dos leen la misma tabla madre (presupuesto_items), ítem por ítem:
//   · Cotización: lo que se le ofreció al cliente (referencia, marca, cantidad,
//     precio unitario...). De aquí sale el valor del contrato. Aquí se agregan,
//     mueven y borran filas.
//   · Presupuesto de costos: el costo de material/equipos de cada ítem de la
//     cotización y el margen. El cliente nunca ve estas columnas. (La mano de
//     obra va en la Fase 3; transporte y alquiler salen de Gastos.)
// Importar / exportar usan la plantilla de cotización de Pctronic
// (docs/Plantilla_Cotizacion_Pctronic.xlsx); la de costos le agrega columnas.
// Edición directa en la tabla (se guarda al salir de cada celda).
// ============================================================================
(function (PCT) {
  // --------------------------------------------------------------------
  // Definición de columnas
  // --------------------------------------------------------------------
  // t: text | num | money | check (editables)   calc: valor calculado
  const COL = {
    codigo: { l: "#", f: "codigo", t: "text", w: "w-14" },
    referencia: { l: "Referencia", f: "referencia", t: "text", w: "w-28" },
    descripcion: { l: "Descripción", f: "descripcion", t: "text", w: "min-w-[260px]" },
    marca: { l: "Marca", f: "marca", t: "text", w: "w-24" },
    unidad: { l: "Und", f: "unidad", t: "text", w: "w-14" },
    cantidad: { l: "Cant.", f: "cantidad", t: "num", w: "w-20" },
    tiempo_entrega: { l: "Tiempo de entrega", f: "tiempo_entrega", t: "text", w: "w-24" },
    pu_venta: { l: "Precio unitario", f: "pu_venta", t: "money", w: "w-28" },
    total_venta: { l: "Subtotal", calc: (c) => c.totalVenta, fmt: "money" },
    observaciones: { l: "Observaciones", f: "observaciones", t: "text", w: "min-w-[160px]" },
    cu_material: { l: "C.U. material (sin IVA)", f: "cu_material", t: "money", w: "w-28", nullable: true },
    cu_mat_iva: { l: "C.U. material (con IVA)", calc: (c) => c.cuMatIva, fmt: "money" },
    costo_total: { l: "Costo total", calc: (c) => c.costoTotal, fmt: "money" },
    costo_real_estimado_total: { l: "Costo Real Est.", f: "costo_real_estimado_total", t: "money", w: "w-32", nullable: true },
    margen: { l: "Margen $", calc: (c) => c.margen, fmt: "money" },
    margen_pct: { l: "Margen %", calc: (c) => c.margenPct, fmt: "pct" },
    no_requiere_compra: { l: "No comprar", f: "no_requiere_compra", t: "check", w: "w-16" },
    es_adicional: { l: "Adic.", f: "es_adicional", t: "check", w: "w-12" },
  };

  const COLS_COTIZACION = ["codigo", "referencia", "descripcion", "marca", "unidad", "cantidad", "tiempo_entrega", "pu_venta", "total_venta", "observaciones", "es_adicional"];

  const MODOS = {
    cotizacion: {
      vistas: {
        cotizacion: { etiqueta: "Cotización", cols: COLS_COTIZACION, resumen: "total_venta" },
        adicionales: { etiqueta: "Adicionales", cols: COLS_COTIZACION, resumen: "total_venta", soloAdicionales: true },
      },
      editaFilas: true,
      permiteBorrar: true,
      // en la cotización todo es editable
      soloLectura: new Set(),
    },
    costos: {
      vistas: {
        costos: {
          etiqueta: "Costos",
          cols: ["codigo", "referencia", "descripcion", "unidad", "cantidad", "total_venta", "cu_material", "cu_mat_iva", "costo_total", "costo_real_estimado_total", "margen", "margen_pct", "no_requiere_compra"],
          resumen: "costo_total",
        },
      },
      editaFilas: false,
      permiteBorrar: true,
      // lo que viene de la cotización se cambia en la pestaña Cotización (referencia y no_requiere_compra sí son editables aquí)
      soloLectura: new Set(["codigo", "descripcion", "unidad", "cantidad", "pu_venta", "es_adicional"]),
    },
  };

  const CLASE_CELDA =
    "w-full rounded border border-transparent bg-transparent px-1.5 py-1 text-xs hover:border-gray-300 focus:border-primary focus:bg-white focus:ring-1 focus:ring-primary";

  const fmtCalc = (valor, fmt) => {
    if (valor === null || valor === undefined) return "—";
    return fmt === "pct" ? PCT.fmtPct(valor) : formatoMoneda(valor);
  };

  PCT.renderCotizacion = (root) => renderTabla(root, "cotizacion");
  PCT.renderCostos = (root) => renderTabla(root, "costos");

  function renderTabla(root, modo) {
    const M = MODOS[modo];
    const VISTAS = M.vistas;
    let vista = Object.keys(VISTAS)[0];
    const esCostos = modo === "costos";
    const capitulosColapsados = new Set();
    const seleccionadosCompra = new Set();
    const cantCompraMap = new Map();
    const cantCompradaMap = new Map();

    const cargarComprado = async () => {
      const p = PCT.estado.proyecto;
      if (!p?.id) return;
      try {
        const { data, error } = await window.sb
          .from("compras_solicitud_items")
          .select("presupuesto_item_id, cantidad_solicitada, compras_solicitudes!inner(proyecto_id, estado)")
          .eq("compras_solicitudes.proyecto_id", p.id)
          .neq("compras_solicitudes.estado", "rechazada");
        if (error) throw error;
        cantCompradaMap.clear();
        (data || []).forEach((r) => {
          if (!r.presupuesto_item_id) return;
          const prev = cantCompradaMap.get(r.presupuesto_item_id) || 0;
          cantCompradaMap.set(r.presupuesto_item_id, prev + PCT.num(r.cantidad_solicitada));
        });
      } catch (err) {
        manejarError(err, "No se pudieron cargar las cantidades compradas");
      }
    };

    const btnBarra = "flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50";
    const barraExcel =
      modo === "cotizacion"
        ? `<button type="button" id="pres-plantilla" class="${btnBarra}"><span class="material-symbols-outlined text-[16px]">download</span> Plantilla</button>
           <label class="${btnBarra} cursor-pointer"><span class="material-symbols-outlined text-[16px]">upload</span> Importar cotización<input type="file" id="pres-importar" accept=".xlsx,.xls" class="hidden" /></label>
           <button type="button" id="pres-exportar" class="${btnBarra}"><span class="material-symbols-outlined text-[16px]">table_view</span> Exportar</button>`
        : `<button type="button" id="pres-enviar-compras" class="flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"><span class="material-symbols-outlined text-[16px]">shopping_cart</span> Enviar a Compras (<span id="pres-sel-count">0</span>)</button>
           <button type="button" id="pres-exportar" class="${btnBarra}"><span class="material-symbols-outlined text-[16px]">table_view</span> Exportar costos (plantilla)</button>
           <label class="${btnBarra} cursor-pointer"><span class="material-symbols-outlined text-[16px]">upload</span> Importar costos<input type="file" id="pres-importar" accept=".xlsx,.xls" class="hidden" /></label>`;

    const barraFilas = M.editaFilas
      ? `<div class="flex flex-wrap items-center gap-2">
          <button type="button" data-nuevo="capitulo" class="rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-blue-100">+ Capítulo</button>
          <button type="button" data-nuevo="subcapitulo" class="rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-blue-100">+ Subcapítulo</button>
          <button type="button" data-nuevo="item" class="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700">+ Ítem</button>
          <button type="button" data-nuevo="adicional" class="rounded-lg bg-amber-100 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-200">+ Ítem adicional</button>
          <span class="text-xs text-gray-400">Los adicionales salen en obra y no estaban en el contrato: se avanzan y se cortan como cualquier ítem, pero no cambian el valor base del contrato.</span>
        </div>`
      : `<p class="text-xs text-gray-500">El costo de material y equipos de cada ítem de la Cotización (la mano de obra va en la Fase 3). El cliente no ve esta información. Para agregar o quitar ítems, o cambiar cantidades y precios de venta, ve a la pestaña <b>Cotización</b>. Para llenar los costos en Excel: <b>Exportar costos</b>, llena la columna «C.U. material» y vuelve a <b>Importar costos</b>.</p>`;

    root.innerHTML = `
      <div class="space-y-4">
        <div id="pres-kpis" class="${PCT.CLASE_PANEL_KPIS}"></div>
        ${esCostos ? `<div id="pres-papel-real" class="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3"></div>` : ""}

        <div class="flex flex-wrap items-center justify-between gap-3">
          <div id="pres-vistas" class="flex flex-wrap gap-1.5"></div>
          <div class="flex flex-wrap items-center gap-2">${barraExcel}</div>
        </div>

        ${barraFilas}

        <div class="overflow-x-auto rounded-xl border border-gray-200 bg-white">
          <table class="min-w-full text-sm" id="pres-tabla">
            <thead class="sticky top-0 bg-gray-50 text-left text-[11px] font-semibold uppercase text-gray-500"></thead>
            <tbody></tbody>
            <tfoot class="bg-gray-50 text-xs font-bold text-gray-800"></tfoot>
          </table>
        </div>
      </div>`;

    const thead = root.querySelector("thead");
    const tbody = root.querySelector("tbody");
    const tfoot = root.querySelector("tfoot");

    // ------------------------------------------------------------------
    // KPIs + Resumen En Papel vs. Real (Caja Requerida)
    // ------------------------------------------------------------------
    const tarjeta = (titulo, valor, sub = "") => PCT.tarjetaKpi(titulo, valor, sub);

    const pintarPapelVsReal = () => {
      if (!esCostos) return;
      const box = root.querySelector("#pres-papel-real");
      if (!box) return;
      const p = PCT.estado.proyecto || {};
      const pr = PCT.calcPapelVsReal(PCT.estado.items, PCT.estado.finanzas?.gastado, p);
      const colorAhorro =
        pr.ahorroProyectado > 0 ? "text-emerald-700" : pr.ahorroProyectado < 0 ? "text-red-600" : "text-gray-900";
      const trmTxt = PCT.num(p.trm_cotizacion) > 0 ? `TRM cotización: ${formatoMoneda(p.trm_cotizacion)}` : "";
      box.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 class="text-xs font-bold uppercase tracking-wide text-indigo-950 flex items-center gap-1.5">
              <span class="material-symbols-outlined text-[16px] text-indigo-600" aria-hidden="true">account_balance_wallet</span>
              En Papel vs. Real (Caja Requerida)
              ${pr.tieneOverride ? `<span class="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">Ajuste manual activo</span>` : ""}
              ${trmTxt ? `<span class="rounded-full bg-white border border-indigo-200 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">${escapeHtml(trmTxt)}</span>` : ""}
            </h3>
            ${p.nota_falta_real ? `<p class="mt-0.5 text-[11px] text-indigo-800/80">Nota: ${escapeHtml(p.nota_falta_real)}</p>` : `<p class="mt-0.5 text-[11px] text-indigo-800/70">Compara el costo presupuestado en papel contra lo que realmente hace falta en caja para terminar la obra.</p>`}
          </div>
          <button type="button" id="btn-ajustar-falta-real"
            class="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50 shadow-sm">
            <span class="material-symbols-outlined text-[15px]" aria-hidden="true">tune</span>
            Ajustar Falta Real del Proyecto
          </button>
        </div>
        <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
          <div class="rounded-lg border border-gray-200 bg-white px-3 py-2.5">
            <p class="text-[10px] font-semibold uppercase text-gray-500">Ppto. Base (En papel)</p>
            <p class="mt-0.5 text-sm font-bold tabular-nums text-gray-900">${formatoMoneda(pr.pptoPapel)}</p>
          </div>
          <div class="rounded-lg border border-gray-200 bg-white px-3 py-2.5">
            <p class="text-[10px] font-semibold uppercase text-gray-500">Gastado real</p>
            <p class="mt-0.5 text-sm font-bold tabular-nums text-gray-900">${formatoMoneda(pr.gastadoReal)}</p>
          </div>
          <div class="rounded-lg border border-gray-200 bg-white px-3 py-2.5">
            <p class="text-[10px] font-semibold uppercase text-gray-500">Falta en papel</p>
            <p class="mt-0.5 text-sm font-bold tabular-nums text-gray-700">${formatoMoneda(pr.faltaPapel)}</p>
          </div>
          <div class="rounded-lg border border-indigo-200 bg-white px-3 py-2.5 ring-1 ring-indigo-100">
            <p class="text-[10px] font-semibold uppercase text-indigo-700">Falta real (caja)</p>
            <p class="mt-0.5 text-sm font-bold tabular-nums text-indigo-900">${formatoMoneda(pr.faltaReal)}</p>
          </div>
          <div class="rounded-lg border border-gray-200 bg-white px-3 py-2.5">
            <p class="text-[10px] font-semibold uppercase text-gray-500">Ahorro proyectado</p>
            <p class="mt-0.5 text-sm font-bold tabular-nums ${colorAhorro}">${formatoMoneda(pr.ahorroProyectado)}</p>
          </div>
        </div>`;

      box.querySelector("#btn-ajustar-falta-real")?.addEventListener("click", () => {
        const proy = PCT.estado.proyecto || {};
        const prActual = PCT.calcPapelVsReal(PCT.estado.items, PCT.estado.finanzas?.gastado, proy);
        const modal = PCT.modal({
          titulo: "Ajustar Falta Real del Proyecto (Caja)",
          ancho: "max-w-md",
          html: `
            <div class="space-y-3 text-xs">
              <p class="text-gray-600">
                Calculado por ítems: <b>${formatoMoneda(Math.max(0, prActual.costoEstimadoReal - prActual.gastadoReal))}</b>.
                Deja el campo vacío para volver al cálculo automático por ítem.
              </p>
              <div>
                <label class="mb-1 block font-medium text-gray-700">Falta real manual (COP)</label>
                <input id="adj-falta-real" type="text" inputmode="decimal" placeholder="Automático por ítems"
                  class="input-moneda w-full rounded-lg border-gray-300 text-sm font-semibold focus:border-primary focus:ring-primary" />
              </div>
              <div>
                <label class="mb-1 block font-medium text-gray-700">TRM de cotización (opcional)</label>
                <input id="adj-trm" type="number" step="0.01" min="0" value="${proy.trm_cotizacion ?? ""}" placeholder="Ej. 4200"
                  class="w-full rounded-lg border-gray-300 text-sm focus:border-primary focus:ring-primary" />
              </div>
              <div>
                <label class="mb-1 block font-medium text-gray-700">Nota de ajuste real</label>
                <textarea id="adj-nota" rows="2" placeholder="Ej. Cableado y equipos críticos ya en bodega..."
                  class="w-full rounded-lg border-gray-300 text-xs focus:border-primary focus:ring-primary">${escapeHtml(proy.nota_falta_real || "")}</textarea>
              </div>
            </div>`,
          botones: [
            { texto: "Cancelar" },
            {
              texto: "Guardar ajuste",
              clase: PCT.BTN_PRIMARIO,
              onClick: async ({ el }) => {
                const rawFalta = el.querySelector("#adj-falta-real").value.trim();
                const faltaOverride = rawFalta === "" ? null : valorMoneda(el.querySelector("#adj-falta-real"));
                const rawTrm = el.querySelector("#adj-trm").value.trim();
                const trmVal = rawTrm === "" ? null : PCT.num(rawTrm);
                const notaVal = el.querySelector("#adj-nota").value.trim() || null;

                const patch = {
                  falta_real_override: faltaOverride,
                  nota_falta_real: notaVal,
                  trm_cotizacion: trmVal,
                };
                const { error } = await window.sb.from("proyectos").update(patch).eq("id", proy.id);
                if (error) {
                  const msg = String(error.message || "");
                  if (error.code === "42703" || error.code === "PGRST204" || /falta_real_override|nota_falta_real|trm_cotizacion/i.test(msg)) {
                    mostrarAviso("Aún falta ejecutar la migración SQL (migracion_2026-11_comite_mejoras.sql) en Supabase para guardar el ajuste real.", "error");
                    return false;
                  }
                  manejarError(error, "No se pudo guardar el ajuste");
                  return false;
                }
                Object.assign(PCT.estado.proyecto, patch);
                pintarPapelVsReal();
                PCT.emit("proyecto");
                mostrarAviso("Ajuste de caja real guardado.", "exito");
              },
            },
          ],
        });
        activarCamposMoneda(".input-moneda", modal.el);
        if (proy.falta_real_override !== null && proy.falta_real_override !== undefined) {
          establecerValorMoneda(modal.el.querySelector("#adj-falta-real"), proy.falta_real_override);
        }
      });
    };

    const pintarKpis = () => {
      const { base, adic } = PCT.resumenPresupuesto();
      const p = PCT.estado.proyecto;
      let html;
      if (modo === "cotizacion") {
        const c = PCT.contrato(p, base.venta);
        const aiu = p.tipo_contrato === "aiu";
        html =
          tarjeta("Subtotal cotización", formatoMoneda(base.venta), `${base.n} ítems · costo directo`) +
          (aiu
            ? tarjeta("A + I + U", formatoMoneda(c.admin + c.imprev + c.util), `A ${p.administracion_porcentaje}% · I ${p.imprevistos_porcentaje}% · U ${p.utilidad_porcentaje}%`)
            : tarjeta(`IVA (${p.iva_porcentaje}%)`, formatoMoneda(c.iva), "IVA pleno sobre todo el valor")) +
          (aiu ? tarjeta(`IVA sobre utilidad (${p.iva_porcentaje}%)`, formatoMoneda(c.iva)) : tarjeta("Ingreso sin IVA", formatoMoneda(c.ingreso))) +
          tarjeta("Valor del contrato", formatoMoneda(c.total), aiu ? "Esquema AIU" : "Esquema IVA pleno") +
          tarjeta("Adicionales", formatoMoneda(adic.venta), `${adic.n} ítems fuera de contrato`);
      } else {
        const sinCosto = PCT.estado.items.filter((i) => i.tipo === "item" && !i.es_adicional && PCT.calcItem(i, p).costoTotal === 0).length;
        const colorMargen = base.margen > 0 ? "text-green-600" : base.margen < 0 ? "text-red-600" : "";
        html =
          tarjeta("Venta (costo directo)", formatoMoneda(base.venta), `${base.n} ítems de la cotización`) +
          tarjeta("Costo presupuestado", formatoMoneda(base.costo), "Materiales y equipos") +
          tarjeta("Margen bruto", `<span class="${colorMargen}">${formatoMoneda(base.margen)}</span>`, "Venta − costo") +
          tarjeta("Margen %", `<span class="${colorMargen}">${base.venta ? PCT.fmtPct(base.margen / base.venta) : "—"}</span>`, "Sobre la venta") +
          tarjeta("Ítems sin costo", String(sinCosto), sinCosto ? "Faltan costos por llenar" : "Todos tienen costo");
      }
      root.querySelector("#pres-kpis").innerHTML = html;
      pintarPapelVsReal();
    };

    // ------------------------------------------------------------------
    // Vistas (chips)
    // ------------------------------------------------------------------
    const pintarVistas = () => {
      // con una sola vista no hace falta mostrar los botones
      if (Object.keys(VISTAS).length < 2) return (root.querySelector("#pres-vistas").innerHTML = "");
      root.querySelector("#pres-vistas").innerHTML = Object.entries(VISTAS)
        .map(
          ([k, v]) =>
            `<button type="button" data-vista="${k}" class="rounded-full px-3 py-1.5 text-xs font-semibold ${
              k === vista ? "bg-primary text-white" : "border border-gray-300 text-gray-600 hover:bg-gray-50"
            }">${v.etiqueta}</button>`
        )
        .join("");
    };

    // ------------------------------------------------------------------
    // Tabla
    // ------------------------------------------------------------------
    const celdaLectura = (col, item) => {
      const v = item[col.f];
      let txt;
      if (col.t === "check") txt = v ? "Sí" : "";
      else if (col.t === "money") txt = v === null || v === undefined ? "" : formatoMoneda(v);
      else if (col.t === "num") txt = PCT.fmtCant(v);
      else txt = escapeHtml(v ?? "");
      const der = col.t === "money" || col.t === "num" ? "text-right tabular-nums" : "";
      return `<span class="block px-1.5 py-1 text-xs text-gray-700 ${der}">${txt}</span>`;
    };

    const celdaEditable = (key, item) => {
      const col = COL[key];
      if (M.soloLectura.has(key)) return celdaLectura(col, item);
      const v = item[col.f];
      if (col.t === "check") {
        return `<input type="checkbox" data-f="${col.f}" ${v ? "checked" : ""} class="rounded border-gray-300 text-amber-600 focus:ring-amber-500" />`;
      }
      if (col.t === "money") {
        const txt = v === null || v === undefined ? "" : formatearMiles(v);
        return `<input data-f="${col.f}" data-t="money" inputmode="numeric" value="${txt}" class="input-moneda text-right tabular-nums ${CLASE_CELDA}" />`;
      }
      if (col.t === "num") {
        return `<input data-f="${col.f}" data-t="num" type="number" step="0.01" min="0" value="${v ?? 0}" class="text-right tabular-nums ${CLASE_CELDA}" />`;
      }
      return `<input data-f="${col.f}" data-t="text" value="${escapeHtml(v ?? "")}" class="${CLASE_CELDA}" />`;
    };

    const tieneColAcciones = M.editaFilas || M.permiteBorrar;
    const acciones = (idx, total) =>
      M.editaFilas
        ? `<td class="whitespace-nowrap px-1 text-right">
            <button data-acc="subir" ${idx === 0 ? "disabled" : ""} title="Subir" class="text-gray-400 hover:text-gray-800 disabled:opacity-30"><span class="material-symbols-outlined text-[16px]">arrow_upward</span></button>
            <button data-acc="bajar" ${idx === total - 1 ? "disabled" : ""} title="Bajar" class="text-gray-400 hover:text-gray-800 disabled:opacity-30"><span class="material-symbols-outlined text-[16px]">arrow_downward</span></button>
            <button data-acc="insertar" title="Insertar un ítem debajo" class="text-gray-400 hover:text-primary"><span class="material-symbols-outlined text-[16px]">playlist_add</span></button>
            <button data-acc="borrar" title="Eliminar" class="text-gray-400 hover:text-red-600"><span class="material-symbols-outlined text-[16px]">delete</span></button>
          </td>`
        : M.permiteBorrar
          ? `<td class="whitespace-nowrap px-1 text-right">
              <button data-acc="borrar" title="Eliminar fila" class="text-gray-400 hover:text-red-600"><span class="material-symbols-outlined text-[16px]">delete</span></button>
            </td>`
          : "";

    const filasVisibles = () => {
      const v = VISTAS[vista];
      if (!v.soloAdicionales) return PCT.estado.items;
      return PCT.estado.items.filter((i) => i.tipo === "item" && i.es_adicional);
    };

    const obtenerSeleccionables = () => {
      if (!esCostos) return [];
      const items = filasVisibles();
      const res = [];
      let capCol = false;
      let subCol = false;
      for (const item of items) {
        if (item.tipo !== "item") {
          if (item.tipo === "capitulo") {
            capCol = capitulosColapsados.has(item.id);
            subCol = false;
          } else {
            subCol = capitulosColapsados.has(item.id);
          }
          continue;
        }
        if (capCol || subCol || item.no_requiere_compra) continue;
        const cantPend = Math.max(0, PCT.num(item.cantidad) - (cantCompradaMap.get(item.id) || 0));
        if (cantPend > 0) res.push(item);
      }
      return res;
    };

    const actualizarContadorCompra = () => {
      const el = root.querySelector("#pres-sel-count");
      if (el) el.textContent = String(seleccionadosCompra.size);
    };

    const sincronizarSelectAll = () => {
      if (!esCostos) return;
      const chkAll = thead.querySelector("#pres-sel-todos");
      if (!chkAll) return;
      const seleccionables = obtenerSeleccionables();
      const marcados = seleccionables.filter((i) => seleccionadosCompra.has(i.id)).length;
      chkAll.disabled = seleccionables.length === 0;
      chkAll.checked = seleccionables.length > 0 && marcados === seleccionables.length;
      chkAll.indeterminate = marcados > 0 && marcados < seleccionables.length;
      actualizarContadorCompra();
    };

    const pintarTabla = () => {
      const v = VISTAS[vista];
      const cols = v.cols.map((k) => COL[k]);
      const extraCols = esCostos ? 4 : 0;
      thead.innerHTML = `<tr>
        ${esCostos ? `<th class="w-8 px-2 py-2 text-center"><input type="checkbox" id="pres-sel-todos" title="Seleccionar todos los ítems pendientes" class="rounded border-gray-300 text-primary focus:ring-primary" /></th>` : ""}
        ${cols.map((c) => `<th class="px-2 py-2 ${c.w || ""} ${c.calc || c.t === "money" || c.t === "num" || c.t === "check" ? (c.t === "check" ? "text-center" : "text-right") : ""}">${c.l}</th>`).join("")}
        ${esCostos ? `<th class="w-20 px-2 py-2 text-right">Comprado</th><th class="w-20 px-2 py-2 text-right">Pendiente</th><th class="w-24 px-2 py-2 text-right">Cant. a comprar</th>` : ""}
        ${tieneColAcciones ? `<th class="${M.editaFilas ? "w-28" : "w-10"}"></th>` : ""}
      </tr>`;

      const items = filasVisibles();
      if (!items.length) {
        tbody.innerHTML = `<tr><td colspan="${cols.length + (tieneColAcciones ? 1 : 0) + extraCols}" class="px-4 py-10 text-center text-gray-400">${
          v.soloAdicionales
            ? "Aún no hay ítems adicionales. Usa «+ Ítem adicional» cuando salga trabajo fuera del contrato."
            : modo === "cotizacion"
              ? "La cotización está vacía. Agrega capítulos e ítems, o importa el Excel de la cotización."
              : "Todavía no hay ítems. Primero llena la pestaña Cotización."
        }</td></tr>`;
        tfoot.innerHTML = "";
        pintarKpis();
        sincronizarSelectAll();
        return;
      }

      let capColapsado = false;
      let subColapsado = false;

      tbody.innerHTML = items
        .map((item, idx) => {
          if (item.tipo !== "item") {
            const esCap = item.tipo === "capitulo";
            if (esCap) {
              capColapsado = capitulosColapsados.has(item.id);
              subColapsado = false;
            } else {
              subColapsado = capitulosColapsados.has(item.id);
            }
            const ocultoPorCap = !esCap && capColapsado;
            const colapsado = capitulosColapsados.has(item.id);
            const span = cols.length - 1 + (esCostos ? 3 : 0);
            return `
              <tr data-id="${item.id}" class="${esCap ? "bg-blue-100/70 font-bold" : "bg-blue-50/70 font-semibold"} ${ocultoPorCap ? "hidden" : ""}">
                ${esCostos ? `<td></td>` : ""}
                <td class="px-1">${celdaEditable("codigo", item)}</td>
                <td colspan="${span}" class="px-1">
                  <div class="flex items-center gap-2">
                    <button type="button" data-toggle-cap="${item.id}" class="rounded p-0.5 text-primary hover:bg-blue-200/60" title="Contraer / expandir">
                      <span class="material-symbols-outlined text-[16px]">${colapsado ? "chevron_right" : "expand_more"}</span>
                    </button>
                    <span class="text-[10px] font-bold uppercase text-primary">${esCap ? "Capítulo" : "Subcapítulo"}</span>
                    <div class="flex-1">${celdaEditable("descripcion", item)}</div>
                    <span class="subtotal-cap whitespace-nowrap pr-2 text-xs tabular-nums text-gray-600"></span>
                  </div>
                </td>
                ${acciones(idx, items.length)}
              </tr>`;
          }
          const oculto = capColapsado || subColapsado;
          const cantPresup = PCT.num(item.cantidad);
          const cantComprada = cantCompradaMap.get(item.id) || 0;
          const cantPendiente = Math.max(0, cantPresup - cantComprada);
          const noComprar = !!item.no_requiere_compra;
          if ((cantPendiente <= 0 || noComprar) && seleccionadosCompra.has(item.id)) {
            seleccionadosCompra.delete(item.id);
          }
          const checked = cantPendiente > 0 && !noComprar && seleccionadosCompra.has(item.id);
          const clasePendiente =
            noComprar
              ? "text-gray-400"
              : cantPendiente === 0
                ? "text-green-600 font-semibold"
                : cantComprada > 0
                  ? "text-amber-600 font-semibold"
                  : "text-gray-700";
          const cantDef = cantCompraMap.has(item.id) ? cantCompraMap.get(item.id) : cantPendiente;
          return `
            <tr data-id="${item.id}" class="border-t border-gray-100 ${item.es_adicional ? "bg-amber-50/60" : ""} ${noComprar && esCostos ? "bg-gray-50/80 opacity-75" : ""} ${oculto ? "hidden" : ""}">
              ${
                esCostos
                  ? `<td class="px-2 text-center"><input type="checkbox" class="pres-chk-compra rounded border-gray-300 text-primary focus:ring-primary disabled:opacity-40" data-item-id="${item.id}" ${checked ? "checked" : ""} ${cantPendiente <= 0 || noComprar ? `disabled title="${noComprar ? "Marcado como No comprar" : "Ya comprado completamente"}"` : ""} /></td>`
                  : ""
              }
              ${v.cols
                .map((k) =>
                  COL[k].calc
                    ? `<td class="px-2 text-right text-xs tabular-nums text-gray-700" data-calc="${k}"></td>`
                    : `<td class="px-1 ${COL[k].t === "check" ? "text-center" : ""}">${celdaEditable(k, item)}</td>`
                )
                .join("")}
              ${
                esCostos
                  ? `<td class="px-2 text-right text-xs tabular-nums text-gray-700">${PCT.fmtCant(cantComprada)}</td>
                     <td class="px-2 text-right text-xs tabular-nums ${clasePendiente}">${noComprar ? "No req." : PCT.fmtCant(cantPendiente)}</td>
                     <td class="px-1 text-right"><input type="number" step="0.01" min="0" data-item-id="${item.id}" value="${cantDef}" placeholder="${cantPendiente}" ${noComprar ? "disabled" : ""} class="pres-cant-compra w-20 rounded border-gray-300 px-1.5 py-1 text-right text-xs tabular-nums focus:border-primary focus:ring-primary disabled:bg-gray-100 disabled:text-gray-400" /></td>`
                  : ""
              }
              ${acciones(idx, items.length)}
            </tr>`;
        })
        .join("");
      activarCamposMoneda(".input-moneda", tbody);
      actualizarCalculos();
      sincronizarSelectAll();
    };

    // Actualiza celdas calculadas, subtotales de capítulo y totales SIN
    // reconstruir la tabla (así no se pierde el foco al tabular entre celdas).
    const actualizarCalculos = () => {
      const v = VISTAS[vista];
      const p = PCT.estado.proyecto;
      const porId = new Map(PCT.estado.items.map((i) => [i.id, i]));
      tbody.querySelectorAll("tr[data-id]").forEach((tr) => {
        const item = porId.get(tr.dataset.id);
        if (!item || item.tipo !== "item") return;
        const c = PCT.calcItem(item, p);
        const tieneRealDistinto =
          item.costo_real_estimado_total !== null &&
          item.costo_real_estimado_total !== undefined &&
          item.costo_real_estimado_total !== "" &&
          Number.isFinite(Number(item.costo_real_estimado_total)) &&
          Math.abs(Number(item.costo_real_estimado_total) - c.costoTotal) > 0.01;
        tr.querySelectorAll("[data-calc]").forEach((td) => {
          const col = COL[td.dataset.calc];
          const num = col.calc(c);
          td.textContent = fmtCalc(num, col.fmt);
          if (td.dataset.calc === "costo_total") {
            td.classList.toggle("line-through", tieneRealDistinto);
            td.classList.toggle("text-gray-400", tieneRealDistinto);
          }
          if (["margen", "margen_pct"].includes(td.dataset.calc)) {
            td.classList.toggle("text-red-600", typeof num === "number" && num < 0);
            td.classList.toggle("text-green-600", typeof num === "number" && num > 0);
          }
        });
        const inpReal = tr.querySelector('[data-f="costo_real_estimado_total"]');
        if (inpReal) {
          inpReal.classList.toggle("text-emerald-700", tieneRealDistinto && Number(item.costo_real_estimado_total) < c.costoTotal);
          inpReal.classList.toggle("text-amber-700", tieneRealDistinto && Number(item.costo_real_estimado_total) > c.costoTotal);
          inpReal.classList.toggle("font-semibold", tieneRealDistinto);
        }
      });

      // Subtotales por capítulo/subcapítulo (según la vista activa)
      const todos = PCT.estado.items;
      todos.forEach((it, i) => {
        if (it.tipo === "item") return;
        let suma = 0;
        for (let j = i + 1; j < todos.length; j++) {
          const s = todos[j];
          if (s.tipo === "capitulo" || (it.tipo === "subcapitulo" && s.tipo === "subcapitulo")) break;
          if (s.tipo !== "item" || s.es_adicional) continue;
          suma += COL[v.resumen].calc(PCT.calcItem(s, p)) || 0;
        }
        const span = tbody.querySelector(`tr[data-id="${it.id}"] .subtotal-cap`);
        if (span) span.textContent = formatoMoneda(suma);
      });

      // Total de la vista
      let total = 0;
      filasVisibles().forEach((it) => {
        const c = PCT.calcItem(it, p);
        if (c) total += COL[v.resumen].calc(c) || 0;
      });
      const ncols = v.cols.length + (esCostos ? 4 : 0);
      let tfootHtml = `<tr><td colspan="${Math.max(ncols - 1, 1)}" class="px-3 py-2 text-right uppercase">Total ${v.etiqueta}${v.soloAdicionales ? "" : " (incluye adicionales)"}</td><td class="px-2 py-2 text-right tabular-nums">${formatoMoneda(total)}</td>${tieneColAcciones ? "<td></td>" : ""}</tr>`;

      if (esCostos) {
        const { base } = PCT.resumenPresupuesto();
        const c = PCT.contrato(p, base.venta);
        const aiu = p.tipo_contrato === "aiu";
        tfootHtml += `
          <tr class="border-t border-gray-200 bg-blue-50/50 text-xs text-gray-700">
            <td colspan="${Math.max(ncols - 1, 1)}" class="px-3 py-2 text-right">
              ${
                aiu
                  ? `Subtotal Venta: ${formatoMoneda(base.venta)} · A (${p.administracion_porcentaje}%): ${formatoMoneda(c.admin)} · I (${p.imprevistos_porcentaje}%): ${formatoMoneda(c.imprev)} · U (${p.utilidad_porcentaje}%): ${formatoMoneda(c.util)} · IVA s/U (${p.iva_porcentaje}%): ${formatoMoneda(c.iva)} — <span class="font-bold text-gray-900 uppercase">Valor Total Contrato (AIU)</span>`
                  : `Subtotal Venta: ${formatoMoneda(base.venta)} · IVA (${p.iva_porcentaje}%): ${formatoMoneda(c.iva)} — <span class="font-bold text-gray-900 uppercase">Valor Total Contrato</span>`
              }
            </td>
            <td class="px-2 py-2 text-right font-bold text-primary tabular-nums">${formatoMoneda(c.total)}</td>
            ${tieneColAcciones ? "<td></td>" : ""}
          </tr>`;
      }
      tfoot.innerHTML = tfootHtml;
      pintarKpis();
    };

    // ------------------------------------------------------------------
    // Guardado de celdas
    // ------------------------------------------------------------------
    const refrescarProyecto = async () => {
      await PCT.recargarProyecto();
      PCT.emit("proyecto");
    };

    const CAMPOS_TEXTO_OPCIONAL = ["codigo", "referencia", "marca", "tiempo_entrega", "observaciones"];

    tbody.addEventListener("change", async (e) => {
      const inp = e.target;
      const tr = inp.closest("tr[data-id]");
      if (!tr || !inp.dataset.f) return;
      const item = PCT.estado.items.find((i) => i.id === tr.dataset.id);
      const campo = inp.dataset.f;
      const col = COL[Object.keys(COL).find((k) => COL[k].f === campo)];
      let valor;
      if (inp.type === "checkbox") valor = inp.checked;
      else if (inp.dataset.t === "money") valor = inp.value.trim() === "" && col.nullable ? null : valorMoneda(inp);
      else if (inp.dataset.t === "num") valor = PCT.num(inp.value);
      else valor = inp.value.trim();

      if (campo === "descripcion" && !valor) {
        inp.value = item.descripcion;
        return mostrarAviso("La descripción no puede quedar vacía.", "error");
      }
      if (CAMPOS_TEXTO_OPCIONAL.includes(campo)) valor = valor || null;
      const { error } = await window.sb.from("presupuesto_items").update({ [campo]: valor }).eq("id", item.id);
      if (error) {
        const msg = String(error.message || "");
        if (campo === "costo_real_estimado_total" && (error.code === "42703" || error.code === "PGRST204" || /costo_real_estimado_total/i.test(msg))) {
          inp.value = item[campo] === null || item[campo] === undefined ? "" : formatearMiles(item[campo]);
          return mostrarAviso("Aún falta ejecutar la migración SQL (migracion_2026-11_comite_mejoras.sql) en Supabase para editar Costo Real Est.", "error");
        }
        if (campo === "no_requiere_compra" && (error.code === "42703" || error.code === "PGRST204" || /no_requiere_compra/i.test(msg))) {
          inp.checked = !!item[campo];
          return mostrarAviso("Ejecuta la migración SQL (migracion_2026-12_reunion13_proyectos_compras.sql) en Supabase para guardar «No comprar».", "error");
        }
        return manejarError(error, "No se pudo guardar el cambio");
      }
      item[campo] = valor;
      if (campo === "es_adicional" || campo === "no_requiere_compra") {
        if (campo === "no_requiere_compra" && valor) {
          seleccionadosCompra.delete(item.id);
          cantCompraMap.delete(item.id);
        }
        pintarTabla();
      } else {
        actualizarCalculos();
      }
      if (["cantidad", "pu_venta", "es_adicional"].includes(campo)) {
        await refrescarProyecto();
        await PCT.recargarEjec();
      }
    });

    // ------------------------------------------------------------------
    // Alta, movimiento y borrado de filas (solo en Cotización)
    // ------------------------------------------------------------------
    const ordenFinal = () => (PCT.estado.items.length ? Math.max(...PCT.estado.items.map((i) => PCT.num(i.orden))) + 1 : 1);

    const crearFila = async (tipo, ordenNuevo, adicional = false) => {
      const esAdic = Boolean(adicional || (tipo === "item" && VISTAS[vista]?.soloAdicionales));
      const nombres = { capitulo: "Nuevo capítulo", subcapitulo: "Nuevo subcapítulo", item: esAdic ? "Ítem adicional" : "Nuevo ítem" };
      const fila = {
        proyecto_id: PCT.estado.proyecto.id,
        tipo,
        orden: ordenNuevo,
        descripcion: nombres[tipo],
        unidad: tipo === "item" ? "un" : null,
        cantidad: tipo === "item" ? 1 : 0,
        es_adicional: esAdic,
      };
      const { data, error } = await window.sb.from("presupuesto_items").insert(fila).select().single();
      if (error) return manejarError(error, "No se pudo agregar la fila");
      await PCT.recargarItems();
      pintarVistas();
      pintarTabla();
      await refrescarProyecto();
      // llevar el foco a la descripción de la fila nueva
      const inp = tbody.querySelector(`tr[data-id="${data.id}"] [data-f="descripcion"]`);
      if (inp) {
        inp.scrollIntoView({ block: "center" });
        inp.focus();
        inp.select();
      }
    };

    const agregarAdicionalRapido = () => {
      const capitulos = PCT.estado.items.filter((i) => i.tipo === "capitulo");
      if (!capitulos.length) return crearFila("item", ordenFinal(), true);
      const modal = PCT.modal({
        titulo: "Nuevo ítem adicional",
        ancho: "max-w-md",
        html: `
          <div class="space-y-3 text-xs">
            <p class="text-gray-600">Se agregará como ítem fuera del contrato original. Elige dónde ubicarlo:</p>
            <div>
              <label class="mb-1 block font-medium text-gray-700">Ubicación</label>
              <select id="adic-ubicacion" class="w-full rounded-lg border-gray-300 text-xs focus:border-primary focus:ring-primary">
                <option value="__fin__">Al final del presupuesto</option>
                ${capitulos.map((c) => `<option value="${c.id}">Al final de: ${escapeHtml((c.codigo ? c.codigo + " " : "") + c.descripcion)}</option>`).join("")}
              </select>
            </div>
          </div>`,
        botones: [
          { texto: "Cancelar" },
          {
            texto: "Agregar adicional",
            clase: PCT.BTN_PRIMARIO,
            onClick: async () => {
              const sel = modal.el.querySelector("#adic-ubicacion")?.value || "__fin__";
              if (sel === "__fin__") return crearFila("item", ordenFinal(), true);
              const todos = PCT.estado.items;
              const idxCap = todos.findIndex((i) => i.id === sel);
              if (idxCap < 0) return crearFila("item", ordenFinal(), true);
              let ultimoDelCap = todos[idxCap];
              let sigTrasCap = null;
              for (let j = idxCap + 1; j < todos.length; j++) {
                if (todos[j].tipo === "capitulo") {
                  sigTrasCap = todos[j];
                  break;
                }
                ultimoDelCap = todos[j];
              }
              const ord = sigTrasCap ? (PCT.num(ultimoDelCap.orden) + PCT.num(sigTrasCap.orden)) / 2 : ordenFinal();
              return crearFila("item", ord, true);
            },
          },
        ],
      });
    };

    root.querySelectorAll("[data-nuevo]").forEach((b) =>
      b.addEventListener("click", () => {
        const k = b.dataset.nuevo;
        if (k === "adicional") return agregarAdicionalRapido();
        crearFila(k, ordenFinal(), false);
      })
    );

    const moverFila = async (item, dir) => {
      const lista = filasVisibles();
      const i = lista.findIndex((x) => x.id === item.id);
      const j = i + dir;
      if (j < 0 || j >= lista.length) return;
      const otro = lista[j];
      const a = PCT.num(item.orden);
      const b = PCT.num(otro.orden);
      if (a === b) {
        const full = [...PCT.estado.items];
        const fi = full.findIndex((x) => x.id === item.id);
        const fj = full.findIndex((x) => x.id === otro.id);
        if (fi < 0 || fj < 0) return;
        [full[fi], full[fj]] = [full[fj], full[fi]];
        const updates = full.map((it, idx2) => ({ id: it.id, orden: idx2 + 1 })).filter((u, idx2) => PCT.num(full[idx2].orden) !== u.orden);
        const res = await Promise.all(updates.map((u) => window.sb.from("presupuesto_items").update({ orden: u.orden }).eq("id", u.id)));
        const err = res.find((r) => r.error)?.error;
        if (err) return manejarError(err, "No se pudo mover la fila");
      } else {
        const [r1, r2] = await Promise.all([
          window.sb.from("presupuesto_items").update({ orden: b }).eq("id", item.id),
          window.sb.from("presupuesto_items").update({ orden: a }).eq("id", otro.id),
        ]);
        if (r1.error || r2.error) return manejarError(r1.error || r2.error, "No se pudo mover la fila");
      }
      await PCT.recargarItems();
      pintarTabla();
    };

    tbody.addEventListener("click", async (e) => {
      const btnCap = e.target.closest("[data-toggle-cap]");
      if (btnCap) {
        const capId = btnCap.dataset.toggleCap;
        if (capitulosColapsados.has(capId)) capitulosColapsados.delete(capId);
        else capitulosColapsados.add(capId);
        pintarTabla();
        return;
      }

      const btn = e.target.closest("[data-acc]");
      if (!btn) return;
      const tr = btn.closest("tr[data-id]");
      const item = PCT.estado.items.find((i) => i.id === tr.dataset.id);
      const acc = btn.dataset.acc;
      const lista = PCT.estado.items;
      const idx = lista.findIndex((x) => x.id === item.id);

      if (acc === "subir") return moverFila(item, -1);
      if (acc === "bajar") return moverFila(item, 1);

      if (acc === "insertar") {
        const sig = lista[idx + 1];
        const nuevo = sig ? (PCT.num(item.orden) + PCT.num(sig.orden)) / 2 : PCT.num(item.orden) + 1;
        return crearFila("item", nuevo, !!item.es_adicional);
      }

      if (acc === "borrar") {
        if (item.tipo === "item") {
          const e2 = PCT.ejecItem(item.id);
          if (PCT.num(e2.cant_ejecutada) > 0 || PCT.num(e2.cant_cortada_cliente) > 0 || PCT.num(e2.cant_cortada_mo) > 0) {
            return mostrarAviso("Este ítem ya tiene avance o cortes registrados: no se puede eliminar. Pon su cantidad en 0 si ya no aplica.", "error");
          }
        }
        const ok = await PCT.confirmar(
          "Eliminar fila",
          `¿Eliminar «${item.descripcion}»?${item.tipo !== "item" ? " Los ítems de este grupo NO se borran: quedan bajo el grupo anterior." : ""}`,
          "Eliminar",
          true
        );
        if (!ok) return;
        const { error } = await window.sb.from("presupuesto_items").delete().eq("id", item.id);
        if (error) return manejarError(error, "No se pudo eliminar");
        seleccionadosCompra.delete(item.id);
        cantCompraMap.delete(item.id);
        await PCT.recargarItems();
        if (esCostos) await cargarComprado();
        pintarTabla();
        await refrescarProyecto();
      }
    });

    root.querySelector("#pres-vistas").addEventListener("click", (e) => {
      const b = e.target.closest("[data-vista]");
      if (!b) return;
      vista = b.dataset.vista;
      pintarVistas();
      pintarTabla();
    });

    // ------------------------------------------------------------------
    // Excel: siempre con la plantilla de cotización de Pctronic
    // ------------------------------------------------------------------
    const exportar = async (conCostos) => {
      const btn = root.querySelector("#pres-exportar");
      btn.disabled = true;
      try {
        await PCT.exportarCotizacionExcel(PCT.estado.proyecto, PCT.estado.items, { conCostos });
      } catch (err) {
        manejarError(err, "No se pudo exportar");
      } finally {
        btn.disabled = false;
      }
    };

    if (modo === "cotizacion") {
      root.querySelector("#pres-plantilla").addEventListener("click", () => PCT.descargarPlantillaCotizacion());
      root.querySelector("#pres-exportar").addEventListener("click", () => exportar(false));

      root.querySelector("#pres-importar").addEventListener("change", async (e) => {
        const file = e.target.files[0];
        e.target.value = "";
        if (!file) return;
        let resultado;
        try {
          resultado = PCT.parsearPresupuesto(await PCT.leerLibroExcel(file));
        } catch (err) {
          return mostrarAviso(err.message, "error");
        }
        const { items, avisos } = resultado;
        if (!items.length) return mostrarAviso(avisos[0] || "No se encontraron renglones para importar.", "error");

        const caps = items.filter((i) => i.tipo !== "item").length;
        const hayEjecucion = [...PCT.estado.ejec.values()].some(
          (r) => PCT.num(r.cant_ejecutada) > 0 || PCT.num(r.cant_cortada_cliente) > 0 || PCT.num(r.cant_cortada_mo) > 0
        );

        const ejecutar = async (reemplazar) => {
          try {
            if (reemplazar) {
              const { error } = await window.sb.from("presupuesto_items").delete().eq("proyecto_id", PCT.estado.proyecto.id);
              if (error) throw error;
            }
            const desde = reemplazar ? 0 : Math.ceil(ordenFinal() - 1);
            await PCT.insertarItems(PCT.estado.proyecto.id, items, desde);
            if (resultado.trm_cotizacion) {
              try {
                await window.sb.from("proyectos").update({ trm_cotizacion: resultado.trm_cotizacion }).eq("id", PCT.estado.proyecto.id);
              } catch (e) { /* silencioso si la columna aún no existe */ }
            }
            await PCT.recargarItems();
            await PCT.recargarEjec();
            pintarTabla();
            await refrescarProyecto();
            mostrarAviso(`Se importaron ${items.length - caps} ítems y ${caps} capítulos.${avisos.length ? " " + avisos.join(" ") : ""}`, avisos.length ? "info" : "exito");
          } catch (err) {
            manejarError(err, "No se pudo importar la cotización");
          }
        };

        if (!PCT.estado.items.length) return ejecutar(false);
        PCT.modal({
          titulo: "Importar cotización",
          html: `<p>El archivo trae <b>${items.length - caps} ítems</b> y ${caps} capítulos/subcapítulos. El proyecto ya tiene ${PCT.estado.items.length} filas en la cotización.</p>
            ${avisos.map((a) => `<p class="mt-2 text-xs text-gray-500">${escapeHtml(a)}</p>`).join("")}
            ${hayEjecucion ? `<p class="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">Como ya hay avance o cortes registrados, solo se puede AGREGAR al final (reemplazar borraría ese historial).</p>` : ""}`,
          botones: [
            { texto: "Cancelar" },
            ...(hayEjecucion ? [] : [{ texto: "Reemplazar todo", clase: PCT.BTN_PELIGRO, onClick: () => ejecutar(true) }]),
            { texto: "Agregar al final", clase: PCT.BTN_PRIMARIO, onClick: () => ejecutar(false) },
          ],
        });
      });
    } else {
      // Exportar costos (la plantilla con los ítems y la columna C.U. material)
      // → llenar en Excel → importar costos. Se cruzan por # y descripción.
      thead.addEventListener("change", (e) => {
        if (e.target.id !== "pres-sel-todos") return;
        const marcar = e.target.checked;
        const seleccionables = obtenerSeleccionables();
        const idsSel = new Set(seleccionables.map((i) => i.id));
        seleccionables.forEach((i) => {
          if (marcar) seleccionadosCompra.add(i.id);
          else seleccionadosCompra.delete(i.id);
        });
        tbody.querySelectorAll(".pres-chk-compra").forEach((chk) => {
          if (idsSel.has(chk.dataset.itemId)) chk.checked = marcar;
        });
        sincronizarSelectAll();
      });

      tbody.addEventListener("change", (e) => {
        if (e.target.classList.contains("pres-chk-compra")) {
          const id = e.target.dataset.itemId;
          if (e.target.checked) seleccionadosCompra.add(id);
          else seleccionadosCompra.delete(id);
          sincronizarSelectAll();
        } else if (e.target.classList.contains("pres-cant-compra")) {
          cantCompraMap.set(e.target.dataset.itemId, PCT.num(e.target.value));
        }
      });

      root.querySelector("#pres-enviar-compras").addEventListener("click", async () => {
        if (!seleccionadosCompra.size) {
          return mostrarAviso("Selecciona al menos un ítem para enviar a Compras.", "error");
        }
        const p = PCT.estado.proyecto;
        const itemsSeleccionados = PCT.estado.items.filter((i) => i.tipo === "item" && seleccionadosCompra.has(i.id));
        const conCantidad = itemsSeleccionados
          .filter((i) => !i.no_requiere_compra)
          .map((i) => {
            const cantPend = Math.max(0, PCT.num(i.cantidad) - (cantCompradaMap.get(i.id) || 0));
            return {
              item: i,
              cant: cantCompraMap.has(i.id) ? cantCompraMap.get(i.id) : cantPend,
            };
          })
          .filter((x) => x.cant > 0);

        if (!conCantidad.length) {
          return mostrarAviso("La cantidad a comprar debe ser mayor a 0.", "error");
        }

        const btn = root.querySelector("#pres-enviar-compras");
        btn.disabled = true;
        try {
          const {
            data: { user },
          } = await window.sb.auth.getUser();
          let numero = `SOL-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
          if (typeof window.sb?.rpc === "function") {
            try {
              const { data: seqNum, error: seqErr } = await window.sb.rpc("rpc_siguiente_consecutivo", { p_tipo: "solicitud" });
              if (!seqErr && seqNum) numero = String(seqNum);
            } catch (e) { /* fallback al consecutivo local */ }
          }
          const { data: sol, error } = await window.sb
            .from("compras_solicitudes")
            .insert({
              numero,
              proyecto_id: p.id,
              origen: "proyecto",
              empresa_id: p.empresa_id || null,
              cliente_id: p.cliente_id || null,
              titulo: `Solicitud desde Proyecto: ${p.nombre}`,
              solicitado_por: user?.id || null,
            })
            .select()
            .single();
          if (error) throw error;

          const rows = conCantidad.map(({ item, cant }) => {
            const c = PCT.calcItem(item, p);
            return {
              solicitud_id: sol.id,
              presupuesto_item_id: item.id,
              codigo: item.codigo || null,
              referencia: item.referencia || null,
              descripcion: item.descripcion,
              unidad: item.unidad || "Und",
              cantidad_presupuestada: PCT.num(item.cantidad),
              cantidad_solicitada: cant,
              costo_presupuestado_unit: c ? c.cuMatIva : PCT.num(item.cu_material),
            };
          });
          let { error: errIt } = await window.sb.from("compras_solicitud_items").insert(rows);
          if (errIt && (errIt.code === "42703" || errIt.code === "PGRST204" || /referencia/i.test(String(errIt.message || "")))) {
            const rowsSinRef = rows.map(({ referencia, ...rest }) => rest);
            ({ error: errIt } = await window.sb.from("compras_solicitud_items").insert(rowsSinRef));
          }
          if (errIt) throw errIt;

          if (typeof window.PCT_NOTIFICAR === "function") {
            window.PCT_NOTIFICAR({
              tipo: "compra",
              titulo: `Nueva solicitud de compra ${numero}`,
              mensaje: `${p.nombre} · ${rows.length} ítem(s) solicitados desde Presupuesto de costos.`,
              url: "compras.html",
              rol_destino: ["super_usuario", "directivo", "compras"],
              proyecto_id: p.id,
            });
          }

          seleccionadosCompra.clear();
          cantCompraMap.clear();
          await cargarComprado();
          pintarTabla();
          sincronizarSelectAll();

          PCT.modal({
            titulo: "Solicitud enviada a Compras",
            html: `<p class="text-sm text-gray-700">Se creó la solicitud <strong>${escapeHtml(numero)}</strong> con <strong>${rows.length}</strong> ítem(s) para el proyecto <strong>${escapeHtml(p.nombre)}</strong>.</p>
              <p class="mt-3"><a href="compras.html" class="inline-flex items-center gap-1 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700">Ir al módulo de Compras →</a></p>`,
            botones: [{ texto: "Cerrar", clase: PCT.BTN_PRIMARIO }],
          });
        } catch (err) {
          manejarError(err, "No se pudo enviar la solicitud a Compras");
        } finally {
          btn.disabled = false;
        }
      });

      root.querySelector("#pres-exportar").addEventListener("click", () => exportar(true));

      root.querySelector("#pres-importar").addEventListener("change", async (e) => {
        const file = e.target.files[0];
        e.target.value = "";
        if (!file) return;
        let res;
        try {
          res = PCT.parsearPresupuesto(await PCT.leerLibroExcel(file));
        } catch (err) {
          return mostrarAviso(err.message, "error");
        }
        if (!res.columnas.includes("cu_material")) {
          return mostrarAviso("El archivo no trae la columna «C.U. material (sin IVA)». Usa «Exportar costos (plantilla)», llénala y vuelve a importarla.", "error");
        }
        const clave = (codigo, desc) => `${PCT.norm(codigo)}|${PCT.norm(desc).replace(/\s+/g, " ")}`;
        const porClave = new Map();
        PCT.estado.items.filter((i) => i.tipo === "item").forEach((i) => porClave.set(clave(i.codigo, i.descripcion), i));
        const cambios = [];
        let sinPareja = 0;
        res.items
          .filter((i) => i.tipo === "item")
          .forEach((f) => {
            const it = porClave.get(clave(f.codigo, f.descripcion));
            if (!it) return sinPareja++;
            if (PCT.num(it.cu_material) !== f.cu_material) cambios.push({ id: it.id, datos: { cu_material: f.cu_material } });
          });
        if (!cambios.length) {
          return mostrarAviso(
            sinPareja ? "Ningún renglón del archivo coincide con los ítems de la cotización (se cruzan por # y descripción)." : "Los costos del archivo son iguales a los que ya tiene el proyecto.",
            sinPareja ? "error" : "info"
          );
        }
        try {
          const CHUNK = 25;
          for (let i = 0; i < cambios.length; i += CHUNK) {
            const lote = cambios.slice(i, i + CHUNK);
            const resultados = await Promise.all(
              lote.map((c) => window.sb.from("presupuesto_items").update(c.datos).eq("id", c.id))
            );
            const falla = resultados.find((r) => r.error);
            if (falla) throw falla.error;
          }
          await PCT.recargarItems();
          pintarTabla();
          mostrarAviso(`Se actualizaron los costos de ${cambios.length} ítems.${sinPareja ? ` ${sinPareja} renglones del archivo no coincidieron con ningún ítem.` : ""}`, sinPareja ? "info" : "exito");
        } catch (err) {
          manejarError(err, "No se pudieron importar los costos");
        }
      });
    }

    pintarVistas();
    pintarTabla();
    if (esCostos) {
      cargarComprado().then(() => {
        if (root.isConnected) pintarTabla();
      });
    }
  }
})(window.PCT);
