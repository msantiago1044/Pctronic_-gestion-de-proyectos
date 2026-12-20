// ============================================================================
// Vercel Serverless Function · Notificaciones por correo Google Workspace SMTP
// ----------------------------------------------------------------------------
// Envía notificaciones por correo usando Google Workspace SMTP (App Password)
// sin exponer credenciales en el navegador. Requiere sesión válida de Supabase.
//
// Variables de entorno en Vercel:
//   - SUPABASE_URL
//   - SUPABASE_ANON_KEY
//   - SMTP_HOST (por defecto: smtp.gmail.com)
//   - SMTP_PORT (por defecto: 465)
//   - SMTP_USER (correo de Google Workspace)
//   - SMTP_PASS (contraseña de aplicación / App Password)
//   - SMTP_FROM (opcional; por defecto: "Notificaciones PCtronic <SMTP_USER>")
//   - APP_BASE_URL (opcional; para enlaces absolutos en correos)
// ============================================================================

const nodemailer = require("nodemailer");

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizarRol(rolRaw) {
  if (rolRaw === "admin") return "super_usuario";
  if (rolRaw === "miembro" || !rolRaw) return "proyectos";
  return rolRaw;
}

function enmascararEmail(email) {
  const s = String(email || "").trim();
  const idx = s.indexOf("@");
  if (idx <= 1) return s ? "***" : null;
  const local = s.slice(0, idx);
  const dom = s.slice(idx);
  return `${local.slice(0, 2)}***${dom}`;
}

function leerConfigSmtp() {
  const host = (process.env.SMTP_HOST || "smtp.gmail.com").trim();
  const port = Number(process.env.SMTP_PORT || 465) || 465;
  const user = (process.env.SMTP_USER || "").trim();
  const pass = (process.env.SMTP_PASS || "").trim();
  const from = (process.env.SMTP_FROM || (user ? `Notificaciones PCtronic <${user}>` : "")).trim();
  return {
    configured: Boolean(user && pass),
    host,
    port,
    secure: port === 465,
    user,
    pass,
    from,
  };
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
    return { ok: false, status: 401, error: "Sesión requerida." };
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
  return { ok: true, user, jwt, supabaseUrl, supabaseAnonKey };
}

async function leerPerfilesSupabase({ supabaseUrl, supabaseAnonKey, jwt }) {
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  const authKey = serviceKey || jwt;
  const apiKey = serviceKey || supabaseAnonKey;
  let resp = await fetch(`${supabaseUrl}/rest/v1/profiles?select=id,nombre_completo,rol,email`, {
    method: "GET",
    headers: {
      apikey: apiKey,
      Authorization: `Bearer ${authKey}`,
    },
  });
  if (!resp.ok) {
    // Respaldo si la columna `email` aún no ha sido migrada en `profiles`
    resp = await fetch(`${supabaseUrl}/rest/v1/profiles?select=id,nombre_completo,rol`, {
      method: "GET",
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${authKey}`,
      },
    });
  }
  if (!resp.ok) return [];
  const rows = await resp.json();
  return Array.isArray(rows) ? rows : [];
}

async function resolverEmailAuthAdmin(supabaseUrl, userId) {
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!serviceKey || !userId) return null;
  try {
    const resp = await fetch(`${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
      method: "GET",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    const email = String(data?.email || "").trim();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
  } catch (e) {
    return null;
  }
}

async function leerBodyJson(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") {
    try { return JSON.parse(req.body); } catch (e) { return {}; }
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (e) {
    return {};
  }
}

function construirUrlCompleta(req, rutaRelativa) {
  if (!rutaRelativa) return null;
  if (/^https?:\/\//i.test(rutaRelativa)) return rutaRelativa;
  const baseEnv = (process.env.APP_BASE_URL || "").trim().replace(/\/+$/, "");
  const proto = req.headers["x-forwarded-proto"] || "https";
  const host = req.headers["x-forwarded-host"] || req.headers.host || "";
  const base = baseEnv || (host ? `${proto}://${host}` : "");
  if (!base) return null;
  return `${base}/${String(rutaRelativa).replace(/^\/+/, "")}`;
}

function construirHtmlCorreo({ titulo, mensaje, urlCompleta }) {
  const botonHtml = urlCompleta
    ? `<p style="margin:24px 0 8px;">
         <a href="${escapeHtml(urlCompleta)}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:8px;">
           Abrir en Pctronic →
         </a>
       </p>`
    : "";

  return `
  <div style="font-family:Arial,Helvetica,sans-serif;background:#f8fafc;padding:24px;color:#0f172a;">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      <div style="background:#0f172a;color:#ffffff;padding:16px 22px;">
        <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.06em;color:#94a3b8;">Pctronic · Gestión de Proyectos</div>
        <div style="font-size:17px;font-weight:700;margin-top:4px;">${escapeHtml(titulo)}</div>
      </div>
      <div style="padding:22px;font-size:14px;line-height:1.55;color:#334155;">
        <p style="margin:0;">${escapeHtml(mensaje || "Tienes una nueva actualización en la plataforma.")}</p>
        ${botonHtml}
      </div>
      <div style="border-top:1px solid #f1f5f9;padding:12px 22px;font-size:11px;color:#64748b;">
        Notificación automática de Pctronic Seguridad Electrónica.
      </div>
    </div>
  </div>`;
}

module.exports = async function handler(req, res) {
  const sesion = await verificarSesionSupabase(req.headers.authorization);
  if (!sesion.ok) {
    return json(res, sesion.status, { ok: false, error: sesion.error });
  }

  const smtp = leerConfigSmtp();

  if (req.method === "GET") {
    return json(res, 200, {
      ok: true,
      configured: smtp.configured,
      host: smtp.host,
      port: smtp.port,
      user: enmascararEmail(smtp.user),
      from: smtp.from || null,
    });
  }

  if (req.method !== "POST") {
    return json(res, 405, { ok: false, error: "Método no permitido." });
  }

  const body = await leerBodyJson(req);
  const action = String(body.action || "notify").trim();

  if (!smtp.configured) {
    return json(res, 200, {
      ok: action !== "test",
      configured: false,
      sent: 0,
      error: action === "test" ? "Faltan SMTP_USER y SMTP_PASS en las variables de entorno del servidor." : undefined,
    });
  }

  const transporter = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: {
      user: smtp.user,
      pass: smtp.pass,
    },
  });

  if (action === "test") {
    const perfiles = await leerPerfilesSupabase(sesion);
    const miPerfil = perfiles.find((p) => p.id === sesion.user.id);
    const miRol = normalizarRol(miPerfil?.rol);
    if (miRol !== "super_usuario") {
      return json(res, 403, { ok: false, error: "Solo el Super Usuario puede enviar correos de prueba." });
    }
    const destinatario = String(body.to || sesion.user.email || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(destinatario)) {
      return json(res, 400, { ok: false, error: "Ingresa un correo destinatario válido." });
    }
    try {
      const urlApp = construirUrlCompleta(req, "configuracion.html");
      const info = await transporter.sendMail({
        from: smtp.from,
        to: destinatario,
        subject: "[Pctronic] Prueba de notificaciones Google Workspace",
        text: `Esta es una prueba de notificación desde Pctronic.\n\n${urlApp ? `Abrir plataforma: ${urlApp}` : ""}`,
        html: construirHtmlCorreo({
          titulo: "Prueba de Correo Google Workspace",
          mensaje: "La conexión SMTP con Google Workspace funciona correctamente para enviar notificaciones automáticas de la plataforma.",
          urlCompleta: urlApp,
        }),
      });
      return json(res, 200, { ok: true, configured: true, messageId: info.messageId || null });
    } catch (err) {
      return json(res, 500, { ok: false, configured: true, error: err.message || "Error al enviar correo SMTP." });
    }
  }

  const titulo = String(body.titulo || "").trim();
  if (!titulo) {
    return json(res, 400, { ok: false, error: "El título de la notificación es obligatorio." });
  }
  const mensaje = String(body.mensaje || "").trim();
  const usuarioDestino = body.usuario_destino ? String(body.usuario_destino).trim() : null;
  const rolesDestino = Array.isArray(body.rol_destino) ? body.rol_destino.map(normalizarRol) : [];

  try {
    const perfiles = await leerPerfilesSupabase(sesion);
    const emails = new Set();

    for (const p of perfiles) {
      const email = String(p.email || "").trim();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
      if (usuarioDestino) {
        if (p.id === usuarioDestino) emails.add(email);
      } else if (rolesDestino.length) {
        const rolP = normalizarRol(p.rol);
        if (rolesDestino.includes(rolP)) emails.add(email);
      }
    }

    if (usuarioDestino && emails.size === 0) {
      const emailAdmin = await resolverEmailAuthAdmin(sesion.supabaseUrl, usuarioDestino);
      if (emailAdmin) emails.add(emailAdmin);
    }

    const listaDestinatarios = Array.from(emails);
    if (!listaDestinatarios.length) {
      return json(res, 200, {
        ok: true,
        configured: true,
        sent: 0,
        reason: "No se encontraron correos válidos para los destinatarios (verifica profiles.email en Supabase).",
      });
    }

    const urlCompleta = construirUrlCompleta(req, body.url);
    const mailOptions = {
      from: smtp.from,
      subject: `[Pctronic] ${titulo}`,
      text: `${titulo}\n\n${mensaje}${urlCompleta ? `\n\nAbrir: ${urlCompleta}` : ""}`,
      html: construirHtmlCorreo({ titulo, mensaje, urlCompleta }),
    };
    if (listaDestinatarios.length === 1) {
      mailOptions.to = listaDestinatarios[0];
    } else {
      mailOptions.to = smtp.from;
      mailOptions.bcc = listaDestinatarios;
    }
    const info = await transporter.sendMail(mailOptions);

    return json(res, 200, {
      ok: true,
      configured: true,
      sent: listaDestinatarios.length,
      messageId: info.messageId || null,
    });
  } catch (err) {
    return json(res, 500, { ok: false, configured: true, error: err.message || "Error enviando notificación por correo." });
  }
};
