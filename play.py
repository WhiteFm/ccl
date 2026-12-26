"""Mutable play counters are separate from class choices and never grant levels."""
import json
from pathlib import Path

# Exhaustion is a degree, never a second toggle for the same condition.
CONDITIONS = frozenset(
    key for key, term in json.loads(
        (Path(__file__).parent / "data" / "terms.json").read_text(encoding="utf-8-sig")
    ).items() if key != "exhaustion" and term.get("canonicalId", "").startswith("condition.")
)
OPTIONAL = {"hitDiceSpent", "heroicInspiration", "deathSaves", "conditions", "exhaustion", "wallet", "sheet"}
RESOURCES = {
    "barbarian": ["rage_uses"], "fighter": ["second_wind", "action_surge", "indomitable"],
    "cleric": ["channel"], "paladin": ["channel", "lay_hands"], "monk": ["focus_points"],
    "druid": ["wild_shape"], "ranger": ["hunters_mark"], "sorcerer": ["sorcery_points"],
}


def resource_limits(build, stats, classes):
    limits = {}
    for key, level in build["levels"].items():
        row = classes[key]["levels"][level - 1]
        for field in RESOURCES.get(key, ()):
            if row.get(field):
                limits[key + "." + field] = row[field]
    if "bard" in build["levels"]:
        limits["bard.inspiration"] = max(1, stats["mods"]["cha"])
    return limits


def validate_play(data, stats, books):
    if "play" not in data:
        return
    play = data["play"]
    if not isinstance(play, dict) or "build" not in data or set(play) - OPTIONAL != {
        "xp", "damage", "tempHp", "slots", "pactSpent", "uses", "prepared"
    }:
        raise ValueError("Неверный формат игровых показателей.")

    def number(n, maximum):
        if type(n) is not int or not 0 <= n <= maximum:
            raise ValueError(f"Допустимо целое значение от 0 до {maximum}.")

    number(play["xp"], 999999999)
    number(play["damage"], stats["hp"])
    number(play["tempHp"], 9999)
    number(play["pactSpent"], stats["pact"]["count"])
    if "heroicInspiration" in play and type(play["heroicInspiration"]) is not bool:
        raise ValueError("Отметьте наличие героического вдохновения.")
    if "deathSaves" in play:
        saves = play["deathSaves"]
        if not isinstance(saves, dict) or saves.keys() != {"successes", "failures"}:
            raise ValueError("Укажите успехи и провалы спасбросков от смерти.")
        for count in saves.values():
            number(count, 3)
        if saves["successes"] == saves["failures"] == 3:
            raise ValueError("Нельзя одновременно набрать три успеха и три провала.")
        if any(saves.values()) and play["damage"] != stats["hp"]:
            raise ValueError("Спасброски от смерти отмечаются при 0 ОЗ.")
    number(play.get("exhaustion", 0), 6)
    active = play.get("conditions", [])
    if (not isinstance(active, list) or len(active) > len(CONDITIONS)
            or not all(isinstance(key, str) and key in CONDITIONS for key in active)
            or len(active) != len(set(active))):
        raise ValueError("Выберите состояния из справочника без повторений.")
    if "wallet" in play:
        wallet = play["wallet"]
        if not isinstance(wallet, dict) or wallet.keys() != {"cp", "sp", "ep", "gp", "pp"}:
            raise ValueError("В кошельке должны быть указаны все пять видов монет.")
        for count in wallet.values():
            number(count, 999999999)
    if "sheet" in play:
        from sheet_state import validate_sheet
        validate_sheet(play["sheet"], data["build"]["items"])
    if not isinstance(play["slots"], list) or len(play["slots"]) != 9:
        raise ValueError("Нужны счётчики девяти кругов.")
    for count, limit in zip(play["slots"], stats["slots"], strict=True):
        number(count, limit)
    spent = play.get("hitDiceSpent", {})
    if not isinstance(spent, dict) or spent.keys() - stats["hitDice"].keys():
        raise ValueError("Укажите только доступные герою кости хитов.")
    for die, count in spent.items():
        number(count, stats["hitDice"][die])
    limits = resource_limits(data["build"], stats, books["classes"])
    if not isinstance(play["uses"], dict) or play["uses"].keys() - limits.keys():
        raise ValueError("У этого героя нет такого ресурса.")
    for key, count in play["uses"].items():
        number(count, limits[key])
    prepared = play["prepared"]
    if (not isinstance(prepared, list) or len(prepared) > len(data["build"]["spells"])
            or not all(isinstance(s, str) and s in data["build"]["spells"] for s in prepared)
            or len(set(prepared)) != len(prepared)):
        raise ValueError("Отмечать можно только заклинания из своей книги.")
