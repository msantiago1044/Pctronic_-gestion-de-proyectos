// ============================================================================
// PROYECTO · página de detalle: encabezado, pestañas y arranque.
// Cada pestaña vive en assets/js/proy/*.js y se vuelve a dibujar cada vez que
// se abre, así siempre muestra los datos más recientes.
// ============================================================================
(async () => {
  const { session } = await window.pctronicReady;
  PCT.usuarioId = session?.user?.id || null;
  PCT.esAdmin = !!window.PCT_ROL_INFO?.esSuperUsuario;

  const proyectoId = qs("id");
  if (!proyectoId) {
    window.location.href = "proyectos.html";
    return;
  }

  try {
    await Promise.all([PCT.cargarTodo(proyectoId), PCT.cargarCatalogos()]);
  } catch (err) {
    document.getElementById("encabezado-proyecto").innerHTML = `<p class="text-sm text-red-600">No se pudo cargar el proyecto: ${escapeHtml(err.message || "error desconocido")}</p>`;
    return;
  }

  // Coordinador de Proyectos solo puede abrir sus proyectos asignados (o sin asignar).
  if (window.PCT_ROL_INFO?.rol === "proyectos" && PCT.estado?.proyecto) {
    const proy = PCT.estado.proyecto;
    const uid = session?.user?.id || "";
    const sinAsignar = !proy.coordinador_id && !String(proy.coordinador_nombre || proy.director_proyecto || "").trim();
    const esMio = proy.coordinador_id === uid || proy.created_by === uid || sinAsignar;
    if (!esMio) {
      mostrarAviso("Solo puedes ver los proyectos asignados a tu coordinación.", "error");
      window.location.href = "proyectos.html";
      return;
    }
  }

  const esComercialSoloResumen = window.PCT_ROL_INFO?.rol === "comercial";

  if (esComercialSoloResumen) {
    const backLink = document.querySelector('a[href="proyectos.html"]');
    if (backLink) {
      backLink.href = "crm.html";
      backLink.innerHTML = `<span class="material-symbols-outlined text-[18px]" aria-hidden="true">arrow_back</span> Volver al CRM`;
    }
    const mainEl = document.querySelector("main");
    if (mainEl) {
      const aviso = document.createElement("div");
      aviso.className = "rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-xs font-medium text-blue-800";
      aviso.textContent = "Vista Comercial (solo lectura): puedes consultar el resumen de avance, facturación y estado general del proyecto.";
      mainEl.insertBefore(aviso, document.getElementById("encabezado-proyecto"));
    }
  }

  // --------------------------------------------------------------------
  // Pestañas
  // --------------------------------------------------------------------
  const TODAS_TABS = [
    { id: "resumen", label: "Resumen" },
    { id: "inicio", label: "Inicio" },
    { id: "cotizacion", label: "Cotización" },
    { id: "costos", label: "Presupuesto de costos" },
    { id: "avance", label: "Avance diario" },
    { id: "cronograma", label: "Cronograma" },
    { id: "cortes", label: "Cortes cliente" },
    { id: "mano_obra", label: "Mano de obra" },
    { id: "gastos", label: "Gastos" },
    { id: "documentos", label: "Documentos" },
  ];
  const TABS = esComercialSoloResumen ? [TODAS_TABS[0]] : TODAS_TABS;
  let tabActiva = null;
  let ultimaCargaMs = Date.now();
  let dirty = false;
  const TTL_RECARGA_MS = 15000;

  // --------------------------------------------------------------------
  // Encabezado compacto (sin duplicar los KPIs de Resumen)
  // --------------------------------------------------------------------
  const pintarEncabezado = () => {
    const p = PCT.estado.proyecto;
    const coord = p.coordinador_nombre || p.director_proyecto || "Sin coordinador";
    document.getElementById("encabezado-proyecto").innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2.5">
            <h1 class="text-lg font-bold text-gray-900 truncate">${escapeHtml(p.nombre)}</h1>
            ${badgeHtml(ESTADOS_PROYECTO, p.estado)}
            <span class="rounded-full bg-gray-100 px-2.5 py-0.5 text-[11px] font-medium text-gray-600">${p.tipo_contrato === "aiu" ? "AIU" : "IVA pleno"}</span>
          </div>
          <p class="mt-0.5 text-xs text-gray-500">
            ${escapeHtml(p.clientes?.nombre || "Sin cliente")}
            ${p.ciudad ? " · " + escapeHtml(p.ciudad) : ""}
            ${p.numero_contrato ? " · Contrato " + escapeHtml(p.numero_contrato) : ""}
            ${p.empresas?.nombre ? " · " + escapeHtml(p.empresas.nombre) : ""}
            · Coord: <span class="font-medium text-gray-700">${escapeHtml(coord)}</span>
          </p>
        </div>
        ${p.comercial_responsable ? `<div class="text-xs text-gray-500">Comercial: <strong class="text-gray-800">${escapeHtml(p.comercial_responsable)}</strong></div>` : ""}
      </div>`;
  };

  // --------------------------------------------------------------------
  // Resumen
  // --------------------------------------------------------------------
  const renderResumen = async (root) => {
    const p = PCT.estado.proyecto;
    const c = PCT.contrato();
    const { base } = PCT.resumenPresupuesto();
    const av = PCT.avanceFisico();
    let actividades = [];
    try {
      const { data, error } = await window.sb
        .from("proyecto_cronograma")
        .select("id, titulo, fecha_fin, progreso")
        .eq("proyecto_id", p.id);
      if (!error && Array.isArray(data)) actividades = data;
    } catch (e) {
      actividades = [];
    }
    const alertas = PCT.alertasProyecto(p, PCT.estado.items, PCT.estado.ejec, PCT.estado.finanzas, actividades);
    const curvaS = PCT.curvaSProyecto(PCT.estado.items, PCT.estado.ejec, actividades);
    const estilosAlerta = {
      peligro: "border-red-200 bg-red-50 text-red-800",
      advertencia: "border-amber-200 bg-amber-50 text-amber-800",
      info: "border-blue-200 bg-blue-50 text-blue-800",
    };
    const alertasHtml = alertas.length
      ? `<ul class="space-y-2">${alertas
          .map(
            (a) => `<li class="rounded-lg border px-3 py-2 text-xs ${estilosAlerta[a.tipo] || estilosAlerta.info}">
              <p class="font-semibold">${escapeHtml(a.titulo)}</p>
              ${a.detalle ? `<p class="mt-0.5 opacity-85">${escapeHtml(a.detalle)}</p>` : ""}
            </li>`
          )
          .join("")}</ul>`
      : `<div class="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">Sin alertas activas — proyecto saludable.</div>`;
    const desv = curvaS.desviacionPct;
    const desvTexto = desv === null ? "Sin cronograma" : `${desv > 0 ? "+" : ""}${desv}% vs cronograma`;
    const desvClase =
      desv === null
        ? "bg-gray-100 text-gray-600"
        : desv < -10
        ? "bg-red-100 text-red-700"
        : desv >= 0
        ? "bg-emerald-100 text-emerald-700"
        : "bg-amber-100 text-amber-700";

    const kpi = (t, v, s = "") => `<div class="rounded-xl border border-gray-200 bg-white p-4"><p class="text-[11px] font-semibold uppercase text-gray-500">${t}</p><p class="mt-1 text-xl font-bold tabular-nums text-gray-900">${v}</p>${s ? `<p class="mt-1 text-xs text-gray-400">${s}</p>` : ""}</div>`;
    const fila = (k, v) => `<div class="flex justify-between gap-4 py-1.5"><dt class="text-gray-500">${k}</dt><dd class="text-right font-medium text-gray-900">${v || "—"}</dd></div>`;
    const margenPpto = c.ingreso - base.costo;
    const margenPptoPct = c.ingreso ? margenPpto / c.ingreso : null;
    const mgActual = PCT.margenActual();
    const pctFacturado = c.ingreso > 0 ? Math.min(1, mgActual.facturado / c.ingreso) : 0;
    const fmtPctNum = (v) => `${Math.round(PCT.num(v) * 100) / 100}%`;
    root.innerHTML = `
      <div class="space-y-4">
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          ${kpi("Valor del contrato", formatoMoneda(c.total), `Ingreso sin IVA ${formatoMoneda(c.ingreso)}`)}
          ${kpi("Avance físico vs Facturado", `${PCT.fmtPct(av.pct)} <span class="text-xs font-semibold text-emerald-700">· ${PCT.fmtPct(pctFacturado)} fact.</span>`, `Facturado ${formatoMoneda(mgActual.facturado)}`)}
          ${kpi("Costo presupuestado", formatoMoneda(base.costo), `Gastado real ${formatoMoneda(mgActual.gastado)} · ${base.n} ítems`)}
          ${kpi("Margen bruto actual", `${formatoMoneda(mgActual.margen)}${mgActual.pct !== null ? ` <span class="text-xs font-semibold ${mgActual.margen >= 0 ? "text-emerald-700" : "text-rose-700"}">(${PCT.fmtPct(mgActual.pct)})</span>` : ""}`, `Presupuestado: ${formatoMoneda(margenPpto)}${margenPptoPct !== null ? ` (${PCT.fmtPct(margenPptoPct)})` : ""}`)}
          ${kpi("Anticipo", formatoMoneda(c.anticipo), `${fmtPctNum(p.anticipo_porcentaje)} pactado · recibido ${formatoMoneda(p.anticipo_recibido)}`)}
        </div>
        <div class="rounded-xl border border-gray-200 bg-white p-5">
          <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-bold text-gray-900">Alertas y Salud del Proyecto (Curva S)</h3>
            <div class="flex flex-wrap items-center gap-2 text-xs">
              <span class="rounded-full bg-blue-50 px-2.5 py-1 font-semibold text-blue-700">Físico: ${escapeHtml(String(curvaS.avanceFisicoPct))}%</span>
              <span class="rounded-full bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">Programado: ${curvaS.avanceCronogramaPct !== null ? escapeHtml(String(curvaS.avanceCronogramaPct)) + "%" : "—"}</span>
              <span class="rounded-full px-2.5 py-1 font-semibold ${desvClase}">${escapeHtml(desvTexto)}</span>
            </div>
          </div>
          ${alertasHtml}
        </div>
        <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div class="rounded-xl border border-gray-200 bg-white p-5">
            <h3 class="mb-2 font-bold text-gray-900">Información general</h3>
            <dl class="divide-y divide-gray-50 text-sm">
              ${fila("Cliente", escapeHtml(p.clientes?.nombre || ""))}
              ${fila("Empresa", escapeHtml(p.empresas?.nombre || ""))}
              ${fila("Ciudad", escapeHtml(p.ciudad || ""))}
              ${fila("Cotización", escapeHtml([p.numero_cotizacion, p.fecha_cotizacion ? formatoFecha(p.fecha_cotizacion) : ""].filter(Boolean).join(" · ")))}
              ${fila("Contrato", escapeHtml(p.numero_contrato || ""))}
              ${fila("Inicio de obra", p.fecha_inicio ? formatoFecha(p.fecha_inicio) : "")}
              ${fila("Fin contractual", p.fecha_fin_estimada ? formatoFecha(p.fecha_fin_estimada) : "")}
              ${fila("Director de proyecto", escapeHtml(p.director_proyecto || ""))}
              ${fila("Comercial", escapeHtml(p.comercial_responsable || ""))}
              ${fila("Contratista de mano de obra", escapeHtml(p.contratista?.nombre || "Personal propio"))}
              ${fila("Tipo de proyecto", escapeHtml((p.tipo_proyecto || []).join(", ")))}
              ${fila("Tipo de contrato", p.tipo_contrato === "aiu" ? `AIU (A ${fmtPctNum(p.administracion_porcentaje)} · I ${fmtPctNum(p.imprevistos_porcentaje)} · U ${fmtPctNum(p.utilidad_porcentaje)})` : "IVA pleno")}
              ${PCT.num(p.retencion_garantia_porcentaje) > 0 ? fila("Retención de garantía", fmtPctNum(p.retencion_garantia_porcentaje)) : ""}
            </dl>
          </div>
          <div class="rounded-xl border border-gray-200 bg-white p-5">
            <h3 class="mb-2 font-bold text-gray-900">Notas</h3>
            <p class="whitespace-pre-line text-sm text-gray-600">${escapeHtml(p.notas || "—")}</p>
          </div>
        </div>
      </div>`;
  };

  // --------------------------------------------------------------------
  // Navegación entre pestañas
  // --------------------------------------------------------------------
  const pintarTabs = () => {
    document.getElementById("tabs-nav").innerHTML = TABS.map(
      (t) => `<button data-tab="${t.id}" class="whitespace-nowrap border-b-2 px-1 py-3 ${
        t.id === tabActiva ? "border-primary text-primary" : "border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-800"
      }">${t.label}</button>`
    ).join("");
  };

  const activarTab = async (id) => {
    if (id === "presupuesto") id = "cotizacion"; // enlaces viejos
    const tab = TABS.find((t) => t.id === id) || TABS[0];
    tabActiva = tab.id;
    const url = new URL(window.location.href);
    url.searchParams.set("tab", tab.id);
    window.history.replaceState({}, "", url);
    pintarTabs();
    pintarEncabezado();
    const root = document.getElementById("panel-tab");
    const necesitaRecarga = dirty || Date.now() - ultimaCargaMs > TTL_RECARGA_MS;
    if (necesitaRecarga) {
      root.innerHTML = `<div class="skeleton h-40 rounded-xl"></div>`;
    }
    try {
      if (necesitaRecarga) {
        await Promise.all([PCT.recargarProyecto(), PCT.recargarItems(), PCT.recargarEjec(), PCT.recargarFinanzas()]);
        ultimaCargaMs = Date.now();
        dirty = false;
        pintarEncabezado();
      }
      root.innerHTML = "";
      if (tab.id === "resumen") return await renderResumen(root);
      if (tab.id === "inicio") return PCT.renderInicio(root);
      if (tab.id === "cotizacion") return PCT.renderCotizacion(root);
      if (tab.id === "costos") return PCT.renderCostos(root);
      if (tab.id === "avance") return await PCT.renderAvance(root);
      if (tab.id === "cronograma") return await PCT.renderCronograma(root);
      if (tab.id === "cortes") return await PCT.renderCortes(root);
      if (tab.id === "mano_obra") return await PCT.renderManoObra(root);
      if (tab.id === "gastos") return await PCT.renderGastos(root);
      if (tab.id === "documentos") return await PCT.renderDocumentos(root);
    } catch (err) {
      manejarError(err, "No se pudo abrir la pestaña");
    }
  };

  document.getElementById("tabs-nav").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (b) activarTab(b.dataset.tab);
  });

  // El encabezado refleja de inmediato cualquier cambio en el proyecto
  const alMutar = () => {
    dirty = true;
    pintarEncabezado();
  };
  PCT.on("proyecto", alMutar);
  PCT.on("ejec", alMutar);

  document.title = `${PCT.estado.proyecto.nombre} · Pctronic`;
  activarTab(qs("tab") || "resumen");
})();
