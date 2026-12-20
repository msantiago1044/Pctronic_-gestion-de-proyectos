document.addEventListener("DOMContentLoaded", async () => {
  const { session, profile } = await window.pctronicReady;
  const esSuper = profile?.rol === "super_usuario" || profile?.rol === "admin";
  if (!esSuper) {
    document.querySelector("main").innerHTML = `
      <div class="rounded-xl border border-gray-200 bg-white p-8 text-center text-gray-500">
        Solo un Super Usuario puede ver y administrar esta página.
      </div>`;
    return;
  }

  const ROLES_OPCIONES = [
    { value: "super_usuario", label: "Super Usuario" },
    { value: "directivo", label: "Gerente" },
    { value: "director_comercial", label: "Director Comercial" },
    { value: "jefe_comercial", label: "Jefe Comercial" },
    { value: "comercial", label: "Comercial" },
    { value: "preventa", label: "Preventa / Ofertas" },
    { value: "director_proyectos", label: "Director de Proyectos" },
    { value: "proyectos", label: "Coordinador de Proyectos" },
    { value: "jefe_compras", label: "Jefe de Compras" },
    { value: "compras", label: "Compras" },
  ];

  const MODULOS_FALLBACK = {
    dashboard: { key: "dashboard", label: "Panel Principal", icon: "dashboard" },
    proyectos: { key: "proyectos", label: "Proyectos", icon: "folder_open" },
    crm: { key: "crm", label: "CRM Comercial", icon: "handshake" },
    ofertas: { key: "ofertas", label: "Ofertas Preventa", icon: "assignment" },
    compras: { key: "compras", label: "Compras", icon: "shopping_cart" },
    facturacion: { key: "facturacion", label: "Facturación", icon: "receipt_long" },
    terceros: { key: "terceros", label: "Terceros (Clientes/Prov./Contratistas)", icon: "groups" },
    empresas: { key: "empresas", label: "Empresas", icon: "domain" },
    auditoria: { key: "auditoria", label: "Trazabilidad", icon: "history" },
    suministros: { key: "suministros", label: "Suministros / Servicios", icon: "inventory_2" },
    usuarios: { key: "usuarios", label: "Usuarios", icon: "manage_accounts" },
  };

  const CATALOGO = window.PCT_MODULOS_CATALOGO || MODULOS_FALLBACK;
  const MODULOS_LISTA = Object.values(CATALOGO);
  const MODULOS_ASIGNABLES = MODULOS_LISTA.filter((m) => m.key !== "usuarios" && m.key !== "configuracion" && m.key !== "auditoria");

  const ROLES_CFG = window.PCT_ROLES_CONFIG || {};

  function rolNormalizado(rol) {
    if (rol === "admin") return "super_usuario";
    if (rol === "miembro" || !rol) return "proyectos";
    return ROLES_OPCIONES.some((r) => r.value === rol) ? rol : "proyectos";
  }

  function modulosPorDefectoRol(rol) {
    const norm = rolNormalizado(rol);
    const cfg = ROLES_CFG[norm];
    if (cfg && Array.isArray(cfg.modulos)) return [...cfg.modulos];
    return ["dashboard", "proyectos", "terceros"];
  }

  function modulosActivosDeUsuario(u) {
    const norm = rolNormalizado(u.rol);
    if (norm === "super_usuario") {
      return {
        lista: MODULOS_LISTA.map((m) => m.key),
        personalizado: false,
        esSuperUsuario: true,
      };
    }
    const custom = Array.isArray(u.modulos_permitidos)
      ? u.modulos_permitidos.filter((k) => Boolean(CATALOGO[k]))
      : [];
    if (custom.length > 0) {
      return { lista: custom, personalizado: true, esSuperUsuario: false };
    }
    return { lista: modulosPorDefectoRol(norm), personalizado: false, esSuperUsuario: false };
  }

  function esErrorMigracionPendiente(error) {
    const msg = `${error?.code || ""} ${error?.message || ""} ${error?.details || ""}`.toLowerCase();
    return (
      msg.includes("modulos_permitidos") ||
      msg.includes("profiles_rol_check") ||
      msg.includes("42703") ||
      msg.includes("pgrst204")
    );
  }

  function renderBadgesModulos(u) {
    const info = modulosActivosDeUsuario(u);
    if (info.esSuperUsuario) {
      return `<span class="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
        <span class="material-symbols-outlined text-[14px]" aria-hidden="true">verified_user</span>
        Acceso total (Super Usuario)
      </span>`;
    }
    const badges = info.lista
      .map((key) => {
        const def = CATALOGO[key];
        const nombreCorto = (def?.label || key).split(" (")[0];
        return `<span class="inline-flex items-center rounded-md bg-blue-50 border border-blue-100 px-2 py-0.5 text-[11px] font-medium text-blue-800">${escapeHtml(nombreCorto)}</span>`;
      })
      .join("");
    const etiquetaOrigen = info.personalizado
      ? `<span class="inline-flex items-center rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-semibold text-amber-800">Personalizado</span>`
      : `<span class="inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium text-gray-500">Por defecto del rol</span>`;
    return `
      <div class="flex flex-wrap items-center gap-1.5">
        ${badges}
        ${etiquetaOrigen}
      </div>`;
  }

  let usuariosCache = [];
  const panelesAbiertos = new Set();
  const estadosRolUi = new Map(); // uid -> { tipo: 'ok' | 'pendiente' | 'error', texto: string }

  function renderEstadoRolHtml(uid) {
    const est = estadosRolUi.get(uid);
    if (!est) return "";
    if (est.tipo === "ok") {
      return `<span class="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
        <span class="material-symbols-outlined text-[13px]" aria-hidden="true">check_circle</span>
        <span>${escapeHtml(est.texto)}</span>
      </span>`;
    }
    if (est.tipo === "pendiente") {
      return `<span class="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
        <span class="material-symbols-outlined text-[13px]" aria-hidden="true">pending</span>
        <span>${escapeHtml(est.texto)}</span>
      </span>`;
    }
    return `<span class="inline-flex items-center gap-1 rounded-full bg-red-50 border border-red-200 px-2 py-0.5 text-[11px] font-semibold text-red-700">
      <span class="material-symbols-outlined text-[13px]" aria-hidden="true">error</span>
      <span>${escapeHtml(est.texto)}</span>
    </span>`;
  }

  function actualizarEstadoRol(uid, estado, persistirMs = 0) {
    if (!estado) estadosRolUi.delete(uid);
    else estadosRolUi.set(uid, estado);
    const slot = document.querySelector(`[data-rol-estado="${uid}"]`);
    if (slot) slot.innerHTML = renderEstadoRolHtml(uid);
    if (persistirMs > 0 && estado) {
      const marca = estado.texto;
      setTimeout(() => {
        if (estadosRolUi.get(uid)?.texto === marca) {
          estadosRolUi.delete(uid);
          const slotLater = document.querySelector(`[data-rol-estado="${uid}"]`);
          if (slotLater) slotLater.innerHTML = "";
        }
      }, persistirMs);
    }
  }

  function actualizarBadgesFilaUsuario(u) {
    const badgeWrap = document.querySelector(`[data-badges-wrap="${u.id}"]`);
    if (badgeWrap) badgeWrap.innerHTML = renderBadgesModulos(u);
    const infoMod = modulosActivosDeUsuario(u);
    const defaults = new Set(infoMod.lista);
    document.querySelectorAll(`.chk-modulo[data-user-id="${u.id}"]`).forEach((chk) => {
      chk.checked = defaults.has(chk.value);
    });
  }

  function renderTabla() {
    const tbody = document.getElementById("tabla-usuarios");
    if (!usuariosCache.length) {
      tbody.innerHTML = `<tr><td class="px-4 py-6 text-center text-gray-400" colspan="4">No hay usuarios registrados.</td></tr>`;
      return;
    }

    tbody.innerHTML = usuariosCache
      .map((u) => {
        const rolActual = rolNormalizado(u.rol);
        const esLegacy = u.rol === "admin" || u.rol === "miembro";
        const infoMod = modulosActivosDeUsuario(u);
        const abierto = panelesAbiertos.has(u.id);
        const checkboxesHtml = MODULOS_ASIGNABLES.map((m) => {
          const marcado = infoMod.lista.includes(m.key);
          return `
            <label class="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-xs text-gray-700 hover:border-primary cursor-pointer">
              <input type="checkbox" class="chk-modulo rounded border-gray-300 text-primary focus:ring-primary"
                data-user-id="${escapeHtml(u.id)}" value="${escapeHtml(m.key)}" ${marcado ? "checked" : ""} />
              <span class="material-symbols-outlined text-[16px] text-gray-400 shrink-0" aria-hidden="true">${escapeHtml(m.icon || "apps")}</span>
              <span class="truncate" title="${escapeHtml(m.label)}">${escapeHtml(m.label)}</span>
            </label>`;
        }).join("");

        return `
          <tr class="border-b border-gray-100 hover:bg-gray-50/50" data-user-row="${escapeHtml(u.id)}">
            <td class="px-4 py-3 font-medium align-top">
              <div class="flex items-center flex-wrap gap-1.5">
                <span>${escapeHtml(u.nombre_completo || "—")}</span>
                ${esLegacy ? `<span class="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-500">legacy: ${escapeHtml(u.rol)}</span>` : ""}
              </div>
              ${u.email ? `<div class="text-[11px] font-normal text-gray-400 mt-0.5">${escapeHtml(u.email)}</div>` : ""}
            </td>
            <td class="px-4 py-3 align-top">
              <div class="flex flex-col gap-1.5 min-w-[210px]">
                <div class="flex flex-wrap items-center gap-1.5">
                  <select class="select-rol rounded-lg border-gray-300 text-xs focus:border-primary focus:ring-primary" data-id="${escapeHtml(u.id)}">
                    ${ROLES_OPCIONES.map((opt) => `<option value="${opt.value}" ${rolActual === opt.value ? "selected" : ""}>${escapeHtml(opt.label)}</option>`).join("")}
                  </select>
                  <button type="button" data-aplicar-rol="${escapeHtml(u.id)}"
                    class="inline-flex items-center gap-1 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-gray-700 hover:bg-gray-100 transition-colors"
                    title="Aplicar y activar el rol seleccionado con sus permisos por defecto">
                    <span class="material-symbols-outlined text-[14px]" aria-hidden="true">bolt</span>
                    <span data-aplicar-rol-lbl="${escapeHtml(u.id)}">Reactivar rol</span>
                  </button>
                </div>
                <div data-rol-estado="${escapeHtml(u.id)}" class="min-h-[18px]">${renderEstadoRolHtml(u.id)}</div>
              </div>
            </td>
            <td class="px-4 py-3 align-top">
              <div class="space-y-2">
                <div data-badges-wrap="${escapeHtml(u.id)}">${renderBadgesModulos(u)}</div>
                ${
                  infoMod.esSuperUsuario
                    ? ""
                    : `<button type="button" data-toggle-modulos="${escapeHtml(u.id)}"
                        class="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-gray-700 hover:bg-gray-50 hover:border-gray-300 transition-colors">
                        <span class="material-symbols-outlined text-[14px]" aria-hidden="true">${abierto ? "expand_less" : "tune"}</span>
                        <span>${abierto ? "Ocultar configuración" : "Configurar módulos"}</span>
                      </button>`
                }
              </div>
            </td>
            <td class="px-4 py-3 text-gray-500 align-top whitespace-nowrap">${formatoFecha(u.created_at)}</td>
          </tr>
          ${
            infoMod.esSuperUsuario
              ? ""
              : `<tr class="${abierto ? "" : "hidden"} border-b border-gray-200 bg-gray-50" data-modulos-panel="${escapeHtml(u.id)}">
                  <td colspan="4" class="px-4 py-4">
                    <div class="space-y-3">
                      <div class="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p class="text-xs font-bold text-gray-800">Módulos visibles para ${escapeHtml(u.nombre_completo || "este usuario")}</p>
                          <p class="text-[11px] text-gray-500">Marca exactamente las secciones que puede ver en el menú lateral y abrir directamente. Perfil personal siempre queda disponible.</p>
                        </div>
                        <div class="flex flex-wrap items-center gap-2">
                          <button type="button" data-aplicar-defecto="${escapeHtml(u.id)}"
                            class="rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-gray-700 hover:bg-gray-100">
                            Marcar del rol
                          </button>
                          <button type="button" data-reset-modulos="${escapeHtml(u.id)}"
                            class="rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-gray-700 hover:bg-gray-100">
                            Usar por defecto del rol
                          </button>
                          <button type="button" data-guardar-modulos="${escapeHtml(u.id)}"
                            class="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700">
                            <span class="material-symbols-outlined text-[15px]" aria-hidden="true">save</span>
                            <span>Guardar módulos</span>
                          </button>
                        </div>
                      </div>
                      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                        ${checkboxesHtml}
                      </div>
                    </div>
                  </td>
                </tr>`
          }`;
      })
      .join("");
  }

  async function cargar() {
    const { data, error } = await window.sb
      .from("profiles")
      .select("*")
      .order("created_at");
    if (error) return manejarError(error, "No se pudo cargar los usuarios");
    usuariosCache = data || [];
    renderTabla();
  }

  const tbody = document.getElementById("tabla-usuarios");

  tbody.addEventListener("change", (e) => {
    const sel = e.target.closest(".select-rol");
    if (!sel) return;
    const uid = sel.dataset.id;
    const usuario = usuariosCache.find((x) => x.id === uid);
    if (!usuario) return;
    const btn = tbody.querySelector(`[data-aplicar-rol="${uid}"]`);
    const lbl = tbody.querySelector(`[data-aplicar-rol-lbl="${uid}"]`);
    const cambio = sel.value !== rolNormalizado(usuario.rol);
    if (btn) {
      btn.className = cambio
        ? "inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700 shadow-sm transition-colors"
        : "inline-flex items-center gap-1 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-gray-700 hover:bg-gray-100 transition-colors";
    }
    if (lbl) lbl.textContent = cambio ? "Activar rol" : "Reactivar rol";
    if (cambio) {
      actualizarEstadoRol(uid, { tipo: "pendiente", texto: "Pendiente de activar" });
    } else {
      actualizarEstadoRol(uid, null);
    }
  });

  tbody.addEventListener("click", async (e) => {
    const btnActivarRol = e.target.closest("[data-aplicar-rol]");
    if (btnActivarRol) {
      const uid = btnActivarRol.dataset.aplicarRol;
      const sel = tbody.querySelector(`.select-rol[data-id="${uid}"]`);
      const usuario = usuariosCache.find((x) => x.id === uid);
      if (!usuario || !sel) return;

      const nuevoRol = sel.value;
      const rolAnterior = usuario.rol;
      const optLabel = ROLES_OPCIONES.find((o) => o.value === nuevoRol)?.label || nuevoRol;

      btnActivarRol.disabled = true;
      sel.disabled = true;
      const lbl = tbody.querySelector(`[data-aplicar-rol-lbl="${uid}"]`);
      if (lbl) lbl.textContent = "Activando...";

      try {
        let { data, error } = await window.sb
          .from("profiles")
          .update({ rol: nuevoRol, modulos_permitidos: null })
          .eq("id", uid)
          .select("id, rol, modulos_permitidos")
          .single();

        if (error && esErrorMigracionPendiente(error)) {
          const retry = await window.sb
            .from("profiles")
            .update({ rol: nuevoRol })
            .eq("id", uid)
            .select("id, rol")
            .single();
          data = retry.data;
          error = retry.error;
        }

        if (error || !data || rolNormalizado(data.rol) !== rolNormalizado(nuevoRol)) {
          sel.value = rolNormalizado(rolAnterior);
          if (error && esErrorMigracionPendiente(error)) {
            actualizarEstadoRol(uid, { tipo: "error", texto: "Falta migración SQL" });
            mostrarAviso(
              "Primero ejecuta la migración SQL (sql/migracion_2026-12_reunion20_ajustes.sql) en Supabase para habilitar todos los roles.",
              "error"
            );
            return;
          }
          const msgErr = error?.message || "La base de datos no confirmó el cambio de rol (verifica permisos RLS).";
          actualizarEstadoRol(uid, { tipo: "error", texto: "No se pudo activar" });
          mostrarAviso(`No se pudo activar el rol: ${msgErr}`, "error");
          return;
        }

        usuario.rol = data.rol;
        usuario.modulos_permitidos = data.modulos_permitidos ?? null;
        if (uid === session?.user?.id && typeof window.PCT_INVALIDAR_CACHE_PERFIL === "function") {
          window.PCT_INVALIDAR_CACHE_PERFIL();
        }
        if (nuevoRol === "super_usuario" || rolNormalizado(rolAnterior) === "super_usuario") {
          if (nuevoRol === "super_usuario") panelesAbiertos.delete(uid);
          actualizarEstadoRol(uid, { tipo: "ok", texto: `Rol activado: ${optLabel}` }, 8000);
          renderTabla();
        } else {
          actualizarBadgesFilaUsuario(usuario);
          btnActivarRol.className =
            "inline-flex items-center gap-1 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-gray-700 hover:bg-gray-100 transition-colors";
          if (lbl) lbl.textContent = "Reactivar rol";
          actualizarEstadoRol(uid, { tipo: "ok", texto: `Rol activado: ${optLabel}` }, 8000);
        }
        mostrarAviso(`Rol activado: ${optLabel}. Permisos actualizados de inmediato.`, "exito");
      } finally {
        btnActivarRol.disabled = false;
        sel.disabled = false;
        if (lbl && lbl.textContent === "Activando...") lbl.textContent = "Reactivar rol";
      }
      return;
    }

    const btnToggle = e.target.closest("[data-toggle-modulos]");
    if (btnToggle) {
      const uid = btnToggle.dataset.toggleModulos;
      const panelRow = tbody.querySelector(`[data-modulos-panel="${uid}"]`);
      const ahoraAbierto = !panelesAbiertos.has(uid);
      if (ahoraAbierto) panelesAbiertos.add(uid);
      else panelesAbiertos.delete(uid);
      if (panelRow) {
        panelRow.classList.toggle("hidden", !ahoraAbierto);
        const iconEl = btnToggle.querySelector(".material-symbols-outlined");
        const spanEl = btnToggle.querySelector("span:last-child");
        if (iconEl) iconEl.textContent = ahoraAbierto ? "expand_less" : "tune";
        if (spanEl) spanEl.textContent = ahoraAbierto ? "Ocultar configuración" : "Configurar módulos";
      } else {
        renderTabla();
      }
      return;
    }

    const btnAplicar = e.target.closest("[data-aplicar-defecto]");
    if (btnAplicar) {
      const uid = btnAplicar.dataset.aplicarDefecto;
      const usuario = usuariosCache.find((x) => x.id === uid);
      if (!usuario) return;
      const defaults = new Set(modulosPorDefectoRol(usuario.rol));
      tbody.querySelectorAll(`.chk-modulo[data-user-id="${uid}"]`).forEach((chk) => {
        chk.checked = defaults.has(chk.value);
      });
      mostrarAviso("Módulos del rol marcados. Pulsa «Guardar módulos» para aplicar.", "info");
      return;
    }

    const btnReset = e.target.closest("[data-reset-modulos]");
    if (btnReset) {
      const uid = btnReset.dataset.resetModulos;
      const usuario = usuariosCache.find((x) => x.id === uid);
      if (!usuario) return;
      btnReset.disabled = true;
      try {
        const { data, error } = await window.sb
          .from("profiles")
          .update({ modulos_permitidos: null })
          .eq("id", uid)
          .select("id, rol, modulos_permitidos")
          .single();
        if (error || !data) {
          if (error && esErrorMigracionPendiente(error)) {
            mostrarAviso(
              "Aún falta ejecutar sql/migracion_2026-12_reunion20_ajustes.sql en Supabase para guardar módulos personalizados.",
              "error"
            );
            return;
          }
          mostrarAviso(error?.message || "No se pudieron restablecer los módulos (verifica RLS).", "error");
          return;
        }
        usuario.modulos_permitidos = null;
        if (uid === session?.user?.id && typeof window.PCT_INVALIDAR_CACHE_PERFIL === "function") {
          window.PCT_INVALIDAR_CACHE_PERFIL();
        }
        actualizarBadgesFilaUsuario(usuario);
        actualizarEstadoRol(uid, { tipo: "ok", texto: "Permisos restaurados" }, 6000);
        mostrarAviso("Usuario restablecido a los módulos por defecto de su rol.", "exito");
      } finally {
        btnReset.disabled = false;
      }
      return;
    }

    const btnGuardar = e.target.closest("[data-guardar-modulos]");
    if (btnGuardar) {
      const uid = btnGuardar.dataset.guardarModulos;
      const usuario = usuariosCache.find((x) => x.id === uid);
      if (!usuario) return;
      const seleccionados = [...tbody.querySelectorAll(`.chk-modulo[data-user-id="${uid}"]:checked`)]
        .map((chk) => chk.value)
        .filter((k) => k !== "usuarios" && k !== "configuracion" && k !== "auditoria");
      if (!seleccionados.length) {
        mostrarAviso("Selecciona al menos un módulo visible para este usuario.", "error");
        return;
      }

      btnGuardar.disabled = true;
      const textoOrig = btnGuardar.innerHTML;
      btnGuardar.textContent = "Guardando...";
      try {
        const { data, error } = await window.sb
          .from("profiles")
          .update({ modulos_permitidos: seleccionados })
          .eq("id", uid)
          .select("id, rol, modulos_permitidos")
          .single();
        if (error || !data) {
          if (error && esErrorMigracionPendiente(error)) {
            mostrarAviso(
              "Aún falta ejecutar sql/migracion_2026-12_reunion20_ajustes.sql en Supabase para habilitar los permisos por módulo.",
              "error"
            );
            return;
          }
          mostrarAviso(error?.message || "No se pudieron guardar los módulos (verifica RLS).", "error");
          return;
        }
        usuario.modulos_permitidos = data.modulos_permitidos || seleccionados;
        if (uid === session?.user?.id && typeof window.PCT_INVALIDAR_CACHE_PERFIL === "function") {
          window.PCT_INVALIDAR_CACHE_PERFIL();
        }
        actualizarBadgesFilaUsuario(usuario);
        actualizarEstadoRol(uid, { tipo: "ok", texto: "Módulos guardados" }, 6000);
        mostrarAviso(`Módulos guardados para ${usuario.nombre_completo || "el usuario"}.`, "exito");
      } finally {
        btnGuardar.disabled = false;
        btnGuardar.innerHTML = textoOrig;
      }
    }
  });

  cargar();
});
