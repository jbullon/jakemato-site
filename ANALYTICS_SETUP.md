# Analytics and search setup

This release does not enable any external tracking. The tool event adapter is present, but it only forwards an allowlisted event name when an installed Google tag exposes `window.gtag`. Pages will continue working without a tag.

## Search Console

1. Open https://search.google.com/search-console/ and add/verify the https://jakemato.com/ property (a Domain property uses DNS verification).
2. Submit https://jakemato.com/sitemap.xml from the Sitemaps section after deployment.
3. Inspect and request indexing for the homepage and the three tool URLs if useful. Submission is not a ranking or indexing guarantee.

## Analytics

1. Create a GA4 web property for https://jakemato.com/ in https://analytics.google.com/ if you do not already have one.
2. Before enabling analytics, decide on applicable privacy disclosures and consent settings. Install the official Google tag via https://developers.google.com/tag-platform/gtagjs on the pages you want to measure, honoring consent requirements. Disable enhanced measurement for site search and form interactions if it could send entered text; do not send QR destination URLs, search terms, or any private input in custom events. The existing tool event adapter takes event names only.
3. Verify the tag and data in Tag Assistant and GA4 Realtime/DebugView; mark meaningful conversions only after validation.
4. Link Search Console in GA4 if desired.

Events prepared: mtg_tool_opened, qr_tool_opened, movie_tool_opened, mtg_set_selected, mtg_product_selected, tcgplayer_link_clicked, qr_generated, qr_downloaded, movie_filter_applied, stremio_install_clicked.

Keep third-party movie data noncommercial unless appropriately licensed. If Jakemato becomes a business, assess commercial hosting requirements and data/image permissions before monetization.
