// ============================================================================
// Vercel Serverless Function · Proxy seguro para Siigo Nube API (/api/siigo)
// ----------------------------------------------------------------------------
// Consulta facturas de venta en tiempo real desde Siigo Nube sin exponer las
// credenciales de API en el navegador. Requiere sesión válida de Supabase.
// Variables de entorno requeridas en Vercel:
//   - SUPABASE_URL
//   - SUPABASE_ANON_KEY
//   - SIIGO_USERNAME
//   - SIIGO_ACCESS_KEY
//   - SIIGO_PARTNER_ID (por defecto: GestionPctronic)
// ============================================================================

const SIIGO_BASE_URL = "https://api.siigo.com";
const TOKEN_TTL_MS = 20 * 60 * 60 * 1000; // 20 horas

let cachedToken = null;
let cachedTokenExp = 0;

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

function esFechaISO(valor) {
  return typeof valor === "string" && /^\d{4}-\d{2}-\d{2}$/.test(valor);
}

async function verificarSesionSupabase(authHeader) {
  const supabaseUrl = (process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || "").trim();
  if (!supabaseUrl || !supabaseAnonKey) {
    return { ok: false, status: 500, error: "Configuración de Supabase incompleta en el servidor." };
  }
  const match = /^Bearer\s+(.+)$/i.exec(String(authHeader || "").trim());
  const jwt = match ? match[1].trim() : "";
  if (!jwt) {
    return { ok: false, status: 401, error: "Sesión requerida para consultar Siigo." };
  }

  const resp = await fetch(`${supabaseUrl}/auth/v1/user`, {
    method: "GET",
    headers: {
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${jwt}`,
    },
  });
  if (!resp.ok) {
    return { ok: false, status: 401, error: "Sesión inválida o expirada." };
  }
  const user = await resp.json();
  if (!user || !user.id) {
    return { ok: false, status: 401, error: "Usuario no autenticado." };
  }
  return { ok: true, user };
}

async function obtenerTokenSiigo(username, accessKey, partnerId, forzarRenovacion = false) {
  if (!forzarRenovacion && cachedToken && Date.now() < cachedTokenExp) {
    return cachedToken;
  }

  const resp = await fetch(`${SIIGO_BASE_URL}/auth`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Partner-Id": partnerId,
    },
    body: JSON.stringify({ username, access_key: accessKey }),
  });

  if (!resp.ok) {
    const detalle = await resp.text().catch(() => "");
    throw new Error(`Siigo rechazó la autenticación (${resp.status})${detalle ? `: ${detalle.slice(0, 160)}` : ""}`);
  }

  const data = await resp.json();
  if (!data?.access_token) {
    throw new Error("Siigo no devolvió token de acceso.");
  }
  cachedToken = data.access_token;
  cachedTokenExp = Date.now() + TOKEN_TTL_MS;
  return cachedToken;
}

function normalizarFacturaSiigo(inv) {
  const numero =
    inv?.name ||
    (inv?.prefix && inv?.number !== undefined ? `${inv.prefix}-${inv.number}` : null) ||
    inv?.document?.name ||
    (inv?.number !== undefined ? String(inv.number) : "—");

  let clienteNombre = "";
  if (Array.isArray(inv?.customer?.name)) {
    clienteNombre = inv.customer.name.filter(Boolean).join(" ").trim();
  } else if (typeof inv?.customer?.name === "string") {
    clienteNombre = inv.customer.name.trim();
  } else if (inv?.customer?.commercial_name) {
    clienteNombre = String(inv.customer.commercial_name).trim();
  }

  const total = Number(inv?.total || 0);
  const saldo = Number(inv?.balance ?? 0);
  const pagado = Math.max(0, total - saldo);
  const anulada = Boolean(inv?.annulled);
  const vencimiento = Array.isArray(inv?.payments) && inv.payments[0]?.due_date ? String(inv.payments[0].due_date).slice(0, 10) : null;

  return {
    id: inv?.id || null,
    numero,
    fecha: inv?.date ? String(inv.date).slice(0, 10) : null,
    vencimiento,
    nit_cliente: inv?.customer?.identification ? String(inv.customer.identification).trim() : "",
    cliente_nombre: clienteNombre || null,
    total,
    saldo,
    pagado,
    anulada,
    observaciones: inv?.observations ? String(inv.observations).trim() : "",
  };
}

async function consultarFacturasSiigo({ username, accessKey, partnerId, dateStart, dateEnd }) {
  const maxPaginas = 5;
  const pageSize = 100;
  const facturasRaw = [];
  let totalResultados = null;
  let token = await obtenerTokenSiigo(username, accessKey, partnerId, false);

  for (let page = 1; page <= maxPaginas; page++) {
    const qs = new URLSearchParams({
      page: String(page),
      page_size: String(pageSize),
    });
    if (dateStart) qs.set("date_start", dateStart);
    if (dateEnd) qs.set("date_end", dateEnd);

    const url = `${SIIGO_BASE_URL}/v1/invoices?${qs.toString()}`;
    let resp = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        "Partner-Id": partnerId,
        "Content-Type": "application/json",
      },
    });

    if (resp.status === 401 && page === 1) {
      token = await obtenerTokenSiigo(username, accessKey, partnerId, true);
      resp = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          "Partner-Id": partnerId,
          "Content-Type": "application/json",
        },
      });
    }

    if (!resp.ok) {
      const detalle = await resp.text().catch(() => "");
      throw new Error(`Error consultando Siigo (${resp.status})${detalle ? `: ${detalle.slice(0, 160)}` : ""}`);
    }

    const payload = await resp.json();
    const resultados = Array.isArray(payload?.results) ? payload.results : [];
    facturasRaw.push(...resultados);

    if (typeof payload?.pagination?.total_results === "number") {
      totalResultados = payload.pagination.total_results;
    }

    if (resultados.length < pageSize || (totalResultados !== null && facturasRaw.length >= totalResultados)) {
      break;
    }
  }

  const facturas = facturasRaw.map(normalizarFacturaSiigo);
  const activas = facturas.filter((f) => !f.anulada);
  const resumen = {
    cantidad: activas.length,
    anuladas: facturas.length - activas.length,
    total_facturado: activas.reduce((acc, f) => acc + f.total, 0),
    total_recaudado: activas.reduce((acc, f) => acc + f.pagado, 0),
    total_por_cobrar: activas.reduce((acc, f) => acc + f.saldo, 0),
    truncado: totalResultados !== null && facturas.length < totalResultados,
  };

  return { facturas, resumen };
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    return json(res, 405, { error: "Método no permitido" });
  }

  try {
    const auth = await verificarSesionSupabase(req.headers?.authorization);
    if (!auth.ok) {
      return json(res, auth.status, { error: auth.error });
    }

    const username = (process.env.SIIGO_USERNAME || "").trim();
    const accessKey = (process.env.SIIGO_ACCESS_KEY || "").trim();
    const partnerId = (process.env.SIIGO_PARTNER_ID || "GestionPctronic").trim() || "GestionPctronic";

    if (!username || !accessKey) {
      return json(res, 200, {
        configured: false,
        partner_id: partnerId,
        message: "Configura SIIGO_USERNAME y SIIGO_ACCESS_KEY en Vercel → Project Settings → Environment Variables.",
      });
    }

    const url = new URL(req.url || "/api/siigo", "https://localhost");
    const hoy = new Date();
    const inicioAnio = `${hoy.getUTCFullYear()}-01-01`;
    const hoyIso = hoy.toISOString().slice(0, 10);

    const dateStartRaw = url.searchParams.get("date_start") || inicioAnio;
    const dateEndRaw = url.searchParams.get("date_end") || hoyIso;
    const dateStart = esFechaISO(dateStartRaw) ? dateStartRaw : inicioAnio;
    const dateEnd = esFechaISO(dateEndRaw) ? dateEndRaw : hoyIso;

    const { facturas, resumen } = await consultarFacturasSiigo({
      username,
      accessKey,
      partnerId,
      dateStart,
      dateEnd,
    });

    return json(res, 200, {
      configured: true,
      partner_id: partnerId,
      consultado_en: new Date().toISOString(),
      rango: { date_start: dateStart, date_end: dateEnd },
      resumen,
      facturas,
    });
  } catch (err) {
    return json(res, 502, {
      error: err?.message || "No se pudo consultar la API de Siigo.",
    });
  }
};
