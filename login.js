(() => {
  "use strict";

  const form = document.getElementById("login-form");
  const errorBox = document.getElementById("login-error");
  const submitButton = document.getElementById("login-submit");
  let csrfToken = "";

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  async function request(url, options = {}) {
    const response = await fetch(url, {
      credentials: "same-origin",
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(options.method && options.method !== "GET" && csrfToken ? { "X-CSRF-Token": csrfToken } : {}),
        ...(options.headers || {})
      }
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Permintaan gagal.");
    return result;
  }

  async function initialize() {
    const queryError = new URLSearchParams(window.location.search).get("error");
    if (queryError === "backend") showError("Backend belum siap. Jalankan server Node.js dan coba kembali.");
    if (queryError === "profile") showError("Akun belum terhubung ke data mahasiswa. Hubungi administrator.");
    try {
      const session = await request("/api/session");
      csrfToken = session.csrfToken;
      if (session.user) window.location.replace("/portal");
      else {
        submitButton.disabled = false;
        submitButton.innerHTML = '<span>Masuk ke portal</span><span aria-hidden="true">→</span>';
      }
    } catch (error) {
      showError("Server belum dapat dihubungi. Pastikan backend Node.js sedang berjalan.");
      console.error("Gagal memeriksa sesi login.", error);
    }
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    errorBox.hidden = true;
    submitButton.disabled = true;
    submitButton.setAttribute("aria-busy", "true");
    submitButton.innerHTML = '<span class="auth-submit-progress"><i class="spinner" aria-hidden="true"></i> Memeriksa akun…</span>';
    try {
      const values = Object.fromEntries(new FormData(form).entries());
      await request("/api/login", {
        method: "POST",
        body: JSON.stringify({ username: String(values.username).trim(), password: values.password })
      });
      document.body.classList.add("route-leaving");
      window.setTimeout(() => window.location.assign("/portal"), 320);
    } catch (error) {
      showError(error.message);
      submitButton.disabled = false;
      submitButton.removeAttribute("aria-busy");
      submitButton.innerHTML = '<span>Masuk ke portal</span><span aria-hidden="true">→</span>';
    }
  });

  initialize();
})();
