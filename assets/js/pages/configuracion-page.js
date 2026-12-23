// ============================================================================
// CONFIGURACIÓN DE PLATAFORMA (solo Super Usuario)
// Integraciones (Siigo + Google Workspace SMTP), Matriz de Roles y Parámetros
// ============================================================================
document.addEventListener("DOMContentLoaded", async () => {
  const { session } = await window.pctronicReady;
  if (!window.PCT_ROL_INFO?.esSuperUsuario) {
    mostrarAviso("Solo el Super Usuario puede acceder a Configuración.", "error");
    window.location.href = "dashboard.html";
    return;
  }

  const token = session?.access_token || "";
  const CATALOGO = window.PCT_MODULOS_CATALOGO || {};
  const ROLES_CFG = window.PCT_ROLES_CONFIG || {};

  // --------------------------------------------------------------------------
  // Pestañas
  // --------------------------------------------------------------------------
  const tabs = document.querySelectorAll(".cfg-tab");
  const sections = {
    integraciones: document.getElementById("tab-integraciones"),
    roles: document.getElementById("tab-roles"),
    parametros: document.getElementById("tab-parametros"),
  };

  function activarTab(nombre) {
    tabs.forEach((btn) => {
      const activo = btn.dataset.cfgTab === nombre;
      btn.className = activo
        ? "cfg-tab inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white"
        : "cfg-tab inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50";
    });
    Object.entries(sections).forEach(([k, el]) => {
      if (el) el.classList.toggle("hidden", k !== nombre);
    });
  }

  tabs.forEach((btn) => {
    btn.addEventListener("click", () => activarTab(btn.dataset.cfgTab));
  });

  // --------------------------------------------------------------------------
  // Tab 1: Integraciones (Siigo + Google Workspace SMTP)
  // --------------------------------------------------------------------------
  async function verificarSiigo() {
    const badge = document.getElementById("badge-siigo-estado");
    const detalle = document.getElementById("info-siigo-detalle");
    if (badge) {
      badge.textContent = "Verificando...";
      badge.className = "rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-semibold text-gray-600";
    }
    try {
      const hoy = typeof fechaLocalISO === "function" ? fechaLocalISO() : new Date().toISOString().slice(0, 10);
      const resp = await fetch(`/api/siigo?desde=${hoy}&hasta=${hoy}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await resp.json().catch(() => ({}));
      if (data.configured === false) {
        if (badge) {
          badge.textContent = "Sin configurar";
          badge.className = "rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-800";
        }
        if (detalle) detalle.textContent = "Las variables de Siigo aún no están configuradas en Vercel.";
      } else if (resp.ok && data.ok !== false) {
        if (badge) {
          badge.textContent = "Conectado";
          badge.className = "rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-semibold text-emerald-800";
        }
        if (detalle) detalle.textContent = "Conexión con Siigo Nube API verificada correctamente.";
      } else {
        if (badge) {
          badge.textContent = "Revisar";
          badge.className = "rounded-full bg-rose-100 px-2.5 py-1 text-[11px] font-semibold text-rose-800";
        }
        if (detalle) detalle.textContent = data.error || "No se pudo validar el proxy de Siigo.";
      }
    } catch (err) {
      if (badge) {
        badge.textContent = "Sin conexión";
        badge.className = "rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-semibold text-gray-600";
      }
      if (detalle) detalle.textContent = "Endpoint /api/siigo disponible al desplegar en Vercel.";
    }
  }

  async function verificarSmtp() {
    const badge = document.getElementById("badge-smtp-estado");
    const detalle = document.getElementById("info-smtp-detalle");
    const inputTo = document.getElementById("test-email-to");
    if (inputTo && !inputTo.value && session?.user?.email) {
      inputTo.value = session.user.email;
    }
    try {
      const resp = await fetch("/api/notificar-email?action=status", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data.configured) {
        if (badge) {
          badge.textContent = "Configurado";
          badge.className = "rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-semibold text-emerald-800";
        }
        if (detalle) {
          detalle.innerHTML = `Servidor: <strong>${escapeHtml(data.host || "smtp.gmail.com")}:${escapeHtml(data.port || 465)}</strong> · Cuenta: <strong>${escapeHtml(data.user || "—")}</strong>`;
        }
      } else {
        if (badge) {
          badge.textContent = "Sin configurar";
          badge.className = "rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-800";
        }
        if (detalle) {
          detalle.textContent = "Faltan SMTP_USER y SMTP_PASS en Vercel. Al configurarlos, las notificaciones enviarán correo automáticamente.";
        }
      }
    } catch (err) {
      if (badge) {
        badge.textContent = "Sin conexión";
        badge.className = "rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-semibold text-gray-600";
      }
      if (detalle) detalle.textContent = "Endpoint /api/notificar-email disponible al desplegar en Vercel.";
    }
  }

  document.getElementById("btn-probar-siigo")?.addEventListener("click", verificarSiigo);

  document.getElementById("form-test-email")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const to = document.getElementById("test-email-to")?.value.trim();
    if (!to) return;
    if (typeof validarEmail === "function") {
      const checkEmail = validarEmail(to, { obligatorio: true });
      if (!checkEmail.ok) return mostrarAviso(checkEmail.error, "error");
    }
    const btn = document.getElementById("btn-enviar-test-email");
    if (btn) btn.disabled = true;
    try {
      const resp = await fetch("/api/notificar-email", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: "test", to }),
      });
      const data = await resp.json().catch(() => ({}));
      if (data.ok) {
        mostrarAviso(`Correo de prueba enviado a ${to}.`, "exito");
      } else {
        mostrarAviso(data.error || "No se pudo enviar el correo de prueba.", "error");
      }
    } catch (err) {
      manejarError(err, "Error al enviar correo de prueba");
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  // --------------------------------------------------------------------------
  // Tab 2: Empresas, Usuarios y Matriz de Roles
  // --------------------------------------------------------------------------
  const REGLAS_ROL = {
    super_usuario: "Acceso total, configuración global, empresas, usuarios, trazabilidad de cambios, todos los terceros y borrado.",
    directivo: "Gerente: acceso operativo total (proyectos, CRM, ofertas, compras, suministros, facturación y terceros) excepto Configuración y Trazabilidad.",
    director_comercial: "Acceso total comercial y gerencial: CRM, Pre-venta, Proyectos, aprueba compras y registra Clientes y Proveedores en Terceros.",
    jefe_comercial: "Administra todo el CRM y Pre-venta, consulta Suministros en solo lectura y registra Clientes en Terceros.",
    comercial: "Solo ve y gestiona sus propias oportunidades del CRM; consulta Suministros en solo lectura; registra Clientes en Terceros.",
    preventa: "Solo ve sus ofertas asignadas en Pre-venta (y carga documentación al ganar); registra Clientes en Terceros.",
    director_proyectos: "Crea/asigna/modifica proyectos, apoya Pre-venta (ofertas asignadas), aprueba compras, ve facturación y registra Contratistas y Proveedores en Terceros.",
    proyectos: "Modifica solo sus proyectos asignados; consulta Compras y Facturación en solo lectura y registra Contratistas en Terceros.",
    jefe_compras: "Gestiona solicitudes, comparativos, órdenes de compra, suministros, consulta facturación y registra Proveedores en Terceros (sin acceso a Proyectos).",
    compras: "Gestiona solicitudes, comparativos, órdenes de compra, suministros y registra Proveedores en Terceros.",
  };

  function renderMatrizRoles() {
    const tbody = document.getElementById("tabla-matriz-roles");
    if (!tbody) return;
    tbody.innerHTML = Object.entries(ROLES_CFG)
      .map(([key, cfg]) => {
        const modulosHtml = (cfg.modulos || [])
          .map((m) => `<span class="inline-block rounded-full bg-blue-50 border border-blue-200 px-2 py-0.5 text-[10px] font-medium text-blue-800">${escapeHtml(CATALOGO[m]?.label || m)}</span>`)
          .join(" ");
        return `
        <tr class="hover:bg-gray-50">
          <td class="px-4 py-3 font-bold text-gray-900 whitespace-nowrap">
            ${escapeHtml(cfg.label)}
            <span class="block font-mono text-[10px] font-normal text-gray-400">${escapeHtml(key)}</span>
          </td>
          <td class="px-4 py-3">
            <div class="flex flex-wrap gap-1">${modulosHtml}</div>
          </td>
          <td class="px-4 py-3 text-gray-600">${escapeHtml(REGLAS_ROL[key] || "")}</td>
        </tr>`;
      })
      .join("");
  }

  async function cargarConteos() {
    try {
      const [resUsers, resEmp] = await Promise.all([
        window.sb.from("profiles").select("id", { count: "exact", head: true }),
        window.sb.from("empresas").select("id", { count: "exact", head: true }),
      ]);
      const uEl = document.getElementById("cfg-conteo-usuarios");
      const eEl = document.getElementById("cfg-conteo-empresas");
      if (uEl && typeof resUsers.count === "number") uEl.textContent = `${resUsers.count} usuario(s) registrados`;
      if (eEl && typeof resEmp.count === "number") eEl.textContent = `${resEmp.count} empresa(s) activas`;
    } catch (e) { /* silencioso */ }
  }

  // --------------------------------------------------------------------------
  // Tab 3: Parámetros Generales
  // --------------------------------------------------------------------------
  function actualizarTotalAiu() {
    const a = Number(document.getElementById("param-admin")?.value || 0);
    const i = Number(document.getElementById("param-imprevistos")?.value || 0);
    const u = Number(document.getElementById("param-utilidad")?.value || 0);
    const el = document.getElementById("param-aiu-total");
    if (el) el.textContent = `${Math.round((a + i + u) * 100) / 100}%`;
  }

  async function cargarParametros() {
    const params = typeof window.PCT_OBTENER_PARAMETROS === "function"
      ? await window.PCT_OBTENER_PARAMETROS(true)
      : { iva_pct: 19, admin_pct: 10, imprevistos_pct: 5, utilidad_pct: 10 };
    document.getElementById("param-iva").value = params.iva_pct ?? 19;
    document.getElementById("param-admin").value = params.admin_pct ?? 10;
    document.getElementById("param-imprevistos").value = params.imprevistos_pct ?? 5;
    document.getElementById("param-utilidad").value = params.utilidad_pct ?? 10;
    actualizarTotalAiu();
  }

  ["param-admin", "param-imprevistos", "param-utilidad"].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", actualizarTotalAiu);
  });

  document.getElementById("form-parametros")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("btn-guardar-parametros");
    const avisoBd = document.getElementById("aviso-parametros-bd");
    if (btn) btn.disabled = true;

    const valor = {
      iva_pct: Number(document.getElementById("param-iva").value || 0),
      admin_pct: Number(document.getElementById("param-admin").value || 0),
      imprevistos_pct: Number(document.getElementById("param-imprevistos").value || 0),
      utilidad_pct: Number(document.getElementById("param-utilidad").value || 0),
    };
    if (typeof validarPorcentaje === "function") {
      for (const [k, v] of Object.entries(valor)) {
        const chk = validarPorcentaje(v, { min: 0, max: 100, obligatorio: true });
        if (!chk.ok) {
          if (btn) btn.disabled = false;
          return mostrarAviso(`El parámetro ${k} debe estar entre 0 y 100%.`, "error");
        }
      }
    }

    try {
      localStorage.setItem("pctronic_parametros_generales", JSON.stringify(valor));
      window.PCT_PARAMETROS_GENERALES = valor;

      const { error } = await window.sb.from("configuracion_plataforma").upsert({
        clave: "parametros_generales",
        valor,
        updated_at: new Date().toISOString(),
        updated_by: session?.user?.id || null,
      });

      if (error) {
        if (avisoBd) {
          avisoBd.textContent = "Guardado localmente en el navegador. Ejecuta la migración SQL en Supabase para sincronizarlo globalmente con todos los usuarios.";
          avisoBd.classList.remove("hidden");
        }
        mostrarAviso("Parámetros guardados localmente.", "info");
      } else {
        if (avisoBd) avisoBd.classList.add("hidden");
        mostrarAviso("Parámetros generales guardados correctamente.", "exito");
      }
    } catch (err) {
      manejarError(err, "No se pudieron guardar los parámetros");
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  renderMatrizRoles();
  await Promise.all([verificarSiigo(), verificarSmtp(), cargarConteos(), cargarParametros()]);
});
