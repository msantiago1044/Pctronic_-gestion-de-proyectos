// ============================================================================
// OFERTAS PRE-VENTA · Tablero Kanban + Lista + Ofertas Ganadas
// Tabla: public.crm_ofertas_preventa
// ============================================================================
(async () => {
  const { session, profile } = await window.pctronicReady;
  if (!session) return;
  const usuarioActualId = session?.user?.id;
  const rolNorm = typeof normalizarRol === "function" ? normalizarRol(profile?.rol) : (profile?.rol || "proyectos");
  const esComercialSolo = rolNorm === "comercial";
  const puedeVerTodasOfertas = window.PCT_ROL_INFO?.puedeVerTodasOfertas !== false;
  const puedeEditarOfertas = window.PCT_ROL_INFO?.puedeEditarOfertas !== false;
  const puedeEnviarAProyecto = ["comercial", "jefe_comercial", "director_comercial", "super_usuario"].includes(rolNorm);

  if (!puedeEditarOfertas) {
    document.getElementById("btn-nueva-oferta")?.classList.add("hidden");
  }

  const ESTADOS = {
    levantamiento: { label: "Visita / Levantamiento", color: "bg-slate-500", badge: "bg-slate-100 text-slate-800", comercial: true },
    en_proceso: { label: "En proceso", color: "bg-primary", badge: "bg-blue-100 text-blue-800", comercial: false },
    finalizado: { label: "Finalizado", color: "bg-amber-500", badge: "bg-amber-100 text-amber-800", comercial: false },
    enviado_comercial: { label: "Enviado al Comercial", color: "bg-emerald-500", badge: "bg-emerald-100 text-emerald-800", comercial: true },
    ganada: { label: "Oferta Ganada", color: "bg-emerald-600", badge: "bg-emerald-100 text-emerald-800", comercial: true },
  };

  function normalizarEstadoOferta(estado) {
    if (estado === "enviado_cliente") return "enviado_comercial";
    return ESTADOS[estado] ? estado : "levantamiento";
  }

  const PRIORIDADES = {
    urgente: { label: "Urgente", badge: "bg-rose-100 text-rose-800 border-rose-200" },
    alta: { label: "Alta", badge: "bg-amber-100 text-amber-800 border-amber-200" },
    media: { label: "Media", badge: "bg-blue-50 text-blue-700 border-blue-200" },
    baja: { label: "Baja", badge: "bg-gray-100 text-gray-600 border-gray-200" },
  };

  let ofertas = [];
  let clientes = [];
  let empresas = [];
  let perfiles = [];
  let ofertaActual = null;
  let proyectosPorOportunidad = new Map();
  let oportunidadesPorId = new Map();
  let oportunidadesPorOfertaId = new Map();
  let vistaActual = localStorage.getItem("pctronic_ofertas_vista") || "tablero";
  let arrastrandoId = null;
  let puenteExcelData = null; // { items, trm_cotizacion, inicio, archivoNombre }
  let puenteArchivoFile = null;

  const nombrePerfil = (id) => perfiles.find((p) => p.id === id)?.nombre_completo || "Sin asignar";

  function obtenerOportunidadDeOferta(o) {
    if (!o) return null;
    return (o.oportunidad_id && oportunidadesPorId.get(o.oportunidad_id)) || oportunidadesPorOfertaId.get(o.id) || null;
  }

  function obtenerComercialSugerido(o) {
    if (!o) return "";
    const linkedOp = obtenerOportunidadDeOferta(o);
    return linkedOp?.responsable_id || o.comercial_destino_id || linkedOp?.creado_por || o.creado_por || "";
  }

  // Resaltar columnas comerciales si el rol es comercial
  if (esComercialSolo) {
    document.querySelectorAll(".kanban-col").forEach((col) => {
      const est = col.dataset.estado;
      if (ESTADOS[est]?.comercial) {
        col.classList.add("ring-1", "ring-primary/30");
      }
    });
  }

  async function cargarOportunidadesVinculadasSeguras() {
    const resExt = await window.sb
      .from("crm_oportunidades")
      .select("id, proyecto_id, oferta_preventa_id, responsable_id, creado_por, etapa, probabilidad, titulo");
    if (!resExt.error) return resExt;
    return window.sb.from("crm_oportunidades").select("id, proyecto_id, oferta_preventa_id, responsable_id, etapa, titulo");
  }

  async function cargarDatos() {
    try {
      const [resOf, resCli, resEmp, resProf, resOps] = await Promise.all([
        window.sb
          .from("crm_ofertas_preventa")
          .select("*, clientes(id, nombre), empresas(id, nombre), profiles:responsable_id(id, nombre_completo)")
          .order("created_at", { ascending: false }),
        window.sb.from("clientes").select("id, nombre").order("nombre"),
        window.sb.from("empresas").select("id, nombre").order("nombre"),
        window.sb.from("profiles").select("id, nombre_completo, rol").order("nombre_completo"),
        cargarOportunidadesVinculadasSeguras(),
      ]);

      if (resOf.error) throw resOf.error;
      if (resCli.error) throw resCli.error;
      if (resEmp.error) throw resEmp.error;
      if (resProf.error) throw resProf.error;
      const todasOfertas = resOf.data || [];
      ofertas = puedeVerTodasOfertas
        ? todasOfertas
        : todasOfertas.filter((o) => !o.responsable_id || o.responsable_id === usuarioActualId || o.creado_por === usuarioActualId);
      clientes = resCli.data || [];
      empresas = resEmp.data || [];
      perfiles = resProf.data || [];
      proyectosPorOportunidad = new Map();
      oportunidadesPorId = new Map();
      oportunidadesPorOfertaId = new Map();
      if (!resOps.error && Array.isArray(resOps.data)) {
        resOps.data.forEach((op) => {
          oportunidadesPorId.set(op.id, op);
          if (op.oferta_preventa_id) oportunidadesPorOfertaId.set(op.oferta_preventa_id, op);
          if (op.proyecto_id) {
            proyectosPorOportunidad.set(op.id, op.proyecto_id);
            if (op.oferta_preventa_id) proyectosPorOportunidad.set(`of:${op.oferta_preventa_id}`, op.proyecto_id);
          }
        });
      }

      poblarSelects();
      actualizarKPIs();
      render();
    } catch (err) {
      manejarError(err, "No se pudieron cargar las ofertas de pre-venta");
    }
  }

  function construirOptsPerfiles(funcion, incluirIdActual = null) {
    const lista = typeof window.PCT_FILTRAR_PERFILES_POR_FUNCION === "function"
      ? window.PCT_FILTRAR_PERFILES_POR_FUNCION(perfiles, funcion, incluirIdActual)
      : perfiles;
    return lista
      .map((p) => `<option value="${p.id}">${escapeHtml(p.nombre_completo || "Usuario")}${p._fueraDeRol ? " (rol anterior)" : ""}</option>`)
      .join("");
  }

  function poblarSelects() {
    const optsCli = clientes.map((c) => `<option value="${c.id}">${escapeHtml(c.nombre)}</option>`).join("");
    const optsEmp = empresas.map((e) => `<option value="${e.id}">${escapeHtml(e.nombre)}</option>`).join("");
    const optsPreventa = construirOptsPerfiles("preventa");
    const optsComercial = construirOptsPerfiles("comercial");

    ["drawer-cliente", "nuevo-cliente", "puente-cliente"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = `<option value="">Sin cliente</option>${optsCli}`;
    });
    ["drawer-empresa", "nuevo-empresa", "puente-empresa"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = `<option value="">Sin empresa</option>${optsEmp}`;
    });
    ["drawer-responsable", "nuevo-responsable"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = `<option value="">Sin asignar</option>${optsPreventa}`;
    });
    const elComDest = document.getElementById("drawer-comercial-destino");
    if (elComDest) elComDest.innerHTML = `<option value="">Selecciona comercial...</option>${optsComercial}`;
    const selFiltroResp = document.getElementById("filtro-responsable");
    if (selFiltroResp) selFiltroResp.innerHTML = `<option value="">Responsable: Todos</option>${optsPreventa}`;
  }

  function actualizarKPIs() {
    const activas = ofertas.filter((o) => ["levantamiento", "en_proceso"].includes(normalizarEstadoOferta(o.estado)));
    const finalizadas = ofertas.filter((o) => normalizarEstadoOferta(o.estado) === "finalizado");
    const enviadas = ofertas.filter((o) => ["enviado_comercial", "ganada"].includes(normalizarEstadoOferta(o.estado)));
    const ganadas = ofertas.filter((o) => normalizarEstadoOferta(o.estado) === "ganada");
    const montoEnviadas = enviadas.reduce((s, o) => s + Number(o.valor_estimado || 0), 0);

    document.getElementById("kpi-total").textContent = ofertas.length;
    document.getElementById("kpi-activas").textContent = activas.length;
    document.getElementById("kpi-finalizadas").textContent = finalizadas.length;
    document.getElementById("kpi-enviadas").textContent = enviadas.length;
    document.getElementById("kpi-enviadas-monto").textContent = formatoMoneda(montoEnviadas);
    const badgeGanadas = document.getElementById("badge-ganadas-count");
    if (badgeGanadas) badgeGanadas.textContent = ganadas.length;
  }

  function getFiltradas() {
    const q = (document.getElementById("filtro-busqueda")?.value || "").trim().toLowerCase();
    const prio = document.getElementById("filtro-prioridad")?.value || "";
    const resp = document.getElementById("filtro-responsable")?.value || "";

    return ofertas.filter((o) => {
      const matchQ =
        !q ||
        (o.titulo || "").toLowerCase().includes(q) ||
        (o.clientes?.nombre || "").toLowerCase().includes(q) ||
        (o.empresas?.nombre || "").toLowerCase().includes(q);
      const matchP = !prio || o.prioridad === prio;
      const matchR = !resp || o.responsable_id === resp;
      return matchQ && matchP && matchR;
    });
  }

  function render() {
    const filtradas = getFiltradas();
    const vTab = document.getElementById("vista-tablero");
    const vLis = document.getElementById("vista-lista");
    const vGan = document.getElementById("vista-ganadas");

    if (vistaActual === "tablero") {
      const activasTablero = filtradas.filter((o) => normalizarEstadoOferta(o.estado) !== "ganada");
      document.getElementById("contador-resultados").textContent = `${activasTablero.length} oferta${activasTablero.length === 1 ? "" : "s"} en tablero`;
      vTab?.classList.remove("hidden");
      vLis?.classList.add("hidden");
      vGan?.classList.add("hidden");
      renderTablero(activasTablero);
    } else if (vistaActual === "ganadas") {
      const ganadas = filtradas.filter((o) => normalizarEstadoOferta(o.estado) === "ganada");
      document.getElementById("contador-resultados").textContent = `${ganadas.length} oferta${ganadas.length === 1 ? "" : "s"} ganada${ganadas.length === 1 ? "" : "s"}`;
      vTab?.classList.add("hidden");
      vLis?.classList.add("hidden");
      vGan?.classList.remove("hidden");
      renderGanadas(ganadas);
    } else {
      document.getElementById("contador-resultados").textContent = `${filtradas.length} oferta${filtradas.length === 1 ? "" : "s"}`;
      vTab?.classList.add("hidden");
      vLis?.classList.remove("hidden");
      vGan?.classList.add("hidden");
      renderLista(filtradas);
    }
  }

  function renderGanadas(ganadas) {
    const grid = document.getElementById("ganadas-grid");
    if (!grid) return;
    if (!ganadas.length) {
      grid.innerHTML = `<div class="col-span-full rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center text-xs text-gray-400">No hay ofertas ganadas todavía.</div>`;
      return;
    }
    grid.innerHTML = ganadas
      .map((o) => {
        const docsCierre = typeof obtenerDocsCierreDeOferta === "function" ? obtenerDocsCierreDeOferta(o) : [];
        const excelInfo = obtenerExcelDeOferta(o);
        const pdfInfo = typeof obtenerPdfDeOferta === "function" ? obtenerPdfDeOferta(o) : { path: null, nombre: null };
        const proyId = obtenerProyectoIdDeOferta(o);
        const valoresOf = typeof obtenerValoresOferta === "function" ? obtenerValoresOferta(o) : { antesImpuestos: 0, conImpuestos: 0, definido: false };
        return `
          <div class="rounded-xl border border-emerald-200 bg-white p-4 shadow-sm hover:shadow-md hover:border-emerald-400 transition-all cursor-pointer space-y-2.5" data-id="${o.id}">
            <div class="flex items-center justify-between gap-2">
              <span class="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                <span class="material-symbols-outlined text-[13px]">verified</span> Oferta Ganada
              </span>
              ${proyId ? `<a href="proyecto-detalle.html?id=${encodeURIComponent(proyId)}" class="inline-flex items-center gap-0.5 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[10px] font-bold text-white hover:bg-emerald-700">Ver Proyecto →</a>` : `<span class="text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5">Pendiente convertir a Proyecto</span>`}
            </div>
            <div>
              <h3 class="text-sm font-bold text-gray-900 line-clamp-2">${escapeHtml(o.titulo)}</h3>
              <p class="text-xs text-gray-500 mt-0.5">${escapeHtml(o.clientes?.nombre || "Sin cliente")}${o.empresas?.nombre ? " · " + escapeHtml(o.empresas.nombre) : ""}</p>
            </div>
            <div class="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-2 text-xs">
              <span class="font-bold text-gray-900">${formatoMoneda(valoresOf.antesImpuestos || o.valor_estimado)}</span>
              <span class="text-[11px] text-gray-500">Docs cierre: <b>${docsCierre.length}</b>${excelInfo.path ? " · Excel ✔" : ""}${pdfInfo.path ? " · PDF ✔" : ""}</span>
            </div>
            <p class="text-[11px] text-primary font-semibold">Clic para cargar o revisar documentación →</p>
          </div>`;
      })
      .join("");
  }

  function renderTablero(filtradas) {
    ["levantamiento", "en_proceso", "finalizado", "enviado_comercial"].forEach((estado) => {
      const cont = document.getElementById(`cards-${estado}`);
      if (!cont) return;
      const lista = filtradas.filter((o) => normalizarEstadoOferta(o.estado) === estado);
      const subtotal = lista.reduce((s, o) => s + Number(o.valor_estimado || 0), 0);

      const colEl = document.querySelector(`.kanban-col[data-estado="${estado}"]`);
      if (colEl) {
        colEl.querySelector(".col-count").textContent = lista.length;
        colEl.querySelector(".col-subtotal").textContent = formatoMoneda(subtotal);
      }

      if (!lista.length) {
        cont.innerHTML = `<div class="rounded-lg border border-dashed border-gray-200 p-4 text-center text-xs text-gray-400">Sin ofertas</div>`;
        return;
      }

      cont.innerHTML = lista
        .map((o) => {
          const estadoNorm = normalizarEstadoOferta(o.estado);
          const pr = PRIORIDADES[o.prioridad] || PRIORIDADES.media;
          const resp = o.profiles?.nombre_completo || "Sin asignar";
          const inicial = resp.trim().charAt(0).toUpperCase();
          const subs = Array.isArray(o.subtareas) ? o.subtareas : [];
          const hechas = subs.filter((s) => s.hecha).length;
          const excelInfo = obtenerExcelDeOferta(o);
          const pdfInfo = typeof obtenerPdfDeOferta === "function" ? obtenerPdfDeOferta(o) : { path: null, nombre: null };
          const valoresOf = typeof obtenerValoresOferta === "function" ? obtenerValoresOferta(o) : { antesImpuestos: 0, conImpuestos: 0, definido: false };
          const cambioCliente = obtenerUltimoCambioCliente(o);
          const conArchivo = tieneArchivoOferta(o);
          const proyId = obtenerProyectoIdDeOferta(o);
          const mostrarEnviarComercial = estadoNorm === "finalizado" && conArchivo;

          return `
            <div draggable="${puedeEditarOfertas ? "true" : "false"}" class="card-oferta group rounded-xl border border-gray-200 bg-white p-3.5 shadow-sm hover:shadow-md hover:border-primary/40 transition-all ${puedeEditarOfertas ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"}" data-id="${o.id}">
              <div class="flex items-center justify-between gap-1 mb-2">
                <span class="inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold ${pr.badge}">${pr.label}</span>
                <div class="flex items-center gap-1 flex-wrap justify-end">
                  ${o.plazo_ejecucion ? `<span class="inline-flex items-center gap-0.5 rounded-md bg-sky-50 border border-sky-200 px-1.5 py-0.5 text-[10px] font-medium text-sky-700" title="Plazo de ejecución"><span class="material-symbols-outlined text-[12px]">schedule</span>${escapeHtml(o.plazo_ejecucion)}</span>` : ""}
                  ${pdfInfo.path ? `<button type="button" data-action="ver-pdf" data-oferta-id="${o.id}" class="inline-flex items-center gap-0.5 rounded-full bg-rose-50 border border-rose-200 px-2 py-0.5 text-[10px] font-semibold text-rose-700 hover:bg-rose-100" title="Visualizar ${escapeHtml(pdfInfo.nombre || "Oferta.pdf")}"><span class="material-symbols-outlined text-[12px]">picture_as_pdf</span> Ver PDF</button>` : ""}
                  ${excelInfo.path ? `<button type="button" data-action="descargar-excel" data-oferta-id="${o.id}" class="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-100" title="Descargar ${escapeHtml(excelInfo.nombre || "Cotizacion.xlsx")}"><span class="material-symbols-outlined text-[12px]">download</span> Excel</button>` : ""}
                  ${o.oportunidad_id ? `<span class="inline-flex items-center gap-0.5 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700" title="Vinculada al CRM"><span class="material-symbols-outlined text-[12px]">handshake</span> CRM</span>` : ""}
                  ${proyId ? `<a href="proyecto-detalle.html?id=${encodeURIComponent(proyId)}" class="inline-flex items-center gap-0.5 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-emerald-700" title="Abrir proyecto operativo"><span class="material-symbols-outlined text-[12px]">rocket_launch</span> Ver Proyecto</a>` : ""}
                </div>
              </div>
              <h3 class="text-xs font-bold text-gray-900 group-hover:text-primary line-clamp-2">${escapeHtml(o.titulo)}</h3>
              <p class="mt-1 text-[11px] text-gray-500 truncate">${escapeHtml(o.clientes?.nombre || "Sin cliente")}${o.empresas?.nombre ? " · " + escapeHtml(o.empresas.nombre) : ""}</p>
              ${cambioCliente ? `
              <div class="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-[10px] text-amber-950">
                <p class="font-bold flex items-center gap-1 text-amber-800"><span class="material-symbols-outlined text-[13px]">replay</span> Cambio solicitado por cliente</p>
                <p class="mt-0.5 line-clamp-3">${escapeHtml(cambioCliente.nota)}</p>
              </div>` : ""}
              ${pdfInfo.nombre ? `<p class="mt-1 text-[10px] text-rose-700 truncate flex items-center gap-1"><span class="material-symbols-outlined text-[12px]">picture_as_pdf</span>${escapeHtml(pdfInfo.nombre)}</p>` : ""}
              ${excelInfo.nombre ? `<p class="mt-0.5 text-[10px] text-emerald-700 truncate flex items-center gap-1"><span class="material-symbols-outlined text-[12px]">table_view</span>${escapeHtml(excelInfo.nombre)}</p>` : ""}
              <div class="mt-3 flex items-center justify-between border-t border-gray-100 pt-2 text-xs gap-2">
                ${conArchivo && (valoresOf.antesImpuestos > 0 || valoresOf.conImpuestos > 0)
                  ? `<div class="space-y-0.5">
                      <div class="font-bold text-gray-900 text-[11px]">Antes imp.: ${formatoMoneda(valoresOf.antesImpuestos || o.valor_estimado)}</div>
                      ${valoresOf.conImpuestos > 0 ? `<div class="font-semibold text-emerald-700 text-[10px]">Con imp.: ${formatoMoneda(valoresOf.conImpuestos)}</div>` : ""}
                    </div>`
                  : `<span class="font-bold text-gray-900">${formatoMoneda(o.valor_estimado)}</span>`}
                ${subs.length ? `<span class="text-[10px] text-gray-500 flex items-center gap-0.5"><span class="material-symbols-outlined text-[13px]">checklist</span>${hechas}/${subs.length}</span>` : ""}
              </div>
              <div class="mt-2 flex items-center justify-between text-[10px] text-gray-400">
                <span class="flex items-center gap-1"><span class="material-symbols-outlined text-[13px]">event</span>${o.fecha_limite ? formatoFecha(o.fecha_limite) : "Sin fecha"}</span>
                <div class="flex h-5 w-5 items-center justify-center rounded-full bg-primary/10 text-primary font-bold" title="${escapeHtml(resp)}">${inicial}</div>
              </div>
              ${mostrarEnviarComercial && puedeEditarOfertas ? `
              <div class="mt-2.5 pt-2 border-t border-gray-100">
                <button type="button" data-action="enviar-comercial" data-oferta-id="${o.id}"
                  class="flex w-full items-center justify-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700 shadow-sm transition-colors">
                  <span class="material-symbols-outlined text-[14px]">send</span> Enviar al Comercial
                </button>
              </div>` : ""}
              ${puedeEditarOfertas ? `<div class="mt-2 flex items-center justify-between gap-1 border-t border-gray-100 pt-2">
                <button type="button" data-action="duplicar" data-oferta-id="${o.id}"
                  class="inline-flex items-center gap-0.5 rounded-md px-1.5 py-1 text-[10px] font-medium text-gray-600 hover:bg-gray-100 hover:text-gray-900 transition-colors" title="Duplicar oferta en Levantamiento">
                  <span class="material-symbols-outlined text-[13px]">content_copy</span> Duplicar
                </button>
                <button type="button" data-action="seguimiento" data-oferta-id="${o.id}"
                  class="inline-flex items-center gap-0.5 rounded-md px-1.5 py-1 text-[10px] font-medium text-blue-600 hover:bg-blue-50 hover:text-blue-800 transition-colors" title="Registrar nota de seguimiento">
                  <span class="material-symbols-outlined text-[13px]">rate_review</span> Seguimiento
                </button>
                ${estadoNorm === "enviado_comercial" ? `
                <span class="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                  <span class="material-symbols-outlined text-[12px]">check_circle</span> Enviado
                </span>` : `
                <button type="button" data-action="finalizar" data-oferta-id="${o.id}" ${estadoNorm === "finalizado" ? "disabled" : ""}
                  class="inline-flex items-center gap-0.5 rounded-md px-1.5 py-1 text-[10px] font-medium ${estadoNorm === "finalizado" ? "text-gray-300 cursor-not-allowed" : "text-amber-700 hover:bg-amber-50 hover:text-amber-900"} transition-colors" title="Mover a Finalizado">
                  <span class="material-symbols-outlined text-[13px]">task_alt</span> Finalizar
                </button>`}
              </div>` : ""}
            </div>`;
        })
        .join("");
    });
  }

  function renderLista(filtradas) {
    const tbody = document.getElementById("lista-tbody");
    if (!tbody) return;
    tbody.innerHTML = filtradas.length
      ? filtradas
          .map((o) => {
            const est = ESTADOS[normalizarEstadoOferta(o.estado)] || ESTADOS.levantamiento;
            const pr = PRIORIDADES[o.prioridad] || PRIORIDADES.media;
            const subs = Array.isArray(o.subtareas) ? o.subtareas : [];
            const hechas = subs.filter((s) => s.hecha).length;
            const valoresOf = typeof obtenerValoresOferta === "function" ? obtenerValoresOferta(o) : { antesImpuestos: 0, conImpuestos: 0, definido: false };
            const conArchivo = tieneArchivoOferta(o);
            const celdaValor =
              conArchivo && (valoresOf.antesImpuestos > 0 || valoresOf.conImpuestos > 0)
                ? `<div>${formatoMoneda(valoresOf.antesImpuestos || o.valor_estimado)} <span class="text-[10px] font-normal text-gray-500">antes imp.</span></div>${valoresOf.conImpuestos > 0 ? `<div class="text-[11px] text-emerald-700">${formatoMoneda(valoresOf.conImpuestos)} <span class="text-[10px] font-normal">con imp.</span></div>` : ""}`
                : formatoMoneda(o.valor_estimado);
            return `
              <tr class="hover:bg-gray-50 cursor-pointer" data-id="${o.id}">
                <td class="px-4 py-3 font-bold text-gray-900">${escapeHtml(o.titulo)}</td>
                <td class="px-4 py-3 text-gray-600">${escapeHtml(o.clientes?.nombre || "—")}</td>
                <td class="px-4 py-3"><span class="rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${est.badge}">${est.label}</span></td>
                <td class="px-4 py-3"><span class="rounded-md border px-2 py-0.5 text-[10px] font-semibold ${pr.badge}">${pr.label}</span></td>
                <td class="px-4 py-3 text-gray-600">${escapeHtml(o.profiles?.nombre_completo || "Sin asignar")}</td>
                <td class="px-4 py-3 font-semibold text-gray-900">${celdaValor}</td>
                <td class="px-4 py-3 text-gray-500">${o.fecha_limite ? formatoFecha(o.fecha_limite) : "—"}</td>
                <td class="px-4 py-3 text-right text-gray-500">${subs.length ? `${hechas}/${subs.length}` : "—"}</td>
              </tr>`;
          })
          .join("")
      : `<tr><td colspan="8" class="px-4 py-8 text-center text-gray-400">No hay ofertas con los filtros actuales.</td></tr>`;
  }

  // Subtareas, Adjuntos y Relevos en el Drawer
  function renderSubtareas() {
    const lista = Array.isArray(ofertaActual?.subtareas) ? ofertaActual.subtareas : [];
    const hechas = lista.filter((s) => s.hecha).length;
    document.getElementById("drawer-subtareas-count").textContent = `${hechas}/${lista.length}`;
    const cont = document.getElementById("drawer-subtareas-lista");
    cont.innerHTML = lista.length
      ? lista
          .map(
            (s, i) => `
          <div class="flex items-center justify-between gap-2 rounded-lg border border-gray-100 bg-gray-50/70 px-3 py-1.5 text-xs">
            <label class="flex items-center gap-2 flex-1 cursor-pointer">
              <input type="checkbox" data-sub-toggle="${i}" ${s.hecha ? "checked" : ""} class="rounded border-gray-300 text-primary focus:ring-primary" />
              <span class="${s.hecha ? "line-through text-gray-400" : "text-gray-800"}">${escapeHtml(s.texto)}</span>
            </label>
            <button type="button" data-sub-del="${i}" class="text-gray-400 hover:text-red-600"><span class="material-symbols-outlined text-[16px]">delete</span></button>
          </div>`
          )
          .join("")
      : `<p class="text-[11px] text-gray-400">Sin subtareas registradas.</p>`;
  }

  function renderAdjuntos() {
    const lista = (Array.isArray(ofertaActual?.adjuntos) ? ofertaActual.adjuntos : [])
      .map((a, i) => ({ a, i }))
      .filter(({ a }) => a && a.tipo !== "oferta_pdf" && a.tipo !== "valores_oferta" && a.tipo !== "doc_cierre");
    const cont = document.getElementById("drawer-adjuntos-lista");
    if (!cont) return;
    cont.innerHTML = lista.length
      ? lista
          .map(({ a, i }) => {
            if (a.storage_path) {
              return `
              <div class="flex items-center justify-between gap-2 rounded-lg border border-gray-100 bg-gray-50/70 px-3 py-1.5 text-xs">
                <button type="button" data-adj-dl="${i}" class="flex items-center gap-1.5 font-medium text-primary hover:underline truncate text-left">
                  <span class="material-symbols-outlined text-[15px]">attach_file</span> ${escapeHtml(a.nombre || "Archivo")}
                </button>
                ${puedeEditarOfertas ? `<button type="button" data-adj-del="${i}" class="text-gray-400 hover:text-red-600"><span class="material-symbols-outlined text-[16px]">delete</span></button>` : ""}
              </div>`;
            }
            const href = (typeof urlSegura === "function" ? urlSegura(a.url) : "") || "#";
            return `
          <div class="flex items-center justify-between gap-2 rounded-lg border border-gray-100 bg-gray-50/70 px-3 py-1.5 text-xs">
            <a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" class="flex items-center gap-1.5 font-medium text-primary hover:underline truncate">
              <span class="material-symbols-outlined text-[15px]">link</span> ${escapeHtml(a.nombre)}
            </a>
            ${puedeEditarOfertas ? `<button type="button" data-adj-del="${i}" class="text-gray-400 hover:text-red-600"><span class="material-symbols-outlined text-[16px]">delete</span></button>` : ""}
          </div>`;
          })
          .join("")
      : `<p class="text-[11px] text-gray-400">Sin adjuntos o enlaces complementarios.</p>`;
  }

  function renderDocsCierreOferta() {
    const wrap = document.getElementById("drawer-docs-cierre-wrap");
    const cont = document.getElementById("oferta-docs-cierre-lista");
    if (!wrap || !cont || !ofertaActual) return;
    const estadoNorm = normalizarEstadoOferta(ofertaActual.estado);
    const linkedOp = obtenerOportunidadDeOferta(ofertaActual);
    const proyId = obtenerProyectoIdDeOferta(ofertaActual);
    const mostrar = estadoNorm === "ganada" || linkedOp?.etapa === "ganada" || Boolean(proyId);
    wrap.classList.toggle("hidden", !mostrar);
    if (!mostrar) return;

    const lista = (Array.isArray(ofertaActual.adjuntos) ? ofertaActual.adjuntos : [])
      .map((a, i) => ({ a, i }))
      .filter(({ a }) => a && a.tipo === "doc_cierre" && a.storage_path);
    cont.innerHTML = lista.length
      ? lista
          .map(
            ({ a, i }) => `
          <div class="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs">
            <button type="button" data-doc-cierre-dl="${i}" class="flex items-center gap-1.5 font-medium text-emerald-900 hover:underline truncate text-left">
              <span class="material-symbols-outlined text-[15px] text-emerald-600">description</span>
              <span class="truncate">${escapeHtml(a.nombre || "Documento")}</span>
              ${a.subido_por_nombre ? `<span class="text-[10px] text-gray-400">· ${escapeHtml(a.subido_por_nombre)}</span>` : ""}
            </button>
            ${puedeEditarOfertas ? `<button type="button" data-doc-cierre-del="${i}" class="text-gray-400 hover:text-red-600" title="Eliminar archivo"><span class="material-symbols-outlined text-[16px]">delete</span></button>` : ""}
          </div>`
          )
          .join("")
      : `<p class="text-[11px] text-emerald-800/70">Sin documentos de cierre cargados todavía.</p>`;
  }

  function obtenerProyectoIdDeOferta(o) {
    if (!o) return null;
    const linkedOp = obtenerOportunidadDeOferta(o);
    return (
      o.proyecto_id ||
      linkedOp?.proyecto_id ||
      (o.oportunidad_id && proyectosPorOportunidad.get(o.oportunidad_id)) ||
      proyectosPorOportunidad.get(`of:${o.id}`) ||
      null
    );
  }

  function obtenerExcelDeOferta(o) {
    if (!o) return { path: null, nombre: null };
    if (o.archivo_cotizacion_path) {
      return { path: o.archivo_cotizacion_path, nombre: o.archivo_cotizacion_nombre || "Cotizacion.xlsx" };
    }
    const adj = Array.isArray(o.adjuntos)
      ? o.adjuntos.find(
          (a) =>
            a &&
            a.storage_path &&
            a.tipo !== "oferta_pdf" &&
            a.tipo !== "valores_oferta" &&
            a.tipo !== "doc_cierre" &&
            a.tipo !== "adjunto_archivo" &&
            !/\.pdf$/i.test(String(a.nombre || ""))
        )
      : null;
    if (adj) return { path: adj.storage_path, nombre: adj.nombre || "Cotizacion.xlsx" };
    return { path: null, nombre: null };
  }

  function tieneArchivoOferta(o) {
    const tieneExcel = Boolean(obtenerExcelDeOferta(o).path);
    const tienePdf = Boolean(typeof obtenerPdfDeOferta === "function" && obtenerPdfDeOferta(o).path);
    return tieneExcel || tienePdf;
  }

  function guardarValoresEnAdjuntos(adjuntosActuales, antes, con) {
    const base = Array.isArray(adjuntosActuales)
      ? adjuntosActuales.filter((a) => a && a.tipo !== "valores_oferta")
      : [];
    base.push({
      tipo: "valores_oferta",
      valor_antes_impuestos: Number(antes || 0),
      valor_con_impuestos: Number(con || 0),
    });
    return base;
  }

  function pintarBloquePdfOferta(o) {
    const estadoEl = document.getElementById("oferta-pdf-estado");
    const btnVer = document.getElementById("btn-oferta-pdf-ver");
    const btnDesc = document.getElementById("btn-oferta-pdf-descargar");
    const btnDel = document.getElementById("btn-oferta-pdf-eliminar");
    const btnLbl = document.getElementById("oferta-pdf-btn-lbl");
    const { path, nombre } = typeof obtenerPdfDeOferta === "function" ? obtenerPdfDeOferta(o) : { path: null, nombre: null };

    if (path) {
      if (estadoEl) estadoEl.textContent = `PDF adjunto: ${nombre}`;
      if (btnVer) {
        btnVer.classList.remove("hidden");
        btnVer.classList.add("inline-flex");
      }
      if (btnDesc) {
        btnDesc.classList.remove("hidden");
        btnDesc.classList.add("inline-flex");
      }
      if (btnDel) {
        btnDel.classList.toggle("hidden", !puedeEditarOfertas);
        btnDel.classList.toggle("inline-flex", puedeEditarOfertas);
      }
      if (btnLbl) btnLbl.textContent = "Reemplazar PDF";
    } else {
      if (estadoEl) estadoEl.textContent = "Sin PDF de oferta adjunto todavía.";
      if (btnVer) {
        btnVer.classList.add("hidden");
        btnVer.classList.remove("inline-flex");
      }
      if (btnDesc) {
        btnDesc.classList.add("hidden");
        btnDesc.classList.remove("inline-flex");
      }
      if (btnDel) {
        btnDel.classList.add("hidden");
        btnDel.classList.remove("inline-flex");
      }
      if (btnLbl) btnLbl.textContent = "Subir PDF";
    }
  }

  function pintarCamposValorOferta(o) {
    const wrapEst = document.getElementById("drawer-valor-wrap");
    const wrapAntes = document.getElementById("drawer-valor-antes-wrap");
    const wrapCon = document.getElementById("drawer-valor-con-wrap");
    const inpAntes = document.getElementById("drawer-valor-antes");
    const inpCon = document.getElementById("drawer-valor-con");
    const conArchivo = tieneArchivoOferta(o);
    const valores = typeof obtenerValoresOferta === "function" ? obtenerValoresOferta(o) : { antesImpuestos: 0, conImpuestos: 0, definido: false };

    if (wrapEst) wrapEst.classList.toggle("hidden", conArchivo);
    if (wrapAntes) wrapAntes.classList.toggle("hidden", !conArchivo);
    if (wrapCon) wrapCon.classList.toggle("hidden", !conArchivo);

    if (conArchivo) {
      if (inpAntes) establecerValorMoneda(inpAntes, valores.definido ? valores.antesImpuestos : (o?.valor_estimado || 0));
      if (inpCon) establecerValorMoneda(inpCon, valores.definido ? valores.conImpuestos : 0);
    }
  }

  function pintarBloqueExcelOferta(o) {
    const estadoEl = document.getElementById("oferta-excel-estado");
    const btnDesc = document.getElementById("btn-oferta-excel-descargar");
    const btnDel = document.getElementById("btn-oferta-excel-eliminar");
    const btnLbl = document.getElementById("oferta-excel-btn-lbl");
    const trmEl = document.getElementById("oferta-trm");
    const prevEl = document.getElementById("oferta-excel-preview");
    const { path, nombre } = obtenerExcelDeOferta(o);
    if (trmEl) trmEl.value = o?.trm_oferta ?? "";
    if (prevEl) prevEl.textContent = "";
    if (path) {
      if (estadoEl) estadoEl.textContent = `Archivo adjunto: ${nombre}`;
      if (btnDesc) {
        btnDesc.classList.remove("hidden");
        btnDesc.classList.add("inline-flex");
      }
      if (btnDel) {
        btnDel.classList.toggle("hidden", !puedeEditarOfertas);
        btnDel.classList.toggle("inline-flex", puedeEditarOfertas);
      }
      if (btnLbl) btnLbl.textContent = "Reemplazar Excel";
    } else {
      if (estadoEl) estadoEl.textContent = "Sin archivo Excel adjunto todavía.";
      if (btnDesc) {
        btnDesc.classList.add("hidden");
        btnDesc.classList.remove("inline-flex");
      }
      if (btnDel) {
        btnDel.classList.add("hidden");
        btnDel.classList.remove("inline-flex");
      }
      if (btnLbl) btnLbl.textContent = "Subir Excel";
    }
  }

  function pintarBannerProyectoOferta(o) {
    const banner = document.getElementById("drawer-banner-proyecto");
    const infoEl = document.getElementById("drawer-oferta-proy-info");
    const btnEnviar = document.getElementById("btn-oferta-enviar-proyecto");
    const linkProy = document.getElementById("link-oferta-proyecto");
    const proyId = obtenerProyectoIdDeOferta(o);
    const linkedOp = obtenerOportunidadDeOferta(o);
    const esGanada = linkedOp?.etapa === "ganada";
    if (!infoEl || !btnEnviar || !linkProy) return;
    if (proyId) {
      if (banner) banner.classList.remove("hidden");
      infoEl.textContent = "Esta oferta ya fue convertida en un proyecto operativo.";
      btnEnviar.classList.add("hidden");
      linkProy.href = `proyecto-detalle.html?id=${proyId}`;
      linkProy.classList.remove("hidden");
      linkProy.classList.add("inline-flex");
    } else if (esGanada && puedeEnviarAProyecto) {
      if (banner) banner.classList.remove("hidden");
      infoEl.textContent = "Crea el proyecto operativo en 1 paso importando el Excel de cotización y documentos de cierre.";
      btnEnviar.classList.remove("hidden");
      linkProy.classList.add("hidden");
      linkProy.classList.remove("inline-flex");
    } else {
      if (banner) banner.classList.add("hidden");
    }
  }

  function obtenerUltimoCambioCliente(o) {
    if (!o || normalizarEstadoOferta(o.estado) !== "en_proceso") return null;
    const lista = Array.isArray(o.historial_relevos) ? o.historial_relevos : [];
    for (let i = lista.length - 1; i >= 0; i--) {
      const r = lista[i];
      if (!r) continue;
      if (r.tipo === "cambio_cliente" && r.nota) return r;
      const dest = normalizarEstadoOferta(r.a_estado);
      if (dest === "finalizado" || dest === "enviado_comercial") break;
    }
    return null;
  }

  function pintarBannerCambioCliente(o) {
    const banner = document.getElementById("drawer-banner-cambio-cliente");
    const metaEl = document.getElementById("drawer-cambio-cliente-meta");
    const txtEl = document.getElementById("drawer-cambio-cliente-texto");
    if (!banner) return;
    const cambio = obtenerUltimoCambioCliente(o);
    if (!cambio) {
      banner.classList.add("hidden");
      return;
    }
    banner.classList.remove("hidden");
    const autor = cambio.autor_nombre || nombrePerfil(cambio.usuario_id || cambio.de_responsable_id) || "Comercial";
    const fechaTxt = cambio.fecha ? ` · ${formatoFecha(cambio.fecha)}` : "";
    if (metaEl) metaEl.textContent = `Reportado por ${autor}${fechaTxt}`;
    if (txtEl) txtEl.textContent = cambio.nota;
  }

  function pintarBannerEnvioComercial(o) {
    const banner = document.getElementById("drawer-banner-enviar-comercial");
    const badgeEl = document.getElementById("drawer-envio-comercial-badge");
    const infoEl = document.getElementById("drawer-envio-comercial-info");
    const controles = document.getElementById("drawer-envio-comercial-controles");
    const selComercial = document.getElementById("drawer-comercial-destino");
    const btnEnviar = document.getElementById("btn-enviar-comercial");
    if (!selComercial || !btnEnviar) return;

    const comercialId = obtenerComercialSugerido(o);
    selComercial.innerHTML = `<option value="">Selecciona comercial...</option>${construirOptsPerfiles("comercial", comercialId)}`;
    selComercial.value = comercialId || "";

    const estadoNorm = normalizarEstadoOferta(o?.estado);
    const tieneArchivo = tieneArchivoOferta(o);
    const yaEnviada = estadoNorm === "enviado_comercial";

    if (yaEnviada) {
      if (banner) banner.classList.remove("hidden");
      if (badgeEl) badgeEl.classList.remove("hidden");
      if (controles) controles.classList.add("hidden");
      const destNombre = comercialId ? nombrePerfil(comercialId) : "Comercial";
      const fechaTxt = o?.enviado_comercial_at ? ` el ${formatoFecha(o.enviado_comercial_at)}` : "";
      if (infoEl) {
        infoEl.textContent = `Enviada a ${destNombre}${fechaTxt}. El comercial responsable ya fue notificado y ve el estado actualizado en el CRM.`;
      }
    } else if (estadoNorm === "finalizado" && tieneArchivo) {
      if (banner) banner.classList.remove("hidden");
      if (badgeEl) badgeEl.classList.add("hidden");
      if (controles) controles.classList.remove("hidden");
      if (infoEl) {
        infoEl.textContent = "Oferta finalizada con archivo cargado. Ya puedes enviarla al comercial responsable.";
      }
      btnEnviar.innerHTML = `<span class="material-symbols-outlined text-[15px]" aria-hidden="true">send</span> Enviar al Comercial`;
    } else {
      if (banner) banner.classList.add("hidden");
    }
  }

  function abrirDrawer(id) {
    const o = ofertas.find((x) => x.id === id);
    if (!o) return;
    ofertaActual = JSON.parse(JSON.stringify(o));

    document.getElementById("drawer-titulo").value = o.titulo || "";
    document.getElementById("drawer-estado").value = normalizarEstadoOferta(o.estado);
    const selRespDrawer = document.getElementById("drawer-responsable");
    if (selRespDrawer) {
      selRespDrawer.innerHTML = `<option value="">Sin asignar</option>${construirOptsPerfiles("preventa", o.responsable_id)}`;
      selRespDrawer.value = o.responsable_id || "";
    }
    document.getElementById("drawer-cliente").value = o.cliente_id || "";
    document.getElementById("drawer-empresa").value = o.empresa_id || "";
    document.getElementById("drawer-prioridad").value = o.prioridad || "media";
    document.getElementById("drawer-fecha").value = o.fecha_limite || "";
    document.getElementById("of-plazo").value = o.plazo_ejecucion || "";
    document.getElementById("drawer-descripcion").value = o.descripcion || "";
    document.getElementById("drawer-informe").value = o.informe_levantamiento || "";
    establecerValorMoneda(document.getElementById("drawer-valor"), o.valor_estimado || 0);

    const linkCrm = document.getElementById("drawer-link-crm");
    if (o.oportunidad_id) {
      linkCrm.href = `crm.html?id=${encodeURIComponent(o.oportunidad_id)}`;
      linkCrm.classList.remove("hidden");
      linkCrm.classList.add("inline-flex");
    } else {
      linkCrm.href = "crm.html";
      linkCrm.classList.add("hidden");
      linkCrm.classList.remove("inline-flex");
    }

    pintarBannerCambioCliente(ofertaActual);
    pintarBannerEnvioComercial(ofertaActual);
    pintarBannerProyectoOferta(ofertaActual);
    pintarBloqueExcelOferta(ofertaActual);
    pintarBloquePdfOferta(ofertaActual);
    pintarCamposValorOferta(ofertaActual);
    renderSubtareas();
    renderAdjuntos();
    renderDocsCierreOferta();

    const drawerPanel = document.getElementById("drawer-panel");
    if (drawerPanel) {
      drawerPanel.querySelectorAll("input, select, textarea").forEach((el) => {
        el.disabled = !puedeEditarOfertas;
      });
    }
    document.getElementById("btn-drawer-guardar")?.classList.toggle("hidden", !puedeEditarOfertas);
    document.getElementById("btn-drawer-eliminar")?.classList.toggle("hidden", !window.PCT_ROL_INFO?.esSuperUsuario);

    document.getElementById("drawer-backdrop").classList.remove("hidden");
    setTimeout(() => document.getElementById("drawer-panel").classList.remove("translate-x-full"), 10);
  }

  function cerrarDrawer() {
    document.getElementById("drawer-panel").classList.add("translate-x-full");
    setTimeout(() => {
      document.getElementById("drawer-backdrop").classList.add("hidden");
      ofertaActual = null;
    }, 200);
  }

  async function actualizarEstadoOfertaConFallback(id, { estado, comercialDestinoId, enviadoComercialAt, responsableId, historial, adjuntos, valorEstimado, ahoraIso }) {
    const payloadBase = {
      estado,
      responsable_id: responsableId,
      historial_relevos: historial,
      ...(adjuntos !== undefined ? { adjuntos } : {}),
      ...(valorEstimado !== undefined ? { valor_estimado: valorEstimado } : {}),
      updated_at: ahoraIso,
    };
    const payloadCompleto = {
      ...payloadBase,
      ...(comercialDestinoId !== undefined ? { comercial_destino_id: comercialDestinoId } : {}),
      ...(enviadoComercialAt !== undefined ? { enviado_comercial_at: enviadoComercialAt } : {}),
    };

    const intentar = async (patch) => window.sb.from("crm_ofertas_preventa").update(patch).eq("id", id);

    let res = await intentar(payloadCompleto);
    if (!res.error) return { estadoGuardado: estado };

    const esFaltaColumna = (err) =>
      err && (err.code === "42703" || err.code === "PGRST204" || /comercial_destino_id|enviado_comercial_at|column|schema cache/i.test(String(err.message || "")));
    const esCheckEstado = (err) =>
      err && (err.code === "23514" || /check|constraint|estado/i.test(String(err.message || "")));

    if (esFaltaColumna(res.error)) {
      res = await intentar(payloadBase);
      if (!res.error) return { estadoGuardado: estado };
    }

    if (estado === "enviado_comercial" && esCheckEstado(res.error)) {
      const patchFallback = { ...payloadCompleto, estado: "enviado_cliente" };
      res = await intentar(patchFallback);
      if (!res.error) return { estadoGuardado: "enviado_cliente" };
      if (esFaltaColumna(res.error)) {
        res = await intentar({ ...payloadBase, estado: "enviado_cliente" });
        if (!res.error) return { estadoGuardado: "enviado_cliente" };
      }
    }

    throw res.error;
  }

  async function enviarOfertaAlComercial(id, comercialId, nota = "", { desdeDrawer = false } = {}) {
    const o = ofertas.find((x) => x.id === id);
    if (!o) return;
    const estadoNormActual = normalizarEstadoOferta(o.estado);
    if (estadoNormActual !== "finalizado" || !tieneArchivoOferta(o)) {
      mostrarAviso("Para enviar al Comercial, la oferta debe estar en Finalizado y tener el PDF o Excel cargado.", "error");
      return;
    }
    const destinoId = comercialId || obtenerComercialSugerido(o) || null;
    const mismoPreventaId = o.responsable_id || usuarioActualId || null;
    const ahoraIso = new Date().toISOString();
    let adjuntosActualizados = Array.isArray(o.adjuntos) ? [...o.adjuntos] : [];
    const valoresPrevios = typeof obtenerValoresOferta === "function" ? obtenerValoresOferta(o) : { antesImpuestos: 0, conImpuestos: 0, definido: false };
    let antesImp = valoresPrevios.antesImpuestos;
    let conImp = valoresPrevios.conImpuestos;
    if (desdeDrawer && ofertaActual?.id === id) {
      antesImp = valorMoneda(document.getElementById("drawer-valor-antes"));
      conImp = valorMoneda(document.getElementById("drawer-valor-con"));
      adjuntosActualizados = guardarValoresEnAdjuntos(adjuntosActualizados, antesImp, conImp);
      o.adjuntos = adjuntosActualizados;
      ofertaActual.adjuntos = adjuntosActualizados;
    }
    const valorRealOferta = antesImp || conImp || Number(o.valor_estimado || 0);
    const historial = Array.isArray(o.historial_relevos) ? [...o.historial_relevos] : [];
    historial.push({
      fecha: ahoraIso,
      de_estado: estadoNormActual,
      a_estado: "enviado_comercial",
      de_responsable_id: mismoPreventaId,
      a_responsable_id: mismoPreventaId,
      nota: nota || "Oferta enviada al Comercial",
      usuario_id: usuarioActualId || null,
    });

    try {
      await actualizarEstadoOfertaConFallback(id, {
        estado: "enviado_comercial",
        comercialDestinoId: destinoId,
        enviadoComercialAt: ahoraIso,
        responsableId: mismoPreventaId,
        historial,
        adjuntos: adjuntosActualizados,
        valorEstimado: valorRealOferta,
        ahoraIso,
      });

      // Mantener sincronizada la oportunidad CRM en etapa 'cotizacion' y con el valor actualizado de la oferta
      const linkedOp = obtenerOportunidadDeOferta(o);
      const opId = o.oportunidad_id || linkedOp?.id || null;
      if (opId) {
        const etapasAnteriores = ["por_revisar", "prospecto", "visita", "cotizacion"];
        const patchOp = {
          oferta_preventa_id: id,
          valor_estimado: valorRealOferta,
          updated_at: ahoraIso,
        };
        if (!linkedOp?.etapa || etapasAnteriores.includes(linkedOp.etapa)) {
          patchOp.etapa = "cotizacion";
          patchOp.probabilidad = Math.max(Number(linkedOp?.probabilidad || 0), 50);
        }
        try {
          await window.sb.from("crm_oportunidades").update(patchOp).eq("id", opId);
        } catch (errCrm) {
          console.warn("No se pudo actualizar etapa CRM al enviar oferta:", errCrm);
        }
        try {
          await window.sb.from("crm_actividades").insert({
            oportunidad_id: opId,
            tipo: "tarea",
            titulo: "Oferta lista enviada por Pre-venta",
            descripcion: nota || `Pre-venta marcó la oferta "${o.titulo}" como Enviada al Comercial.`,
            creado_por: usuarioActualId || null,
          });
        } catch (errAct) {
          /* no bloqueante */
        }
      }

      // Notificación dirigida al comercial responsable
      if (typeof window.PCT_NOTIFICAR === "function") {
        const excelInfo = obtenerExcelDeOferta(o);
        await window.PCT_NOTIFICAR({
          tipo: "oferta_lista",
          titulo: `Oferta lista para cliente: ${o.titulo}`,
          mensaje: `${profile?.nombre_completo || "Pre-venta"} envió la oferta${excelInfo.nombre ? ` (${excelInfo.nombre})` : ""}${nota ? ` · ${nota}` : ""}. Envíala al cliente desde el CRM.`,
          url: opId ? `crm.html?id=${opId}` : `ofertas.html?id=${o.id}`,
          usuario_destino: destinoId || null,
          rol_destino: destinoId ? [] : ["comercial", "jefe_comercial", "super_usuario"],
        });
      }

      mostrarAviso(
        destinoId
          ? `Oferta enviada a ${nombrePerfil(destinoId)} y notificada.`
          : "Oferta marcada como Enviada al Comercial.",
        "exito"
      );
      await cargarDatos();
      if (desdeDrawer && ofertaActual?.id === id) {
        abrirDrawer(id);
      }
    } catch (err) {
      manejarError(err, "No se pudo enviar la oferta al comercial");
    }
  }

  // Cambio de etapa directo sin modal bloqueante de comentarios ni relevos
  async function cambiarEstadoOferta(id, nuevoEstado, origen = "kanban") {
    if (!puedeEditarOfertas) {
      return mostrarAviso("No tienes permisos para modificar ofertas.", "error");
    }
    const o = ofertas.find((x) => x.id === id);
    if (!o) return;
    const estadoActualNorm = normalizarEstadoOferta(o.estado);
    const nuevoNorm = normalizarEstadoOferta(nuevoEstado);
    if (estadoActualNorm === nuevoNorm) return;

    if (nuevoNorm === "enviado_comercial") {
      if (estadoActualNorm !== "finalizado" || !tieneArchivoOferta(o)) {
        mostrarAviso(
          "Para enviar al Comercial, primero pasa la oferta a Finalizado y carga el PDF o Excel de la oferta.",
          "error"
        );
        if (origen === "drawer" && ofertaActual) {
          document.getElementById("drawer-estado").value = estadoActualNorm;
        }
        return;
      }
      await enviarOfertaAlComercial(id, obtenerComercialSugerido(o), "", { desdeDrawer: origen === "drawer" });
      return;
    }

    const mismoResp = o.responsable_id || usuarioActualId || null;
    const ahoraIso = new Date().toISOString();
    const historial = Array.isArray(o.historial_relevos) ? [...o.historial_relevos] : [];
    historial.push({
      fecha: ahoraIso,
      de_estado: estadoActualNorm,
      a_estado: nuevoNorm,
      de_responsable_id: mismoResp,
      a_responsable_id: mismoResp,
      nota: "",
      usuario_id: usuarioActualId || null,
    });

    try {
      await actualizarEstadoOfertaConFallback(id, {
        estado: nuevoNorm,
        responsableId: mismoResp,
        historial,
        ahoraIso,
      });
      mostrarAviso(`Oferta movida a ${ESTADOS[nuevoNorm]?.label || nuevoNorm}`, "exito");
      await cargarDatos();
      if (origen === "drawer" && ofertaActual?.id === id) {
        abrirDrawer(id);
      }
    } catch (err) {
      manejarError(err, "No se pudo actualizar el estado de la oferta");
      if (origen === "drawer" && ofertaActual) {
        document.getElementById("drawer-estado").value = estadoActualNorm;
      }
    }
  }

  async function guardarOferta() {
    if (!ofertaActual) return;
    const titulo = document.getElementById("drawer-titulo").value.trim();
    if (!titulo) return mostrarAviso("El título es obligatorio", "error");

    const trmRaw = document.getElementById("oferta-trm")?.value.trim() || "";
    const trmVal = trmRaw === "" ? null : Number(trmRaw);
    if (trmRaw !== "" && (!Number.isFinite(trmVal) || trmVal < 0)) {
      return mostrarAviso("La TRM debe ser un número mayor o igual a 0.", "error");
    }
    const prevRespId = ofertaActual.responsable_id || null;
    const nuevoRespId = document.getElementById("drawer-responsable").value || null;
    const conArchivo = tieneArchivoOferta(ofertaActual);
    let valorFinal = valorMoneda(document.getElementById("drawer-valor"));
    if (conArchivo) {
      const antesImp = valorMoneda(document.getElementById("drawer-valor-antes"));
      const conImp = valorMoneda(document.getElementById("drawer-valor-con"));
      ofertaActual.adjuntos = guardarValoresEnAdjuntos(ofertaActual.adjuntos, antesImp, conImp);
      valorFinal = antesImp || conImp || 0;
    }

    const payloadBase = {
      titulo,
      responsable_id: nuevoRespId,
      cliente_id: document.getElementById("drawer-cliente").value || null,
      empresa_id: document.getElementById("drawer-empresa").value || null,
      prioridad: document.getElementById("drawer-prioridad").value,
      fecha_limite: document.getElementById("drawer-fecha").value || null,
      plazo_ejecucion: document.getElementById("of-plazo").value.trim() || null,
      valor_estimado: valorFinal,
      descripcion: document.getElementById("drawer-descripcion").value.trim() || null,
      informe_levantamiento: document.getElementById("drawer-informe").value.trim() || null,
      subtareas: ofertaActual.subtareas || [],
      adjuntos: ofertaActual.adjuntos || [],
      updated_at: new Date().toISOString(),
    };
    const payloadConTrm = Number.isFinite(trmVal) ? { ...payloadBase, trm_oferta: trmVal } : payloadBase;

    try {
      let { error } = await window.sb.from("crm_ofertas_preventa").update(payloadConTrm).eq("id", ofertaActual.id);
      if (error && (error.code === "42703" || error.code === "PGRST204" || /trm_oferta/i.test(String(error.message || "")))) {
        const retry = await window.sb.from("crm_ofertas_preventa").update(payloadBase).eq("id", ofertaActual.id);
        error = retry.error;
      }
      if (error) throw error;

      const linkedOp = obtenerOportunidadDeOferta(ofertaActual);
      const opId = ofertaActual.oportunidad_id || linkedOp?.id || null;
      if (opId && (conArchivo || normalizarEstadoOferta(ofertaActual.estado) === "enviado_comercial")) {
        try {
          await window.sb
            .from("crm_oportunidades")
            .update({ valor_estimado: valorFinal, updated_at: new Date().toISOString() })
            .eq("id", opId);
        } catch (errSync) { /* no bloqueante */ }
      }

      if (nuevoRespId && nuevoRespId !== prevRespId && nuevoRespId !== usuarioActualId && typeof window.PCT_NOTIFICAR === "function") {
        await window.PCT_NOTIFICAR({
          tipo: "oferta",
          titulo: "Oferta Pre-venta asignada",
          mensaje: `Se te asignó la oferta "${titulo}".`,
          url: `ofertas.html?id=${encodeURIComponent(ofertaActual.id)}`,
          usuario_destino: nuevoRespId,
        });
      }

      mostrarAviso("Oferta actualizada.", "exito");
      cerrarDrawer();
      await cargarDatos();
    } catch (err) {
      manejarError(err, "No se pudo guardar la oferta");
    }
  }

  async function subirExcelOferta(file) {
    if (!ofertaActual || !file) return;
    const estadoEl = document.getElementById("oferta-excel-estado");
    const prevEl = document.getElementById("oferta-excel-preview");
    if (estadoEl) estadoEl.textContent = `Subiendo ${file.name}...`;

    try {
      let trmDetectada = null;
      let itemsCount = 0;
      let ventaTotal = 0;
      if (window.PCT?.leerLibroExcel && window.PCT?.parsearPresupuesto) {
        try {
          const libro = await window.PCT.leerLibroExcel(file);
          const parsed = window.PCT.parsearPresupuesto(libro);
          const soloItems = (parsed.items || []).filter((i) => i.tipo === "item");
          itemsCount = soloItems.length;
          ventaTotal = soloItems.reduce((s, i) => s + Number(i.cantidad || 0) * Number(i.pu_venta || 0), 0);
          trmDetectada = parsed.trm_cotizacion || null;
          if (trmDetectada) {
            const trmEl = document.getElementById("oferta-trm");
            if (trmEl && !trmEl.value) trmEl.value = trmDetectada;
          }
          if (prevEl && itemsCount > 0) {
            prevEl.textContent = `Detectados ${itemsCount} ítem(s) · Venta CD: ${formatoMoneda(ventaTotal)}${trmDetectada ? ` · TRM ${trmDetectada}` : ""}`;
          }
        } catch (errParse) {
          console.warn("No se pudo pre-analizar el Excel:", errParse);
        }
      }

      const nombreLimpio = file.name.replace(/[^\w.\-]+/g, "_");
      const storagePath = `ofertas/${ofertaActual.id}/${Date.now()}_${nombreLimpio}`;
      const { error: errUp } = await window.sb.storage.from("documentos").upload(storagePath, file, { upsert: true });
      if (errUp) throw errUp;

      const prevValores = typeof obtenerValoresOferta === "function" ? obtenerValoresOferta(ofertaActual) : { antesImpuestos: 0, conImpuestos: 0, definido: false };
      let adjActualesSync = Array.isArray(ofertaActual.adjuntos) ? [...ofertaActual.adjuntos] : [];
      const autoAntes = ventaTotal > 0 && prevValores.antesImpuestos === 0 ? Math.round(ventaTotal) : 0;
      if (autoAntes > 0) {
        adjActualesSync = guardarValoresEnAdjuntos(adjActualesSync, autoAntes, prevValores.conImpuestos || 0);
      }

      const patch = {
        archivo_cotizacion_path: storagePath,
        archivo_cotizacion_nombre: file.name,
        ...(autoAntes > 0 ? { adjuntos: adjActualesSync, valor_estimado: autoAntes } : {}),
        updated_at: new Date().toISOString(),
      };
      if (trmDetectada) patch.trm_oferta = trmDetectada;

      const { error: errDb } = await window.sb.from("crm_ofertas_preventa").update(patch).eq("id", ofertaActual.id);
      if (errDb) {
        const msg = String(errDb.message || "");
        if (errDb.code === "42703" || errDb.code === "PGRST204" || /archivo_cotizacion|trm_oferta/i.test(msg)) {
          // Fallback seguro en adjuntos JSONB si la migración SQL aún no se ejecuta
          const adjActuales = adjActualesSync.filter(
            (a) => !a.storage_path || a.tipo === "oferta_pdf" || a.tipo === "valores_oferta" || /\.pdf$/i.test(String(a.nombre || ""))
          );
          const urlPub = window.sb.storage.from("documentos").getPublicUrl(storagePath).data.publicUrl;
          adjActuales.push({ id: Date.now(), nombre: file.name, url: urlPub, storage_path: storagePath });
          const { error: errAdj } = await window.sb
            .from("crm_ofertas_preventa")
            .update({
              adjuntos: adjActuales,
              ...(autoAntes > 0 ? { valor_estimado: autoAntes } : {}),
              updated_at: new Date().toISOString(),
            })
            .eq("id", ofertaActual.id);
          if (errAdj) throw errAdj;
          ofertaActual.adjuntos = adjActuales;
          if (autoAntes > 0) ofertaActual.valor_estimado = autoAntes;
          renderAdjuntos();
        } else {
          throw errDb;
        }
      } else {
        ofertaActual.archivo_cotizacion_path = storagePath;
        ofertaActual.archivo_cotizacion_nombre = file.name;
        if (autoAntes > 0) {
          ofertaActual.adjuntos = adjActualesSync;
          ofertaActual.valor_estimado = autoAntes;
        }
        if (trmDetectada) ofertaActual.trm_oferta = trmDetectada;
      }

      pintarBloqueExcelOferta(ofertaActual);
      pintarCamposValorOferta(ofertaActual);
      pintarBannerCambioCliente(ofertaActual);
    pintarBannerEnvioComercial(ofertaActual);
      if (prevEl && itemsCount > 0) {
        prevEl.textContent = `Detectados ${itemsCount} ítem(s) · Venta CD: ${formatoMoneda(ventaTotal)}${trmDetectada ? ` · TRM ${trmDetectada}` : ""}`;
      }
      mostrarAviso("Archivo Excel adjuntado a la oferta.", "exito");
      await cargarDatos();
    } catch (err) {
      manejarError(err, "No se pudo subir el Excel de cotización");
      pintarBloqueExcelOferta(ofertaActual);
    }
  }

  async function descargarExcelOferta(ofertaObj = ofertaActual) {
    if (!ofertaObj) return;
    const { path, nombre } = obtenerExcelDeOferta(ofertaObj);
    if (!path) return;
    try {
      const { data, error } = await window.sb.storage.from("documentos").createSignedUrl(path, 120);
      if (!error && data?.signedUrl) {
        window.open(data.signedUrl, "_blank", "noopener");
        return;
      }
      const { data: blob, error: errDl } = await window.sb.storage.from("documentos").download(path);
      if (errDl) throw errDl;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = nombre || "Cotizacion.xlsx";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      manejarError(err, "No se pudo descargar el archivo Excel");
    }
  }

  async function subirPdfOferta(file) {
    if (!ofertaActual || !file) return;
    const esPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
    if (!esPdf) {
      mostrarAviso("Selecciona un archivo en formato PDF (.pdf).", "error");
      return;
    }
    const estadoEl = document.getElementById("oferta-pdf-estado");
    if (estadoEl) estadoEl.textContent = `Subiendo ${file.name}...`;

    try {
      const nombreLimpio = file.name.replace(/[^\w.\-]+/g, "_");
      const storagePath = `ofertas/${ofertaActual.id}/${Date.now()}_${nombreLimpio}`;
      const { error: errUp } = await window.sb.storage
        .from("documentos")
        .upload(storagePath, file, { upsert: true, contentType: "application/pdf" });
      if (errUp) throw errUp;

      const adjActuales = Array.isArray(ofertaActual.adjuntos)
        ? ofertaActual.adjuntos.filter((a) => a && a.tipo !== "oferta_pdf" && !/\.pdf$/i.test(String(a.nombre || "")))
        : [];
      adjActuales.push({
        id: Date.now(),
        tipo: "oferta_pdf",
        nombre: file.name,
        storage_path: storagePath,
        uploaded_at: new Date().toISOString(),
      });

      const { error: errDb } = await window.sb
        .from("crm_ofertas_preventa")
        .update({ adjuntos: adjActuales, updated_at: new Date().toISOString() })
        .eq("id", ofertaActual.id);
      if (errDb) throw errDb;

      ofertaActual.adjuntos = adjActuales;
      pintarBloquePdfOferta(ofertaActual);
      pintarCamposValorOferta(ofertaActual);
      pintarBannerCambioCliente(ofertaActual);
    pintarBannerEnvioComercial(ofertaActual);
      renderAdjuntos();
      mostrarAviso("PDF de oferta cargado.", "exito");
      await cargarDatos();
    } catch (err) {
      manejarError(err, "No se pudo subir el PDF de la oferta");
      pintarBloquePdfOferta(ofertaActual);
    }
  }

  async function eliminarExcelOferta() {
    if (!ofertaActual || !puedeEditarOfertas) return;
    const { path, nombre } = obtenerExcelDeOferta(ofertaActual);
    if (!path) return;
    if (!confirm(`¿Eliminar el archivo Excel "${nombre}" de esta oferta?`)) return;
    try {
      if (typeof eliminarArchivoStorageSeguro === "function") await eliminarArchivoStorageSeguro(path, "documentos");
      const adjActuales = Array.isArray(ofertaActual.adjuntos)
        ? ofertaActual.adjuntos.filter((a) => !a || a.storage_path !== path)
        : [];
      const { error } = await window.sb
        .from("crm_ofertas_preventa")
        .update({
          archivo_cotizacion_path: null,
          archivo_cotizacion_nombre: null,
          adjuntos: adjActuales,
          updated_at: new Date().toISOString(),
        })
        .eq("id", ofertaActual.id);
      if (error) throw error;
      ofertaActual.archivo_cotizacion_path = null;
      ofertaActual.archivo_cotizacion_nombre = null;
      ofertaActual.adjuntos = adjActuales;
      pintarBloqueExcelOferta(ofertaActual);
      pintarCamposValorOferta(ofertaActual);
      pintarBannerEnvioComercial(ofertaActual);
      renderAdjuntos();
      mostrarAviso("Archivo Excel eliminado.", "info");
      await cargarDatos();
    } catch (err) {
      manejarError(err, "No se pudo eliminar el Excel");
    }
  }

  async function eliminarPdfOferta() {
    if (!ofertaActual || !puedeEditarOfertas) return;
    const { path, nombre } = typeof obtenerPdfDeOferta === "function" ? obtenerPdfDeOferta(ofertaActual) : { path: null, nombre: null };
    if (!path) return;
    if (!confirm(`¿Eliminar el PDF "${nombre}" de esta oferta?`)) return;
    try {
      if (typeof eliminarArchivoStorageSeguro === "function") await eliminarArchivoStorageSeguro(path, "documentos");
      const adjActuales = Array.isArray(ofertaActual.adjuntos)
        ? ofertaActual.adjuntos.filter((a) => a && a.storage_path !== path && a.tipo !== "oferta_pdf")
        : [];
      const { error } = await window.sb
        .from("crm_ofertas_preventa")
        .update({ adjuntos: adjActuales, updated_at: new Date().toISOString() })
        .eq("id", ofertaActual.id);
      if (error) throw error;
      ofertaActual.adjuntos = adjActuales;
      pintarBloquePdfOferta(ofertaActual);
      pintarCamposValorOferta(ofertaActual);
      pintarBannerEnvioComercial(ofertaActual);
      mostrarAviso("PDF eliminado.", "info");
      await cargarDatos();
    } catch (err) {
      manejarError(err, "No se pudo eliminar el PDF");
    }
  }

  async function descargarArchivoStorageOferta(path, nombre = "archivo") {
    if (!path) return;
    try {
      const { data, error } = await window.sb.storage.from("documentos").createSignedUrl(path, 120);
      if (!error && data?.signedUrl) {
        window.open(data.signedUrl, "_blank", "noopener");
        return;
      }
      const { data: blob, error: errDl } = await window.sb.storage.from("documentos").download(path);
      if (errDl) throw errDl;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = nombre;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      manejarError(err, "No se pudo abrir el archivo");
    }
  }

  async function subirArchivosMultiplesOferta(files, tipoAdjunto = "adjunto_archivo") {
    if (!ofertaActual || !files?.length || !puedeEditarOfertas) return;
    const carpeta = tipoAdjunto === "doc_cierre" ? "cierre" : "adjuntos";
    const adjActuales = Array.isArray(ofertaActual.adjuntos) ? [...ofertaActual.adjuntos] : [];
    let subidos = 0;
    try {
      for (const file of files) {
        const cleanName = file.name.replace(/[^\w.\-]+/g, "_");
        const storagePath = `ofertas/${ofertaActual.id}/${carpeta}/${Date.now()}_${cleanName}`;
        const { error: errUp } = await window.sb.storage.from("documentos").upload(storagePath, file, { upsert: true });
        if (errUp) continue;
        adjActuales.push({
          id: Date.now() + Math.floor(Math.random() * 1000),
          tipo: tipoAdjunto,
          nombre: file.name,
          storage_path: storagePath,
          subido_por: usuarioActualId || null,
          subido_por_nombre: profile?.nombre_completo || "",
          uploaded_at: new Date().toISOString(),
        });
        subidos++;
      }
      if (!subidos) return mostrarAviso("No se pudieron subir los archivos.", "error");
      const { error: errDb } = await window.sb
        .from("crm_ofertas_preventa")
        .update({ adjuntos: adjActuales, updated_at: new Date().toISOString() })
        .eq("id", ofertaActual.id);
      if (errDb) throw errDb;
      ofertaActual.adjuntos = adjActuales;
      renderAdjuntos();
      renderDocsCierreOferta();
      mostrarAviso(`${subidos} archivo(s) cargado(s).`, "exito");
      await cargarDatos();
    } catch (err) {
      manejarError(err, "No se pudieron guardar los archivos");
    }
  }

  async function descargarPdfOferta(ofertaObj = ofertaActual) {
    if (!ofertaObj) return;
    const { path, nombre } = typeof obtenerPdfDeOferta === "function" ? obtenerPdfDeOferta(ofertaObj) : { path: null, nombre: null };
    if (!path) return;
    try {
      const { data: blob, error } = await window.sb.storage.from("documentos").download(path);
      if (error) throw error;
      const pdfBlob = new Blob([blob], { type: "application/pdf" });
      const url = URL.createObjectURL(pdfBlob);
      const a = document.createElement("a");
      a.href = url;
      a.download = nombre || "Oferta.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      manejarError(err, "No se pudo descargar el PDF");
    }
  }

  function mostrarPreviewPuente(parsed, archivoNombre) {
    const prevEl = document.getElementById("puente-excel-preview");
    if (!prevEl) return;
    if (!parsed || !Array.isArray(parsed.items)) {
      prevEl.classList.add("hidden");
      prevEl.innerHTML = "";
      return;
    }
    const soloItems = parsed.items.filter((i) => i.tipo === "item");
    const caps = parsed.items.length - soloItems.length;
    const totalVenta = soloItems.reduce((s, i) => s + Number(i.cantidad || 0) * Number(i.pu_venta || 0), 0);
    const totalCosto = soloItems.reduce((s, i) => s + Number(i.cantidad || 0) * Number(i.cu_material || 0), 0);
    const conCosto = soloItems.filter((i) => Number(i.cu_material || 0) > 0).length;
    if (parsed.trm_cotizacion) {
      const trmInp = document.getElementById("puente-trm");
      if (trmInp) trmInp.value = parsed.trm_cotizacion;
    }
    if (totalVenta > 0) {
      establecerValorMoneda(document.getElementById("puente-valor"), totalVenta);
    }
    if (parsed.inicio?.proyecto?.tipo_contrato) {
      const tcSel = document.getElementById("puente-tipo-contrato");
      if (tcSel) tcSel.value = parsed.inicio.proyecto.tipo_contrato;
    }
    prevEl.classList.remove("hidden");
    prevEl.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="font-bold text-indigo-950">📄 ${escapeHtml(archivoNombre || "Excel cargado")}</span>
        <span class="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">${soloItems.length} ítem(s) · ${caps} cap.</span>
      </div>
      <div class="mt-1.5 grid grid-cols-3 gap-2 text-[11px]">
        <div><span class="text-gray-500">Venta (CD):</span> <strong class="text-gray-900">${formatoMoneda(totalVenta)}</strong></div>
        <div><span class="text-gray-500">Costos (${conCosto}):</span> <strong class="text-gray-900">${formatoMoneda(totalCosto)}</strong></div>
        <div><span class="text-gray-500">TRM:</span> <strong class="text-indigo-700">${parsed.trm_cotizacion ? formatoMoneda(parsed.trm_cotizacion) : "No detectada"}</strong></div>
      </div>`;
  }

  async function parsearExcelFilePuente(file) {
    if (!file || !window.PCT?.leerLibroExcel || !window.PCT?.parsearPresupuesto) return null;
    const libro = await window.PCT.leerLibroExcel(file);
    const inicio = window.PCT.parsearInicio?.(libro) || window.PCT.parsearEncabezadoCotizacion?.(libro) || null;
    const pres = window.PCT.parsearPresupuesto(libro);
    return { ...pres, inicio, archivoNombre: file.name };
  }

  async function abrirModalPuenteOferta() {
    if (!ofertaActual) return;
    const proyExistente = obtenerProyectoIdDeOferta(ofertaActual);
    if (proyExistente) {
      mostrarAviso("Esta oferta ya fue convertida en proyecto.", "info");
      return;
    }
    if (!puedeEnviarAProyecto || obtenerOportunidadDeOferta(ofertaActual)?.etapa !== "ganada") {
      mostrarAviso("Solo el área comercial puede enviar a Proyecto cuando la oportunidad está en Cerrado Ganado.", "error");
      return;
    }
    puenteExcelData = null;
    puenteArchivoFile = null;
    document.getElementById("puente-excel").value = "";
    document.getElementById("puente-docs").value = "";
    document.getElementById("puente-docs-lista").textContent = "";
    document.getElementById("puente-excel-preview").classList.add("hidden");

    document.getElementById("puente-nombre").value = document.getElementById("drawer-titulo").value.trim() || ofertaActual.titulo || "";
    document.getElementById("puente-cliente").value = document.getElementById("drawer-cliente").value || ofertaActual.cliente_id || "";
    document.getElementById("puente-empresa").value = document.getElementById("drawer-empresa").value || ofertaActual.empresa_id || "";
    const valorActual = valorMoneda(document.getElementById("drawer-valor")) || Number(ofertaActual.valor_estimado || 0);
    establecerValorMoneda(document.getElementById("puente-valor"), valorActual);
    document.getElementById("puente-tipo-contrato").value = "aiu";
    document.getElementById("puente-categoria").value = "Instalación / Proyecto";

    const docsCierreExistentes = typeof obtenerDocsCierreDeOferta === "function" ? obtenerDocsCierreDeOferta(ofertaActual) : [];
    const listaEl = document.getElementById("puente-docs-lista");
    if (listaEl && docsCierreExistentes.length) {
      listaEl.textContent = `Incluye ${docsCierreExistentes.length} documento(s) de cierre ya cargados: ${docsCierreExistentes.map((d) => d.nombre).join(", ")}`;
    }

    const banner = document.getElementById("puente-oferta-banner");
    const { path, nombre } = obtenerExcelDeOferta(ofertaActual);
    if (path && banner) {
      banner.classList.remove("hidden");
      banner.textContent = `⏳ Descargando cotización adjunta de Pre-venta (${nombre})...`;
    } else if (banner) {
      banner.classList.add("hidden");
    }

    document.getElementById("modal-puente-proyecto")?.classList.remove("hidden");

    if (path) {
      try {
        const { data: blob, error } = await window.sb.storage.from("documentos").download(path);
        if (error || !blob) throw error || new Error("No se pudo descargar");
        const archivo = new File([blob], nombre || "Cotizacion.xlsx", {
          type: blob.type || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        });
        puenteArchivoFile = archivo;
        puenteExcelData = await parsearExcelFilePuente(archivo);
        if (banner) {
          banner.innerHTML = `✅ <strong>Excel de Pre-venta cargado automáticamente:</strong> ${escapeHtml(nombre)}. Puedes reemplazarlo abajo si tienes una versión final.`;
        }
        mostrarPreviewPuente(puenteExcelData, nombre);
      } catch (err) {
        if (banner) {
          banner.textContent = `ℹ️ Esta oferta tiene "${nombre}" adjunto, pero no se pudo descargar automáticamente. Puedes cargarlo abajo.`;
        }
      }
    }
  }

  function cerrarModalPuenteOferta() {
    document.getElementById("modal-puente-proyecto")?.classList.add("hidden");
    puenteExcelData = null;
    puenteArchivoFile = null;
  }

  async function ejecutarPuenteOferta(e) {
    e.preventDefault();
    if (!ofertaActual) return;
    const nombre = document.getElementById("puente-nombre").value.trim();
    if (!nombre) return mostrarAviso("Escribe el nombre del proyecto.", "error");

    const btn = document.getElementById("btn-puente-submit");
    const textoOrig = btn ? btn.innerHTML : "";
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Creando proyecto...";
    }

    try {
      const clienteId = document.getElementById("puente-cliente").value || null;
      const empresaId = document.getElementById("puente-empresa").value || null;
      const valorBase = valorMoneda(document.getElementById("puente-valor"));
      const tipoContrato = document.getElementById("puente-tipo-contrato").value || "aiu";
      const categoria = document.getElementById("puente-categoria").value || "Instalación / Proyecto";
      const hoyLocal = typeof fechaLocalISO === "function" ? fechaLocalISO() : new Date().toISOString().slice(0, 10);

      let proyectoId = null;
      let yaExistia = false;

      // 1. Crear proyecto (intentar RPC si tiene oportunidad_id)
      if (ofertaActual.oportunidad_id && typeof window.sb?.rpc === "function") {
        try {
          const { data: rpcRes, error: rpcErr } = await window.sb.rpc("rpc_convertir_oportunidad_a_proyecto", {
            p_oportunidad_id: ofertaActual.oportunidad_id,
            p_nombre: nombre,
            p_codigo: null,
          });
          if (!rpcErr && rpcRes?.proyecto_id) {
            proyectoId = rpcRes.proyecto_id;
            yaExistia = rpcRes.ya_existia === true;
          }
        } catch (errRpc) { /* fallback a insert directo */ }
      }

      if (yaExistia && proyectoId) {
        cerrarModalPuenteOferta();
        cerrarDrawer();
        await cargarDatos();
        mostrarAviso("Esta oportunidad ya había sido convertida en proyecto. Abriendo proyecto existente...", "info");
        if (window.PCT?.modal) {
          window.PCT.modal({
            titulo: "Proyecto ya existente",
            html: `<p class="text-sm text-gray-700">Esta oportunidad ya había sido convertida previamente en un proyecto operativo. No se modificó ni se duplicó su presupuesto.</p>`,
            botones: [
              { texto: "Cerrar" },
              {
                texto: "Abrir Proyecto →",
                clase: window.PCT.BTN_PRIMARIO,
                onClick: () => {
                  window.location.href = `proyecto-detalle.html?id=${proyectoId}`;
                },
              },
            ],
          });
        } else {
          window.location.href = `proyecto-detalle.html?id=${proyectoId}`;
        }
        return;
      }

      const extraInicio = puenteExcelData?.inicio?.proyecto || {};
      const linkedOp = obtenerOportunidadDeOferta(ofertaActual);
      const comercialRespId = linkedOp?.responsable_id || ofertaActual.comercial_destino_id || linkedOp?.creado_por || ofertaActual.creado_por || null;
      const comercialRespNombre =
        (comercialRespId && perfiles.find((p) => p.id === comercialRespId)?.nombre_completo) || null;
      const fechaCotizacionAuto =
        extraInicio.fecha_cotizacion ||
        (ofertaActual.enviado_comercial_at || ofertaActual.created_at || "").slice(0, 10) ||
        null;
      const datosProyecto = {
        nombre,
        cliente_id: clienteId,
        empresa_id: empresaId,
        ciudad: extraInicio.ciudad || null,
        fecha_cotizacion: fechaCotizacionAuto,
        comercial_responsable: comercialRespNombre,
        valor_antes_impuestos: valorBase,
        tipo_contrato: tipoContrato,
        tipo_proyecto: [categoria],
        estado: "sin_iniciar",
        fecha_inicio: hoyLocal,
        fecha_fin_estimada: ofertaActual.fecha_limite || null,
        created_by: usuarioActualId || null,
      };
      if (tipoContrato === "aiu") {
        if (extraInicio.administracion_porcentaje !== undefined) datosProyecto.administracion_porcentaje = extraInicio.administracion_porcentaje;
        if (extraInicio.imprevistos_porcentaje !== undefined) datosProyecto.imprevistos_porcentaje = extraInicio.imprevistos_porcentaje;
        if (extraInicio.utilidad_porcentaje !== undefined) datosProyecto.utilidad_porcentaje = extraInicio.utilidad_porcentaje;
      }
      if (extraInicio.iva_porcentaje !== undefined) datosProyecto.iva_porcentaje = extraInicio.iva_porcentaje;
      if (extraInicio.anticipo_porcentaje !== undefined) datosProyecto.anticipo_porcentaje = extraInicio.anticipo_porcentaje;
      if (extraInicio.numero_cotizacion) datosProyecto.numero_cotizacion = extraInicio.numero_cotizacion;

      if (!proyectoId) {
        const { data: nuevoProy, error: errProy } = await window.sb
          .from("proyectos")
          .insert(datosProyecto)
          .select()
          .single();
        if (errProy) throw errProy;
        proyectoId = nuevoProy.id;
      } else {
        const { error: errUpd } = await window.sb.from("proyectos").update(datosProyecto).eq("id", proyectoId);
        if (errUpd) {
          const esColumnaFaltante =
            errUpd.code === "42703" ||
            errUpd.code === "PGRST204" ||
            /column|schema cache/i.test(String(errUpd.message || ""));
          if (esColumnaFaltante) {
            console.warn("Algunas columnas opcionales del proyecto aún no están migradas:", errUpd);
          } else {
            console.warn("No se pudieron actualizar todos los datos iniciales del proyecto:", errUpd);
            mostrarAviso("El proyecto se creó, pero no se pudieron guardar todos los datos iniciales.", "info");
          }
        }
      }

      // 2. Vincular proyecto y marcar oferta como ganada
      try {
        await window.sb
          .from("crm_ofertas_preventa")
          .update({ proyecto_id: proyectoId, estado: "ganada", updated_at: new Date().toISOString() })
          .eq("id", ofertaActual.id);
      } catch (eOfProy) {
        try {
          await window.sb.from("crm_ofertas_preventa").update({ proyecto_id: proyectoId }).eq("id", ofertaActual.id);
        } catch (eFallback) { /* silencioso */ }
      }

      if (ofertaActual.oportunidad_id) {
        try {
          await window.sb
            .from("crm_oportunidades")
            .update({
              proyecto_id: proyectoId,
              etapa: "ganada",
              probabilidad: 100,
              updated_at: new Date().toISOString(),
            })
            .eq("id", ofertaActual.oportunidad_id);
        } catch (eOp) { /* no bloqueante */ }
      }

      // 3. Importar Cotización + Presupuesto de costos en 1 solo paso
      let itemsImportados = 0;
      if (puenteExcelData?.items?.length && window.PCT?.insertarItems) {
        itemsImportados = await window.PCT.insertarItems(proyectoId, puenteExcelData.items, 0);
      }

      // 4. Subir documentos de cierre + Excel cotización a Storage y tabla documentos
      const docsInput = document.getElementById("puente-docs");
      const docsCat = document.getElementById("puente-docs-categoria")?.value || "orden_compra";
      const archivosSubir = [...(docsInput?.files || [])].map((f) => ({ file: f, categoria: docsCat }));
      if (puenteArchivoFile) {
        archivosSubir.push({ file: puenteArchivoFile, categoria: "cotizacion" });
      }
      for (const { file, categoria: cat } of archivosSubir) {
        try {
          const ruta = `${proyectoId}/cierre/${Date.now()}_${file.name.replace(/[^\w.\-]+/g, "_")}`;
          const { error: errUp } = await window.sb.storage.from("documentos").upload(ruta, file, { upsert: true });
          if (errUp) continue;
          const url = window.sb.storage.from("documentos").getPublicUrl(ruta).data.publicUrl;
          await window.sb.from("documentos").insert({
            proyecto_id: proyectoId,
            categoria: cat,
            nombre_archivo: file.name,
            url,
            subido_por: usuarioActualId || null,
          });
        } catch (errDoc) {
          console.warn("No se pudo adjuntar documento de cierre:", errDoc);
        }
      }

      const docsCierrePrevios = typeof obtenerDocsCierreDeOferta === "function" ? obtenerDocsCierreDeOferta(ofertaActual) : [];
      for (const docC of docsCierrePrevios) {
        try {
          const urlDoc = window.sb.storage.from("documentos").getPublicUrl(docC.storage_path).data.publicUrl;
          await window.sb.from("documentos").insert({
            proyecto_id: proyectoId,
            categoria: "otro",
            nombre_archivo: docC.nombre || "Documento de cierre",
            url: urlDoc,
            subido_por: docC.subido_por || usuarioActualId || null,
          });
        } catch (eDocPrev) { /* no bloqueante */ }
      }

      // 5. Notificación a Director de Proyectos, Directivos y Pre-venta
      if (typeof window.PCT_NOTIFICAR === "function") {
        await window.PCT_NOTIFICAR({
          tipo: "nuevo_proyecto",
          titulo: `Nuevo proyecto creado: ${nombre}`,
          mensaje: `Enviado desde Ofertas Pre-venta${itemsImportados ? ` con ${itemsImportados} filas importadas` : ""}. Pendiente asignación de coordinador.`,
          url: `proyecto-detalle.html?id=${proyectoId}`,
          rol_destino: ["director_proyectos", "super_usuario", "directivo"],
          proyecto_id: proyectoId,
        });
        if (ofertaActual.responsable_id && ofertaActual.responsable_id !== usuarioActualId) {
          await window.PCT_NOTIFICAR({
            tipo: "nuevo_proyecto",
            titulo: `Proyecto creado desde tu oferta: ${nombre}`,
            mensaje: `La oferta ganada se convirtió en proyecto operativo.`,
            url: `proyecto-detalle.html?id=${proyectoId}`,
            usuario_destino: ofertaActual.responsable_id,
            proyecto_id: proyectoId,
          });
        }
      }

      cerrarModalPuenteOferta();
      cerrarDrawer();
      await cargarDatos();
      mostrarAviso(`¡Proyecto "${nombre}" creado con éxito!`, "exito");
      if (window.PCT?.modal) {
        window.PCT.modal({
          titulo: "¡Proyecto creado en 1 paso!",
          html: `<p class="text-sm text-gray-700">El proyecto <strong>${escapeHtml(nombre)}</strong> ya está listo${itemsImportados ? ` con <strong>${itemsImportados}</strong> renglones de Cotización y Costos cargados` : ""}.</p>`,
          botones: [
            { texto: "Quedarme en Ofertas" },
            {
              texto: "Abrir Proyecto →",
              clase: window.PCT.BTN_PRIMARIO,
              onClick: () => {
                window.location.href = `proyecto-detalle.html?id=${proyectoId}`;
              },
            },
          ],
        });
      }
    } catch (err) {
      manejarError(err, "No se pudo crear el proyecto desde la oferta");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = textoOrig;
      }
    }
  }

  async function eliminarOferta() {
    if (!ofertaActual) return;
    if (!confirm(`¿Eliminar definitivamente la oferta "${ofertaActual.titulo}"?`)) return;
    const { error } = await window.sb.from("crm_ofertas_preventa").delete().eq("id", ofertaActual.id);
    if (error) return manejarError(error, "No se pudo eliminar la oferta");
    mostrarAviso("Oferta eliminada.", "info");
    cerrarDrawer();
    await cargarDatos();
  }

  async function duplicarOferta(id) {
    const o = ofertas.find((x) => x.id === id);
    if (!o) return;
    try {
      const respId = o.responsable_id || usuarioActualId || null;
      const { error } = await window.sb.from("crm_ofertas_preventa").insert({
        titulo: `${o.titulo} (Copia)`,
        cliente_id: o.cliente_id || null,
        empresa_id: o.empresa_id || null,
        responsable_id: respId,
        estado: "levantamiento",
        prioridad: o.prioridad || "media",
        valor_estimado: Number(o.valor_estimado || 0),
        fecha_limite: o.fecha_limite || null,
        plazo_ejecucion: o.plazo_ejecucion || null,
        descripcion: o.descripcion || null,
        informe_levantamiento: o.informe_levantamiento || null,
        subtareas: Array.isArray(o.subtareas) ? JSON.parse(JSON.stringify(o.subtareas)) : [],
        adjuntos: Array.isArray(o.adjuntos) ? JSON.parse(JSON.stringify(o.adjuntos)) : [],
        historial_relevos: [
          {
            fecha: new Date().toISOString(),
            de_estado: null,
            a_estado: "levantamiento",
            de_responsable_id: null,
            a_responsable_id: respId,
            nota: `Duplicada desde "${o.titulo}"`,
            usuario_id: usuarioActualId || null,
          },
        ],
        creado_por: usuarioActualId || null,
      });
      if (error) throw error;
      mostrarAviso("Oferta duplicada en Levantamiento.", "exito");
      await cargarDatos();
    } catch (err) {
      manejarError(err, "No se pudo duplicar la oferta");
    }
  }

  async function registrarSeguimiento(id) {
    const o = ofertas.find((x) => x.id === id);
    if (!o) return;
    const nota = prompt(`Nota de seguimiento para "${o.titulo}":`);
    if (nota === null) return;
    const notaLimpia = nota.trim();
    if (!notaLimpia) return;

    const historial = Array.isArray(o.historial_relevos) ? [...o.historial_relevos] : [];
    historial.push({
      fecha: new Date().toISOString(),
      de_estado: o.estado,
      a_estado: o.estado,
      de_responsable_id: o.responsable_id || null,
      a_responsable_id: o.responsable_id || null,
      nota: notaLimpia,
      usuario_id: usuarioActualId || null,
    });

    try {
      const { error } = await window.sb
        .from("crm_ofertas_preventa")
        .update({
          historial_relevos: historial,
          updated_at: new Date().toISOString(),
        })
        .eq("id", id);
      if (error) throw error;
      mostrarAviso("Seguimiento registrado.", "exito");
      await cargarDatos();
    } catch (err) {
      manejarError(err, "No se pudo registrar el seguimiento");
    }
  }

  function bindEventos() {
    activarCamposMoneda();

    const btnTablero = document.getElementById("btn-vista-tablero");
    const btnLista = document.getElementById("btn-vista-lista");
    const btnGanadas = document.getElementById("btn-vista-ganadas");
    const activarTabVista = (vista) => {
      vistaActual = vista;
      localStorage.setItem("pctronic_ofertas_vista", vista);
      const clsAct = "flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold bg-primary text-white transition-colors";
      const clsInact = "flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold text-gray-600 hover:text-gray-900 transition-colors";
      if (btnTablero) btnTablero.className = vista === "tablero" ? clsAct : clsInact;
      if (btnLista) btnLista.className = vista === "lista" ? clsAct : clsInact;
      if (btnGanadas) btnGanadas.className = vista === "ganadas" ? clsAct : clsInact;
      render();
    };
    if (["tablero", "lista", "ganadas"].includes(vistaActual)) activarTabVista(vistaActual);
    btnTablero?.addEventListener("click", () => activarTabVista("tablero"));
    btnLista?.addEventListener("click", () => activarTabVista("lista"));
    btnGanadas?.addEventListener("click", () => activarTabVista("ganadas"));

    document.getElementById("filtro-busqueda")?.addEventListener("input", render);
    document.getElementById("filtro-prioridad")?.addEventListener("change", render);
    document.getElementById("filtro-responsable")?.addEventListener("change", render);

    // Drag & drop Kanban
    const vistaTablero = document.getElementById("vista-tablero");
    vistaTablero?.addEventListener("dragstart", (e) => {
      const card = e.target.closest(".card-oferta");
      if (!card) return;
      arrastrandoId = card.dataset.id;
      e.dataTransfer.setData("text/plain", arrastrandoId);
      card.classList.add("opacity-50");
    });
    vistaTablero?.addEventListener("dragend", (e) => {
      e.target.closest(".card-oferta")?.classList.remove("opacity-50");
      arrastrandoId = null;
      document.querySelectorAll(".kanban-col").forEach((c) => c.classList.remove("ring-2", "ring-primary"));
    });
    vistaTablero?.addEventListener("dragover", (e) => {
      const col = e.target.closest(".kanban-col");
      if (col) {
        e.preventDefault();
        col.classList.add("ring-2", "ring-primary");
      }
    });
    vistaTablero?.addEventListener("dragleave", (e) => {
      const col = e.target.closest(".kanban-col");
      if (col && !col.contains(e.relatedTarget)) col.classList.remove("ring-2", "ring-primary");
    });
    vistaTablero?.addEventListener("drop", (e) => {
      const col = e.target.closest(".kanban-col");
      if (!col || !puedeEditarOfertas) return;
      e.preventDefault();
      col.classList.remove("ring-2", "ring-primary");
      const id = e.dataTransfer.getData("text/plain") || arrastrandoId;
      const nuevoEstado = col.dataset.estado;
      if (id && nuevoEstado) cambiarEstadoOferta(id, nuevoEstado, "kanban");
    });

    // Acciones rápidas en tarjetas Kanban
    vistaTablero?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-action][data-oferta-id]");
      if (!btn) return;
      e.stopPropagation();
      const { action, ofertaId } = btn.dataset;
      if (action === "duplicar") duplicarOferta(ofertaId);
      else if (action === "seguimiento") registrarSeguimiento(ofertaId);
      else if (action === "finalizar") cambiarEstadoOferta(ofertaId, "finalizado", "kanban");
      else if (action === "enviar-comercial") {
        const of = ofertas.find((x) => x.id === ofertaId);
        if (of) enviarOfertaAlComercial(ofertaId, obtenerComercialSugerido(of), "", { desdeDrawer: false });
      }
      else if (action === "ver-pdf") {
        const of = ofertas.find((x) => x.id === ofertaId);
        const pdf = of && typeof obtenerPdfDeOferta === "function" ? obtenerPdfDeOferta(of) : null;
        if (pdf?.path && typeof abrirVisorPdfStorage === "function") abrirVisorPdfStorage(pdf);
      }
      else if (action === "descargar-excel") {
        const of = ofertas.find((x) => x.id === ofertaId);
        if (of) descargarExcelOferta(of);
      }
    });

    // Abrir drawer al hacer clic en tarjeta o fila
    document.addEventListener("click", (e) => {
      const card = e.target.closest("[data-id]");
      if (card && !e.target.closest("button") && !e.target.closest("a") && !e.target.closest("#drawer-panel")) {
        abrirDrawer(card.dataset.id);
      }
    });

    document.getElementById("btn-drawer-cerrar")?.addEventListener("click", cerrarDrawer);
    document.getElementById("btn-drawer-cancelar")?.addEventListener("click", cerrarDrawer);
    document.getElementById("drawer-backdrop")?.addEventListener("click", cerrarDrawer);
    document.getElementById("btn-drawer-guardar")?.addEventListener("click", guardarOferta);
    document.getElementById("btn-drawer-eliminar")?.addEventListener("click", eliminarOferta);
    document.getElementById("btn-oferta-enviar-proyecto")?.addEventListener("click", abrirModalPuenteOferta);
    document.getElementById("btn-oferta-excel-descargar")?.addEventListener("click", () => descargarExcelOferta(ofertaActual));
    document.getElementById("btn-oferta-excel-eliminar")?.addEventListener("click", eliminarExcelOferta);
    document.getElementById("btn-enviar-comercial")?.addEventListener("click", async () => {
      if (!ofertaActual) return;
      const btn = document.getElementById("btn-enviar-comercial");
      const comercialId = document.getElementById("drawer-comercial-destino")?.value || obtenerComercialSugerido(ofertaActual) || null;
      if (btn) btn.disabled = true;
      try {
        await enviarOfertaAlComercial(ofertaActual.id, comercialId, "", { desdeDrawer: true });
      } finally {
        if (btn) btn.disabled = false;
      }
    });
    document.getElementById("oferta-excel-input")?.addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (file) subirExcelOferta(file);
    });
    document.getElementById("oferta-pdf-input")?.addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (file) subirPdfOferta(file);
    });
    document.getElementById("btn-oferta-pdf-ver")?.addEventListener("click", () => {
      const pdf = typeof obtenerPdfDeOferta === "function" ? obtenerPdfDeOferta(ofertaActual) : null;
      if (pdf?.path && typeof abrirVisorPdfStorage === "function") abrirVisorPdfStorage(pdf);
    });
    document.getElementById("btn-oferta-pdf-descargar")?.addEventListener("click", () => descargarPdfOferta(ofertaActual));
    document.getElementById("btn-oferta-pdf-eliminar")?.addEventListener("click", eliminarPdfOferta);
    document.getElementById("btn-calcular-iva-oferta")?.addEventListener("click", async () => {
      const params = typeof window.PCT_OBTENER_PARAMETROS === "function" ? await window.PCT_OBTENER_PARAMETROS() : { iva_pct: 19 };
      const antes = valorMoneda(document.getElementById("drawer-valor-antes"));
      if (antes <= 0) return mostrarAviso("Ingresa primero el valor antes de impuestos.", "info");
      const conIva = Math.round(antes * (1 + Number(params.iva_pct ?? 19) / 100));
      establecerValorMoneda(document.getElementById("drawer-valor-con"), conIva);
    });

    // Modal Puente de Cierre Ganado -> Nuevo Proyecto
    document.getElementById("btn-puente-cerrar")?.addEventListener("click", cerrarModalPuenteOferta);
    document.getElementById("btn-puente-cancelar")?.addEventListener("click", cerrarModalPuenteOferta);
    document.getElementById("form-puente-proyecto")?.addEventListener("submit", ejecutarPuenteOferta);
    document.getElementById("puente-excel")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        puenteArchivoFile = file;
        puenteExcelData = await parsearExcelFilePuente(file);
        mostrarPreviewPuente(puenteExcelData, file.name);
      } catch (err) {
        puenteExcelData = null;
        puenteArchivoFile = null;
        mostrarAviso(err.message || "No se pudo leer el archivo Excel", "error");
      }
    });
    document.getElementById("puente-docs")?.addEventListener("change", (e) => {
      const files = [...(e.target.files || [])];
      const listaEl = document.getElementById("puente-docs-lista");
      if (listaEl) {
        listaEl.textContent = files.length
          ? `${files.length} archivo(s) seleccionado(s): ${files.map((f) => f.name).join(", ")}`
          : "";
      }
    });

    document.getElementById("drawer-estado")?.addEventListener("change", (e) => {
      if (ofertaActual && e.target.value !== normalizarEstadoOferta(ofertaActual.estado)) {
        cambiarEstadoOferta(ofertaActual.id, e.target.value, "drawer");
      }
    });

    // Subtareas
    document.getElementById("btn-agregar-subtarea")?.addEventListener("click", () => {
      if (!ofertaActual) return;
      const inp = document.getElementById("nueva-subtarea-txt");
      const txt = inp.value.trim();
      if (!txt) return;
      ofertaActual.subtareas = Array.isArray(ofertaActual.subtareas) ? ofertaActual.subtareas : [];
      ofertaActual.subtareas.push({ id: Date.now(), texto: txt, hecha: false });
      inp.value = "";
      renderSubtareas();
    });
    document.getElementById("drawer-subtareas-lista")?.addEventListener("change", (e) => {
      const idx = e.target.dataset.subToggle;
      if (idx === undefined || !ofertaActual) return;
      ofertaActual.subtareas[Number(idx)].hecha = e.target.checked;
      renderSubtareas();
    });
    document.getElementById("drawer-subtareas-lista")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-sub-del]");
      if (!btn || !ofertaActual) return;
      ofertaActual.subtareas.splice(Number(btn.dataset.subDel), 1);
      renderSubtareas();
    });

    // Adjuntos y Documentos de Cierre
    document.getElementById("nuevo-adj-archivo")?.addEventListener("change", (e) => {
      const files = [...(e.target.files || [])];
      e.target.value = "";
      if (files.length) subirArchivosMultiplesOferta(files, "adjunto_archivo");
    });
    document.getElementById("oferta-docs-cierre-input")?.addEventListener("change", (e) => {
      const files = [...(e.target.files || [])];
      e.target.value = "";
      if (files.length) subirArchivosMultiplesOferta(files, "doc_cierre");
    });
    document.getElementById("btn-agregar-adjunto")?.addEventListener("click", () => {
      if (!ofertaActual) return;
      const nom = document.getElementById("nuevo-adj-nombre").value.trim();
      const url = document.getElementById("nuevo-adj-url").value.trim();
      const urlValida = typeof validarUrlHttp === "function"
        ? validarUrlHttp(url, { obligatorio: true }).ok
        : /^https?:\/\/.+/i.test(url);
      if (!nom || !urlValida) {
        return mostrarAviso("Ingresa un nombre y una URL válida (http:// o https://)", "error");
      }
      ofertaActual.adjuntos = Array.isArray(ofertaActual.adjuntos) ? ofertaActual.adjuntos : [];
      ofertaActual.adjuntos.push({ id: Date.now(), nombre: nom, url });
      document.getElementById("nuevo-adj-nombre").value = "";
      document.getElementById("nuevo-adj-url").value = "";
      renderAdjuntos();
    });
    document.getElementById("drawer-adjuntos-lista")?.addEventListener("click", async (e) => {
      const btnDl = e.target.closest("[data-adj-dl]");
      if (btnDl && ofertaActual) {
        const item = ofertaActual.adjuntos?.[Number(btnDl.dataset.adjDl)];
        if (item?.storage_path) await descargarArchivoStorageOferta(item.storage_path, item.nombre);
        return;
      }
      const btn = e.target.closest("[data-adj-del]");
      if (!btn || !ofertaActual || !puedeEditarOfertas) return;
      const idx = Number(btn.dataset.adjDel);
      const item = ofertaActual.adjuntos?.[idx];
      if (item?.storage_path && typeof eliminarArchivoStorageSeguro === "function") {
        await eliminarArchivoStorageSeguro(item.storage_path, "documentos");
      }
      ofertaActual.adjuntos.splice(idx, 1);
      renderAdjuntos();
    });
    document.getElementById("oferta-docs-cierre-lista")?.addEventListener("click", async (e) => {
      const btnDl = e.target.closest("[data-doc-cierre-dl]");
      if (btnDl && ofertaActual) {
        const item = ofertaActual.adjuntos?.[Number(btnDl.dataset.docCierreDl)];
        if (item?.storage_path) await descargarArchivoStorageOferta(item.storage_path, item.nombre);
        return;
      }
      const btnDel = e.target.closest("[data-doc-cierre-del]");
      if (!btnDel || !ofertaActual || !puedeEditarOfertas) return;
      const idx = Number(btnDel.dataset.docCierreDel);
      const item = ofertaActual.adjuntos?.[idx];
      if (item?.storage_path && typeof eliminarArchivoStorageSeguro === "function") {
        await eliminarArchivoStorageSeguro(item.storage_path, "documentos");
      }
      ofertaActual.adjuntos.splice(idx, 1);
      await window.sb
        .from("crm_ofertas_preventa")
        .update({ adjuntos: ofertaActual.adjuntos, updated_at: new Date().toISOString() })
        .eq("id", ofertaActual.id);
      renderDocsCierreOferta();
      await cargarDatos();
    });

    // Modal Nueva Oferta
    const modalNuevo = document.getElementById("modal-nuevo");
    document.getElementById("btn-nueva-oferta")?.addEventListener("click", () => {
      document.getElementById("form-nuevo")?.reset();
      modalNuevo?.classList.remove("hidden");
    });
    document.getElementById("btn-modal-nuevo-cerrar")?.addEventListener("click", () => modalNuevo?.classList.add("hidden"));
    document.getElementById("btn-modal-nuevo-cancelar")?.addEventListener("click", () => modalNuevo?.classList.add("hidden"));

    document.getElementById("form-nuevo")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const titulo = document.getElementById("nuevo-titulo").value.trim();
      if (!titulo) return;
      const respId = document.getElementById("nuevo-responsable").value || usuarioActualId || null;
      try {
        const { data, error } = await window.sb
          .from("crm_ofertas_preventa")
          .insert({
            titulo,
            cliente_id: document.getElementById("nuevo-cliente").value || null,
            empresa_id: document.getElementById("nuevo-empresa").value || null,
            responsable_id: respId,
            prioridad: document.getElementById("nuevo-prioridad").value,
            valor_estimado: valorMoneda(document.getElementById("nuevo-valor")),
            fecha_limite: document.getElementById("nuevo-fecha").value || null,
            estado: "levantamiento",
            historial_relevos: [
              {
                fecha: new Date().toISOString(),
                de_estado: null,
                a_estado: "levantamiento",
                de_responsable_id: null,
                a_responsable_id: respId,
                nota: "Oferta creada",
                usuario_id: usuarioActualId || null,
              },
            ],
            creado_por: usuarioActualId || null,
          })
          .select()
          .single();
        if (error) throw error;
        if (data?.id && respId && respId !== usuarioActualId && typeof window.PCT_NOTIFICAR === "function") {
          await window.PCT_NOTIFICAR({
            tipo: "oferta",
            titulo: "Nueva oferta Pre-venta asignada",
            mensaje: `Se te asignó la oferta "${titulo}".`,
            url: `ofertas.html?id=${encodeURIComponent(data.id)}`,
            usuario_destino: respId,
          });
        }
        modalNuevo.classList.add("hidden");
        mostrarAviso("Oferta creada.", "exito");
        await cargarDatos();
        if (data?.id) abrirDrawer(data.id);
      } catch (err) {
        manejarError(err, "No se pudo crear la oferta");
      }
    });
  }

  bindEventos();
  await cargarDatos();

  const ofertaIdParam = qs("id") || qs("oferta");
  if (ofertaIdParam) abrirDrawer(ofertaIdParam);
})();
