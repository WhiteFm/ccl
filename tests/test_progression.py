"""Reference cases and full Python/JavaScript result comparisons for the CCL builder."""

import json
import shutil
import subprocess
import unittest
from itertools import permutations
from pathlib import Path

from rules import BOOKS, RULES, calculate, validate_prepared


def example(first="fighter", level=1, **changes):
    cls = RULES["classes"][first]
    plan = dict(levels={first: level}, subclasses={}, lineage="", size="medium",
                spellAbility="", speciesSkill="", originFeat="", extraSkills=[],
                multiclassSkills={}, increases={}, feats={}, spells=[], items=[])
    plan.update(changes)
    if "levelOrder" not in plan:
        plan["levelOrder"] = [key for key, n in plan["levels"].items() if type(n) is int for _ in range(n)]
    return {
        "classId": first, "speciesId": "dwarf", "backgroundId": "soldier", "armorId": "none",
        "base": {"str": 15, "dex": 14, "con": 12, "int": 13, "wis": 8, "cha": 10},
        "bonus": {"str": 2, "dex": 0, "con": 1, "int": 0, "wis": 0, "cha": 0},
        "skills": [k for k in cls["skills"] if k not in ("athletics", "intimidation")][:cls["skillCount"]],
        "build": plan,
    }


def prepared_cases():
    wizard = ["magic_missile", "mage_armor", "silent_image", "witch_bolt"]
    cleric = ["bless", "healing_word", "cure_wounds"]
    cantrips = ["acid_splash", "fire_bolt", "mage_hand"]

    def mark(d, selected):
        d["build"]["spells"] = list(dict.fromkeys(selected))
        d["play"] = dict(prepared=selected, xp=0, damage=0, tempHp=0, slots=[0]*9, pactSpent=0, uses={})
        return d

    yield mark(example("wizard"), cantrips + wizard), True
    yield mark(example("wizard"), cantrips + ["light"]), False
    yield mark(example("wizard"), wizard + ["detect_magic"]), False
    yield mark(example("wizard"), ["detect_magic", "detect_magic"]), False
    yield mark(example("ranger"), ["hunter_s_mark", "cure_wounds", "longstrider"]), True
    # A noncaster may have a spell granted by their lineage.
    yield mark({**example(lineage="wood", speciesSkill="insight", spellAbility="int"),
                "speciesId": "elf"}, ["druidcraft"]), True
    # A shared spell picked first must move to Cleric to fit all four Wizard-only choices.
    for picks, valid in [
        (["detect_magic"] + wizard + cleric, True),
        (wizard + cleric + ["detect_magic"], True),
        (wizard + ["shield"], False),
        (cantrips + ["light"], True),
        (cantrips + ["chill_touch"], False),
    ]:
        d = example("wizard", levels={"wizard": 1, "cleric": 1})
        d["base"].update(wis=15, str=8)
        yield mark(d, picks), valid


SORCERER = BOOKS["classes"]["sorcerer"]
BATTLE = BOOKS["classes"]["fighter"]["subclasses"]["battle_master"]
METAMAGIC = [f["id"] for f in SORCERER["features"] if f.get("option") == "metamagic"]
MANEUVERS = [f["id"] for f in BATTLE["features"] if f.get("option") == "maneuver"]


LANGUAGES = [key for key, lang in RULES["languages"].items() if lang["category"] == "standard" and not lang["initial"]]


def invalid():
    yield example("wizard", terrain="arid")
    yield example("wizard", starMap=True)
    yield example("druid", 3, subclasses={"druid": "circle_of_the_land"}, terrain="forest")
    yield example("druid", 3, subclasses={"druid": "circle_of_the_stars"}, starMap=1)
    for picks in (None, {}, "lang_giant", False, 2, ["unknown"], ["constructor"], ["__proto__"],
                  [None], [1], [True], [{}], [["lang_giant"]], LANGUAGES[:3]):
        yield example(languages=picks)
    for key in RULES["languages"]:
        yield example(languages=[key, key] if key in LANGUAGES else [key])
    yield example("wizard", 1, scholar="arcana")
    yield example("wizard", 2, scholar="athletics")
    yield example("wizard", 2, scholar=None)
    for picks in (None, {}, "all", [None], [["invalid"]], ["__proto__"], MANEUVERS[:1],
                  METAMAGIC[:3], METAMAGIC[:1] * 2, [SORCERER["features"][0]["id"]]):
        yield example("sorcerer", 2, metamagic=picks)
    for picks in (None, {}, "all", [False], [["invalid"]], ["constructor"], METAMAGIC[:1],
                  MANEUVERS[:4], MANEUVERS[:1] * 2, [BATTLE["features"][0]["id"]]):
        yield example("fighter", 3, subclasses={"fighter":"battle_master"}, maneuvers=picks)
    yield example("sorcerer", 1, metamagic=METAMAGIC[:1])
    yield example("fighter", 20, subclasses={"fighter":"champion"}, maneuvers=MANEUVERS[:1])
    yield example("fighter", 20, maneuvers=MANEUVERS[:1])
    for kit in ("", "unknown", "constructor", None, True, 1, [], {}):
        yield example(wornArmorId=kit)
    yield example("wizard", wornArmorId="shield")
    yield example("wizard", wornArmorId="leather")
    yield {**example("wizard", wornArmorId="none"), "armorId":"leather"}
    yield {**example(wornArmorId="none"), "armorId":"plate_shield"}
    for hp in (None, [], {"1": 8}, {"21": 2}, {"02": 4}, {"3": 3}, {"2": True}, {"2": "1"},
               {"2": -1}, {"2": 0}, {"2": 7}, {"2": 2.5}):
        yield example(levels={"fighter":1, "wizard":1}, hpRolls=hp)
    for changes in [
        {"fightingStyles": None}, {"expertise": "stealth"}, {"fightingStyles": ["alert"]},
        {"fightingStyles": ["defense","archery"]}, {"expertise": ["athletics"]},
        {"levelOrder": []}, {"levelOrder": ["wizard"]}, {"levelOrder": [1]},
        {"levels": {"fighter": 1, "wizard": 1}, "levelOrder": ["wizard", "fighter"]},
        {"levels": {"fighter": 1, "wizard": 1}, "levelOrder": ["fighter", "fighter"]},
        {"levels": {}}, {"levels": {"fighter": 0}}, {"levels": {"fighter": 21}},
        {"levels": {"fighter": "2"}}, {"levels": {"fighter": True}}, {"levels": {"wizard": 1}},
        {"levels": {"fighter": 20, "wizard": 1}}, {"levels": {"fighter": 1, "bard": 1}},
        {"levels": {"fighter": 1, "monk": 1}}, {"levels": {"fighter": 1, "unknown": 1}},
        {"subclasses": {"fighter": "champion"}}, {"subclasses": {"fighter": None}},
        {"subclasses": {"wizard": "diviner"}}, {"subclasses": {"fighter": "evoker"}, "levels": {"fighter": 3}},
        {"lineage": "wood"}, {"size": "tiny"}, {"spellAbility": "wis"}, {"speciesSkill": "perception"},
        {"originFeat": "tough"}, {"extraSkills": ["deception"]}, {"multiclassSkills": {"fighter": []}},
        {"levels":{"fighter":1,"rogue":1}, "multiclassSkills":{"rogue":None}},
        {"multiclassSkills": {"bard": ["arcana"]}}, {"feats": {"fighter-4": "alert"}},
        {"increases": {"fighter-4": {"str": 1}}}, {"spells": ["fireball"]}, {"spells": [None]},
        {"items": [{"id": "dagger", "qty": 2}]}, {"items": [{"id": "dagger", "qty": 2, "attuned": True}]},
        {"items": [{"id": "dagger", "qty": 0, "attuned": False}]},
        {"items": [{"id": "dagger", "qty": True, "attuned": False}]},
        {"items": [{"id": "dagger", "qty": 1, "attuned": 0}]},
        {"items": [{"id": "dagger", "qty": 1, "attuned": False}] * 2},
        {"items": [{"id": "constructor", "qty": 1, "attuned": False}]},
        {"items": [{"id": "dagger", "qty": 1, "attuned": False, "magic": True}]},
        {"items": [None]}, {"items": {}}, {"items": None}, {"gold": 3},
    ]:
        yield example(**changes)
    for changes in [
        {"increases": {"fighter-4": {"dex": 0}}}, {"increases": {"fighter-4": {"str": 3}}},
        {"increases": {"fighter-4": {"str": 2}, "fighter-6": {"str": 2}}},
        {"increases": {"fighter-4": {"dex": True}}}, {"increases": {"fighter-4": {"foo": 1}}},
        {"feats": {"fighter-4": "alert", "fighter-6": "alert"}}, {"feats": {"fighter-4": "war_caster"}},
        {"feats": {"fighter-4": "boon_of_speed"}}, {"feats": {"fighter-4": "unknown"}},
        {"feats": {"fighter-4": "tough"}, "increases": {"fighter-4": {"con": 1}}},
        {"feats": {"fighter-4": "speedy"}, "increases": {"fighter-4": {"str": 1}}},
    ]:
        yield example(level=6, **changes)
    yield example("wizard", 4, spells=["fireball"])
    yield example("rogue", 1, expertise=["athletics","athletics"])
    yield example("rogue", 1, expertise=["nature"])
    yield example("fighter", 7, subclasses={"fighter":"champion"}, fightingStyles=["defense","defense"])
    yield example("wizard", 5, spells=["fireball", "fireball"])
    yield example("wizard", 5, spells=["cure_wounds"])
    yield example("fighter", levels={"fighter": 4, "wizard": 15}, feats={"fighter-4": "boon_of_speed"})
    yield example("fighter", levels={"fighter": 4, "wizard": 1}, feats={"fighter-4": "war_caster"})
    yield {**example("wizard", levels={"wizard": 2, "fighter": 2}), "armorId": "chain_shield"}
    yield {**example(), "build": None}
    yield {**example(), "build": {}}
    yield {**example(originFeat="savage_attacker"), "speciesId": "human"}
    yield {**example(speciesSkill="athletics"), "speciesId": "human"}
    attuned = [key for key, item in BOOKS["items"].items() if item.get("attunement")]
    yield example(items=[dict(id=k, qty=1, attuned=True) for k in attuned[:4]])


def half_classes():
    # Soldier grants +1 STR, +2 DEX. Both multiclass requirements are met.
    d = example("paladin", levels={"paladin": 1, "ranger": 1})
    d["base"] = dict(str=12, dex=14, con=10, int=8, wis=13, cha=15)
    d["bonus"] = dict(str=1, dex=2, con=0, int=0, wis=0, cha=0)
    return d


def valid():
    for terrain in ("temperate", "tropical", "arid", "polar"):
        yield example("druid", 3, subclasses={"druid": "circle_of_the_land"}, terrain=terrain)
    for held in (True, False):
        yield example("druid", 3, subclasses={"druid": "circle_of_the_stars"}, starMap=held)
    for count in range(3):
        for picks in permutations(LANGUAGES, count):
            yield example(languages=list(picks))
    yield half_classes()
    yield example("wizard", 2, scholar="arcana")
    yield example("sorcerer", 2, metamagic=METAMAGIC[:2])
    yield example("sorcerer", 17, metamagic=METAMAGIC[-6:])
    yield example("fighter", 15, subclasses={"fighter":"battle_master"}, maneuvers=MANEUVERS[-9:])
    yield example("wizard", 1, metamagic=[], maneuvers=[])
    yield {**example(wornArmorId="plate_shield"), "armorId":"leather"}
    yield {**example(wornArmorId="none"), "armorId":"chain_shield"}
    yield example("wizard", levels={"wizard": 1, "fighter": 1}, wornArmorId="scale_shield")
    yield example("wizard", 4, feats={"wizard-4":"lightly_armored"}, wornArmorId="leather_shield")
    yield example(level=1, hpRolls={})
    yield example(levels={"fighter":4,"wizard":1}, levelOrder=["fighter","wizard"] + ["fighter"]*3,
                  hpRolls={"2":6,"3":1}, increases={"fighter-4":{"con":1}})
    yield {**example(level=3, hpRolls={"2":1,"3":2}), "speciesId":"orc",
           "base":{"str":15,"dex":14,"con":8,"int":13,"wis":12,"cha":10},
           "bonus":{"str":2,"dex":1,"con":0,"int":0,"wis":0,"cha":0}}
    for key in RULES["classes"]:
        for n in range(1, 21):
            yield example(key, n)
            if n >= 3:
                for sub in BOOKS["classes"][key]["subclasses"]:
                    yield example(key, n, subclasses={key: sub})
    for key, species in RULES["species"].items():
        for lineage in (list(species["lineages"]) or [""]):
            for size in species["sizes"]:
                data = example(level=5, size=size, lineage=lineage)
                data["speciesId"] = key
                yield data
    yield {**example(originFeat="alert", speciesSkill="religion"), "speciesId": "human"}
    yield example("wizard", levels={"wizard": 3, "fighter": 5, "rogue": 1},
                  multiclassSkills={"rogue": ["stealth"]}, spells=["shield"])
    yield example("wizard", 5, spells=["fireball"])
    yield example("rogue", 1, expertise=["athletics","intimidation"])
    yield {**example(fightingStyles=["defense"]), "armorId":"chain_shield"}
    yield example("fighter", levels={"wizard": 15, "fighter": 4}, feats={"fighter-4": "boon_of_speed"},
                  levelOrder=["fighter"] * 3 + ["wizard"] * 15 + ["fighter"])
    yield example("fighter", levels={"fighter": 4, "wizard": 1}, feats={"fighter-4": "war_caster"},
                  levelOrder=["fighter"] * 3 + ["wizard", "fighter"])
    yield example(level=6, feats={"fighter-4": "tough"}, increases={"fighter-6": {"con": 2}})
    yield {**example(level=4, feats={"fighter-4": "speedy"}, increases={"fighter-4": {"dex": 1}}),
           "armorId":"chain_shield"}
    yield {**example(items=[dict(id="dagger", qty=2, attuned=False)]), "armorId": "chain_shield"}
    yield example("fighter", 4, subclasses={"fighter": "eldritch_knight"}, spells=["shield"])


class ProgressionTests(unittest.TestCase):
    def test_conditional_grants_follow_terrain_and_held_map(self):
        def granted(subclass, **opts):
            return calculate(example("druid", 3, subclasses={"druid": subclass}, **opts))["grantedSpells"]
        self.assertIn("burning_hands", granted("circle_of_the_land", terrain="arid"))
        self.assertNotIn("burning_hands", granted("circle_of_the_land", terrain="polar"))
        self.assertIn("guiding_bolt", granted("circle_of_the_stars", starMap=True))
        self.assertNotIn("guiding_bolt", granted("circle_of_the_stars", starMap=False))
        self.assertNotIn("guiding_bolt", granted("circle_of_the_stars"))

    def test_initial_languages_optional_and_distinct(self):
        self.assertEqual(len(LANGUAGES), 9)
        old = calculate(example("wizard"))
        self.assertNotIn("languages", old)
        self.assertEqual(old["warnings"], [])
        for picks in ([], ["lang_common_sign_language"], ["lang_elvish", "lang_dwarvish"]):
            s = calculate(example("wizard", languages=picks))
            self.assertEqual(s["languages"], ["lang_common", *picks])
            self.assertEqual(s["pending"], [])
            self.assertEqual(bool(s["warnings"]), len(picks) < 2)

    def test_eldritch_knight_cantrip_progression(self):
        for level in range(3, 21):
            knight = example("fighter", level, subclasses={"fighter": "eldritch_knight"})
            casting = calculate(knight)["spellcasting"]["fighter"]
            self.assertEqual(casting["cantrips"], 2 if level < 10 else 3)

    def test_academic_expertise_and_joint_half_casters(self):
        mage = calculate(example("wizard", 2, scholar="arcana"))
        self.assertEqual(mage["skills"]["arcana"], mage["mods"]["int"] + 2 * mage["pb"])
        self.assertEqual(calculate(half_classes())["slots"], [2] + [0] * 8)

    def test_manual_hit_dice_follow_level_order_and_recompute_constitution(self):
        old = example("wizard", 20)
        self.assertEqual(calculate(old), calculate(example("wizard", 20, hpRolls={})))
        d = example(levels={"fighter":4, "wizard":1}, levelOrder=["fighter","wizard"] + ["fighter"]*3,
                    hpRolls={"2":6, "3":1})
        self.assertEqual(calculate(d)["hp"], 39)
        d["build"]["increases"]["fighter-4"] = {"con":1}
        self.assertEqual(calculate(d)["hp"], 44)
        d["build"]["hpRolls"] = {"3":10}
        self.assertEqual(calculate(d)["hp"], 51)
        self.assertEqual(calculate(example("wizard",20,hpRolls={"20":6}))["hp"], calculate(old)["hp"] + 2)

    def test_each_die_minimum_before_species_bonus(self):
        d = example(level=3, hpRolls={"2":1, "3":2})
        d["base"].update(con=8, wis=12)
        d["bonus"].update(con=0, dex=1)
        self.assertEqual(calculate({**d, "speciesId":"orc"})["hp"], 11)
        self.assertEqual(calculate(d)["hp"], 14)

    def test_prepared_per_class_cantrips_and_grants(self):
        for d, ok in prepared_cases():
            with self.subTest(d=d):
                stats = calculate(d)
                if ok:
                    validate_prepared(d, stats, BOOKS)
                else:
                    with self.assertRaises(ValueError):
                        validate_prepared(d, stats, BOOKS)
        for key, n, spell in [("druid",1,"speak_with_animals"), ("ranger",1,"hunter_s_mark"),
                              ("paladin",2,"divine_smite"), ("paladin",5,"find_steed"),
                              ("warlock",9,"contact_other_plane")]:
            self.assertIn(spell, calculate(example(key, n))["grantedSpells"])
            if n > 1:
                self.assertNotIn(spell, calculate(example(key, n-1))["grantedSpells"])

    def test_multiclass_checks_at_time_of_entry(self):
        d = example("fighter", levels={"fighter": 4, "wizard": 1},
                    increases={"fighter-4": {"int": 1, "str": 1}}, subclasses={"fighter":"champion"})
        d["base"].update(int=12, con=13)
        self.assertEqual(calculate(d)["scores"]["int"], 13)
        d["build"]["levelOrder"] = ["fighter"]*3 + ["wizard", "fighter"]
        with self.assertRaisesRegex(ValueError, "мультикласса"):
            calculate(d)

    def test_book_options_choices_do_not_block_progress(self):
        self.assertEqual(len(set(METAMAGIC)), 10)
        self.assertEqual(len(set(MANEUVERS)), 20)
        for level, count in [(1,0), (2,2), (9,2), (10,4), (16,4), (17,6), (20,6)]:
            s = calculate(example("sorcerer", level))
            self.assertEqual(s["metamagicCount"], count)
            self.assertEqual(s["metamagicOptions"], METAMAGIC if count else [])
        for level, count in [(3,3), (6,3), (7,5), (9,5), (10,7), (14,7), (15,9), (20,9)]:
            s = calculate(example("fighter", level, subclasses={"fighter":"battle_master"}))
            self.assertEqual(s["maneuverCount"], count)
            self.assertEqual(s["maneuverOptions"], MANEUVERS)
        c = calculate(example("fighter", 3, subclasses={"fighter":"battle_master"}, fightingStyles=["archery"]))
        self.assertEqual(c["pending"], [])
        self.assertTrue(any("Приёмы" in text for text in c["warnings"]))
        c = calculate(example("sorcerer", 2))
        self.assertEqual(c["pending"], [])
        self.assertTrue(any("Метамагия" in text for text in c["warnings"]))
        self.assertEqual(calculate(example("sorcerer", 2, metamagic=METAMAGIC[:2]))["warnings"], [])
        d = example(levels={"fighter":6,"sorcerer":9}, subclasses={"fighter":"battle_master"})
        d["base"].update(cha=13, int=10)
        s = calculate(d)
        self.assertEqual((s["maneuverCount"], s["metamagicCount"]), (3, 2))

    def test_pending_decisions_do_not_include_information(self):
        d = example("fighter", 4, subclasses={"fighter": "champion"}, feats={"fighter-4": "skilled"})
        c = calculate(d)
        self.assertEqual(c["pending"], [])
        self.assertEqual(len(c["warnings"]), 3)

    def test_styles_expertise_and_unarmored_defense(self):
        d = example("fighter", 7, fightingStyles=["defense","archery"], subclasses={"fighter":"champion"})
        c = calculate({**d, "armorId":"chain_shield"})
        self.assertEqual((c["styleCount"], c["ac"]), (2, 19))
        self.assertEqual(calculate(d)["ac"], 12)
        for key, n, expected in [("rogue",1,2), ("rogue",6,4), ("bard",2,2), ("bard",9,4),
                                 ("ranger",2,1), ("ranger",9,3)]:
            c = calculate(example(key, n, expertise=["athletics"]))
            self.assertEqual(c["skills"]["athletics"], 3 + 2*c["pb"])
            self.assertEqual(c["expertiseCount"], expected)
        d = example("sorcerer", 3, subclasses={"sorcerer":"draconic_sorcery"})
        d["base"].update(cha=15,str=10)
        c = calculate(d)
        self.assertEqual((c["ac"], c["hp"]), (14, 6 + 4*2 + 3*3))

    def test_no_blocking_prompt_when_all_species_skills_are_trained(self):
        d = example("bard", 1, spellAbility="int", lineage="high")
        d.update(speciesId="elf", skills=["perception", "insight", "survival"])
        self.assertEqual(calculate(d)["pending"], [])

    def test_speedy_in_heavy_armor(self):
        d = example(level=4, feats={"fighter-4":"speedy"}, increases={"fighter-4":{"dex":1}})
        self.assertEqual(calculate({**d, "armorId":"chain_shield"})["speed"], 40)

    def test_scales_hp_proficiency_capstone_and_secondary_hit_dice(self):
        c = calculate(example("fighter", levels={"fighter": 3, "wizard": 2}))
        self.assertEqual((c["pb"], c["hp"], c["hitDice"]), (3, 40, {"d10": 3, "d6": 2}))
        self.assertEqual(c["saves"]["int"], 1)
        self.assertEqual(c["saves"]["str"], 6)
        c = calculate(example("barbarian", 20))
        self.assertEqual((c["scores"]["str"], c["scores"]["con"]), (21, 17))
        self.assertEqual((c["pb"], c["hp"], c["speed"]), (6, 12 + 19*7 + 4*20, 40))
        c = calculate(example("monk", 20))
        self.assertEqual((c["scores"]["dex"], c["speed"], c["saves"]["cha"]), (18, 60, 6))

    def test_class_level_slots_feat_and_increase(self):
        c = calculate(example(level=6, feats={"fighter-4": "tough"},
                              increases={"fighter-6": {"con": 1, "dex": 1}}))
        self.assertEqual(c["featSlots"], ["fighter-4", "fighter-6"])
        self.assertEqual(c["hp"], 10 + 5*6 + 6*5)
        self.assertEqual(len(c["pending"]), 1)  # subclass
        self.assertEqual(c["attacks"], 2)

    def test_human_and_lineage(self):
        d = example(originFeat="alert", speciesSkill="stealth")
        c = calculate({**d, "speciesId": "human"})
        self.assertEqual((c["hp"], c["initiative"], c["skills"]["stealth"]), (11, 4, 4))
        d = example(level=5, lineage="wood", speciesSkill="insight", spellAbility="wis")
        c = calculate({**d, "speciesId": "elf"})
        self.assertEqual((c["speed"], c["darkvision"]), (35, 60))
        self.assertIn("pass_without_trace", c["grantedSpells"])

    def test_spells_restrict_preparation_separately_from_combined_slots(self):
        c = calculate(example("fighter", levels={"fighter": 5, "wizard": 4},
                              subclasses={"fighter": "eldritch_knight"}))
        self.assertEqual(c["slots"][:4], [4, 3, 2, 0])
        self.assertEqual(c["spellcasting"]["fighter"]["maxLevel"], 1)
        self.assertEqual(c["spellcasting"]["wizard"]["maxLevel"], 2)
        with self.assertRaises(ValueError):
            calculate(example("fighter", levels={"fighter": 5, "wizard": 4},
                              subclasses={"fighter": "eldritch_knight"}, spells=["fireball"]))
        d = example("bard", levels={"bard": 3, "warlock": 5})
        d["base"].update(cha=15, str=10)
        c = calculate(d)
        self.assertEqual(c["slots"][:4], [4, 2, 0, 0])
        self.assertEqual(c["pact"], {"count": 2, "level": 3})

    def test_current_armor_replaces_carried_kit_but_does_not_change_purchase(self):
        d = example(items=[dict(id="dagger", qty=2, attuned=False)])
        d["base"].update(str=12, con=15)
        d["armorId"] = "leather"
        old = calculate(d)
        self.assertEqual((old["gold"], old["ac"], old["weight"], old["speed"]), (195, 13, 12, 30))
        d["build"]["wornArmorId"] = "plate_shield"
        current = calculate(d)
        self.assertEqual((current["ac"], current["weight"], current["speed"]), (20, 73, 20))
        self.assertTrue(current["stealthDisadvantage"])
        self.assertEqual((current["gold"], current["goldReason"]), (old["gold"], old["goldReason"]))
        d["armorId"] = "chain_shield"
        d["build"]["wornArmorId"] = "none"
        c = calculate(d)
        self.assertEqual((c["gold"], c["ac"], c["weight"], c["speed"]), (120, 12, 2, 30))
        self.assertFalse(c["stealthDisadvantage"])

    def test_inventory_and_armor(self):
        d = example(items=[dict(id="dagger", qty=2, attuned=False)])
        c = calculate({**d, "armorId": "chain_shield"})
        self.assertEqual((c["gold"], c["weight"], c["capacity"], c["ac"]), (120, 63, 255, 18))
        c = calculate({**d, "speciesId": "goliath", "build": {**d["build"], "lineage": "cloud"}})
        self.assertEqual(c["capacity"], 510)

    def test_invalid_inputs(self):
        for d in invalid():
            with self.subTest(data=d), self.assertRaises(ValueError):
                calculate(d)

    @unittest.skipUnless(shutil.which("node"), "Requires Node.js")
    def test_js_equals_python(self):
        # Compare *all* fields, including reasons, warnings and every level of every subclass.
        code = """
import {readFileSync as read} from 'node:fs';
import {strict as assert} from 'node:assert';
import {calculate,setBooks,validated,validatePrepared} from './static/demo.js';
const load = name => JSON.parse(read('data/'+name+'.json','utf8').replace(/^\\uFEFF/,''));
const rules = load('rules');
setBooks(Object.fromEntries(['classes','feats','items','spells'].map(k => [k,load(k)])));
const [good,bad,prepared] = JSON.parse(read(0,'utf8'));
for (const [data,expected] of good) assert.deepEqual(calculate(data,rules),expected);
for (const [data,ok] of prepared) {
    const stats = calculate(data,rules);
    const check = () => validatePrepared(data,stats);
    const validate = () => validated({...data,name:'Ива',portrait:'mage'},rules);
    if (ok) { check(); validate(); }
    else { assert.throws(check); assert.throws(validate); }
}
for (const data of bad) assert.throws(() => calculate(data,rules), e => e.constructor === Error);
"""
        cases = [(d, calculate(d)) for d in valid()]
        self.assertGreater(len(cases), 1100)
        test = subprocess.run([shutil.which("node"), "--input-type=module", "-e", code],
                              cwd=Path(__file__).resolve().parents[1], encoding="utf-8",
                              input=json.dumps([cases, list(invalid()), list(prepared_cases())], ensure_ascii=False),
                              capture_output=True, timeout=30)
        self.assertEqual(test.returncode, 0, test.stderr)
