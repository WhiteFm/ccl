"""API tests use throwaway accounts and a private SQLite file for each test."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import secrets
import sqlite3
import tempfile
import unittest

from app import COOKIE, create_app


HERO = {
    "name": "Дорин", "portrait": "warden", "notes": "Ведёт летопись.",
    "classId": "fighter", "speciesId": "dwarf", "backgroundId": "soldier",
    "base": {"str": 15, "dex": 14, "con": 13, "int": 12, "wis": 10, "cha": 8},
    "bonus": {"str": 2, "dex": 0, "con": 1, "int": 0, "wis": 0, "cha": 0},
    "skills": ["perception", "survival"], "armorId": "chain_shield",
}


class ApiTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.config = {"TESTING": True, "DATABASE": Path(tmp.name) / "test.sqlite3"}
        self.app = create_app(self.config)
        self.password = secrets.token_urlsafe(24)

    def cli_moderator(self, name):
        return self.app.test_cli_runner().invoke(
            args=["create-moderator"], input=f"{name}\n{self.password}\n{self.password}\n"
        )

    def send(self, client, path, body, expected=200, method="POST"):
        csrf = client.get("/api/session").json["csrf"]
        result = client.open("/api/" + path, method=method, json=body,
                             headers={"X-CSRF-Token": csrf})
        self.assertEqual(expected, result.status_code, result.get_data(as_text=True)[:500])
        if expected >= 400:
            self.assertIsInstance(result.json["error"], str)
        return result.json

    def account(self, username="Владелец", moderator=False):
        client = self.app.test_client()
        if moderator:
            cli = self.cli_moderator(username)
            self.assertEqual(cli.exit_code, 0, cli.output)
        self.send(client, "login" if moderator else "register",
                  {"username": username, "password": self.password}, 200 if moderator else 201)
        return client

    def new_card(self, client):
        return self.send(client, "characters", {"data": HERO}, 201)["card"]

    def status(self, client, version, action, expected=200, comment=""):
        return self.send(client, "characters/1/status", {
            "version": version, "action": action, "comment": comment,
        }, expected).get("card")

    def test_local_scope_and_csrf(self):
        client = self.app.test_client()
        self.assertEqual(400, client.get("/api/session", base_url="http://untrusted.invalid").status_code)
        self.assertEqual(403, client.get("/api/session", environ_overrides={
            "REMOTE_ADDR": "192.0.2.1"}).status_code)
        self.assertEqual(401, client.get("/api/characters").status_code)
        self.assertEqual(401, client.get("/api/queue").status_code)
        first = client.get("/api/session")
        self.assertIsNone(first.json["user"])
        self.assertIn("HttpOnly", first.headers["Set-Cookie"])
        self.assertIn("SameSite=Strict", first.headers["Set-Cookie"])
        self.assertIn("no-store", first.headers["Cache-Control"])
        other_csrf = self.app.test_client().get("/api/session").json["csrf"]
        for headers in ({}, {"X-CSRF-Token": other_csrf},
                        {"X-CSRF-Token": first.json["csrf"], "Origin": "https://untrusted.invalid"}):
            self.assertEqual(403, client.post("/api/register", json={}, headers=headers).status_code)

    def test_registration_login_logout_no_privilege_escalation(self):
        client = self.app.test_client()
        creds = {"username": "Ёжик", "password": self.password}
        self.send(client, "register", {**creds, "role": "moderator"}, 422)
        self.send(client, "register", {**creds, "password": "short"}, 422)
        self.send(client, "register", {**creds, "username": "@"}, 422)
        initial = client.get("/api/session").json["csrf"]
        self.send(client, "register", creds, 201)
        current = client.get("/api/session").json
        self.assertNotEqual(current["csrf"], initial)
        self.assertEqual("owner", current["user"]["role"])
        self.assertNotEqual(0, self.cli_moderator("ЁЖИК").exit_code)
        self.send(self.app.test_client(), "register", {**creds, "username": "ёжик"}, 409)
        replay = self.app.test_client()
        replay.set_cookie(COOKIE, client.get_cookie(COOKIE).value)
        self.assertEqual(200, replay.get("/api/characters").status_code)
        self.send(client, "logout", {})
        self.assertEqual(401, replay.get("/api/characters").status_code)
        self.assertIsNone(client.get("/api/session").json["user"])
        self.send(client, "login", {**creds, "password": self.password + "x"}, 401)
        self.send(client, "login", {**creds, "username": "ёжик"})
        self.assertEqual(current["user"], client.get("/api/session").json["user"])
        self.assertNotIn(self.password.encode(), self.config["DATABASE"].read_bytes())

    def test_validation_preview_and_server_calculation(self):
        owner = self.account()
        for change in (
            {"name": " "}, {"name": "я" * 41}, {"notes": "х" * 1501},
            {"portrait": []}, {"portrait": "unknown"}, {"skills": [[]]}, {"base": []},
            {"base": {**HERO["base"], "dex": True}}, {"bonus": {"str": 3}},
            {"stats": {"hp": 100}}, {"ownerId": 2}, {"status": "approved"},
            {"skills": ["perception", "perception"]}, {"classId": "unknown"},
        ):
            with self.subTest(change=list(change)):
                self.send(owner, "characters", {"data": {**HERO, **change}}, 422)
        self.assertFalse(owner.get("/api/characters").json["cards"])
        preview = self.send(owner, "preview", {"data": {**HERO, "name": ""}})
        card = self.new_card(owner)
        self.assertEqual(card["stats"], preview["stats"])
        self.assertEqual(card["status"], "draft")
        self.assertEqual(card["version"], 1)

    def test_only_owner_can_edit_and_only_moderator_can_review(self):
        owner, other = self.account(), self.account("Другой")
        mod = self.account("Проверяющий", moderator=True)
        self.new_card(owner)
        self.assertEqual(403, owner.get("/api/queue").status_code)
        self.assertFalse(other.get("/api/characters").json["cards"])
        self.assertFalse(mod.get("/api/queue").json["cards"])
        for client in (other, mod):
            self.assertEqual(403, client.get("/api/characters/1").status_code)
            self.send(client, "characters/1", {"version": 1, "data": HERO}, 403, "PUT")
            self.status(client, 1, "submit", 403)
        self.assertEqual("submitted", self.status(owner, 1, "submit")["status"])
        self.assertEqual(403, other.get("/api/characters/1").status_code)
        self.assertEqual("Владелец", mod.get("/api/queue").json["cards"][0]["owner"])
        self.send(owner, "characters/1", {"version": 2, "data": HERO}, 409, "PUT")
        self.send(mod, "characters/1", {"version": 2, "data": HERO}, 403, "PUT")
        self.status(owner, 2, "approve", 403)
        self.status(other, 2, "return", 403)
        self.status(mod, 2, "withdraw", 403)
        self.status(mod, 2, "return", 422, "  ")
        self.assertEqual("draft", self.status(owner, 2, "withdraw")["status"])
        self.assertEqual(403, mod.get("/api/characters/1").status_code)
        self.assertFalse(mod.get("/api/queue").json["cards"])

    def test_moderator_cannot_approve_own_character(self):
        mod = self.account("Модератор", moderator=True)
        self.new_card(mod)
        self.status(mod, 1, "submit")
        self.assertFalse(mod.get("/api/queue").json["cards"])
        self.status(mod, 2, "approve", 403)
        self.status(mod, 2, "return", 403)

    def test_decisions_versioning_journal_and_restart(self):
        owner, mod = self.account(), self.account("Ревизор", moderator=True)
        self.new_card(owner)
        self.status(owner, 1, "withdraw", 409)
        self.status(owner, 1, "submit")
        self.status(mod, 2, "return", comment="Проверьте записи")
        self.assertEqual("returned", mod.get("/api/queue").json["cards"][0]["status"])
        self.status(owner, 3, "submit")
        self.status(mod, 2, "approve", 409)
        self.assertEqual("approved", self.status(mod, 4, "approve")["status"])
        self.status(owner, 5, "submit", 409)
        self.send(owner, "characters/1", {"data": HERO, "version": 4}, 409, "PUT")
        updated = {**HERO, "name": "Новая версия"}
        self.send(owner, "characters/1", {"data": updated, "version": 5}, method="PUT")
        self.assertFalse(mod.get("/api/queue").json["cards"])
        restarted = create_app(self.config).test_client()
        self.send(restarted, "login", {"username": "Владелец", "password": self.password})
        saved = restarted.get("/api/characters/1").json
        self.assertEqual(saved["card"]["data"], updated)
        self.assertEqual(saved["card"]["status"], "draft")
        self.assertEqual(saved["card"]["version"], 6)
        events = saved["events"][::-1]
        self.assertEqual([e["action"] for e in events],
                         ["create", "submit", "return", "submit", "approve", "edit"])
        self.assertEqual("Проверьте записи", events[2]["comment"])
        self.assertEqual("Ревизор", events[2]["actor"])

    def test_concurrent_updates_only_one_wins(self):
        owner, other_tab = self.account(), self.app.test_client()
        self.new_card(owner)
        other_tab.set_cookie(COOKIE, owner.get_cookie(COOKIE).value)

        def rename(client, name):
            csrf = client.get("/api/session").json["csrf"]
            return client.put("/api/characters/1", json={
                "version": 1, "data": {**HERO, "name": name},
            }, headers={"X-CSRF-Token": csrf}).status_code

        with ThreadPoolExecutor(max_workers=2) as pool:
            codes = pool.map(rename, [owner, other_tab], ["Первый", "Второй"])
            self.assertEqual([200, 409], sorted(codes))
        self.assertEqual(2, len(owner.get("/api/characters/1").json["events"]))

    def test_event_failure_rolls_back_character_update(self):
        owner = self.account()
        self.new_card(owner)
        conn = sqlite3.connect(self.config["DATABASE"])
        try:
            conn.execute("""CREATE TRIGGER reject_event BEFORE INSERT ON events
                            BEGIN SELECT RAISE(ABORT,'test rollback'); END""")
        finally:
            conn.close()
        with self.assertRaises(sqlite3.IntegrityError):
            self.status(owner, 1, "submit")
        saved = owner.get("/api/characters/1").json
        self.assertEqual(1, saved["card"]["version"])
        self.assertEqual("draft", saved["card"]["status"])
        self.assertEqual(1, len(saved["events"]))
