document.addEventListener("DOMContentLoaded", async () => {
  const errorEl = document.getElementById("login-error");
  if (!window.PCTRONIC_IS_CONFIGURED) {
    errorEl.textContent = "⚠️ La app aún no tiene configuradas las credenciales de Supabase. Agrégalas en el panel de Vercel (Settings -> Environment Variables) o en assets/js/config.js.";
    errorEl.classList.remove("hidden");
  }

  // Si vuelve desde Google OAuth o ya tiene sesión activa, ir directo al Dashboard
  if (window.sb) {
    try {
      const { data } = await window.sb.auth.getSession();
      if (data?.session) {
        window.location.href = "dashboard.html";
        return;
      }
    } catch (e) { /* continuar en login */ }
  }

  const btnGoogle = document.getElementById("btn-login-google");
  btnGoogle?.addEventListener("click", async () => {
    if (!window.sb) return;
    errorEl.classList.add("hidden");
    btnGoogle.disabled = true;
    const textoOrig = btnGoogle.innerHTML;
    btnGoogle.textContent = "Conectando con Google Workspace...";
    try {
      const redirectTo = new URL("dashboard.html", window.location.href).href;
      const { error } = await window.sb.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo,
          queryParams: { prompt: "select_account" },
        },
      });
      if (error) throw error;
    } catch (err) {
      console.error("Error OAuth Google:", err);
      errorEl.textContent = "No se pudo iniciar sesión con Google Workspace. Verifica que el proveedor Google esté habilitado en Supabase Auth.";
      errorEl.classList.remove("hidden");
      btnGoogle.disabled = false;
      btnGoogle.innerHTML = textoOrig;
    }
  });

  document.getElementById("form-login").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;
    const btn = document.getElementById("btn-submit");
    errorEl.classList.add("hidden");
    btn.disabled = true;
    btn.textContent = "Entrando...";

    const { error } = await window.sb.auth.signInWithPassword({ email, password });

    if (error) {
      console.error("Error de inicio de sesión:", error);

      const mensaje = /failed to fetch|networkerror/i.test(error.message || "")
        ? "No se pudo conectar con el servidor. Verifica tu conexión e inténtalo de nuevo."
        : "Correo o contraseña incorrectos.";

      errorEl.textContent = mensaje;
      errorEl.classList.remove("hidden");
      btn.disabled = false;
      btn.textContent = "Entrar";
      return;
    }
    window.location.href = "dashboard.html";
  });
});
