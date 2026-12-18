/* Opt-in GA4 for Jakemato's public tools. Custom events contain names only. */
(() => {
  "use strict";
  const measurementId = "G-17DW3FDVWC";
  const preferenceKey = "jakemato.analytics.v1";
  const disableKey = "ga-disable-" + measurementId;
  const allowed = new Set([
    "mtg_tool_opened", "qr_tool_opened", "movie_tool_opened", "spreadsheet_rescue_opened", "spreadsheet_fusion_opened", "spreadsheet_compare_opened", "dummy_data_opened",
    "mtg_set_selected", "mtg_product_selected", "tcgplayer_link_clicked",
    "mtg_threshold_changed", "mtg_sealed_selected", "tcgplayer_sealed_clicked",
    "cardkingdom_link_clicked", "manapool_link_clicked", "cardkingdom_sealed_clicked", "manapool_sealed_clicked",
    "qr_generated", "qr_downloaded", "movie_filter_applied", "stremio_install_clicked"
  ]);
  const pages = {
    "/": null,
    "/tools/mtg-hits/": "mtg_tool_opened",
    "/tools/qr/": "qr_tool_opened",
    "/tools/movies/": "movie_tool_opened"
  };
  const path = location.pathname.replace(/index\.html$/, "").replace(/\/?$/, "/");
  // Do not collect traffic from local tests, mirrors, or unrelated pages.
  const production = location.protocol === "https:" &&
    (location.hostname === "jakemato.com" || location.hostname === "www.jakemato.com") &&
    Object.prototype.hasOwnProperty.call(pages, path);
  const readPreference = () => {
    try { return localStorage.getItem(preferenceKey); } catch (_) { return null; }
  };
  let preference = readPreference();
  let active = false;
  let installed = false;
  window[disableKey] = true;
  let referrer = "";
  try { if (document.referrer) referrer = new URL(document.referrer).origin + "/"; } catch (_) {}
  const page = { page_location: "https://jakemato.com" + path, page_referrer: referrer, page_title: document.title };

  function enable() {
    if (!production || active || preference !== "allow") return;
    active = true;
    window[disableKey] = false;
    if (!installed) {
      installed = true;
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () { window.dataLayer.push(arguments); };
      window.gtag("consent", "default", {
        analytics_storage: "denied", ad_storage: "denied",
        ad_user_data: "denied", ad_personalization: "denied"
      });
      window.gtag("js", new Date());
      const tag = document.createElement("script");
      tag.async = true;
      tag.referrerPolicy = "no-referrer";
      tag.src = "https://www.googletagmanager.com/gtag/js?id=" + measurementId;
      document.head.append(tag);
    }
    window.gtag("consent", "update", { analytics_storage: "granted" });
    window.gtag("config", measurementId, {
      ...page, send_page_view: false, allow_google_signals: false,
      allow_ad_personalization_signals: false, restricted_data_processing: true
    });
    window.gtag("event", "page_view", { ...page, send_to: measurementId });
    if (pages[path]) window.jakematoTrack(pages[path]);
  }

  function disable() {
    active = false;
    window[disableKey] = true;
    if (installed) {
      window.gtag("consent", "update", { analytics_storage: "denied" });
      // Remove GA cookies available to this page. Past data already sent is unaffected.
      for (const name of ["_ga", "_ga_" + measurementId.slice(2)]) {
        for (const domain of ["", "; domain=jakemato.com", "; domain=" + location.hostname]) {
          document.cookie = name + "=; Max-Age=0; path=/" + domain + "; Secure; SameSite=Lax";
        }
      }
    }
  }

  window.jakematoTrack = name => {
    if (active && preference === "allow" && allowed.has(name)) {
      try { window.gtag("event", name, { ...page, send_to: measurementId }); } catch (_) {}
    }
  };
  document.addEventListener("click", event => {
    const target = event.target instanceof Element ? event.target.closest("[data-track]") : null;
    if (target) window.jakematoTrack(target.dataset.track);
  });

  const panel = document.getElementById("jm-analytics-panel");
  const settings = document.getElementById("jm-analytics-settings");
  const status = document.getElementById("jm-analytics-status");
  if (!panel || !settings || !status) return;
  function refresh() {
    status.textContent = preference === "allow" ? "Analytics allowed." :
      preference === "decline" ? "Analytics declined." : "Analytics is off until you choose.";
    settings.setAttribute("aria-expanded", String(!panel.hidden));
  }
  function choose(next) {
    preference = next;
    try { localStorage.setItem(preferenceKey, next); } catch (_) {}
    if (next === "allow") enable(); else disable();
    panel.hidden = true;
    refresh();
    settings.focus({ preventScroll: true });
  }
  settings.addEventListener("click", () => {
    panel.hidden = !panel.hidden;
    refresh();
    if (!panel.hidden) {
      panel.scrollIntoView({ block: "start", behavior: "instant" });
      panel.querySelector("button").focus({ preventScroll: true });
    }
  });
  panel.querySelector('[data-analytics-choice="allow"]').addEventListener("click", () => choose("allow"));
  panel.querySelector('[data-analytics-choice="decline"]').addEventListener("click", () => choose("decline"));
  function syncPreference() {
    preference = readPreference();
    if (preference === "allow") enable(); else disable();
    panel.hidden = preference === "allow" || preference === "decline";
    refresh();
  }
  window.addEventListener("storage", event => {
    if (event.key === preferenceKey || event.key === null) syncPreference();
  });
  window.addEventListener("pageshow", event => { if (event.persisted) syncPreference(); });
  panel.hidden = preference === "allow" || preference === "decline";
  refresh();
  if (preference === "allow") enable();
})();
