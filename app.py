"""Локальный сервер CCL. Единственная точка записи карточек и решений."""
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import time
import unicodedata
from collections import deque
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from threading import Lock

import click
from flask import Blueprint, Flask, abort, current_app, g, jsonify, render_template, request, send_from_directory
from werkzeug.exceptions import HTTPException
from werkzeug.security import check_password_hash, generate_password_hash

from rules import RULES, BOOKS, calculate, validate_prepared
from play import validate_play


api = Blueprint("api", __name__, url_prefix="/api")
COOKIE = "ccl_session"
LIFETIME = 12 * 60 * 60
PORTRAITS = {"warden", "mage", "ranger", "rogue", "cleric", "bard"}
ABILITIES = {"str", "dex", "con", "int", "wis", "cha"}
CHOICES = {"classId", "speciesId", "backgroundId", "armorId"}
FIELDS = CHOICES | {"base", "bonus", "skills", "name", "portrait", "notes", "build", "play"}
CARD = """SELECT c.*, u.username AS owner
          FROM characters c JOIN users u ON u.id = c.owner_id"""


def db():
    if "db" not in g:
        g.db = sqlite3.connect(current_app.config["DATABASE"], isolation_level=None)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys=ON")
    return g.db


def close_db(_error):
    connection = g.pop("db", None)
    if connection is not None:
        connection.close()


@contextmanager
def write():
    # The version check and the event must be in the same transaction as the update.
    with db() as connection:
        connection.execute("BEGIN IMMEDIATE")
        yield connection


def create_app(config=None):
    app = Flask(__name__)
    app.config.from_mapping(
        DATABASE=os.getenv("CCL_DATABASE") or Path(app.instance_path) / "ccl.sqlite3",
        MAX_CONTENT_LENGTH=128 * 1024,
        TRUSTED_HOSTS=["127.0.0.1", "localhost"],
    )
    if config:
        app.config.update(config)
    app.json.ensure_ascii = False
    app.json.sort_keys = False
    app.teardown_appcontext(close_db)
    app.register_blueprint(api)
    app.before_request(local_only)
    app.after_request(security_headers)
    app.register_error_handler(HTTPException, http_error)
    app.cli.command("create-moderator")(create_moderator)
    app.add_url_rule("/", "home", lambda: render_template("index.html"))

    @app.get("/data/<name>.json")
    def catalog(name):
        if name not in {"items", "spells", "classes", "feats", "terms"}:
            abort(404)
        return send_from_directory("data", name + ".json")
    # Limit expensive authentication work per local process, including unknown users.
    app.extensions["auth_window"] = (Lock(), deque())
    Path(app.config["DATABASE"]).parent.mkdir(parents=True, exist_ok=True)
    with app.app_context():
        db().executescript(Path(__file__).with_name("schema.sql").read_text(encoding="utf-8"))
    return app


def local_only():
    if request.remote_addr not in ("127.0.0.1", "::1"):
        abort(403, "Этот сайт доступен только на локальном компьютере.")


def security_headers(response):
    response.headers.update({
        "Content-Security-Policy": (
            "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
            "frame-ancestors 'self'; object-src 'none'; base-uri 'none'; form-action 'self'"
        ),
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
    })
    return response


def http_error(error):
    # Werkzeug's own errors can include the untrusted Host or request path.
    generic = {400: "Неверный формат запроса.", 404: "Страница не найдена.",
               405: "Метод не поддерживается.", 413: "Слишком большой запрос.",
               415: "Ожидается JSON.", 500: "Внутренняя ошибка сервера."}
    return jsonify(error=generic.get(error.code, error.description)), error.code


def payload(*allowed):
    fields = request.get_json()
    if not isinstance(fields, dict) or fields.keys() - set(allowed):
        abort(422, "Проверьте поля запроса.")
    return fields


def valid_text(value, multiline=False):
    return isinstance(value, str) and all(
        (multiline and char in "\n\r\t") or unicodedata.category(char) not in {"Cc", "Cs"}
        for char in value
    )


def credentials(username, password):
    if not isinstance(username, str):
        raise ValueError("Укажите логин.")
    username = unicodedata.normalize("NFC", username.strip())
    if not re.fullmatch(r"[\w.-]{3,32}", username):
        raise ValueError("Логин от 3 до 32 символов. Допустимы буквы, цифры, точка, дефис и _.")
    if not valid_text(password) or not 10 <= len(password) <= 128 or not password.strip():
        raise ValueError("Введите пароль длиной от 10 до 128 символов.")
    return username, username.casefold()


def add_user(username, key, password_hash, role):
    return db().execute(
        "INSERT INTO users(username,login_key,password_hash,role) VALUES(?,?,?,?)",
        (username, key, password_hash, role),
    ).lastrowid


def create_moderator():
    """Создать новую отдельную учётную запись модератора."""
    username = click.prompt("Логин модератора")
    password = click.prompt("Пароль", hide_input=True, confirmation_prompt="Повторите пароль")
    try:
        username, key = credentials(username, password)
        add_user(username, key, generate_password_hash(password), "moderator")
    except ValueError as exc:
        raise click.ClickException(str(exc)) from exc
    except sqlite3.IntegrityError as exc:
        raise click.ClickException("Логин уже занят. Выберите другой.") from exc
    click.echo("Учётная запись модератора создана.")


def token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def new_session(user_id=None):
    now = int(time.time())
    token = secrets.token_hex(32)
    csrf = secrets.token_hex(32)
    db().execute("DELETE FROM sessions WHERE expires <= ?", (now,))
    db().execute("INSERT INTO sessions VALUES(?,?,?,?)",
                 (token_hash(token), user_id, csrf, now + LIFETIME))
    g.fresh_token = token
    return csrf


@api.after_request
def send_cookie(response):
    if response.status_code < 400 and "fresh_token" in g:
        response.set_cookie(COOKIE, g.fresh_token, httponly=True, samesite="Strict", max_age=LIFETIME)
    return response


@api.before_request
def identify():
    if request.method == "OPTIONS":
        return
    g.token = token_hash(request.cookies.get(COOKIE, ""))
    row = db().execute(
        """SELECT s.csrf,u.id,u.username,u.role FROM sessions s
           LEFT JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires>?""",
        (g.token, int(time.time())),
    ).fetchone()
    g.user = {k: row[k] for k in ("id", "username", "role")} if row and row["id"] else None
    if request.endpoint == "api.session_info":
        g.csrf = row["csrf"] if row else new_session()
        return
    if request.endpoint not in ("api.register", "api.login", "api.logout") and not g.user:
        abort(401, "Войдите в свою учётную запись.")
    if request.method not in ("GET", "HEAD"):
        origin = request.headers.get("Origin")
        provided = request.headers.get("X-CSRF-Token", "")
        if ((origin and origin != request.host_url.rstrip("/")) or not row
                or not hmac.compare_digest(provided.encode(), row["csrf"].encode())):
            abort(403, "Сеанс изменился. Обновите страницу и повторите действие.")


@api.get("/session")
def session_info():
    return jsonify(user=g.user, csrf=g.csrf, rules=RULES)


def auth_params():
    fields = payload("username", "password")
    password = fields.get("password")
    try:
        username, key = credentials(fields.get("username"), password)
    except ValueError as exc:
        abort(422, str(exc))
    lock, attempts = current_app.extensions["auth_window"]
    with lock:
        now = time.monotonic()
        while attempts and attempts[0] <= now - 60:
            attempts.popleft()
        if len(attempts) >= 30:
            abort(429, "Много попыток входа. Повторите через минуту.")
        attempts.append(now)
    return username, key, password


def rotate(user_id=None):
    if not db().execute("DELETE FROM sessions WHERE token_hash=?", (g.token,)).rowcount:
        abort(403, "Сеанс завершён. Обновите страницу.")
    new_session(user_id)


@api.post("/register")
def register():
    username, key, password = auth_params()
    password_hash = generate_password_hash(password)
    try:
        with write():
            rotate(add_user(username, key, password_hash, "owner"))
    except sqlite3.IntegrityError:
        abort(409, "Логин уже занят.")
    return jsonify(ok=True), 201


@api.post("/login")
def login():
    _, key, password = auth_params()
    row = db().execute("SELECT id,password_hash FROM users WHERE login_key=?", (key,)).fetchone()
    if not row or not check_password_hash(row["password_hash"], password):
        abort(401, "Неверный логин или пароль.")
    with write():
        rotate(row["id"])
    return jsonify(ok=True)


@api.post("/logout")
def logout():
    payload()
    with write():
        rotate()
    return jsonify(ok=True)


def stats(data):
    try:
        result = calculate(data)
        validate_play(data, result, BOOKS)
        validate_prepared(data, result, BOOKS)
        return result
    except ValueError as exc:
        abort(422, str(exc))


def validate(data, preview=False):
    if not isinstance(data, dict) or data.keys() - FIELDS:
        abort(422, "Проверьте состав карточки.")
    name = data.get("name", "")
    notes = data.get("notes", "")
    if not valid_text(name) or len(name.strip()) > 40 or (not preview and not name.strip()):
        abort(422, "Имя героя должно содержать от 1 до 40 символов.")
    if not valid_text(notes, True) or len(notes) > 1500:
        abort(422, "Заметки могут содержать до 1500 символов.")
    data.update(name=name.strip(), notes=notes)
    if not preview or "portrait" in data:
        if not isinstance(data.get("portrait"), str) or data["portrait"] not in PORTRAITS:
            abort(422, "Проверьте код образа персонажа.")
    if any(not valid_text(data.get(key)) or len(data[key]) > 64 for key in CHOICES):
        abort(422, "Проверьте класс, вид, предысторию и снаряжение.")
    for key in ("base", "bonus"):
        values = data.get(key)
        if (not isinstance(values, dict) or set(values) != ABILITIES
                or any(type(v) is not int for v in values.values())):
            abort(422, "Укажите шесть целых значений характеристик и бонусов.")
    skills = data.get("skills")
    if (not isinstance(skills, list) or len(skills) > 18
            or any(not valid_text(k) or len(k) > 64 for k in skills)):
        abort(422, "Проверьте навыки.")
    result = stats(data)
    if len(json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")) > 62 * 1024:
        abort(422, "Карточка слишком велика для переноса. Сократите список предметов или заклинаний.")
    return result


def card(row):
    data = json.loads(row["data"])
    return {
        "id": row["id"], "version": row["version"], "status": row["status"],
        "ownerId": row["owner_id"], "owner": row["owner"], "updatedAt": row["updated_at"],
        "data": data, "stats": stats(data),
    }


def lookup(character_id):
    row = db().execute(CARD + " WHERE c.id=?", (character_id,)).fetchone() \
        if character_id <= 2**63 - 1 else None
    if row and (row["owner_id"] == g.user["id"]
                or (g.user["role"] == "moderator" and row["status"] != "draft")):
        return row
    abort(403, "Карточка недоступна.")


def current_version(character_id, fields):
    row = lookup(character_id)
    if type(fields.get("version")) is not int:
        abort(422, "Укажите версию карточки.")
    if row["version"] != fields["version"]:
        abort(409, "Карточка уже изменилась. Откройте свежую версию.")
    return row


def record(action, status, data, row=None, comment=""):
    now = datetime.now(timezone.utc).isoformat(timespec="milliseconds")
    encoded = json.dumps(data, ensure_ascii=False)
    actor = g.user["id"]
    if row is None:
        version = 1
        character_id = db().execute(
            "INSERT INTO characters(owner_id,status,version,data,updated_at) VALUES(?,?,?,?,?)",
            (actor, status, version, encoded, now),
        ).lastrowid
    else:
        version = row["version"] + 1
        character_id = row["id"]
        db().execute(
            "UPDATE characters SET status=?,version=?,data=?,updated_at=? WHERE id=?",
            (status, version, encoded, now, character_id),
        )
    db().execute(
        "INSERT INTO events(character_id,version,actor_id,action,comment,created_at) VALUES(?,?,?,?,?,?)",
        (character_id, version, actor, action, comment, now),
    )
    return jsonify(card=card(lookup(character_id)))


@api.get("/characters")
def own_cards():
    rows = db().execute(CARD + " WHERE c.owner_id=? ORDER BY c.updated_at DESC,c.id DESC",
                        (g.user["id"],))
    return jsonify(cards=[card(row) for row in rows])


@api.get("/queue")
def queue():
    if g.user["role"] != "moderator":
        abort(403, "Очередь доступна только модераторам.")
    rows = db().execute(
        CARD + """ WHERE c.owner_id<>? AND c.status IN ('submitted','approved','returned')
                    ORDER BY c.status='submitted' DESC,c.updated_at DESC,c.id DESC""",
        (g.user["id"],),
    )
    return jsonify(cards=[card(row) for row in rows])


@api.get("/characters/<int:character_id>")
def details(character_id):
    with db() as connection:
        connection.execute("BEGIN")
        row = lookup(character_id)
        events = connection.execute(
            """SELECT e.action,u.username AS actor,e.comment,e.created_at AS createdAt,e.version
               FROM events e JOIN users u ON e.actor_id=u.id
               WHERE e.character_id=? ORDER BY e.version DESC""",
            (character_id,),
        )
        return jsonify(card=card(row), events=[dict(event) for event in events])


@api.post("/preview")
def preview():
    return jsonify(stats=validate(payload("data").get("data"), preview=True))


@api.post("/characters")
def create_character():
    data = payload("data").get("data")
    result = validate(data)
    if result.get("pending"):
        abort(422, result["pending"][0])
    with write():
        return record("create", "draft", data), 201


@api.put("/characters/<int:character_id>")
def edit_character(character_id):
    fields = payload("data", "version")
    with write():
        row = current_version(character_id, fields)
        if row["owner_id"] != g.user["id"]:
            abort(403, "Изменять карточку может только владелец.")
        if row["status"] == "submitted":
            abort(409, "Перед изменением отзовите карточку с проверки.")
        data = fields.get("data")
        result = validate(data)
        if result.get("pending"):
            abort(422, result["pending"][0])
        previous = json.loads(row["data"])
        # The play log cannot bestow a decision. A change to the build resets it.
        previous.pop("play", None)
        same = previous == {k: v for k, v in data.items() if k != "play"}
        status = row["status"] if same and "play" in data else "draft"
        return record("edit", status, data, row)


@api.post("/characters/<int:character_id>/status")
def change_status(character_id):
    fields = payload("action", "comment", "version")
    action = fields.get("action")
    comment = fields.get("comment", "")
    if not valid_text(comment, True) or len(comment) > 1500:
        abort(422, "Комментарий может содержать до 1500 символов.")
    if action not in ("submit", "withdraw", "approve", "return"):
        abort(422, "Неизвестное действие.")
    with write():
        row = current_version(character_id, fields)
        owner = row["owner_id"] == g.user["id"]
        if action in ("approve", "return"):
            if owner or g.user["role"] != "moderator":
                abort(403, "Решение может принять только другой участник с правами модератора.")
            if action == "return" and not comment.strip():
                abort(422, "Укажите, что нужно исправить.")
        elif not owner:
            abort(403, "Это действие доступно только владельцу.")
        transitions = {
            ("draft", "submit"): "submitted", ("returned", "submit"): "submitted",
            ("submitted", "withdraw"): "draft", ("submitted", "approve"): "approved",
            ("submitted", "return"): "returned",
        }
        status = transitions.get((row["status"], action))
        if not status:
            abort(409, "Действие недоступно при текущем статусе карточки.")
        return record(action, status, json.loads(row["data"]), row, comment.strip())


if __name__ == "__main__":
    create_app().run(host="127.0.0.1", port=int(os.getenv("CCL_PORT", "5179")), debug=False)
