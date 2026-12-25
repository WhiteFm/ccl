"""Play-state boundaries through the real Flask routes, using disposable storage."""

from copy import deepcopy
from pathlib import Path
import secrets
import tempfile
import unittest

from app import create_app
from play import resource_limits, validate_play
from rules import BOOKS, RULES, calculate


def hero(cls="fighter", level=2):
    skills = RULES["classes"][cls]
    allowed = [key for key in skills["skills"] if key not in RULES["backgrounds"]["soldier"]["skills"]]
    return {
        "name": "Дарин", "portrait": "warden", "notes": "Маяк",
        "classId": cls, "speciesId": "dwarf", "backgroundId": "soldier", "armorId": "none",
        "base": dict(str=15, dex=14, con=13, int=12, wis=10, cha=8),
        "bonus": dict(str=2, dex=0, con=1, int=0, wis=0, cha=0),
        "skills": allowed[:skills["skillCount"]],
        "build": dict(levels={cls: level}, levelOrder=[cls] * level, subclasses={}, size="medium",
                      lineage="", spellAbility="", speciesSkill="", originFeat="", extraSkills=[],
                      multiclassSkills={}, increases={}, feats={}, spells=[], items=[]),
        "play": dict(xp=0, damage=0, tempHp=0, slots=[0] * 9, pactSpent=0, uses={}, prepared=[]),
    }


class CounterTests(unittest.TestCase):
    def test_multiclass_hit_dice_are_grouped_and_checked_independently(self):
        data = hero("fighter")
        data["base"].update(int=13, con=12)
        data["build"]["levels"].update(wizard=1)
        data["build"]["levelOrder"].append("wizard")
        stats = calculate(data)
        self.assertEqual(stats["hitDice"], {"d10": 2, "d6": 1})
        validate_play(data, stats, BOOKS)
        self.assertNotIn("hitDiceSpent", data["play"])
        for spent in ({}, {"d6": 0}, {"d10": 2, "d6": 1}):
            data["play"]["hitDiceSpent"] = spent
            validate_play(data, stats, BOOKS)
        for spent in (None, [], False, {"d6": 2}, {"d10": 3}, {"d12": 0}, {"d6": -1},
                      {"d6": "1"}, {"d6": True}, {"d6": 0.5}, {"privateText": "secret"}):
            with self.subTest(spent=spent), self.assertRaises(ValueError):
                data["play"]["hitDiceSpent"] = spent
                validate_play(data, stats, BOOKS)

    def test_resource_limits(self):
        for cls, expected in {
            "fighter": {"fighter.second_wind": 2, "fighter.action_surge": 1},
            "bard": {"bard.inspiration": 1},  # CHA 8 still grants the minimum.
            "monk": {"monk.focus_points": 2},
            "paladin": {"paladin.lay_hands": 10},
            "sorcerer": {"sorcerer.sorcery_points": 2},
        }.items():
            with self.subTest(cls=cls):
                data = hero(cls)
                stats = calculate(data)
                limits = resource_limits(data["build"], stats, BOOKS["classes"])
                for key, maximum in expected.items():
                    self.assertEqual(limits[key], maximum)
                    data["play"]["uses"] = {key: maximum}
                    validate_play(data, stats, BOOKS)
                    data["play"]["uses"][key] += 1
                    with self.assertRaises(ValueError):
                        validate_play(data, stats, BOOKS)

    def test_spell_slots_pact_and_prepared_are_distinct(self):
        mage = hero("wizard", 1)
        mage["build"]["spells"] = ["magic_missile", "shield"]
        mage["play"].update(prepared=["shield"], slots=[2] + [0] * 8)
        warlock = hero("warlock")
        warlock["play"]["pactSpent"] = 2
        for data in (mage, warlock):
            validate_play(data, calculate(data), BOOKS)
        for data, patch in [
            (mage, {"slots": [3] + [0] * 8}), (mage, {"slots": [0, 1] + [0] * 7}),
            (mage, {"pactSpent": 1}), (mage, {"prepared": ["shield"] * 2}),
            (mage, {"prepared": ["fireball"]}), (mage, {"prepared": [None]}),
            (warlock, {"pactSpent": 3}), (warlock, {"slots": [1] + [0] * 8}),
        ]:
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                validate_play({**data, "play": {**data["play"], **patch}}, calculate(data), BOOKS)


class PlayApiTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.app = create_app({"TESTING": True, "DATABASE": Path(tmp.name) / "play.sqlite3"})

    def request(self, client, path, body, expected=200, method="POST"):
        token = client.get("/api/session").get_json()["csrf"]
        response = client.open("/api/" + path, method=method, json=body,
                               headers={"X-CSRF-Token": token})
        self.assertEqual(response.status_code, expected, response.get_data(as_text=True)[:300])
        return response.get_json()

    def login(self, moderator=False):
        client = self.app.test_client()
        name = "Проверяющий" if moderator else "Герой"
        password = secrets.token_urlsafe(24)
        if moderator:
            cli = self.app.test_cli_runner().invoke(args=["create-moderator"],
                                                    input=f"{name}\n{password}\n{password}\n")
            self.assertEqual(cli.exit_code, 0)
        self.request(client, "login" if moderator else "register",
                     dict(username=name, password=password), 200 if moderator else 201)
        return client

    def test_only_counters_preserve_approval(self):
        owner, reviewer = self.login(), self.login(moderator=True)
        data = hero()
        created = self.request(owner, "characters", {"data": data}, 201)["card"]
        self.assertEqual(created["status"], "draft")
        route = f'characters/{created["id"]}'
        self.request(owner, route + "/status", dict(action="submit", version=1))
        data["play"].update(xp=999999999, damage=created["stats"]["hp"], tempHp=9999,
                            uses={"fighter.second_wind": 2}, hitDiceSpent={"d10": 1})
        self.request(owner, route, dict(data=data, version=2), 409, "PUT")
        self.request(reviewer, route + "/status", dict(action="approve", version=2))
        self.request(reviewer, route, dict(data=data, version=3), 403, "PUT")
        updated = self.request(owner, route, dict(data=data, version=3), method="PUT")["card"]
        self.assertEqual(updated["status"], "approved")
        self.assertEqual(updated["version"], 4)
        self.assertEqual(updated["stats"], created["stats"])  # XP itself cannot grant levels.
        self.assertEqual(updated["stats"]["level"], 2)
        self.request(owner, route, dict(data=data, version=3), 409, "PUT")
        details = reviewer.get("/api/" + route).get_json()
        self.assertEqual(details["card"]["data"], data)
        self.assertEqual([e["action"] for e in details["events"]], ["edit", "approve", "submit", "create"])
        # A simultaneous change of inventory and XP must return to the queue via a fresh submission.
        data["play"]["xp"] = 400
        data["build"]["items"].append(dict(id="dagger", qty=2, attuned=False))
        changed = self.request(owner, route, dict(data=data, version=4), method="PUT")["card"]
        self.assertEqual(changed["status"], "draft")
        self.assertEqual(reviewer.get("/api/" + route).status_code, 403)

    def test_invalid_counters_and_private_metadata_never_persist(self):
        owner = self.login()
        original = hero()
        invalid = [
            {"xp": -1}, {"xp": 10**9}, {"xp": True}, {"xp": 1.5}, {"xp": "500"},
            {"damage": -1}, {"damage": calculate(original)["hp"] + 1}, {"tempHp": 10000},
            {"tempHp": -1}, {"slots": [0] * 8}, {"slots": [True] + [0] * 8},
            {"slots": [0] * 8 + [1]}, {"pactSpent": -1}, {"prepared": ["magic_missile"]},
            {"uses": []}, {"uses": {"fighter.second_wind": 3}}, {"uses": {"bard.inspiration": 0}},
            {"uses": {"fighter.action_surge": False}}, {"status": "approved"},
            {"privateText": {}}, {"ownerId": 2}, {"hp": 800},
            {"hitDiceSpent": {"d10": 3}}, {"hitDiceSpent": {"d6": 1}},
        ]
        for patch in invalid:
            data = {**original, "play": {**original["play"], **patch}}
            with self.subTest(patch=patch):
                self.request(owner, "characters", {"data": data}, 422)
        for field in ("xp", "stats", "status", "ownerId", "csrf", "privateText", "password"):
            with self.subTest(field=field):
                self.request(owner, "characters", {"data": original, field: 1}, 422)
                self.request(owner, "characters", {"data": {**original, field: 1}}, 422)
                nested = deepcopy(original)
                nested["build"][field] = 1
                self.request(owner, "characters", {"data": nested}, 422)
        for missing in ("build", "play"):
            data = deepcopy(original)
            if missing == "build":
                del data["build"]
            else:
                del data["play"]["xp"]
            self.request(owner, "characters", {"data": data}, 422)
        self.assertEqual(owner.get("/api/characters").get_json()["cards"], [])

    def test_public_books_are_explicitly_selected(self):
        client = self.app.test_client()
        for book in ("spells", "items", "terms", "classes", "feats"):
            with self.subTest(book=book), client.get(f"/data/{book}.json") as response:
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.mimetype, "application/json")
                payload = response.get_json()
                self.assertIsInstance(payload, dict)
                self.assertTrue(payload)
                if book in BOOKS:
                    self.assertEqual(payload, BOOKS[book])
                self.assertNotRegex(response.get_data(as_text=True),
                                    r"(?i)(?:file:///|[a-z]:\\\\|privateText|password_hash|\.sqlite3)")
        for path in ("/data/private.json", "/data/pages.json", "/data/articles.json", "/data/srd.pdf",
                     "/instance/ccl.sqlite3", "/data/instance/ccl.sqlite3", "/data/app.py", "/schema.sql"):
            with self.subTest(path=path):
                self.assertEqual(client.get(path).status_code, 404)
