"""Public catalogs must stay complete, self-contained and safe to serve as JSON."""

from collections import Counter, defaultdict
import json
from pathlib import Path
import unittest


DATA = Path(__file__).resolve().parents[1] / "data"


def unique_keys(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("Duplicate JSON key")
    return result


def read(name):
    return json.loads((DATA / name).read_text(encoding="utf-8"), object_pairs_hook=unique_keys)


SPELLS = read("spells.json")
ITEMS = read("items.json")


class CatalogTests(unittest.TestCase):
    def test_public_shape(self):
        for catalog in (SPELLS, ITEMS):
            self.assertEqual(len({r["name"] for r in catalog.values()}), len(catalog))
            for key, row in catalog.items():
                self.assertRegex(key, r"^[a-z][a-z0-9_]{0,99}$")
                self.assertNotIn(key, {"prototype", "constructor"})
                self.assertIn(row["source"], {"srd", "phb", "tm"})
                self.assertIs(type(row["page"]), int)
                self.assertGreater(row["page"], 0)

            def check(value):
                if isinstance(value, dict):
                    for field, part in value.items():
                        self.assertNotIn(field, {"body", "description", "block", "text", "uri", "pdf_id"})
                        check(part)
                elif isinstance(value, list):
                    for part in value:
                        check(part)
                elif isinstance(value, str):
                    self.assertLessEqual(len(value), 100)
                    self.assertNotRegex(value, r"(?i)(?:file:|[a-z]:[\\/]|https?:|<|>|\btts\b|[\r\n])")
            check(catalog)

    def test_spell_sources_and_classes(self):
        self.assertEqual(Counter(x["source"] for x in SPELLS.values()), {"phb": 52, "srd": 339})
        self.assertEqual(Counter(c for x in SPELLS.values() for c in x["classes"]), {
            "wizard": 242, "sorcerer": 150, "bard": 140, "druid": 135,
            "cleric": 117, "warlock": 91, "ranger": 61, "paladin": 51,
        })
        self.assertEqual({x["level"] for x in SPELLS.values()}, set(range(10)))
        self.assertEqual(sum(len(s.get("materials", [])) for s in SPELLS.values()), 245)
        for spell in SPELLS.values():
            self.assertEqual(spell["kind"], "spell")
            self.assertEqual(spell["classes"], sorted(spell["classPages"]))
            self.assertEqual(bool(spell.get("materials")), "M" in spell["components"])
            self.assertIs(type(spell["concentration"]), bool)
            self.assertIs(type(spell["ritual"]), bool)
            for reagent in spell.get("materials", []):
                self.assertLessEqual(len(reagent["name"]), 45)
                self.assertGreater(reagent["quantity"], 0)
            for step in spell.get("perSlot", []):
                self.assertEqual(step["above"], spell["level"])
            for field in ("damage", "healing"):
                if field + "ByCase" in spell:
                    self.assertEqual(spell[field], next(iter(spell[field + "ByCase"].values())))
        self.assertEqual(SPELLS["flaming_sphere"]["school"], "Вызов")
        self.assertEqual(SPELLS["flaming_sphere"]["phbSchool"], "Воплощение")
        self.assertIn("sorcerer", SPELLS["mind_spike"]["classes"])

    def test_spells_and_scaling(self):
        fireball = SPELLS["fireball"]
        self.assertEqual((fireball["damage"], fireball["rangeFt"], fireball["saves"]), ("8d6", 150, ["dex"]))
        self.assertEqual(fireball["dimensionsFt"]["radius"], 20)
        self.assertEqual(fireball["perSlot"][0], dict(kind="dice", above=3, add=1, sides=6, damageType="fire"))
        self.assertEqual(SPELLS["cure_wounds"]["healing"], "2d8+mod")
        self.assertEqual(SPELLS["magic_missile"]["damage"], "1d4+1")
        self.assertEqual(SPELLS["acid_arrow"]["damageByCase"], {"попадание": "4d4", "затем": "2d4"})
        self.assertEqual(SPELLS["eldritch_blast"]["cantripScale"]["levels"], [5, 11, 17])

    def test_item_coverage_and_values(self):
        self.assertEqual(Counter(i["kind"] for i in ITEMS.values()), {
            "magic": 1800, "gear": 289, "weapon": 38, "armor": 13, "service": 47, "treasure": 128,
        })
        self.assertEqual(len({i["family"] for i in ITEMS.values() if "family" in i}), 350)
        self.assertEqual(sum(len(i.get("contains", [])) for i in ITEMS.values()), 64)
        for item in ITEMS.values():
            self.assertGreater(item["quantity"], 0)
            for k in ("price", "weight"):
                if k in item:
                    self.assertIn(type(item[k]), (int, float))
                    self.assertGreaterEqual(item[k], 0)
            if item["kind"] == "magic":
                self.assertIs(type(item["attunement"]), bool)
            for f in ("ammoId", "baseId"):
                if f in item:
                    self.assertIn(item[f], ITEMS)
            for spell in item.get("spellCandidates", []) + item.get("relatedSpells", []):
                self.assertIn(spell, SPELLS)
            for part in item.get("contains", []):
                self.assertIn(part["id"], ITEMS)
                self.assertGreater(part["quantity"], 0)
        self.assertEqual(ITEMS["shield"]["shieldBonus"], 2)
        self.assertEqual(ITEMS["chain_mail"]["strength"], 13)
        self.assertEqual(ITEMS["handaxe"]["price"], 5)
        self.assertEqual(ITEMS["arrows"]["quantity"], 20)
        self.assertEqual(ITEMS["dagger_plus_1"]["baseId"], "dagger")
        self.assertIn("fireball", ITEMS["spell_scroll_3"]["spellCandidates"])
        self.assertNotIn("price", ITEMS["wand_of_orcus"])

    def test_recipes(self):
        recipes = [r for i in ITEMS.values() for r in i.get("craft", [])]
        self.assertEqual(Counter(r["source"] for r in recipes), {"phb": 184, "tm": 1775})
        for recipe in recipes:
            for tool in recipe.get("tools", []) + ([recipe["tool"]] if "tool" in recipe else []):
                self.assertIn(tool, ITEMS)
            if "days" in recipe:
                self.assertGreater(recipe["days"], 0)
        for key, days, cost in (("potion_of_healing", 1, 25), ("spell_scroll_9", 120, 50000),
                                ("dagger_plus_1", 10, 200), ("longsword", 2, 7.5)):
            self.assertEqual((ITEMS[key]["craft"][0]["days"], ITEMS[key]["craft"][0]["cost"]), (days, cost))

    def test_d100_tables(self):
        # Multiple variants of the same rolled result must not add extra probability.
        tables = defaultdict(set)
        for item in ITEMS.values():
            for roll in item.get("loot", []):
                tables[roll["theme"], item["rarity"]].add((roll["min"], roll["max"]))
        self.assertEqual(len(tables), 20)
        self.assertEqual(sum(len(table) for table in tables.values()), 544)
        for table in tables.values():
            rolls = sorted(n for low, high in table for n in range(low, high + 1))
            self.assertEqual(rolls, list(range(1, 101)))
