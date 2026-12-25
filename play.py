"""Mutable play counters are separate from class choices and never grant levels."""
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
    if not isinstance(play, dict) or "build" not in data or set(play) - {"hitDiceSpent"} != {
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
