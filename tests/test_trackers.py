"""Combat and inventory tracking through the same boundaries as user saves."""
import unittest
from copy import deepcopy

from play import CONDITIONS, validate_play
from rules import BOOKS, calculate

if __package__:
    from . import test_play
else:
    import test_play


class TrackerTests(unittest.TestCase):
    def setUp(self):
        self.data = test_play.hero()
        self.stats = calculate(self.data)
        self.wallet = dict(gp=20, sp=0, cp=9, ep=2, pp=1)
        self.data["build"]["items"] = [dict(id="dagger", qty=1, attuned=False)]
        self.data["play"].update(
            heroicInspiration=True, damage=self.stats["hp"],
            deathSaves=dict(successes=2, failures=1), conditions=["poisoned", "prone"],
            exhaustion=4, wallet=self.wallet,
            sheet=dict(notes=[dict(title="Путь", body="Мост")], gear={"main1": "dagger"}, active=1),
        )

    def test_existing_format_and_all_catalog_conditions(self):
        legacy = test_play.hero()
        before = deepcopy(legacy)
        validate_play(legacy, self.stats, BOOKS)
        self.assertEqual(legacy, before)
        self.assertEqual(len(CONDITIONS), 14)
        self.assertNotIn("exhaustion", CONDITIONS)
        self.data["play"].update(conditions=sorted(CONDITIONS), exhaustion=6, heroicInspiration=False)
        validate_play(self.data, self.stats, BOOKS)
        self.assertEqual(calculate(self.data)["gold"], self.stats["gold"])

    def test_invalid_types_ranges_ids_and_private_fields(self):
        for key, values in {
            "heroicInspiration": [None, 0, 1, [], "true"],
            "conditions": [None, "prone", [False], [[]], ["poisoned"] * 2, ["death_save"],
                           ["exhaustion"], ["not_a_condition"]],
            "exhaustion": [None, -1, 7, True, 1.5, "1"],
            "deathSaves": [None, [], {}, {"successes": 1}, {"successes": 3, "failures": 3},
                           {"successes": 1, "failures": 0, "ownerId": 2},
                           *[dict(successes=n, failures=0) for n in (-1, 4, True, 1.5, "3")]],
            "wallet": [None, [], {}, {"gp": 3}, {**self.wallet, "status": "approved"},
                       *[{**self.wallet, "cp": n} for n in (-1, 10**9, False, 2.5, "10")]],
            "sheet": [None, {"active": 3}, {"gear": {"head": "unknown"}}, {"status": "approved"}],
            "damage": [0, self.stats["hp"] - 1],
        }.items():
            for value in values:
                candidate = deepcopy(self.data)
                candidate["play"][key] = value
                with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                    validate_play(candidate, self.stats, BOOKS)

    def test_flask_round_trip_and_failed_update_preserve_saved_card(self):
        api = test_play.PlayApiTests()
        api.setUp()
        self.addCleanup(api.doCleanups)
        owner = api.login()
        card = api.request(owner, "characters", {"data": self.data}, 201)["card"]
        self.assertEqual(card["data"], self.data)
        self.assertEqual(card["stats"]["gold"], self.stats["gold"])
        path = f'characters/{card["id"]}'
        for key, value in (("wallet", {**self.wallet, "pp": -1}), ("sheet", {"active": 3}),
                           ("conditions", ["privateText"]), ("deathSaves", {"failures": 4})):
            candidate = deepcopy(self.data)
            candidate["play"][key] = value
            api.request(owner, path, dict(data=candidate, version=1), 422, "PUT")
        saved = owner.get("/api/" + path).get_json()["card"]
        self.assertEqual(saved, card)
