#!/usr/bin/env python3
"""Build product-accurate, daily MTG priced hits for Jakemato.

MTGJSON identifies the *actual product sheets*, including cross-set cards and
foil/nonfoil slots. MTGJSON supplies daily TCGplayer prices and print-specific
purchase links; Scryfall printing IDs identify the correct card images. No card is included simply because it shares a set name.
"""
from concurrent.futures import ThreadPoolExecutor
import csv
import datetime as dt
import io
import gzip
import json
import math
import os
import re
import unicodedata
import urllib.parse
import pathlib
import time
import urllib.error
import urllib.request

BASE = "https://mtgjson.com/api/v5"
ROOT = pathlib.Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "tools/mtg-hits/data/hits.json"
MIN_PRICE = 0.0
USER_AGENT = "JakematoMTGHits/1.0 (https://jakemato.com)"
PACK_TYPES = {"PLAY": "Play Booster", "COLLECTOR": "Collector Booster",
              "DRAFT": "Draft Booster", "SET": "Set Booster",
              "DEFAULT": "Booster", "JUMPSTART": "Jumpstart Booster", "THEME": "Theme Booster",
              "EPILOGUE": "Epilogue Booster", "BEYOND": "Beyond Booster"}
TYPES = {"expansion", "core", "masters", "draft_innovation", "remastered",
         "funny", "premium_deck"}
# Always retain the originally requested set.
ALWAYS_INCLUDE = {"MH3"}
# Exceptional inserts whose pack eligibility is explicitly confirmed by Wizards,
# even if they are omitted from the booster sheets or have no market price.
TRK_SIGNED_SOURCE = "https://magic.wizards.com/en/news/feature/collecting-star-trek"
TRK_SIGNED = {
    "1701": "Captain James T. Kirk",
    "1701D": "Captain Jean-Luc Picard",
    "1702": "Mr. Spock, Science Officer",
    "1703": "Lieutenant Commander Data",
    "1704": "Captain Kathryn Janeway",
    "1705": "Seven of Nine, Unassimilated",
    "1706": "Lt. Cmdr. Geordi La Forge",
}
SEALED_REFERENCE_URL = "https://tcgprices.app/data/sealed-prices.csv"
SEALED_REFERENCE_CREDIT = "https://tcgprices.app/data"
MANA_SEALED_URL = "https://manapool.com/api/v1/prices/sealed"



def request_json(url, payload=None):
    body = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    if body is not None:
        headers["Content-Type"] = "application/json"
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(
                url, data=body, headers=headers, method="POST" if body else "GET"
            ), timeout=75) as response:
                return json.load(response)
        except (urllib.error.URLError, TimeoutError, ValueError) as error:
            if attempt == 2:
                raise
            print("Retrying", url, str(error), flush=True)
            time.sleep(2 ** attempt)


def set_data(code, cache):
    code = code.upper()
    if code not in cache:
        payload = request_json(BASE + "/" + code + ".json")
        cache[code] = payload["data"]
    return cache[code]


def pack_type_by_config(set_record):
    """Use sealed product-to-config mappings, not assumptions about set membership."""
    result = {}
    for product in set_record.get("sealedProduct", []):
        if (product.get("category") or "").upper() != "BOOSTER_PACK":
            continue
        subtype = (product.get("subtype") or "").upper()
        name = (product.get("name") or "").lower()
        if subtype not in PACK_TYPES:
            subtype = next((key for key in PACK_TYPES
                            if key.lower() + " booster" in name), "")
        if subtype not in PACK_TYPES:
            subtype = "DEFAULT"
        for linked in (product.get("contents") or {}).get("pack", []):
            if linked.get("set", "").upper() == set_record["code"].upper():
                result[linked.get("code")] = subtype
    return result


def retailer_link(product, retailer, finish="nonfoil"):
    """Only source-backed product links, with a direct TCGplayer ID where available."""
    urls = product.get("purchaseUrls") or {}
    identifiers = product.get("identifiers") or {}
    if retailer == "tcgplayer":
        special = {"foil": ("tcgplayerAlternativeFoilProductId", "tcgplayerAlternativeFoil"),
                   "etched": ("tcgplayerEtchedProductId", "tcgplayerEtched")}.get(finish)
        if special:
            product_id = str(identifiers.get(special[0]) or "")
            if product_id.isdigit():
                return "https://www.tcgplayer.com/product/" + product_id
            if urls.get(special[1]):
                return urls[special[1]]
            if finish == "etched":
                return None
        product_id = str(identifiers.get("tcgplayerProductId") or "")
        if product_id.isdigit():
            return "https://www.tcgplayer.com/product/" + product_id
        return urls.get("tcgplayer")
    if retailer == "cardkingdom":
        return urls.get({"nonfoil": "cardKingdom", "foil": "cardKingdomFoil",
                         "etched": "cardKingdomEtched"}[finish])
    return None


def slug(value):
    text = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-")


def mana_printing_link(card):
    code, number, name = card.get("setCode"), card.get("number"), card.get("name")
    if code and number and name and slug(name):
        return ("https://manapool.com/card/" + urllib.parse.quote(code.lower(), safe="") +
                "/" + urllib.parse.quote(str(number), safe="") + "/" + slug(name))
    return None


def retail_quote(price_record, retailer, field):
    listing = ((price_record or {}).get("paper") or {}).get(retailer) or {}
    if str(listing.get("currency", "")).upper() != "USD":
        return None
    points = (listing.get("retail") or {}).get(field) or {}
    if not points:
        return None
    try:
        day = max(points)
        dt.date.fromisoformat(day)
        price = float(points[day])
    except (ValueError, TypeError, KeyError):
        return None
    if not math.isfinite(price) or round(price, 2) <= 0:
        return None
    return {"price": round(price, 2), "date": day}


def sealed_offer(product, kind, code=None, pack_type=None, standard=False):
    """Retain exact physical product IDs; no estimated sealed price from singles."""
    retailers = {}
    tcg = retailer_link(product, "tcgplayer")
    ck = retailer_link(product, "cardkingdom")
    if tcg:
        retailers["tcgplayer"] = {"url": tcg}
    if ck:
        retailers["cardkingdom"] = {"url": ck}
    elif product.get("name"):
        retailers["cardkingdom"] = {
            "url": "https://www.cardkingdom.com/catalog/search?" +
                   urllib.parse.urlencode({"filter[name]": product["name"]}),
            "search": True,
        }
    # Mana Pool publishes this URL pattern for standard named packs and boxes.
    # Do not guess alternate artwork, language, or other variant URLs.
    if standard and code and pack_type and kind in {"pack", "box"}:
        retailers["manapool"] = {
            "url": "https://manapool.com/sealed/" + code.lower() + "/" +
                   pack_type.lower() + "-booster-" + kind,
            "search": True,
        }
    return {"id": product.get("uuid"), "name": product["name"],
            "kind": kind, "retailers": retailers}


def sealed_products_for_config(record, config_id, kind):
    code = record["code"].upper()
    physical = record.get("sealedProduct") or []
    def matches(item):
        return any(str(ref.get("set", "")).upper() == code and ref.get("code") == config_id
                   for ref in (item.get("contents") or {}).get("pack", []))
    packs = [item for item in physical
             if (item.get("category") or "").upper() == "BOOSTER_PACK" and matches(item)]
    pack_ids = {item.get("uuid") for item in packs if item.get("uuid")}
    boxes = []
    for item in physical:
        if (item.get("category") or "").upper() != "BOOSTER_BOX":
            continue
        contents = item.get("contents") or {}
        refs = contents.get("sealed") or []
        linked = (refs and all(ref.get("uuid") in pack_ids and
                               str(ref.get("set", code)).upper() == code for ref in refs))
        direct = matches(item)
        if linked or direct:
            # Exclude boxes with additional packs or sealed SKUs outside this configuration.
            if refs and not linked:
                continue
            direct_packs = contents.get("pack") or []
            if direct_packs and not all(str(ref.get("set", "")).upper() == code and
                                        ref.get("code") == config_id for ref in direct_packs):
                continue
            boxes.append(item)
    offers = []
    for offer_kind, items in (("pack", packs), ("box", boxes)):
        for item in items:
            if not item.get("uuid") or not item.get("name"):
                continue
            # Only a unique, conventional pack/box is eligible for a standard Mana Pool URL.
            name = slug(item["name"])
            suffix = slug(PACK_TYPES[kind] + " " + offer_kind)
            standard = kind in {"PLAY", "DRAFT", "SET", "COLLECTOR"} and len(items) == 1 and name == slug(record["name"]) + "-" + suffix
            offer = sealed_offer(item, offer_kind, code, kind, standard)
            if offer_kind == "box":
                refs = (item.get("contents") or {}).get("sealed") or []
                if refs and all(isinstance(ref.get("count"), int) and ref["count"] > 0 for ref in refs):
                    offer["packCount"] = sum(ref["count"] for ref in refs)
            offers.append(offer)
    return offers


def booster_display_name(record, config_id, kind, offers):
    """Expose exact product variants (e.g. Japanese, box topper, special edition)."""
    packs = [o["name"] for o in offers if o["kind"] == "pack"]
    if len(packs) == 1:
        name = packs[0]
        prefix = record["name"] + " "
        if name.casefold().startswith(prefix.casefold()):
            name = name[len(prefix):]
        if name.endswith(" Booster Pack") or name == "Booster Pack":
            name = name[:-5]
        return name
    name = PACK_TYPES[kind]
    if config_id.lower() not in {"default", kind.lower()}:
        name += " (" + config_id.replace("-", " ").replace("_", " ").title() + ")"
    return name


def finish_for_sheet(card, sheet_name, is_foil):
    """Never attach a price for a finish the particular printing cannot have."""
    finishes = set(card.get("finishes") or [])
    if not is_foil:
        return "nonfoil" if "nonfoil" in finishes else None
    if "etched" in sheet_name.lower() and "etched" in finishes:
        return "etched"
    if "foil" in finishes:
        return "foil"
    if "etched" in finishes:
        return "etched"
    return None


def collect_boosters(record, cache):
    products = []
    mapping = pack_type_by_config(record)
    for config_id, config in (record.get("booster") or {}).items():
        if "sample" in str(config_id).lower():
            continue  # MTGJSON sample configurations are not retail packs.
        kind = mapping.get(config_id)
        # MH3's default configuration is the Play Booster, as confirmed by WotC.
        if record["code"].upper() == "MH3" and config_id == "default":
            kind = "PLAY"
        if not kind and config_id.upper() in PACK_TYPES:
            kind = config_id.upper()
        if kind not in PACK_TYPES:
            continue

        # Only sheets with at least one nonzero slot in a pack configuration.
        active = {key for pack in config.get("boosters", [])
                  if pack.get("weight", 1) > 0
                  for key, count in pack.get("contents", {}).items() if count > 0}
        if not active:
            continue
        card_by_uuid = {}
        for code in set([record["code"]] + config.get("sourceSetCodes", [])):
            try:
                for card in set_data(code, cache).get("cards", []):
                    card_by_uuid[card["uuid"]] = card
            except Exception as error:
                print("Missing source set", code, error, flush=True)

        entries = set()
        missing = 0
        for sheet_name in active:
            sheet = config.get("sheets", {}).get(sheet_name)
            if not sheet:
                missing += 1
                continue
            for uuid, weight in sheet.get("cards", {}).items():
                if weight <= 0:
                    continue
                card = card_by_uuid.get(uuid)
                if not card or not (card.get("identifiers") or {}).get("scryfallId"):
                    missing += 1
                    continue
                finish = finish_for_sheet(card, sheet_name, bool(sheet.get("foil")))
                if finish:
                    entries.add((uuid, finish))
                else:
                    missing += 1
        offers = sealed_products_for_config(record, config_id, kind)
        products.append({
            "id": "booster:" + record["code"].upper() + ":" + str(config_id),
            "set": record["code"].upper(),
            "setName": record["name"],
            "name": booster_display_name(record, config_id, kind, offers),
            "type": kind.lower(),
            "sealedOffers": offers,
            "_entries": entries,
            "_cards": {uuid: card_by_uuid[uuid] for uuid, _ in entries},
            "_unresolved": missing,
            "_headliner_cards": {
                str(card.get("number", "")).upper(): card
                for card in (record.get("cards") or [])
                if str(card.get("setCode", "")).upper() == "TRK"
                and TRK_SIGNED.get(str(card.get("number", "")).upper()) == card.get("name")
                and "foil" in (card.get("finishes") or [])
            } if record["code"].upper() == "TRK" and kind == "COLLECTOR" else {},
        })
    names = {}
    for p in products:
        names[p["name"]] = names.get(p["name"], 0) + 1
    for p in products:
        if names[p["name"]] > 1:
            p["name"] += " (" + p["id"].rsplit(":", 1)[-1].replace("-", " ").title() + ")"
    return products


# Publisher-documented exceptions to incomplete upstream drop records. Collector
# numbers identify the exact printing, never a same-name reprint.
DUNE_SOURCE = "https://magic.wizards.com/en/news/announcements/secret-lair-my-arrakis-my-superdrop"
VALENTINE_SOURCE = "https://secretlair.wizards.com/us/en/product/629374/valentine-s-day-2021"
DOCUMENTED_DROPS = {
    "valentines-day-2021-replacement-heliod-pack": (
        "Secret Lair Drop Valentine's Day 2021 Replacement Heliod Pack", ("nonfoil", "foil"),
        214, ["Heliod, Sun-Crowned"], VALENTINE_SOURCE,
        "This is the separately shipped replacement Heliod pack, not the original Valentine's Day drop."),
    "valentines-day-2021": ("Secret Lair Drop Valentine's Day 2021", ("nonfoil", "foil"),
        215, ["Goblin Rabblemaster", "Monastery Swiftspear", "Boros Charm",
              "Gisela, Blade of Goldnight", "Goblin"], VALENTINE_SOURCE,
        "Heliod, Sun-Crowned was omitted from original shipments and sent separately. The four cards and Goblin token below are the documented original drop contents; any separately listed bonus is not guaranteed."),
    "dune-balance-of-power": ("Secret Lair x Dune: Balance of Power", ("nonfoil", "foil"),
        2912, ["Paul Atreides, Ducal Heir", "Reverend Mother Jessica", "Padishah Emperor Shaddam IV",
               "Baron Vladimir Harkonnen", "Chani, Blade of Sietch Tabr", "Mohiam, Imperial Truthsayer",
               "Muad'Dib, Prophet Foretold", "Princess Irulan Corrino"], DUNE_SOURCE,
        "Publisher-listed fixed contents; unknown bonus cards are not included."),
    "dune-deserts-of-arrakis": ("Secret Lair x Dune: Deserts of Arrakis", ("nonfoil", "foil"),
        2920, ["Shai-Hulud", "Weathered Wayfarer", "Sandwurm Convergence", "Blackblade Reforged",
               "Quicksilver Amulet", "Wurm"], DUNE_SOURCE,
        "Publisher-listed fixed contents; unknown bonus cards are not included."),
    "dune-spice": ("Secret Lair x Dune: Spice", ("foil",),
        2926, ["Halo Fountain", "Revel in Riches", "Hedge Shredder", "Cultivator's Caravan",
               "Darksteel Forge", "Treasure"], DUNE_SOURCE,
        "Halo foil edition. Publisher-listed fixed contents; unknown bonus cards are not included."),
}


def documented_key(name):
    canonical = slug(name.replace("'", "").replace("’", ""))
    for key, (_, finishes, _, _, _, _) in DOCUMENTED_DROPS.items():
        if key not in canonical:
            continue
        remainder = canonical.split(key, 1)[-1]
        if remainder not in {"", "-foil", "-foil-edition", "-nonfoil", "-non-foil", "-nonfoil-edition", "-non-foil-edition", "-halo-foil", "-halo-foil-edition"}:
            continue
        # A bundle or another separately named product is not the same SKU.
        if any(word in canonical.split("-") for word in ("bundle", "superdrop", "display")):
            continue
        finish = "nonfoil" if "non-foil" in canonical or "nonfoil" in canonical else (
            "foil" if "foil" in canonical or key == "dune-spice" else "nonfoil")
        if finish in finishes:
            return key, finish
    return None


def collect_secret_lair(cache, include_documented=True):
    """Connect exact sealed product/deck records and direct bonus references."""
    record = set_data("SLD", cache)
    cards = {}
    loaded = set()

    def load_cards(code):
        code = (code or "SLD").upper()
        source = set_data(code, cache)
        if code not in loaded:
            for card in (source.get("cards") or []) + (source.get("tokens") or []):
                cards[card["uuid"]] = card
            loaded.add(code)
        return source

    load_cards("SLD")
    # Some deck UUIDs are tokens or cards from another set. Resolve exact
    # source UUIDs, never use a name-only search to infer a printing.
    def deck_entries(deck):
        refs = [r for zone in ("mainBoard", "sideBoard", "commander", "tokens")
                for r in (deck.get(zone) or []) if isinstance(r, dict)]
        entries, missing = set(), 0
        for ref in refs:
            uuid = ref.get("uuid")
            if uuid not in cards and ref.get("set"):
                try:
                    load_cards(ref["set"])
                except Exception:
                    missing += 1
                    continue
            card = cards.get(uuid)
            finish = "etched" if ref.get("isEtched") else ("foil" if ref.get("isFoil") else "nonfoil")
            if card and (finish in (card.get("finishes") or []) or not card.get("finishes")):
                entries.add((uuid, finish))
            else:
                missing += 1
        return entries, missing

    drops, used_decks, seen_documented = [], set(), set()
    source_decks = record.get("decks") or []
    by_sealed_uuid = {}
    for deck in source_decks:
        for uuid in deck.get("sealedProductUuids") or []:
            by_sealed_uuid.setdefault(uuid, []).append(deck)

    def apply_documented(product, keyfinish):
        key, finish = keyfinish
        _, _, first, names, source, note = DOCUMENTED_DROPS[key]
        entries = set()
        for number, name in enumerate(names, first):
            # Match exact collector number and canonical printing name.
            card = next((c for c in cards.values()
                         if str(c.get("number")) == str(number)
                         and slug(c.get("name", "")) == slug(name)
                         and finish in (c.get("finishes") or [])), None)
            if not card:
                uuid = f"documented:sld:{number}:{finish}"
                card = {"uuid": uuid, "name": name, "setCode": "SLD",
                        "number": str(number), "finishes": [finish]}
                cards[uuid] = card
            entries.add((card["uuid"], finish))
        # A directly enumerated additional printing can be shown as optional,
        # but never include the separately shipped Heliod in the sealed drop.
        extra = {(u, f) for u, f in product.get("_direct", set()) - entries
                 if str(cards[u].get("number")) not in {str(n) for n in range(first, first + len(names))}
                 and not (key == "valentines-day-2021" and
                          (str(cards[u].get("number")) == "214" or cards[u].get("name") == "Heliod, Sun-Crowned"))}
        product.update(_entries=entries | extra, _additional_entries=extra, _unresolved=0,
                       contentsNote=note, contentsSource=source)
        seen_documented.add(keyfinish)

    def finish_product(product):
        product.pop("_direct", None)
        product["_cards"] = {uuid: cards[uuid] for uuid, _ in product["_entries"]}
        drops.append(product)

    for item in record.get("sealedProduct") or []:
        name, uuid = item.get("name", ""), item.get("uuid")
        if not uuid:
            continue
        normalized = slug(name)
        special = documented_key(name) if include_documented else None
        # Individual named drops, including newer "Secret Lair x ..." naming.
        if (not special and not normalized.startswith(("secret-lair-drop", "secret-lair-x-"))) or any(
                word in normalized.split("-") for word in ("bundle", "superdrop", "display")):
            continue
        contents = item.get("contents") or {}
        linked = list(by_sealed_uuid.get(uuid, []))
        missing = 0
        for ref in contents.get("deck") or []:
            code = (ref.get("set") or "SLD").upper()
            try:
                matches = [d for d in load_cards(code).get("decks") or []
                           if d.get("name") == ref.get("name")]
                if len(matches) == 1:
                    linked.extend(matches)
                else:
                    missing += 1
            except Exception as error:
                print("Missing Secret Lair deck", ref, error, flush=True)
                missing += 1
        primary, direct = set(), set()
        for deck in linked:
            used_decks.add(deck.get("name"))
            entries, unresolved = deck_entries(deck)
            primary.update(entries)
            missing += unresolved
        for ref in contents.get("card") or []:
            try:
                load_cards(ref.get("set", "SLD"))
            except Exception:
                missing += 1
                continue
            card = cards.get(ref.get("uuid"))
            finish = "etched" if ref.get("etched") else ("foil" if ref.get("foil") else "nonfoil")
            if card and (finish in (card.get("finishes") or []) or not card.get("finishes")):
                direct.add((ref["uuid"], finish))
            else:
                missing += 1
        product = {"id": "sld:" + uuid, "set": "SLD", "setName": "Secret Lair", "name": name,
                   "type": "secret-lair", "sealedOffers": [sealed_offer(item, "drop")],
                   "_entries": primary | direct, "_direct": direct, "_unresolved": missing,
                   "_additional_entries": direct - primary if primary else set(),
                   "contentsNote": ("Listed deck contents and separately identified additional cards; unknown bonuses are not guaranteed."
                                    if primary else "Only source-listed cards are available; the complete fixed drop contents may not be recorded.")}
        if special:
            apply_documented(product, special)
        if product["_entries"]:
            finish_product(product)

    # For named individual decks lacking sealed SKU links, expose the listed
    # contents without inventing a retail product match or sealed price.
    for deck in source_decks:
        name = deck.get("name") or ""
        typ = slug(deck.get("type") or "")
        if not name or name in used_decks or typ not in {"secret-lair", "secret-lair-drop", "sld"}:
            continue
        if include_documented and documented_key(name):
            continue
        entries, missing = deck_entries(deck)
        if entries:
            finish_product({"id": "sld:deck:" + slug(name), "set": "SLD", "setName": "Secret Lair",
                            "name": name, "type": "secret-lair", "sealedOffers": [],
                            "_entries": entries, "_unresolved": missing,
                            "contentsNote": "Source-listed fixed contents. No verified sealed retail SKU is available; unknown bonuses are not included."})

    if include_documented:
        for key, (name, finishes, _, _, _, _) in DOCUMENTED_DROPS.items():
            for finish in finishes:
                if (key, finish) in seen_documented:
                    continue
                label = name + (" (Halo Foil)" if key == "dune-spice" else
                                " (Foil)" if finish == "foil" else " (Nonfoil)")
                product = {"id": f"sld:documented:{key}:{finish}", "set": "SLD", "setName": "Secret Lair",
                           "name": label, "type": "secret-lair", "sealedOffers": []}
                apply_documented(product, (key, finish))
                finish_product(product)
    return drops


def fetch_daily_prices():
    """One small gzip file, not 13,000+ Scryfall API lookups every day."""
    url = BASE + "/AllPricesToday.json.gz"
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(
                url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"}
            ), timeout=90) as response:
                with gzip.GzipFile(fileobj=response) as stream:
                    return json.load(stream)["data"]
        except (urllib.error.URLError, TimeoutError, OSError, ValueError):
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)


def public_hit(card, finish, price_record, allow_unpriced=False):
    """Compare same-printing, same-finish USD quotes; TCGplayer is the filter baseline."""
    field = {"nonfoil": "normal", "foil": "foil", "etched": "etched"}[finish]
    tcg = retail_quote(price_record, "tcgplayer", field)
    if not allow_unpriced and (not tcg or tcg["price"] <= MIN_PRICE):
        return None
    sid = (card.get("identifiers") or {}).get("scryfallId")
    if (not sid or len(sid) < 3) and not allow_unpriced:
        return None
    image = ("https://cards.scryfall.io/normal/front/" + sid[0] + "/" + sid[1] + "/" + sid + ".jpg"
             if sid and len(sid) >= 3 else None)
    retailers = {"tcgplayer": {**(tcg or {}), "url": retailer_link(card, "tcgplayer", finish)}}
    for retailer in ("cardkingdom", "manapool"):
        quote = retail_quote(price_record, retailer, field)
        url = (retailer_link(card, retailer, finish) if retailer == "cardkingdom"
               else mana_printing_link(card) if sid else None)
        if quote or url:
            retailers[retailer] = {**(quote or {}), "url": url}
            if retailer == "manapool":
                retailers[retailer]["search"] = True
    return {
        "id": sid or card.get("uuid"), "name": card["name"], "set": card.get("setCode", "").upper(),
        "number": card.get("number", ""), "finish": finish, "price": tcg["price"] if tcg else None,
        "image": image, "tcgplayer": retailers["tcgplayer"]["url"], "retailers": retailers,
    }


def signed_headliners(cards, prices):
    """Retain all seven documented collector inserts, without inventing prices."""
    result = []
    for number, name in TRK_SIGNED.items():
        card = cards.get(number)
        hit = public_hit(card, "foil", prices.get(card["uuid"]), allow_unpriced=True) if card else None
        if not hit:
            hit = {"name": name, "set": "TRK", "number": number,
                   "finish": "foil", "price": None, "retailers": {}}
        if not hit["retailers"].get("tcgplayer", {}).get("url"):
            hit["retailers"]["tcgplayer"] = {
                "url": "https://www.tcgplayer.com/product/725062" if number == "1702" else
                       "https://www.tcgplayer.com/search/all/product?" +
                       urllib.parse.urlencode({"q": name + " Star Trek Signed Headliner " + number}),
                "search": number != "1702",
            }
        hit["treatment"] = "Actor-signed headliner"
        hit["source"] = TRK_SIGNED_SOURCE
        hit["number"] = number
        result.append(hit)
    return result


def parse_sealed_reference(stream):
    """TCG Prices CC BY 4.0 US/USD in-stock store lows (not marketplace quotes)."""
    quotes = {}
    for row in csv.DictReader(stream):
        if (row.get("game") or "").strip().lower() not in {"magic: the gathering", "magic", "mtg"}:
            continue
        if row.get("market", "").strip().upper() != "US" or row.get("currency", "").strip().upper() != "USD":
            continue
        product_id = row.get("tcgplayer_product_id", "").strip()
        try:
            price = float(row["cheapest_store_price"])
            date = dt.date.fromisoformat(row["date"].strip()).isoformat()
            stores = int(row["stores_in_stock"])
        except (ValueError, TypeError, KeyError, AttributeError):
            continue
        if not product_id.isdigit() or not math.isfinite(price) or round(price, 2) <= 0 or stores < 1:
            continue
        # Feed row dates are independently validated; never silently use stale quotes.
        if not 0 <= (dt.datetime.now(dt.timezone.utc).date() - dt.date.fromisoformat(date)).days <= 7:
            continue
        url = row.get("url", "").strip()
        parsed = urllib.parse.urlsplit(url)
        if parsed.scheme != "https" or parsed.hostname != "tcgprices.app":
            url = SEALED_REFERENCE_CREDIT
        entry = {"price": round(price, 2), "date": date, "stores": stores, "url": url}
        previous = quotes.get(product_id)
        if previous is None or (entry["date"], -entry["price"]) > (previous["date"], -previous["price"]):
            quotes[product_id] = entry
    return quotes


def fetch_sealed_reference():
    try:
        with urllib.request.urlopen(urllib.request.Request(SEALED_REFERENCE_URL,
                headers={"User-Agent": USER_AGENT, "Accept": "text/csv"}), timeout=45) as response:
            raw = response.read(12_000_001)
        if len(raw) > 12_000_000:
            raise ValueError("Sealed reference feed exceeds safety limit")
        quotes = parse_sealed_reference(io.StringIO(raw.decode("utf-8-sig")))
        print("Sealed reference available for", len(quotes), "Magic products", flush=True)
        return quotes
    except (OSError, ValueError, csv.Error) as error:
        print("Optional sealed reference unavailable:", error, flush=True)
        return {}


def parse_mana_sealed(payload, now=None):
    """Accept only fresh, in-stock English sealed offers with exact TCGplayer IDs.

    API low_price is an asking/listing price in USD cents, not a market price.
    Reject ambiguous mappings rather than guessing which pack or box is meant.
    """
    now = now or dt.datetime.now(dt.timezone.utc)
    if not isinstance(payload, dict) or not isinstance(payload.get("data"), list):
        return {}
    try:
        stamp = dt.datetime.fromisoformat(payload["meta"]["as_of"].replace("Z", "+00:00"))
        if stamp.tzinfo is None:
            return {}
        stamp = stamp.astimezone(dt.timezone.utc)
        age = now - stamp
    except (ValueError, TypeError, KeyError, AttributeError, OverflowError):
        return {}
    if not -dt.timedelta(minutes=5) <= age <= dt.timedelta(hours=48):
        return {}
    quotes, identities, ambiguous = {}, {}, set()
    for row in payload["data"]:
        if not isinstance(row, dict) or row.get("product_type") != "mtg_sealed" or row.get("language_id") != "EN":
            continue
        product_id = row.get("tcgplayer_product_id")
        cents, stock = row.get("low_price"), row.get("available_quantity")
        if type(product_id) is not int or product_id <= 0:
            continue
        if type(cents) is not int or cents <= 0 or type(stock) is not int or stock <= 0:
            continue
        url, identity = row.get("url"), row.get("product_id")
        if not isinstance(url, str) or not isinstance(identity, str) or not identity:
            continue
        try:
            parts = urllib.parse.urlsplit(url)
            if (parts.scheme != "https" or parts.netloc != "manapool.com"
                    or not parts.path.startswith("/sealed/") or parts.query or parts.fragment):
                continue
        except ValueError:
            continue
        key = str(product_id)
        if key in identities and identities[key] != (identity, url):
            ambiguous.add(key)
            continue
        identities[key] = (identity, url)
        quote = {"price": cents / 100, "date": stamp.date().isoformat(),
                 "asOf": stamp.isoformat(), "kind": "lowest_listing", "url": url}
        if key not in quotes or quote["price"] < quotes[key]["price"]:
            quotes[key] = quote
    return {key: quote for key, quote in quotes.items() if key not in ambiguous}


def fetch_mana_sealed():
    # Public API access alone is not permission to redistribute its prices.
    # Set this variable ONLY after Mana Pool explicitly approves the daily
    # export, caching/public GitHub JSON, and commercial price display.
    if os.environ.get("MANAPOOL_SEALED_APPROVED") != "true":
        print("Mana Pool sealed export disabled pending written permission.", flush=True)
        return {}
    try:
        with urllib.request.urlopen(urllib.request.Request(
                MANA_SEALED_URL, headers={"User-Agent": USER_AGENT, "Accept": "application/json"}),
                timeout=45) as response:
            raw = response.read(8_000_001)
        if len(raw) > 8_000_000:
            raise ValueError("Mana Pool sealed export exceeds safety limit")
        quotes = parse_mana_sealed(json.loads(raw))
        print("Fresh Mana Pool sealed quotes:", len(quotes), flush=True)
        return quotes
    except (OSError, ValueError, TypeError) as error:
        print("Optional Mana Pool sealed export unavailable:", error, flush=True)
        return {}


def previous_catalog(path=OUTPUT):
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
        return payload.get("products", [])
    except (OSError, ValueError, AttributeError):
        return []


def guard_set_coverage(previous, current):
    """A transient upstream outage must not remove existing indexed set pages."""
    prior = {p["set"] for p in previous if p.get("set")}
    present = {p["set"] for p in current if p.get("set")}
    if prior - present:
        raise RuntimeError("Previously published sets missing; preserving catalog: " +
                           ", ".join(sorted(prior - present)))


def sealed_product_id(offer):
    tcg_url = (offer.get("retailers") or {}).get("tcgplayer", {}).get("url", "")
    match = re.fullmatch(r"https://www\.tcgplayer\.com/product/(\d+)", tcg_url or "")
    return match[1] if match else None


def cached_sealed_reference(previous, today=None):
    """Only carry exact-ID quotes for up to seven days during total feed failure."""
    today = today or dt.datetime.now(dt.timezone.utc).date()
    result = {}
    for product in previous:
        for offer in product.get("sealedOffers", []):
            product_id = sealed_product_id(offer)
            quote = offer.get("referenceQuote") or {}
            try:
                price = float(quote["price"])
                date = dt.date.fromisoformat(quote["date"])
                stores = int(quote["stores"])
            except (ValueError, TypeError, KeyError):
                continue
            if not product_id or not math.isfinite(price) or price <= 0 or stores < 1:
                continue
            if not 0 <= (today - date).days <= 7:
                continue
            entry = {**quote, "price": price, "date": date.isoformat(), "stores": stores, "cached": True}
            if product_id not in result or entry["date"] > result[product_id]["date"]:
                result[product_id] = entry
    return result


def make_catalog(products, prices, sealed_reference=None, mana_sealed=None):
    published = []
    for product in products:
        seen, product_hits = set(), []
        cards = product.pop("_cards")
        additional = product.pop("_additional_entries", set())
        supplemental = product.pop("_headliner_cards", {})
        if product["set"] == "TRK" and product["type"] == "collector":
            product["headliners"] = signed_headliners(supplemental, prices)
        featured = {(h["set"], h["number"].upper(), h["finish"])
                    for h in product.get("headliners", [])}
        for uuid, finish in product.pop("_entries"):
            card = cards.get(uuid)
            if not card:
                product["_unresolved"] += 1
                continue
            hit = public_hit(card, finish, prices.get(uuid), allow_unpriced=product["type"] == "secret-lair")
            if (hit and (uuid, finish) not in seen and
                    (hit["set"], str(hit["number"]).upper(), hit["finish"]) not in featured):
                seen.add((uuid, finish))
                if (uuid, finish) in additional:
                    hit["treatment"] = "Source-listed additional card"
                product_hits.append(hit)
        product_hits.sort(key=lambda h: (bool(h.get("treatment")), h["price"] is None, -(h["price"] or 0), h["name"], h["finish"]))
        for offer in product.get("sealedOffers", []):
            product_id = sealed_product_id(offer)
            if product_id and (sealed_reference or {}).get(product_id):
                offer["referenceQuote"] = sealed_reference[product_id]
            # The normal-price field is accepted only if the exact sealed UUID has
            # a price record. MTGJSON generally provides singles, not sealed quotes.
            for retailer in ("tcgplayer", "cardkingdom", "manapool"):
                quote = retail_quote(prices.get(offer["id"]), retailer, "normal")
                if quote:
                    existing = offer["retailers"].setdefault(retailer, {})
                    existing.update(quote)
            if product_id and product_id in (mana_sealed or {}):
                # Use the exact marketplace listing price and link together.
                # Never assign a Mana Pool price to the TCGplayer row.
                offer["retailers"]["manapool"] = mana_sealed[product_id].copy()
        product["hits"] = product_hits
        product["unresolved"] = product.pop("_unresolved")
        published.append(product)
    published.sort(key=lambda p: (p["set"] == "SLD", p["setName"].lower(),
                                  p["type"] != "play", p["name"].lower()))
    return published


def historical_set_codes(listing, today):
    """All released paper booster sets, including historical configurations."""
    return ALWAYS_INCLUDE | {
        s["code"].upper() for s in listing
        if s.get("code") and "1993" <= (s.get("releaseDate") or "") <= today
        and not s.get("isOnlineOnly") and
        (s.get("type") in TYPES or any(
            str(p.get("category", "")).upper() == "BOOSTER_PACK"
            for p in (s.get("sealedProduct") or [])))
    }


def build():
    cache = {}
    listing = request_json(BASE + "/SetList.json").get("data", [])
    now = dt.datetime.now(dt.timezone.utc).date().isoformat()
    codes = sorted(historical_set_codes(listing, now) - {"SLD"})

    def prefetch(code):
        try:
            set_data(code, cache)
        except Exception as error:
            print("Set unavailable", code, error, flush=True)

    # Fetch official per-set files with bounded concurrency. Never scrape shops.
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(prefetch, codes))
    products = []
    for code in codes:
        try:
            record = set_data(code, cache)
            products.extend(collect_boosters(record, cache))
        except Exception as error:
            print("Skipping unavailable set", code, error, flush=True)
    try:
        products.extend(collect_secret_lair(cache))
    except Exception as error:
        print("Secret Lair data unavailable", error, flush=True)
    ids = {uuid for p in products for uuid, _ in p["_entries"] if not uuid.startswith("documented:")}
    print("Products", len(products), "unique printings", len(ids), flush=True)
    if not ids:
        raise RuntimeError("No verified product sheets found; refusing empty output")
    if not any(p["set"] == "LTR" for p in products):
        raise RuntimeError("Expected Lord of the Rings booster data missing; preserving old catalog")
    if not any("Dune:" in p["name"] or "Dune " in p["name"] for p in products if p["set"] == "SLD"):
        raise RuntimeError("Expected Dune products missing; preserving old catalog")
    prices = fetch_daily_prices()
    coverage = sum(uuid in prices for uuid in ids)
    print("Printings with pricing records:", coverage, "of", len(ids), flush=True)
    if coverage < len(ids) * 0.7:
        raise RuntimeError("TCGplayer price feed coverage too low; preserving old data")
    previous = previous_catalog()
    guard_set_coverage(previous, products)
    references = fetch_sealed_reference()
    if not references:
        references = cached_sealed_reference(previous)
        print("Using", len(references), "explicitly cached sealed references", flush=True)
    catalog = make_catalog(products, prices, references, fetch_mana_sealed())
    print("Matched sealed reference quotes:", sum("referenceQuote" in offer for p in catalog for offer in p.get("sealedOffers", [])), flush=True)
    write_catalog(catalog)


def write_catalog(catalog, output=OUTPUT, generated_at=None):
    """One small index and one lazily fetched card data file per set."""
    generated_at = generated_at or dt.datetime.now(dt.timezone.utc).isoformat()
    directory = output.parent / "sets"
    directory.mkdir(parents=True, exist_ok=True)
    by_set = {}
    index = []
    for product in catalog:
        code = product["set"]
        if not re.fullmatch(r"[A-Z0-9]+", code):
            raise ValueError("Unexpected set code: " + code)
        by_set.setdefault(code, {})[product["id"]] = product["hits"]
        index.append({k: v for k, v in product.items() if k != "hits"})
    def write_json(path, payload):
        temp = path.with_suffix(".tmp")
        temp.write_text(json.dumps(payload, separators=(",", ":"), ensure_ascii=False),
                        encoding="utf-8")
        temp.replace(path)
    for code, hits in by_set.items():
        write_json(directory / (code + ".json"), {"generatedAt": generated_at, "hits": hits})
    write_json(output, {
        "schemaVersion": 2, "generatedAt": generated_at,
        "minimumPriceExclusive": MIN_PRICE,
        "pricingSource": "MTGJSON TCGplayer daily USD retail estimates",
        "products": index,
    })
    # Remove stale set files only after the replacement index is ready.
    for path in directory.glob("*.json"):
        if path.stem not in by_set:
            path.unlink()
    print("Wrote", output, "with", len(index), "products across", len(by_set), "sets", flush=True)


if __name__ == "__main__":
    build()
