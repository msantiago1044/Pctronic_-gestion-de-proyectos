// ============================================================================
// Funciones de ayuda reutilizadas en toda la app.
// ============================================================================

function formatoMoneda(valor) {
  const n = Number(valor || 0);
  return n.toLocaleString("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  });
}

function formatoFecha(fecha) {
  if (!fecha) return "—";
  const d = new Date(fecha + (String(fecha).length <= 10 ? "T00:00:00" : ""));
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("es-CO", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function escapeHtml(str) {
  return String(str ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

function urlSegura(url) {
  const s = String(url ?? "").trim();
  if (!s) return "";
  if ((s.startsWith("/") && !s.startsWith("//")) || s.startsWith("./")) {
    return s;
  }
  try {
    const u = new URL(s);
    if (u.protocol === "http:" || u.protocol === "https:") return s;
  } catch (e) {
    return "";
  }
  return "";
}

function fechaLocalISO(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const _scriptsCargados = new Map();

function cargarScript(url, integrity) {
  if (_scriptsCargados.has(url)) return _scriptsCargados.get(url);
  const promesa = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = url;
    if (integrity) {
      s.integrity = integrity;
      s.crossOrigin = "anonymous";
    }
    s.onload = () => resolve();
    s.onerror = () => {
      _scriptsCargados.delete(url);
      reject(new Error(`No se pudo cargar el script: ${url}`));
    };
    document.head.appendChild(s);
  });
  _scriptsCargados.set(url, promesa);
  return promesa;
}

async function asegurarXLSX() {
  if (typeof window !== "undefined" && typeof window.XLSX !== "undefined") return;
  await cargarScript(
    "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js",
    "sha384-vtjasyidUo0kW94K5MXDXntzOJpQgBKXmE7e2Ga4LG0skTTLeBi97eFAXsqewJjw"
  );
}

async function asegurarJsPDF() {
  if (typeof window !== "undefined") {
    if (!window.jspdf || !window.jspdf.jsPDF) {
      await cargarScript(
        "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",
        "sha384-JcnsjUPPylna1s1fvi1u12X5qjY5OL56iySh75FdtrwhO/SWXgMjoVqcKyIIWOLk"
      );
    }
    const tieneAutoTable =
      typeof window.jspdf?.jsPDF?.API?.autoTable === "function" ||
      typeof window.jspdf?.autoTable === "function";
    if (!tieneAutoTable) {
      await cargarScript(
        "https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js",
        "sha384-fCAW/rDWORTbQXSiB7mOg0QtQ5c+r0f544y6XoKjuVva0nMBlCpNUjiFeG5iMdS3"
      );
    }
  }
}

const ESTADOS_PROYECTO = {
  sin_iniciar: { label: "Sin Iniciar", clase: "bg-amber-100 text-amber-800" },
  en_curso: { label: "En Curso", clase: "bg-blue-100 text-blue-800" },
  detenido: { label: "Detenido", clase: "bg-gray-200 text-gray-700" },
  finalizado: { label: "Finalizado", clase: "bg-green-100 text-green-800" },
};

const ESTADOS_FACTURA = {
  pendiente: { label: "Pendiente", clase: "bg-amber-100 text-amber-800" },
  pagada: { label: "Pagada", clase: "bg-green-100 text-green-800" },
  vencida: { label: "Vencida", clase: "bg-red-100 text-red-800" },
  anulada: { label: "Anulada", clase: "bg-gray-200 text-gray-700" },
};

const ESTADOS_CORTE = {
  pendiente: { label: "Pendiente", clase: "bg-amber-100 text-amber-800" },
  facturado: { label: "Facturado", clase: "bg-blue-100 text-blue-800" },
  pagado: { label: "Pagado", clase: "bg-green-100 text-green-800" },
};

function badgeHtml(mapa, valor) {
  const info = (mapa && mapa[valor]) || { label: valor || "—", clase: "bg-gray-200 text-gray-700" };
  return `<span class="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${info.clase}">${escapeHtml(info.label)}</span>`;
}

// Barra de notificaciones simple (éxito / error) en la esquina de la pantalla.
function mostrarAviso(mensaje, tipo = "info") {
  const colores = {
    info: "bg-gray-900",
    exito: "bg-green-600",
    error: "bg-red-600",
  };
  const el = document.createElement("div");
  el.className = `fixed bottom-5 right-5 z-50 max-w-sm rounded-lg px-4 py-3 text-sm text-white shadow-lg ${colores[tipo] || colores.info}`;
  el.textContent = mensaje;
  document.body.appendChild(el);
  setTimeout(() => {
    el.style.transition = "opacity .3s";
    el.style.opacity = "0";
    setTimeout(() => el.remove(), 300);
  }, 3200);
}

function manejarError(error, contexto) {
  console.error(contexto, error);
  mostrarAviso((contexto ? contexto + ": " : "") + (error?.message || "Ocurrió un error"), "error");
}

function qs(name) {
  return new URLSearchParams(window.location.search).get(name);
}

// ============================================================================
// Campos de dinero con separador de miles (ej. "1.250.000,50") que aceptan
// decimales (con coma) y devuelven un número plano. Uso:
//   <input class="input-moneda" inputmode="decimal" />
//   activarCamposMoneda(); // una vez, después de insertar el HTML
//   valorMoneda(inputEl);  // para leer el número actual
// ============================================================================

function formatearMiles(valorNumerico) {
  const n = Number(valorNumerico || 0);
  return n.toLocaleString("es-CO", { maximumFractionDigits: 2 });
}

// Convierte lo que el usuario escribió (con puntos de miles y coma decimal
// opcional, ej. "1.500.000,25") a un número JS normal (1500000.25).
function valorMoneda(inputEl) {
  if (!inputEl) return 0;
  let texto = String(inputEl.value || "").trim();
  if (!texto) return 0;
  const partes = texto.split(",");
  const parteEntera = (partes[0] || "").replace(/[^\d]/g, "");
  const parteDecimal = partes.length > 1 ? partes[1].replace(/[^\d]/g, "") : "";
  const normalizado = parteEntera + (parteDecimal ? "." + parteDecimal : "");
  const n = Number(normalizado);
  return isNaN(n) ? 0 : n;
}

function establecerValorMoneda(inputEl, valorNumerico) {
  if (!inputEl) return;
  inputEl.value = valorNumerico ? formatearMiles(valorNumerico) : "";
}

// Reformatea en vivo lo que el usuario está escribiendo, conservando la coma
// decimal (hasta 2 decimales) mientras le pone puntos de miles a la parte entera.
function formatearWhileTyping(texto) {
  let limpio = String(texto || "").replace(/[^\d,]/g, "");
  const primeraComa = limpio.indexOf(",");
  if (primeraComa !== -1) {
    limpio = limpio.slice(0, primeraComa + 1) + limpio.slice(primeraComa + 1).replace(/,/g, "");
  }
  const [entero, decimal] = limpio.split(",");
  const enteroFormateado = entero ? Number(entero).toLocaleString("es-CO", { maximumFractionDigits: 0 }) : "";
  if (decimal === undefined) return enteroFormateado;
  return `${enteroFormateado},${decimal.slice(0, 2)}`;
}

function activarCamposMoneda(selector = ".input-moneda", contenedor = document) {
  contenedor.querySelectorAll(selector).forEach((input) => {
    if (input.dataset.moneyBound) return;
    input.dataset.moneyBound = "1";
    input.addEventListener("input", () => {
      input.value = formatearWhileTyping(input.value);
    });
  });
}

const CATEGORIAS_PROVEEDOR = [
  "CCTV y Control de Acceso",
  "Cámaras y CCTV",
  "Control de Acceso",
  "Seguridad Electrónica",
  "Equipos Electrónicos",
  "Material Eléctrico y Tubería",
  "Cableado Estructurado",
  "Alarmas e Incendio",
  "Redes y Telecomunicaciones",
  "Ferretería y Herramientas",
  "Domótica y Automatización",
  "Servicios y Mantenimiento",
  "Otro",
];

const ESPECIALIDADES_CONTRATISTA = [
  "CCTV",
  "CCTV, Cableado y Tubería EMT",
  "Control de Acceso",
  "Seguridad Electrónica",
  "Cableado Estructurado",
  "Eléctrico",
  "Líder Cuadrilla Eléctrica",
  "Obra Civil",
  "Alarmas e Incendio",
  "Redes y Telecomunicaciones",
  "Domótica y Automatización",
  "Mantenimiento General",
  "Otro",
];

function obtenerOpcionesCatalogoTexto(base = CATEGORIAS_PROVEEDOR, extras = []) {
  const vistas = new Set();
  const resultado = [];
  for (const item of [...(base || []).filter((c) => c !== "Otro"), ...(extras || [])]) {
    const limpio = String(item || "").trim();
    if (!limpio) continue;
    const clave = limpio.toLowerCase();
    if (clave === "otro" || vistas.has(clave)) continue;
    vistas.add(clave);
    resultado.push(limpio);
  }
  resultado.push("Otro");
  return resultado;
}

function inicializarSelectCatalogoTexto(
  selectEl,
  extraInputEl = null,
  { base = CATEGORIAS_PROVEEDOR, extras = [], placeholder = "Seleccionar..." } = {}
) {
  if (!selectEl) return;
  const opciones = obtenerOpcionesCatalogoTexto(base, extras);
  selectEl.innerHTML =
    `<option value="">${escapeHtml(placeholder)}</option>` +
    opciones.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");

  if (extraInputEl && !selectEl.dataset.catBound) {
    selectEl.dataset.catBound = "1";
    selectEl.addEventListener("change", () => {
      const esOtro = selectEl.value === "Otro";
      extraInputEl.classList.toggle("hidden", !esOtro);
      if (esOtro) {
        extraInputEl.focus();
      } else {
        extraInputEl.value = "";
      }
    });
  }
}

function asignarValorSelectCatalogoTexto(selectEl, valor, extraInputEl = null, opcionesCfg = {}) {
  if (!selectEl) return;
  const { extras = [] } = opcionesCfg;
  if (extras.length > 0 || selectEl.options.length <= 1) {
    inicializarSelectCatalogoTexto(selectEl, extraInputEl, opcionesCfg);
  }
  const limpio = String(valor || "").trim();
  if (!limpio) {
    selectEl.value = "";
    if (extraInputEl) {
      extraInputEl.value = "";
      extraInputEl.classList.add("hidden");
    }
    return;
  }

  const opciones = Array.from(selectEl.options || []);
  const coincidencia = opciones.find((op) => op.value.toLowerCase() === limpio.toLowerCase());
  if (coincidencia) {
    selectEl.value = coincidencia.value;
    if (extraInputEl) {
      extraInputEl.value = "";
      extraInputEl.classList.toggle("hidden", coincidencia.value !== "Otro");
    }
    return;
  }

  if (extraInputEl) {
    selectEl.value = "Otro";
    extraInputEl.value = limpio;
    extraInputEl.classList.remove("hidden");
    return;
  }

  const opt = document.createElement("option");
  opt.value = limpio;
  opt.textContent = limpio;
  selectEl.appendChild(opt);
  selectEl.value = limpio;
}

function leerValorSelectCatalogoTexto(selectEl, extraInputEl = null) {
  const seleccionado = String(selectEl?.value || "").trim();
  if (!seleccionado) return null;
  if (seleccionado === "Otro" && extraInputEl) {
    const custom = String(extraInputEl.value || "").trim();
    return custom || "Otro";
  }
  return seleccionado;
}

function obtenerOpcionesCategoriaProveedor(extras = []) {
  return obtenerOpcionesCatalogoTexto(CATEGORIAS_PROVEEDOR, extras);
}

function inicializarSelectCategoriaProveedor(selectEl, extraInputEl = null, extras = []) {
  return inicializarSelectCatalogoTexto(selectEl, extraInputEl, {
    base: CATEGORIAS_PROVEEDOR,
    extras,
    placeholder: "Seleccionar categoría...",
  });
}

function asignarValorCategoriaProveedor(selectEl, valor, extraInputEl = null, extras = []) {
  return asignarValorSelectCatalogoTexto(selectEl, valor, extraInputEl, {
    base: CATEGORIAS_PROVEEDOR,
    extras,
    placeholder: "Seleccionar categoría...",
  });
}

function leerValorCategoriaProveedor(selectEl, extraInputEl = null) {
  return leerValorSelectCatalogoTexto(selectEl, extraInputEl);
}

function obtenerPdfDeOferta(o) {
  if (!o || !Array.isArray(o.adjuntos)) return { path: null, nombre: null };
  for (let i = o.adjuntos.length - 1; i >= 0; i--) {
    const a = o.adjuntos[i];
    if (a && a.storage_path && (a.tipo === "oferta_pdf" || /\.pdf$/i.test(String(a.nombre || "")))) {
      return { path: a.storage_path, nombre: a.nombre || "Oferta.pdf" };
    }
  }
  return { path: null, nombre: null };
}

function obtenerValoresOferta(o) {
  if (!o || !Array.isArray(o.adjuntos)) return { antesImpuestos: 0, conImpuestos: 0, definido: false };
  for (let i = o.adjuntos.length - 1; i >= 0; i--) {
    const a = o.adjuntos[i];
    if (a && a.tipo === "valores_oferta") {
      return {
        antesImpuestos: Number(a.valor_antes_impuestos || 0),
        conImpuestos: Number(a.valor_con_impuestos || 0),
        definido: true,
      };
    }
  }
  return { antesImpuestos: 0, conImpuestos: 0, definido: false };
}

function obtenerDocsCierreDeOferta(o) {
  if (!o || !Array.isArray(o.adjuntos)) return [];
  return o.adjuntos.filter((a) => a && a.tipo === "doc_cierre" && a.storage_path);
}

function obtenerAdjuntosComplementarios(o) {
  if (!o || !Array.isArray(o.adjuntos)) return [];
  return o.adjuntos.filter(
    (a) => a && (a.tipo === "adjunto_archivo" || (!a.tipo && (a.url || a.storage_path)))
  );
}

async function eliminarArchivoStorageSeguro(path, bucket = "documentos") {
  if (!path || !window.sb) return;
  try {
    await window.sb.storage.from(bucket).remove([path]);
  } catch (e) {
    console.warn("No se pudo eliminar el archivo de Storage:", e);
  }
}

async function abrirVisorPdfStorage({ path, nombre = "Oferta.pdf", bucket = "documentos" } = {}) {
  if (!path || !window.sb) return;
  try {
    const { data, error } = await window.sb.storage.from(bucket).download(path);
    if (error) throw error;

    const pdfBlob = new Blob([data], { type: "application/pdf" });
    const blobUrl = URL.createObjectURL(pdfBlob);

    document.getElementById("pct-modal-visor-pdf")?.remove();
    const overlay = document.createElement("div");
    overlay.id = "pct-modal-visor-pdf";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.className = "fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4";
    overlay.innerHTML = `
      <div class="flex w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl" style="height:85vh;max-width:64rem;">
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 bg-gray-50 px-4 py-3">
          <div class="flex items-center gap-2 min-w-0">
            <span class="material-symbols-outlined text-red-600 text-[20px]" aria-hidden="true">picture_as_pdf</span>
            <span class="truncate text-sm font-bold text-gray-900">${escapeHtml(nombre)}</span>
          </div>
          <div class="flex items-center gap-2">
            <a href="${blobUrl}" target="_blank" rel="noopener noreferrer"
              class="inline-flex items-center gap-1 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100">
              <span class="material-symbols-outlined text-[15px]" aria-hidden="true">open_in_new</span> Abrir aparte
            </a>
            <a href="${blobUrl}" download="${escapeHtml(nombre)}"
              class="inline-flex items-center gap-1 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100">
              <span class="material-symbols-outlined text-[15px]" aria-hidden="true">download</span> Descargar
            </a>
            <button type="button" data-cerrar-visor="1" aria-label="Cerrar visor"
              class="inline-flex items-center justify-center rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-bold text-gray-700 hover:bg-gray-100">
              × Cerrar
            </button>
          </div>
        </div>
        <iframe title="${escapeHtml(nombre)}" src="${blobUrl}" style="width:100%;height:100%;flex:1;border:0;background:#f3f4f6;"></iframe>
      </div>
    `;

    const cerrar = () => {
      document.removeEventListener("keydown", onKeyDown);
      overlay.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    };
    const onKeyDown = (ev) => {
      if (ev.key === "Escape") cerrar();
    };

    overlay.addEventListener("click", (ev) => {
      if (ev.target === overlay || ev.target.closest("[data-cerrar-visor]")) cerrar();
    });
    document.addEventListener("keydown", onKeyDown);
    document.body.appendChild(overlay);
  } catch (err) {
    manejarError(err, "No se pudo abrir el PDF");
  }
}

// ============================================================================
// Validaciones y sanitización global de campos (teléfono, email, NIT, %, etc.)
// ============================================================================
function sanitizarTelefono(valor) {
  return String(valor ?? "").replace(/[^0-9+\-\s()]/g, "");
}

function validarTelefono(valor, { obligatorio = false } = {}) {
  const s = String(valor ?? "").trim();
  if (!s) return obligatorio ? { ok: false, error: "El teléfono es obligatorio." } : { ok: true, error: null };
  if (/[a-zA-ZáéíóúÁÉÍÓÚñÑ]/.test(s) || /[^0-9+\-\s()]/.test(s)) {
    return { ok: false, error: "El teléfono no puede contener letras ni símbolos inválidos." };
  }
  const digitos = s.replace(/\D/g, "");
  if (digitos.length < 7 || digitos.length > 15) {
    return { ok: false, error: "El teléfono debe tener entre 7 y 15 dígitos." };
  }
  return { ok: true, error: null };
}

function validarEmail(valor, { obligatorio = false } = {}) {
  const s = String(valor ?? "").trim();
  if (!s) return obligatorio ? { ok: false, error: "El correo electrónico es obligatorio." } : { ok: true, error: null };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) {
    return { ok: false, error: "Ingresa un correo electrónico válido (ej. nombre@empresa.com)." };
  }
  return { ok: true, error: null };
}

function sanitizarNit(valor) {
  return String(valor ?? "").replace(/[^0-9.\-]/g, "");
}

function validarNit(valor, { obligatorio = false } = {}) {
  const s = String(valor ?? "").trim();
  if (!s) return obligatorio ? { ok: false, error: "El NIT / identificación es obligatorio." } : { ok: true, error: null };
  if (/[^0-9.\-]/.test(s)) {
    return { ok: false, error: "El NIT / identificación solo permite números, puntos y guión." };
  }
  const digitos = s.replace(/\D/g, "");
  if (s.length < 5 || s.length > 20 || digitos.length < 5) {
    return { ok: false, error: "El NIT / identificación debe tener entre 5 y 20 caracteres numéricos." };
  }
  return { ok: true, error: null };
}

function validarPorcentaje(valor, { min = 0, max = 100, obligatorio = false } = {}) {
  const s = String(valor ?? "").trim();
  if (!s) return obligatorio ? { ok: false, error: "El porcentaje es obligatorio." } : { ok: true, error: null };
  const n = Number(s);
  if (!Number.isFinite(n) || n < min || n > max) {
    return { ok: false, error: `Ingresa un porcentaje válido entre ${min} y ${max}.` };
  }
  return { ok: true, error: null };
}

function validarNumeroNoNegativo(valor, { obligatorio = false } = {}) {
  const s = String(valor ?? "").trim();
  if (!s) return obligatorio ? { ok: false, error: "Este campo numérico es obligatorio." } : { ok: true, error: null };
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0) {
    return { ok: false, error: "Ingresa un número mayor o igual a 0." };
  }
  return { ok: true, error: null };
}

function validarRangoFechas(inicio, fin) {
  const a = String(inicio ?? "").trim();
  const b = String(fin ?? "").trim();
  if (!a || !b) return { ok: true, error: null };
  if (b < a) {
    return { ok: false, error: "La fecha final no puede ser anterior a la fecha inicial." };
  }
  return { ok: true, error: null };
}

function validarUrlHttp(valor, { obligatorio = false } = {}) {
  const s = String(valor ?? "").trim();
  if (!s) return obligatorio ? { ok: false, error: "La URL es obligatoria." } : { ok: true, error: null };
  const segura = urlSegura(s);
  if (!segura || !/^https?:\/\//i.test(segura)) {
    return { ok: false, error: "Ingresa una URL válida que comience por http:// o https://." };
  }
  return { ok: true, error: null };
}

function _mostrarErrorCampo(el, mensaje) {
  if (typeof document === "undefined" || !el || !el.parentElement) return;
  const existente = el.parentElement.querySelector(`[data-val-error-for="${el.id || el.name || "campo"}"]`);
  if (!mensaje) {
    el.classList.remove("border-red-500", "focus:border-red-500", "focus:ring-red-500");
    if (existente) existente.remove();
    return;
  }
  el.classList.add("border-red-500", "focus:border-red-500", "focus:ring-red-500");
  if (existente) {
    existente.textContent = mensaje;
  } else {
    const p = document.createElement("p");
    p.dataset.valErrorFor = el.id || el.name || "campo";
    p.dataset.valError = "1";
    p.className = "mt-1 text-[11px] font-medium text-red-600";
    p.textContent = mensaje;
    el.parentElement.appendChild(p);
  }
}

function _detectarTipoValidacionCampo(el) {
  if (!el || el.tagName !== "INPUT") return null;
  const dv = (el.dataset?.validar || "").toLowerCase();
  if (dv) return dv;
  const type = (el.getAttribute("type") || "").toLowerCase();
  const id = (el.id || "").toLowerCase();
  const name = (el.getAttribute("name") || "").toLowerCase();
  if (type === "tel" || id.includes("telefono") || name.includes("telefono")) return "telefono";
  if (type === "email") return "email";
  if (id.includes("identificacion") || id.includes("-nit") || id.endsWith("_nit") || name === "nit") return "nit";
  if (type === "number" && el.getAttribute("min") === "0") return "no_negativo";
  return null;
}

function _validarCampoUnico(el) {
  const tipo = _detectarTipoValidacionCampo(el);
  if (!tipo || el.disabled) return { ok: true, error: null };
  const obligatorio = Boolean(el.required);
  const val = el.value;
  if (tipo === "telefono") return validarTelefono(val, { obligatorio });
  if (tipo === "email") return validarEmail(val, { obligatorio });
  if (tipo === "nit") return validarNit(val, { obligatorio });
  if (tipo === "porcentaje") {
    const min = el.getAttribute("min") !== null && el.getAttribute("min") !== "" ? Number(el.getAttribute("min")) : 0;
    const max = el.getAttribute("max") !== null && el.getAttribute("max") !== "" ? Number(el.getAttribute("max")) : 100;
    return validarPorcentaje(val, { min, max, obligatorio });
  }
  if (tipo === "no_negativo") return validarNumeroNoNegativo(val, { obligatorio });
  if (tipo === "url") return validarUrlHttp(val, { obligatorio });
  return { ok: true, error: null };
}

function activarValidacionesCampos(contenedor) {
  if (typeof document === "undefined") return;
  const root = contenedor || document;
  if (!root || typeof root.querySelectorAll !== "function") return;
  root.querySelectorAll("input").forEach((el) => {
    if (el.dataset?.valBound) return;
    const tipo = _detectarTipoValidacionCampo(el);
    if (!tipo) return;
    el.dataset.valBound = tipo;

    if (tipo === "telefono") {
      if (!el.getAttribute("inputmode")) el.setAttribute("inputmode", "tel");
      el.addEventListener("input", () => {
        const limpio = sanitizarTelefono(el.value);
        if (limpio !== el.value) el.value = limpio;
        if (el.parentElement?.querySelector(`[data-val-error-for="${el.id || el.name || "campo"}"]`)) {
          _mostrarErrorCampo(el, _validarCampoUnico(el).error);
        }
      });
    } else if (tipo === "nit") {
      el.addEventListener("input", () => {
        const limpio = sanitizarNit(el.value);
        if (limpio !== el.value) el.value = limpio;
        if (el.parentElement?.querySelector(`[data-val-error-for="${el.id || el.name || "campo"}"]`)) {
          _mostrarErrorCampo(el, _validarCampoUnico(el).error);
        }
      });
    } else if (tipo === "porcentaje" || tipo === "no_negativo") {
      el.addEventListener("keydown", (ev) => {
        if (["e", "E", "+", "-"].includes(ev.key)) ev.preventDefault();
      });
    }

    el.addEventListener("blur", () => {
      const res = _validarCampoUnico(el);
      _mostrarErrorCampo(el, res.ok ? null : res.error);
    });
  });
}

function validarFormularioContenedor(contenedor) {
  if (typeof document === "undefined" || !contenedor) return { ok: true, primerError: null, primerCampo: null };
  let primerError = null;
  let primerCampo = null;
  contenedor.querySelectorAll("input").forEach((el) => {
    if (el.disabled || el.offsetParent === null) return;
    const res = _validarCampoUnico(el);
    _mostrarErrorCampo(el, res.ok ? null : res.error);
    if (!res.ok && !primerError) {
      primerError = res.error;
      primerCampo = el;
    }
  });
  if (primerError) {
    if (primerCampo && typeof primerCampo.focus === "function") primerCampo.focus();
    if (typeof mostrarAviso === "function") mostrarAviso(primerError, "error");
    return { ok: false, primerError, primerCampo };
  }
  return { ok: true, primerError: null, primerCampo: null };
}

// ============================================================================
// Analítica Comercial unificada (Comité Comercial 10 slides + CRM)
// ============================================================================
const MESES_CORTOS_ES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const MESES_LARGOS_ES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];

function formatoMillonesCOP(valor, { ceroTexto = "$0" } = {}) {
  const n = Number(valor || 0);
  if (!Number.isFinite(n) || n <= 0) return ceroTexto;
  const millones = n / 1000000;
  const redondeado = millones.toFixed(1).replace(".", ",");
  return `$${redondeado} M`;
}

function formatoDiaMesCorto(fechaStr) {
  if (!fechaStr) return "—";
  const s = String(fechaStr).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) {
    const mesIdx = Number(m[2]) - 1;
    const dia = Number(m[3]);
    if (mesIdx >= 0 && mesIdx < 12 && dia >= 1 && dia <= 31) {
      return `${dia} ${MESES_CORTOS_ES[mesIdx]}`;
    }
  }
  const d = new Date(s);
  if (isNaN(d.getTime())) return "—";
  return `${d.getDate()} ${MESES_CORTOS_ES[d.getMonth()]}`;
}

function calcularMetricasComerciales({
  oportunidades = [],
  ofertas = [],
  proyectos = [],
  actividades = [],
  ahora = new Date(),
} = {}) {
  const ops = Array.isArray(oportunidades) ? oportunidades : [];
  const ofs = Array.isArray(ofertas) ? ofertas : [];
  const proys = Array.isArray(proyectos) ? proyectos : [];
  const acts = Array.isArray(actividades) ? actividades : [];

  const ofertasPorId = new Map();
  const ofertasPorOpId = new Map();
  ofs.forEach((of) => {
    if (!of) return;
    if (of.id) ofertasPorId.set(of.id, of);
    if (of.oportunidad_id) ofertasPorOpId.set(of.oportunidad_id, of);
  });

  // Última visita / actividad por oportunidad
  const ultimaVisitaActMap = new Map();
  const ultimaCualquierActMap = new Map();
  acts.forEach((a) => {
    if (!a || !a.oportunidad_id || !a.created_at) return;
    const f = String(a.created_at).slice(0, 10);
    const prevAny = ultimaCualquierActMap.get(a.oportunidad_id);
    if (!prevAny || f > prevAny) ultimaCualquierActMap.set(a.oportunidad_id, f);
    if (String(a.tipo || "").toLowerCase() === "visita") {
      const prevVis = ultimaVisitaActMap.get(a.oportunidad_id);
      if (!prevVis || f > prevVis) ultimaVisitaActMap.set(a.oportunidad_id, f);
    }
  });

  // Conjunto de clientes existentes (con proyectos o con alguna oportunidad ganada)
  const clientesConProyecto = new Set(proys.map((p) => p?.cliente_id).filter(Boolean));
  const ganadasPorCliente = new Map();
  ops.forEach((op) => {
    if (op?.etapa === "ganada" && op?.cliente_id) {
      ganadasPorCliente.set(op.cliente_id, (ganadasPorCliente.get(op.cliente_id) || 0) + 1);
    }
  });

  const clasificarEstado = (op, oferta) => {
    if (op.etapa === "ganada") return "ganada";
    if (op.etapa === "perdida" || op.etapa === "descartada") return "perdida";
    const expl = String(op.clasificacion_forecast || "").toLowerCase();
    if (["descubrimiento", "elaboracion", "preforecast", "forecast"].includes(expl)) return expl;
    if (op.etapa === "por_revisar" || op.etapa === "prospecto") return "descubrimiento";
    if (op.etapa === "visita") return "elaboracion";
    if (op.etapa === "cotizacion") {
      const estOf = String(oferta?.estado || "").toLowerCase();
      if (estOf === "levantamiento" || estOf === "en_proceso") return "elaboracion";
      return "preforecast";
    }
    if (op.etapa === "negociacion") return "forecast";
    return "descubrimiento";
  };

  const LABEL_ESTADO = {
    descubrimiento: "Descubrimiento",
    elaboracion: "Propuesta en elaboración",
    preforecast: "Pre-forecast",
    forecast: "Forecast",
    ganada: "Ganada",
    perdida: "Perdida",
  };
  const LABEL_ESTADO_CORTO = {
    descubrimiento: "descubrimiento",
    elaboracion: "propuesta en elaboración",
    preforecast: "pre-forecast",
    forecast: "forecast",
    ganada: "ganada",
    perdida: "perdida",
  };

  const enriquecidas = ops.map((op) => {
    const oferta =
      (op.oferta_preventa_id && ofertasPorId.get(op.oferta_preventa_id)) ||
      ofertasPorOpId.get(op.id) ||
      op._oferta ||
      null;
    const valsOf =
      oferta && typeof obtenerValoresOferta === "function"
        ? obtenerValoresOferta(oferta)
        : { antesImpuestos: 0, conImpuestos: 0, definido: false };
    const esEnviadaOf = oferta && ["enviado_comercial", "enviado_cliente", "ganada"].includes(oferta.estado);
    let valor = Number(op.valor_estimado || 0);
    if (esEnviadaOf && (valsOf.antesImpuestos > 0 || valsOf.conImpuestos > 0) && valor <= 0) {
      valor = valsOf.antesImpuestos || valsOf.conImpuestos;
    } else if (esEnviadaOf && (valsOf.antesImpuestos > 0 || valsOf.conImpuestos > 0)) {
      valor = valsOf.antesImpuestos || valsOf.conImpuestos;
    }
    const estadoFunnel = clasificarEstado(op, oferta);

    let tipoCliente = String(op.tipo_cliente_oportunidad || "").toLowerCase();
    if (tipoCliente !== "nuevo" && tipoCliente !== "existente") {
      const cliId = op.cliente_id;
      const tieneProy = cliId && clientesConProyecto.has(cliId);
      const otrasGanadas = cliId && (ganadasPorCliente.get(cliId) || 0) > (op.etapa === "ganada" ? 1 : 0);
      tipoCliente = tieneProy || otrasGanadas ? "existente" : "nuevo";
    }

    const clienteNombre = op.clientes?.nombre || op.cliente_nombre || "Sin cliente";
    const comercialNombre = op.profiles?.nombre_completo || op.responsable_nombre || "Sin asignar";
    const fechaUltVisita =
      op.fecha_ultima_visita ||
      ultimaVisitaActMap.get(op.id) ||
      ultimaCualquierActMap.get(op.id) ||
      null;
    const fechaCierre = op.fecha_cierre_estimada || null;

    return {
      ...op,
      _oferta: oferta,
      _valor: Number.isFinite(valor) ? valor : 0,
      _estadoFunnel: estadoFunnel,
      _estadoLabel: LABEL_ESTADO[estadoFunnel] || estadoFunnel,
      _estadoCorto: LABEL_ESTADO_CORTO[estadoFunnel] || estadoFunnel,
      _tipoCliente: tipoCliente,
      _tipoClienteLabel: tipoCliente === "existente" ? "Existente" : "Nuevo",
      _clienteNombre: clienteNombre,
      _comercialNombre: comercialNombre,
      _fechaUltVisita: fechaUltVisita,
      _ultVisitaCorta: formatoDiaMesCorto(fechaUltVisita),
      _fechaCierre: fechaCierre,
      _cierreCorto: formatoDiaMesCorto(fechaCierre),
      _tieneValor: valor > 0,
    };
  });

  const porValorDesc = (a, b) => (b._valor - a._valor) || String(a._clienteNombre).localeCompare(String(b._clienteNombre), "es");

  const descubrimiento = enriquecidas.filter((o) => o._estadoFunnel === "descubrimiento").sort(porValorDesc);
  const elaboracion = enriquecidas.filter((o) => o._estadoFunnel === "elaboracion").sort(porValorDesc);
  const preforecast = enriquecidas.filter((o) => o._estadoFunnel === "preforecast").sort(porValorDesc);
  const forecast = enriquecidas.filter((o) => o._estadoFunnel === "forecast").sort(porValorDesc);
  const ganadas = enriquecidas.filter((o) => o._estadoFunnel === "ganada").sort(porValorDesc);
  const perdidas = enriquecidas.filter((o) => o._estadoFunnel === "perdida").sort(porValorDesc);

  const avanzadas = [...forecast, ...preforecast].sort((a, b) => {
    if (b._valor !== a._valor) return b._valor - a._valor;
    if (a._estadoFunnel === b._estadoFunnel) return 0;
    return a._estadoFunnel === "forecast" ? -1 : 1;
  });
  const activas = [...descubrimiento, ...elaboracion, ...preforecast, ...forecast];

  const sumVal = (arr) => arr.reduce((s, o) => s + (o._valor || 0), 0);

  const valorActivo = sumVal(activas);
  const valorDescubrimiento = sumVal(descubrimiento);
  const valorElaboracion = sumVal(elaboracion);
  const valorPreforecast = sumVal(preforecast);
  const valorForecast = sumVal(forecast);
  const valorAvanzadas = valorPreforecast + valorForecast;
  const valorGanadas = sumVal(ganadas);
  const valorPerdidas = sumVal(perdidas);
  const activasConValor = activas.filter((o) => o._tieneValor).length;

  const definidas = ganadas.length + perdidas.length;
  const tasaCierrePct = definidas > 0 ? Math.round((ganadas.length / definidas) * 100) : 0;
  const valorDefinidas = valorGanadas + valorPerdidas;
  const tasaCierreValorPct = valorDefinidas > 0 ? Math.round((valorGanadas / valorDefinidas) * 100) : 0;

  const nuevosOps = enriquecidas.filter((o) => o._tipoCliente === "nuevo");
  const existentesOps = enriquecidas.filter((o) => o._tipoCliente === "existente");
  const sinValorFueraDescubrimiento = [...elaboracion, ...preforecast, ...forecast].filter((o) => !o._tieneValor).length;

  // Ventana móvil de 3 meses: M0 (actual), M+1, M+2 (incluye activas y ganadas con fecha de cierre)
  const fechaRef = ahora instanceof Date && !isNaN(ahora.getTime()) ? ahora : new Date();
  const meses3 = [0, 1, 2].map((offset) => {
    const d = new Date(fechaRef.getFullYear(), fechaRef.getMonth() + offset, 1);
    const y = d.getFullYear();
    const m = d.getMonth();
    const key = `${y}-${String(m + 1).padStart(2, "0")}`;
    const mesNombre = MESES_LARGOS_ES[m];
    const mesCorto = MESES_CORTOS_ES[m];
    const items = enriquecidas
      .filter((o) => o._estadoFunnel !== "perdida" && o._fechaCierre && String(o._fechaCierre).slice(0, 7) === key)
      .sort(porValorDesc);
    const itemsGanados = items.filter((o) => o._estadoFunnel === "ganada");
    const itemsAbiertos = items.filter((o) => o._estadoFunnel !== "ganada");
    return {
      key,
      mesNombre,
      mesCorto,
      totalValor: sumVal(items),
      totalCount: items.length,
      ganadasCount: itemsGanados.length,
      ganadasValor: sumVal(itemsGanados),
      ganadasClientes: itemsGanados.map((x) => x._clienteNombre),
      abiertasCount: itemsAbiertos.length,
      abiertasValor: sumVal(itemsAbiertos),
      items,
    };
  });

  const total3MesesValor = meses3.reduce((s, m) => s + m.totalValor, 0);
  const total3MesesCount = meses3.reduce((s, m) => s + m.totalCount, 0);
  const yaGanadas3MesesValor = meses3.reduce((s, m) => s + m.ganadasValor, 0);
  const yaGanadas3MesesClientes = Array.from(new Set(meses3.flatMap((m) => m.ganadasClientes)));
  const aunAbiertas3MesesValor = meses3.reduce((s, m) => s + m.abiertasValor, 0);
  const aunAbiertas3MesesCount = meses3.reduce((s, m) => s + m.abiertasCount, 0);

  // Agrupado por comercial
  const mapaCom = new Map();
  enriquecidas.forEach((o) => {
    const key = o._comercialNombre;
    const prev = mapaCom.get(key) || {
      nombre: key,
      oportunidades: 0,
      activas: 0,
      valorActivo: 0,
      preforecastValor: 0,
      forecastValor: 0,
      ganadas: 0,
      valorGanado: 0,
      perdidas: 0,
    };
    prev.oportunidades++;
    if (o._estadoFunnel === "ganada") {
      prev.ganadas++;
      prev.valorGanado += o._valor;
    } else if (o._estadoFunnel === "perdida") {
      prev.perdidas++;
    } else {
      prev.activas++;
      prev.valorActivo += o._valor;
      if (o._estadoFunnel === "preforecast") prev.preforecastValor += o._valor;
      if (o._estadoFunnel === "forecast") prev.forecastValor += o._valor;
    }
    mapaCom.set(key, prev);
  });
  const porComercial = Array.from(mapaCom.values()).sort(
    (a, b) => (b.oportunidades - a.oportunidades) || (b.valorActivo - a.valorActivo)
  );

  return {
    totalOportunidades: enriquecidas.length,
    enriquecidas,
    activas,
    activasConValor,
    descubrimiento,
    elaboracion,
    preforecast,
    forecast,
    avanzadas,
    ganadas,
    perdidas,
    valorActivo,
    valorDescubrimiento,
    valorElaboracion,
    valorPreforecast,
    valorForecast,
    valorAvanzadas,
    valorGanadas,
    valorPerdidas,
    tasaCierrePct,
    tasaCierreValorPct,
    definidas,
    clientesNuevos: {
      count: nuevosOps.length,
      valor: sumVal(nuevosOps),
    },
    clientesExistentes: {
      count: existentesOps.length,
      valor: sumVal(existentesOps),
    },
    sinValorFueraDescubrimiento,
    meses3,
    total3MesesValor,
    total3MesesCount,
    yaGanadas3MesesValor,
    yaGanadas3MesesClientes,
    aunAbiertas3MesesValor,
    aunAbiertas3MesesCount,
    porComercial,
  };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    formatoMoneda,
    formatoFecha,
    escapeHtml,
    urlSegura,
    fechaLocalISO,
    cargarScript,
    asegurarXLSX,
    asegurarJsPDF,
    ESTADOS_PROYECTO,
    ESTADOS_FACTURA,
    ESTADOS_CORTE,
    badgeHtml,
    formatearMiles,
    valorMoneda,
    establecerValorMoneda,
    formatearWhileTyping,
    CATEGORIAS_PROVEEDOR,
    ESPECIALIDADES_CONTRATISTA,
    obtenerOpcionesCatalogoTexto,
    inicializarSelectCatalogoTexto,
    asignarValorSelectCatalogoTexto,
    leerValorSelectCatalogoTexto,
    obtenerOpcionesCategoriaProveedor,
    inicializarSelectCategoriaProveedor,
    asignarValorCategoriaProveedor,
    leerValorCategoriaProveedor,
    obtenerPdfDeOferta,
    obtenerValoresOferta,
    obtenerDocsCierreDeOferta,
    obtenerAdjuntosComplementarios,
    eliminarArchivoStorageSeguro,
    abrirVisorPdfStorage,
    sanitizarTelefono,
    validarTelefono,
    validarEmail,
    sanitizarNit,
    validarNit,
    validarPorcentaje,
    validarNumeroNoNegativo,
    validarRangoFechas,
    validarUrlHttp,
    activarValidacionesCampos,
    validarFormularioContenedor,
    formatoMillonesCOP,
    formatoDiaMesCorto,
    calcularMetricasComerciales,
  };
}
