#!/usr/bin/env python3
"""Static, crawlable set landing pages from the verified MTG Pack Hits catalog."""
import collections
import html
import json
import math
import pathlib
import re
import unicodedata
import xml.etree.ElementTree as ET

ROOT = pathlib.Path(__file__).resolve().parents[1]
TOOL_PATH = "/tools/mtg-hits/"
SET_PATH = TOOL_PATH + "sets/"
ORIGIN = "https://jakemato.com"
NS = "http://www.sitemaps.org/schemas/sitemap/0.9"


def esc(value):
    return html.escape(str(value), quote=True)


def slug(name):
    ascii_name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", ascii_name).strip("-")


def replace_once(source, old, new):
    if source.count(old) != 1:
        raise ValueError("Expected one set-page template marker: " + old)
    return source.replace(old, new, 1)


def atomic_write(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(content, encoding="utf-8")
    temp.replace(path)


def price_label(hit):
    value = hit.get("price")
    if isinstance(value, (int, float)) and math.isfinite(value) and value > 0:
        return f"${value:,.2f}"
    return "No verified price"


def card_label(hit):
    finish = {"foil": "Foil", "nonfoil": "Nonfoil", "etched": "Foil-etched"}.get(hit.get("finish"), "Finish not reported")
    return f'{esc(hit["name"])} ({esc(hit.get("set", ""))} #{esc(hit.get("number", ""))}, {esc(finish)})'


def set_snapshot(products, shard, generated_at):
    """Visible and useful even without JavaScript; prices are dated estimates."""
    date = esc(generated_at[:10])
    sections = [f'<section class="notes" id="set-overview"><h2>Top valued cards by booster</h2>'
                f'<p>Price snapshot: {date} UTC. USD estimates from MTGJSON’s TCGplayer daily price feed. '
                'Only verified printings from the selected booster sheets are included; values are not pull probabilities.</p>']
    for product in products:
        hits = shard[product["id"]]
        sections += [f'<h3>{esc(product["name"])}</h3>']
        if product.get("unresolved"):
            sections.append('<p>Some printing references could not be verified; this list may be incomplete.</p>')
        headliners = product.get("headliners") or []
        if headliners:
            sections.append('<p><strong>Documented ultra-rare chase cards</strong> (shown even without a market price):</p><ul>')
            sections += [f'<li>{card_label(hit)} — {price_label(hit)}</li>' for hit in headliners]
            sections.append('</ul>')
        priced = sorted((hit for hit in hits if isinstance(hit.get("price"), (int, float)) and
                         math.isfinite(hit["price"]) and hit["price"] > 0),
                        key=lambda hit: (-hit["price"], hit["name"], str(hit.get("number", ""))))
        if priced:
            sections.append('<ul>')
            sections += [f'<li>{card_label(hit)} — {price_label(hit)}</li>' for hit in priced[:5]]
            sections.append('</ul>')
        else:
            sections.append('<p>No reported card prices for this product.</p>')
    sections.append('</section>')
    return "\n".join(sections)


def set_page(template, name, code, page_slug, products, shard, generated_at):
    title = f"{name} MTG Pack Hits — Most Valuable Cards | Jakemato"
    types = ", ".join(dict.fromkeys(p["name"] for p in products))
    desc = f"Explore {name} Magic: The Gathering pack hits. Compare exact card printings, chase cards and reported retail prices for {types}."
    canonical = ORIGIN + SET_PATH + page_slug + "/"
    s = template
    old_title = "MTG Pack Hits — Valuable Magic Booster Cards by Set | Jakemato"
    old_desc = "Find Magic cards matching your price threshold in specific Play Boosters, Collector Boosters, and Secret Lair drops by exact printing, finish, and estimated price."
    s = replace_once(s, f"<title>{old_title}</title>", f"<title>{esc(title)}</title>")
    s = replace_once(s, f'property="og:title" content="{old_title}"', f'property="og:title" content="{esc(title)}"')
    s = replace_once(s, f'name="description" content="{old_desc}"', f'name="description" content="{esc(desc)}"')
    s = replace_once(s, f'property="og:description" content="{old_desc}"', f'property="og:description" content="{esc(desc)}"')
    s = replace_once(s, f'rel="canonical" href="{ORIGIN}{TOOL_PATH}"', f'rel="canonical" href="{canonical}"')
    s = replace_once(s, f'property="og:url" content="{ORIGIN}{TOOL_PATH}"', f'property="og:url" content="{canonical}"')
    s = replace_once(s, '<h1>MTG Pack Hits.</h1>', f'<h1>{esc(name)} Pack Hits.</h1>')
    s = replace_once(s, '<p class="intro">Pick a real booster product or a Secret Lair drop. See the exact card printings and finishes that meet your chosen minimum price, compare retailer quotes, and find the exact product.</p>',
                     f'<p class="intro">Discover valuable {esc(name)} card printings, select a verified booster and price threshold, then compare retailer quotes and sealed pack or box prices.</p>')
    s = replace_once(s, '<select id="setSelect" disabled><option>Loading sets…</option></select>',
                     f'<select id="setSelect" data-initial-set="{esc(code)}" disabled><option value="{esc(code)}">{esc(name)}</option></select>')
    s = replace_once(s, '<a class="back-link" href="/">← Back to Jakemato</a>',
                     f'<a class="back-link" href="{TOOL_PATH}">← All MTG Pack Hits</a>')
    s = replace_once(s, '<!-- GENERATED_SET_OVERVIEW -->', set_snapshot(products, shard, generated_at))
    return s


def directory_page(template, pages):
    """Use the same head/style/analytics consent as the existing tool, not its dynamic filters."""
    title = "MTG Pack Hits by Set — Browse Magic Booster Chase Cards | Jakemato"
    desc = "Browse Magic: The Gathering booster pack hits by set, including card prices, verified treatments and sealed products."
    old_title = "MTG Pack Hits — Valuable Magic Booster Cards by Set | Jakemato"
    old_desc = "Find Magic cards matching your price threshold in specific Play Boosters, Collector Boosters, and Secret Lair drops by exact printing, finish, and estimated price."
    s = replace_once(template, f"<title>{old_title}</title>", f"<title>{title}</title>")
    s = replace_once(s, f'property="og:title" content="{old_title}"', f'property="og:title" content="{title}"')
    s = replace_once(s, f'name="description" content="{old_desc}"', f'name="description" content="{desc}"')
    s = replace_once(s, f'property="og:description" content="{old_desc}"', f'property="og:description" content="{desc}"')
    s = replace_once(s, f'rel="canonical" href="{ORIGIN}{TOOL_PATH}"', f'rel="canonical" href="{ORIGIN}{SET_PATH}"')
    s = replace_once(s, f'property="og:url" content="{ORIGIN}{TOOL_PATH}"', f'property="og:url" content="{ORIGIN}{SET_PATH}"')
    items = "\n".join(f'<li><a href="{SET_PATH}{page_slug}/">{esc(name)}</a> — {esc(types)}</li>'
                      for name, page_slug, types in pages)
    start = s.index('    <header>')
    end = s.index('    <footer>')
    s = s[:start] + f'''    <header><p class="eyebrow">MTG Pack Hits · by Jakemato</p>
      <h1>Browse Magic sets.</h1>
      <p class="intro">Choose a set to explore its verified booster products, most valuable printings and available price comparisons.</p>
    </header>
    <section class="notes"><h2>Sets</h2><ul class="set-directory">{items}</ul>
      <p><a href="{TOOL_PATH}?set=SLD">Search Secret Lair drops</a> in the main tool.</p>
      <p><a href="{TOOL_PATH}">Open the complete Pack Hits tool</a></p>
    </section>
''' + s[end:]
    return replace_once(s, '  <script src="/tools/mtg-hits/pack-hits.js?v=4"></script>\n', '')


def updated_sitemap(path, urls):
    ET.register_namespace("", NS)
    tree = ET.parse(path)
    root = tree.getroot()
    if root.tag != f"{{{NS}}}urlset":
        raise ValueError("Expected existing sitemap URL list")
    for entry in list(root):
        loc = entry.find(f"{{{NS}}}loc")
        if loc is not None and (loc.text or "").startswith(ORIGIN + SET_PATH):
            root.remove(entry)
    for url in urls:
        entry = ET.SubElement(root, f"{{{NS}}}url")
        ET.SubElement(entry, f"{{{NS}}}loc").text = url
    ET.indent(tree, space="  ")
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(root, encoding="unicode") + "\n"


def generate(root=ROOT):
    tool = root / "tools/mtg-hits"
    data = tool / "data"
    template = (tool / "index.html").read_text(encoding="utf-8")
    catalog = json.loads((data / "hits.json").read_text(encoding="utf-8"))
    grouped = collections.defaultdict(list)
    for product in catalog["products"]:
        if product["set"] != "SLD":
            grouped[product["set"]].append(product)
    if not grouped:
        raise ValueError("No set pages to publish")
    names = {code: products[0]["setName"] for code, products in grouped.items()}
    counts = collections.Counter(slug(name) for name in names.values())
    rendered = {}
    directory = []
    for code in sorted(grouped, key=lambda c: names[c].casefold()):
        if not re.fullmatch(r"[A-Z0-9]+", code):
            raise ValueError("Unsafe set code")
        name = names[code]
        page_slug = slug(name)
        if not page_slug or counts[page_slug] > 1:
            page_slug = (page_slug or "set") + "-" + code.lower()
        # Prevent colliding paths, even when disambiguating duplicate names.
        if page_slug in rendered:
            raise ValueError("Duplicate set page slug: " + page_slug)
        shard = json.loads((data / "sets" / f"{code}.json").read_text(encoding="utf-8"))
        if shard["generatedAt"] != catalog["generatedAt"]:
            raise ValueError("Set and index generations differ: " + code)
        products = grouped[code]
        rendered[page_slug] = set_page(template, name, code, page_slug, products,
                                      shard["hits"], catalog["generatedAt"])
        directory.append((name, page_slug, ", ".join(dict.fromkeys(p["name"] for p in products))))
    urls = [ORIGIN + SET_PATH] + [ORIGIN + SET_PATH + page_slug + "/" for _, page_slug, _ in directory]
    directory_html = directory_page(template, directory)
    sitemap = updated_sitemap(root / "sitemap.xml", urls)
    # Validate everything before replacing any output.
    output = tool / "sets"
    for page_slug, content in rendered.items():
        atomic_write(output / page_slug / "index.html", content)
    atomic_write(output / "index.html", directory_html)
    atomic_write(root / "sitemap.xml", sitemap)
    # This directory is generated-only. Remove stale generated HTML, not arbitrary files.
    for path in output.glob("*/index.html"):
        if path.parent.name not in rendered:
            path.unlink()
            if not any(path.parent.iterdir()):
                path.parent.rmdir()
    print(f"Generated {len(rendered)} indexed set pages and the set directory", flush=True)


if __name__ == "__main__":
    generate()
