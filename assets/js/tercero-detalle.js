// ============================================================================
// TERCERO DETALLE · Edición del tercero (con sincronización a tablas legacy)
// y gestión de contactos (`terceros_contactos`).
// ============================================================================
(async () => {
  await window.pctronicReady;

  const id = qs("id");
  if (!id) {
    window.location.href = "terceros.html";
    return;
  }

  const rolInfo = window.PCT_ROL_INFO || {};
  const esSuperUsuario = Boolean(rolInfo.esSuperUsuario);
  const puedeRegistrarClientes = Boolean(rolInfo.puedeRegistrarClientes);
  const puedeRegistrarProveedores = Boolean(rolInfo.puedeRegistrarProveedores);
  const puedeRegistrarContratistas = Boolean(rolInfo.puedeRegistrarContratistas);
  const puedeEliminar = Boolean(rolInfo.puedeEliminar);

  let tercero = null;
  let contactos = [];
  let editandoContactoId = null;
  let puedeEditar = false;

  function puedeEditarTercero(t) {
    if (!t) return false;
    return rolInfo.puedeEditarTerceros !== false;
  }

  function configurarEstadoCheckbox(chk, permitido) {
    if (!chk) return;
    chk.disabled = !permitido;
    const label = chk.closest("label");
    if (label) {
      label.classList.toggle("opacity-50", !permitido);
      label.classList.toggle("cursor-not-allowed", !permitido);
      label.classList.toggle("cursor-pointer", permitido);
    }
  }

  function aplicarPermisosDetalle() {
    puedeEditar = puedeEditarTercero(tercero);
    const btnGuardar = document.getElementById("btn-guardar-tercero");
    const btnNuevoC = document.getElementById("btn-nuevo-contacto");
    const prevBanner = document.getElementById("banner-solo-lectura-tercero");
    if (prevBanner) prevBanner.remove();

    if (!puedeEditar) {
      const mainEl = document.querySelector("main");
      if (mainEl) {
        const banner = document.createElement("div");
        banner.id = "banner-solo-lectura-tercero";
        banner.className = "rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-800";
        banner.textContent = "Modo solo lectura: tu área no tiene permiso para editar este tipo de tercero ni sus contactos.";
        mainEl.insertBefore(banner, mainEl.firstChild);
      }
      document.querySelectorAll("main section:first-of-type input, main section:first-of-type select, main section:first-of-type textarea").forEach((el) => {
        el.disabled = true;
      });
      if (btnGuardar) btnGuardar.classList.add("hidden");
      if (btnNuevoC) btnNuevoC.classList.add("hidden");
    } else {
      configurarEstadoCheckbox(chkCli, puedeRegistrarClientes);
      configurarEstadoCheckbox(chkProv, puedeRegistrarProveedores);
      configurarEstadoCheckbox(chkCont, puedeRegistrarContratistas);
      if (btnGuardar) btnGuardar.classList.remove("hidden");
      if (btnNuevoC) btnNuevoC.classList.remove("hidden");
    }
  }

  const chkCli = document.getElementById("d-es-cliente");
  const chkProv = document.getElementById("d-es-proveedor");
  const chkCont = document.getElementById("d-es-contratista");
  const secProv = document.getElementById("d-sec-proveedor");
  const secCont = document.getElementById("d-sec-contratista");
  const selCategoria = document.getElementById("d-categoria");
  const inputCategoriaOtra = document.getElementById("d-categoria-otra");
  const selEspecialidad = document.getElementById("d-especialidad");
  const inputEspecialidadOtra = document.getElementById("d-especialidad-otra");

  inicializarSelectCategoriaProveedor(selCategoria, inputCategoriaOtra);
  inicializarSelectCatalogoTexto(selEspecialidad, inputEspecialidadOtra, {
    base: ESPECIALIDADES_CONTRATISTA,
    placeholder: "Seleccionar especialidad...",
  });
  if (typeof activarCamposMoneda === "function") activarCamposMoneda();

  function toggleSecciones() {
    secProv.classList.toggle("hidden", !chkProv.checked);
    secCont.classList.toggle("hidden", !chkCont.checked);
  }
  chkProv.addEventListener("change", toggleSecciones);
  chkCont.addEventListener("change", toggleSecciones);

  async function cargarTercero() {
    const { data, error } = await window.sb.from("terceros").select("*").eq("id", id).single();
    if (error) return manejarError(error, "No se pudo cargar el tercero");
    tercero = data;

    document.getElementById("detalle-nombre").textContent = tercero.nombre;
    document.getElementById("d-nombre").value = tercero.nombre || "";
    const inpContacto = document.getElementById("d-contacto-nombre");
    if (inpContacto) inpContacto.value = tercero.contacto_nombre || "";
    document.getElementById("d-identificacion").value = tercero.identificacion || "";
    document.getElementById("d-telefono").value = tercero.telefono || "";
    document.getElementById("d-email").value = tercero.email || "";
    document.getElementById("d-direccion").value = tercero.direccion || "";
    document.getElementById("d-notas").value = tercero.notas || "";

    chkCli.checked = !!tercero.es_cliente;
    chkProv.checked = !!tercero.es_proveedor;
    chkCont.checked = !!tercero.es_contratista;

    asignarValorCategoriaProveedor(selCategoria, tercero.categoria || "", inputCategoriaOtra);
    document.getElementById("d-aplica-retencion").checked = !!tercero.aplica_retencion;
    document.getElementById("d-porcentaje-retencion").value = tercero.porcentaje_retencion ?? 0;
    document.getElementById("d-porcentaje-ica").value = tercero.porcentaje_ica ?? 0;
    establecerValorMoneda(document.getElementById("d-monto-minimo"), tercero.monto_minimo_retencion ?? 0);

    asignarValorSelectCatalogoTexto(selEspecialidad, tercero.especialidad || "", inputEspecialidadOtra, {
      base: ESPECIALIDADES_CONTRATISTA,
      placeholder: "Seleccionar especialidad...",
    });
    document.getElementById("d-tipo-persona").value = tercero.tipo_persona || "empresa";
    document.getElementById("d-declarante-renta").checked = !!tercero.es_declarante_renta;

    toggleSecciones();
    aplicarPermisosDetalle();
  }

  document.getElementById("btn-guardar-tercero").addEventListener("click", async () => {
    if (!puedeEditar) {
      return mostrarAviso("Tu área no tiene permiso para editar este tercero.", "error");
    }
    const nombre = document.getElementById("d-nombre").value.trim();
    if (!nombre) return mostrarAviso("El nombre es obligatorio", "error");

    const esClienteFinal = puedeRegistrarClientes ? chkCli.checked : Boolean(tercero?.es_cliente);
    const esProveedorFinal = puedeRegistrarProveedores ? chkProv.checked : Boolean(tercero?.es_proveedor);
    const esContratistaFinal = puedeRegistrarContratistas ? chkCont.checked : Boolean(tercero?.es_contratista);

    if (!esClienteFinal && !esProveedorFinal && !esContratistaFinal) {
      return mostrarAviso("Debe tener al menos un rol activo", "error");
    }

    const pctRet = Number(document.getElementById("d-porcentaje-retencion").value || 0);
    const pctIca = Number(document.getElementById("d-porcentaje-ica").value || 0);
    const montoMin = valorMoneda(document.getElementById("d-monto-minimo"));
    if (!Number.isFinite(pctRet) || pctRet < 0 || pctRet > 100) {
      return mostrarAviso("El porcentaje de retención debe estar entre 0 y 100", "error");
    }
    if (!Number.isFinite(pctIca) || pctIca < 0 || pctIca > 100) {
      return mostrarAviso("El porcentaje de ICA debe estar entre 0 y 100", "error");
    }
    if (!Number.isFinite(montoMin) || montoMin < 0) {
      return mostrarAviso("El monto mínimo de retención debe ser mayor o igual a 0", "error");
    }

    if (typeof validarFormularioContenedor === "function") {
      const seccionDatos = document.querySelector("main section:first-of-type");
      if (seccionDatos && !validarFormularioContenedor(seccionDatos).ok) return;
    }

    const payload = {
      nombre,
      contacto_nombre: document.getElementById("d-contacto-nombre")?.value.trim() || null,
      identificacion: document.getElementById("d-identificacion").value.trim() || null,
      telefono: document.getElementById("d-telefono").value.trim() || null,
      email: document.getElementById("d-email").value.trim() || null,
      direccion: document.getElementById("d-direccion").value.trim() || null,
      notas: document.getElementById("d-notas").value.trim() || null,
      es_cliente: esClienteFinal,
      es_proveedor: esProveedorFinal,
      es_contratista: esContratistaFinal,
      categoria: leerValorCategoriaProveedor(selCategoria, inputCategoriaOtra),
      aplica_retencion: document.getElementById("d-aplica-retencion").checked,
      porcentaje_retencion: pctRet,
      porcentaje_ica: pctIca,
      monto_minimo_retencion: montoMin,
      especialidad: leerValorSelectCatalogoTexto(selEspecialidad, inputEspecialidadOtra),
      tipo_persona: document.getElementById("d-tipo-persona").value || "empresa",
      es_declarante_renta: document.getElementById("d-declarante-renta").checked,
      cliente_id: tercero.cliente_id || null,
      proveedor_id: tercero.proveedor_id || null,
      contratista_id: tercero.contratista_id || null,
    };

    const esColumnaFaltante = (err) => {
      const s = `${err?.code || ""} ${err?.message || ""} ${err?.details || ""}`.toLowerCase();
      return s.includes("contacto_nombre") || s.includes("42703") || s.includes("pgrst204");
    };
    const quitarContacto = (obj) => {
      const { contacto_nombre: _omit, ...resto } = obj;
      return resto;
    };

    try {
      if (payload.es_cliente && puedeRegistrarClientes) {
        const cliData = { nombre: payload.nombre, contacto_nombre: payload.contacto_nombre, nit: payload.identificacion, notas: payload.notas };
        if (payload.cliente_id) {
          let { error } = await window.sb.from("clientes").update(cliData).eq("id", payload.cliente_id);
          if (error && esColumnaFaltante(error)) ({ error } = await window.sb.from("clientes").update(quitarContacto(cliData)).eq("id", payload.cliente_id));
          if (error) throw error;
        } else {
          let { data, error } = await window.sb.from("clientes").insert(cliData).select("id").single();
          if (error && esColumnaFaltante(error)) ({ data, error } = await window.sb.from("clientes").insert(quitarContacto(cliData)).select("id").single());
          if (error) throw error;
          payload.cliente_id = data.id;
        }
      }
      if (payload.es_proveedor && puedeRegistrarProveedores) {
        const provData = {
          nombre: payload.nombre,
          contacto_nombre: payload.contacto_nombre,
          nit: payload.identificacion,
          categoria: payload.categoria,
          notas: payload.notas,
          aplica_retencion: payload.aplica_retencion,
          porcentaje_retencion: payload.porcentaje_retencion,
          porcentaje_ica: payload.porcentaje_ica,
          monto_minimo_retencion: payload.monto_minimo_retencion,
        };
        if (payload.proveedor_id) {
          let { error } = await window.sb.from("proveedores").update(provData).eq("id", payload.proveedor_id);
          if (error && esColumnaFaltante(error)) ({ error } = await window.sb.from("proveedores").update(quitarContacto(provData)).eq("id", payload.proveedor_id));
          if (error) throw error;
        } else {
          let { data, error } = await window.sb.from("proveedores").insert(provData).select("id").single();
          if (error && esColumnaFaltante(error)) ({ data, error } = await window.sb.from("proveedores").insert(quitarContacto(provData)).select("id").single());
          if (error) throw error;
          payload.proveedor_id = data.id;
        }
      }
      if (payload.es_contratista && puedeRegistrarContratistas) {
        const contData = {
          nombre: payload.nombre,
          contacto_nombre: payload.contacto_nombre,
          especialidad: payload.especialidad,
          identificacion: payload.identificacion,
          tipo_persona: payload.tipo_persona,
          es_declarante_renta: payload.es_declarante_renta,
          telefono: payload.telefono,
          email: payload.email,
        };
        if (payload.contratista_id) {
          let { error } = await window.sb.from("contratistas").update(contData).eq("id", payload.contratista_id);
          if (error && esColumnaFaltante(error)) ({ error } = await window.sb.from("contratistas").update(quitarContacto(contData)).eq("id", payload.contratista_id));
          if (error) throw error;
        } else {
          let { data, error } = await window.sb.from("contratistas").insert(contData).select("id").single();
          if (error && esColumnaFaltante(error)) ({ data, error } = await window.sb.from("contratistas").insert(quitarContacto(contData)).select("id").single());
          if (error) throw error;
          payload.contratista_id = data.id;
        }
      }

      let { data, error } = await window.sb.from("terceros").update(payload).eq("id", id).select().single();
      if (error && esColumnaFaltante(error)) {
        ({ data, error } = await window.sb.from("terceros").update(quitarContacto(payload)).eq("id", id).select().single());
      }
      if (error) throw error;
      tercero = data;
      document.getElementById("detalle-nombre").textContent = tercero.nombre;
      mostrarAviso("Cambios guardados", "exito");
    } catch (err) {
      manejarError(err, "No se pudo guardar los cambios");
    }
  });

  // Contactos
  const modalC = document.getElementById("modal-contacto");
  function abrirModalContacto(c = null) {
    editandoContactoId = c ? c.id : null;
    document.getElementById("modal-contacto-titulo").textContent = c ? "Editar contacto" : "Nuevo contacto";
    document.getElementById("c-nombre").value = c?.nombre || "";
    document.getElementById("c-cargo").value = c?.cargo || "";
    document.getElementById("c-tipo").value = c?.tipo_contacto || "comercial";
    document.getElementById("c-telefono").value = c?.telefono || "";
    document.getElementById("c-email").value = c?.email || "";
    modalC.classList.remove("hidden");
    modalC.classList.add("flex");
  }
  function cerrarModalContacto() {
    modalC.classList.add("hidden");
    modalC.classList.remove("flex");
    editandoContactoId = null;
  }

  document.getElementById("btn-nuevo-contacto").addEventListener("click", () => {
    if (!puedeEditar) return mostrarAviso("Tu área no tiene permiso para agregar contactos a este tercero.", "error");
    abrirModalContacto(null);
  });
  document.getElementById("c-cancelar").addEventListener("click", cerrarModalContacto);

  async function cargarContactos() {
    const { data, error } = await window.sb
      .from("terceros_contactos")
      .select("*")
      .eq("tercero_id", id)
      .order("created_at");
    if (error) return manejarError(error, "No se pudo cargar los contactos");
    contactos = data || [];
    const tbody = document.getElementById("tabla-contactos");
    tbody.innerHTML = contactos.length
      ? contactos
          .map(
            (c) => `
          <tr class="border-b border-gray-50 last:border-0">
            <td class="px-4 py-3 font-medium">${escapeHtml(c.nombre)}</td>
            <td class="px-4 py-3 text-gray-600">${escapeHtml(c.cargo || "—")}</td>
            <td class="px-4 py-3"><span class="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700">${escapeHtml(c.tipo_contacto || "otro")}</span></td>
            <td class="px-4 py-3 text-gray-600">${escapeHtml(c.telefono || "—")}</td>
            <td class="px-4 py-3 text-gray-600">${escapeHtml(c.email || "—")}</td>
            <td class="px-4 py-3 text-right whitespace-nowrap">
              ${puedeEditar ? `<button type="button" data-edit-c="${c.id}" class="rounded px-2 py-1 text-xs font-medium text-primary hover:bg-blue-50">Editar</button>` : ""}
              ${puedeEditar && puedeEliminar ? `<button type="button" data-del-c="${c.id}" class="rounded px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50">Eliminar</button>` : ""}
            </td>
          </tr>`
          )
          .join("")
      : `<tr><td class="px-4 py-6 text-center text-gray-400" colspan="6">Sin contactos registrados.</td></tr>`;
  }

  document.getElementById("tabla-contactos").addEventListener("click", async (e) => {
    const btnE = e.target.closest("[data-edit-c]");
    if (btnE) {
      const c = contactos.find((x) => x.id === btnE.dataset.editC);
      if (c) abrirModalContacto(c);
      return;
    }
    const btnD = e.target.closest("[data-del-c]");
    if (btnD) {
      if (!confirm("¿Eliminar este contacto?")) return;
      const { error } = await window.sb.from("terceros_contactos").delete().eq("id", btnD.dataset.delC);
      if (error) return manejarError(error, "No se pudo eliminar el contacto");
      mostrarAviso("Contacto eliminado", "exito");
      cargarContactos();
    }
  });

  document.getElementById("c-guardar").addEventListener("click", async () => {
    if (!puedeEditar) return mostrarAviso("Tu área no tiene permiso para editar contactos de este tercero.", "error");
    if (typeof validarFormularioContenedor === "function" && modalC && !validarFormularioContenedor(modalC).ok) return;
    const nombre = document.getElementById("c-nombre").value.trim();
    if (!nombre) return mostrarAviso("El nombre del contacto es obligatorio", "error");
    const payload = {
      tercero_id: id,
      nombre,
      cargo: document.getElementById("c-cargo").value.trim() || null,
      tipo_contacto: document.getElementById("c-tipo").value || "otro",
      telefono: document.getElementById("c-telefono").value.trim() || null,
      email: document.getElementById("c-email").value.trim() || null,
    };
    const res = editandoContactoId
      ? await window.sb.from("terceros_contactos").update(payload).eq("id", editandoContactoId)
      : await window.sb.from("terceros_contactos").insert(payload);
    if (res.error) return manejarError(res.error, "No se pudo guardar el contacto");
    mostrarAviso("Contacto guardado", "exito");
    cerrarModalContacto();
    cargarContactos();
  });

  await cargarTercero();
  await cargarContactos();
})();
