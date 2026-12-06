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
  };
}
