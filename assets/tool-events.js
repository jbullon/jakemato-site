/* Optional measurement hooks. No analytics tag, cookies, storage, or network requests
   are created here. Events remain inactive until an owner installs a Google tag
   with appropriate privacy and consent settings. Never pass user input, QR URLs,
   entered search text, or identifiers to this adapter. */
(() => {
  "use strict";
  const allowed = new Set([
    "mtg_tool_opened", "qr_tool_opened", "movie_tool_opened",
    "mtg_set_selected", "mtg_product_selected", "tcgplayer_link_clicked",
    "qr_generated", "qr_downloaded", "movie_filter_applied", "stremio_install_clicked"
  ]);
  window.jakematoTrack = name => {
    if (allowed.has(name) && typeof window.gtag === "function") {
      try { window.gtag("event", name); } catch (_) { /* Measurement must not break a tool. */ }
    }
  };
  document.addEventListener("click", event => {
    const target = event.target instanceof Element ? event.target.closest("[data-track]") : null;
    if (target) window.jakematoTrack(target.dataset.track);
  });
})();
