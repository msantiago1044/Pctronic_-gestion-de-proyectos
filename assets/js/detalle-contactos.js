// ============================================================================
// Página de detalle con contactos múltiples (Clientes / Proveedores).
// Cada página define window.DETALLE_CONFIG antes de cargar este archivo:
//   {
//     tablaPadre: 'clientes', tablaHija: 'clientes_contactos', fk: 'cliente_id',
//     titulo: 'Cliente', volverHref: 'clientes.html',
//     tiposContacto: [{value, label}, ...],
//   }
// ============================================================================

(async () => {
  await window.pctronicReady;

  const cfg = window.DETALLE_CONFIG;
  const rolInfo = window.PCT_ROL_INFO || {};
  const PERMISOS_PADRE = {
    clientes: {
      ok: Boolean(rolInfo.puedeRegistrarClientes),
      msg: "Modo solo lectura: solo el área comercial o el Super Usuario puede editar clientes y sus contactos.",
    },
    proveedores: {
      ok: Boolean(rolInfo.puedeRegistrarProveedores),
      msg: "Modo solo lectura: solo el área de compras o el Super Usuario puede editar proveedores y sus contactos.",
    },
  };
  const reglaPadre = PERMISOS_PADRE[cfg?.tablaPadre];
  const puedeEscribir = rolInfo.puedeEditarTerceros !== false;
  const puedeEliminar = Boolean(rolInfo.puedeEliminar);

  const id = qs("id");
  let padre = null;
  let contactos = [];
  let editandoContactoId = null;

  if (!id) {
    window.location.href = cfg.volverHref;
    return;
  }

  if (!puedeEscribir) {
    const mainEl = document.querySelector("main");
    if (mainEl) {
      const banner = document.createElement("div");
      banner.className = "rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-800";
      banner.textContent = reglaPadre?.msg || "Modo solo lectura.";
      mainEl.insertBefore(banner, mainEl.firstChild);
    }
    document.getElementById("btn-guardar-padre")?.classList.add("hidden");
    document.getElementById("btn-nuevo-contacto")?.classList.add("hidden");
    ["campo-padre-nombre", "campo-padre-nit", "campo-padre-notas"].forEach((elId) => {
      const el = document.getElementById(elId);
      if (el) el.disabled = true;
    });
    if (cfg.campoExtra) {
      const extraEl = document.getElementById(`campo-padre-${cfg.campoExtra.key}`);
      if (extraEl) extraEl.disabled = true;
    }
  }

  async function cargarPadre() {
    const { data, error } = await window.sb.from(cfg.tablaPadre).select("*").eq("id", id).single();
    if (error || !data) {
      mostrarAviso(`No se encontró ${cfg.titulo.toLowerCase()}`, "error");
      window.location.href = cfg.volverHref;
      return;
    }
    padre = data;
    document.getElementById("detalle-nombre").textContent = padre.nombre;
    document.getElementById("campo-padre-nombre").value = padre.nombre || "";
    const inpContactoPadre = document.getElementById("campo-padre-contacto-nombre");
    if (inpContactoPadre) inpContactoPadre.value = padre.contacto_nombre || "";
    document.getElementById("campo-padre-nit").value = padre.nit || "";
    document.getElementById("campo-padre-notas").value = padre.notas || "";
    if (cfg.campoExtra) {
      const el = document.getElementById(`campo-padre-${cfg.campoExtra.key}`);
      if (el) el.value = padre[cfg.campoExtra.key] || "";
    }
  }

  async function cargarContactos() {
    const { data, error } = await window.sb
      .from(cfg.tablaHija)
      .select("*")
      .eq(cfg.fk, id)
      .order("nombre");
    if (error) return manejarError(error, "No se pudieron cargar los contactos");
    contactos = data || [];
    renderContactos();
  }

  function etiquetaTipo(valor) {
    const t = cfg.tiposContacto.find((t) => t.value === valor);
    return t ? t.label : valor;
  }

  function renderContactos() {
    const tbody = document.getElementById("tabla-contactos");
    tbody.innerHTML = contactos.length
      ? contactos
          .map(
            (c) => `
        <tr class="border-b border-gray-50 last:border-0 hover:bg-gray-50">
          <td class="px-4 py-3 font-medium text-gray-900">${escapeHtml(c.nombre)}</td>
          <td class="px-4 py-3">${escapeHtml(c.cargo || "—")}</td>
          <td class="px-4 py-3">${escapeHtml(etiquetaTipo(c.tipo_contacto))}</td>
          <td class="px-4 py-3">${escapeHtml(c.telefono || "—")}</td>
          <td class="px-4 py-3">${escapeHtml(c.email || "—")}</td>
          <td class="px-4 py-3 text-right whitespace-nowrap">
            ${
              puedeEscribir
                ? `<button class="btn-editar-contacto text-gray-400 hover:text-primary" data-id="${c.id}" title="Editar">
                    <span class="material-symbols-outlined text-[18px]">edit</span>
                  </button>
                  ${
                    puedeEliminar
                      ? `<button class="btn-borrar-contacto text-gray-400 hover:text-red-600" data-id="${c.id}" title="Borrar">
                          <span class="material-symbols-outlined text-[18px]">delete</span>
                        </button>`
                      : ""
                  }`
                : ""
            }
          </td>
        </tr>`
          )
          .join("")
      : `<tr><td class="px-4 py-8 text-center text-gray-400" colspan="6">Sin contactos registrados todavía.</td></tr>`;

    tbody.querySelectorAll(".btn-editar-contacto").forEach((btn) =>
      btn.addEventListener("click", () => abrirModalContacto(contactos.find((c) => c.id === btn.dataset.id)))
    );
    tbody.querySelectorAll(".btn-borrar-contacto").forEach((btn) =>
      btn.addEventListener("click", async () => {
        if (!confirm("¿Borrar este contacto?")) return;
        const { error } = await window.sb.from(cfg.tablaHija).delete().eq("id", btn.dataset.id);
        if (error) return manejarError(error, "No se pudo borrar el contacto");
        cargarContactos();
      })
    );
  }

  function abrirModalContacto(contacto) {
    editandoContactoId = contacto?.id || null;
    document.getElementById("modal-contacto-titulo").textContent = contacto ? "Editar contacto" : "Nuevo contacto";
    document.getElementById("campo-contacto-nombre").value = contacto?.nombre || "";
    document.getElementById("campo-contacto-cargo").value = contacto?.cargo || "";
    document.getElementById("campo-contacto-telefono").value = contacto?.telefono || "";
    document.getElementById("campo-contacto-email").value = contacto?.email || "";
    const selectTipo = document.getElementById("campo-contacto-tipo");
    selectTipo.innerHTML = cfg.tiposContacto
      .map((t) => `<option value="${escapeHtml(t.value)}" ${contacto?.tipo_contacto === t.value ? "selected" : ""}>${escapeHtml(t.label)}</option>`)
      .join("");
    document.getElementById("modal-contacto").classList.remove("hidden");
    document.getElementById("modal-contacto").classList.add("flex");
  }

  function cerrarModalContacto() {
    document.getElementById("modal-contacto").classList.add("hidden");
    document.getElementById("modal-contacto").classList.remove("flex");
  }

  document.getElementById("btn-nuevo-contacto").addEventListener("click", () => {
    if (!puedeEscribir) return mostrarAviso(reglaPadre?.msg || "Sin permisos de escritura.", "error");
    abrirModalContacto(null);
  });
  document.getElementById("modal-contacto-cancelar").addEventListener("click", cerrarModalContacto);

  document.getElementById("modal-contacto-guardar").addEventListener("click", async () => {
    if (!puedeEscribir) return mostrarAviso(reglaPadre?.msg || "Sin permisos de escritura.", "error");
    const modalC = document.getElementById("modal-contacto");
    if (typeof validarFormularioContenedor === "function" && modalC && !validarFormularioContenedor(modalC).ok) return;
    const nombre = document.getElementById("campo-contacto-nombre").value.trim();
    if (!nombre) return mostrarAviso("El nombre del contacto es obligatorio", "error");
    const payload = {
      [cfg.fk]: id,
      nombre,
      cargo: document.getElementById("campo-contacto-cargo").value.trim() || null,
      tipo_contacto: document.getElementById("campo-contacto-tipo").value,
      telefono: document.getElementById("campo-contacto-telefono").value.trim() || null,
      email: document.getElementById("campo-contacto-email").value.trim() || null,
    };
    const query = editandoContactoId
      ? window.sb.from(cfg.tablaHija).update(payload).eq("id", editandoContactoId)
      : window.sb.from(cfg.tablaHija).insert(payload);
    const { error } = await query;
    if (error) return manejarError(error, "No se pudo guardar el contacto");
    cerrarModalContacto();
    mostrarAviso("Contacto guardado", "exito");
    cargarContactos();
  });

  document.getElementById("btn-guardar-padre").addEventListener("click", async () => {
    if (!puedeEscribir) return mostrarAviso(reglaPadre?.msg || "Sin permisos de escritura.", "error");
    const seccion = document.querySelector("main section:first-of-type");
    if (typeof validarFormularioContenedor === "function" && seccion && !validarFormularioContenedor(seccion).ok) return;
    const payload = {
      nombre: document.getElementById("campo-padre-nombre").value.trim(),
      contacto_nombre: document.getElementById("campo-padre-contacto-nombre")?.value.trim() || null,
      nit: document.getElementById("campo-padre-nit").value.trim() || null,
      notas: document.getElementById("campo-padre-notas").value.trim() || null,
    };
    if (!payload.nombre) return mostrarAviso("La razón social es obligatoria", "error");
    if (cfg.campoExtra) {
      payload[cfg.campoExtra.key] = document.getElementById(`campo-padre-${cfg.campoExtra.key}`).value.trim() || null;
    }
    let { error } = await window.sb.from(cfg.tablaPadre).update(payload).eq("id", id);
    if (error && "contacto_nombre" in payload) {
      const msg = `${error.code || ""} ${error.message || ""}`.toLowerCase();
      if (msg.includes("contacto_nombre") || msg.includes("42703") || msg.includes("pgrst204")) {
        const { contacto_nombre: _omit, ...payloadCompat } = payload;
        ({ error } = await window.sb.from(cfg.tablaPadre).update(payloadCompat).eq("id", id));
      }
    }
    if (error) return manejarError(error, "No se pudo guardar");
    mostrarAviso("Datos guardados", "exito");
    cargarPadre();
  });

  await cargarPadre();
  await cargarContactos();
})();
