// ============================================================================
// TERCEROS · Directorio unificado (Clientes, Proveedores y Contratistas).
// Sincroniza automáticamente con las tablas legacy `clientes`, `proveedores`
// y `contratistas` para mantener la integridad de todas las llaves foráneas.
// ============================================================================
(async () => {
  await window.pctronicReady;

  const rolInfo = window.PCT_ROL_INFO || {};
  const esSuperUsuario = Boolean(rolInfo.esSuperUsuario);
  const puedeRegistrarClientes = Boolean(rolInfo.puedeRegistrarClientes);
  const puedeRegistrarProveedores = Boolean(rolInfo.puedeRegistrarProveedores);
  const puedeRegistrarContratistas = Boolean(rolInfo.puedeRegistrarContratistas);
  const puedeCrearTerceros = Boolean(rolInfo.puedeCrearTerceros);
  const puedeEliminar = Boolean(rolInfo.puedeEliminar);

  function tiposPermitidosTexto() {
    const tipos = [];
    if (puedeRegistrarClientes) tipos.push("Clientes");
    if (puedeRegistrarProveedores) tipos.push("Proveedores");
    if (puedeRegistrarContratistas) tipos.push("Contratistas");
    return tipos;
  }

  function puedeEditarTercero(t) {
    if (!t) return false;
    return rolInfo.puedeEditarTerceros !== false;
  }

  function configurarEstadoCheckboxRol(chk, permitido) {
    if (!chk) return;
    chk.disabled = !permitido;
    const label = chk.closest("label");
    if (label) {
      label.classList.toggle("opacity-50", !permitido);
      label.classList.toggle("cursor-not-allowed", !permitido);
      label.classList.toggle("cursor-pointer", permitido);
      label.title = permitido ? "" : "Tu área no tiene permiso para modificar este tipo de tercero.";
    }
  }

  if (!puedeCrearTerceros) {
    document.getElementById("btn-nuevo")?.classList.add("hidden");
  }
  if (!esSuperUsuario) {
    document.getElementById("btn-sincronizar")?.classList.add("hidden");
    const mainEl = document.querySelector("main");
    if (mainEl) {
      const permitidos = tiposPermitidosTexto();
      const banner = document.createElement("div");
      banner.className = "rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-medium text-blue-900";
      banner.textContent = permitidos.length
        ? `Permisos por área: tu rol puede registrar nuevos terceros de tipo ${permitidos.join(", ")} y editar datos generales de cualquier tercero existente.`
        : "Tu rol puede consultar y editar datos generales de terceros existentes, pero no crear nuevos registros.";
      mainEl.insertBefore(banner, mainEl.firstChild);
    }
  }

  let cache = [];
  let filtroTipo = "todos";
  let editandoId = null;

  const modal = document.getElementById("modal-tercero");
  const form = document.getElementById("form-tercero");
  const chkCliente = document.getElementById("t-es-cliente");
  const chkProveedor = document.getElementById("t-es-proveedor");
  const chkContratista = document.getElementById("t-es-contratista");
  const secProveedor = document.getElementById("sec-proveedor");
  const secContratista = document.getElementById("sec-contratista");
  const selCategoria = document.getElementById("t-categoria");
  const inputCategoriaOtra = document.getElementById("t-categoria-otra");
  const selEspecialidad = document.getElementById("t-especialidad");
  const inputEspecialidadOtra = document.getElementById("t-especialidad-otra");

  inicializarSelectCategoriaProveedor(selCategoria, inputCategoriaOtra);
  inicializarSelectCatalogoTexto(selEspecialidad, inputEspecialidadOtra, {
    base: ESPECIALIDADES_CONTRATISTA,
    placeholder: "Seleccionar especialidad...",
  });
  if (typeof activarCamposMoneda === "function") activarCamposMoneda();

  function actualizarSeccionesCondicionales() {
    secProveedor.classList.toggle("hidden", !chkProveedor.checked);
    secContratista.classList.toggle("hidden", !chkContratista.checked);
  }
  chkProveedor.addEventListener("change", actualizarSeccionesCondicionales);
  chkContratista.addEventListener("change", actualizarSeccionesCondicionales);

  function abrirModal(tercero = null) {
    if (tercero && !puedeEditarTercero(tercero)) {
      return mostrarAviso("Tu área no tiene permiso para editar este tercero.", "error");
    }
    if (!tercero && !puedeCrearTerceros) {
      return mostrarAviso("Tu rol no tiene permiso para registrar terceros.", "error");
    }
    editandoId = tercero ? tercero.id : null;
    document.getElementById("modal-titulo").textContent = tercero ? "Editar tercero" : "Nuevo tercero";
    document.getElementById("t-nombre").value = tercero?.nombre || "";
    const inpContacto = document.getElementById("t-contacto-nombre");
    if (inpContacto) inpContacto.value = tercero?.contacto_nombre || "";
    document.getElementById("t-identificacion").value = tercero?.identificacion || "";
    document.getElementById("t-telefono").value = tercero?.telefono || "";
    document.getElementById("t-email").value = tercero?.email || "";
    document.getElementById("t-direccion").value = tercero?.direccion || "";

    const permitidos = tiposPermitidosTexto();
    if (tercero) {
      chkCliente.checked = !!tercero.es_cliente;
      chkProveedor.checked = !!tercero.es_proveedor;
      chkContratista.checked = !!tercero.es_contratista;
    } else {
      chkCliente.checked = permitidos.length === 1 && puedeRegistrarClientes;
      chkProveedor.checked = permitidos.length === 1 && puedeRegistrarProveedores;
      chkContratista.checked = permitidos.length === 1 && puedeRegistrarContratistas;
    }
    configurarEstadoCheckboxRol(chkCliente, puedeRegistrarClientes);
    configurarEstadoCheckboxRol(chkProveedor, puedeRegistrarProveedores);
    configurarEstadoCheckboxRol(chkContratista, puedeRegistrarContratistas);

    const categoriasExistentes = cache.map((t) => t.categoria).filter(Boolean);
    asignarValorCategoriaProveedor(selCategoria, tercero?.categoria || "", inputCategoriaOtra, categoriasExistentes);
    document.getElementById("t-aplica-retencion").checked = !!tercero?.aplica_retencion;
    document.getElementById("t-porcentaje-retencion").value = tercero?.porcentaje_retencion ?? 0;
    document.getElementById("t-porcentaje-ica").value = tercero?.porcentaje_ica ?? 0;
    establecerValorMoneda(document.getElementById("t-monto-minimo"), tercero?.monto_minimo_retencion ?? 0);

    const especialidadesExistentes = cache.map((t) => t.especialidad).filter(Boolean);
    asignarValorSelectCatalogoTexto(selEspecialidad, tercero?.especialidad || "", inputEspecialidadOtra, {
      base: ESPECIALIDADES_CONTRATISTA,
      extras: especialidadesExistentes,
      placeholder: "Seleccionar especialidad...",
    });
    document.getElementById("t-tipo-persona").value = tercero?.tipo_persona || "empresa";
    document.getElementById("t-declarante-renta").checked = !!tercero?.es_declarante_renta;
    document.getElementById("t-notas").value = tercero?.notas || "";

    actualizarSeccionesCondicionales();
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }

  function cerrarModal() {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
    editandoId = null;
  }

  document.getElementById("btn-nuevo").addEventListener("click", () => abrirModal(null));
  document.getElementById("modal-cerrar").addEventListener("click", cerrarModal);
  document.getElementById("modal-cancelar").addEventListener("click", cerrarModal);

  async function sincronizarExistentes(silencioso = false) {
    try {
      const [cliRes, provRes, contRes, tercRes] = await Promise.all([
        window.sb.from("clientes").select("*"),
        window.sb.from("proveedores").select("*"),
        window.sb.from("contratistas").select("*"),
        window.sb.from("terceros").select("*"),
      ]);
      if (cliRes.error) throw cliRes.error;
      if (provRes.error) throw provRes.error;
      if (contRes.error) throw contRes.error;
      if (tercRes.error) throw tercRes.error;

      const existentes = tercRes.data || [];
      const porClienteId = new Set(existentes.map((t) => t.cliente_id).filter(Boolean));
      const porProveedorId = new Set(existentes.map((t) => t.proveedor_id).filter(Boolean));
      const porContratistaId = new Set(existentes.map((t) => t.contratista_id).filter(Boolean));
      const porNombre = new Map(existentes.map((t) => [String(t.nombre || "").trim().toLowerCase(), t]));

      let importados = 0;
      const loteInsertar = [];
      const nuevosPorNombre = new Map();

      for (const c of cliRes.data || []) {
        if (porClienteId.has(c.id)) continue;
        const key = String(c.nombre || "").trim().toLowerCase();
        const match = porNombre.get(key);
        if (match && !match.cliente_id) {
          const { error: errUpd } = await window.sb.from("terceros").update({ es_cliente: true, cliente_id: c.id }).eq("id", match.id);
          if (errUpd) throw errUpd;
          match.es_cliente = true;
          match.cliente_id = c.id;
          porClienteId.add(c.id);
          importados++;
        } else if (!match) {
          const pend = nuevosPorNombre.get(key);
          if (pend) {
            pend.es_cliente = true;
            pend.cliente_id = c.id;
            if (!pend.notas && c.notas) pend.notas = c.notas;
          } else {
            const nuevo = {
              nombre: c.nombre,
              identificacion: c.nit || null,
              es_cliente: true,
              cliente_id: c.id,
              notas: c.notas || null,
            };
            nuevosPorNombre.set(key, nuevo);
            loteInsertar.push(nuevo);
          }
          porClienteId.add(c.id);
        }
      }

      for (const p of provRes.data || []) {
        if (porProveedorId.has(p.id)) continue;
        const key = String(p.nombre || "").trim().toLowerCase();
        const match = porNombre.get(key);
        if (match && !match.proveedor_id) {
          const { error: errUpd } = await window.sb
            .from("terceros")
            .update({
              es_proveedor: true,
              proveedor_id: p.id,
              categoria: match.categoria || p.categoria || null,
              aplica_retencion: !!p.aplica_retencion,
              porcentaje_retencion: Number(p.porcentaje_retencion || 0),
              porcentaje_ica: Number(p.porcentaje_ica || 0),
              monto_minimo_retencion: Number(p.monto_minimo_retencion || 0),
            })
            .eq("id", match.id);
          if (errUpd) throw errUpd;
          match.es_proveedor = true;
          match.proveedor_id = p.id;
          porProveedorId.add(p.id);
          importados++;
        } else if (!match) {
          const pend = nuevosPorNombre.get(key);
          if (pend) {
            pend.es_proveedor = true;
            pend.proveedor_id = p.id;
            pend.categoria = pend.categoria || p.categoria || null;
            pend.aplica_retencion = !!p.aplica_retencion;
            pend.porcentaje_retencion = Number(p.porcentaje_retencion || 0);
            pend.porcentaje_ica = Number(p.porcentaje_ica || 0);
            pend.monto_minimo_retencion = Number(p.monto_minimo_retencion || 0);
            if (!pend.notas && p.notas) pend.notas = p.notas;
          } else {
            const nuevo = {
              nombre: p.nombre,
              identificacion: p.nit || null,
              es_proveedor: true,
              proveedor_id: p.id,
              categoria: p.categoria || null,
              aplica_retencion: !!p.aplica_retencion,
              porcentaje_retencion: Number(p.porcentaje_retencion || 0),
              porcentaje_ica: Number(p.porcentaje_ica || 0),
              monto_minimo_retencion: Number(p.monto_minimo_retencion || 0),
              notas: p.notas || null,
            };
            nuevosPorNombre.set(key, nuevo);
            loteInsertar.push(nuevo);
          }
          porProveedorId.add(p.id);
        }
      }

      for (const k of contRes.data || []) {
        if (porContratistaId.has(k.id)) continue;
        const key = String(k.nombre || "").trim().toLowerCase();
        const match = porNombre.get(key);
        if (match && !match.contratista_id) {
          const { error: errUpd } = await window.sb
            .from("terceros")
            .update({
              es_contratista: true,
              contratista_id: k.id,
              especialidad: match.especialidad || k.especialidad || null,
              tipo_persona: k.tipo_persona || "empresa",
              es_declarante_renta: !!k.es_declarante_renta,
              telefono: match.telefono || k.telefono || null,
              email: match.email || k.email || null,
            })
            .eq("id", match.id);
          if (errUpd) throw errUpd;
          match.es_contratista = true;
          match.contratista_id = k.id;
          porContratistaId.add(k.id);
          importados++;
        } else if (!match) {
          const pend = nuevosPorNombre.get(key);
          if (pend) {
            pend.es_contratista = true;
            pend.contratista_id = k.id;
            pend.especialidad = pend.especialidad || k.especialidad || null;
            pend.tipo_persona = k.tipo_persona || "empresa";
            pend.es_declarante_renta = !!k.es_declarante_renta;
            pend.telefono = pend.telefono || k.telefono || null;
            pend.email = pend.email || k.email || null;
          } else {
            const nuevo = {
              nombre: k.nombre,
              identificacion: k.identificacion || null,
              es_contratista: true,
              contratista_id: k.id,
              especialidad: k.especialidad || null,
              tipo_persona: k.tipo_persona || "empresa",
              es_declarante_renta: !!k.es_declarante_renta,
              telefono: k.telefono || null,
              email: k.email || null,
            };
            nuevosPorNombre.set(key, nuevo);
            loteInsertar.push(nuevo);
          }
          porContratistaId.add(k.id);
        }
      }

      if (loteInsertar.length > 0) {
        const { data: insertados, error: errIns } = await window.sb.from("terceros").insert(loteInsertar).select();
        if (errIns) throw errIns;
        importados += (insertados || []).length;
      }

      if (!silencioso) {
        mostrarAviso(
          importados > 0
            ? `Se sincronizaron ${importados} registros desde Clientes, Proveedores y Contratistas.`
            : "Todos los catálogos ya estaban sincronizados.",
          "exito"
        );
      }
      if (importados > 0) await cargar(false);
    } catch (err) {
      if (!silencioso) manejarError(err, "No se pudo sincronizar catálogos");
    }
  }

  async function cargar(intentarSyncInicial = true) {
    const { data, error } = await window.sb.from("terceros").select("*").order("nombre");
    if (error) return manejarError(error, "No se pudo cargar los terceros");
    cache = data || [];
    if (intentarSyncInicial && cache.length === 0 && esSuperUsuario) {
      await sincronizarExistentes(true);
      return;
    }
    render();
  }

  function filtrar() {
    const texto = document.getElementById("filtro-busqueda").value.trim().toLowerCase();
    return cache.filter((t) => {
      if (filtroTipo === "cliente" && !t.es_cliente) return false;
      if (filtroTipo === "proveedor" && !t.es_proveedor) return false;
      if (filtroTipo === "contratista" && !t.es_contratista) return false;
      if (!texto) return true;
      return (
        (t.nombre || "").toLowerCase().includes(texto) ||
        (t.contacto_nombre || "").toLowerCase().includes(texto) ||
        (t.identificacion || "").toLowerCase().includes(texto) ||
        (t.categoria || "").toLowerCase().includes(texto) ||
        (t.especialidad || "").toLowerCase().includes(texto)
      );
    });
  }

  function render() {
    const lista = filtrar();
    const tbody = document.getElementById("tabla-terceros");

    tbody.innerHTML = lista.length
      ? lista
          .map((t) => {
            const badges = [
              t.es_cliente ? `<span class="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-800">Cliente</span>` : "",
              t.es_proveedor ? `<span class="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">Proveedor</span>` : "",
              t.es_contratista ? `<span class="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">Contratista</span>` : "",
            ]
              .filter(Boolean)
              .join(" ");

            const detalles = [];
            if (t.es_proveedor && t.categoria) detalles.push(`Cat: ${escapeHtml(t.categoria)}`);
            if (t.es_proveedor && t.aplica_retencion) {
              const minTxt =
                Number(t.monto_minimo_retencion || 0) > 0 ? ` (desde ${formatoMoneda(t.monto_minimo_retencion)})` : "";
              detalles.push(`Rte: ${Number(t.porcentaje_retencion || 0)}%${minTxt}`);
            }
            if (t.es_contratista && t.especialidad) detalles.push(`Esp: ${escapeHtml(t.especialidad)}`);

            return `
          <tr class="border-b border-gray-50 last:border-0 hover:bg-gray-50 cursor-pointer" data-row-id="${t.id}">
            <td class="px-4 py-3 font-medium text-gray-900">${escapeHtml(t.nombre)}</td>
            <td class="px-4 py-3 text-gray-600">${escapeHtml(t.identificacion || "—")}</td>
            <td class="px-4 py-3"><div class="flex flex-wrap gap-1">${badges || `<span class="text-xs text-gray-400">Sin rol</span>`}</div></td>
            <td class="px-4 py-3 text-xs text-gray-600">
              ${t.contacto_nombre ? `<div class="font-semibold text-gray-800">${escapeHtml(t.contacto_nombre)}</div>` : ""}
              <div>${escapeHtml(t.telefono || (t.contacto_nombre ? "" : "—"))}</div>
              <div class="text-gray-400">${escapeHtml(t.email || "")}</div>
            </td>
            <td class="px-4 py-3 text-xs text-gray-600">${detalles.join(" · ") || "—"}</td>
            <td class="px-4 py-3 text-right whitespace-nowrap" onclick="event.stopPropagation()">
              ${puedeEditarTercero(t) ? `<button type="button" data-editar="${t.id}" class="rounded px-2 py-1 text-xs font-medium text-primary hover:bg-blue-50">Editar</button>` : `<span class="text-[11px] text-gray-400">Solo lectura</span>`}
              ${puedeEliminar ? `<button type="button" data-eliminar="${t.id}" class="rounded px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50">Eliminar</button>` : ""}
            </td>
          </tr>`;
          })
          .join("")
      : `<tr><td class="px-4 py-8 text-center text-gray-400" colspan="6">No hay terceros para ese filtro.</td></tr>`;
  }

  document.getElementById("tabla-terceros").addEventListener("click", async (e) => {
    const btnEdit = e.target.closest("[data-editar]");
    if (btnEdit) {
      const t = cache.find((x) => x.id === btnEdit.dataset.editar);
      if (t) abrirModal(t);
      return;
    }
    const btnDel = e.target.closest("[data-eliminar]");
    if (btnDel) {
      const t = cache.find((x) => x.id === btnDel.dataset.eliminar);
      if (!t || !confirm(`¿Eliminar a «${t.nombre}» de Terceros?`)) return;
      const { error } = await window.sb.from("terceros").delete().eq("id", t.id);
      if (error) return manejarError(error, "No se pudo eliminar el tercero");
      mostrarAviso("Tercero eliminado", "exito");
      cargar(false);
      return;
    }
    const tr = e.target.closest("tr[data-row-id]");
    if (tr) window.location.href = `tercero-detalle.html?id=${tr.dataset.rowId}`;
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const existente = editandoId ? cache.find((x) => x.id === editandoId) : null;
    if (existente && !puedeEditarTercero(existente)) {
      return mostrarAviso("Tu área no tiene permiso para editar este tercero.", "error");
    }
    if (!existente && !puedeCrearTerceros) {
      return mostrarAviso("Tu rol no tiene permiso para registrar terceros.", "error");
    }

    if (typeof validarFormularioContenedor === "function") {
      const checkForm = validarFormularioContenedor(form);
      if (!checkForm.ok) return;
    }

    const nombre = document.getElementById("t-nombre").value.trim();
    if (!nombre) return mostrarAviso("La razón social es obligatoria", "error");
    const contacto_nombre = document.getElementById("t-contacto-nombre")?.value.trim() || null;

    // Conservar flags existentes de tipos que el área actual no puede modificar
    const esClienteFinal = puedeRegistrarClientes ? chkCliente.checked : Boolean(existente?.es_cliente);
    const esProveedorFinal = puedeRegistrarProveedores ? chkProveedor.checked : Boolean(existente?.es_proveedor);
    const esContratistaFinal = puedeRegistrarContratistas ? chkContratista.checked : Boolean(existente?.es_contratista);

    if (!esClienteFinal && !esProveedorFinal && !esContratistaFinal) {
      return mostrarAviso("Selecciona al menos un rol (Cliente, Proveedor o Contratista)", "error");
    }
    if (!existente) {
      if (esClienteFinal && !puedeRegistrarClientes) {
        return mostrarAviso("Solo el área comercial puede registrar clientes.", "error");
      }
      if (esProveedorFinal && !puedeRegistrarProveedores) {
        return mostrarAviso("Solo el área de compras puede registrar proveedores.", "error");
      }
      if (esContratistaFinal && !puedeRegistrarContratistas) {
        return mostrarAviso("Solo el área de proyectos puede registrar contratistas.", "error");
      }
    }

    const pctRet = Number(document.getElementById("t-porcentaje-retencion").value || 0);
    const pctIca = Number(document.getElementById("t-porcentaje-ica").value || 0);
    const montoMin = valorMoneda(document.getElementById("t-monto-minimo"));
    if (!Number.isFinite(pctRet) || pctRet < 0 || pctRet > 100) {
      return mostrarAviso("El porcentaje de retención debe estar entre 0 y 100", "error");
    }
    if (!Number.isFinite(pctIca) || pctIca < 0 || pctIca > 100) {
      return mostrarAviso("El porcentaje de ICA debe estar entre 0 y 100", "error");
    }
    if (!Number.isFinite(montoMin) || montoMin < 0) {
      return mostrarAviso("El monto mínimo de retención debe ser mayor o igual a 0", "error");
    }

    const payload = {
      nombre,
      contacto_nombre,
      identificacion: document.getElementById("t-identificacion").value.trim() || null,
      telefono: document.getElementById("t-telefono").value.trim() || null,
      email: document.getElementById("t-email").value.trim() || null,
      direccion: document.getElementById("t-direccion").value.trim() || null,
      es_cliente: esClienteFinal,
      es_proveedor: esProveedorFinal,
      es_contratista: esContratistaFinal,
      categoria: leerValorCategoriaProveedor(selCategoria, inputCategoriaOtra),
      aplica_retencion: document.getElementById("t-aplica-retencion").checked,
      porcentaje_retencion: pctRet,
      porcentaje_ica: pctIca,
      monto_minimo_retencion: montoMin,
      especialidad: leerValorSelectCatalogoTexto(selEspecialidad, inputEspecialidadOtra),
      tipo_persona: document.getElementById("t-tipo-persona").value || "empresa",
      es_declarante_renta: document.getElementById("t-declarante-renta").checked,
      notas: document.getElementById("t-notas").value.trim() || null,
      cliente_id: existente?.cliente_id || null,
      proveedor_id: existente?.proveedor_id || null,
      contratista_id: existente?.contratista_id || null,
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
      // Sincronizar con tablas legacy solo cuando el área actual tiene permiso sobre esa tabla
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

      if (editandoId) {
        let { error } = await window.sb.from("terceros").update(payload).eq("id", editandoId);
        if (error && esColumnaFaltante(error)) ({ error } = await window.sb.from("terceros").update(quitarContacto(payload)).eq("id", editandoId));
        if (error) throw error;
        mostrarAviso("Tercero actualizado", "exito");
      } else {
        let { error } = await window.sb.from("terceros").insert(payload);
        if (error && esColumnaFaltante(error)) ({ error } = await window.sb.from("terceros").insert(quitarContacto(payload)));
        if (error) throw error;
        mostrarAviso("Tercero creado", "exito");
      }

      cerrarModal();
      cargar(false);
    } catch (err) {
      manejarError(err, "No se pudo guardar el tercero");
    }
  });

  document.querySelectorAll(".pill-filtro").forEach((btn) => {
    btn.addEventListener("click", () => {
      filtroTipo = btn.dataset.filtro;
      document.querySelectorAll(".pill-filtro").forEach((b) => {
        const activo = b.dataset.filtro === filtroTipo;
        b.className = activo
          ? "pill-filtro rounded-full bg-primary px-3.5 py-1.5 text-xs font-semibold text-white"
          : "pill-filtro rounded-full border border-gray-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50";
      });
      render();
    });
  });

  document.getElementById("filtro-busqueda").addEventListener("input", render);
  document.getElementById("btn-sincronizar").addEventListener("click", () => sincronizarExistentes(false));
  document.getElementById("btn-exportar").addEventListener("click", async () => {
    const lista = filtrar();
    if (!lista.length) return mostrarAviso("No hay terceros para exportar", "error");
    if (typeof asegurarXLSX === "function") await asegurarXLSX();
    const cols = ["Razón Social", "Nombre de Contacto", "NIT/ID", "Cliente", "Proveedor", "Contratista", "Teléfono", "Email", "Categoría", "Especialidad"];
    const filas = lista.map((t) => [
      t.nombre,
      t.contacto_nombre || "",
      t.identificacion || "",
      t.es_cliente ? "Sí" : "No",
      t.es_proveedor ? "Sí" : "No",
      t.es_contratista ? "Sí" : "No",
      t.telefono || "",
      t.email || "",
      t.categoria || "",
      t.especialidad || "",
    ]);
    descargarPlantillaExcel("terceros.xlsx", cols, filas);
  });

  cargar(true);
})();
