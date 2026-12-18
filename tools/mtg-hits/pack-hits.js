"use strict";

const el = id => document.getElementById(id);
const setSelect = el("setSelect"), productSelect = el("productSelect"), dropSearch = el("dropSearch");
const minimum = el("minimumPrice"), thresholdHint = el("thresholdHint"), updated = el("updated");
const statusBox = el("status"), results = el("results"), title = el("resultsTitle"), count = el("resultsCount");
const grid = el("hitsGrid"), more = el("showMore"), purchasePanel = el("purchasePanel");
const sealedSelect = el("sealedSelect"), sealedDetails = el("sealedDetails"), sealedRetailers = el("sealedRetailers");
const dropNote = el("dropNote") || document.createElement("p");
const headlinerSection = el("headliners"), headlinerGrid = el("headlinerGrid"), sealedReference = el("sealedReference");
let products = [], catalog = null, setHits = null, selectedVersion = 0, filtered = [], shown = 0;
const PAGE_SIZE = 40;
const DATA_ROOT = "/tools/mtg-hits/data/";
const cachedSets = new Map();
const vendors = {tcgplayer: "TCGplayer", cardkingdom: "Card Kingdom", manapool: "Mana Pool"};
const money = amount => "$" + Number(amount).toFixed(2);
const track = name => window.jakematoTrack?.(name);

function node(tag, text, cls) {
  const item = document.createElement(tag);
  if (text != null) item.textContent = text;
  if (cls) item.className = cls;
  return item;
}
function option(value, label) {
  const entry = node("option", label);
  entry.value = value;
  return entry;
}
function setStatus(message, isError = false) {
  statusBox.hidden = false;
  statusBox.textContent = message;
  statusBox.classList.toggle("error", isError);
}
function getProduct() {
  return products.find(item => item.id === productSelect.value && item.set === setSelect.value);
}
function isLegacy() {
  return catalog?.schemaVersion !== 2;
}
function threshold() {
  if (!catalog) return 20;
  const value = minimum.valueAsNumber;
  return Number.isFinite(value) && value >= Number(minimum.min) ? value : null;
}
function safeUrl(value) {
  try {
    const u = new URL(value);
    if (u.protocol === "https:" &&
        ["tcgplayer.com", "www.tcgplayer.com", "cardkingdom.com", "www.cardkingdom.com",
         "manapool.com", "www.manapool.com", "mtgjson.com", "www.mtgjson.com"].includes(u.hostname)) return u.href;
  } catch (_) {}
  return null;
}
function retailerRows(target, quotes, sealed = false) {
  target.replaceChildren();
  for (const [key, label] of Object.entries(vendors)) {
    const quote = quotes?.[key];
    if (!sealed && !quote) continue;
    const row = node("div", null, "retailer-row");
    const info = node("div");
    info.append(node("strong", label));
    const url = safeUrl(quote?.url);
    const listing = sealed && quote?.kind === "lowest_listing";
    const age = listing ? Date.now() - Date.parse(quote.asOf) : 0;
    const fresh = !listing || (Number.isFinite(age) && age >= -300000 && age <= 172800000);
    const priced = fresh && Number.isFinite(quote?.price) && quote.price > 0;
    const price = priced ? money(quote.price) : sealed && url ? "Price not in current feed" : "No verified price";
    info.append(node("small", price + (priced && listing ? " · Lowest listing" : "") +
      (priced && quote?.date ? " · " + quote.date : "")));
    row.append(info);
    if (url) {
      const a = node("a", (quote.search ? "Find on " : "View on ") + label + " ↗");
      a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer";
      a.dataset.track = key + (sealed ? "_sealed_clicked" : "_link_clicked");
      row.append(a);
    } else if (sealed) {
      row.append(node("small", "No product link"));
    }
    target.append(row);
  }
}
function renderSealedReference(quote) {
  sealedReference.replaceChildren();
  if (!Number.isFinite(quote?.price) || quote.price <= 0) {
    sealedReference.hidden = true;
    return;
  }
  sealedReference.hidden = false;
  const age = (Date.now() - Date.parse(quote.date + "T00:00:00Z")) / 86400000;
  const stale = quote.cached || age >= 2;
  sealedReference.append(node("strong", money(quote.price) + (stale ? " · Last reported US store price" : " · Lowest reported US store price")));
  if (stale) sealedReference.append(node("strong", "Cached or older quote — confirm current price and stock with a retailer.", "subtle"));
  sealedReference.append(node("small", quote.date + " · " + quote.stores + " stores reporting stock · before shipping or tax"));
  let destination;
  try {
    const candidate = new URL(quote.url);
    if (candidate.protocol === "https:" && candidate.hostname === "tcgprices.app") destination = candidate.href;
  } catch (_) {}
  const a = node("a", "TCG Prices — compare stores ↗");
  a.href = destination || "https://tcgprices.app/data"; a.target = "_blank"; a.rel = "noopener noreferrer";
  sealedReference.append(a);
}
function renderSealed() {
  const selected = getProduct()?.sealedOffers?.find(o => String(o.id) === sealedSelect.value);
  if (!selected) { purchasePanel.hidden = true; return; }
  purchasePanel.hidden = false;
  sealedDetails.textContent = selected.packCount ? selected.packCount + " packs in this box." :
    selected.kind === "pack" ? "One booster pack." : selected.kind === "drop" ? "One Secret Lair drop." : "Sealed booster box.";
  renderSealedReference(selected.referenceQuote);
  retailerRows(sealedRetailers, selected.retailers, true);
}
function populateSealed(product) {
  const previous = sealedSelect.value;
  sealedSelect.replaceChildren();
  const offers = product?.sealedOffers || [];
  for (const item of offers) {
    sealedSelect.append(option(String(item.id), item.name));
  }
  if (offers.some(o => String(o.id) === previous)) sealedSelect.value = previous;
  sealedSelect.disabled = !offers.length;
  renderSealed();
}
function renderHit(hit) {
  const article = node("article", null, "hit");
  if (hit.image && hit.image.startsWith("https://cards.scryfall.io/")) {
    const img = node("img");
    img.src = hit.image;
    img.alt = hit.name + " (" + hit.set + " #" + hit.number + ", " + hit.finish + ")";
    img.loading = "lazy"; img.decoding = "async";
    article.append(img);
  } else {
    article.append(node("div", "No image available", "image-placeholder"));
  }
  const main = node("div", null, "hit-main");
  main.append(node("h3", hit.name, "hit-name"));
  const priced = Number.isFinite(hit.price) && hit.price > 0;
  if (priced) {
    main.append(node("div", money(hit.price), "hit-price"));
    main.append(node("small", "TCGplayer estimate", "subtle"));
  } else {
    main.append(node("strong", "No verified market price", "subtle"));
  }
  main.append(node("p", hit.set + " #" + hit.number, "hit-meta"));
  main.append(node("span", hit.finish === "nonfoil" ? "Nonfoil" :
    hit.finish === "etched" ? "Foil-etched" : "Foil", "pill"));
  if (hit.treatment) main.append(node("span", hit.treatment, "pill chase-pill"));
  const comparison = node("div", null, "retailer-list");
  retailerRows(comparison, hit.retailers || {tcgplayer: {url: hit.tcgplayer, price: hit.price}});
  main.append(comparison);
  article.append(main);
  return article;
}
function appendPage() {
  const part = document.createDocumentFragment();
  const end = Math.min(shown + PAGE_SIZE, filtered.length);
  for (; shown < end; shown++) part.append(renderHit(filtered[shown]));
  grid.append(part);
  const fixed = getProduct()?.type === "secret-lair";
  count.textContent = fixed ? filtered.length + " listed printings · " +
    filtered.filter(h => Number.isFinite(h.price)).length + " priced · showing " + shown :
    filtered.length + " priced " + (filtered.length === 1 ? "printing" : "printings") + " · showing " + shown;
  more.hidden = shown >= filtered.length;
  if (!more.hidden) more.textContent = "Show " + Math.min(PAGE_SIZE, filtered.length - shown) + " more cards";
}
function renderHeadliners(product) {
  const cards = product?.headliners || [];
  headlinerSection.hidden = !cards.length;
  headlinerGrid.replaceChildren();
  for (const hit of cards) headlinerGrid.append(renderHit(hit));
}
function showProduct({updateSealed = true} = {}) {
  const product = getProduct();
  grid.replaceChildren(); more.hidden = true;
  results.hidden = !product;
  if (updateSealed) { populateSealed(product); renderHeadliners(product); }
  dropNote.hidden = true;
  if (!product) { setStatus("No verified products match this selection."); return; }
  title.textContent = product.setName + " — " + product.name;
  const hits = isLegacy() ? product.hits : setHits?.[product.id];
  if (!Array.isArray(hits)) { setStatus("Product prices are temporarily unavailable.", true); count.textContent = ""; return; }
  const fixed = product.type === "secret-lair";
  minimum.disabled = fixed;
  thresholdHint.textContent = fixed ? "Fixed drop: all identified contents are shown."
    : isLegacy() ? "Older catalog: lower-priced cards appear after the next refresh." : "Based on TCGplayer price.";
  if (fixed) {
    dropNote.hidden = false;
    dropNote.replaceChildren(node("span", (product.contentsNote || "Source-listed contents may be incomplete.") +
      (product.sealedOffers?.length ? "" : " No verified sealed retail product link is available.")));
    try {
      const source = new URL(product.contentsSource);
      if (source.protocol === "https:" && ["magic.wizards.com", "secretlair.wizards.com"].includes(source.hostname)) {
        const a = node("a", " Publisher's contents listing ↗");
        a.href = source.href; a.target = "_blank"; a.rel = "noopener noreferrer";
        dropNote.append(a);
      }
    } catch (_) {}
  }
  const cutoff = fixed ? 0 : threshold();
  if (cutoff === null) { setStatus("Enter a valid minimum of " + money(Number(minimum.min)) + " or more."); count.textContent = ""; return; }
  filtered = fixed ? hits.slice() : hits.filter(hit => Number.isFinite(hit.price) && hit.price >= cutoff);
  shown = 0;
  if (product.unresolved > 0) {
    setStatus("Some card/finish references could not be verified (" + product.unresolved +
      "). Results may be incomplete." + (filtered.length ? "" : " No reported prices meet this threshold."));
  } else if (!filtered.length) {
    setStatus(fixed ? "No identified contents are available yet." : "No priced printings meet the " + money(cutoff) + " minimum today.");
  } else statusBox.hidden = true;
  appendPage();
}
function populateProducts(preferPlay = false) {
  const code = setSelect.value;
  const query = code === "SLD" ? dropSearch.value.trim().toLowerCase() : "";
  const subset = products.filter(p => p.set === code && p.name.toLowerCase().includes(query));
  const current = productSelect.value;
  productSelect.replaceChildren();
  for (const product of subset) productSelect.append(option(product.id, product.name));
  productSelect.disabled = !subset.length;
  if (subset.some(p => p.id === current)) productSelect.value = current;
  else if (preferPlay) {
    const play = subset.find(p => p.type === "play");
    if (play) productSelect.value = play.id;
  }
  showProduct();
}
async function fetchSet(code) {
  if (!/^[A-Z0-9]+$/.test(code)) throw new Error("Invalid set code");
  if (!cachedSets.has(code)) {
    cachedSets.set(code, (async () => {
      const response = await fetch(DATA_ROOT + "sets/" + code + ".json?v=" +
        encodeURIComponent(catalog.generatedAt), {cache: "no-cache"});
      if (!response.ok) throw new Error("Set price data could not be loaded");
      const data = await response.json();
      if (data.generatedAt !== catalog.generatedAt || !data.hits) {
        throw new Error("The catalog was just refreshed; reload the page");
      }
      return data.hits;
    })());
  }
  try { return await cachedSets.get(code); }
  catch (err) { cachedSets.delete(code); throw err; }
}
async function updateSet() {
  const version = ++selectedVersion, code = setSelect.value;
  el("searchRow").style.display = code === "SLD" ? "block" : "none";
  dropSearch.value = ""; dropSearch.disabled = true; productSelect.disabled = true;
  productSelect.replaceChildren(option("", "Loading products…"));
  results.hidden = true; purchasePanel.hidden = true; headlinerSection.hidden = true; dropNote.hidden = true;
  setStatus("Loading verified pack data…");
  try {
    const hits = isLegacy() ? null : await fetchSet(code);
    if (version !== selectedVersion) return;
    setHits = hits; dropSearch.disabled = false;
    populateProducts(true);
  } catch (err) {
    if (version === selectedVersion) setStatus(err.message + ". Please refresh and try again.", true);
  }
}
async function load() {
  try {
    const response = await fetch(DATA_ROOT + "hits.json", {cache: "no-cache"});
    if (!response.ok) throw new Error("The daily catalog has not been published yet");
    catalog = await response.json();
    if (!Array.isArray(catalog.products) || !catalog.products.length) throw new Error("No verified products are available");
    products = catalog.products;
    const sets = new Map(products.map(product => [product.set, product.setName]));
    const pageSet = setSelect.dataset.initialSet;
    const fixedSet = pageSet && sets.has(pageSet) ? pageSet : null;
    const requestedSet = new URL(window.location?.href || "https://jakemato.com/tools/mtg-hits/").searchParams.get("set");
    setSelect.replaceChildren();
    for (const [code, name] of [...sets].sort((a,b) => a[0] === "MH3" ? -1 : b[0] === "MH3" ? 1 :
      a[0] === "SLD" ? 1 : b[0] === "SLD" ? -1 : a[1].localeCompare(b[1]))) {
      if (!fixedSet || code === fixedSet) setSelect.append(option(code, name));
    }
    setSelect.disabled = Boolean(fixedSet);
    minimum.disabled = false;
    minimum.min = isLegacy() ? String(catalog.minimumPriceExclusive || 20) : "0";
    if (isLegacy()) thresholdHint.textContent = "Older catalog: lower-priced cards appear after the next refresh.";
    setSelect.value = fixedSet || (sets.has(requestedSet) ? requestedSet : sets.has("MH3") ? "MH3" : setSelect.options[0].value);
    const lastRefresh = new Date(catalog.generatedAt);
    const overdue = Date.now() - lastRefresh.getTime() > 48 * 3600000;
    updated.textContent = "Data refreshed " + lastRefresh.toLocaleString() + " · USD estimates" +
      (overdue ? " · Update overdue — prices may be stale." : "");
    await updateSet();
  } catch (error) {
    setStatus("Could not load pack data: " + error.message + ". Please try again later.", true);
    updated.textContent = "Data currently unavailable.";
  }
}
setSelect.addEventListener("change", () => {track("mtg_set_selected"); updateSet();});
productSelect.addEventListener("change", () => {track("mtg_product_selected"); showProduct();});
dropSearch.addEventListener("input", () => populateProducts());
minimum.addEventListener("change", () => {track("mtg_threshold_changed"); showProduct({updateSealed:false});});
sealedSelect.addEventListener("change", () => {track("mtg_sealed_selected"); renderSealed();});
more.addEventListener("click", appendPage);
load();
