"""Run with python -m unittest discover -s tests -p test_rules.py."""

import unittest
from itertools import permutations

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
                            self.assertEqual(result["hp"], cls["hitDie"] + result["mods"]["con"] + (species_id == "dwarf"))
                            count += 1
        self.assertGreaterEqual(count, 3192)
