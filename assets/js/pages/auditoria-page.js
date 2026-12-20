// ============================================================================
// TRAZABILIDAD / AUDITORÍA GLOBAL
// Muestra creaciones, ediciones y eliminaciones registradas automáticamente
// por `public.fn_auditar_cambio()` en `public.auditoria_cambios`.
// Acceso: Super Usuario y Directivo.
// ============================================================================
document.addEventListener("DOMContentLoaded", async () => {
  await window.pctronicReady;

  if (!window.PCT_ROL_INFO?.puedeVerAuditoria) {
    document.querySelector("main").innerHTML = `
      <div class="rounded-xl border border-gray-200 bg-white p-8 text-center text-gray-500">
        Solo el Super Usuario y el Directivo pueden consultar la trazabilidad de cambios.
      </div>`;
    return;
  }

  const PAGE_SIZE = 50;
  let pagina = 0;
  let totalRegistros = 0;
  let filasActuales = [];
  let perfilesMap = new Map();

  const MODULOS_LISTA = [
    "Proyectos",
    "CRM Comercial",
    "Ofertas Pre-venta",
    "Compras",
    "Terceros",
    "Facturación",
    "Suministros",
    "Empresas",
    "Usuarios",
    "Configuración",
    "Mejoras Plataforma",
  ];

  const ACCION_META = {
    INSERT: { label: "Creó", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
    UPDATE: { label: "Editó", cls: "bg-blue-50 text-blue-700 border-blue-200" },
    DELETE: { label: "Eliminó", cls: "bg-red-50 text-red-700 border-red-200" },
  };

  const ROLES_CFG = window.PCT_ROLES_CONFIG || {};

  function etiquetaRol(rol) {
    if (!rol) return "";
    if (rol === "admin") return "Super Usuario";
    if (rol === "miembro") return "Coordinador de Proyectos";
    if (rol === "sistema") return "Sistema / SQL";
    return ROLES_CFG[rol]?.label || rol;
  }

  function formatearFechaHora(iso) {
    if (!iso) return "—";
    try {
      return new Intl.DateTimeFormat("es-CO", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: true,
      }).format(new Date(iso));
    } catch (e) {
      return String(iso);
    }
  }

  function formatearValor(val) {
    if (val === null || val === undefined) return "—";
    if (typeof val === "boolean") return val ? "Sí" : "No";
    if (typeof val === "object") {
      try {
        return JSON.stringify(val, null, 2);
      } catch (e) {
        return String(val);
      }
    }
    const str = String(val);
    return str === "" ? "—" : str;
  }

  function escaparCsv(val) {
    const s = String(val ?? "").replace(/\r?\n/g, " ");
    return `"${s.replace(/"/g, '""')}"`;
  }

  function esErrorTablaInexistente(error) {
    const msg = `${error?.code || ""} ${error?.message || ""} ${error?.details || ""}`.toLowerCase();
    return (
      msg.includes("auditoria_cambios") &&
      (msg.includes("42p01") || msg.includes("does not exist") || msg.includes("not found") || msg.includes("pgrst205"))
    );
  }

  function llenarSelectModulo() {
    const sel = document.getElementById("f-modulo");
    if (!sel) return;
    sel.innerHTML =
      `<option value="">Todos</option>` +
      MODULOS_LISTA.map((m) => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`).join("");
  }

  async function cargarUsuariosFiltro() {
    const sel = document.getElementById("f-usuario");
    if (!sel) return;
    const { data, error } = await window.sb
      .from("profiles")
      .select("id, nombre_completo, email, rol")
      .order("nombre_completo");
    if (error || !Array.isArray(data)) return;
    perfilesMap = new Map(data.map((p) => [p.id, p]));
    sel.innerHTML =
      `<option value="">Todos</option>` +
      data
        .map((p) => {
          const nombre = p.nombre_completo || p.email || p.id;
          return `<option value="${escapeHtml(p.id)}">${escapeHtml(nombre)}</option>`;
        })
        .join("");
  }

  function obtenerFiltros() {
    return {
      busqueda: (document.getElementById("f-busqueda")?.value || "").trim(),
      usuarioId: document.getElementById("f-usuario")?.value || "",
      modulo: document.getElementById("f-modulo")?.value || "",
      accion: document.getElementById("f-accion")?.value || "",
      desde: document.getElementById("f-desde")?.value || "",
      hasta: document.getElementById("f-hasta")?.value || "",
    };
  }

  function construirQuery(countMode = "exact", conPaginacion = true) {
    const f = obtenerFiltros();
    let q = window.sb
      .from("auditoria_cambios")
      .select("*", { count: countMode })
      .order("created_at", { ascending: false });

    if (f.usuarioId) q = q.eq("usuario_id", f.usuarioId);
    if (f.modulo) q = q.eq("modulo", f.modulo);
    if (f.accion) q = q.eq("accion", f.accion);
    if (f.desde) q = q.gte("created_at", `${f.desde}T00:00:00`);
    if (f.hasta) q = q.lte("created_at", `${f.hasta}T23:59:59.999`);
    if (f.busqueda) {
      const term = f.busqueda.replace(/[,()*%\\]/g, " ").trim();
      if (term) {
        q = q.or(`resumen.ilike.%${term}%,usuario_nombre.ilike.%${term}%,tabla.ilike.%${term}%`);
      }
    }

    if (conPaginacion) {
      const from = pagina * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;
      q = q.range(from, to);
    } else {
      q = q.limit(2000);
    }

    return q;
  }

  function renderKPIs() {
    const inserts = filasActuales.filter((r) => r.accion === "INSERT").length;
    const updates = filasActuales.filter((r) => r.accion === "UPDATE").length;
    const deletes = filasActuales.filter((r) => r.accion === "DELETE").length;
    document.getElementById("kpi-total").textContent = String(totalRegistros);
    document.getElementById("kpi-inserts").textContent = String(inserts);
    document.getElementById("kpi-updates").textContent = String(updates);
    document.getElementById("kpi-deletes").textContent = String(deletes);
  }

  function renderPaginacion() {
    const totalPags = Math.max(1, Math.ceil(totalRegistros / PAGE_SIZE));
    const desde = totalRegistros === 0 ? 0 : pagina * PAGE_SIZE + 1;
    const hasta = Math.min(totalRegistros, pagina * PAGE_SIZE + filasActuales.length);
    document.getElementById("pag-info").textContent = `Mostrando ${desde}–${hasta} de ${totalRegistros}`;
    document.getElementById("pag-actual").textContent = `Página ${pagina + 1} de ${totalPags}`;
    document.getElementById("btn-prev").disabled = pagina <= 0;
    document.getElementById("btn-next").disabled = pagina + 1 >= totalPags;
  }

  function renderTabla() {
    const tbody = document.getElementById("tabla-auditoria");
    if (!filasActuales.length) {
      tbody.innerHTML = `<tr><td class="px-4 py-8 text-center text-gray-400" colspan="6">No hay cambios registrados con esos filtros.</td></tr>`;
      return;
    }

    tbody.innerHTML = filasActuales
      .map((r) => {
        const meta = ACCION_META[r.accion] || { label: r.accion, cls: "bg-gray-100 text-gray-700 border-gray-200" };
        const campos = Array.isArray(r.campos_modificados) ? r.campos_modificados : [];
        const camposHtml =
          r.accion === "UPDATE" && campos.length
            ? `<div class="mt-1 flex flex-wrap gap-1">${campos
                .slice(0, 6)
                .map((c) => `<span class="rounded bg-gray-100 px-1.5 py-0.5 font-mono text-[10px] text-gray-600">${escapeHtml(c)}</span>`)
                .join("")}${
                campos.length > 6 ? `<span class="text-[10px] text-gray-400">+${campos.length - 6} más</span>` : ""
              }</div>`
            : "";

        const rolTxt = etiquetaRol(r.usuario_rol);
        return `
          <tr class="border-b border-gray-100 last:border-0 hover:bg-gray-50/70">
            <td class="px-4 py-3 text-xs text-gray-700 whitespace-nowrap tabular-nums">${escapeHtml(formatearFechaHora(r.created_at))}</td>
            <td class="px-4 py-3 align-top">
              <div class="text-xs font-semibold text-gray-900">${escapeHtml(r.usuario_nombre || "Sistema")}</div>
              <div class="text-[11px] text-gray-500">${escapeHtml(rolTxt)}${r.usuario_email ? ` · ${escapeHtml(r.usuario_email)}` : ""}</div>
            </td>
            <td class="px-4 py-3 align-top whitespace-nowrap">
              <span class="inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.cls}">
                ${escapeHtml(meta.label)}
              </span>
            </td>
            <td class="px-4 py-3 align-top">
              <div class="text-xs font-semibold text-gray-800">${escapeHtml(r.modulo || "—")}</div>
              <div class="font-mono text-[10px] text-gray-400">${escapeHtml(r.tabla || "")}</div>
            </td>
            <td class="px-4 py-3 align-top max-w-md">
              <div class="text-xs font-medium text-gray-900 break-words">${escapeHtml(r.resumen || r.registro_id || "—")}</div>
              ${camposHtml}
            </td>
            <td class="px-4 py-3 text-right align-top whitespace-nowrap">
              <button type="button" data-ver-detalle="${escapeHtml(r.id)}"
                class="rounded-md border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-primary hover:bg-blue-50">
                Ver detalle
              </button>
            </td>
          </tr>`;
      })
      .join("");
  }

  async function cargar() {
    const avisoEl = document.getElementById("aviso-migracion");
    const tbody = document.getElementById("tabla-auditoria");
    tbody.innerHTML = `<tr><td class="px-4 py-8 text-center text-gray-400" colspan="6">Cargando trazabilidad…</td></tr>`;

    try {
      const { data, error, count } = await construirQuery("exact", true);
      if (error) {
        if (esErrorTablaInexistente(error)) {
          avisoEl.classList.remove("hidden");
          avisoEl.innerHTML = `
            <p class="font-semibold">Migración pendiente en Supabase</p>
            <p class="mt-1">Aún no existe la tabla <code>public.auditoria_cambios</code>. Ejecuta el script
            <code>sql/migracion_2026-12_auditoria_terceros.sql</code> en el <strong>SQL Editor</strong> de Supabase para activar el registro automático de cambios.</p>`;
          tbody.innerHTML = `<tr><td class="px-4 py-8 text-center text-gray-400" colspan="6">Pendiente de ejecutar la migración SQL.</td></tr>`;
          filasActuales = [];
          totalRegistros = 0;
          renderKPIs();
          renderPaginacion();
          return;
        }
        throw error;
      }

      avisoEl.classList.add("hidden");
      filasActuales = data || [];
      totalRegistros = Number(count || 0);
      renderKPIs();
      renderTabla();
      renderPaginacion();
    } catch (err) {
      manejarError(err, "No se pudo cargar la trazabilidad");
      tbody.innerHTML = `<tr><td class="px-4 py-8 text-center text-red-500" colspan="6">Error al consultar la trazabilidad.</td></tr>`;
    }
  }

  // Modal detalle
  const modal = document.getElementById("modal-detalle");
  function abrirModal(r) {
    const meta = ACCION_META[r.accion] || { label: r.accion };
    document.getElementById("modal-detalle-titulo").textContent = `${meta.label} · ${r.modulo} (${r.tabla})`;
    document.getElementById("modal-detalle-sub").textContent =
      `${formatearFechaHora(r.created_at)} · ${r.usuario_nombre || "Sistema"} (${etiquetaRol(r.usuario_rol)})` +
      (r.registro_id ? ` · ID: ${r.registro_id}` : "");

    const body = document.getElementById("modal-detalle-body");
    const ant = r.datos_anteriores && typeof r.datos_anteriores === "object" ? r.datos_anteriores : {};
    const nue = r.datos_nuevos && typeof r.datos_nuevos === "object" ? r.datos_nuevos : {};

    let tablaHtml = "";
    if (r.accion === "UPDATE") {
      const keys = Array.isArray(r.campos_modificados) && r.campos_modificados.length
        ? r.campos_modificados
        : Array.from(new Set([...Object.keys(ant), ...Object.keys(nue)])).sort();

      tablaHtml = keys.length
        ? `
          <div class="overflow-x-auto rounded-lg border border-gray-200">
            <table class="w-full text-left text-xs">
              <thead class="bg-gray-50 uppercase text-gray-500">
                <tr>
                  <th class="px-3 py-2">Campo</th>
                  <th class="px-3 py-2">Valor anterior</th>
                  <th class="px-3 py-2">Valor nuevo</th>
                </tr>
              </thead>
              <tbody>
                ${keys
                  .map(
                    (k) => `
                  <tr class="border-t border-gray-100">
                    <td class="px-3 py-2 font-mono font-semibold text-gray-700 align-top whitespace-nowrap">${escapeHtml(k)}</td>
                    <td class="px-3 py-2 text-red-700 bg-red-50/40 align-top break-all whitespace-pre-wrap">${escapeHtml(formatearValor(ant[k]))}</td>
                    <td class="px-3 py-2 text-emerald-700 bg-emerald-50/40 align-top break-all whitespace-pre-wrap">${escapeHtml(formatearValor(nue[k]))}</td>
                  </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>`
        : `<p class="text-xs text-gray-500">Sin diferencias registradas.</p>`;
    } else {
      const src = r.accion === "DELETE" ? ant : nue;
      const keys = Object.keys(src).sort();
      const tituloBloque = r.accion === "DELETE" ? "Datos que tenía el registro eliminado" : "Datos del nuevo registro";
      tablaHtml = keys.length
        ? `
          <p class="text-xs font-semibold text-gray-700 mb-2">${escapeHtml(tituloBloque)}</p>
          <div class="overflow-x-auto rounded-lg border border-gray-200">
            <table class="w-full text-left text-xs">
              <thead class="bg-gray-50 uppercase text-gray-500">
                <tr>
                  <th class="px-3 py-2">Campo</th>
                  <th class="px-3 py-2">Valor</th>
                </tr>
              </thead>
              <tbody>
                ${keys
                  .map(
                    (k) => `
                  <tr class="border-t border-gray-100">
                    <td class="px-3 py-2 font-mono font-semibold text-gray-700 align-top whitespace-nowrap">${escapeHtml(k)}</td>
                    <td class="px-3 py-2 text-gray-800 align-top break-all whitespace-pre-wrap">${escapeHtml(formatearValor(src[k]))}</td>
                  </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>`
        : `<p class="text-xs text-gray-500">Sin detalle disponible.</p>`;
    }

    body.innerHTML = `
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg bg-gray-50 border border-gray-100 p-3 text-xs">
        <div><span class="font-semibold text-gray-600">Registro:</span> ${escapeHtml(r.resumen || "—")}</div>
        <div><span class="font-semibold text-gray-600">Correo:</span> ${escapeHtml(r.usuario_email || "—")}</div>
      </div>
      ${tablaHtml}`;

    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }

  function cerrarModal() {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }

  document.getElementById("modal-cerrar")?.addEventListener("click", cerrarModal);
  document.getElementById("modal-btn-cerrar")?.addEventListener("click", cerrarModal);
  modal?.addEventListener("click", (e) => {
    if (e.target === modal) cerrarModal();
  });

  document.getElementById("tabla-auditoria")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-ver-detalle]");
    if (!btn) return;
    const reg = filasActuales.find((x) => x.id === btn.dataset.verDetalle);
    if (reg) abrirModal(reg);
  });

  document.getElementById("btn-filtrar")?.addEventListener("click", () => {
    pagina = 0;
    cargar();
  });

  document.getElementById("f-busqueda")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      pagina = 0;
      cargar();
    }
  });

  document.getElementById("btn-limpiar")?.addEventListener("click", () => {
    document.getElementById("f-busqueda").value = "";
    document.getElementById("f-usuario").value = "";
    document.getElementById("f-modulo").value = "";
    document.getElementById("f-accion").value = "";
    document.getElementById("f-desde").value = "";
    document.getElementById("f-hasta").value = "";
    pagina = 0;
    cargar();
  });

  document.getElementById("btn-refrescar")?.addEventListener("click", cargar);

  document.getElementById("btn-prev")?.addEventListener("click", () => {
    if (pagina > 0) {
      pagina -= 1;
      cargar();
    }
  });

  document.getElementById("btn-next")?.addEventListener("click", () => {
    const totalPags = Math.max(1, Math.ceil(totalRegistros / PAGE_SIZE));
    if (pagina + 1 < totalPags) {
      pagina += 1;
      cargar();
    }
  });

  document.getElementById("btn-exportar-csv")?.addEventListener("click", async () => {
    const btn = document.getElementById("btn-exportar-csv");
    btn.disabled = true;
    try {
      const { data, error } = await construirQuery("planned", false);
      if (error) throw error;
      const rows = data || [];
      if (!rows.length) {
        mostrarAviso("No hay registros para exportar con los filtros actuales.", "info");
        return;
      }
      const headers = [
        "Fecha y hora",
        "Usuario",
        "Correo",
        "Rol",
        "Acción",
        "Módulo",
        "Tabla",
        "ID Registro",
        "Resumen",
        "Campos modificados",
        "Datos anteriores",
        "Datos nuevos",
      ];
      const csvLines = [headers.map(escaparCsv).join(",")];
      for (const r of rows) {
        const meta = ACCION_META[r.accion]?.label || r.accion;
        csvLines.push(
          [
            formatearFechaHora(r.created_at),
            r.usuario_nombre || "",
            r.usuario_email || "",
            etiquetaRol(r.usuario_rol),
            meta,
            r.modulo || "",
            r.tabla || "",
            r.registro_id || "",
            r.resumen || "",
            Array.isArray(r.campos_modificados) ? r.campos_modificados.join("; ") : "",
            r.datos_anteriores ? JSON.stringify(r.datos_anteriores) : "",
            r.datos_nuevos ? JSON.stringify(r.datos_nuevos) : "",
          ]
            .map(escaparCsv)
            .join(",")
        );
      }
      const blob = new Blob(["\uFEFF" + csvLines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `trazabilidad_pctronic_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      mostrarAviso(`Exportados ${rows.length} registros a CSV.`, "exito");
    } catch (err) {
      manejarError(err, "No se pudo exportar la trazabilidad");
    } finally {
      btn.disabled = false;
    }
  });

  llenarSelectModulo();
  await cargarUsuariosFiltro();
  await cargar();
});
