(() => {
  "use strict";

  const THEME_KEY = "ruangkuliah-theme-v1";
  const root = document.documentElement;
  const setTheme = theme => {
    root.dataset.theme = theme;
    document.querySelectorAll("[data-theme-toggle]").forEach(button => {
      button.textContent = theme === "dark" ? "☀" : "☾";
      button.title = theme === "dark" ? "Aktifkan tema terang" : "Aktifkan tema gelap";
    });
  };

  setTheme(localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light");
  document.addEventListener("click", event => {
    const button = event.target.closest("[data-theme-toggle]");
    if (!button) return;
    const theme = root.dataset.theme === "dark" ? "light" : "dark";
    localStorage.setItem(THEME_KEY, theme);
    setTheme(theme);
  });

  document.addEventListener("click", event => {
    const link = event.target.closest("[data-page-transition]");
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    event.preventDefault();
    if (document.body.classList.contains("route-leaving")) return;
    document.body.classList.add("route-leaving");
    window.setTimeout(() => window.location.assign(link.href), 360);
  });
})();
