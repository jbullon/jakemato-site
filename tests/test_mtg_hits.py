"""Offline tests for product, retailer and price accuracy."""
import datetime as dt
import io
import pathlib
import json
import tempfile
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from scripts import build_mtg_hits as hits


def sample_card(uuid, sid, finishes):
    return {"uuid": uuid, "identifiers": {"scryfallId": sid},
            "finishes": finishes}


class ProductAccuracyTests(unittest.TestCase):
    def test_mh3_collector_only_foil_never_in_play(self):
        source = {
            "code": "MH3", "name": "Modern Horizons 3",
            "cards": [
                sample_card("regular", "id-regular", ["nonfoil", "foil"]),
                sample_card("textured", "id-textured", ["foil"])
            ],
            "sealedProduct": [
                {"name": "MH3 Play Booster", "category": "BOOSTER_PACK",
                 "subtype": "PLAY", "contents": {"pack": [{"set": "MH3", "code": "default"}]}},
                {"name": "MH3 Collector Booster", "category": "BOOSTER_PACK",
                 "subtype": "COLLECTOR", "contents": {"pack": [{"set": "MH3", "code": "collector"}]}}
            ],
            "booster": {
                "default": {
                    "sourceSetCodes": ["MH3"],
                    "boosters": [{"contents": {"normal": 1}, "weight": 1}],
                    "sheets": {"normal": {"foil": False, "cards": {"regular": 1}}}
                },
                "collector-sample": {
                    "sourceSetCodes": ["MH3"],
                    "boosters": [{"contents": {"textured": 1}, "weight": 1}],
                    "sheets": {"textured": {"foil": True, "cards": {"textured": 1}}}
                },
                "collector": {
                    "sourceSetCodes": ["MH3"],
                    "boosters": [{"contents": {"textured": 1, "regular": 1}, "weight": 1}],
                    "sheets": {
                        "textured": {"foil": True, "cards": {"textured": 1}},
                        "regular": {"foil": True, "cards": {"regular": 1}}
                    }
                }
            }
        }
        products = hits.collect_boosters(source, {"MH3": source})
        self.assertEqual(len(products), 2)
        by_type = {p["type"]: p for p in products}
        self.assertEqual(by_type["play"]["_entries"], {("regular", "nonfoil")})
        self.assertIn(("textured", "foil"), by_type["collector"]["_entries"])
        self.assertNotIn(("textured", "foil"), by_type["play"]["_entries"])
        self.assertNotIn("collector-sample", [p["id"] for p in products])

    def test_exact_price_and_printing_links(self):
        card = {
            "identifiers": {"scryfallId": "abcf0012-aabb-ccdd-1234-123456789012"},
            "name": "Test Card", "setCode": "MH3", "number": "468",
            "purchaseUrls": {"tcgplayer": "https://www.tcgplayer.com/product/1234"}
        }
        prices = {"paper": {"tcgplayer": {"currency": "USD", "retail": {
            "normal": {"2026-10-17": 20.00},
            "foil": {"2026-10-17": 25.50}
        }}}}
        self.assertEqual(hits.public_hit(card, "nonfoil", prices)["price"], 20.00)
        foil = hits.public_hit(card, "foil", prices)
        self.assertEqual(foil["price"], 25.50)
        self.assertEqual(foil["finish"], "foil")
        self.assertEqual(foil["number"], "468")
        self.assertIn("abcf0012-aabb-ccdd", foil["image"])
        self.assertEqual(foil["tcgplayer"], "https://www.tcgplayer.com/product/1234")
        self.assertIsNone(hits.public_hit(card, "etched", prices))

    def test_low_prices_and_exact_retailer_finishes(self):
        card = {
            "identifiers": {"scryfallId": "abc-test", "tcgplayerProductId": "123"},
            "name": "Test Card", "setCode": "MH3", "number": "10",
            "purchaseUrls": {"cardKingdom": "https://www.cardkingdom.com/example",
                             "cardKingdomFoil": "https://www.cardkingdom.com/foil"}
        }
        prices = {"paper": {
            "tcgplayer": {"currency": "USD", "retail": {"normal": {"2026-10-17": 0.25}, "foil": {"2026-10-17": 3}}},
            "cardkingdom": {"currency": "USD", "retail": {"normal": {"2026-10-17": 1.25}, "foil": {"2026-10-17": 5}}},
            "manapool": {"currency": "USD", "retail": {"normal": {"2026-10-17": 0.35}}}
        }}
        low = hits.public_hit(card, "nonfoil", prices)
        self.assertEqual(low["price"], 0.25)
        self.assertEqual(low["retailers"]["cardkingdom"]["price"], 1.25)
        self.assertEqual(low["retailers"]["manapool"]["price"], 0.35)
        foil = hits.public_hit(card, "foil", prices)
        self.assertEqual(foil["retailers"]["cardkingdom"]["price"], 5)
        self.assertNotIn("price", foil["retailers"]["manapool"])
        self.assertEqual(foil["tcgplayer"], "https://www.tcgplayer.com/product/123")
        self.assertIsNone(hits.retail_quote({"paper":{"tcgplayer":{"currency":"EUR","retail":{"normal":{"2026-10-17":5}}}}}, "tcgplayer", "normal"))

    def test_sealed_pack_and_box_mapping(self):
        pack = {"uuid":"pack-1", "category":"BOOSTER_PACK", "name":"Modern Horizons 3 Play Booster Pack",
                "identifiers":{"tcgplayerProductId":"100"},
                "contents":{"pack":[{"set":"MH3", "code":"default"}]}}
        record = {"code":"MH3", "name":"Modern Horizons 3", "sealedProduct":[pack,
            {"uuid":"box-1", "category":"BOOSTER_BOX", "name":"Modern Horizons 3 Play Booster Box",
              "identifiers":{"tcgplayerProductId":"101"},
              "contents":{"sealed":[{"uuid":"pack-1","set":"MH3","count":36}]}},
            {"uuid":"wrong-box", "category":"BOOSTER_BOX", "name":"Collector Booster Box",
             "contents":{"sealed":[{"uuid":"pack-2","set":"MH3","count":12}]}},
            {"uuid":"mixed-box", "category":"BOOSTER_BOX", "name":"Mixed Booster Box",
             "contents":{"sealed":[{"uuid":"pack-1","set":"MH3","count":1},
                                   {"uuid":"pack-2","set":"MH3","count":1}]}}
        ]}
        offers = hits.sealed_products_for_config(record, "default", "PLAY")
        self.assertEqual([o["id"] for o in offers], ["pack-1","box-1"])
        self.assertEqual(offers[1]["packCount"],36)
        self.assertEqual(offers[1]["retailers"]["tcgplayer"]["url"],"https://www.tcgplayer.com/product/101")
        self.assertEqual(offers[0]["retailers"]["manapool"]["url"],"https://manapool.com/sealed/mh3/play-booster-pack")
        self.assertNotIn("price",offers[0]["retailers"]["tcgplayer"])
        # A sealed quote must come from that sealed UUID, not its constituent cards.
        product = {"id":"p","set":"MH3","setName":"Modern Horizons 3","name":"Play Booster",
                   "type":"play","sealedOffers":offers,"_cards":{},"_entries":set(),"_unresolved":0}
        quotes={"box-1":{"paper":{"tcgplayer":{"currency":"USD","retail":{"normal":{"2026-10-17":300}}}}}}
        published=hits.make_catalog([product],quotes)[0]
        self.assertEqual(published["sealedOffers"][1]["retailers"]["tcgplayer"]["price"],300)
        self.assertNotIn("price",published["sealedOffers"][0]["retailers"]["tcgplayer"])

    def test_star_trek_signed_headliners_are_collector_only_and_not_dropped_without_price(self):
        signed = {"name": "Captain James T. Kirk", "number": "1701", "setCode": "TRK",
                  "uuid": "signed", "finishes": ["foil"],
                  "identifiers": {"scryfallId": "abc-signed", "tcgplayerProductId": "99"}}
        source = {"code": "TRK", "name": "Star Trek", "cards": [signed],
                  "booster": {
                      "play": {"boosters": [{"contents": {"foil": 1}}], "sheets": {"foil": {"foil": True, "cards": {}}}},
                      "collector": {"boosters": [{"contents": {"foil": 1}}], "sheets": {"foil": {"foil": True, "cards": {"signed": 1}}}}
                  }}
        def catalog(prices):
            return {p["type"]:p for p in hits.make_catalog(hits.collect_boosters(source, {"TRK":source}), prices)}
        no_prices = catalog({})
        self.assertNotIn("headliners", no_prices["play"])
        chase = no_prices["collector"]["headliners"]
        self.assertEqual([c["number"] for c in chase], ["1701","1701D","1702","1703","1704","1705","1706"])
        self.assertTrue(all(c["price"] is None for c in chase))
        self.assertIn("abc-signed", chase[0]["image"])
        self.assertEqual(chase[0]["retailers"]["tcgplayer"]["url"], "https://www.tcgplayer.com/product/99")
        prices = {"signed":{"paper":{"tcgplayer":{"currency":"USD","retail":{"foil":{"2026-12-17":1800}}}}}}
        priced = catalog(prices)["collector"]
        self.assertEqual(priced["headliners"][0]["price"],1800)
        self.assertEqual(priced["hits"], [])

    def test_reference_matches_exact_sealed_id_only(self):
        today = dt.datetime.now(dt.timezone.utc).date().isoformat()
        stale = (dt.date.fromisoformat(today) - dt.timedelta(days=8)).isoformat()
        csv_text = ("tcgplayer_product_id,game,set,product,product_type,market,currency,cheapest_store_price,stores_in_stock,url,date\n"
                    f"100,Magic: The Gathering,Star Trek,Collector Pack,Booster Pack,US,USD,31.95,5,https://tcgprices.app/test,{today}\n"
                    f"101,Magic: The Gathering,Star Trek,Collector Box,Booster Box,UK,GBP,99,5,https://tcgprices.app/test,{today}\n"
                    f"102,Magic: The Gathering,Star Trek,Wrong,Booster Pack,US,USD,1,1,https://tcgprices.app/test,{stale}\n"
                    f"103,Pokemon,Other,Wrong,Booster Pack,US,USD,1,1,https://tcgprices.app/test,{today}\n"
                    f"104,Magic,Star Trek,Wrong,Booster Pack,US,USD,NaN,1,https://tcgprices.app/test,{today}\n")
        quotes = hits.parse_sealed_reference(io.StringIO(csv_text))
        self.assertEqual(set(quotes), {"100"})
        product = {"id":"p","set":"TRK","setName":"Star Trek","name":"Play Booster",
                   "type":"play","sealedOffers":[hits.sealed_offer({"uuid":str(i),"name":"Test","identifiers":{"tcgplayerProductId":str(i)}},"pack") for i in (100,101)],
                   "_cards":{},"_entries":set(),"_unresolved":0}
        published = hits.make_catalog([product], {}, quotes)[0]
        self.assertEqual(published["sealedOffers"][0]["referenceQuote"]["price"],31.95)
        self.assertNotIn("price",published["sealedOffers"][0]["retailers"]["tcgplayer"])
        self.assertNotIn("referenceQuote",published["sealedOffers"][1])

    def test_mana_sealed_requires_permission(self):
        with patch.dict("os.environ", {}, clear=True), patch.object(hits.urllib.request, "urlopen") as fetch:
            self.assertEqual(hits.fetch_mana_sealed(), {})
            fetch.assert_not_called()

    def test_mana_sealed_exact_id_listing_and_validation(self):
        now = dt.datetime(2026, 12, 18, 1, tzinfo=dt.timezone.utc)
        row = {"product_type": "mtg_sealed", "product_id": "fixture",
               "tcgplayer_product_id": 100, "language_id": "EN",
               "low_price": 3195, "available_quantity": 2,
               "url": "https://manapool.com/sealed/example/pack"}
        payload = {"meta": {"as_of": now.isoformat()}, "data": [
            row,
            {**row, "tcgplayer_product_id": 101, "available_quantity": 0},
            {**row, "tcgplayer_product_id": 102, "language_id": "JA"},
            {**row, "tcgplayer_product_id": 103, "low_price": 0},
            {**row, "tcgplayer_product_id": 104, "url": "https://not-manapool.example/sealed/pack"},
            {**row, "tcgplayer_product_id": 105, "low_price": True},
            {**row, "tcgplayer_product_id": 106, "product_type": "mtg_single"},
            {**row, "tcgplayer_product_id": 107},
            {**row, "tcgplayer_product_id": 107, "product_id": "different", "url": "https://manapool.com/sealed/example/box"},
        ]}
        quotes = hits.parse_mana_sealed(payload, now)
        self.assertEqual(set(quotes), {"100"})
        self.assertEqual(quotes["100"]["price"], 31.95)
        self.assertEqual(quotes["100"]["kind"], "lowest_listing")
        self.assertEqual(quotes["100"]["url"], row["url"])
        self.assertEqual(hits.parse_mana_sealed(payload, now + dt.timedelta(days=3)), {})
        self.assertEqual(hits.parse_mana_sealed(payload, now - dt.timedelta(hours=1)), {})
        self.assertEqual(hits.parse_mana_sealed({"data": [row]}, now), {})
        product = {"id":"p", "set":"TRK", "setName":"Star Trek", "name":"Booster",
                   "type":"play", "sealedOffers":[hits.sealed_offer(
                       {"uuid": str(i), "name":"Test", "identifiers":{"tcgplayerProductId":str(i)}}, "pack")
                       for i in (100,101)], "_cards":{}, "_entries":set(), "_unresolved":0}
        published = hits.make_catalog([product], {}, mana_sealed=quotes)[0]["sealedOffers"]
        self.assertEqual(published[0]["retailers"]["manapool"], quotes["100"])
        self.assertNotIn("price", published[0]["retailers"]["tcgplayer"])
        self.assertNotIn("price", published[1]["retailers"].get("manapool", {}))

    def test_feed_failure_only_preserves_recent_exact_cached_quotes(self):
        today = dt.date(2026, 12, 17)
        quote = {"price": 25, "date": "2026-12-16", "stores": 2, "url":"https://tcgprices.app/data"}
        def offer(id, quote):
            return {"retailers":{"tcgplayer":{"url":f"https://www.tcgplayer.com/product/{id}"}},
                    "referenceQuote":quote}
        previous = [{"set":"TRK","sealedOffers":[offer("100",quote),offer("101",{**quote,"date":"2026-12-01"}),
                                               offer("102",{**quote,"price":0}),offer("103",{**quote,"date":"2026-12-18"})]}]
        cached = hits.cached_sealed_reference(previous,today)
        self.assertEqual(set(cached),{"100"})
        self.assertTrue(cached["100"]["cached"])
        self.assertEqual(cached["100"]["date"], "2026-12-16")
        self.assertNotIn("cached",quote)
        with self.assertRaises(RuntimeError):
            hits.guard_set_coverage(previous,[{"set":"BLB"}])
        hits.guard_set_coverage(previous,[{"set":"TRK"},{"set":"BLB"}])

    def test_catalog_shards(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = pathlib.Path(tmp) / "hits.json"
            hits.write_catalog([{"id":"p","set":"MH3","hits":[{"price":0.25}]}], out, "2026-10-17T00:00:00+00:00")
            meta = json.loads(out.read_text())
            data = json.loads((out.parent / "sets/MH3.json").read_text())
            self.assertEqual(meta["schemaVersion"], 2)
            self.assertNotIn("hits", meta["products"][0])
            self.assertEqual(data["hits"]["p"][0]["price"],0.25)
            self.assertEqual(meta["generatedAt"],data["generatedAt"])

    def test_unlisted_treatments_not_guessed(self):
        card = sample_card("a", "id-a", ["etched"])
        self.assertIsNone(hits.finish_for_sheet(card, "normal", False))
        self.assertEqual(hits.finish_for_sheet(card, "etched", True), "etched")
        self.assertEqual(hits.finish_for_sheet(
            sample_card("b", "id-b", ["nonfoil", "foil"]),
            "normal", True
        ), "foil")

    def test_sld_only_with_itemized_contents(self):
        record = {
            "cards": [sample_card("sld-card", "id-sld", ["foil", "nonfoil"])],
            "sealedProduct": [
                {"uuid": "drop-1", "name": "Secret Lair Drop: Test (Foil)",
                 "contents": {"card": [{"uuid": "sld-card", "set": "SLD", "foil": True}]}},
                {"uuid": "drop-2", "name": "Secret Lair Drop: Unknown",
                 "contents": None},
                {"uuid": "bundle-1", "name": "Secret Lair Bundle: Test",
                 "contents": {"card": [{"uuid": "sld-card", "set": "SLD", "foil": True}]}}
            ]
        }
        with patch.object(hits, "set_data", return_value=record):
            products = hits.collect_secret_lair({}, include_documented=False)
        self.assertEqual(len(products), 1)
        self.assertEqual(products[0]["_entries"], {("sld-card", "foil")})


    def test_historical_paper_boosters(self):
        listing = [
            {"code":"LEA","releaseDate":"1993-08-05","type":"core"},
            {"code":"LTR","releaseDate":"2023-06-23","type":"expansion"},
            {"code":"DGM","releaseDate":"2013-05-03","type":"expansion"},
            {"code":"JMP","releaseDate":"2020-07-17","type":"draft_innovation"},
            {"code":"ANA","releaseDate":"2018-09-27","type":"core","isOnlineOnly":True},
            {"code":"P","releaseDate":"2001-01-01","type":"promo"},
            {"code":"FUT","releaseDate":"2028-01-01","type":"expansion"},
        ]
        self.assertEqual(hits.historical_set_codes(listing,"2026-12-17"), {"MH3","LEA","LTR","DGM","JMP"})
        card = sample_card("old", "abc-old", ["nonfoil"])
        record = {"code":"LEA","name":"Limited Edition Alpha","cards":[card],
                  "booster":{"default":{"boosters":[{"contents":{"regular":1}}],
                                        "sheets":{"regular":{"cards":{"old":1}}}}}}
        product, = hits.collect_boosters(record, {"LEA":record})
        self.assertEqual(product["name"],"Booster")
        self.assertEqual(product["_entries"],{("old","nonfoil")})

    def test_unique_display_names_for_historical_variants(self):
        record = {"code":"LTR","name":"The Lord of the Rings: Tales of Middle-earth"}
        def label(config, kind, name):
            return hits.booster_display_name(record,config,kind,[{"kind":"pack","name":record["name"]+" "+name}])
        self.assertEqual(label("collector","COLLECTOR","Collector Booster Pack"),"Collector Booster")
        self.assertEqual(label("collector-special","COLLECTOR","Special Edition Collector Booster Pack"),"Special Edition Collector Booster")
        self.assertEqual(label("box-topper","DEFAULT","Box Topper Pack"),"Box Topper Pack")
        self.assertEqual(label("jumpstart-v2","JUMPSTART","Jumpstart Vol 2 Booster Pack"),"Jumpstart Vol 2 Booster")

    def test_nested_drop_deck_and_source_listed_bonus(self):
        card = dict(sample_card("main","abc-main",["foil","nonfoil"]), name="Main",number="1",setCode="SLD")
        bonus = dict(sample_card("bonus","abc-bonus",["foil"]),name="Bonus",number="2",setCode="SLD")
        record = {"code":"SLD","cards":[card, bonus], "decks":[
            {"name":"Fixed Drop (Foil)","code":"SLD","type":"Secret Lair Drop",
             "mainBoard":[{"uuid":"main","count":1,"isFoil":True}],
             "sealedProductUuids":["drop"]}], "sealedProduct":[
            {"uuid":"drop","name":"Secret Lair Drop Fixed (Foil)",
             "contents":{"deck":[{"set":"SLD","name":"Fixed Drop (Foil)"}],
                         "card":[{"uuid":"bonus","set":"SLD","foil":True}]}}]}
        raw = hits.collect_secret_lair({"SLD":record}, include_documented=False)
        product, = hits.make_catalog(raw,{})
        self.assertEqual(len(product["hits"]), 2)
        self.assertEqual(product["hits"][0]["name"],"Main")
        self.assertIsNone(product["hits"][0]["price"])
        self.assertEqual(product["hits"][1]["treatment"],"Source-listed additional card")
        self.assertTrue(all(c["finish"]=="foil" for c in product["hits"]))

    def test_documented_valentine_and_dune_fallback(self):
        forest = dict(sample_card("forest","abc-forest",["foil"]),name="Forest",number="572",setCode="SLD")
        record = {"cards":[forest],"sealedProduct":[{"uuid":"valentine",
                   "name":"Secret Lair Drop Valentine's Day 2021",
                   "identifiers":{"tcgplayerProductId":"232600"},
                   "contents":{"card":[{"uuid":"forest","set":"SLD","foil":True}]}}]}
        record["sealedProduct"].append({"uuid":"replacement","name":"Secret Lair Drop Valentine's Day 2021 Replacement Heliod Pack",
                                         "contents":{}})
        published = hits.make_catalog(hits.collect_secret_lair({"SLD":record}),{})
        valentine = next(p for p in published if p["id"]=="sld:valentine")
        self.assertEqual({h["number"] for h in valentine["hits"]},{"215","216","217","218","219","572"})
        self.assertEqual(valentine["sealedOffers"][0]["retailers"]["tcgplayer"]["url"],"https://www.tcgplayer.com/product/232600")
        self.assertIn("separately",valentine["contentsNote"])
        replacement = next(p for p in published if p["id"]=="sld:replacement")
        self.assertEqual([h["number"] for h in replacement["hits"]],["214"])
        self.assertEqual(replacement["hits"][0]["name"],"Heliod, Sun-Crowned")
        dune = [p for p in published if "Dune:" in p["name"]]
        self.assertEqual(len(dune),5)
        spice = next(p for p in dune if "Spice" in p["name"])
        self.assertEqual(len(spice["hits"]),6)
        self.assertTrue(all(h["price"] is None and h["image"] is None and h["finish"]=="foil" for h in spice["hits"]))
        self.assertEqual(spice["sealedOffers"],[])


if __name__ == "__main__":
    unittest.main()
