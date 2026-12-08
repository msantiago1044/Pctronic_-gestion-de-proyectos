(async () => {
  await window.pctronicReady;

  let cache = [];
  let clientesPorNit = new Map();
  let siigoData = null;
  let siigoCargadoUnaVez = false;
  let ultimasFilasComparativo = [];

  const normalizarNit = (v) => String(v || "").replace(/[^0-9a-zA-Z]/g, "").toUpperCase();
  const normalizarNumFactura = (v) => String(v || "").replace(/[^0-9a-zA-Z]/g, "").toUpperCase();

  async function cargarClientesNit() {
    const { data, error } = await window.sb.from("clientes").select("id, nombre, nit");
    if (error || !Array.isArray(data)) return;
    clientesPorNit = new Map();
    data.forEach((c) => {
      const k = normalizarNit(c.nit);
      if (k) clientesPorNit.set(k, c.nombre);
    });
  }

  async function cargarEmpresasFiltro() {
    const { data, error } = await window.sb.from("empresas").select("id, nombre").order("nombre");
    if (error) return manejarError(error, "No se pudo cargar las empresas");
    const sel = document.getElementById("filtro-empresa");
    sel.innerHTML =
      `<option value="">Empresa: Todas</option>` +
      (data || []).map((e) => `<option value="${e.id}">${escapeHtml(e.nombre)}</option>`).join("");
  }

  async function cargar() {
    const { data, error } = await window.sb
      .from("facturas")
      .select("*, proyectos(id, nombre, empresa_id, empresas(nombre))")
      .order("fecha_emision", { ascending: false })
      .limit(1000);
    if (error) return manejarError(error, "No se pudo cargar la facturación");
    cache = data || [];
    render();
  }

  let ultimasFiltradas = [];

  function render() {
    const texto = document.getElementById("filtro-busqueda").value.trim().toLowerCase();
    const estado = document.getElementById("filtro-estado").value;
    const empresaId = document.getElementById("filtro-empresa").value;
    const mes = document.getElementById("filtro-mes").value; // "YYYY-MM" o ""

    const filtradas = cache.filter((f) => {
      const coincideTexto =
        !texto ||
        (f.proyectos?.nombre || "").toLowerCase().includes(texto) ||
        (f.numero_factura || "").toLowerCase().includes(texto);
      const coincideEstado = !estado || f.estado === estado;
      const coincideEmpresa = !empresaId || f.proyectos?.empresa_id === empresaId;
      const coincideMes = !mes || String(f.fecha_emision || "").slice(0, 7) === mes;
      return coincideTexto && coincideEstado && coincideEmpresa && coincideMes;
    });
    ultimasFiltradas = filtradas;

    const hayFiltroActivo = Boolean(texto || estado || empresaId || mes);
    document.getElementById("btn-limpiar-filtros")?.classList.toggle("hidden", !hayFiltroActivo);

    const total = filtradas
      .filter((f) => f.estado !== "anulada")
      .reduce((a, f) => a + Number(f.valor || 0), 0);
    const pagado = filtradas
      .filter((f) => f.estado === "pagada")
      .reduce((a, f) => a + Number(f.valor || 0), 0);
    const pendiente = filtradas
      .filter((f) => ["pendiente", "vencida"].includes(f.estado))
      .reduce((a, f) => a + Number(f.valor || 0), 0);
    document.getElementById("kpi-total").textContent = formatoMoneda(total);
    document.getElementById("kpi-pagado").textContent = formatoMoneda(pagado);
    document.getElementById("kpi-pendiente").textContent = formatoMoneda(pendiente);

    const stripCount = document.getElementById("strip-count");
    const stripTotal = document.getElementById("strip-total");
    const stripPagado = document.getElementById("strip-pagado");
    const stripPendiente = document.getElementById("strip-pendiente");
    if (stripCount) stripCount.textContent = String(filtradas.length);
    if (stripTotal) stripTotal.textContent = formatoMoneda(total);
    if (stripPagado) stripPagado.textContent = formatoMoneda(pagado);
    if (stripPendiente) stripPendiente.textContent = formatoMoneda(pendiente);

    const tbody = document.getElementById("tabla-facturas");
    tbody.innerHTML = filtradas.length
      ? filtradas
          .map(
            (f) => `
        <tr class="border-b border-gray-50 last:border-0 hover:bg-gray-50">
          <td class="px-4 py-3 text-gray-600">${escapeHtml(f.proyectos?.empresas?.nombre || "—")}</td>
          <td class="px-4 py-3">
            <a href="proyecto-detalle.html?id=${f.proyectos?.id}&tab=cortes" class="font-medium text-gray-900 hover:text-primary">
              ${escapeHtml(f.proyectos?.nombre || "—")}
            </a>
          </td>
          <td class="px-4 py-3">${escapeHtml(f.numero_factura || "—")}</td>
          <td class="px-4 py-3">${formatoFecha(f.fecha_emision)}</td>
          <td class="px-4 py-3">${formatoFecha(f.fecha_vencimiento)}</td>
          <td class="px-4 py-3 font-medium">${formatoMoneda(f.valor)}</td>
          <td class="px-4 py-3">${badgeHtml(ESTADOS_FACTURA, f.estado)}</td>
        </tr>`
          )
          .join("")
      : `<tr><td class="px-4 py-8 text-center text-gray-400" colspan="7">No hay facturas para ese filtro.</td></tr>`;
  }

  document.getElementById("filtro-busqueda").addEventListener("input", render);
  document.getElementById("filtro-estado").addEventListener("change", render);
  document.getElementById("filtro-empresa").addEventListener("change", render);
  document.getElementById("filtro-mes").addEventListener("change", render);
  document.getElementById("btn-limpiar-filtros")?.addEventListener("click", () => {
    document.getElementById("filtro-busqueda").value = "";
    document.getElementById("filtro-estado").value = "";
    document.getElementById("filtro-empresa").value = "";
    document.getElementById("filtro-mes").value = "";
    render();
  });

  const COLUMNAS_EXPORT = ["Empresa", "Proyecto", "N° Factura", "Emisión", "Vencimiento", "Valor", "Estado"];
  function filasExport() {
    return ultimasFiltradas.map((f) => [
      f.proyectos?.empresas?.nombre || "—",
      f.proyectos?.nombre || "—",
      f.numero_factura || "—",
      formatoFecha(f.fecha_emision),
      formatoFecha(f.fecha_vencimiento),
      formatoMoneda(f.valor),
      (ESTADOS_FACTURA[f.estado] || {}).label || f.estado,
    ]);
  }

  document.getElementById("btn-exportar-excel").addEventListener("click", async () => {
    if (!ultimasFiltradas.length) return mostrarAviso("No hay facturas para exportar con este filtro", "error");
    if (typeof asegurarXLSX === "function") await asegurarXLSX();
    descargarPlantillaExcel("facturacion.xlsx", COLUMNAS_EXPORT, filasExport());
  });
  document.getElementById("btn-exportar-pdf").addEventListener("click", async () => {
    if (!ultimasFiltradas.length) return mostrarAviso("No hay facturas para exportar con este filtro", "error");
    if (typeof asegurarJsPDF === "function") await asegurarJsPDF();
    const mes = document.getElementById("filtro-mes").value;
    generarPdfTabla({
      titulo: "Facturación",
      subtitulo: mes ? `Mes: ${mes}` : "Todas las fechas",
      columnas: COLUMNAS_EXPORT,
      filas: filasExport(),
      nombreArchivo: "facturacion.pdf",
    });
  });

  // ============================================================================
  // SIIGO EN TIEMPO REAL · Reportes y Comparativo Plataforma vs. Siigo
  // ============================================================================
  const ESTADOS_CONCILIACION = {
    conciliada: { label: "Conciliada", clase: "bg-green-100 text-green-800" },
    diferencia: { label: "Con diferencia", clase: "bg-amber-100 text-amber-800" },
    solo_siigo: { label: "Solo en Siigo", clase: "bg-blue-100 text-blue-800" },
    solo_plataforma: { label: "Solo en Plataforma", clase: "bg-gray-200 text-gray-700" },
  };

  function aplicarRangoSiigo(tipo) {
    const hoy = new Date();
    const hastaEl = document.getElementById("siigo-hasta");
    const desdeEl = document.getElementById("siigo-desde");
    if (!hastaEl || !desdeEl) return;
    const hoyIso = typeof fechaLocalISO === "function" ? fechaLocalISO(hoy) : hoy.toISOString().slice(0, 10);
    let desdeDate = new Date(hoy.getFullYear(), 0, 1);
    if (tipo === "mes") {
      desdeDate = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
    } else if (tipo === "90d") {
      desdeDate = new Date(hoy.getTime() - 90 * 24 * 60 * 60 * 1000);
    }
    const desdeIso = typeof fechaLocalISO === "function" ? fechaLocalISO(desdeDate) : desdeDate.toISOString().slice(0, 10);
    desdeEl.value = desdeIso;
    hastaEl.value = hoyIso;
  }

  function construirComparativoSiigo() {
    const desde = document.getElementById("siigo-desde")?.value || "";
    const hasta = document.getElementById("siigo-hasta")?.value || "";

    const platEnRango = cache.filter((f) => {
      if (f.estado === "anulada") return false;
      const fec = String(f.fecha_emision || "").slice(0, 10);
      if (desde && fec && fec < desde) return false;
      if (hasta && fec && fec > hasta) return false;
      return true;
    });

    const siigoFacturas = Array.isArray(siigoData?.facturas) ? siigoData.facturas.filter((f) => !f.anulada) : [];
    const mapaSiigo = new Map();
    siigoFacturas.forEach((sf) => {
      const clave = normalizarNumFactura(sf.numero);
      if (clave) mapaSiigo.set(clave, sf);
    });

    const usadasSiigo = new Set();
    const filas = [];

    platEnRango.forEach((pf) => {
      const clave = normalizarNumFactura(pf.numero_factura);
      const sf = clave ? mapaSiigo.get(clave) : null;
      const valPlat = Number(pf.valor || 0);
      if (sf) {
        usadasSiigo.add(clave);
        const valSiigo = Number(sf.total || 0);
        const diff = valSiigo - valPlat;
        const estado = Math.abs(diff) <= 100 ? "conciliada" : "diferencia";
        filas.push({
          numero: pf.numero_factura || sf.numero || "—",
          fecha: sf.fecha || String(pf.fecha_emision || "").slice(0, 10),
          detalle: pf.proyectos?.nombre || sf.cliente_nombre || "—",
          subdetalle: pf.proyectos?.empresas?.nombre || (sf.nit_cliente ? `NIT ${sf.nit_cliente}` : ""),
          proyectoId: pf.proyectos?.id || null,
          valPlat,
          valSiigo,
          saldoSiigo: Number(sf.saldo || 0),
          diff,
          estado,
        });
      } else {
        filas.push({
          numero: pf.numero_factura || "Sin N°",
          fecha: String(pf.fecha_emision || "").slice(0, 10),
          detalle: pf.proyectos?.nombre || "—",
          subdetalle: pf.proyectos?.empresas?.nombre || "",
          proyectoId: pf.proyectos?.id || null,
          valPlat,
          valSiigo: null,
          saldoSiigo: null,
          diff: -valPlat,
          estado: "solo_plataforma",
        });
      }
    });

    siigoFacturas.forEach((sf) => {
      const clave = normalizarNumFactura(sf.numero);
      if (clave && usadasSiigo.has(clave)) return;
      const nitNorm = normalizarNit(sf.nit_cliente);
      const nombreCli = sf.cliente_nombre || (nitNorm && clientesPorNit.get(nitNorm)) || (sf.nit_cliente ? `NIT ${sf.nit_cliente}` : "Cliente Siigo");
      const valSiigo = Number(sf.total || 0);
      filas.push({
        numero: sf.numero || "—",
        fecha: sf.fecha || "",
        detalle: nombreCli,
        subdetalle: sf.nit_cliente ? `NIT ${sf.nit_cliente}` : "",
        proyectoId: null,
        valPlat: null,
        valSiigo,
        saldoSiigo: Number(sf.saldo || 0),
        diff: valSiigo,
        estado: "solo_siigo",
      });
    });

    filas.sort((a, b) => String(b.fecha || "").localeCompare(String(a.fecha || "")));

    const resumenPlat = {
      total_facturado: platEnRango.reduce((acc, f) => acc + Number(f.valor || 0), 0),
      total_pagado: platEnRango.filter((f) => f.estado === "pagada").reduce((acc, f) => acc + Number(f.valor || 0), 0),
      total_pendiente: platEnRango
        .filter((f) => ["pendiente", "vencida"].includes(f.estado))
        .reduce((acc, f) => acc + Number(f.valor || 0), 0),
    };

    const resumenSiigo = siigoData?.configured
      ? siigoData.resumen || { total_facturado: 0, total_recaudado: 0, total_por_cobrar: 0 }
      : { total_facturado: 0, total_recaudado: 0, total_por_cobrar: 0 };

    return { filas, resumenPlat, resumenSiigo };
  }

  function renderComparativoSiigo() {
    const { filas, resumenPlat, resumenSiigo } = construirComparativoSiigo();
    const texto = (document.getElementById("siigo-busqueda")?.value || "").trim().toLowerCase();
    const filtroEst = document.getElementById("siigo-filtro-estado")?.value || "";

    const diffTotal = Number(resumenSiigo.total_facturado || 0) - Number(resumenPlat.total_facturado || 0);
    document.getElementById("siigo-kpi-facturado").textContent = formatoMoneda(resumenSiigo.total_facturado || 0);
    document.getElementById("siigo-kpi-plat-facturado").textContent = formatoMoneda(resumenPlat.total_facturado || 0);
    const diffEl = document.getElementById("siigo-kpi-diff");
    if (diffEl) {
      diffEl.textContent = `${diffTotal > 0 ? "+" : ""}${formatoMoneda(diffTotal)}`;
      diffEl.className = Math.abs(diffTotal) <= 100 ? "text-emerald-700" : "text-amber-700";
    }
    document.getElementById("siigo-kpi-recaudado").textContent = formatoMoneda(resumenSiigo.total_recaudado || 0);
    document.getElementById("siigo-kpi-plat-pagado").textContent = formatoMoneda(resumenPlat.total_pagado || 0);
    document.getElementById("siigo-kpi-cartera").textContent = formatoMoneda(resumenSiigo.total_por_cobrar || 0);
    document.getElementById("siigo-kpi-plat-pendiente").textContent = formatoMoneda(resumenPlat.total_pendiente || 0);

    document.getElementById("siigo-kpi-conciliadas").textContent = String(filas.filter((f) => f.estado === "conciliada").length);
    document.getElementById("siigo-kpi-solo-siigo").textContent = String(filas.filter((f) => f.estado === "solo_siigo").length);
    document.getElementById("siigo-kpi-solo-plat").textContent = String(filas.filter((f) => f.estado === "solo_plataforma").length);

    const filtradas = filas.filter((r) => {
      if (filtroEst && r.estado !== filtroEst) return false;
      if (!texto) return true;
      return (
        (r.numero || "").toLowerCase().includes(texto) ||
        (r.detalle || "").toLowerCase().includes(texto) ||
        (r.subdetalle || "").toLowerCase().includes(texto)
      );
    });
    ultimasFilasComparativo = filtradas;

    const tbody = document.getElementById("tabla-siigo-comparativo");
    if (!tbody) return;
    tbody.innerHTML = filtradas.length
      ? filtradas
          .map((r) => {
            const detHtml = r.proyectoId
              ? `<a href="proyecto-detalle.html?id=${encodeURIComponent(r.proyectoId)}&tab=cortes" class="font-medium text-gray-900 hover:text-primary">${escapeHtml(r.detalle)}</a>`
              : `<span class="font-medium text-gray-900">${escapeHtml(r.detalle)}</span>`;
            const diffClase =
              r.estado === "conciliada"
                ? "text-emerald-700"
                : r.estado === "diferencia"
                ? "text-amber-700 font-semibold"
                : "text-gray-600";
            return `
            <tr class="border-b border-gray-50 last:border-0 hover:bg-gray-50">
              <td class="px-4 py-3 font-semibold text-gray-900">${escapeHtml(r.numero)}</td>
              <td class="px-4 py-3 text-gray-600">${r.fecha ? formatoFecha(r.fecha) : "—"}</td>
              <td class="px-4 py-3">
                <div>${detHtml}</div>
                ${r.subdetalle ? `<div class="text-[11px] text-gray-400">${escapeHtml(r.subdetalle)}</div>` : ""}
              </td>
              <td class="px-4 py-3 text-right tabular-nums">${r.valPlat !== null ? formatoMoneda(r.valPlat) : "—"}</td>
              <td class="px-4 py-3 text-right tabular-nums font-medium">${r.valSiigo !== null ? formatoMoneda(r.valSiigo) : "—"}</td>
              <td class="px-4 py-3 text-right tabular-nums text-amber-700">${r.saldoSiigo !== null ? formatoMoneda(r.saldoSiigo) : "—"}</td>
              <td class="px-4 py-3 text-right tabular-nums ${diffClase}">${formatoMoneda(r.diff)}</td>
              <td class="px-4 py-3">${badgeHtml(ESTADOS_CONCILIACION, r.estado)}</td>
            </tr>`;
          })
          .join("")
      : `<tr><td class="px-4 py-8 text-center text-gray-400" colspan="8">No hay documentos para ese filtro en el rango seleccionado.</td></tr>`;
  }

  async function consultarSiigo() {
    const btn = document.getElementById("btn-siigo-sync");
    const syncEl = document.getElementById("siigo-ultima-sync");
    const bannerCfg = document.getElementById("siigo-config-banner");
    const msgCfg = document.getElementById("siigo-config-mensaje");
    const desde = document.getElementById("siigo-desde")?.value || "";
    const hasta = document.getElementById("siigo-hasta")?.value || "";

    const textoOrig = btn ? btn.innerHTML : "";
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Consultando Siigo...";
    }

    try {
      const { data: sessionData } = await window.sb.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (!token) throw new Error("Sesión expirada. Recarga la página.");

      const qs = new URLSearchParams();
      if (desde) qs.set("date_start", desde);
      if (hasta) qs.set("date_end", hasta);

      const resp = await fetch(`/api/siigo?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data?.error || `Error consultando Siigo (${resp.status})`);
      }

      siigoCargadoUnaVez = true;
      siigoData = data;

      if (!data.configured) {
        if (bannerCfg) bannerCfg.classList.remove("hidden");
        if (msgCfg && data.message) {
          msgCfg.innerHTML = `${escapeHtml(data.message)} Partner-Id esperado: <b>${escapeHtml(data.partner_id || "GestionPctronic")}</b>.`;
        }
        if (syncEl) syncEl.textContent = "Pendiente de credenciales en Vercel";
      } else {
        if (bannerCfg) bannerCfg.classList.add("hidden");
        const hora = new Date(data.consultado_en || Date.now()).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" });
        if (syncEl) {
          syncEl.textContent = `Actualizado ${hora} · ${data.facturas?.length || 0} factura(s) en Siigo${data.resumen?.truncado ? " (primeras 500)" : ""}`;
        }
      }

      renderComparativoSiigo();
    } catch (err) {
      manejarError(err, "No se pudo consultar Siigo");
      renderComparativoSiigo();
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = textoOrig;
      }
    }
  }

  function activarPestanaFacturacion(tab) {
    const vistaPlat = document.getElementById("vista-plataforma");
    const vistaSiigo = document.getElementById("vista-siigo");
    const btnPlat = document.getElementById("btn-tab-plataforma");
    const btnSiigo = document.getElementById("btn-tab-siigo");
    const claseActiva = "flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-white transition-colors";
    const claseInactiva = "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold text-gray-600 hover:text-gray-900 transition-colors";

    const esSiigo = tab === "siigo";
    vistaPlat?.classList.toggle("hidden", esSiigo);
    vistaSiigo?.classList.toggle("hidden", !esSiigo);
    if (btnPlat) btnPlat.className = esSiigo ? claseInactiva : claseActiva;
    if (btnSiigo) btnSiigo.className = esSiigo ? claseActiva : claseInactiva;

    if (esSiigo && !siigoCargadoUnaVez) {
      consultarSiigo();
    } else if (esSiigo) {
      renderComparativoSiigo();
    }
  }

  aplicarRangoSiigo("anio");
  document.getElementById("btn-tab-plataforma")?.addEventListener("click", () => activarPestanaFacturacion("plataforma"));
  document.getElementById("btn-tab-siigo")?.addEventListener("click", () => activarPestanaFacturacion("siigo"));
  document.getElementById("btn-siigo-sync")?.addEventListener("click", consultarSiigo);
  document.querySelectorAll("[data-siigo-rango]").forEach((btn) => {
    btn.addEventListener("click", () => {
      aplicarRangoSiigo(btn.dataset.siigoRango);
      consultarSiigo();
    });
  });
  document.getElementById("siigo-desde")?.addEventListener("change", renderComparativoSiigo);
  document.getElementById("siigo-hasta")?.addEventListener("change", renderComparativoSiigo);
  document.getElementById("siigo-busqueda")?.addEventListener("input", renderComparativoSiigo);
  document.getElementById("siigo-filtro-estado")?.addEventListener("change", renderComparativoSiigo);
  document.getElementById("btn-siigo-exportar")?.addEventListener("click", async () => {
    if (!ultimasFilasComparativo.length) return mostrarAviso("No hay registros en el comparativo para exportar", "error");
    if (typeof asegurarXLSX === "function") await asegurarXLSX();
    const cols = ["N° Factura", "Fecha", "Cliente / Proyecto", "Valor Plataforma", "Valor Siigo", "Saldo Siigo", "Diferencia", "Estado"];
    const filas = ultimasFilasComparativo.map((r) => [
      r.numero,
      r.fecha || "—",
      r.detalle,
      r.valPlat !== null ? r.valPlat : "",
      r.valSiigo !== null ? r.valSiigo : "",
      r.saldoSiigo !== null ? r.saldoSiigo : "",
      r.diff,
      (ESTADOS_CONCILIACION[r.estado] || {}).label || r.estado,
    ]);
    descargarPlantillaExcel("comparativo_siigo.xlsx", cols, filas);
  });

  await Promise.all([cargarEmpresasFiltro(), cargarClientesNit()]);
  cargar();
})();
