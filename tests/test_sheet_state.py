"""Character-owned annotations, inventory counts and Flask authorization boundaries."""
from copy import deepcopy
import unittest

from rules import calculate
from sheet_state import validate_sheet

if __package__:
    from . import test_play
else:
    import test_play


KEY = "custom_0123456789abcdef01234567"


def ring(**changes):
    return {
        "id": KEY, "name": "Кольцо «Север»", "kind": "ring", "qty": 2, "cp": 14, "grams": 5,
        "type": "Реликвия", "damage": "", "damageType": "", "scaling": "", "properties": "Гравировка",
        "protection": "КЗ +90", "requires": "Владелец", "effects": "Ёж на печати.\nЛичная запись.",
        **changes,
    }


def character():
    data = test_play.hero()
    data["build"]["items"] = [{"id": "dagger", "qty": 1, "attuned": False}]
    data["play"]["sheet"] = {
        "active": 2, "items": [ring()], "extra": {"vision": "Свет", "tools": "Игла"},
        "gear": {"main1": "dagger", "off2": "dagger", "ring1": KEY, "ring2": KEY},
        "notes": [{"title": "Север", "body": "Встреча в порту.\nВернуть кольцо."}],
    }
    return data


class SheetStateTests(unittest.TestCase):
    def test_inventory_is_shared_between_hands_only_across_alternative_sets(self):
        data = character()
        sheet, inventory = data["play"]["sheet"], data["build"]["items"]
        original = deepcopy(data)
        validate_sheet({}, [])
        validate_sheet(sheet, inventory)
        self.assertEqual(data, original)
        for gear in ({"main1": "dagger", "off1": "dagger"}, {"main2": "dagger", "off2": "dagger"},
                     {"belt": "dagger", "main2": "dagger"}, {"main1": "unknown"}, {"off3": KEY},
                     {"ring1": KEY, "ring2": KEY, "amulet": KEY}, {"ring1": []}):
            with self.subTest(gear=gear), self.assertRaises(ValueError):
                validate_sheet({**sheet, "gear": gear}, inventory)
        validate_sheet({"gear": {"main2": "dagger", "off2": "dagger"}}, [{"id": "dagger", "qty": 2}])
        with self.assertRaises(ValueError):
            validate_sheet(sheet, inventory + [{"id": KEY, "qty": 4}])

    def test_notes_and_personal_item_limits(self):
        notes = [{"title": "Ё" * 80, "body": "⚓" * 2500}] * 40
        items = [ring(id=f"custom_{i:024x}", name="Я" * 80, qty=999, cp=999999999,
                      grams=9999999, damage="Я" * 160, effects="Ё" * 1000) for i in range(60)]
        validate_sheet({"notes": notes, "items": items, "extra": {"resistances": "Я" * 160}}, [])
        invalid = [
            None, [], {"active": False}, {"active": 3}, {"notes": {}}, {"notes": notes + notes[:1]},
            {"notes": [{"title": "  ", "body": ""}]}, {"notes": [{"title": "Ё", "body": "Я" * 2501}]},
            {"notes": [{"title": "Ё", "body": "Текст\x00"}]}, {"items": items + [ring()]},
            {"items": [ring(), ring()]}, {"extra": {"flight": "10"}}, {"extra": {"tools": 7}},
            {"extra": {"tools": "Я" * 161}}, {"items": [{k: v for k, v in ring().items() if k != "effects"}]},
        ]
        for key, value in (("id", "dagger"), ("id", "custom_" + "Z" * 24), ("name", ""),
                           ("kind", "role"), ("qty", 0), ("qty", True), ("qty", 1000), ("qty", 1.5),
                           ("cp", -1), ("cp", 10**9), ("grams", 10**7), ("effects", "Я" * 1001),
                           ("damageType", "Я" * 161), ("properties", "\ud800"), ("requires", {})):
            invalid.append({"items": [ring(**{key: value})]})
        for i, patch in enumerate(invalid):
            with self.subTest(i=i), self.assertRaises(ValueError):
                validate_sheet(patch, [])

    def test_api_round_trip_never_grants_bonuses_or_authority(self):
        api = test_play.PlayApiTests()
        api.setUp()
        self.addCleanup(api.doCleanups)
        owner, reviewer = api.login(), api.login(moderator=True)
        data = character()
        bare = deepcopy(data)
        del bare["play"]["sheet"]
        card = api.request(owner, "characters", {"data": data}, 201)["card"]
        self.assertEqual(card["status"], "draft")
        self.assertEqual(card["data"], data)
        self.assertEqual(card["stats"], calculate(bare))
        path = f'characters/{card["id"]}'
        sheet = data["play"]["sheet"]
        bad = [
            {"status": "approved"}, {"ownerId": card["ownerId"] + 1}, {"role": "moderator"},
            {"stats": {"ac": 100}}, {"gear": {"role": "moderator"}}, {"extra": {"ownerId": "1"}},
            {"notes": [{**sheet["notes"][0], "status": "approved"}]},
            {"items": [ring(ownerId=1)]}, {"items": [ring(approved=True)]}, {"items": [ring(qty=1)]},
            {"notes": [{"title": "Море", "body": "Ё" * 2000}] * 20},
        ]
        for i, patch in enumerate(bad):
            candidate = deepcopy(data)
            candidate["play"]["sheet"].update(patch)
            with self.subTest(i=i):
                api.request(owner, path, dict(data=candidate, version=1), 422, "PUT")
        details = owner.get("/api/" + path).get_json()
        self.assertEqual(details["card"], card)
        self.assertEqual(len(details["events"]), 1)
        self.assertEqual(reviewer.get("/api/" + path).status_code, 403)
        api.request(owner, path + "/status", dict(action="submit", version=1))
        sheet["notes"][0]["body"] = 'Личная пометка «status=approved»'
        api.request(owner, path, dict(data=data, version=2), 409, "PUT")
        api.request(reviewer, path, dict(data=data, version=2), 403, "PUT")
        api.request(owner, path + "/status", dict(action="approve", version=2), 403)
        api.request(reviewer, path + "/status", dict(action="approve", version=2))
        updated = api.request(owner, path, dict(data=data, version=3), method="PUT")["card"]
        self.assertEqual(updated["status"], "approved")
        self.assertEqual(updated["ownerId"], card["ownerId"])
        self.assertEqual(updated["data"], data)
        self.assertEqual(updated["stats"], card["stats"])
