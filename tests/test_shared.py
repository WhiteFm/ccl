"""Synthetic fixtures only. A draft can never be promoted to a project catalog by this test."""

import hashlib
import json
import tempfile
import unittest
from copy import deepcopy
from pathlib import Path

from tools.shared import PACKAGE, PUBLIC, project, release


def example():
    slots = [0] * 9
    base = dict(hitDie=10, skillCount=1, skills=["athletics"], saves=["str", "con"],
                multiclass=[["str", "dex"]], spellAbility=None, caster=None)
    level = dict(level=1, cantrips=0, prepared=0, slots=slots, pactSlots=0, pactLevel=0)
    sub = dict(name="Чемпион", levels=[], features=[dict(id="f_sub", level=3)])
    hero = dict(levels=[level], subclasses={"champion": sub}, features=[dict(id="f_base", level=1)])
    local = dict(rules=dict(classes={"fighter": base}, skills={"athletics": dict(ability="str")},
                            abilities={"str": "Сила", "con": "Телосложение", "dex": "Ловкость"}),
                 classes=dict(fighter=hero, advancement=[dict(level=1, xp=0, pb=2, slots=slots)]),
                 feats=dict(alert=dict(name="Бдительный", description="Местный текст", minLevel=1)))
    mappings = [dict(domain=kind, ccl_id=name, canonical_id=cid) for kind, name, cid in (
        ("class", "fighter", "cls_f"), ("subclass", "champion", "sub_c"),
        ("feat", "alert", "feat_alert"), ("skill", "athletics", "skill_ath"))]
    data = dict(
        package_id=PACKAGE, version="test.1", schema_version=1, attribution="Test", rules={},
        mapping=mappings,
        skills=[dict(skill_id="skill_ath", ccl_id="athletics", ability="str")],
        classes=[dict(class_id="cls_f", ccl_id="fighter", hit_die=10, skill_count=1,
                      skill_ids=["skill_ath"], saves=["str", "con"], multiclass_requirements=[["str", "dex"]],
                      spell_ability=None, casting="none")],
        subclasses=[dict(subclass_id="sub_c", class_id="cls_f", ccl_id="champion")],
        class_levels=[dict(level_id="level_f1", class_id="cls_f", subclass_id=None, level=1,
                           cantrips=None, prepared=None, slots=list(slots), pact_slots=0, pact_level=0)],
        advancement=[dict(advancement_id="adv_1", level=1, xp_min=0, proficiency=2, slots=slots)],
        feats=[dict(feat_id="feat_alert", ccl_id="alert", level_min=1, mode="manual",
                    description_ru="Не переносить")],
        features=[dict(feature_id="f_base", class_id="cls_f", subclass_id=None, level_min=1, mode="auto"),
                  dict(feature_id="f_sub", class_id="cls_f", subclass_id="sub_c", level_min=3, mode="assisted")],
    )
    return data, local


def write_release(root, data):
    public = root / "public"
    public.mkdir()
    properties = {}
    for key, value in data.items():
        if isinstance(value, list):
            properties[key] = {"type": "array", "items": {"required": list(value[0])}}
        else:
            properties[key] = {"const": value}
    schema = {"type": "object", "required": list(data), "properties": properties}
    files = {}
    for key, value in zip(PUBLIC, [data, schema, "Test attribution"]):
        blob = json.dumps(value).encode()
        (public / key).write_bytes(blob)
        files["public/" + key] = {"sha256": hashlib.sha256(blob).hexdigest()}
    manifest = {"version": data["version"], "files": files}
    (root / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")


class SharedTests(unittest.TestCase):
    def test_project_catalog_relationships(self):
        root = Path(__file__).resolve().parents[1] / "data"
        def book(name):
            return json.loads((root / (name + ".json")).read_bytes())
        rules, classes, feats = map(book, ("rules", "classes", "feats"))
        self.assertEqual(rules["source"]["characterRules"]["package"], PACKAGE)
        for table in (rules["skills"], rules["species"], rules["backgrounds"], rules["classes"],
                      feats, book("items"), book("spells")):
            self.assertEqual(len({entry["canonicalId"] for entry in table.values()}), len(table))
        nodes = [classes[key] for key in rules["classes"]]
        self.assertEqual(sum(len(c["tracks"]) for c in nodes), 12)
        for cls in list(nodes):
            nodes.extend(cls["subclasses"].values())
        self.assertEqual(len(nodes), 60)
        features = [f for row in nodes for f in row["features"]]
        self.assertEqual(len({f["canonicalId"] for f in features if f["description"]}), 517)
        grants = [g for row in nodes for g in row["grants"]]
        self.assertEqual(len({g["id"] for g in grants}), 223)
        self.assertTrue({g["spellId"] for g in grants} <= book("spells").keys())
        self.assertEqual(len(rules["traits"]), 54)
        for key, sp in rules["species"].items():
            for tid in sp["traitIds"]:
                trait = rules["traits"][tid]
                self.assertEqual((trait["cls"], trait["gate"]), (key, "all"))
            for line in sp["lineages"].values():
                for tid in line["traitIds"]:
                    trait = rules["traits"][tid]
                    self.assertEqual((trait["cls"], trait["variant"]), (key, line["canonicalId"]))

    def test_digest_required_for_all_public_files(self):
        for name in PUBLIC:
            with self.subTest(name=name), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                data, _ = example()
                with self.assertRaises(ValueError):
                    release(root)
                write_release(root, data)
                self.assertEqual(release(root), data)
                (root / "public" / name).write_bytes(b"edited")
                with self.assertRaisesRegex(ValueError, "сумма"):
                    release(root)

    def test_wrong_package_or_schema(self):
        for change in ({"schema_version": True}, {"schema_version": 2}, {"package_id": "unrelated"}):
            with self.subTest(change=change), tempfile.TemporaryDirectory() as tmp:
                data, _ = example()
                write_release(Path(tmp), {**data, **change})
                with self.assertRaises(ValueError):
                    release(tmp)

    def test_projects_only_allowed_fields_and_preserves_input(self):
        data, local = example()
        original = deepcopy(local)
        views, audit = project(data, local)
        self.assertEqual(original, local)
        self.assertEqual(audit["differences"], [])
        self.assertEqual(audit["unresolved"], [])
        hero = views["classes"]["fighter"]
        self.assertEqual(hero["canonicalId"], "cls_f")
        self.assertEqual(hero["levels"][0]["canonicalId"], "level_f1")
        self.assertEqual(hero["subclasses"]["champion"]["features"][0]["canonicalId"], "f_sub")
        self.assertEqual(views["feats"]["alert"]["canonicalId"], "feat_alert")
        self.assertNotIn("Не переносить", str(views))

    def test_fact_differences_are_reviewable(self):
        data, local = example()
        data["classes"][0]["hit_die"] = 8
        data["class_levels"][0]["prepared"] = 4
        data["feats"][0]["level_min"] = 4
        result, audit = project(data, local)
        self.assertEqual({e["field"] for e in audit["differences"]}, {"hitDie", "prepared", "minLevel"})
        self.assertEqual(result["classes"]["fighter"]["levels"][0]["prepared"], 4)
        self.assertEqual(result["feats"]["alert"]["minLevel"], 4)
        self.assertEqual(local["feats"]["alert"]["minLevel"], 1)

    def test_incomplete_mapping_cannot_silently_replace_a_choice(self):
        data, local = example()
        data["mapping"][2]["ccl_id"] = None
        data["feats"][0]["ccl_id"] = None
        data["features"].pop()
        result, report = project(data, local)
        self.assertGreaterEqual(len(report["unresolved"]), 2)
        self.assertEqual(result["feats"], local["feats"])

    def test_explicit_foreign_keys_only(self):
        data, local = example()
        local["spells"] = {"magic": {"level": 1}, "original": {"level": 2}}
        data["spells"] = [{"spell_id": "s1", "level": 1, "description_ru": "Скрыто"},
                          {"spell_id": "s2", "level": 2}]
        data["mapping"].extend([dict(domain="spell", ccl_id="magic", canonical_id="s1"),
                                dict(domain="spell", ccl_id=None, canonical_id="s2")])
        views, audit = project(data, local)
        self.assertEqual(audit["linked"]["spell"], 1)
        self.assertEqual(views["spells"]["magic"], {"level": 1, "canonicalId": "s1"})
        self.assertEqual(views["spells"]["original"], {"level": 2})
        local["spells"]["magic"]["canonicalId"] = "previous"
        with self.assertRaises(ValueError):
            project(data, local)

    def test_bad_ids_levels_and_relationships(self):
        for table, prop, value in (
            ("features", "subclass_id", "sub_c"),
            ("subclasses", "ccl_id", "bad"),
            ("class_levels", "level", True),
            ("class_levels", "slots", [0] * 8),
            ("class_levels", "slots", [0] * 8 + [-1]),
            ("class_levels", "prepared", "4"),
            ("mapping", "canonical_id", "other"),
            ("feats", "mode", "execute"),
        ):
            data, local = example()
            data[table][0][prop] = value
            with self.subTest(table=table, prop=prop), self.assertRaises(ValueError):
                project(data, local)
        for table in ("mapping", "features", "class_levels", "classes", "subclasses", "feats"):
            data, local = example()
            data[table].append(data[table][0])
            with self.subTest(table=table), self.assertRaises(ValueError):
                project(data, local)
