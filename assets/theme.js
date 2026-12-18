/* Remember a display preference locally; never send it to analytics. */
(() => {
  "use strict";
  const key = "jakemato-theme";
  const root = document.documentElement;
  const normalize = value => value === "dark" ? "dark" : "light";
  let mode = "light";
  try { mode = normalize(localStorage.getItem(key)); } catch (_) {}
  const updateButtons = () => {
    for (const button of document.querySelectorAll("[data-jm-theme-toggle]")) {
      button.textContent = mode === "dark" ? "Light mode" : "Dark mode";
    }
  };
  const apply = (value, remember = false) => {
    mode = normalize(value);
    root.dataset.theme = mode;
    if (remember) {
      try { localStorage.setItem(key, mode); } catch (_) {}
    }
    updateButtons();
  };
  root.dataset.theme = mode;
  const init = () => {
    updateButtons();
    for (const button of document.querySelectorAll("[data-jm-theme-toggle]")) {
      button.addEventListener("click", () => apply(mode === "dark" ? "light" : "dark", true));
      button.hidden = false;
    }
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, {once:true});
  else init();
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) apply(event.newValue);
  });
})();
