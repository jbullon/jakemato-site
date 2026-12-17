# Analytics and search setup

GA4 property: Jakemato, measurement ID `G-17DW3FDVWC`. The public homepage and three tools use `/assets/tool-events.js` with explicit browser-local opt-in (basic consent mode), no advertising consent, no Google Signals or personalized ads. Declining prevents the GA tag from loading; the tools remain functional. Plant project, playtest, and privacy pages are not tracked.

## GA4 owner checklist

1. In Analytics > Admin > Data streams > Jakemato, turn **Enhanced measurement OFF**. The custom integration sends a controlled page view and allowlisted events; automatic form, search, history, or outbound-click collection is not needed. Do not add a second tag or enable user-provided data collection. Keep Google Signals and ads personalization disabled in the property. Review property data retention and Google data sharing settings for your needs.
2. Open https://jakemato.com/ in a fresh browser session. Confirm nothing is recorded until allowing analytics; click Allow analytics, visit a tool and exercise it. In GA4 Realtime look for page_view and the relevant tool events (Tag Assistant can help diagnose; standard reports take longer).
3. After validation, mark meaningful key events only if useful (e.g. QR download or TCGplayer click). Tool opened events represent the tool page being viewed, including direct arrivals; all interaction events have no custom user-input parameters.
4. Use Analytics settings to revoke consent; verify no fresh collection. Declining cannot delete historical GA data. Analytics totals cover consenting users and will undercount total traffic.
5. Review the site privacy disclosure before further commercial analytics or ads and assess any applicable privacy obligations.

Events: mtg_tool_opened, qr_tool_opened, movie_tool_opened, mtg_set_selected, mtg_product_selected, mtg_threshold_changed, mtg_sealed_selected, tcgplayer_link_clicked, tcgplayer_sealed_clicked, cardkingdom_link_clicked, cardkingdom_sealed_clicked, manapool_link_clicked, manapool_sealed_clicked, qr_generated, qr_downloaded, movie_filter_applied, stremio_install_clicked.

## Search Console

1. Open https://search.google.com/search-console/ and add/verify the https://jakemato.com/ property (a Domain property uses DNS verification).
2. Submit https://jakemato.com/sitemap.xml from the Sitemaps section after deployment.
3. Inspect and request indexing for the homepage and the three tool URLs if useful. Submission is not a ranking or indexing guarantee.
4. Link Search Console in GA4 if desired.

Keep third-party movie data noncommercial unless appropriately licensed. Assess commercial hosting requirements and data/image permissions before monetization.
