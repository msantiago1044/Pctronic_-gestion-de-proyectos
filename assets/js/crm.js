// ============================================================================
// CRM COMERCIAL · Pctronic Seguridad Electrónica (Estilo Asana)
// ----------------------------------------------------------------------------
// Pipeline comercial, visitas técnicas, cotizaciones y conversión a Proyectos.
// ============================================================================

(async () => {
  const { session, profile } = await window.pctronicReady;
  if (!session) return;
  const usuarioActualId = session?.user?.id;
  const rolNorm = typeof normalizarRol === "function" ? normalizarRol(profile?.rol) : (profile?.rol || "proyectos");
  const verTodoCRM = window.PCT_ROL_INFO?.puedeVerTodoCRM ?? (rolNorm !== "comercial");
  const puedeEditarCRM = window.PCT_ROL_INFO?.puedeEditarCRM !== false;
  const puedeVerPreventa = Boolean(window.PCT_ROL_INFO?.puedeVerPreventa);
  const esComercialSolo = rolNorm === "comercial";
  const esAdminCrm = Boolean(
    window.PCT_ROL_INFO?.esSuperUsuario ||
      window.PCT_ROL_INFO?.esAdmin ||
      rolNorm === "super_usuario" ||
      rolNorm === "director_comercial" ||
      rolNorm === "jefe_comercial"
  );

  if (!verTodoCRM) {
    document.getElementById("filtro-responsable")?.classList.add("hidden");
  }
  if (!puedeEditarCRM) {
    document.getElementById("btn-nueva-oportunidad")?.classList.add("hidden");
    document.querySelectorAll(".btn-col-add").forEach((b) => b.classList.add("hidden"));
    const mainEl = document.querySelector("main");
    if (mainEl) {
      const avisoRo = document.createElement("div");
      avisoRo.className = "rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-xs font-medium text-blue-800";
      avisoRo.textContent = "Modo solo lectura: puedes consultar todo el pipeline y el detalle de cada oportunidad sin modificarla.";
      mainEl.insertBefore(avisoRo, mainEl.firstChild);
    }
  }

  // 1. Constantes y Configuración de Etapas y Servicios
  const ETAPAS = {
    por_revisar: { label: "Por revisar / Contacto inicial", color: "bg-gray-400", badge: "bg-gray-100 text-gray-800" },
    prospecto: { label: "Contactado / Prospecto", color: "bg-slate-500", badge: "bg-slate-100 text-slate-800" },
    visita: { label: "Preforecast", color: "bg-indigo-500", badge: "bg-indigo-100 text-indigo-800" },
    cotizacion: { label: "En Oferta / Cotización", color: "bg-amber-500", badge: "bg-amber-100 text-amber-800" },
    negociacion: { label: "Forecast", color: "bg-blue-500", badge: "bg-blue-100 text-blue-800" },
    ganada: { label: "Cerrado ganado", color: "bg-emerald-500", badge: "bg-emerald-100 text-emerald-800" },
    perdida: { label: "Cerrado perdido", color: "bg-rose-500", badge: "bg-rose-100 text-rose-800" },
    descartada: { label: "Descartado", color: "bg-zinc-400", badge: "bg-zinc-100 text-zinc-700" },
  };

  const ETAPAS_AUTO_PREVENTA = ["visita", "cotizacion", "negociacion", "enviada"];

  const ESTADOS_OFERTA = {
    levantamiento: { label: "Pre-venta: Levantamiento", badge: "bg-slate-100 text-slate-700 border-slate-200" },
    en_proceso: { label: "Pre-venta: En proceso", badge: "bg-blue-100 text-blue-700 border-blue-200" },
    finalizado: { label: "Pre-venta: Finalizado", badge: "bg-amber-100 text-amber-800 border-amber-200" },
    enviado_comercial: { label: "Pre-venta: Enviado al Comercial", badge: "bg-emerald-100 text-emerald-700 border-emerald-200" },
    enviado_cliente: { label: "Pre-venta: Enviado al Comercial", badge: "bg-emerald-100 text-emerald-700 border-emerald-200" },
    ganada: { label: "Pre-venta: Ganada", badge: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  };

  const SERVICIOS = {
    cctv: { label: "CCTV", badge: "bg-blue-50 text-blue-700 border-blue-200" },
    control_acceso: { label: "Acceso", badge: "bg-purple-50 text-purple-700 border-purple-200" },
    incendio: { label: "Incendio", badge: "bg-red-50 text-red-700 border-red-200" },
    cableado: { label: "Redes / Voz y Datos", badge: "bg-emerald-50 text-emerald-700 border-emerald-200" },
    alarmas: { label: "Alarmas", badge: "bg-amber-50 text-amber-700 border-amber-200" },
    integral: { label: "Integral", badge: "bg-indigo-50 text-indigo-700 border-indigo-200" },
    otro: { label: "Otro", badge: "bg-gray-50 text-gray-700 border-gray-200" },
  };

  const ICONOS_ACTIVIDAD = {
    nota: "sticky_note_2",
    llamada: "phone_in_talk",
    visita: "domain",
    reunion: "groups",
    correo: "mail",
    tarea: "check_circle",
  };

  // 2. Estado local
  let oportunidades = [];
  let clientes = [];
  let empresas = [];
  let perfiles = [];
  let oportunidadActual = null;
  let interesadosActuales = [];
  let cambioEtapaPendiente = null;
  let puenteOportunidad = null;
  let puenteExcelData = null;
  let puenteArchivoFile = null;
  const ofertasCreandoEnCurso = new Set();
  const vistaGuardada = localStorage.getItem("pctronic_crm_vista");
  let vistaActual = ["tablero", "lista", "dashboard"].includes(vistaGuardada) ? vistaGuardada : "tablero";

  function obtenerProyectoIdOp(op) {
    if (!op) return null;
    return op.proyecto_id || op._oferta?.proyecto_id || null;
  }

  function oportunidadTieneOfertaAdjunta(op) {
    const of = op?._oferta;
    if (!of) return false;
    if (of.archivo_cotizacion_path) return true;
    if (typeof obtenerPdfDeOferta === "function" && obtenerPdfDeOferta(of).path) return true;
    if (Array.isArray(of.adjuntos) && of.adjuntos.some((a) => a && a.storage_path)) return true;
    return false;
  }

  // 3. Cargar datos desde Supabase
  async function cargarOfertasSeguras() {
    const resExt = await window.sb
      .from("crm_ofertas_preventa")
      .select("id, oportunidad_id, estado, titulo, empresa_id, responsable_id, archivo_cotizacion_path, archivo_cotizacion_nombre, trm_oferta, adjuntos, proyecto_id, comercial_destino_id, enviado_comercial_at");
    if (!resExt.error) return resExt;
    const resMid = await window.sb
      .from("crm_ofertas_preventa")
      .select("id, oportunidad_id, estado, titulo, empresa_id, responsable_id, archivo_cotizacion_path, archivo_cotizacion_nombre, trm_oferta, adjuntos");
    if (!resMid.error) return resMid;
    return window.sb.from("crm_ofertas_preventa").select("id, oportunidad_id, estado, titulo, empresa_id, adjuntos");
  }

  async function cargarClientesSeguros() {
    let res = await window.sb.from("clientes").select("id, nombre, contacto_nombre").order("nombre");
    if (res.error) {
      res = await window.sb.from("clientes").select("id, nombre").order("nombre");
    }
    return res;
  }

  async function cargarDatos() {
    try {
      const [resOps, resCli, resEmp, resProf, resOfertas] = await Promise.all([
        window.sb
          .from("crm_oportunidades")
          .select(`
            *,
            contacto_nombre,
            contacto_telefono,
            clientes(id, nombre),
            profiles:responsable_id(id, nombre_completo, avatar_url),
            proyectos:proyecto_id(id, nombre)
          `)
          .order("created_at", { ascending: false }),
        cargarClientesSeguros(),
        window.sb.from("empresas").select("id, nombre").order("nombre"),
        window.sb.from("profiles").select("id, nombre_completo, rol").order("nombre_completo"),
        cargarOfertasSeguras(),
      ]);

      if (resOps.error) throw resOps.error;
      if (resCli.error) throw resCli.error;
      if (resEmp.error) throw resEmp.error;
      if (resProf.error) throw resProf.error;
      if (resOfertas.error) throw resOfertas.error;
      const ofertas = resOfertas.data || [];
      const ofertasPorId = new Map(ofertas.map((o) => [o.id, o]));
      const ofertasPorOpId = new Map(ofertas.filter((o) => o.oportunidad_id).map((o) => [o.oportunidad_id, o]));

      const todasOps = (resOps.data || []).map((op) => {
        const oferta = (op.oferta_preventa_id && ofertasPorId.get(op.oferta_preventa_id)) || ofertasPorOpId.get(op.id) || null;
        const valsOf = oferta && typeof obtenerValoresOferta === "function" ? obtenerValoresOferta(oferta) : { antesImpuestos: 0, conImpuestos: 0, definido: false };
        const esEnviadaOf = oferta && ["enviado_comercial", "enviado_cliente", "ganada"].includes(oferta.estado);
        const valorSincronizado =
          esEnviadaOf && (valsOf.antesImpuestos > 0 || valsOf.conImpuestos > 0)
            ? valsOf.antesImpuestos || valsOf.conImpuestos
            : op.valor_estimado;
        return {
          ...op,
          valor_estimado: valorSincronizado,
          proyecto_id: op.proyecto_id || oferta?.proyecto_id || null,
          _oferta: oferta,
        };
      });

      oportunidades = verTodoCRM
        ? todasOps
        : todasOps.filter(
            (op) =>
              op.responsable_id === usuarioActualId ||
              op.preventa_responsable_id === usuarioActualId ||
              op.creado_por === usuarioActualId ||
              (Array.isArray(op.interesados) && op.interesados.includes(usuarioActualId))
          );
      clientes = resCli.data || [];
      empresas = resEmp.data || [];
      perfiles = resProf.data || [];

      poblarSelects();
      actualizarKPIs();
      render();
    } catch (err) {
      manejarError(err, "No se pudieron cargar las oportunidades comerciales");
    }
  }

  // 4. Poblar desplegables de clientes, empresas y comerciales (filtrados por rol)
  function construirOptsPerfiles(funcion, incluirIdActual = null) {
    const lista = typeof window.PCT_FILTRAR_PERFILES_POR_FUNCION === "function"
      ? window.PCT_FILTRAR_PERFILES_POR_FUNCION(perfiles, funcion, incluirIdActual)
      : perfiles;
    return lista
      .map((p) => `<option value="${p.id}">${escapeHtml(p.nombre_completo || "Usuario")}${p._fueraDeRol ? " (rol anterior)" : ""}</option>`)
      .join("");
  }

  function poblarSelects() {
    const optsClientes = clientes.map((c) => `<option value="${c.id}">${escapeHtml(c.nombre)}</option>`).join("");
    const optsEmpresas = empresas.map((e) => `<option value="${e.id}">${escapeHtml(e.nombre)}</option>`).join("");
    const optsComercial = construirOptsPerfiles("comercial");
    const optsPreventa = construirOptsPerfiles("preventa");

    const selDrawerCli = document.getElementById("drawer-cliente");
    const selNuevoCli = document.getElementById("nuevo-cliente");
    const selPuenteCli = document.getElementById("puente-cliente");
    const selPuenteEmp = document.getElementById("puente-empresa");
    if (selDrawerCli) selDrawerCli.innerHTML = '<option value="">Sin cliente asignado</option>' + optsClientes;
    if (selNuevoCli) selNuevoCli.innerHTML = '<option value="">Selecciona cliente...</option>' + optsClientes;
    if (selPuenteCli) selPuenteCli.innerHTML = '<option value="">Selecciona cliente...</option>' + optsClientes;
    if (selPuenteEmp) selPuenteEmp.innerHTML = '<option value="">Selecciona empresa...</option>' + optsEmpresas;

    const selDrawerResp = document.getElementById("drawer-responsable");
    const selDrawerPrev = document.getElementById("drawer-preventa");
    const selNuevoResp = document.getElementById("nuevo-responsable");
    const selNuevoPrev = document.getElementById("nuevo-preventa");
    const selFiltroResp = document.getElementById("filtro-responsable");
    if (selDrawerResp) {
      selDrawerResp.innerHTML = '<option value="">Sin asignar</option>' + optsComercial;
      if (!verTodoCRM) selDrawerResp.disabled = true;
    }
    if (selDrawerPrev) {
      selDrawerPrev.innerHTML = '<option value="">Sin asignar</option>' + optsPreventa;
    }
    if (selNuevoResp) {
      selNuevoResp.innerHTML = '<option value="">Sin asignar</option>' + construirOptsPerfiles("comercial", !verTodoCRM ? usuarioActualId : null);
      if (!verTodoCRM && usuarioActualId) {
        selNuevoResp.value = usuarioActualId;
        selNuevoResp.disabled = true;
      }
    }
    if (selNuevoPrev) {
      selNuevoPrev.innerHTML = '<option value="">Sin asignar</option>' + optsPreventa;
    }
    if (selFiltroResp) {
      selFiltroResp.innerHTML = '<option value="">Comercial: Todos</option>' + optsComercial;
      if (!verTodoCRM) selFiltroResp.classList.add("hidden");
    }
  }

  // 5. Cálculo de métricas comerciales (KPIs)
  function actualizarKPIs() {
    const ahora = new Date();
    const mesActual = ahora.getMonth();
    const anioActual = ahora.getFullYear();

    let pipelineTotal = 0;
    let activasCount = 0;
    let ganadasCount = 0;
    let perdidasCount = 0;
    let ganadasMesMonto = 0;

    oportunidades.forEach((op) => {
      const valor = Number(op.valor_estimado || 0);

      if (["por_revisar", "prospecto", "visita", "cotizacion", "negociacion"].includes(op.etapa)) {
        activasCount++;
        pipelineTotal += valor;
      } else if (op.etapa === "ganada") {
        ganadasCount++;
        const d = new Date(op.updated_at || op.created_at);
        if (d.getMonth() === mesActual && d.getFullYear() === anioActual) {
          ganadasMesMonto += valor;
        }
      } else if (op.etapa === "perdida" || op.etapa === "descartada") {
        perdidasCount++;
      }
    });

    const totalCerradas = ganadasCount + perdidasCount;
    const tasaConversion = totalCerradas > 0 ? Math.round((ganadasCount / totalCerradas) * 100) : 0;

    document.getElementById("kpi-pipeline").textContent = formatoMoneda(pipelineTotal);
    document.getElementById("kpi-activas").textContent = activasCount;
    document.getElementById("kpi-conversion").textContent = `${tasaConversion}%`;
    document.getElementById("kpi-ganadas-mes").textContent = formatoMoneda(ganadasMesMonto);
  }

  // 6. Filtrado y renderizado de vistas
  function getFiltradas() {
    const texto = (document.getElementById("filtro-busqueda")?.value || "").trim().toLowerCase();
    const serv = document.getElementById("filtro-servicio")?.value || "";
    const resp = document.getElementById("filtro-responsable")?.value || "";

    return oportunidades.filter((op) => {
      const coincideTexto =
        !texto ||
        op.titulo.toLowerCase().includes(texto) ||
        (op.clientes?.nombre || "").toLowerCase().includes(texto) ||
        (op.contacto_nombre || "").toLowerCase().includes(texto) ||
        (op.contacto_telefono || "").toLowerCase().includes(texto);
      const coincideServ = !serv || op.tipo_servicio === serv;
      const coincideResp =
        !resp ||
        op.responsable_id === resp ||
        op.preventa_responsable_id === resp ||
        (Array.isArray(op.interesados) && op.interesados.includes(resp));
      return coincideTexto && coincideServ && coincideResp;
    });
  }

  function render() {
    const filtradas = getFiltradas();
    document.getElementById("contador-resultados").textContent = `${filtradas.length} oportunidad${filtradas.length === 1 ? "" : "es"}`;

    document.getElementById("vista-tablero")?.classList.toggle("hidden", vistaActual !== "tablero");
    document.getElementById("vista-lista")?.classList.toggle("hidden", vistaActual !== "lista");
    document.getElementById("vista-dashboard")?.classList.toggle("hidden", vistaActual !== "dashboard");

    if (vistaActual === "tablero") {
      renderTablero(filtradas);
    } else if (vistaActual === "lista") {
      renderLista(filtradas);
    } else if (vistaActual === "dashboard") {
      renderDashboardCRM(filtradas);
    }
  }

  // Helper para URL de WhatsApp
  function obtenerUrlWhatsApp(telefono, titulo) {
    if (!telefono) return null;
    const telLimpio = String(telefono).replace(/\D/g, "");
    if (!telLimpio) return null;
    const telFinal = telLimpio.length === 10 ? `57${telLimpio}` : telLimpio;
    const msg = encodeURIComponent(`Hola, te contacto de Pctronic respecto a la propuesta: ${titulo || ""}`);
    return `https://wa.me/${telFinal}?text=${msg}`;
  }

  // 7. Render Vista Tablero (Kanban Asana)
  function renderTablero(filtradas) {
    Object.keys(ETAPAS).forEach((etapa) => {
      const contenedor = document.getElementById(`cards-${etapa}`);
      if (!contenedor) return;

      const opsEtapa = filtradas.filter((o) => o.etapa === etapa);
      const subtotal = opsEtapa.reduce((acc, cur) => acc + Number(cur.valor_estimado || 0), 0);

      // Actualizar contador y subtotal de la columna
      const colEl = document.querySelector(`.kanban-col[data-etapa="${etapa}"]`);
      if (colEl) {
        colEl.querySelector(".col-count").textContent = opsEtapa.length;
        colEl.querySelector(".col-subtotal").textContent = formatoMoneda(subtotal);
      }

      if (opsEtapa.length === 0) {
        contenedor.innerHTML = `
          <div class="rounded-lg border border-dashed border-gray-200 p-4 text-center text-xs text-gray-400">
            Sin oportunidades
          </div>`;
        return;
      }

      contenedor.innerHTML = opsEtapa
        .map((op) => {
          const srv = SERVICIOS[op.tipo_servicio] || SERVICIOS.otro;
          const respNombre = op.profiles?.nombre_completo || "—";
          const inicial = respNombre.trim().charAt(0).toUpperCase();
          const diasCreado = Math.floor((new Date() - new Date(op.created_at)) / (1000 * 60 * 60 * 24));
          const fechaReferencia = new Date(op.updated_at || op.created_at);
          const diasSinCambio = Math.floor((new Date() - fechaReferencia) / (1000 * 60 * 60 * 24));
          const esEstancada = ["visita", "cotizacion", "negociacion"].includes(op.etapa) && diasSinCambio >= 5;

          const tel = op.contacto_telefono || "";
          const urlWa = obtenerUrlWhatsApp(tel, op.titulo);

          return `
          <div draggable="${puedeEditarCRM ? "true" : "false"}" class="card-oportunidad group relative rounded-xl border border-gray-200 bg-white p-3.5 shadow-sm hover:shadow-md hover:border-primary/40 transition-all ${puedeEditarCRM ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"}" data-id="${op.id}">
            <div class="flex items-center justify-between gap-1 mb-2">
              <span class="inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold ${srv.badge}">
                ${srv.label}
              </span>
              <div class="flex items-center gap-1">
                ${esEstancada ? `
                  <span class="inline-flex items-center gap-0.5 rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-[10px] font-bold" title="Sin actualización hace ${diasSinCambio} días">
                    ⚠️ Inactiva ${diasSinCambio}d
                  </span>` : ""}
                ${op._oferta ? `
                  <span class="inline-flex items-center gap-0.5 rounded-full border px-2 py-0.5 text-[10px] font-bold ${(ESTADOS_OFERTA[op._oferta.estado] || ESTADOS_OFERTA.levantamiento).badge}" title="Estado en Ofertas Pre-venta">
                    ${(ESTADOS_OFERTA[op._oferta.estado] || ESTADOS_OFERTA.levantamiento).label}
                  </span>` : ""}
                ${obtenerProyectoIdOp(op) ? `
                  <a href="proyecto-detalle.html?id=${encodeURIComponent(obtenerProyectoIdOp(op))}" class="inline-flex items-center gap-0.5 rounded-full bg-emerald-600 text-white px-2 py-0.5 text-[10px] font-bold hover:bg-emerald-700" title="Ver Proyecto Operativo">
                    <span class="material-symbols-outlined text-[12px]">rocket_launch</span> Ver Proyecto
                  </a>` : ""}
              </div>
            </div>

            <h3 class="text-xs font-bold text-gray-900 group-hover:text-primary transition-colors line-clamp-2">
              ${escapeHtml(op.titulo)}
            </h3>

            <div class="flex items-center justify-between mt-1">
              <p class="text-[11px] text-gray-500 truncate flex-1">
                ${escapeHtml(op.clientes?.nombre || "Sin cliente")}
              </p>
              ${urlWa ? `
                <a href="${urlWa}" target="_blank" rel="noopener noreferrer" class="btn-wa flex items-center justify-center text-emerald-600 hover:text-emerald-700 p-1 rounded hover:bg-emerald-50 transition-colors" title="Contactar por WhatsApp (${escapeHtml(tel)})">
                  <svg class="h-4 w-4 fill-current" viewBox="0 0 24 24"><path d="M12.04 2c-5.46 0-9.91 4.45-9.91 9.91 0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.816 9.816 0 0 0 12.04 2m.01 1.67c2.2 0 4.26.86 5.82 2.42a8.225 8.225 0 0 1 2.41 5.83c0 4.54-3.7 8.24-8.24 8.24-1.48 0-2.93-.4-4.2-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.196 8.196 0 0 1-1.26-4.38c0-4.54 3.7-8.24 8.24-8.24m4.52 11.64c-.25-.13-1.47-.72-1.7-.81-.23-.08-.39-.12-.56.13-.17.25-.64.81-.79.97-.14.17-.29.19-.54.06-.25-.13-1.06-.39-2.03-1.25-.75-.67-1.26-1.5-1.41-1.75-.15-.25-.02-.39.11-.51.11-.11.25-.29.37-.43.12-.15.17-.25.25-.42.08-.17.04-.31-.02-.44-.06-.12-.56-1.34-.76-1.84-.2-.49-.4-.42-.56-.43h-.47c-.17 0-.44.06-.67.31-.23.25-.88.86-.88 2.1 0 1.23.9 2.43 1.02 2.6.13.16 1.77 2.7 4.29 3.79.6.26 1.07.41 1.44.53.6.19 1.15.17 1.58.1.48-.07 1.47-.6 1.68-1.18.21-.58.21-1.07.15-1.18-.06-.12-.22-.19-.47-.32"/></svg>
                </a>` : ""}
            </div>
            ${(op.etapa === "perdida" || op.etapa === "descartada") && op.motivo_perdida ? `
            <div class="mt-2 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] text-rose-800 line-clamp-2" title="${escapeHtml(op.motivo_perdida)}">
              <strong>Motivo:</strong> ${escapeHtml(op.motivo_perdida)}
            </div>` : ""}

            <div class="mt-3 flex items-baseline justify-between border-t border-gray-100 pt-2 gap-2">
              ${(() => {
                const vals = op._oferta && typeof obtenerValoresOferta === "function" ? obtenerValoresOferta(op._oferta) : { antesImpuestos: 0, conImpuestos: 0, definido: false };
                const tieneOfReal = op._oferta && (["enviado_comercial", "enviado_cliente"].includes(op._oferta.estado) || op._oferta.archivo_cotizacion_path || (typeof obtenerPdfDeOferta === "function" && obtenerPdfDeOferta(op._oferta).path));
                if (tieneOfReal && (vals.antesImpuestos > 0 || vals.conImpuestos > 0)) {
                  return `<div class="space-y-0.5">
                    <div class="text-[11px] font-bold text-gray-900">Antes imp.: ${formatoMoneda(vals.antesImpuestos || op.valor_estimado)}</div>
                    ${vals.conImpuestos > 0 ? `<div class="text-[10px] font-semibold text-emerald-700">Con imp.: ${formatoMoneda(vals.conImpuestos)}</div>` : ""}
                  </div>`;
                }
                return `<span class="text-xs font-bold text-gray-900">${formatoMoneda(op.valor_estimado)}</span>`;
              })()}
              <span class="text-[10px] font-semibold ${op.probabilidad >= 70 ? 'text-emerald-600' : 'text-gray-500'}">
                ${op.probabilidad || 20}% prob.
              </span>
            </div>

            <div class="mt-2.5 flex items-center justify-between text-[11px] text-gray-400 pt-1">
              <span class="flex items-center gap-1 text-[10px]">
                <span class="material-symbols-outlined text-[13px]">calendar_today</span>
                ${op.fecha_cierre_estimada ? formatoFecha(op.fecha_cierre_estimada) : `${diasCreado}d`}
              </span>
              <div class="flex h-5 w-5 items-center justify-center rounded-full bg-primary/10 text-primary text-[10px] font-bold" title="${escapeHtml(respNombre)}">
                ${inicial}
              </div>
            </div>
          </div>`;
        })
        .join("");
    });
  }

  // 8. Render Vista Lista (Agrupada por Secciones estilo Asana)
  function renderLista(filtradas) {
    const contenedor = document.getElementById("lista-secciones");
    if (!contenedor) return;

    contenedor.innerHTML = Object.entries(ETAPAS)
      .map(([etapaKey, etapaInfo]) => {
        const opsEtapa = filtradas.filter((o) => o.etapa === etapaKey);
        const subtotal = opsEtapa.reduce((acc, cur) => acc + Number(cur.valor_estimado || 0), 0);

        return `
        <div class="rounded-xl border border-gray-200 bg-white overflow-hidden shadow-sm">
          <div class="flex items-center justify-between px-4 py-3 bg-gray-50 border-b border-gray-100">
            <div class="flex items-center gap-2">
              <span class="h-2.5 w-2.5 rounded-full ${etapaInfo.color}"></span>
              <h3 class="text-xs font-bold uppercase tracking-wider text-gray-800">${etapaInfo.label}</h3>
              <span class="rounded-full bg-white px-2 py-0.5 text-xs font-bold text-gray-600 border border-gray-200">${opsEtapa.length}</span>
            </div>
            <div class="flex items-center gap-4">
              <span class="text-xs font-bold text-gray-700">${formatoMoneda(subtotal)}</span>
              ${puedeEditarCRM ? `<button type="button" data-add-etapa="${etapaKey}" class="btn-col-add text-xs font-semibold text-primary hover:underline flex items-center gap-1">
                <span class="material-symbols-outlined text-[14px]">add</span> Añadir
              </button>` : ""}
            </div>
          </div>

          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs">
              <thead class="bg-gray-50/50 text-[10px] uppercase text-gray-400 border-b border-gray-100">
                <tr>
                  <th class="px-4 py-2.5">Oportunidad</th>
                  <th class="px-4 py-2.5">Cliente</th>
                  <th class="px-4 py-2.5">Servicio</th>
                  <th class="px-4 py-2.5">Valor Oferta</th>
                  <th class="px-4 py-2.5">Probabilidad</th>
                  <th class="px-4 py-2.5">Responsable</th>
                  <th class="px-4 py-2.5">Fecha Cierre</th>
                  <th class="px-4 py-2.5 text-right"></th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-50">
                ${
                  opsEtapa.length === 0
                    ? `<tr><td colspan="8" class="px-4 py-6 text-center text-gray-400">No hay oportunidades en esta sección.</td></tr>`
                    : opsEtapa
                        .map((op) => {
                          const srv = SERVICIOS[op.tipo_servicio] || SERVICIOS.otro;
                          const fechaReferencia = new Date(op.updated_at || op.created_at);
                          const diasSinCambio = Math.floor((new Date() - fechaReferencia) / (1000 * 60 * 60 * 24));
                          const esEstancada = ["visita", "cotizacion", "negociacion"].includes(op.etapa) && diasSinCambio >= 5;
                          const tel = op.contacto_telefono || "";
                          const urlWa = obtenerUrlWhatsApp(tel, op.titulo);

                          return `
                        <tr class="hover:bg-gray-50/80 cursor-pointer transition-colors" data-id="${op.id}">
                          <td class="px-4 py-3 font-bold text-gray-900">
                            <div class="flex flex-wrap items-center gap-1.5">
                              <span>${escapeHtml(op.titulo)}</span>
                              ${op._oferta ? `
                                <span class="rounded-full border px-2 py-0.5 text-[9px] font-bold ${(ESTADOS_OFERTA[op._oferta.estado] || ESTADOS_OFERTA.levantamiento).badge}">
                                  ${(ESTADOS_OFERTA[op._oferta.estado] || ESTADOS_OFERTA.levantamiento).label}
                                </span>` : ""}
                              ${obtenerProyectoIdOp(op) ? `
                                <a href="proyecto-detalle.html?id=${encodeURIComponent(obtenerProyectoIdOp(op))}" class="inline-flex items-center gap-0.5 rounded-full bg-emerald-600 text-white px-2 py-0.5 text-[9px] font-bold hover:bg-emerald-700">
                                  Ver Proyecto →
                                </a>` : ""}
                              ${esEstancada ? `
                                <span class="rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-[9px] font-bold" title="Sin actualización hace ${diasSinCambio} días">
                                  ⚠️ Inactiva ${diasSinCambio}d
                                </span>` : ""}
                            </div>
                            ${(op.etapa === "perdida" || op.etapa === "descartada") && op.motivo_perdida ? `<p class="mt-0.5 text-[10px] font-normal text-rose-700">Motivo: ${escapeHtml(op.motivo_perdida)}</p>` : ""}
                          </td>
                          <td class="px-4 py-3 text-gray-600">
                            <div class="flex items-center gap-2">
                              <span>${escapeHtml(op.clientes?.nombre || "—")}</span>
                              ${urlWa ? `
                                <a href="${urlWa}" target="_blank" rel="noopener noreferrer" class="btn-wa text-emerald-600 hover:text-emerald-700" title="Contactar por WhatsApp (${escapeHtml(tel)})">
                                  <svg class="h-3.5 w-3.5 fill-current inline" viewBox="0 0 24 24"><path d="M12.04 2c-5.46 0-9.91 4.45-9.91 9.91 0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.816 9.816 0 0 0 12.04 2m.01 1.67c2.2 0 4.26.86 5.82 2.42a8.225 8.225 0 0 1 2.41 5.83c0 4.54-3.7 8.24-8.24 8.24-1.48 0-2.93-.4-4.2-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.196 8.196 0 0 1-1.26-4.38c0-4.54 3.7-8.24 8.24-8.24m4.52 11.64c-.25-.13-1.47-.72-1.7-.81-.23-.08-.39-.12-.56.13-.17.25-.64.81-.79.97-.14.17-.29.19-.54.06-.25-.13-1.06-.39-2.03-1.25-.75-.67-1.26-1.5-1.41-1.75-.15-.25-.02-.39.11-.51.11-.11.25-.29.37-.43.12-.15.17-.25.25-.42.08-.17.04-.31-.02-.44-.06-.12-.56-1.34-.76-1.84-.2-.49-.4-.42-.56-.43h-.47c-.17 0-.44.06-.67.31-.23.25-.88.86-.88 2.1 0 1.23.9 2.43 1.02 2.6.13.16 1.77 2.7 4.29 3.79.6.26 1.07.41 1.44.53.6.19 1.15.17 1.58.1.48-.07 1.47-.6 1.68-1.18.21-.58.21-1.07.15-1.18-.06-.12-.22-.19-.47-.32"/></svg>
                                </a>` : ""}
                            </div>
                          </td>
                          <td class="px-4 py-3">
                            <span class="rounded-md border px-2 py-0.5 text-[10px] font-semibold ${srv.badge}">${srv.label}</span>
                          </td>
                          <td class="px-4 py-3 font-bold text-gray-900">
                            ${(() => {
                              const vals = op._oferta && typeof obtenerValoresOferta === "function" ? obtenerValoresOferta(op._oferta) : { antesImpuestos: 0, conImpuestos: 0, definido: false };
                              const tieneOfReal = op._oferta && (["enviado_comercial", "enviado_cliente"].includes(op._oferta.estado) || op._oferta.archivo_cotizacion_path || (typeof obtenerPdfDeOferta === "function" && obtenerPdfDeOferta(op._oferta).path));
                              if (tieneOfReal && (vals.antesImpuestos > 0 || vals.conImpuestos > 0)) {
                                return `<div>${formatoMoneda(vals.antesImpuestos || op.valor_estimado)} <span class="text-[10px] font-normal text-gray-500">antes imp.</span></div>${vals.conImpuestos > 0 ? `<div class="text-[11px] font-semibold text-emerald-700">${formatoMoneda(vals.conImpuestos)} <span class="text-[10px] font-normal">con imp.</span></div>` : ""}`;
                              }
                              return formatoMoneda(op.valor_estimado);
                            })()}
                          </td>
                          <td class="px-4 py-3 font-semibold text-gray-600">${op.probabilidad || 20}%</td>
                          <td class="px-4 py-3 text-gray-600">${escapeHtml(op.profiles?.nombre_completo || "—")}</td>
                          <td class="px-4 py-3 text-gray-500">${formatoFecha(op.fecha_cierre_estimada)}</td>
                          <td class="px-4 py-3 text-right">
                            <span class="text-primary font-semibold hover:underline">Ver detalle →</span>
                          </td>
                        </tr>`;
                        })
                        .join("")
                }
              </tbody>
            </table>
          </div>
        </div>`;
      })
      .join("");
  }

  // 8b. Render Vista Dashboard de Proyección
  function formatMesProyeccion(ym) {
    if (!ym || ym === "sin_fecha") return "Sin fecha estimada";
    const [anio, mes] = ym.split("-").map(Number);
    if (!anio || !mes) return escapeHtml(ym);
    const fecha = new Date(anio, mes - 1, 1);
    const texto = fecha.toLocaleDateString("es-CO", { month: "short", year: "numeric" });
    return texto.charAt(0).toUpperCase() + texto.slice(1);
  }

  function renderDashboardCRM(filtradas = getFiltradas()) {
    const contenedor = document.getElementById("vista-dashboard");
    if (!contenedor) return;

    // 1) Embudo de Conversión por Etapa
    const etapasEmbudo = ["por_revisar", "prospecto", "visita", "cotizacion", "negociacion", "ganada"];
    const datosEmbudo = etapasEmbudo.map((etapaKey) => {
      const ops = filtradas.filter((o) => o.etapa === etapaKey);
      const total = ops.reduce((acc, cur) => acc + Number(cur.valor_estimado || 0), 0);
      return {
        key: etapaKey,
        label: ETAPAS[etapaKey]?.label || etapaKey,
        color: ETAPAS[etapaKey]?.color || "bg-gray-400",
        count: ops.length,
        total,
      };
    });
    const maxCountEmbudo = Math.max(...datosEmbudo.map((d) => d.count), 1);
    const totalOpsEmbudo = datosEmbudo.reduce((acc, d) => acc + d.count, 0);
    const totalValorEmbudo = datosEmbudo.reduce((acc, d) => acc + d.total, 0);

    const htmlEmbudo = datosEmbudo
      .map((item) => {
        const anchoBarra = item.count === 0 ? 0 : Math.max(4, Math.round((item.count / maxCountEmbudo) * 100));
        const pctTotal = totalOpsEmbudo > 0 ? Math.round((item.count / totalOpsEmbudo) * 100) : 0;
        return `
          <div class="space-y-1.5">
            <div class="flex items-center justify-between text-xs">
              <div class="flex items-center gap-2 min-w-0">
                <span class="h-2.5 w-2.5 rounded-full flex-shrink-0 ${item.color}"></span>
                <span class="font-semibold text-gray-800 truncate">${escapeHtml(item.label)}</span>
                <span class="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-bold text-gray-700">${item.count}</span>
              </div>
              <div class="flex items-center gap-3 flex-shrink-0">
                <span class="text-[11px] text-gray-400">${pctTotal}%</span>
                <span class="font-bold text-gray-900">${formatoMoneda(item.total)}</span>
              </div>
            </div>
            <div class="h-2.5 w-full overflow-hidden rounded-full bg-gray-100">
              <div class="h-full rounded-full ${item.color} transition-all duration-300" style="width: ${anchoBarra}%"></div>
            </div>
          </div>`;
      })
      .join("");

    // 2) Proyección Mensual de Ventas (sin ponderar por probabilidad)
    const mapaMensual = new Map();
    filtradas.forEach((op) => {
      if (op.etapa === "perdida" || op.etapa === "descartada") return;
      const valor = Number(op.valor_estimado || 0);

      let claveMes = "sin_fecha";
      if (op.fecha_cierre_estimada) {
        const match = String(op.fecha_cierre_estimada).match(/^(\d{4}-\d{2})/);
        if (match) claveMes = match[1];
      }

      const actual = mapaMensual.get(claveMes) || { mes: claveMes, count: 0, bruto: 0 };
      actual.count += 1;
      actual.bruto += valor;
      mapaMensual.set(claveMes, actual);
    });

    const mesesOrdenados = Array.from(mapaMensual.values()).sort((a, b) => {
      if (a.mes === "sin_fecha") return 1;
      if (b.mes === "sin_fecha") return -1;
      return a.mes.localeCompare(b.mes);
    });
    const maxBrutoMes = Math.max(...mesesOrdenados.map((m) => m.bruto), 1);
    const totalBruto = mesesOrdenados.reduce((acc, m) => acc + m.bruto, 0);

    const htmlProyeccion =
      mesesOrdenados.length === 0
        ? `<div class="rounded-lg border border-dashed border-gray-200 p-6 text-center text-xs text-gray-400">No hay oportunidades activas para proyectar.</div>`
        : mesesOrdenados
            .map((m) => {
              const ancho = m.bruto <= 0 ? 0 : Math.max(4, Math.round((m.bruto / maxBrutoMes) * 100));
              return `
                <div class="space-y-1.5">
                  <div class="flex items-center justify-between text-xs">
                    <div class="flex items-center gap-2">
                      <span class="font-semibold text-gray-800">${escapeHtml(formatMesProyeccion(m.mes))}</span>
                      <span class="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">${m.count} op.</span>
                    </div>
                    <span class="font-bold text-primary">${formatoMoneda(m.bruto)}</span>
                  </div>
                  <div class="h-2.5 w-full overflow-hidden rounded-full bg-gray-100">
                    <div class="h-full rounded-full bg-primary transition-all duration-300" style="width: ${ancho}%"></div>
                  </div>
                </div>`;
            })
            .join("");

    // 3) Resumen de Cierres (ganada vs perdida vs descartada) y Win-Rate
    const cierresConfig = [
      { key: "ganada", label: "Ganadas", color: "bg-emerald-500", textColor: "text-emerald-700", bgSoft: "bg-emerald-50 border-emerald-200" },
      { key: "perdida", label: "Perdidas", color: "bg-rose-500", textColor: "text-rose-700", bgSoft: "bg-rose-50 border-rose-200" },
      { key: "descartada", label: "Descartadas", color: "bg-zinc-400", textColor: "text-zinc-700", bgSoft: "bg-zinc-50 border-zinc-200" },
    ];
    const datosCierres = cierresConfig.map((c) => {
      const ops = filtradas.filter((o) => o.etapa === c.key);
      const total = ops.reduce((acc, cur) => acc + Number(cur.valor_estimado || 0), 0);
      return { ...c, count: ops.length, total };
    });

    const totalCerradas = datosCierres.reduce((acc, c) => acc + c.count, 0);
    const ganadasCount = datosCierres[0].count;
    const winRate = totalCerradas > 0 ? Math.round((ganadasCount / totalCerradas) * 100) : 0;

    const htmlCierres = datosCierres
      .map((c) => {
        const pct = totalCerradas > 0 ? Math.round((c.count / totalCerradas) * 100) : 0;
        return `
          <div class="rounded-lg border p-3.5 ${c.bgSoft}">
            <div class="flex items-center justify-between">
              <div class="flex items-center gap-2">
                <span class="h-2.5 w-2.5 rounded-full ${c.color}"></span>
                <span class="text-xs font-bold uppercase tracking-wider ${c.textColor}">${c.label}</span>
              </div>
              <span class="text-xs font-bold ${c.textColor}">${pct}%</span>
            </div>
            <div class="mt-2 flex items-baseline justify-between">
              <span class="text-lg font-bold text-gray-900">${c.count}</span>
              <span class="text-xs font-semibold text-gray-700">${formatoMoneda(c.total)}</span>
            </div>
            <div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/80">
              <div class="h-full rounded-full ${c.color}" style="width: ${pct}%"></div>
            </div>
          </div>`;
      })
      .join("");

    const mc = typeof calcularMetricasComerciales === "function"
      ? calcularMetricasComerciales({ oportunidades: filtradas })
      : null;
    const htmlComiteStrip = mc ? `
      <div class="grid grid-cols-2 gap-3 lg:grid-cols-6 mb-5">
        <div class="rounded-xl border border-gray-200 bg-white p-3.5 shadow-sm">
          <p class="text-[10px] font-bold uppercase tracking-wider text-gray-400">Descubrimiento</p>
          <p class="mt-1 text-lg font-bold text-gray-900">${mc.descubrimiento.length}</p>
          <p class="text-[11px] font-semibold text-sky-600">${formatoMillonesCOP(mc.valorDescubrimiento)}</p>
        </div>
        <div class="rounded-xl border border-gray-200 bg-white p-3.5 shadow-sm">
          <p class="text-[10px] font-bold uppercase tracking-wider text-gray-400">Propuesta Elab.</p>
          <p class="mt-1 text-lg font-bold text-gray-900">${mc.elaboracion.length}</p>
          <p class="text-[11px] font-semibold text-sky-600">${formatoMillonesCOP(mc.valorElaboracion)}</p>
        </div>
        <div class="rounded-xl border border-sky-200 bg-sky-50/60 p-3.5 shadow-sm">
          <p class="text-[10px] font-bold uppercase tracking-wider text-sky-700">Pre-forecast</p>
          <p class="mt-1 text-lg font-bold text-sky-900">${mc.preforecast.length}</p>
          <p class="text-[11px] font-semibold text-sky-700">${formatoMillonesCOP(mc.valorPreforecast)}</p>
        </div>
        <div class="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 shadow-sm">
          <p class="text-[10px] font-bold uppercase tracking-wider text-blue-800">Forecast</p>
          <p class="mt-1 text-lg font-bold text-blue-950">${mc.forecast.length}</p>
          <p class="text-[11px] font-semibold text-blue-800">${formatoMillonesCOP(mc.valorForecast)}</p>
        </div>
        <div class="rounded-xl border border-gray-200 bg-white p-3.5 shadow-sm">
          <p class="text-[10px] font-bold uppercase tracking-wider text-gray-400">Clientes Nuevos</p>
          <p class="mt-1 text-lg font-bold text-gray-900">${mc.clientesNuevos.count} <span class="text-xs font-normal text-gray-400">de ${mc.totalOportunidades}</span></p>
          <p class="text-[11px] text-gray-500">${mc.clientesExistentes.count} existentes</p>
        </div>
        <div class="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 shadow-sm">
          <p class="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Cierre 3 meses</p>
          <p class="mt-1 text-lg font-bold text-emerald-900">${formatoMillonesCOP(mc.total3MesesValor)}</p>
          <p class="text-[11px] text-emerald-700">${mc.meses3.map((m) => `${m.mesCorto}: ${m.totalCount}`).join(" · ")}</p>
        </div>
      </div>` : "";

    contenedor.innerHTML = `
      ${htmlComiteStrip}
      <div class="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <!-- Embudo de Conversión por Etapa -->
        <div class="rounded-xl border border-gray-200 bg-white p-5 shadow-sm space-y-4">
          <div class="flex items-center justify-between border-b border-gray-100 pb-3">
            <div>
              <h2 class="text-sm font-bold text-gray-900">Embudo de Conversión por Etapa</h2>
              <p class="text-[11px] text-gray-500">Distribución desde contacto inicial hasta cierre ganado</p>
            </div>
            <div class="text-right">
              <p class="text-xs font-bold text-gray-900">${totalOpsEmbudo} op.</p>
              <p class="text-[11px] text-gray-500">${formatoMoneda(totalValorEmbudo)}</p>
            </div>
          </div>
          <div class="space-y-3.5">
            ${htmlEmbudo}
          </div>
        </div>

        <!-- Proyección Mensual de Ventas -->
        <div class="rounded-xl border border-gray-200 bg-white p-5 shadow-sm space-y-4">
          <div class="flex items-center justify-between border-b border-gray-100 pb-3">
            <div>
              <h2 class="text-sm font-bold text-gray-900">Proyección Mensual de Ventas</h2>
              <p class="text-[11px] text-gray-500">Valor de oportunidades abiertas según fecha de cierre</p>
            </div>
            <div class="text-right">
              <p class="text-xs font-bold text-primary">${formatoMoneda(totalBruto)}</p>
            </div>
          </div>
          <div class="space-y-3.5 max-h-80 overflow-y-auto pr-1">
            ${htmlProyeccion}
          </div>
        </div>
      </div>

      <!-- Resumen de Cierres y Win-Rate -->
      <div class="rounded-xl border border-gray-200 bg-white p-5 shadow-sm space-y-4">
        <div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-gray-100 pb-3">
          <div>
            <h2 class="text-sm font-bold text-gray-900">Resumen de Cierres</h2>
            <p class="text-[11px] text-gray-500">Comparativa de oportunidades ganadas, perdidas y descartadas</p>
          </div>
          <div class="flex items-center gap-3 rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2">
            <span class="text-xs font-medium text-emerald-800">Win Rate (Tasa de Cierre):</span>
            <span class="text-base font-bold text-emerald-700">${winRate}%</span>
            <span class="text-[11px] text-emerald-600">(${ganadasCount}/${totalCerradas} cerradas)</span>
          </div>
        </div>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
          ${htmlCierres}
        </div>
      </div>`;
  }

  // 9. Abrir Slide-over Drawer (Panel Lateral Derecho estilo Asana)
  async function abrirDrawer(id) {
    const op = oportunidades.find((o) => o.id === id);
    if (!op) return;
    oportunidadActual = op;

    // Rellenar campos del formulario
    document.getElementById("drawer-titulo").value = op.titulo || "";
    document.getElementById("drawer-etapa").value = op.etapa || "prospecto";
    document.getElementById("drawer-cliente").value = op.cliente_id || "";
    document.getElementById("drawer-contacto").value = op.contacto_nombre || op.contacto_id || "";
    document.getElementById("drawer-telefono").value = op.contacto_telefono || "";
    const selResp = document.getElementById("drawer-responsable");
    if (selResp) {
      selResp.innerHTML = '<option value="">Sin asignar</option>' + construirOptsPerfiles("comercial", op.responsable_id);
      selResp.value = op.responsable_id || "";
    }
    const selPrev = document.getElementById("drawer-preventa");
    if (selPrev) {
      selPrev.innerHTML = '<option value="">Sin asignar</option>' + construirOptsPerfiles("preventa", op.preventa_responsable_id);
      selPrev.value = op.preventa_responsable_id || "";
    }
    document.getElementById("drawer-servicio").value = op.tipo_servicio || "cctv";
    document.getElementById("drawer-prioridad").value = op.prioridad || "media";
    document.getElementById("drawer-fecha").value = op.fecha_cierre_estimada || "";
    const inpUltVis = document.getElementById("drawer-ultima-visita");
    if (inpUltVis) inpUltVis.value = op.fecha_ultima_visita || "";
    const selFor = document.getElementById("drawer-forecast");
    if (selFor) selFor.value = op.clasificacion_forecast || "";
    const selTipCli = document.getElementById("drawer-tipo-cliente");
    if (selTipCli) selTipCli.value = op.tipo_cliente_oportunidad || "";
    document.getElementById("drawer-descripcion").value = op.descripcion || "";
    document.getElementById("drawer-motivo-perdida").value = op.motivo_perdida || "";

    establecerValorMoneda(document.getElementById("drawer-valor"), op.valor_estimado || 0);

    const prob = op.probabilidad || 20;
    document.getElementById("drawer-probabilidad").value = prob;
    document.getElementById("drawer-probabilidad-badge").textContent = `${prob}%`;

    interesadosActuales = Array.isArray(op.interesados) ? [...new Set(op.interesados.filter(Boolean))] : [];
    renderInteresadosDrawer();

    actualizarEstadoBanners(op);

    // Cargar historial de actividades
    await cargarActividades(op.id);

    const drawerPanel = document.getElementById("drawer-panel");
    if (drawerPanel) {
      drawerPanel.querySelectorAll("input, select, textarea").forEach((el) => {
        if (!puedeEditarCRM) el.disabled = true;
        else if (el.id === "drawer-responsable") el.disabled = !verTodoCRM;
        else if (el.id === "drawer-valor-con-impuestos") el.disabled = true;
        else el.disabled = false;
      });
    }
    ["btn-drawer-ganada", "btn-drawer-perdida", "btn-drawer-descartada", "btn-drawer-guardar", "btn-agregar-actividad"].forEach((idBtn) => {
      document.getElementById(idBtn)?.classList.toggle("hidden", !puedeEditarCRM);
    });

    // Mostrar Drawer con animación
    const drawer = document.getElementById("drawer-panel");
    const backdrop = document.getElementById("drawer-backdrop");
    backdrop.classList.remove("hidden");
    setTimeout(() => {
      drawer.classList.remove("translate-x-full");
    }, 10);
  }

  function cerrarDrawer() {
    const drawer = document.getElementById("drawer-panel");
    const backdrop = document.getElementById("drawer-backdrop");
    drawer.classList.add("translate-x-full");
    setTimeout(() => {
      backdrop.classList.add("hidden");
      oportunidadActual = null;
      interesadosActuales = [];
    }, 200);
  }

  function renderInteresadosDrawer() {
    const listaEl = document.getElementById("drawer-interesados-lista");
    const selEl = document.getElementById("drawer-interesado-select");
    const mapaPerfiles = new Map(perfiles.map((p) => [p.id, p.nombre_completo || "Usuario"]));

    if (listaEl) {
      listaEl.innerHTML = interesadosActuales.length
        ? interesadosActuales
            .map((uid) => {
              const nombre = mapaPerfiles.get(uid) || "Usuario";
              return `<span class="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-medium text-blue-800">
                ${escapeHtml(nombre)}
                <button type="button" data-quitar-interesado="${escapeHtml(uid)}" aria-label="Quitar a ${escapeHtml(nombre)}" class="ml-0.5 rounded-full text-blue-600 hover:bg-blue-100 hover:text-blue-900 px-1">×</button>
              </span>`;
            })
            .join("")
        : `<span class="text-[11px] text-gray-400">Sin usuarios interesados vinculados.</span>`;
    }

    if (selEl) {
      const disponibles = perfiles.filter((p) => !interesadosActuales.includes(p.id));
      selEl.innerHTML =
        `<option value="">Agregar usuario interesado...</option>` +
        disponibles.map((p) => `<option value="${p.id}">${escapeHtml(p.nombre_completo || "Usuario")}</option>`).join("");
      selEl.value = "";
    }
  }

  function agregarInteresado(uid) {
    const limpio = String(uid || "").trim();
    if (!limpio || interesadosActuales.includes(limpio)) return;
    interesadosActuales.push(limpio);
    renderInteresadosDrawer();
  }

  function actualizarEstadoBanners(op) {
    const bannerGanada = document.getElementById("drawer-banner-ganada");
    const bannerEnvioCliente = document.getElementById("drawer-banner-envio-cliente");
    const bannerCambioCliente = document.getElementById("drawer-banner-cambio-cliente");
    const envioClienteInfo = document.getElementById("drawer-envio-cliente-info");
    const contPerdida = document.getElementById("drawer-contenedor-perdida");
    const btnConvertir = document.getElementById("btn-convertir-proyecto");
    const linkVerProyecto = document.getElementById("link-ver-proyecto");
    const infoProyecto = document.getElementById("drawer-proyecto-info");
    const btnEliminar = document.getElementById("btn-drawer-eliminar");
    const badgeCierre = document.getElementById("drawer-estado-cierre-badge");
    const oferta = op._oferta || (oportunidadActual && oportunidadActual._oferta);
    const proyId = obtenerProyectoIdOp({ ...op, _oferta: oferta });

    if (badgeCierre) {
      if (op.etapa === "ganada") {
        badgeCierre.textContent = "Cerrado Ganado";
        badgeCierre.className = "rounded-full border border-emerald-300 bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-800";
      } else if (op.etapa === "perdida") {
        badgeCierre.textContent = "Cerrado Perdido";
        badgeCierre.className = "rounded-full border border-rose-300 bg-rose-100 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-800";
      } else if (op.etapa === "descartada") {
        badgeCierre.textContent = "Descartado";
        badgeCierre.className = "rounded-full border border-zinc-300 bg-zinc-100 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-zinc-700";
      } else {
        badgeCierre.className = "hidden";
      }
    }

    // Banner Envío al Cliente (etapa cotizacion)
    if (bannerEnvioCliente) {
      if (op.etapa === "cotizacion" && puedeEditarCRM) {
        bannerEnvioCliente.classList.remove("hidden");
        if (envioClienteInfo) {
          const ofertaLista = oferta && ["enviado_comercial", "finalizado", "enviado_cliente"].includes(oferta.estado);
          envioClienteInfo.textContent = ofertaLista
            ? "Pre-venta ya entregó la oferta. Cuando la envíes al cliente, márcala aquí para iniciar el seguimiento comercial."
            : "Cuando presentes la propuesta al cliente, márcala como enviada para iniciar el seguimiento comercial.";
        }
      } else {
        bannerEnvioCliente.classList.add("hidden");
      }
    }

    // Banner Reversa / Cambio a Pre-venta (solo en En Oferta/Cotización o Enviado al cliente)
    if (bannerCambioCliente) {
      bannerCambioCliente.classList.toggle("hidden", !puedeEditarCRM || !["cotizacion", "negociacion"].includes(op.etapa));
    }

    const puedeEnviarAProyecto = ["comercial", "jefe_comercial", "director_comercial", "super_usuario"].includes(rolNorm);

    if (proyId) {
      bannerGanada.classList.remove("hidden");
      btnConvertir.classList.add("hidden");
      if (linkVerProyecto) {
        linkVerProyecto.href = `proyecto-detalle.html?id=${encodeURIComponent(proyId)}`;
        linkVerProyecto.classList.remove("hidden");
        linkVerProyecto.classList.add("inline-flex");
      }
      infoProyecto.innerHTML = `
          ✅ <strong>Proyecto creado:</strong> Ya está en ejecución como 
          <a href="proyecto-detalle.html?id=${encodeURIComponent(proyId)}" class="underline font-bold text-emerald-900">
            ${escapeHtml(op.proyectos?.nombre || "Ver Proyecto")} →
          </a>`;
    } else if (op.etapa === "ganada" && puedeEnviarAProyecto) {
      bannerGanada.classList.remove("hidden");
      btnConvertir.classList.remove("hidden");
      if (linkVerProyecto) {
        linkVerProyecto.classList.add("hidden");
        linkVerProyecto.classList.remove("inline-flex");
      }
      infoProyecto.textContent = "Esta cotización ha sido adjudicada. Puedes pasarla a ejecución operativa en el módulo de Proyectos con un solo clic.";
    } else {
      bannerGanada.classList.add("hidden");
    }

    if (op.etapa === "perdida" || op.etapa === "descartada") {
      contPerdida.classList.remove("hidden");
    } else {
      contPerdida.classList.add("hidden");
    }

    // Permiso de eliminación manual (Super Usuario o Jefe/Director Comercial)
    if (btnEliminar) {
      const esDueno = op.responsable_id === usuarioActualId || op.creado_por === usuarioActualId;
      const puedeEliminar = puedeEditarCRM && (esAdminCrm || (op.etapa === "perdida" && esDueno));
      btnEliminar.classList.toggle("hidden", !puedeEliminar);
      btnEliminar.textContent = op.etapa === "perdida" ? "Eliminar oportunidad perdida" : "Eliminar Oportunidad";
    }

    renderArchivosCrmDrawer(op);

    // Valores de oferta (estimado vs antes/con impuestos cuando Pre-venta cargó archivo o envió)
    const valorLabelEl = document.getElementById("drawer-valor-label");
    const valorConWrapEl = document.getElementById("drawer-valor-con-impuestos-wrap");
    const valorConInpEl = document.getElementById("drawer-valor-con-impuestos");
    const valsOf = oferta && typeof obtenerValoresOferta === "function" ? obtenerValoresOferta(oferta) : { antesImpuestos: 0, conImpuestos: 0, definido: false };
    const tieneArchivoOf = Boolean(
      oferta &&
        (oferta.archivo_cotizacion_path ||
          (typeof obtenerPdfDeOferta === "function" && obtenerPdfDeOferta(oferta).path) ||
          ["enviado_comercial", "enviado_cliente"].includes(oferta.estado) ||
          valsOf.definido)
    );
    if (tieneArchivoOf) {
      if (valorLabelEl) valorLabelEl.textContent = "Valor de oferta antes de impuestos (COP)";
      if (valsOf.antesImpuestos > 0) {
        establecerValorMoneda(document.getElementById("drawer-valor"), valsOf.antesImpuestos);
      }
      if (valorConWrapEl) valorConWrapEl.classList.remove("hidden");
      if (valorConInpEl) {
        valorConInpEl.value = valsOf.conImpuestos > 0 ? formatoMoneda(valsOf.conImpuestos) : "Por definir";
      }
    } else {
      if (valorLabelEl) valorLabelEl.textContent = "Valor estimado de la Oferta (COP)";
      if (valorConWrapEl) valorConWrapEl.classList.add("hidden");
      if (valorConInpEl) valorConInpEl.value = "";
    }

    // Banner Oferta Pre-venta vinculada
    const ofertaBadge = document.getElementById("drawer-oferta-estado-badge");
    const ofertaInfo = document.getElementById("drawer-oferta-info");
    const btnEnviarPreventa = document.getElementById("btn-enviar-preventa");
    const linkVerOferta = document.getElementById("link-ver-oferta");

    if (ofertaBadge && ofertaInfo && btnEnviarPreventa && linkVerOferta) {
      if (oferta) {
        const est = ESTADOS_OFERTA[oferta.estado] || ESTADOS_OFERTA.levantamiento;
        const pdfInfo = typeof obtenerPdfDeOferta === "function" ? obtenerPdfDeOferta(oferta) : { path: null, nombre: null };
        ofertaBadge.textContent = est.label;
        ofertaBadge.className = `rounded-full border px-2 py-0.5 text-[10px] font-bold ${est.badge}`;
        ofertaBadge.classList.remove("hidden");
        const extrasTxt = [
          pdfInfo.nombre ? `PDF: ${pdfInfo.nombre}` : "",
          oferta.archivo_cotizacion_nombre ? `Excel: ${oferta.archivo_cotizacion_nombre}` : "",
        ].filter(Boolean);
        ofertaInfo.textContent = `Vinculada a "${oferta.titulo || op.titulo}"${extrasTxt.length ? ` · ${extrasTxt.join(" · ")}` : ""}.`;
        btnEnviarPreventa.classList.add("hidden");
        const btnVerPdf = document.getElementById("btn-crm-ver-pdf");
        if (btnVerPdf) {
          btnVerPdf.classList.toggle("hidden", !pdfInfo.path);
          btnVerPdf.classList.toggle("inline-flex", Boolean(pdfInfo.path));
        }
        linkVerOferta.href = `ofertas.html?id=${encodeURIComponent(oferta.id)}`;
        linkVerOferta.classList.toggle("hidden", !puedeVerPreventa);
        linkVerOferta.classList.toggle("inline-flex", puedeVerPreventa);
      } else {
        ofertaBadge.classList.add("hidden");
        ofertaInfo.textContent = "Esta oportunidad se sincroniza automáticamente con Pre-venta al avanzar a Preforecast o Cotización.";
        btnEnviarPreventa.classList.toggle("hidden", !puedeEditarCRM);
        const btnVerPdf = document.getElementById("btn-crm-ver-pdf");
        if (btnVerPdf) {
          btnVerPdf.classList.add("hidden");
          btnVerPdf.classList.remove("inline-flex");
        }
        linkVerOferta.classList.add("hidden");
        linkVerOferta.classList.remove("inline-flex");
      }
    }
  }

  function renderArchivosCrmDrawer(op) {
    const oferta = op?._oferta || null;
    const adj = Array.isArray(oferta?.adjuntos) ? oferta.adjuntos : [];
    const docsCierreWrap = document.getElementById("crm-docs-cierre-wrap");
    const docsCierreLista = document.getElementById("crm-docs-cierre-lista");
    const adjLista = document.getElementById("crm-adjuntos-lista");
    const proyId = obtenerProyectoIdOp(op);

    if (docsCierreWrap && docsCierreLista) {
      const mostrarCierre = op?.etapa === "ganada" || Boolean(proyId);
      docsCierreWrap.classList.toggle("hidden", !mostrarCierre);
      if (mostrarCierre) {
        const docsCierre = adj
          .map((a, i) => ({ a, i }))
          .filter(({ a }) => a && a.tipo === "doc_cierre" && a.storage_path);
        docsCierreLista.innerHTML = docsCierre.length
          ? docsCierre
              .map(
                ({ a, i }) => `
              <div class="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs">
                <button type="button" data-crm-file-dl="${i}" class="flex items-center gap-1.5 font-medium text-emerald-900 hover:underline truncate text-left">
                  <span class="material-symbols-outlined text-[15px] text-emerald-600">description</span>
                  <span class="truncate">${escapeHtml(a.nombre || "Documento")}</span>
                  ${a.subido_por_nombre ? `<span class="text-[10px] text-gray-400">· ${escapeHtml(a.subido_por_nombre)}</span>` : ""}
                </button>
                ${puedeEditarCRM ? `<button type="button" data-crm-file-del="${i}" class="text-gray-400 hover:text-red-600" title="Eliminar archivo"><span class="material-symbols-outlined text-[16px]">delete</span></button>` : ""}
              </div>`
              )
              .join("")
          : `<p class="text-[11px] text-emerald-800/70">Sin documentos de cierre cargados todavía.</p>`;
      }
    }

    if (adjLista) {
      const adjComp = adj
        .map((a, i) => ({ a, i }))
        .filter(({ a }) => a && a.tipo === "adjunto_archivo" && a.storage_path);
      adjLista.innerHTML = adjComp.length
        ? adjComp
            .map(
              ({ a, i }) => `
            <div class="flex items-center justify-between gap-2 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs">
              <button type="button" data-crm-file-dl="${i}" class="flex items-center gap-1.5 font-medium text-primary hover:underline truncate text-left">
                <span class="material-symbols-outlined text-[15px]">attach_file</span>
                <span class="truncate">${escapeHtml(a.nombre || "Archivo")}</span>
              </button>
              ${puedeEditarCRM ? `<button type="button" data-crm-file-del="${i}" class="text-gray-400 hover:text-red-600" title="Eliminar archivo"><span class="material-symbols-outlined text-[16px]">delete</span></button>` : ""}
            </div>`
            )
            .join("")
        : `<p class="text-[11px] text-gray-400">Sin archivos complementarios adjuntos.</p>`;
    }
  }

  async function descargarArchivoCrm(path, nombre = "archivo") {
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

  async function subirArchivosCrm(files, tipoAdjunto = "adjunto_archivo") {
    if (!oportunidadActual || !files?.length || !puedeEditarCRM) return;
    try {
      const oferta = oportunidadActual._oferta?.id
        ? oportunidadActual._oferta
        : await asegurarOfertaPreventa(oportunidadActual, { silencioso: false });
      if (!oferta?.id) return mostrarAviso("No se pudo vincular la oferta para guardar archivos.", "error");

      const carpeta = tipoAdjunto === "doc_cierre" ? "cierre" : "adjuntos";
      const adjActuales = Array.isArray(oferta.adjuntos) ? [...oferta.adjuntos] : [];
      let subidos = 0;

      for (const file of files) {
        const cleanName = file.name.replace(/[^\w.\-]+/g, "_");
        const storagePath = `ofertas/${oferta.id}/${carpeta}/${Date.now()}_${cleanName}`;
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
        .eq("id", oferta.id);
      if (errDb) throw errDb;

      oferta.adjuntos = adjActuales;
      oportunidadActual._oferta = oferta;
      renderArchivosCrmDrawer(oportunidadActual);
      mostrarAviso(`${subidos} archivo(s) cargado(s).`, "exito");
      await cargarDatos();
      if (oportunidadActual?.id) {
        const refreshed = oportunidades.find((x) => x.id === oportunidadActual.id);
        if (refreshed) {
          oportunidadActual = refreshed;
          renderArchivosCrmDrawer(oportunidadActual);
        }
      }
    } catch (err) {
      manejarError(err, "No se pudieron subir los archivos");
    }
  }

  async function eliminarArchivoCrm(idx) {
    if (!oportunidadActual?._oferta?.id || !puedeEditarCRM) return;
    const oferta = oportunidadActual._oferta;
    const adjActuales = Array.isArray(oferta.adjuntos) ? [...oferta.adjuntos] : [];
    const item = adjActuales[idx];
    if (!item) return;
    if (!confirm(`¿Eliminar el archivo "${item.nombre}"?`)) return;
    try {
      if (item.storage_path && typeof eliminarArchivoStorageSeguro === "function") {
        await eliminarArchivoStorageSeguro(item.storage_path, "documentos");
      }
      adjActuales.splice(idx, 1);
      const { error } = await window.sb
        .from("crm_ofertas_preventa")
        .update({ adjuntos: adjActuales, updated_at: new Date().toISOString() })
        .eq("id", oferta.id);
      if (error) throw error;
      oferta.adjuntos = adjActuales;
      renderArchivosCrmDrawer(oportunidadActual);
      mostrarAviso("Archivo eliminado.", "info");
      await cargarDatos();
    } catch (err) {
      manejarError(err, "No se pudo eliminar el archivo");
    }
  }

  async function marcarOfertaGanadaYNotificar(op) {
    if (!op) return;
    const ahoraIso = new Date().toISOString();
    let oferta = op._oferta?.id ? op._oferta : await asegurarOfertaPreventa(op, { silencioso: true });
    if (oferta?.id) {
      try {
        await window.sb
          .from("crm_ofertas_preventa")
          .update({ estado: "ganada", updated_at: ahoraIso })
          .eq("id", oferta.id);
        oferta.estado = "ganada";
        op._oferta = oferta;
      } catch (e) { /* si la columna estado aún no tiene 'ganada' migrado, no bloquear */ }
    }
    const preventaId = op.preventa_responsable_id || oferta?.responsable_id || null;
    if (typeof window.PCT_NOTIFICAR === "function") {
      await window.PCT_NOTIFICAR({
        tipo: "oferta_ganada",
        titulo: `Oferta ganada: ${op.titulo}`,
        mensaje: `${profile?.nombre_completo || "Comercial"} marcó la oportunidad como Cerrado Ganado. Ya pueden cargar el Excel y documentación del proyecto.`,
        url: oferta?.id ? `ofertas.html?id=${oferta.id}` : `crm.html?id=${op.id}`,
        usuario_destino: preventaId,
        rol_destino: preventaId ? [] : ["preventa", "director_comercial", "director_proyectos"],
      });
    }
  }

  async function asegurarOfertaPreventa(op, { silencioso = true } = {}) {
    if (!op || !op.id) return null;
    if (op._oferta?.id) return op._oferta;
    if (ofertasCreandoEnCurso.has(op.id)) return null;
    ofertasCreandoEnCurso.add(op.id);

    try {
      // 1. Verificar idempotencia en BD por oportunidad_id (nunca duplicar)
      let existente = null;
      const resExistExt = await window.sb
        .from("crm_ofertas_preventa")
        .select("id, oportunidad_id, estado, titulo, empresa_id, archivo_cotizacion_path, archivo_cotizacion_nombre, trm_oferta, adjuntos, proyecto_id")
        .eq("oportunidad_id", op.id)
        .limit(1)
        .maybeSingle();
      if (!resExistExt.error) {
        existente = resExistExt.data;
      } else {
        const resExistMin = await window.sb
          .from("crm_ofertas_preventa")
          .select("id, oportunidad_id, estado, titulo, empresa_id, adjuntos")
          .eq("oportunidad_id", op.id)
          .limit(1)
          .maybeSingle();
        if (!resExistMin.error) existente = resExistMin.data;
      }

      if (existente) {
        if (!op.oferta_preventa_id) {
          try {
            await window.sb
              .from("crm_oportunidades")
              .update({ oferta_preventa_id: existente.id, updated_at: new Date().toISOString() })
              .eq("id", op.id);
          } catch (eLink) { /* silencioso */ }
        }
        op._oferta = existente;
        op.oferta_preventa_id = existente.id;
        return existente;
      }

      // 2. Crear oferta en Pre-venta automáticamente
      const estadoInicial = op.etapa === "cotizacion" ? "en_proceso" : "levantamiento";
      const comercialOwner = op.responsable_id || op.creado_por || usuarioActualId || null;
      const preventaOwner = op.preventa_responsable_id || comercialOwner;
      const relevoInicial = [
        {
          fecha: new Date().toISOString(),
          de_estado: null,
          a_estado: estadoInicial,
          de_responsable_id: null,
          a_responsable_id: preventaOwner,
          nota: "Creada automáticamente desde CRM Comercial",
          usuario_id: usuarioActualId || null,
        },
      ];

      const payloadBase = {
        oportunidad_id: op.id,
        titulo: op.titulo,
        cliente_id: op.cliente_id || null,
        empresa_id: op.empresa_id || null,
        responsable_id: preventaOwner,
        estado: estadoInicial,
        prioridad: op.prioridad || "media",
        valor_estimado: Number(op.valor_estimado || 0),
        fecha_limite: op.fecha_cierre_estimada || null,
        descripcion: op.descripcion || null,
        historial_relevos: relevoInicial,
        creado_por: usuarioActualId || null,
      };
      const payloadConDestino = { ...payloadBase, comercial_destino_id: comercialOwner };

      let { data: nuevaOferta, error: errOferta } = await window.sb
        .from("crm_ofertas_preventa")
        .insert(payloadConDestino)
        .select()
        .single();

      if (
        errOferta &&
        (errOferta.code === "42703" ||
          errOferta.code === "PGRST204" ||
          /comercial_destino_id|column|schema cache/i.test(String(errOferta.message || "")))
      ) {
        const retry = await window.sb.from("crm_ofertas_preventa").insert(payloadBase).select().single();
        nuevaOferta = retry.data;
        errOferta = retry.error;
      }

      if (errOferta) throw errOferta;

      await window.sb
        .from("crm_oportunidades")
        .update({
          oferta_preventa_id: nuevaOferta.id,
          updated_at: new Date().toISOString(),
        })
        .eq("id", op.id);

      op._oferta = nuevaOferta;
      op.oferta_preventa_id = nuevaOferta.id;
      return nuevaOferta;
    } catch (err) {
      if (!silencioso) throw err;
      console.warn("No se pudo sincronizar automáticamente la oferta Pre-venta:", err);
      return null;
    } finally {
      ofertasCreandoEnCurso.delete(op.id);
    }
  }

  async function marcarComoEnviadaAlCliente() {
    if (!oportunidadActual) return;
    const btn = document.getElementById("btn-marcar-enviada-cliente");
    const textoOrig = btn ? btn.innerHTML : "";
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Actualizando...";
    }

    try {
      const ahoraIso = new Date().toISOString();
      const nuevaProb = Math.max(Number(oportunidadActual.probabilidad || 0), 70);
      const { error } = await window.sb
        .from("crm_oportunidades")
        .update({
          etapa: "negociacion",
          probabilidad: nuevaProb,
          updated_at: ahoraIso,
        })
        .eq("id", oportunidadActual.id);
      if (error) throw error;

      try {
        await window.sb.from("crm_actividades").insert({
          oportunidad_id: oportunidadActual.id,
          tipo: "correo",
          titulo: "Oferta enviada al cliente",
          descripcion: "Marcada como Enviada al cliente desde el CRM Comercial.",
          creado_por: usuarioActualId || null,
        });
      } catch (eAct) { /* no bloqueante */ }

      oportunidadActual.etapa = "negociacion";
      oportunidadActual.probabilidad = nuevaProb;
      document.getElementById("drawer-etapa").value = "negociacion";
      document.getElementById("drawer-probabilidad").value = nuevaProb;
      document.getElementById("drawer-probabilidad-badge").textContent = `${nuevaProb}%`;
      actualizarEstadoBanners(oportunidadActual);
      await cargarActividades(oportunidadActual.id);
      mostrarAviso("Oportunidad marcada como Enviada al cliente.", "exito");
      await cargarDatos();
    } catch (err) {
      manejarError(err, "No se pudo marcar como enviada al cliente");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = textoOrig;
      }
    }
  }

  async function enviarAOfertasPreventa() {
    if (!oportunidadActual) return;
    const op = oportunidadActual;
    if (op._oferta || op.oferta_preventa_id) {
      mostrarAviso("Esta oportunidad ya tiene una oferta vinculada", "info");
      return;
    }

    const btn = document.getElementById("btn-enviar-preventa");
    const textoOrig = btn ? btn.innerHTML : "";
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Enviando...";
    }

    try {
      const nuevaOferta = await asegurarOfertaPreventa(op, { silencioso: false });
      if (!nuevaOferta) return;

      if (typeof window.PCT_NOTIFICAR === "function") {
        if (op.preventa_responsable_id && op.preventa_responsable_id !== usuarioActualId) {
          await window.PCT_NOTIFICAR({
            tipo: "oferta",
            titulo: "Nueva solicitud de Pre-venta asignada",
            mensaje: `Se envió la oportunidad "${op.titulo}" para cotización técnica.`,
            url: `ofertas.html?id=${encodeURIComponent(nuevaOferta.id)}`,
            usuario_destino: op.preventa_responsable_id,
          });
        } else if (!op.preventa_responsable_id) {
          await window.PCT_NOTIFICAR({
            tipo: "oferta",
            titulo: "Nueva solicitud de Pre-venta disponible",
            mensaje: `Se envió la oportunidad "${op.titulo}" a Ofertas Pre-venta.`,
            url: `ofertas.html?id=${encodeURIComponent(nuevaOferta.id)}`,
            rol_destino: ["preventa", "director_comercial", "director_proyectos"],
          });
        }
      }

      try {
        await window.sb.from("crm_actividades").insert({
          oportunidad_id: op.id,
          tipo: "tarea",
          titulo: "Enviada a Ofertas Pre-venta",
          descripcion: `Se vinculó la oferta en Pre-venta.`,
          creado_por: usuarioActualId || null,
        });
      } catch (eAct) { /* no bloqueante */ }

      oportunidadActual._oferta = nuevaOferta;
      oportunidadActual.oferta_preventa_id = nuevaOferta.id;
      actualizarEstadoBanners(oportunidadActual);
      mostrarAviso("Oportunidad vinculada en Ofertas Pre-venta.", "exito");
      await cargarDatos();
    } catch (err) {
      manejarError(err, "No se pudo enviar a Ofertas Pre-venta");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = textoOrig;
      }
    }
  }

  // 10. Cargar y registrar actividades (Bitácora Asana)
  async function cargarActividades(oportunidadId) {
    const feed = document.getElementById("drawer-actividades-feed");
    feed.innerHTML = '<p class="text-xs text-gray-400 text-center py-2">Cargando bitácora…</p>';

    const { data, error } = await window.sb
      .from("crm_actividades")
      .select("*, profiles:creado_por(nombre_completo)")
      .eq("oportunidad_id", oportunidadId)
      .order("created_at", { ascending: false });

    if (error) {
      console.error(error);
      feed.innerHTML = '<p class="text-xs text-rose-500 text-center">Error al cargar bitácora</p>';
      return;
    }

    if (!data || data.length === 0) {
      feed.innerHTML = '<p class="text-xs text-gray-400 text-center py-2">Sin notas o seguimientos registrados aún.</p>';
      return;
    }

    feed.innerHTML = data
      .map((act) => {
        const icono = ICONOS_ACTIVIDAD[act.tipo] || "event_note";
        const autor = act.profiles?.nombre_completo || "Usuario";
        return `
        <div class="flex items-start gap-3 rounded-lg border border-gray-100 bg-white p-3 shadow-sm text-xs">
          <div class="flex h-7 w-7 items-center justify-center rounded-full bg-primary/10 text-primary flex-shrink-0">
            <span class="material-symbols-outlined text-[16px]">${icono}</span>
          </div>
          <div class="flex-1 space-y-1">
            <div class="flex items-center justify-between">
              <span class="font-bold text-gray-800">${escapeHtml(act.titulo)}</span>
              <span class="text-[10px] text-gray-400">${formatoFecha(act.created_at)}</span>
            </div>
            ${act.descripcion ? `<p class="text-gray-600 text-[11px] whitespace-pre-line leading-relaxed">${escapeHtml(act.descripcion)}</p>` : ""}
            <p class="text-[10px] text-gray-400">Por ${escapeHtml(autor)}</p>
          </div>
        </div>`;
      })
      .join("");
  }

  async function agregarActividad() {
    if (!oportunidadActual) return;
    const tipo = document.getElementById("actividad-tipo").value;
    const titulo = document.getElementById("actividad-titulo").value.trim();
    const descripcion = document.getElementById("actividad-descripcion").value.trim();

    if (!titulo) {
      mostrarAviso("Escribe un título breve para la actividad", "error");
      return;
    }

    const btn = document.getElementById("btn-agregar-actividad");
    const textoOrig = btn ? btn.textContent : "";
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Registrando...";
    }

    try {
      const { error } = await window.sb.from("crm_actividades").insert({
        oportunidad_id: oportunidadActual.id,
        tipo,
        titulo,
        descripcion: descripcion || null,
        creado_por: usuarioActualId || null,
      });

      if (error) throw error;

      document.getElementById("actividad-titulo").value = "";
      document.getElementById("actividad-descripcion").value = "";
      mostrarAviso("Actividad registrada", "exito");
      cargarActividades(oportunidadActual.id);
    } catch (err) {
      manejarError(err, "No se pudo registrar la actividad");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = textoOrig;
      }
    }
  }

  // 11. Guardar Cambios en la Oportunidad
  async function guardarOportunidad() {
    if (!oportunidadActual) return;

    const titulo = document.getElementById("drawer-titulo").value.trim();
    if (!titulo) return mostrarAviso("El título no puede estar vacío", "error");
    const drawerPanelVal = document.getElementById("drawer-panel");
    if (typeof validarFormularioContenedor === "function" && drawerPanelVal && !validarFormularioContenedor(drawerPanelVal).ok) return;

    const etapa = document.getElementById("drawer-etapa").value;
    const etapaAnterior = oportunidadActual.etapa;
    const prevRespId = oportunidadActual.responsable_id || null;
    const prevPrevId = oportunidadActual.preventa_responsable_id || null;
    const prevInteresados = new Set(Array.isArray(oportunidadActual.interesados) ? oportunidadActual.interesados.filter(Boolean) : []);
    if (!puedeEditarCRM) return mostrarAviso("Modo solo lectura.", "error");

    const btn = document.getElementById("btn-drawer-guardar");
    const textoOrig = btn ? btn.textContent : "";
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Guardando...";
    }

    try {
      const cliente_id = document.getElementById("drawer-cliente").value || null;
      const contactoRaw = document.getElementById("drawer-contacto").value.trim();
      const contacto_telefono = document.getElementById("drawer-telefono")?.value.trim() || null;
      const responsable_id = verTodoCRM
        ? document.getElementById("drawer-responsable").value || null
        : oportunidadActual.responsable_id || usuarioActualId || null;
      const preventa_responsable_id = document.getElementById("drawer-preventa")?.value || null;
      const tipo_servicio = document.getElementById("drawer-servicio").value;
      const prioridad = document.getElementById("drawer-prioridad").value;
      const fecha_cierre_estimada = document.getElementById("drawer-fecha").value || null;
      const fecha_ultima_visita = document.getElementById("drawer-ultima-visita")?.value || null;
      const clasificacion_forecast = document.getElementById("drawer-forecast")?.value || null;
      const tipo_cliente_oportunidad = document.getElementById("drawer-tipo-cliente")?.value || null;
      const descripcion = document.getElementById("drawer-descripcion").value.trim() || null;
      const motivo_perdida = document.getElementById("drawer-motivo-perdida").value.trim() || null;
      const valor_estimado = valorMoneda(document.getElementById("drawer-valor"));
      const probabilidad = Number(document.getElementById("drawer-probabilidad").value);

      const esUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(contactoRaw);
      const contacto_id = esUuid ? contactoRaw : null;
      const contacto_nombre = esUuid ? null : (contactoRaw || null);

      const payloadUpdate = {
        titulo,
        etapa,
        cliente_id,
        contacto_id,
        contacto_nombre,
        contacto_telefono,
        responsable_id,
        preventa_responsable_id,
        tipo_servicio,
        prioridad,
        fecha_cierre_estimada,
        fecha_ultima_visita,
        clasificacion_forecast,
        tipo_cliente_oportunidad,
        descripcion,
        motivo_perdida,
        valor_estimado,
        probabilidad,
        interesados: [...interesadosActuales],
        updated_at: new Date().toISOString(),
      };

      let { error } = await window.sb
        .from("crm_oportunidades")
        .update(payloadUpdate)
        .eq("id", oportunidadActual.id);

      let avisoMigracionPendiente = false;
      if (error) {
        const msgErr = `${error.code || ""} ${error.message || ""} ${error.details || ""}`.toLowerCase();
        if (
          msgErr.includes("clasificacion_forecast") ||
          msgErr.includes("tipo_cliente_oportunidad") ||
          msgErr.includes("fecha_ultima_visita") ||
          msgErr.includes("interesados") ||
          msgErr.includes("preventa_responsable_id") ||
          msgErr.includes("42703") ||
          msgErr.includes("pgrst204")
        ) {
          const {
            clasificacion_forecast: _omitFor,
            tipo_cliente_oportunidad: _omitTipoCli,
            fecha_ultima_visita: _omitUltVis,
            ...payloadSinComite
          } = payloadUpdate;
          let retry = await window.sb
            .from("crm_oportunidades")
            .update(payloadSinComite)
            .eq("id", oportunidadActual.id);
          if (retry.error) {
            const { interesados: _omitInt, preventa_responsable_id: _omitPrev, ...payloadCompat } = payloadSinComite;
            retry = await window.sb
              .from("crm_oportunidades")
              .update(payloadCompat)
              .eq("id", oportunidadActual.id);
          }
          error = retry.error;
          if (!error) avisoMigracionPendiente = true;
        }
      }

      if (error) throw error;

      oportunidadActual.interesados = avisoMigracionPendiente ? oportunidadActual.interesados || [] : [...interesadosActuales];
      oportunidadActual.preventa_responsable_id = avisoMigracionPendiente
        ? oportunidadActual.preventa_responsable_id || null
        : preventa_responsable_id;

      if (etapa === "ganada" && etapaAnterior !== "ganada") {
        await marcarOfertaGanadaYNotificar({
          ...oportunidadActual,
          titulo,
          cliente_id,
          empresa_id: oportunidadActual.empresa_id || null,
          preventa_responsable_id: oportunidadActual.preventa_responsable_id,
          valor_estimado,
          fecha_cierre_estimada,
          descripcion,
        });
      } else if (ETAPAS_AUTO_PREVENTA.includes(etapa)) {
        await asegurarOfertaPreventa(
          {
            ...oportunidadActual,
            titulo,
            etapa,
            cliente_id,
            responsable_id,
            preventa_responsable_id: oportunidadActual.preventa_responsable_id,
            prioridad,
            valor_estimado,
            fecha_cierre_estimada,
            descripcion,
          },
          { silencioso: true }
        );
      }

      // Sincronizar preventa_responsable_id con la oferta vinculada si cambió
      const linkedOfId = oportunidadActual.oferta_preventa_id || oportunidadActual._oferta?.id || null;
      if (linkedOfId && preventa_responsable_id !== prevPrevId) {
        try {
          await window.sb
            .from("crm_ofertas_preventa")
            .update({ responsable_id: preventa_responsable_id, updated_at: new Date().toISOString() })
            .eq("id", linkedOfId);
        } catch (eSyncPrev) { /* no bloqueante */ }
      }

      // Notificar asignaciones / reasignaciones (comercial, preventa e interesados nuevos)
      if (typeof window.PCT_NOTIFICAR === "function") {
        if (responsable_id && responsable_id !== prevRespId && responsable_id !== usuarioActualId) {
          await window.PCT_NOTIFICAR({
            tipo: "oferta",
            titulo: "Oportunidad asignada en CRM",
            mensaje: `Se te asignó la oportunidad "${titulo}".`,
            url: `crm.html?id=${encodeURIComponent(oportunidadActual.id)}`,
            usuario_destino: responsable_id,
          });
        }
        if (preventa_responsable_id && preventa_responsable_id !== prevPrevId && preventa_responsable_id !== usuarioActualId) {
          await window.PCT_NOTIFICAR({
            tipo: "oferta",
            titulo: "Solicitud de Pre-venta asignada",
            mensaje: `Se te asignó la cotización técnica de "${titulo}".`,
            url: linkedOfId ? `ofertas.html?id=${encodeURIComponent(linkedOfId)}` : `crm.html?id=${encodeURIComponent(oportunidadActual.id)}`,
            usuario_destino: preventa_responsable_id,
          });
        }
        const nuevosInteresados = interesadosActuales.filter(
          (uid) => uid && !prevInteresados.has(uid) && uid !== usuarioActualId && uid !== responsable_id && uid !== preventa_responsable_id
        );
        for (const uidInt of nuevosInteresados) {
          await window.PCT_NOTIFICAR({
            tipo: "oferta",
            titulo: "Agregado como interesado en oportunidad",
            mensaje: `Ahora haces seguimiento a "${titulo}".`,
            url: `crm.html?id=${encodeURIComponent(oportunidadActual.id)}`,
            usuario_destino: uidInt,
          });
        }
      }

      mostrarAviso(
        avisoMigracionPendiente
          ? "Cambios guardados. Ejecuta sql/migracion_2026-12_reunion20_ajustes.sql en Supabase para guardar Forecast, Tipo de cliente y Última visita."
          : "Oportunidad actualizada con éxito",
        avisoMigracionPendiente ? "info" : "exito"
      );
      cerrarDrawer();
      cargarDatos();
    } catch (err) {
      manejarError(err, "No se pudo guardar la oportunidad");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = textoOrig;
      }
    }
  }

  // 12. Puente de Cierre Ganado → Nuevo Proyecto (1 solo paso con Excel + Documentos)
  function obtenerExcelDeOfertaVinculada(oferta) {
    if (!oferta) return { path: null, nombre: null };
    if (oferta.archivo_cotizacion_path) {
      return { path: oferta.archivo_cotizacion_path, nombre: oferta.archivo_cotizacion_nombre || "Cotizacion.xlsx" };
    }
    const adj = Array.isArray(oferta.adjuntos) ? oferta.adjuntos.find((a) => a && a.storage_path) : null;
    if (adj) return { path: adj.storage_path, nombre: adj.nombre || "Cotizacion.xlsx" };
    return { path: null, nombre: null };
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

  function actualizarEstadoSubmitPuente() {
    const reqBanner = document.getElementById("puente-oferta-requerida-banner");
    const reqBadge = document.getElementById("puente-excel-obligatorio-badge");
    const excelBox = document.getElementById("puente-excel-box");
    const btnSubmit = document.getElementById("btn-puente-submit");
    const tieneOferta = Boolean(puenteArchivoFile) || oportunidadTieneOfertaAdjunta(puenteOportunidad);

    if (reqBanner) reqBanner.classList.toggle("hidden", tieneOferta);
    if (reqBadge) reqBadge.classList.toggle("hidden", tieneOferta);
    if (excelBox) {
      excelBox.classList.toggle("border-amber-300", !tieneOferta);
      excelBox.classList.toggle("bg-amber-50/40", !tieneOferta);
      excelBox.classList.toggle("border-indigo-200", tieneOferta);
      excelBox.classList.toggle("bg-indigo-50/50", tieneOferta);
    }
    if (btnSubmit) {
      btnSubmit.disabled = !tieneOferta;
    }
  }

  async function abrirModalPuenteProyecto(op) {
    if (!op) return;
    if (obtenerProyectoIdOp(op)) {
      mostrarAviso("Esta oportunidad ya tiene un proyecto vinculado.", "info");
      return;
    }
    puenteOportunidad = op;
    puenteExcelData = null;
    puenteArchivoFile = null;

    const inpExcel = document.getElementById("puente-excel");
    const inpDocs = document.getElementById("puente-docs");
    const docsLista = document.getElementById("puente-docs-lista");
    const prevEl = document.getElementById("puente-excel-preview");
    if (inpExcel) inpExcel.value = "";
    if (inpDocs) inpDocs.value = "";
    if (docsLista) docsLista.textContent = "";
    if (prevEl) {
      prevEl.classList.add("hidden");
      prevEl.innerHTML = "";
    }

    const esDesdeDrawer = oportunidadActual && oportunidadActual.id === op.id;
    const nombreBase = (esDesdeDrawer ? document.getElementById("drawer-titulo")?.value.trim() : "") || op.titulo || "";
    const clienteBase = (esDesdeDrawer ? document.getElementById("drawer-cliente")?.value : "") || op.cliente_id || "";
    const empresaBase = op.empresa_id || op._oferta?.empresa_id || "";
    const valorBase =
      (esDesdeDrawer ? valorMoneda(document.getElementById("drawer-valor")) : 0) ||
      Number(op.valor_estimado || op.costo_estimado || 0);

    document.getElementById("puente-nombre").value = nombreBase;
    document.getElementById("puente-cliente").value = clienteBase;
    document.getElementById("puente-empresa").value = empresaBase;
    establecerValorMoneda(document.getElementById("puente-valor"), valorBase);
    document.getElementById("puente-tipo-contrato").value = "aiu";
    document.getElementById("puente-categoria").value = "Instalación / Proyecto";

    const docsCierreExist = op._oferta && typeof obtenerDocsCierreDeOferta === "function" ? obtenerDocsCierreDeOferta(op._oferta) : [];
    if (docsLista && docsCierreExist.length) {
      docsLista.textContent = `Incluye ${docsCierreExist.length} documento(s) de cierre ya cargados: ${docsCierreExist.map((d) => d.nombre).join(", ")}`;
    }

    const banner = document.getElementById("puente-oferta-banner");
    const { path, nombre } = obtenerExcelDeOfertaVinculada(op._oferta);
    if (path && banner) {
      banner.classList.remove("hidden");
      banner.textContent = `⏳ Descargando Excel adjunto desde Oferta Pre-venta (${nombre})...`;
    } else if (banner) {
      banner.classList.add("hidden");
    }

    actualizarEstadoSubmitPuente();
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
          banner.innerHTML = `✅ <strong>Excel de Oferta Pre-venta cargado automáticamente:</strong> ${escapeHtml(nombre)}. Puedes reemplazarlo abajo si deseas.`;
        }
        mostrarPreviewPuente(puenteExcelData, nombre);
        actualizarEstadoSubmitPuente();
      } catch (err) {
        if (banner) {
          banner.textContent = `ℹ️ La oferta vinculada tiene "${nombre}", pero no se pudo descargar automáticamente. Puedes cargarlo manualmente abajo.`;
        }
        actualizarEstadoSubmitPuente();
      }
    }
  }

  function cerrarModalPuente() {
    document.getElementById("modal-puente-proyecto")?.classList.add("hidden");
    puenteOportunidad = null;
    puenteExcelData = null;
    puenteArchivoFile = null;
  }

  async function ejecutarPuenteProyecto(e) {
    e.preventDefault();
    const op = puenteOportunidad;
    if (!op) return;
    if (obtenerProyectoIdOp(op)) {
      mostrarAviso("Esta oportunidad ya tiene un proyecto vinculado.", "info");
      cerrarModalPuente();
      return;
    }

    if (!puenteArchivoFile && !oportunidadTieneOfertaAdjunta(op)) {
      actualizarEstadoSubmitPuente();
      return mostrarAviso("Debes adjuntar la oferta comercial (Excel) antes de pasar a Ganado y crear el proyecto.", "error");
    }

    const nombre = document.getElementById("puente-nombre").value.trim();
    if (!nombre) return mostrarAviso("Escribe el nombre del proyecto.", "error");

    const btn = document.getElementById("btn-puente-submit");
    const textoOrig = btn ? btn.innerHTML : "";
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Creando proyecto...";
    }

    try {
      const clienteId = document.getElementById("puente-cliente").value || op.cliente_id || null;
      const empresaId = document.getElementById("puente-empresa").value || op.empresa_id || null;
      const valorBase = valorMoneda(document.getElementById("puente-valor"));
      const tipoContrato = document.getElementById("puente-tipo-contrato").value || "aiu";
      const categoria = document.getElementById("puente-categoria").value || "Instalación / Proyecto";
      const hoyLocal = (() => {
        if (typeof fechaLocalISO === "function") return fechaLocalISO();
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      })();

      let proyectoId = null;
      let creadoPorRpc = false;
      let yaExistia = false;

      // 1. Crear proyecto (RPC transaccional primero, con fallback a insert directo)
      if (typeof window.sb?.rpc === "function") {
        try {
          const { data: rpcRes, error: rpcErr } = await window.sb.rpc("rpc_convertir_oportunidad_a_proyecto", {
            p_oportunidad_id: op.id,
            p_nombre: nombre,
            p_codigo: null,
          });
          if (!rpcErr && rpcRes?.proyecto_id) {
            proyectoId = rpcRes.proyecto_id;
            creadoPorRpc = true;
            yaExistia = rpcRes.ya_existia === true;
          }
        } catch (errRpc) { /* fallback */ }
      }

      if (yaExistia && proyectoId) {
        cerrarModalPuente();
        if (oportunidadActual) cerrarDrawer();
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
      const comercialRespId = op.responsable_id || op._oferta?.comercial_destino_id || op.creado_por || null;
      const comercialRespNombre =
        op.profiles?.nombre_completo ||
        perfiles.find((p) => p.id === comercialRespId)?.nombre_completo ||
        null;
      const fechaCotizacionAuto =
        extraInicio.fecha_cotizacion ||
        (op._oferta?.enviado_comercial_at || op._oferta?.created_at || op.created_at || "").slice(0, 10) ||
        null;
      const datosProyecto = {
        nombre,
        cliente_id: clienteId,
        empresa_id: empresaId,
        ciudad: extraInicio.ciudad || op.ciudad || null,
        fecha_cotizacion: fechaCotizacionAuto,
        comercial_responsable: comercialRespNombre,
        valor_antes_impuestos: valorBase,
        tipo_contrato: tipoContrato,
        tipo_proyecto: [categoria],
        estado: "sin_iniciar",
        fecha_inicio: hoyLocal,
        fecha_fin_estimada: op.fecha_cierre_estimada || null,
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
        const { data: nuevoProyecto, error: errProy } = await window.sb
          .from("proyectos")
          .insert(datosProyecto)
          .select()
          .single();
        if (errProy) throw errProy;
        proyectoId = nuevoProyecto.id;

        const { error: errUpdOp } = await window.sb
          .from("crm_oportunidades")
          .update({
            proyecto_id: proyectoId,
            etapa: "ganada",
            probabilidad: 100,
            updated_at: new Date().toISOString(),
          })
          .eq("id", op.id);
        if (errUpdOp) throw errUpdOp;

        await window.sb.from("crm_actividades").insert({
          oportunidad_id: op.id,
          tipo: "tarea",
          titulo: "🚀 Convertida en Proyecto Operativo",
          descripcion: `Se inició el proyecto "${nombre}" (ID: ${proyectoId}).`,
          creado_por: usuarioActualId || null,
        });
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

      // 2. Importar Cotización + Presupuesto de costos en 1 solo paso si se cargó Excel
      let itemsImportados = 0;
      if (puenteExcelData?.items?.length && window.PCT?.insertarItems) {
        itemsImportados = await window.PCT.insertarItems(proyectoId, puenteExcelData.items, 0);
      }

      // 2b. Vincular proyecto_id y marcar estado ganada en la oferta Pre-venta vinculada
      if (op._oferta?.id) {
        try {
          await window.sb
            .from("crm_ofertas_preventa")
            .update({ proyecto_id: proyectoId, estado: "ganada", updated_at: new Date().toISOString() })
            .eq("id", op._oferta.id);
        } catch (eOfProy) {
          try {
            await window.sb.from("crm_ofertas_preventa").update({ proyecto_id: proyectoId }).eq("id", op._oferta.id);
          } catch (eFallback) { /* silencioso */ }
        }
      }

      // 3. Subir documentos de cierre + Excel cotización a Storage y tabla documentos
      const docsInput = document.getElementById("puente-docs");
      const docsCat = document.getElementById("puente-docs-categoria")?.value || "orden_compra";
      const archivosSubir = [...(docsInput?.files || [])].map((f) => ({ file: f, categoria: docsCat }));
      if (puenteArchivoFile) {
        archivosSubir.push({ file: puenteArchivoFile, categoria: "cotizacion" });
      }
      let docsSubidos = 0;
      for (const { file, categoria: cat } of archivosSubir) {
        try {
          const ruta = `${proyectoId}/cierre/${Date.now()}_${file.name.replace(/[^\w.\-]+/g, "_")}`;
          const { error: errUp } = await window.sb.storage.from("documentos").upload(ruta, file, { upsert: true });
          if (errUp) continue;
          const url = window.sb.storage.from("documentos").getPublicUrl(ruta).data.publicUrl;
          const { error: errDocIns } = await window.sb.from("documentos").insert({
            proyecto_id: proyectoId,
            categoria: cat,
            nombre_archivo: file.name,
            url,
            subido_por: usuarioActualId || null,
          });
          if (!errDocIns) docsSubidos++;
        } catch (errDoc) {
          console.warn("No se pudo adjuntar documento de cierre:", errDoc);
        }
      }

      const docsCierrePrevios = op._oferta && typeof obtenerDocsCierreDeOferta === "function" ? obtenerDocsCierreDeOferta(op._oferta) : [];
      for (const docC of docsCierrePrevios) {
        try {
          const urlDoc = window.sb.storage.from("documentos").getPublicUrl(docC.storage_path).data.publicUrl;
          const { error: errDocC } = await window.sb.from("documentos").insert({
            proyecto_id: proyectoId,
            categoria: "otro",
            nombre_archivo: docC.nombre || "Documento de cierre",
            url: urlDoc,
            subido_por: docC.subido_por || usuarioActualId || null,
          });
          if (!errDocC) docsSubidos++;
        } catch (eDocPrev) { /* no bloqueante */ }
      }

      // 4. Notificación al Director de Proyectos, Dirección y Pre-venta
      if (typeof window.PCT_NOTIFICAR === "function") {
        await window.PCT_NOTIFICAR({
          tipo: "nuevo_proyecto",
          titulo: `Nuevo proyecto ganado: ${nombre}`,
          mensaje: `Creado desde CRM Comercial${itemsImportados ? ` · ${itemsImportados} filas cargadas` : ""}${docsSubidos ? ` · ${docsSubidos} documento(s)` : ""}. Pendiente asignación de coordinador.`,
          url: `proyecto-detalle.html?id=${proyectoId}`,
          rol_destino: ["director_proyectos", "super_usuario", "directivo"],
          proyecto_id: proyectoId,
        });
        const preventaNotifId = op.preventa_responsable_id || op._oferta?.responsable_id || null;
        await window.PCT_NOTIFICAR({
          tipo: "nuevo_proyecto",
          titulo: `Proyecto iniciado: ${nombre}`,
          mensaje: `La oportunidad ganada pasó a Proyectos.`,
          url: `proyecto-detalle.html?id=${proyectoId}`,
          usuario_destino: preventaNotifId,
          rol_destino: preventaNotifId ? [] : ["preventa", "director_comercial", "director_proyectos"],
          proyecto_id: proyectoId,
        });
      }

      cerrarModalPuente();
      if (oportunidadActual) cerrarDrawer();
      await cargarDatos();
      mostrarAviso(`¡Proyecto "${nombre}" creado${creadoPorRpc ? "" : " con éxito"}!`, "exito");

      if (window.PCT?.modal) {
        window.PCT.modal({
          titulo: "¡Proyecto creado en 1 paso!",
          html: `<p class="text-sm text-gray-700">El proyecto <strong>${escapeHtml(nombre)}</strong> está listo para ejecución${itemsImportados ? ` con <strong>${itemsImportados}</strong> filas de Cotización y Presupuesto de costos` : ""}${docsSubidos ? ` y <strong>${docsSubidos}</strong> documento(s) adjuntos` : ""}.</p>`,
          botones: [
            { texto: "Quedarme en CRM" },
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
      manejarError(err, "Error al convertir la oportunidad en proyecto");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = textoOrig;
      }
    }
  }

  function convertirEnProyecto() {
    if (!oportunidadActual) return;
    abrirModalPuenteProyecto(oportunidadActual);
  }

  // 13. Eliminar oportunidad
  async function eliminarOportunidad() {
    if (!oportunidadActual) return;
    if (!confirm(`¿Eliminar definitivamente la oportunidad "${oportunidadActual.titulo}"?`)) return;

    const { data, error } = await window.sb
      .from("crm_oportunidades")
      .delete()
      .eq("id", oportunidadActual.id)
      .select("id");
    if (error) return manejarError(error, "No se pudo eliminar");
    if (!data || data.length === 0) {
      return mostrarAviso("No tienes permisos para eliminar esta oportunidad.", "error");
    }

    mostrarAviso("Oportunidad eliminada", "info");
    cerrarDrawer();
    cargarDatos();
  }

  // Manejador Drag & Drop para cambiar etapa
  let arrastrandoId = null;

  async function devolverOfertaPreventaPorCambio(op, comentario, ahoraIso) {
    if (!op) return;
    let ofertaId = op._oferta?.id || op.oferta_preventa_id || null;
    if (!ofertaId) {
      const { data: buscada } = await window.sb
        .from("crm_ofertas_preventa")
        .select("id")
        .eq("oportunidad_id", op.id)
        .limit(1)
        .maybeSingle();
      ofertaId = buscada?.id || null;
    }
    if (!ofertaId) return;

    const { data: ofertaDb, error: errGet } = await window.sb
      .from("crm_ofertas_preventa")
      .select("id, estado, responsable_id, historial_relevos, titulo")
      .eq("id", ofertaId)
      .maybeSingle();
    if (errGet || !ofertaDb) return;

    const preventaId = ofertaDb.responsable_id || op.preventa_responsable_id || null;
    const historial = Array.isArray(ofertaDb.historial_relevos) ? [...ofertaDb.historial_relevos] : [];
    historial.push({
      fecha: ahoraIso,
      de_estado: ofertaDb.estado || "enviado_comercial",
      a_estado: "en_proceso",
      de_responsable_id: usuarioActualId || null,
      a_responsable_id: preventaId,
      tipo: "cambio_cliente",
      autor_nombre: profile?.nombre_completo || "Comercial",
      nota: comentario,
      usuario_id: usuarioActualId || null,
    });

    const { error: errUpd } = await window.sb
      .from("crm_ofertas_preventa")
      .update({
        estado: "en_proceso",
        historial_relevos: historial,
        updated_at: ahoraIso,
      })
      .eq("id", ofertaId);
    if (errUpd) throw errUpd;

    if (typeof window.PCT_NOTIFICAR === "function") {
      await window.PCT_NOTIFICAR({
        tipo: "cambio_cliente",
        titulo: `Cambio pedido por cliente: ${op.titulo}`,
        mensaje: `${profile?.nombre_completo || "Comercial"}: ${comentario}`,
        url: `ofertas.html?id=${ofertaDb.id}`,
        usuario_destino: preventaId,
        rol_destino: preventaId ? [] : ["preventa", "director_comercial", "director_proyectos", "super_usuario"],
      });
    }
  }

  async function ejecutarCambioEtapaDirecto(op, nuevaEtapa, origen = "kanban") {
    if (!op || !nuevaEtapa || op.etapa === nuevaEtapa) return;
    try {
      const ahoraIso = new Date().toISOString();
      const aLabel = ETAPAS[nuevaEtapa]?.label || nuevaEtapa;

      let nuevaProb = Number(op.probabilidad ?? 20);
      if (nuevaEtapa === "ganada") nuevaProb = 100;
      else if (nuevaEtapa === "perdida" || nuevaEtapa === "descartada") nuevaProb = 0;
      else if (nuevaEtapa === "cotizacion" && nuevaProb < 50) nuevaProb = 50;
      else if (nuevaEtapa === "negociacion" && nuevaProb < 70) nuevaProb = 70;

      const { error: errUpdate } = await window.sb
        .from("crm_oportunidades")
        .update({
          etapa: nuevaEtapa,
          probabilidad: nuevaProb,
          updated_at: ahoraIso,
        })
        .eq("id", op.id);
      if (errUpdate) throw errUpdate;

      if (nuevaEtapa === "ganada") {
        await marcarOfertaGanadaYNotificar({ ...op, etapa: nuevaEtapa, probabilidad: nuevaProb });
      } else if (ETAPAS_AUTO_PREVENTA.includes(nuevaEtapa)) {
        await asegurarOfertaPreventa({ ...op, etapa: nuevaEtapa, probabilidad: nuevaProb }, { silencioso: true });
      }

      op.etapa = nuevaEtapa;
      op.probabilidad = nuevaProb;
      op.updated_at = ahoraIso;

      if (origen === "drawer" && oportunidadActual?.id === op.id) {
        oportunidadActual.etapa = nuevaEtapa;
        oportunidadActual.probabilidad = nuevaProb;
        document.getElementById("drawer-etapa").value = nuevaEtapa;
        document.getElementById("drawer-probabilidad").value = nuevaProb;
        document.getElementById("drawer-probabilidad-badge").textContent = `${nuevaProb}%`;
      }

      await cargarDatos();
      if (origen === "drawer" && oportunidadActual?.id === op.id) {
        const opRefrescada = oportunidades.find((o) => o.id === op.id) || oportunidadActual;
        oportunidadActual = opRefrescada;
        actualizarEstadoBanners(opRefrescada);
        if (nuevaEtapa === "perdida" || nuevaEtapa === "descartada") {
          setTimeout(() => document.getElementById("drawer-motivo-perdida")?.focus(), 40);
        }
      }

      mostrarAviso(`Oportunidad movida a ${aLabel}`, "exito");
    } catch (err) {
      manejarError(err, "No se pudo cambiar la etapa de la oportunidad");
      if (origen === "drawer" && oportunidadActual) {
        document.getElementById("drawer-etapa").value = oportunidadActual.etapa || "prospecto";
        actualizarEstadoBanners(oportunidadActual);
      }
    }
  }

  function abrirModalCambioEtapa(op, nuevaEtapa, origen = "kanban", { forzarReversaPreventa = false } = {}) {
    if (!puedeEditarCRM) return mostrarAviso("Modo solo lectura.", "error");
    if (!op || !nuevaEtapa || (!forzarReversaPreventa && op.etapa === nuevaEtapa)) return;

    const esReversaPreventa = forzarReversaPreventa || (op.etapa === "negociacion" && nuevaEtapa === "cotizacion");
    if (!esReversaPreventa) {
      ejecutarCambioEtapaDirecto(op, nuevaEtapa, origen);
      return;
    }

    cambioEtapaPendiente = { id: op.id, etapaAnterior: op.etapa, nuevaEtapa, origen, esReversaPreventa };
    const deLabel = ETAPAS[op.etapa]?.label || op.etapa;
    const aLabel = ETAPAS[nuevaEtapa]?.label || nuevaEtapa;

    const tituloEl = document.getElementById("modal-cambio-etapa-titulo");
    if (tituloEl) {
      tituloEl.textContent = "Reversar cotización a Pre-venta (Cambio de cliente)";
    }
    const resumenEl = document.getElementById("cambio-etapa-resumen");
    if (resumenEl) {
      resumenEl.innerHTML =
        forzarReversaPreventa && op.etapa === nuevaEtapa
          ? `Vas a reversar la cotización de <b>${escapeHtml(op.titulo)}</b> a Pre-venta (<b>En proceso</b>). Escribe el cambio solicitado por el cliente:`
          : `Vas a mover <b>${escapeHtml(op.titulo)}</b> de <b>${escapeHtml(deLabel)}</b> a <b>${escapeHtml(aLabel)}</b>. Escribe el comentario del cambio:`;
    }
    const avisoEl = document.getElementById("cambio-etapa-aviso-preventa");
    if (avisoEl) avisoEl.classList.toggle("hidden", !esReversaPreventa);

    const txtEl = document.getElementById("cambio-etapa-comentario");
    if (txtEl) txtEl.value = "";
    document.getElementById("modal-cambio-etapa")?.classList.remove("hidden");
    setTimeout(() => txtEl?.focus(), 20);
  }

  function cerrarModalCambioEtapa(revertirSelect = true) {
    document.getElementById("modal-cambio-etapa")?.classList.add("hidden");
    if (revertirSelect && cambioEtapaPendiente?.origen === "drawer" && oportunidadActual) {
      document.getElementById("drawer-etapa").value = oportunidadActual.etapa || "prospecto";
      actualizarEstadoBanners(oportunidadActual);
    }
    cambioEtapaPendiente = null;
  }

  async function confirmarCambioEtapaConComentario() {
    if (!cambioEtapaPendiente) return;
    const txtEl = document.getElementById("cambio-etapa-comentario");
    const comentario = txtEl?.value.trim() || "";
    if (!comentario) {
      mostrarAviso("Debes escribir un comentario para continuar.", "error");
      txtEl?.focus();
      return;
    }

    const { id, etapaAnterior, nuevaEtapa, origen, esReversaPreventa } = cambioEtapaPendiente;
    const op = oportunidades.find((o) => o.id === id) || oportunidadActual;
    if (!op) return cerrarModalCambioEtapa(false);

    const btn = document.getElementById("btn-cambio-etapa-confirmar");
    const textoOrig = btn ? btn.textContent : "";
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Guardando...";
    }

    try {
      const ahoraIso = new Date().toISOString();
      const deLabel = ETAPAS[etapaAnterior]?.label || etapaAnterior;
      const aLabel = ETAPAS[nuevaEtapa]?.label || nuevaEtapa;

      let nuevaProb = Number(op.probabilidad ?? 20);
      if (nuevaEtapa === "ganada") nuevaProb = 100;
      else if (nuevaEtapa === "perdida") nuevaProb = 0;
      else if (nuevaEtapa === "cotizacion" && nuevaProb < 50) nuevaProb = 50;
      else if (nuevaEtapa === "negociacion" && nuevaProb < 70) nuevaProb = 70;

      const { error: errUpdate } = await window.sb
        .from("crm_oportunidades")
        .update({
          etapa: nuevaEtapa,
          probabilidad: nuevaProb,
          updated_at: ahoraIso,
        })
        .eq("id", id);
      if (errUpdate) throw errUpdate;

      const { error: errAct } = await window.sb.from("crm_actividades").insert({
        oportunidad_id: id,
        tipo: "nota",
        titulo: esReversaPreventa
          ? "Cambio solicitado por cliente (reversado a Pre-venta)"
          : `Etapa cambiada: ${deLabel} → ${aLabel}`,
        descripcion: comentario,
        creado_por: usuarioActualId || null,
      });
      if (errAct) throw errAct;

      if (esReversaPreventa) {
        await devolverOfertaPreventaPorCambio(op, comentario, ahoraIso);
      } else if (nuevaEtapa === "ganada") {
        await marcarOfertaGanadaYNotificar({ ...op, etapa: nuevaEtapa, probabilidad: nuevaProb });
      } else if (ETAPAS_AUTO_PREVENTA.includes(nuevaEtapa)) {
        await asegurarOfertaPreventa({ ...op, etapa: nuevaEtapa, probabilidad: nuevaProb }, { silencioso: true });
      }

      cerrarModalCambioEtapa(false);
      op.etapa = nuevaEtapa;
      op.probabilidad = nuevaProb;
      op.updated_at = ahoraIso;

      if (origen === "drawer" && oportunidadActual?.id === id) {
        oportunidadActual.etapa = nuevaEtapa;
        oportunidadActual.probabilidad = nuevaProb;
        document.getElementById("drawer-etapa").value = nuevaEtapa;
        document.getElementById("drawer-probabilidad").value = nuevaProb;
        document.getElementById("drawer-probabilidad-badge").textContent = `${nuevaProb}%`;
        await cargarActividades(id);
      }

      await cargarDatos();
      if (origen === "drawer" && oportunidadActual?.id === id) {
        const opRefrescada = oportunidades.find((o) => o.id === id) || oportunidadActual;
        oportunidadActual = opRefrescada;
        actualizarEstadoBanners(opRefrescada);
      }

      mostrarAviso(
        esReversaPreventa
          ? "Cotización reversada a Pre-venta (En proceso) con el comentario del cambio."
          : `Oportunidad movida a ${aLabel}`,
        "exito"
      );
    } catch (err) {
      manejarError(err, "No se pudo cambiar la etapa de la oportunidad");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = textoOrig;
      }
    }
  }

  async function cambiarEtapaOportunidad(id, nuevaEtapa) {
    const op = oportunidades.find((o) => o.id === id);
    if (!op || op.etapa === nuevaEtapa) return;
    abrirModalCambioEtapa(op, nuevaEtapa, "kanban");
  }

  // 14. Eventos de la Interfaz
  function bindEventos() {
    activarCamposMoneda();

    // Alternar vistas Tablero / Lista / Dashboard
    const btnTablero = document.getElementById("btn-vista-tablero");
    const btnLista = document.getElementById("btn-vista-lista");
    const btnDashboard = document.getElementById("btn-vista-dashboard");

    const claseActiva = "flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold bg-primary text-white transition-colors";
    const claseInactiva = "flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold text-gray-600 hover:text-gray-900 transition-colors";

    function actualizarBotonesVista() {
      if (btnTablero) btnTablero.className = vistaActual === "tablero" ? claseActiva : claseInactiva;
      if (btnLista) btnLista.className = vistaActual === "lista" ? claseActiva : claseInactiva;
      if (btnDashboard) btnDashboard.className = vistaActual === "dashboard" ? claseActiva : claseInactiva;
    }

    function cambiarVista(nuevaVista) {
      vistaActual = nuevaVista;
      localStorage.setItem("pctronic_crm_vista", nuevaVista);
      actualizarBotonesVista();
      render();
    }

    actualizarBotonesVista();
    btnTablero?.addEventListener("click", () => cambiarVista("tablero"));
    btnLista?.addEventListener("click", () => cambiarVista("lista"));
    btnDashboard?.addEventListener("click", () => cambiarVista("dashboard"));

    // Filtros
    document.getElementById("filtro-busqueda")?.addEventListener("input", render);
    document.getElementById("filtro-servicio")?.addEventListener("change", render);
    document.getElementById("filtro-responsable")?.addEventListener("change", render);

    // Eventos Drag & Drop en el tablero Kanban
    const vistaTablero = document.getElementById("vista-tablero");

    vistaTablero?.addEventListener("dragstart", (e) => {
      const card = e.target.closest(".card-oportunidad");
      if (!card) return;
      arrastrandoId = card.dataset.id;
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", arrastrandoId);
      card.classList.add("opacity-50", "rotate-1");
    });

    vistaTablero?.addEventListener("dragend", (e) => {
      const card = e.target.closest(".card-oportunidad");
      if (card) card.classList.remove("opacity-50", "rotate-1");
      arrastrandoId = null;
      document.querySelectorAll(".kanban-col").forEach((col) => {
        col.classList.remove("ring-2", "ring-primary", "bg-blue-50/60");
      });
    });

    vistaTablero?.addEventListener("dragover", (e) => {
      const col = e.target.closest(".kanban-col");
      if (col) {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        col.classList.add("ring-2", "ring-primary", "bg-blue-50/60");
      }
    });

    vistaTablero?.addEventListener("dragleave", (e) => {
      const col = e.target.closest(".kanban-col");
      if (col && !col.contains(e.relatedTarget)) {
        col.classList.remove("ring-2", "ring-primary", "bg-blue-50/60");
      }
    });

    vistaTablero?.addEventListener("drop", (e) => {
      const col = e.target.closest(".kanban-col");
      if (!col || !puedeEditarCRM) return;
      e.preventDefault();
      col.classList.remove("ring-2", "ring-primary", "bg-blue-50/60");

      const id = e.dataTransfer.getData("text/plain") || arrastrandoId;
      const nuevaEtapa = col.dataset.etapa;
      if (id && nuevaEtapa) {
        cambiarEtapaOportunidad(id, nuevaEtapa);
      }
    });

    // Click en tarjetas o filas de lista para abrir Drawer
    document.addEventListener("click", (e) => {
      const card = e.target.closest("[data-id]");
      if (card && !e.target.closest("button") && !e.target.closest("a") && !e.target.closest("#drawer-panel")) {
        abrirDrawer(card.dataset.id);
      }
    });

    // Botones "+ Añadir oportunidad" en columnas
    document.addEventListener("click", (e) => {
      const btnAdd = e.target.closest("[data-add-etapa]");
      if (btnAdd) {
        document.getElementById("form-nuevo")?.reset();
        const etapa = btnAdd.dataset.addEtapa;
        const selEtapa = document.getElementById("nuevo-etapa");
        if (selEtapa) selEtapa.value = etapa;
        const selResp = document.getElementById("nuevo-responsable");
        if (selResp && !verTodoCRM && usuarioActualId) selResp.value = usuarioActualId;
        document.getElementById("modal-nuevo")?.classList.remove("hidden");
      }
    });

    // Controles del Drawer
    document.getElementById("btn-drawer-cerrar")?.addEventListener("click", cerrarDrawer);
    document.getElementById("btn-drawer-cancelar")?.addEventListener("click", cerrarDrawer);
    document.getElementById("drawer-backdrop")?.addEventListener("click", cerrarDrawer);
    document.getElementById("btn-drawer-guardar")?.addEventListener("click", guardarOportunidad);
    document.getElementById("btn-drawer-eliminar")?.addEventListener("click", eliminarOportunidad);
    document.getElementById("btn-convertir-proyecto")?.addEventListener("click", convertirEnProyecto);
    document.getElementById("btn-enviar-preventa")?.addEventListener("click", enviarAOfertasPreventa);
    document.getElementById("btn-marcar-enviada-cliente")?.addEventListener("click", () => {
      if (oportunidadActual) abrirModalCambioEtapa(oportunidadActual, "negociacion", "drawer");
    });
    document.getElementById("btn-solicitar-cambio-preventa")?.addEventListener("click", () => {
      if (oportunidadActual) abrirModalCambioEtapa(oportunidadActual, "cotizacion", "drawer", { forzarReversaPreventa: true });
    });
    document.getElementById("btn-cambio-etapa-cerrar")?.addEventListener("click", () => cerrarModalCambioEtapa(true));
    document.getElementById("btn-cambio-etapa-cancelar")?.addEventListener("click", () => cerrarModalCambioEtapa(true));
    document.getElementById("btn-cambio-etapa-confirmar")?.addEventListener("click", confirmarCambioEtapaConComentario);

    // Modal Puente de Cierre Ganado → Nuevo Proyecto
    document.getElementById("btn-puente-cerrar")?.addEventListener("click", cerrarModalPuente);
    document.getElementById("btn-puente-cancelar")?.addEventListener("click", cerrarModalPuente);
    document.getElementById("form-puente-proyecto")?.addEventListener("submit", ejecutarPuenteProyecto);
    document.getElementById("puente-excel")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) {
        puenteArchivoFile = null;
        puenteExcelData = null;
        actualizarEstadoSubmitPuente();
        return;
      }
      try {
        puenteArchivoFile = file;
        puenteExcelData = await parsearExcelFilePuente(file);
        mostrarPreviewPuente(puenteExcelData, file.name);
        actualizarEstadoSubmitPuente();
      } catch (err) {
        puenteExcelData = null;
        puenteArchivoFile = null;
        actualizarEstadoSubmitPuente();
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

    // Botones rápidos Ganada / Perdida / Descartada en Drawer
    document.getElementById("btn-drawer-ganada")?.addEventListener("click", () => {
      if (oportunidadActual) abrirModalCambioEtapa(oportunidadActual, "ganada", "drawer");
    });

    document.getElementById("btn-drawer-perdida")?.addEventListener("click", () => {
      if (oportunidadActual) abrirModalCambioEtapa(oportunidadActual, "perdida", "drawer");
    });

    document.getElementById("btn-drawer-descartada")?.addEventListener("click", () => {
      if (oportunidadActual) abrirModalCambioEtapa(oportunidadActual, "descartada", "drawer");
    });

    document.getElementById("crm-docs-cierre-input")?.addEventListener("change", (e) => {
      const files = [...(e.target.files || [])];
      e.target.value = "";
      if (files.length) subirArchivosCrm(files, "doc_cierre");
    });
    document.getElementById("crm-adjuntos-input")?.addEventListener("change", (e) => {
      const files = [...(e.target.files || [])];
      e.target.value = "";
      if (files.length) subirArchivosCrm(files, "adjunto_archivo");
    });
    const onArchivoListaClick = async (e) => {
      const btnDl = e.target.closest("[data-crm-file-dl]");
      if (btnDl && oportunidadActual?._oferta) {
        const item = oportunidadActual._oferta.adjuntos?.[Number(btnDl.dataset.crmFileDl)];
        if (item?.storage_path) await descargarArchivoCrm(item.storage_path, item.nombre);
        return;
      }
      const btnDel = e.target.closest("[data-crm-file-del]");
      if (btnDel) {
        await eliminarArchivoCrm(Number(btnDel.dataset.crmFileDel));
      }
    };
    document.getElementById("crm-docs-cierre-lista")?.addEventListener("click", onArchivoListaClick);
    document.getElementById("crm-adjuntos-lista")?.addEventListener("click", onArchivoListaClick);

    document.getElementById("drawer-etapa")?.addEventListener("change", (e) => {
      if (oportunidadActual && e.target.value !== oportunidadActual.etapa) {
        abrirModalCambioEtapa(oportunidadActual, e.target.value, "drawer");
      }
    });

    document.getElementById("drawer-probabilidad")?.addEventListener("input", (e) => {
      document.getElementById("drawer-probabilidad-badge").textContent = `${e.target.value}%`;
    });

    // Registrar actividad en bitácora
    document.getElementById("btn-agregar-actividad")?.addEventListener("click", agregarActividad);

    document.getElementById("btn-crm-ver-pdf")?.addEventListener("click", () => {
      const pdf = typeof obtenerPdfDeOferta === "function" ? obtenerPdfDeOferta(oportunidadActual?._oferta) : null;
      if (pdf?.path && typeof abrirVisorPdfStorage === "function") {
        abrirVisorPdfStorage(pdf);
      }
    });

    // Interesados (Seguimiento)
    document.getElementById("drawer-interesado-select")?.addEventListener("change", (e) => {
      if (e.target.value) agregarInteresado(e.target.value);
    });
    document.getElementById("drawer-interesados-lista")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-quitar-interesado]");
      if (!btn) return;
      const uid = btn.dataset.quitarInteresado;
      interesadosActuales = interesadosActuales.filter((x) => x !== uid);
      renderInteresadosDrawer();
    });

    // Modal Crear Oportunidad
    const modalNuevo = document.getElementById("modal-nuevo");
    document.getElementById("btn-nueva-oportunidad")?.addEventListener("click", () => {
      document.getElementById("form-nuevo")?.reset();
      const selResp = document.getElementById("nuevo-responsable");
      if (selResp && !verTodoCRM && usuarioActualId) selResp.value = usuarioActualId;
      modalNuevo?.classList.remove("hidden");
    });
    document.getElementById("btn-modal-nuevo-cerrar")?.addEventListener("click", () => {
      modalNuevo?.classList.add("hidden");
    });
    document.getElementById("btn-modal-nuevo-cancelar")?.addEventListener("click", () => {
      modalNuevo?.classList.add("hidden");
    });

    // Auto-llenar contacto directo al seleccionar cliente (si está vacío)
    document.getElementById("nuevo-cliente")?.addEventListener("change", (e) => {
      const cli = clientes.find((c) => c.id === e.target.value);
      const inpC = document.getElementById("nuevo-contacto");
      if (cli?.contacto_nombre && inpC && !inpC.value.trim()) inpC.value = cli.contacto_nombre;
    });
    document.getElementById("drawer-cliente")?.addEventListener("change", (e) => {
      const cli = clientes.find((c) => c.id === e.target.value);
      const inpC = document.getElementById("drawer-contacto");
      if (cli?.contacto_nombre && inpC && !inpC.value.trim()) inpC.value = cli.contacto_nombre;
    });

    document.getElementById("form-nuevo")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (typeof validarFormularioContenedor === "function" && !validarFormularioContenedor(e.target).ok) return;
      const submitBtn = e.target.querySelector('button[type="submit"]');
      const textoOrig = submitBtn ? submitBtn.textContent : "";
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = "Creando oportunidad...";
      }

      try {
        const titulo = document.getElementById("nuevo-titulo").value.trim();
        const cliente_id = document.getElementById("nuevo-cliente").value || null;
        const contacto_nombre = document.getElementById("nuevo-contacto")?.value.trim() || null;
        const contacto_telefono = document.getElementById("crear-op-telefono")?.value.trim() || null;
        const etapa = document.getElementById("nuevo-etapa").value;
        const tipo_servicio = document.getElementById("nuevo-servicio").value;
        const valor_estimado = valorMoneda(document.getElementById("nuevo-valor"));
        const responsable_id = !verTodoCRM
          ? usuarioActualId || null
          : document.getElementById("nuevo-responsable").value || usuarioActualId || null;
        const preventa_responsable_id = document.getElementById("nuevo-preventa")?.value || null;
        const fecha_cierre_estimada = document.getElementById("nuevo-fecha").value || null;
        const clasificacion_forecast = document.getElementById("nuevo-forecast")?.value || null;
        const tipo_cliente_oportunidad = document.getElementById("nuevo-tipo-cliente")?.value || null;

        const payloadBase = {
          titulo,
          cliente_id,
          contacto_nombre,
          contacto_telefono,
          etapa,
          tipo_servicio,
          valor_estimado,
          responsable_id,
          fecha_cierre_estimada,
          probabilidad: etapa === "cotizacion" ? 50 : etapa === "negociacion" ? 70 : 20,
        };

        let { data, error } = await window.sb
          .from("crm_oportunidades")
          .insert({
            ...payloadBase,
            preventa_responsable_id,
            clasificacion_forecast,
            tipo_cliente_oportunidad,
            creado_por: usuarioActualId || null,
          })
          .select()
          .single();

        if (
          error &&
          (error.code === "42703" ||
            error.code === "PGRST204" ||
            /clasificacion_forecast|tipo_cliente_oportunidad|creado_por|preventa_responsable_id|column|schema cache/i.test(String(error.message || "")))
        ) {
          let retry = await window.sb
            .from("crm_oportunidades")
            .insert({ ...payloadBase, preventa_responsable_id, creado_por: usuarioActualId || null })
            .select()
            .single();
          if (retry.error) {
            retry = await window.sb.from("crm_oportunidades").insert(payloadBase).select().single();
          }
          data = retry.data;
          error = retry.error;
        }

        if (error) throw error;

        // Auto-crear registro en Ofertas Pre-venta de forma idempotente para que Pre-venta no vea el tablero vacío
        let ofertaCreada = null;
        if (data?.id) {
          ofertaCreada = await asegurarOfertaPreventa(data, { silencioso: true });
        }

        // Notificar al comercial responsable y al preventa responsable asignados
        if (data?.id && typeof window.PCT_NOTIFICAR === "function") {
          if (responsable_id && responsable_id !== usuarioActualId) {
            await window.PCT_NOTIFICAR({
              tipo: "oferta",
              titulo: "Nueva oportunidad asignada",
              mensaje: `Se te asignó la oportunidad "${titulo}".`,
              url: `crm.html?id=${encodeURIComponent(data.id)}`,
              usuario_destino: responsable_id,
            });
          }
          if (preventa_responsable_id && preventa_responsable_id !== usuarioActualId) {
            await window.PCT_NOTIFICAR({
              tipo: "oferta",
              titulo: "Nueva solicitud de Pre-venta asignada",
              mensaje: `Se te asignó la cotización técnica de "${titulo}".`,
              url: ofertaCreada?.id ? `ofertas.html?id=${encodeURIComponent(ofertaCreada.id)}` : `crm.html?id=${encodeURIComponent(data.id)}`,
              usuario_destino: preventa_responsable_id,
            });
          }
        }

        modalNuevo.classList.add("hidden");
        mostrarAviso("Oportunidad creada exitosamente", "exito");
        await cargarDatos();
        if (data?.id) abrirDrawer(data.id);
      } catch (err) {
        manejarError(err, "No se pudo crear la oportunidad");
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = textoOrig;
        }
      }
    });
  }

  // Inicialización
  bindEventos();
  await cargarDatos();

  const opIdParam = typeof qs === "function" ? (qs("id") || qs("op")) : null;
  if (opIdParam) abrirDrawer(opIdParam);
})();
