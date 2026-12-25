"""Run with python -m unittest discover -s tests -p test_rules.py."""

import json
import unittest
from itertools import permutations
from pathlib import Path

from rules import RULES, calculate


def example(**changes):
    return {
        "classId": "fighter", "backgroundId": "soldier", "speciesId": "dwarf",
        "base": {"str": 15, "dex": 14, "con": 13, "int": 12, "wis": 10, "cha": 8},
        "bonus": {"str": 2, "dex": 0, "con": 1, "int": 0, "wis": 0, "cha": 0},
        "skills": ["perception", "survival"], "armorId": "chain_shield",
        **changes,
    }


class FirstLevelTests(unittest.TestCase):
    def test_soldier(self):
        card = calculate(example())
        self.assertEqual((card["level"], card["pb"], card["hp"], card["ac"]), (1, 2, 13, 18))
        self.assertEqual((card["initiative"], card["speed"], card["passive"]), (2, 30, 12))
        self.assertEqual(card["saves"], {"str": 5, "dex": 2, "con": 4, "int": 1, "wis": 0, "cha": -1})
        self.assertEqual(card["skills"]["athletics"], 5)
        self.assertEqual(card["skills"]["intimidation"], 1)
        self.assertEqual(card["skills"]["survival"], 2)
        self.assertEqual(card["skills"]["stealth"], 2)
        self.assertEqual(card["gold"], 120)
        self.assertTrue(card["stealthDisadvantage"])

    def test_recomputes_all_derivatives_without_mutating_input(self):
        data = example(pb=90, hp=88, level=19, ac=40, gold=2000, proficient=["history"])
        self.assertEqual(calculate(data), calculate(example()))
        self.assertEqual(data, example(pb=90, hp=88, level=19, ac=40, gold=2000, proficient=["history"]))

    def test_alert_and_three_increases(self):
        card = calculate(example(
            backgroundId="criminal", speciesId="orc",
            bonus={"str": 0, "dex": 1, "con": 1, "int": 1, "wis": 0, "cha": 0},
            skills=["persuasion", "history"], armorId="leather",
        ))
        self.assertEqual(card["skills"]["stealth"], 4)
        self.assertEqual(card["skills"]["persuasion"], 1)
        self.assertEqual(card["initiative"], 4)
        self.assertEqual(card["passive"], 10)
        self.assertEqual(card["hp"], 12)
        self.assertFalse(card["stealthDisadvantage"])

    def test_unarmored_defense(self):
        barbarian = example(classId="barbarian", armorId="shield")
        self.assertEqual(calculate(barbarian)["ac"], 16)
        self.assertEqual(calculate({**barbarian, "armorId": "leather"})["ac"], 13)
        monk = example(classId="monk", skills=["acrobatics", "insight"], armorId="none",
                       base={"str": 8, "dex": 15, "con": 12, "int": 13, "wis": 14, "cha": 10})
        self.assertEqual(calculate(monk)["ac"], 14)
        with self.assertRaises(ValueError):
            calculate({**monk, "armorId": "shield"})

    def test_medium_caps_only_positive_dexterity(self):
        high = example(armorId="scale_shield", bonus={"str": 1, "dex": 2, "con": 0, "int": 0, "wis": 0, "cha": 0})
        self.assertEqual(calculate(high)["ac"], 18)
        self.assertEqual(calculate({**high, "armorId": "studded_shield"})["ac"], 17)
        low = example(armorId="scale", base={"str": 15, "dex": 8, "con": 13, "int": 12, "wis": 10, "cha": 14})
        self.assertEqual(calculate(low)["ac"], 13)
        self.assertEqual(calculate({**low, "armorId": "chain"})["ac"], 16)

    def test_heavy_armor_strength_threshold_uses_final_score(self):
        data = example(base={"str": 12, "dex": 14, "con": 13, "int": 15, "wis": 10, "cha": 8})
        data["bonus"].update(str=0, dex=2)
        self.assertEqual(calculate(data)["speed"], 20)
        data["bonus"].update(str=1, con=0)
        self.assertEqual(calculate(data)["speed"], 30)

    def test_missing_and_invalid_keys(self):
        for key in example():
            data = example()
            del data[key]
            with self.subTest(key=key), self.assertRaises(ValueError):
                calculate(data)
            for bad in (None, {}, [], "unknown", True):
                with self.subTest(key=key, bad=bad), self.assertRaises(ValueError):
                    calculate(example(**{key: bad}))
        with self.assertRaises(ValueError):
            calculate(None)

    def test_invalid_assignments(self):
        for field, change in (
            ("base", {"str": 14}), ("base", {"wis": 10.0}), ("base", {"luck": 18}),
            ("bonus", {"str": 3, "con": 0}), ("bonus", {"str": -1, "con": 4}),
            ("bonus", {"str": 0, "cha": 2}), ("bonus", {"con": True}), ("bonus", {"con": 0}),
        ):
            data = example()
            data[field].update(change)
            with self.subTest(field=field, change=change), self.assertRaises(ValueError):
                calculate(data)

    def test_invalid_skills_and_armor(self):
        for skills in (
            ["athletics", "perception"], ["survival", "survival"], ["history"],
            ["survival", "medicine"], ["survival", []], ["history", "survival", "insight"],
        ):
            with self.subTest(skills=skills), self.assertRaises(ValueError):
                calculate(example(skills=skills))
        with self.assertRaises(ValueError):
            calculate(example(classId="wizard", skills=["arcana", "medicine"]))

    def test_all_standard_presets(self):
        count = 0
        for cls_id, cls in RULES["classes"].items():
            for bg_id, bg in RULES["backgrounds"].items():
                available = [s for s in cls["skills"] if s not in bg["skills"]]
                choices = available[:cls["skillCount"]]
                for species_id in RULES["species"]:
                    for armor_id in cls["armor"]:
                        for values in [*permutations([2, 1, 0]), (1, 1, 1)]:
                            bonus = dict.fromkeys(RULES["abilities"], 0)
                            bonus.update(zip(bg["abilities"], values))
                            result = calculate(example(
                                classId=cls_id, backgroundId=bg_id, speciesId=species_id,
                                base=cls["recommended"], bonus=bonus, skills=choices, armorId=armor_id,
                            ))
                            self.assertEqual(len(result["skills"]), 18)
                            self.assertEqual(len(result["proficient"]), cls["skillCount"] + 2)
                            self.assertGreaterEqual(result["gold"], 0)
                            expected_hp = (cls["hitDie"] + result["mods"]["con"]
                                           + (species_id == "dwarf") + 2 * (bg_id == "farmer"))
                            self.assertEqual(result["hp"], expected_hp)
                            count += 1
        self.assertEqual(count, 115_360)

    def test_origins(self):
        farmer = calculate(example(
            backgroundId="farmer", skills=["perception", "insight"], armorId="none",
        ))
        self.assertEqual(farmer["hp"], 15)
        guard = calculate(example(
            backgroundId="guard", skills=["acrobatics", "insight"],
            bonus={"str": 2, "dex": 0, "con": 0, "int": 1, "wis": 0, "cha": 0},
        ))
        self.assertEqual((guard["initiative"], guard["passive"]), (4, 12))
        artisan = calculate(example(
            backgroundId="artisan", bonus={"str": 2, "dex": 1, "con": 0, "int": 0, "wis": 0, "cha": 0},
        ))
        self.assertEqual(artisan["gold"], 137)


class CatalogTests(unittest.TestCase):
    def test_multiclass_groups_and_training(self):
        cls = RULES["classes"]
        self.assertEqual(len(cls), 12)
        self.assertEqual(cls["fighter"]["multiclass"], [["str", "dex"]])
        self.assertEqual(cls["paladin"]["multiclass"], [["str"], ["cha"]])
        self.assertEqual(cls["ranger"]["multiclass"], [["dex"], ["wis"]])
        self.assertEqual(cls["warlock"]["caster"], "pact")
        self.assertEqual(cls["wizard"]["spellAbility"], "int")
        self.assertEqual(cls["barbarian"]["multiclassArmor"], ["shield"])
        for key, c in cls.items():
            self.assertNotIn("heavy", c["multiclassArmor"])
            self.assertLessEqual(set(c["multiclassArmor"]), set(c["armorProficiencies"]))
            self.assertEqual(c["multiclassSkills"], int(key in ("bard", "rogue", "ranger")))
            self.assertEqual(bool(c["caster"]), bool(c["spellAbility"]))
            self.assertTrue(all(set(group) <= RULES["abilities"].keys() for group in c["multiclass"]))

    def test_species_and_lineages(self):
        species = RULES["species"]
        self.assertEqual(len(species), 10)
        self.assertEqual(sum(len(s["lineages"]) for s in species.values()), 24)
        self.assertEqual(len(species["human"]["skillOptions"]), 18)
        self.assertEqual(set(species["human"]["featOptions"]), RULES["originFeats"].keys())
        self.assertEqual(set(species["elf"]["skillOptions"]), {"insight", "perception", "survival"})
        self.assertEqual(species["elf"]["lineages"]["wood"]["speed"], 35)
        self.assertEqual(species["elf"]["lineages"]["drow"]["darkvision"], 120)
        self.assertEqual(species["dragonborn"]["lineages"]["bronze"]["resistance"], "lightning")
        self.assertEqual(species["tiefling"]["lineages"]["infernal"]["spells"]["3"], ["hellish_rebuke"])
        self.assertEqual(species["aasimar"]["spellAbilities"], ["cha"])

    def test_background_data(self):
        self.assertEqual(len(RULES["backgrounds"]), 16)
        for bg in RULES["backgrounds"].values():
            feat = RULES["originFeats"][bg["featId"]]
            self.assertEqual(bg["feat"], feat["name"])
            self.assertEqual(len(set(bg["abilities"])), 3)
            self.assertEqual(len(set(bg["skills"])), 2)
            for effect in ("hpPerLevel", "initiativeProficiency", "skillCount", "discountPercent"):
                self.assertEqual(bg[effect], feat[effect])

    def test_armor_combinations(self):
        armor = RULES["armor"]
        self.assertEqual(len(armor), 26)
        self.assertEqual(armor["plate"]["cost"], 1500)
        self.assertNotIn("plate", RULES["classes"]["fighter"]["armor"])
        self.assertIn("splint", RULES["classes"]["fighter"]["armor"])
        for key, item in armor.items():
            if item["shield"]:
                continue
            other = armor["shield" if key == "none" else key + "_shield"]
            self.assertEqual(item["base"], other["base"])
            self.assertEqual(item["cost"] + 10, other["cost"])
            self.assertEqual(item["weight"] + 6, other["weight"])
            self.assertTrue(other["shield"])

    def test_glossary_labels(self):
        path = Path(__file__).resolve().parents[1] / "data" / "terms.json"
        terms = json.loads(path.read_text(encoding="utf-8-sig"))
        labels = set()
        for row in terms.values():
            self.assertTrue(row["description"].strip())
            for label in [row["name"], *row["aliases"]]:
                normalized = label.casefold().replace("ё", "е")
                self.assertNotIn(normalized, labels)
                labels.add(normalized)
        for group, expected in (("Характеристики", 6), ("Навыки", 18), ("Состояния", 15),
                                ("Типы урона", 13), ("Свойства оружия", 10), ("Мастерство оружия", 8)):
            self.assertEqual(sum(r["kind"] == group for r in terms.values()), expected)
        for key, skill in RULES["skills"].items():
            self.assertEqual(terms[key]["name"], skill["name"])
        for word in ("психический урон", "ловкость рук", "ловкость", "кз", "оз", "сил", "бм", "настройка"):
            self.assertIn(word, labels)
