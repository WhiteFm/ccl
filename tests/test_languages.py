"""Permanent language grants, independent choices and browser/server parity."""

import json
import shutil
import subprocess
import unittest
from copy import deepcopy
from itertools import permutations
from pathlib import Path

from rules import RULES, calculate


def character(first, level=1, **options):
    cls = RULES["classes"][first]
    levels = options.pop("levels", {first: level})
    build = dict(levels=levels, levelOrder=[k for k, n in levels.items() for _ in range(n)],
                 subclasses={}, lineage="", size="medium", spellAbility="", speciesSkill="",
                 originFeat="", extraSkills=[], multiclassSkills={}, increases={}, feats={},
                 spells=[], items=[])
    build.update(options)
    return {
        "classId": first, "speciesId": "dwarf", "backgroundId": "soldier", "armorId": "none",
        "base": dict(str=8, dex=14, con=12, int=13, wis=15, cha=10),
        "bonus": dict(str=2, dex=0, con=1, int=0, wis=0, cha=0),
        "skills": [k for k in cls["skills"] if k not in ("athletics", "intimidation")][:cls["skillCount"]],
        "build": build,
    }


def combined(**options):
    return character("rogue", levels={"rogue": 1, "druid": 1, "ranger": 2},
                     multiclassSkills={"ranger": ["nature"]}, **options)


def rejected():
    for value in (None, 42, False, [], "rogue", {"druid": []}, {"creation": []}, {"__proto__": []},
                  {"constructor": []}, {"fighter": ["lang_elvish"]}, {"rogue": ["lang_orc", "lang_giant"]},
                  {"rogue": ["lang_common"]}, {"rogue": ["lang_thieves_cant"]},
                  {"rogue": ["lang_druidic"]}, {"ranger": ["lang_druidic"]},
                  {"ranger": ["lang_thieves_cant"]}, {"ranger": ["lang_orc", "lang_orc"]},
                  {"ranger": ["lang_orc", "lang_elvish", "lang_goblin"]},
                  {"ranger": ["lang_sylvan"], "rogue": ["lang_sylvan"]}):
        yield combined(languageChoices=value)
    for value in (None, False, "lang_giant", 1, {}, [False], [True], [None], [1], [{}], [[]],
                  ["constructor"], ["unknown"], ["__proto__"], ["lang_giant"]):
        yield combined(languages=["lang_giant"], languageChoices={"rogue": value})
    yield character("wizard", languageChoices={"rogue": ["lang_goblin"]})
    yield character("ranger", languageChoices={"ranger": ["lang_druidic"]})
    yield character("rogue", levels={"rogue": 1, "ranger": 1}, languageChoices={"ranger": []})
    yield character("druid", languageSources={"lang_sylvan": "pc_02"})
    yield character("rogue", languageRemaining=20)


class LanguageTests(unittest.TestCase):
    def test_legacy_and_initial_language_sources(self):
        for cls in RULES["classes"]:
            data = character(cls)
            del data["build"]
            original = deepcopy(data)
            stats = calculate(data)
            expected = {"lang_common": "pc_02"}
            if cls == "druid":
                expected["lang_druidic"] = "cf_cls_druid_01_01"
            elif cls == "rogue":
                expected["lang_thieves_cant"] = "cf_cls_rogue_01_03"
            self.assertEqual(stats["languageSources"], expected, cls)
            self.assertEqual(stats["languages"], list(expected))
            self.assertEqual(stats["languageRemaining"], 3 if cls == "rogue" else 2)
            self.assertEqual(data, original)

    def test_class_level_not_total_and_no_repeat_grants(self):
        for order in permutations(("rogue", "ranger", "druid")):
            for n in (1, 2, 3):
                data = character(order[0], levels={c: n if c == "ranger" else 1 for c in order},
                                 languages=["lang_common_sign_language", "lang_dwarvish"])
                source = calculate(data)
                self.assertEqual(source["languageRemaining"], 1 if n == 1 else 3)
                self.assertEqual(set(source["languages"]), {
                    "lang_common", "lang_thieves_cant", "lang_druidic", "lang_common_sign_language",
                    "lang_dwarvish"})
        for cls, count in (("rogue", 3), ("ranger", 4), ("druid", 2)):
            self.assertEqual(calculate(character(cls, 20))["languageRemaining"], count)

    def test_permitted_choices_include_rare_languages(self):
        catalog = set(RULES["languages"]) - {"lang_common"}
        for key in catalog - {"lang_thieves_cant"}:
            stats = calculate(character("rogue", languageChoices={"rogue": [key]}))
            self.assertEqual(stats["languageSources"][key], "cf_cls_rogue_01_03")
        for pair in permutations(catalog, 2):
            stats = calculate(character("ranger", 2, languageChoices={"ranger": list(pair)}))
            for key in pair:
                self.assertEqual(stats["languageSources"][key], "cf_cls_ranger_02_01")

    def test_partial_choices_are_advisory_and_do_not_mutate_input(self):
        card = combined(languages=["lang_dwarvish", "lang_giant"],
                        languageChoices={"rogue": ["lang_sylvan"], "ranger": ["lang_gnomish"]})
        original = deepcopy(card)
        stats = calculate(card)
        self.assertEqual(card, original)
        self.assertEqual(stats["pending"], [])
        self.assertEqual(stats["languageRemaining"], 1)
        self.assertTrue(any("Языки" in message for message in stats["warnings"]))
        card["build"]["languageChoices"]["ranger"].append("lang_deep_speech")
        full = calculate(card)
        self.assertEqual(full["languageRemaining"], 0)
        self.assertEqual(len(set(full["languages"])), 8)
        self.assertFalse(any("Языки" in message for message in full["warnings"]))

    def test_rejects_duplicate_unearned_and_invalid_choices(self):
        for data in rejected():
            with self.subTest(data=data), self.assertRaises(ValueError):
                calculate(data)

    @unittest.skipUnless(shutil.which("node"), "Requires Node.js")
    def test_browser_server_parity(self):
        cards = [combined(languages=["lang_orc", "lang_common_sign_language"],
                          languageChoices={"rogue": ["lang_celestial"], "ranger": ["lang_abyssal", "lang_giant"]}),
                 combined(), character("rogue"), character("druid"), character("ranger", 1)]
        for pair in permutations(set(RULES["languages"]) - {"lang_common"}, 2):
            cards.append(character("ranger", 2, languageChoices={"ranger": list(pair)}))
        script = """
import {readFileSync as read} from 'node:fs';
import {strict as assert} from 'node:assert';
import {calculate,setBooks} from './static/demo.js';
const load = name => JSON.parse(read('data/'+name+'.json','utf8').replace(/^\\uFEFF/,''));
const rules = load('rules');
setBooks(Object.fromEntries(['classes','feats','items','spells'].map(k => [k,load(k)])));
const [good,bad] = JSON.parse(read(0,'utf8'));
for (const [data,expected] of good) assert.deepEqual(calculate(data,rules),expected);
for (const data of bad) assert.throws(()=>calculate(data,rules),e=>e.constructor===Error);
"""
        rows = [[(d, calculate(d)) for d in cards], list(rejected())]
        result = subprocess.run([shutil.which("node"), "--input-type=module", "-e", script],
                                cwd=Path(__file__).resolve().parents[1], encoding="utf-8",
                                input=json.dumps(rows, ensure_ascii=False), capture_output=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stderr)
