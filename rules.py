"""Server-side calculations for the first-level CCL wizard. See docs/RULES.md."""

import json
from pathlib import Path

RULES = json.loads((Path(__file__).parent / "data" / "rules.json").read_text(encoding="utf-8-sig"))
LEVEL = 1
PB = 2


def _choice(collection, key, error):
    if not isinstance(key, str) or key not in RULES[collection]:
        raise ValueError(error)
    return RULES[collection][key]


def _six_integers(values):
    return (
        isinstance(values, dict)
        and values.keys() == RULES["abilities"].keys()
        and all(type(value) is int for value in values.values())
    )


def _scores(base, bonus, background):
    if not _six_integers(base) or sorted(base.values(), reverse=True) != RULES["standardArray"]:
        raise ValueError("Распределите 15, 14, 13, 12, 10 и 8 по одному разу между шестью характеристиками.")
    if not _six_integers(bonus) or sorted(bonus.values()) not in (
        [0, 0, 0, 0, 1, 2],
        [0, 0, 0, 1, 1, 1],
    ):
        raise ValueError("Распределите бонусы предыстории как +2 и +1 или по +1 к трём характеристикам.")
    for key, value in bonus.items():
        if value and key not in background["abilities"]:
            raise ValueError(f'Предыстория «{background["name"]}» не повышает характеристику «{RULES["abilities"][key]}».')
    return {key: base[key] + bonus[key] for key in RULES["abilities"]}


def _proficiencies(chosen, cls, background):
    count = cls["skillCount"]
    if not isinstance(chosen, list) or len(chosen) != count:
        raise ValueError(f"Выберите ровно {count} навыка класса.")
    if not all(isinstance(s, str) and s in cls["skills"] for s in chosen):
        raise ValueError("Выберите навыки из списка доступных классу.")
    if len(set(chosen)) != count:
        raise ValueError("Каждый навык класса можно выбрать только один раз.")
    if set(chosen).intersection(background["skills"]):
        raise ValueError("Предыстория уже даёт этот навык. Выберите другой навык класса.")
    return [*background["skills"], *chosen]


def _term(value, title):
    sign = "+" if value >= 0 else "−"
    return f" {sign} {abs(value)} ({title})"


def _defense(cls, armor, mods):
    ac = armor["base"]
    reason = f'{ac} ({armor["name"]})' if not armor["shield"] else str(ac)
    category = armor["category"]
    if category != "heavy":
        dex = mods["dex"]
        if category == "medium":
            dex = min(2, dex)
        ac += dex
        reason += _term(dex, "ЛОВ, до +2" if category == "medium" else "ЛОВ")
    extra = cls["unarmored"]
    # Pick a single base AC. Ordinary unarmored AC is better if the extra modifier is negative.
    if category == "none" and extra and mods[extra] > 0:
        ac += mods[extra]
        reason += _term(mods[extra], "ТЕЛ" if extra == "con" else "МДР")
    if armor["shield"]:
        ac += 2
        reason += _term(2, "щит")
    return ac, reason


def calculate(data):
    """Validate original choices. All derived fields are recomputed server-side."""
    if not isinstance(data, dict):
        raise ValueError("Передайте параметры персонажа в виде объекта.")
    cls = _choice("classes", data.get("classId"), "Выберите класс из списка.")
    species = _choice("species", data.get("speciesId"), "Выберите вид из списка.")
    background = _choice("backgrounds", data.get("backgroundId"), "Выберите предысторию из списка.")
    armor = _choice("armor", data.get("armorId"), "Выберите вариант защиты из списка.")
    if data["armorId"] not in cls["armor"]:
        raise ValueError("Этот вариант защиты недоступен для класса в конструкторе.")
    scores = _scores(data.get("base"), data.get("bonus"), background)
    mods = {key: (score - 10) // 2 for key, score in scores.items()}
    proficient = _proficiencies(data.get("skills"), cls, background)
    skills = {
        key: mods[skill["ability"]] + (PB if key in proficient else 0)
        for key, skill in RULES["skills"].items()
    }
    saves = {key: mod + (PB if key in cls["saves"] else 0) for key, mod in mods.items()}

    hp_bonus = species["hpPerLevel"] * LEVEL
    hp = cls["hitDie"] + mods["con"] + hp_bonus
    hp_reason = f'{cls["hitDie"]} ({cls["name"]})' + _term(mods["con"], "ТЕЛ")
    if hp_bonus:
        hp_reason += _term(hp_bonus, species["name"])
    ac, ac_reason = _defense(cls, armor, mods)
    speed = species["speed"]
    speed_reason = f'{speed} фт. ({species["name"]})'
    if scores["str"] < armor["strength"]:
        speed -= 10
        speed_reason += f' − 10 фт. (Сила ниже {armor["strength"]})'
    initiative = mods["dex"]
    initiative_reason = f"{initiative:+d} (ЛОВ)"
    if background.get("initiativeProficiency"):
        initiative += PB
        initiative_reason += _term(PB, background["feat"])
    gold = cls["gold"] + background["gold"] - armor["cost"]
    if gold < 0:
        raise ValueError("На этот вариант защиты не хватает стартового золота.")
    gold_reason = (
        f'{cls["gold"]} (класс) + {background["gold"]} (предыстория)'
        f' − {armor["cost"]} (защита)'
    )

    return {
        "level": LEVEL, "pb": PB, "hp": hp, "ac": ac, "speed": speed,
        "initiative": initiative, "passive": 10 + skills["perception"],
        "scores": scores, "mods": mods, "saves": saves, "skills": skills,
        "proficient": proficient, "stealthDisadvantage": armor["stealthDisadvantage"],
        "hpReason": hp_reason, "acReason": ac_reason, "speedReason": speed_reason,
        "initiativeReason": initiative_reason, "gold": gold, "goldReason": gold_reason,
    }
