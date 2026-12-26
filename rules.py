"""Server-side calculations for CCL, including the legacy level-one format. See docs/RULES.md."""

import json
from pathlib import Path

RULES = json.loads((Path(__file__).parent / "data" / "rules.json").read_text(encoding="utf-8-sig"))
BOOKS = {
    key: json.loads((Path(__file__).parent / "data" / f"{key}.json").read_text(encoding="utf-8-sig"))
    for key in ("classes", "spells", "items", "feats")
}
BUILD_KEYS = set("levels levelOrder subclasses lineage size spellAbility speciesSkill originFeat extraSkills "
                 "multiclassSkills increases feats spells items".split())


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


def _require(ok, message):
    if not ok:
        raise ValueError(message)


def _build(data, species):
    first = data["classId"]
    if "build" not in data:
        return {"levels": {first: 1}, "levelOrder": [first], "subclasses": {}, "lineage": "", "size": species["sizes"][0],
                "spellAbility": "", "speciesSkill": "", "originFeat": "", "extraSkills": [],
                "multiclassSkills": {}, "increases": {}, "feats": {}, "spells": [], "items": []}
    b = data["build"]
    optional = {"fightingStyles", "expertise", "metamagic", "maneuvers"}
    _require(isinstance(b, dict) and b.keys() - optional - {"hpRolls", "wornArmorId", "scholar", "languages", "languageChoices", "terrain", "starMap"} == BUILD_KEYS, "Проверьте состав данных развития.")
    _require(all(isinstance(b.get(key, []), list) for key in optional), "Проверьте списки выбранных умений.")
    for key in ("levels", "subclasses", "multiclassSkills", "increases", "feats"):
        _require(isinstance(b[key], dict), "Проверьте параметры классов и развития.")
    for key in ("extraSkills", "items", "spells"):
        _require(isinstance(b[key], list), "Навыки, заклинания и вещи должны быть списками.")
    levels = b["levels"]
    _require(first in levels and levels.keys() <= RULES["classes"].keys()
             and all(type(n) is int and 1 <= n <= 20 for n in levels.values()) and sum(levels.values()) <= 20,
             "Укажите от 1 до 20 уровней суммарно, включая основной класс.")
    order = b["levelOrder"]
    _require(isinstance(order, list) and len(order) == sum(levels.values()) and order[0] == first
             and all(order.count(key) == n for key, n in levels.items()),
             "История повышения должна начинаться с основного класса и совпадать с уровнями.")
    _require(b["subclasses"].keys() <= levels.keys() and b["multiclassSkills"].keys() <= levels.keys() - {first},
             "Уберите выборы, которые не относятся к текущим классам.")
    return b


def _origin(b, species, bg, warnings):
    options = [
        ("lineage", species["lineages"], "наследие"),
        ("spellAbility", species["spellAbilities"], "характеристику магии вида"),
        ("speciesSkill", species["skillOptions"], "навык вида"),
        ("originFeat", species["featOptions"], "черту происхождения"),
    ]
    _require(isinstance(b["size"], str) and b["size"] in species["sizes"], "Выберите доступный размер.")
    for field, allowed, label in options:
        key = b[field]
        _require(isinstance(key, str) and (not key or key in allowed), f"Выберите {label} из списка.")
        if allowed and not key and field != "speciesSkill":
            warnings.append(f"Выберите {label}.")
    ids = [bg["featId"]]
    if b["originFeat"]:
        feat_id = b["originFeat"]
        _require(feat_id not in ids or RULES["originFeats"][feat_id]["repeatable"],
                 "Предыстория уже даёт эту черту.")
        ids.append(feat_id)
    return ids


def _plan(b, first, scores, origins, warnings, bkg):
    levels = b["levels"]
    taken = dict.fromkeys(levels, 0)
    armor, weapons, tools, slots, features = [], [], [], [], []
    caster = fighting = False
    for total, key in enumerate(b["levelOrder"], start=1):
        taken[key] += 1
        n = taken[key]
        level = levels[key]
        cls = RULES["classes"][key]
        book = BOOKS["classes"][key]
        sub = b["subclasses"].get(key, "")
        _require(isinstance(sub, str) and (not sub or level >= 3 and sub in book["subclasses"]),
                 f'Проверьте подкласс. {cls["name"]} получает его с 3-го уровня.')
        if n == 3 and not sub:
            warnings.append(f'Не указан подкласс ({cls["name"]}).')
        if n == 1 and key != first:
            for check in (first, key):
                target = RULES["classes"][check]
                _require(all(any(scores[stat] >= 13 for stat in group) for group in target["multiclass"]),
                         f'Для мультикласса не выполнены требования класса «{target["name"]}».')
        if n == 1:
            armor.extend(cls["armorProficiencies" if key == first else "multiclassArmor"])
            weapons.extend(cls["weapons" if key == first else "multiclassWeapons"])
            tools.extend(cls["tools" if key == first else "multiclassTools"])
        if n == 3 and sub == "college_of_valor":
            armor.extend(("medium", "shield"))
            weapons.append("Воинское оружие")
        caster = caster or bool(cls["caster"]) or (n >= 3 and sub in ("eldritch_knight", "arcane_trickster"))
        fighting = fighting or key == "fighter" or (key in ("paladin", "ranger") and n >= 2)
        if n not in (4, 8, 12, 16, 19) and not (key == "fighter" and n in (6, 14) or key == "rogue" and n == 10):
            continue
        slot = f"{key}-{n}"
        slots.append(slot)
        increase = b["increases"].get(slot, {})
        _require(isinstance(increase, dict) and increase.keys() <= scores.keys()
                 and all(type(v) is int and 1 <= v <= 2 for v in increase.values()),
                 "Укажите только повышаемые характеристики и целые бонусы +1 или +2.")
        gain, cap = 2, 20
        if slot in b["feats"]:
            feat_id = b["feats"][slot]
            _require(isinstance(feat_id, str) and feat_id in BOOKS["feats"], "Выберите черту из списка.")
            feat = BOOKS["feats"][feat_id]
            req = feat["requires"]
            _require((feat["kind"] != "style" or fighting) and total >= feat["minLevel"] and (not req["caster"] or caster)
                     and (not req["armor"] or req["armor"] in armor)
                     and (not req["any13"] or any(scores[a] >= 13 for a in req["any13"])),
                     f'Не выполнены требования черты «{feat["name"]}».')
            _require(feat["repeatable"] or feat_id not in features + origins, "Эту черту нельзя выбрать повторно.")
            _require(increase.keys() <= set(feat["abilities"]), "Черта не позволяет повысить эту характеристику.")
            if feat_id == "resilient":
                already = set(RULES["classes"][first]["saves"])
                if taken.get("rogue", 0) >= 15:
                    already.update(("wis", "cha"))
                _require(taken.get("monk", 0) < 14 and not (already & increase.keys()),
                         "Выберите спасбросок без владения.")
            gain, cap = feat["gain"], feat["cap"]
            features.append(feat_id)
            armor.extend({"lightly_armored": ["light", "shield"], "moderately_armored": ["medium"],
                          "heavily_armored": ["heavy"]}.get(feat_id, []))
        spent = sum(increase.values())
        _require(spent <= gain, "Превышено число повышений характеристик.")
        if spent < gain:
            warnings.append(f'{cls["name"]}, ур. {n} — осталось распределить {gain - spent}.')
        for stat, amount in increase.items():
            scores[stat] += amount
            _require(scores[stat] <= cap, f"Нельзя повысить характеристику выше {cap}.")
    _require((b["increases"].keys() | b["feats"].keys()) <= set(slots),
             "Это повышение ещё не доступно на выбранных уровнях.")
    for key, stats in (("barbarian", ("str", "con")), ("monk", ("dex", "wis"))):
        if levels.get(key) == 20:
            for stat in stats:
                scores[stat] = min(25, scores[stat] + 4)
    tools.extend(RULES["backgrounds"][bkg].get("tools", []))
    return {"armorProficiencies": list(dict.fromkeys(armor)), "weapons": list(dict.fromkeys(weapons)),
            "tools": list(dict.fromkeys(tools)), "featSlots": slots}, features


def _other_skills(b, known, extra_count, warnings):
    def add(ids, candidates, count):
        _require(isinstance(ids, list) and len(ids) <= count, "Проверьте число дополнительных навыков.")
        for skill in ids:
            _require(isinstance(skill, str) and skill in candidates and skill not in known,
                     "Выберите доступные дополнительные навыки без повторов.")
            known.append(skill)
        return count - len(ids)

    if b["speciesSkill"]:
        add([b["speciesSkill"]], RULES["skills"], 1)
    for key, ids in b["multiclassSkills"].items():
        cls = RULES["classes"][key]
        add(ids, cls["skills"], cls["multiclassSkills"])
    if add(b["extraSkills"], RULES["skills"], extra_count):
        warnings.append("Остались владения от черты. Выберите навыки или отметьте инструменты в заметках.")


def _languages(b):
    """Character Rules pc_02 and class features, keyed by class level, including multiclass."""
    catalog = RULES["languages"]
    levels = b["levels"]
    sources = {"lang_common": "pc_02"}
    if "druid" in levels:
        sources["lang_druidic"] = "cf_cls_druid_01_01"
    slots = {}
    if "rogue" in levels:
        sources["lang_thieves_cant"] = "cf_cls_rogue_01_03"
        slots["rogue"] = ("cf_cls_rogue_01_03", 1)
    if levels.get("ranger", 0) >= 2:
        slots["ranger"] = ("cf_cls_ranger_02_01", 2)

    picks = b.get("languages", [])
    additional = b.get("languageChoices", {})
    _require(isinstance(additional, dict) and additional.keys() <= slots.keys(),
             "Проверьте источники дополнительных языков и уровни классов.")
    _require(isinstance(picks, list) and len(picks) <= 2
             and all(isinstance(k, str) and k in catalog and catalog[k]["category"] == "standard"
                     and not catalog[k]["initial"] for k in picks) and len(set(picks)) == len(picks),
             "Выберите до двух разных стандартных языков помимо Общего.")
    sources.update(dict.fromkeys(picks, "pc_02"))
    remaining = 2 - len(picks)
    for cls, (source, count) in slots.items():
        chosen = additional.get(cls, [])
        _require(isinstance(chosen, list) and len(chosen) <= count,
                 "Превышено число дополнительных языков или указан неверный формат.")
        for key in chosen:
            _require(isinstance(key, str) and key in catalog and key not in sources,
                     "Выберите дополнительные языки из списка без повторения уже известных.")
            sources[key] = source
        remaining += count - len(chosen)
    return sources, remaining


def _class_choices(b, advice):
    """Use the class book's option IDs and class levels, never total level."""
    sorcerer = b["levels"].get("sorcerer", 0)
    fighter = b["levels"].get("fighter", 0)
    sorcery = BOOKS["classes"]["sorcerer"]
    battle = BOOKS["classes"]["fighter"]["subclasses"]["battle_master"]
    metamagic = sorcery["levels"][sorcerer - 1]["metamagic_count"] if sorcerer else 0
    maneuvers = 0
    if b["subclasses"].get("fighter") == "battle_master" and fighter >= 3:
        # PHB 2024 p. 71, Combat Superiority. The class table has no maneuver-count column.
        maneuvers = 3 + sum(2 for n in (7, 10, 15) if fighter >= n)

    def options(book, tag, field, count, label):
        ids = [row["id"] for row in book["features"] if row.get("option") == tag] if count else []
        picks = b.get(field, [])
        _require(len(picks) <= count, f"{label} — можно выбрать не более {count}.")
        _require(all(isinstance(key, str) and key in ids for key in picks) and len(set(picks)) == len(picks),
                 f"{label} — укажите доступные варианты без повторов.")
        if len(picks) < count:
            advice.append(f"{label} — ещё можно выбрать {count - len(picks)}.")
        return ids

    return {
        "metamagicCount": metamagic, "maneuverCount": maneuvers,
        "metamagicOptions": options(sorcery, "metamagic", "metamagic", metamagic, "Метамагия"),
        "maneuverOptions": options(battle, "maneuver", "maneuvers", maneuvers, "Приёмы мастера боя"),
    }


def _training(b, proficient, features, warnings):
    levels = b["levels"]
    styles = b.get("fightingStyles", [])
    expertise = b.get("expertise", [])
    count = (int("fighter" in levels) + int(levels.get("paladin", 0) >= 2) + int(levels.get("ranger", 0) >= 2)
             + int(levels.get("fighter", 0) >= 7 and b["subclasses"].get("fighter") == "champion"))
    _require(len(styles) <= count and all(isinstance(k, str) and k not in features
             and BOOKS["feats"].get(k, {}).get("kind") == "style" for k in styles)
             and len(set(styles)) == len(styles), "Выберите доступные боевые стили без повторов.")
    if len(styles) < count:
        warnings.append("Можно выбрать боевые стили.")
    if "boon_of_skill" in features:
        proficient.extend(key for key in RULES["skills"] if key not in proficient)
    limit = sum(quantity for key, n, quantity in (
        ("rogue", 1, 2), ("rogue", 6, 2), ("bard", 2, 2), ("bard", 9, 2),
        ("ranger", 2, 1), ("ranger", 9, 2),
    ) if levels.get(key, 0) >= n) + int("skill_expert" in features) + int("boon_of_skill" in features)
    academic = ("arcana", "history", "investigation", "medicine", "nature", "religion")
    options = [k for k in academic if k in proficient and k not in expertise] if levels.get("wizard", 0) >= 2 else []
    if "scholar" in b:
        _require(isinstance(b["scholar"], str) and b["scholar"] in options,
                 "Для академических знаний выберите доступный освоенный навык без экспертности.")
    elif options:
        warnings.append("Можно выбрать академическую экспертность волшебника.")
    limit = min(limit, len(proficient) - int("scholar" in b))
    _require(len(expertise) <= limit and all(isinstance(k, str) and k in proficient for k in expertise)
             and len(set(expertise)) == len(expertise), "Для экспертности выберите разные освоенные навыки.")
    if len(expertise) < limit:
        warnings.append("Можно выбрать навыки для экспертности.")
    return {"styleCount": count, "expertiseCount": limit, "scholarOptions": options}


def _spell_access(spell, key, limits):
    source = "wizard" if key in ("fighter", "rogue") else key
    return source in spell["classes"] and (
        0 < spell["level"] <= limits["maxLevel"] or spell["level"] == 0 and limits["cantrips"] > 0
    )


def validate_prepared(data, stats, books):
    """Match spells to class allowances. A shared spell can move to another eligible class."""
    if "play" not in data:
        return
    prepared = data["play"]["prepared"]
    casting = stats["spellcasting"]
    grants = set(stats["grantedSpells"])
    _require(isinstance(prepared, list) and all(isinstance(s, str) and s in books["spells"]
             and s in data["build"]["spells"] for s in prepared) and len(set(prepared)) == len(prepared),
             "Отмечать можно только заклинания из своей книги.")
    for kind in ("cantrips", "prepared"):
        positions = [key for key, row in casting.items() for _ in range(row[kind])]
        assigned = [None] * len(positions)

        def place(spell_id, visited):
            spell = books["spells"][spell_id]
            for i, key in enumerate(positions):
                if i in visited or not _spell_access(spell, key, casting[key]):
                    continue
                visited.add(i)
                if assigned[i] is None or place(assigned[i], visited):
                    assigned[i] = spell_id
                    return True
            return False

        for spell_id in prepared:
            if spell_id in grants or (books["spells"][spell_id]["level"] == 0) != (kind == "cantrips"):
                continue
            _require(place(spell_id, set()), "Превышено число заговоров у доступных классов."
                     if kind == "cantrips" else "Превышено число подготовленных заклинаний у доступных классов.")


def _magic(b, mods, pb, species, lineage):
    casting, extra_spells, rows = {}, set(), []
    druid = b["subclasses"].get("druid")
    if "terrain" in b:
        _require(druid == "circle_of_the_land" and b["terrain"] in ("arid", "polar", "temperate", "tropical"),
                 "Выберите местность для Круга земли.")
    if "starMap" in b:
        _require(druid == "circle_of_the_stars" and type(b["starMap"]) is bool,
                 "Звёздная карта доступна только друиду Круга звёзд.")
    pact = {"count": 0, "level": 0}
    for source in (species, lineage):
        for threshold, ids in source.get("spells", {}).items():
            if sum(b["levels"].values()) >= int(threshold):
                extra_spells.update(ids)
    attacks = 1
    for key, level in b["levels"].items():
        cls = RULES["classes"][key]
        book = BOOKS["classes"][key]
        sub = book["subclasses"].get(b["subclasses"].get(key), {})
        row = book["levels"][level - 1]
        attacks = max(attacks, row["attacks"])
        for grant in book.get("grants", []) + sub.get("grants", []):
            if grant.get("map") and not b.get("starMap"):
                continue
            if grant["level"] <= level and (not grant.get("option") or grant["option"] == b.get("terrain")):
                extra_spells.add(grant["spellId"])
        caster, stat = cls["caster"], cls["spellAbility"]
        if sub.get("levels"):
            row, caster, stat = sub["levels"][level - 1], "third", "int"
        if not caster:
            continue
        if caster == "pact":
            pact = {"count": row["pactSlots"], "level": row["pactLevel"]}
            maximum = pact["level"]
        else:
            maximum = max((i + 1 for i, count in enumerate(row["slots"]) if count), default=0)
            effective = level if caster == "full" else (0 if caster == "half" else level // 3)
            rows.append((effective, row["slots"]))
        casting[key] = {"ability": stat, "dc": 8 + pb + mods[stat], "attack": pb + mods[stat],
                        "maxLevel": maximum, "cantrips": row["cantrips"], "prepared": row["prepared"]}
    slots = [0] * 9
    if len(rows) == 1:
        slots = rows[0][1]
    elif rows:
        # Round the combined Paladin and Ranger contribution up only once.
        half = sum(b["levels"].get(k, 0) for k in ("paladin", "ranger"))
        combined = sum(n for n, _ in rows) + (half + 1) // 2
        slots = BOOKS["classes"]["advancement"][combined - 1]["slots"]
    seen = set()
    if b["subclasses"].get("bard") == "college_of_valor" and b["levels"]["bard"] >= 6:
        attacks = max(2, attacks)
    for spell_id in b["spells"]:
        _require(isinstance(spell_id, str) and spell_id in BOOKS["spells"] and spell_id not in seen,
                 "Выберите заклинания из каталога без повторов.")
        seen.add(spell_id)
        spell = BOOKS["spells"][spell_id]
        _require(spell_id in extra_spells or any(
            _spell_access(spell, key, limits)
            for key, limits in casting.items()
        ), f'«{spell["name"]}» недоступно для выбранных классов и уровней.')
    return {"slots": slots, "pact": pact, "spellcasting": casting, "attacks": attacks,
            "grantedSpells": sorted(extra_spells)}


def _inventory(items, species_id, armor, strength, warnings):
    seen = set()
    _require(len(items) <= 500, "Допустимо не более 500 строк инвентаря.")
    weight, attuned, unknown = armor["weight"], 0, 0
    for entry in items:
        _require(isinstance(entry, dict) and entry.keys() == {"id", "qty", "attuned"},
                 "Проверьте поля предмета.")
        key, qty, bond = entry["id"], entry["qty"], entry["attuned"]
        _require(isinstance(key, str) and key in BOOKS["items"] and key not in seen,
                 "Выберите предметы из каталога без повторов.")
        seen.add(key)
        item = BOOKS["items"][key]
        _require(type(qty) is int and 1 <= qty <= 999 and type(bond) is bool,
                 "Укажите количество от 1 до 999 и признак настройки.")
        if bond:
            _require(qty == 1 and item.get("attunement"), "Настройте один подходящий предмет.")
            attuned += 1
        if item.get("weight") is None:
            unknown += 1
        else:
            weight += item["weight"] * qty
    _require(attuned <= 3, "Можно настроиться максимум на три предмета.")
    capacity = strength * (30 if species_id == "goliath" else 15)
    if unknown:
        warnings.append(f"Вес некоторых позиций не указан ({unknown}).")
    if weight > capacity:
        warnings.append("Превышена грузоподъёмность.")
    return {"weight": int(weight * 1000 + 0.5) / 1000, "capacity": capacity, "attuned": attuned}


def _defense(levels, armor, mods, features, subs):
    ac = armor["base"]
    reason = f'{ac} ({armor["name"]})' if not armor["shield"] else str(ac)
    category = armor["category"]
    if category != "heavy":
        dex = mods["dex"]
        if category == "medium":
            dex = min(3 if "medium_armor_master" in features else 2, dex)
        ac += dex
        reason += _term(dex, "ЛОВ")
    extra = None
    if category == "none":
        if "barbarian" in levels and mods["con"] > 0:
            extra = "con"
        if "monk" in levels and not armor["shield"] and mods["wis"] > (mods[extra] if extra else 0):
            extra = "wis"
        if (subs.get("sorcerer") == "draconic_sorcery" or
                (subs.get("bard") == "college_of_dance" and not armor["shield"])):
            if mods["cha"] > (mods[extra] if extra else 0):
                extra = "cha"
    if extra:
        ac += mods[extra]
        reason += _term(mods[extra], {"con": "ТЕЛ", "wis": "МДР", "cha": "ХАР"}[extra])
    if "defense" in features and category != "none":
        ac += 1
        reason += _term(1, "стиль")
    if armor["shield"]:
        ac += 2
        reason += _term(2, "щит")
    return ac, reason


def _hp(b, con, species, tough):
    order = b["levelOrder"]
    rolls = b.get("hpRolls", {})
    allowed = {str(n) for n in range(2, len(order) + 1)}
    _require(isinstance(rolls, dict) and rolls.keys() <= allowed, "Проверьте уровни бросков костей хитов.")
    hp, floor, dice, terms, fixed = 0, 0, {}, [], {}
    for n, key in enumerate(order, 1):
        cls = RULES["classes"][key]
        die = cls["hitDie"]
        label = f"d{die}"
        dice[label] = dice.get(label, 0) + 1
        if n == 1:
            raw = die
            terms.append(f'{die} ({cls["name"]})')
        elif str(n) in rolls:
            raw = rolls[str(n)]
            _require(type(raw) is int and 1 <= raw <= die, f"Уровень {n} — укажите бросок от 1 до {die}.")
            terms.append(f"{raw} ({label}, ур. {n})")
        else:
            raw = die // 2 + 1
            fixed[key] = fixed.get(key, 0) + 1
        # Apply the minimum per Hit Die, before species and feat bonuses.
        gain = max(1, raw + con)
        floor += gain - raw - con
        hp += gain
    for key, count in fixed.items():
        cls = RULES["classes"][key]
        terms.append(f'{count} × {cls["hitDie"] // 2 + 1} ({cls["name"]})')
    total = len(order)
    hp += total * (species["hpPerLevel"] + tough)
    reason = " + ".join(terms) + _term(total * con, "ТЕЛ")
    if floor:
        reason += _term(floor, "минимум 1 за кость")
    if species["hpPerLevel"]:
        reason += _term(total * species["hpPerLevel"], species["name"])
    if tough:
        reason += _term(total * tough, "черта")
    return hp, reason, dice


def calculate(data):
    """Validate original choices. All derived fields are recomputed server-side."""
    _require(isinstance(data, dict), "Передайте параметры персонажа в виде объекта.")
    cls = _choice("classes", data.get("classId"), "Выберите класс из списка.")
    first = data["classId"]
    species = _choice("species", data.get("speciesId"), "Выберите вид из списка.")
    bg = _choice("backgrounds", data.get("backgroundId"), "Выберите предысторию из списка.")
    starting_armor = _choice("armor", data.get("armorId"), "Выберите вариант защиты из списка.")
    b = _build(data, species)
    armor = _choice("armor", b["wornArmorId"], "Выберите текущую защиту из списка.") if "wornArmorId" in b else starting_armor
    levels = b["levels"]
    level = sum(levels.values())
    pb = 2 + (level - 1) // 4
    scores = _scores(data.get("base"), data.get("bonus"), bg)
    proficient = _proficiencies(data.get("skills"), cls, bg)
    warnings, extra, features = [], {}, []
    if "build" in data:
        origins = _origin(b, species, bg, warnings)
        extra, features = _plan(b, first, scores, origins, warnings, data["backgroundId"])
        trained = extra["armorProficiencies"]
        for kit in (starting_armor, armor):
            _require((kit["category"] == "none" or kit["category"] in trained)
                     and (not kit["shield"] or "shield" in trained), "Нет владения выбранной бронёй или щитом.")
    else:
        _require(data["armorId"] in cls["armor"], "Этот вариант защиты недоступен для класса в конструкторе.")
        origins = [bg["featId"]]
    sources, remaining = _languages(b)
    extra.update(languageSources=sources, languageRemaining=remaining)
    # Older builds without a languages field retain their original optional-list semantics.
    if "build" not in data or "languages" in b or "languageChoices" in b or len(sources) > 1 or remaining > 2:
        extra["languages"] = list(sources)
    all_feats = origins + features
    passive = [RULES["originFeats"].get(k, {}) for k in all_feats]
    if "build" in data:
        advice = []
        count = sum(f.get("skillCount", 0) for f in passive) + int("skill_expert" in features)
        _other_skills(b, proficient, count, advice)
        extra.update(_training(b, proficient, features, advice))
        extra.update(_class_choices(b, advice))
        if "languages" in extra and remaining:
            advice.append(f"Языки — ещё можно выбрать {remaining}.")
        if not b["speciesSkill"] and set(species["skillOptions"]) - set(proficient):
            warnings.append("Выберите навык вида.")
        for key in levels:
            c = RULES["classes"][key]
            if (key != first and c["multiclassSkills"] > len(b["multiclassSkills"].get(key, []))
                    and set(c["skills"]) - set(proficient)):
                warnings.append(f'Выберите навык мультикласса ({c["name"]}).')
        extra["pending"] = warnings.copy()
        warnings.extend(advice)
        if features:
            warnings.append("У черт развития учтены повышения характеристик и отдельные постоянные эффекты.")
    mods = {key: (score - 10) // 2 for key, score in scores.items()}
    half = pb // 2 if levels.get("bard", 0) >= 2 else 0
    skills = {k: mods[s["ability"]] + (pb if k in proficient else half) for k, s in RULES["skills"].items()}
    for skill in b.get("expertise", []) + ([b["scholar"]] if "scholar" in b else []):
        skills[skill] += pb
    trained_saves = set(cls["saves"])
    if levels.get("monk", 0) >= 14:
        trained_saves.update(mods)
    if levels.get("rogue", 0) >= 15:
        trained_saves.update(("wis", "cha"))
    for slot, feat_id in b["feats"].items():
        if feat_id == "resilient":
            change = b["increases"].get(slot, {})
            trained_saves.update(change)
    saves = {key: mod + (pb if key in trained_saves else 0) for key, mod in mods.items()}
    hp, hp_reason, dice = _hp(b, mods["con"], species, sum(f.get("hpPerLevel", 0) for f in passive))
    if "boon_of_fortitude" in features:
        hp += 40
        hp_reason += _term(40, "эпический дар")
    if b["subclasses"].get("sorcerer") == "draconic_sorcery":
        hp += levels["sorcerer"]
        hp_reason += _term(levels["sorcerer"], "драконья стойкость")
    ac, ac_reason = _defense(levels, armor, mods, features + b.get("fightingStyles", []), b["subclasses"])
    lineage = species["lineages"].get(b["lineage"], {})
    speed = lineage.get("speed", species["speed"])
    speed_reason = f'{speed} фт. ({lineage.get("name", species["name"])})'
    if scores["str"] < armor["strength"]:
        speed -= 10
        speed_reason += " − 10 фт. (Сила ниже порога)"
    for key in ("barbarian", "monk", "ranger"):
        n = levels.get(key, 0)
        if not n or "build" not in data or armor["category"] == "heavy":
            continue
        if key == "monk" and (armor["shield"] or armor["category"] != "none"):
            continue
        bonus = BOOKS["classes"][key]["levels"][n - 1]["speedBonus"]
        if (key == "barbarian" and n >= 5) or (key == "ranger" and n >= 6):
            bonus = 10
        if bonus:
            speed += bonus
            speed_reason += _term(bonus, RULES["classes"][key]["name"])
    for key, amount in (("speedy", 10), ("boon_of_speed", 30)):
        if key in features:
            speed += amount
            speed_reason += _term(amount, BOOKS["feats"][key]["name"])
    initiative = mods["dex"]
    initiative_reason = f"{initiative:+d} (ЛОВ)"
    if any(f.get("initiativeProficiency") for f in passive):
        initiative += pb
        initiative_reason += _term(pb, RULES["originFeats"]["alert"]["name"])
    discount = max((f.get("discountPercent", 0) for f in passive), default=0)
    # Only the starting kit is purchased. A replacement leaves the old kit in camp.
    cost = starting_armor["cost"] * (100 - discount) / 100
    gold = round(cls["gold"] + bg["gold"] - cost, 2)
    _require(gold >= 0, "На этот вариант защиты не хватает стартового золота.")
    gold_reason = f'{cls["gold"]} (класс) + {bg["gold"]} (предыстория) − {cost:g} (защита)'
    if discount:
        gold_reason += f" со скидкой {discount}%"
    if "build" in data:
        extra.update(_magic(b, mods, pb, species, lineage))
        extra.update(_inventory(b["items"], data["speciesId"], armor, scores["str"], warnings))
        extra.update(warnings=warnings, hitDice=dice, size=b["size"],
                     darkvision=lineage.get("darkvision", species.get("darkvision", 0)))
    return {
        "level": level, "pb": pb, "hp": hp, "ac": ac, "speed": speed,
        "initiative": initiative, "passive": 10 + skills["perception"],
        "scores": scores, "mods": mods, "saves": saves, "skills": skills,
        "proficient": proficient, "stealthDisadvantage": armor["stealthDisadvantage"],
        "hpReason": hp_reason, "acReason": ac_reason, "speedReason": speed_reason,
        "initiativeReason": initiative_reason, "gold": gold, "goldReason": gold_reason, **extra,
    }
