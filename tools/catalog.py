"""Generate the public CCL catalogs from a private set of normalized book tables.

Pass the directory containing PhbBook, TmBook and SrdBook as a positional argument.
No original rows, prose fields, local references or book files are copied verbatim.
"""

import argparse
import json
import re
from collections import defaultdict
from pathlib import Path


SCHOOLS = dict(Abjuration="Ограждение", Conjuration="Вызов", Divination="Прорицание",
               Enchantment="Очарование", Evocation="Воплощение", Illusion="Иллюзия",
               Necromancy="Некромантия", Transmutation="Преобразование")
DAMAGE = dict(Bludgeoning="Дробящий", Slashing="Рубящий", Piercing="Колющий", Force="Силовой",
              Psychic="Психический", Poison="Яд", Fire="Огонь", Cold="Холод", Radiant="Излучение",
              Acid="Кислота", Thunder="Звук", Lightning="Электричество", Necrotic="Некротический")
MASTERY = dict(Cleave="Рассечение", Graze="Касание", Nick="Быстрый удар", Push="Толчок",
               Sap="Ослабление", Slow="Замедление", Topple="Опрокидывание", Vex="Досада")
CATEGORIES = dict(Potion="Зелье", Gear="Снаряжение", Tool="Инструмент", Ingested="Пищевой яд",
                  Inhaled="Вдыхаемый яд", Injury="Травматический яд", Contact="Контактный яд",
                  Oil="Масло", Basic="Базовый яд", **{"Wondrous Item": "Чудесный предмет"})
SHEETS = (
    "Оружие", "Доспехи", "Снаряжение", "Инструменты", "Наборы", "Монеты", "Транспорт",
    "Чудесные предметы", "Посохи", "Волшебные палочки", "Жезлы", "Свитки", "Пояса",
    "Шлема", "Перчатки", "Сапоги", "Плащи", "Кольца", "Ожерелья", "Зелья",
    "Масла", "Яды", "Препараты", "Услуги", "Безделушки",
)
TIME = dict(action="Действие", bonus_action="Бонусное действие", reaction="Реакция",
            action_or_8h="Действие или 8 ч", instantaneous="Мгновенно", special="Особая",
            until_dispelled="До рассеивания", until_dispelled_or_triggered="До рассеивания или срабатывания")
UNITS = dict(minute="мин", hour="ч", day="дн.", round="раунд.", ft="фт.", mi="ми")
RANGES = dict(self="На себя", touch="Касание", unlimited="Без ограничения", special="Особая",
              sight="В пределах видимости")


def clean(**fields):
    # Zero is a valid quantity, e.g. cantrips and no ability modifier.
    return {k: v for k, v in fields.items() if v is not None and v != []}


def bare(key):
    return key.removeprefix("itm_").removeprefix("sp_") if key else None


def norm(name):
    return re.sub("[^a-z0-9]", "", name.lower())


def time_label(unit, value):
    if unit in TIME:
        return TIME[unit]
    return f"{value} {UNITS[unit]}"


def dice(value):
    """Only keep complete formulas, never extract the first die from a multi-step effect."""
    if value is not None and re.fullmatch(r"[0-9d +МL−-]+", str(value)):
        return str(value).replace(" ", "").replace("М", "mod")


# Each branch is an independent fact, not an instruction to sum the effects.
# Labels distinguish alternate shapes, separate turns and conditional damage.
DAMAGE_BRANCHES = {
    "acid_arrow": {"попадание": "4d4", "затем": "2d4"},
    "animate_objects": {"до среднего": "1d4+3", "большой": "2d6+3+mod", "огромный": "2d12+3+mod"},
    "arcane_hand": {"кулак": "5d8", "захват": "4d6+mod"},
    "call_lightning": {"молния": "3d10", "добавка в грозу": "+1d10"},
    "conjure_elemental": {"первый урон": "8d8", "повтор": "4d8"},
    "delayed_blast_fireball": {"начальный запас": "12d6", "за ход": "+1d6"},
    "divine_smite": {"попадание": "+2d8", "добавка против нежити и исчадий": "+1d8"},
    "earthquake": {"строение": "50", "обвал": "12d6"},
    "eldritch_blast": {"луч": "1d10"},
    "enlarge_reduce": {"рост": "+1d4", "уменьшение": "-1d4"},
    "giant_insect": {"ближняя атака": "1d6+3+L", "яд": "1d4", "дальний бой": "1d10+3+L"},
    "magic_missile": {"дротик": "1d4+1"},
    "meld_into_stone": {"разрушение": "6d6", "уничтожение": "50"},
    "power_word_kill": {"выше 100 ОЗ": "12d12"},
    "prismatic_wall": {"повреждающий слой": "12d6"},
    "scorching_ray": {"луч": "2d6"},
    "searing_smite": {"попадание": "+1d6", "начало хода": "1d6"},
    "sorcerous_burst": {"базовый бросок": "1d8", "добавочная кость": "+1d8"},
    "spike_growth": {"за 5 футов": "2d4"},
    "storm_of_vengeance": {"сразу": "2d6", "ход 2": "4d6", "ход 3": "10d6",
                           "ход 4": "2d6", "ходы 5–10": "1d6"},
    "summon_dragon": {"атака": "1d6+4+L", "дыхание": "2d6"},
    "symbol": {"смерть": "10d10"},
    "teleport": {"неудача": "3d10"},
    "tsunami": {"сразу": "6d10", "первое продвижение": "5d10"},
    "vitriolic_sphere": {"сразу": "10d4", "затем": "5d4"},
    "wall_of_ice": {"появление": "10d6", "ледяной воздух": "5d6"},
    "web": {"горение": "2d4"},
    "weird": {"сразу": "10d10", "затем": "5d10"},
    "wish": {"за уровень при стрессе": "1d10"},
    "witch_bolt": {"сразу": "2d12", "повтор": "1d12"},
    "summon_aberration": {"вариант 1": "1d10+3+L", "вариант 2": "1d8+3+L", "аура": "2d6"},
    "summon_fiend": {"демон": "1d12+3+L", "дьявол": "2d6+3+L", "юголот": "1d8+3+L", "взрыв": "2d10+L"},
    "summon_construct": {"атака": "1d8+4+L", "жар": "1d10"},
    "summon_celestial": {"мститель": "2d6+2+L", "защитник": "1d10+3+L"},
    "summon_undead": {"призрак": "1d8+3+L", "скелет": "2d4+3+L", "гниение": "1d6+3+L", "за 5 футов": "1d10"},
    "hunger_of_hadar": {"начало хода": "2d6", "конец хода при провале": "2d6"},
    "armor_of_agathys": {"ответный урон": "5"},
    "lightning_arrow": {"цель": "4d8", "область": "2d8"},
    "toll_the_dead": {"полные ОЗ": "1d8", "есть раны": "1d12"},
    "steel_wind_strike": {"попадание": "6d10"},
    "ice_knife": {"попадание": "1d10", "взрыв": "2d6"},
}
HEALING_BRANCHES = {
    "aura_of_life": {"при нуле ОЗ": "1"}, "find_steed": {"небожитель": "2d8+L"},
    "goodberry": {"ягода": "1"}, "heroes_feast": {"максимум и текущие ОЗ": "2d10"},
    "mass_heal": {"общий предел": "700"}, "raise_dead": {"возвращение": "1"},
    "regenerate": {"сразу": "4d8+15", "начало хода": "1"}, "revivify": {"возвращение": "1"},
    "summon_aberration": {"слаад, от 1 ОЗ": "5"}, "summon_celestial": {"касание": "2d8+L"},
}


def add_scaling(spells, effects):
    for effect in effects:
        spell = spells[bare(effect["spell_id"])]
        kind = effect.get("scaling_kind")
        delta = effect.get("scaling_per_slot")
        base = effect.get("slot_base")
        sides = effect.get("dice_sides")
        if kind in {"dice", "targets", "attacks", "darts", "flat"} and delta and base:
            if kind == "dice" and not sides:
                continue
            step = clean(kind=kind, above=base, add=delta, sides=sides if kind == "dice" else None,
                         damageType=effect.get("damage_type") if kind == "dice" else None)
            scales = spell.setdefault("perSlot", [])
            if step not in scales:
                scales.append(step)
        if effect.get("level_breakpoints") == "5|11|17":
            spell["cantripScale"] = {"levels": [5, 11, 17], "kind": kind.removeprefix("cantrip_")}


MATERIAL_NAMES = {
    "rg_aberrant_vial": "Флакон с платиной, щупальцем и глазом",
    "rg_gilded_acorn": "Жёлудь с позолотой, перо, мех, хвост рыбы",
    "rg_elemental_vial": "Флакон с золотом, воздух, камень, пепел, вода",
}


def spells_catalog(phb, access, srd, tables):
    classes = defaultdict(dict)
    for row in access:
        classes[row["spell_id"]][row["class_id"].removeprefix("cls_")] = row["list_page"]

    reagents = {r["reagent_id"]: r for r in tables["Реагенты"]}
    costs = defaultdict(list)
    for c in tables["Компоненты заклинаний"]:
        if c["component_type"] == "M":
            reagent = reagents[c["reagent_id"]]
            costs[c["spell_id"]].append(clean(
                name=MATERIAL_NAMES.get(c["reagent_id"], reagent["name_ru"]),
                quantity=c["quantity"], unit=c["unit"], per=c["per"],
                price=c["price_gp"], consumed=c["consumed"], alternative=c.get("choice_group"),
                focus=bool(c["focus_allowed"]),
            ))

    mechanical = {r["spell_id"]: r for r in tables["Заклинания"]}
    result = {}
    for entry in phb:
        sid = entry["spell_id"]
        row = mechanical[sid]
        ids = sorted(classes[sid])
        idx = entry["srd_index"]
        ref = entry if idx is None else srd[idx]
        components = entry["comp"] if idx is None else ref["components"]
        if idx is not None:
            # One cached index omits Sorcerer on Mind Spike. The printed stat block (p.149)
            # includes it, as does the class table. Do not copy the incomplete index.
            names = set(c.lower() for c in ref["classes"])
            if sid == "sp_mind_spike" and "(Sorcerer, Warlock, Wizard)" in ref["block"]:
                names.add("sorcerer")
            if (names != set(ids) or entry["name_en"] != ref["name"]
                    or bool(row["ritual"]) != ref["ritual"]
                    or bool(row["concentration"]) != ref["concentration"]):
                raise ValueError(f"Unresolved spell difference: {sid}")
        if (ref["level"] != row["level"]
                or components != "".join(c for c in "VSM" if row[c.lower()])):
            raise ValueError(f"Check spell mechanics: {sid}")
        units = row["range_unit"]
        distance = (f'{row["range_value"]} {UNITS[units]}' if units else RANGES[row["range_type"]])
        duration = time_label(row["duration_unit"], row["duration_value"])
        dimensions = {k: row[k + "_ft"] for k in ("radius", "length", "width", "height")
                      if isinstance(row[k + "_ft"], (int, float))}
        key = bare(sid)
        damage = DAMAGE_BRANCHES.get(key)
        healing = HEALING_BRANCHES.get(key)
        result[key] = clean(
            name=entry["name_ru"], nameEn=entry["name_en"], kind="spell",
            source="srd" if idx is not None else "phb", page=ref["page"], phbPage=entry["page"],
            level=ref["level"], classes=ids, classPages=classes[sid], school=SCHOOLS[ref["school"]],
            phbSchool=SCHOOLS[row["school"]] if row["school"] != ref["school"] else None,
            castingTime=time_label(row["cast_unit"], row["cast_value"]), range=distance,
            duration=("До " if row["duration_max"] else "") + duration, components=components,
            ritual=bool(row["ritual"]), concentration=bool(row["concentration"]),
            materials=costs[sid], rangeFt=row["range_value"] if units == "ft" else None,
            area=row["area_shape"], dimensionsFt=dimensions or None,
            saves=row["save_ability"].lower().split("|") if row["save_ability"] else [],
            attack={"melee_spell": "melee", "ranged_spell": "ranged"}.get(row["attack_kind"]),
            damage=next(iter(damage.values())) if damage else dice(row["damage"]),
            damageByCase=damage, damageType=row["damage_type"],
            healing=next(iter(healing.values())) if healing else dice(row["healing"]),
            healingByCase=healing,
            errataYear=2026 if row["errata_id"] == "PHB26" else None,
        )
    add_scaling(result, tables["Эффекты заклинаний"])
    return result


def item_kind(row, sheet):
    if row["magic"]:
        return "magic"
    if sheet == "Оружие" and row["type"] in ("Простое", "Воинское"):
        return "weapon"
    if sheet == "Доспехи" and not row["item_id"].startswith("itm_barding_"):
        return "armor"
    return "service" if sheet == "Услуги" else "gear"


def enrich_item(row, sheet, group, rarity, srd):
    key = bare(row["item_id"])
    item_type = row["type"]
    official = srd.get(norm(row["name_en"]))
    weight, price = row["weight_lb"], row["price_gp"]
    if official:
        # A null SRD value is not a free or weightless object.
        if official["cost"] is not None:
            price = official["cost"]
        if official["weight"] is not None:
            weight = official["weight"]
        fields = {"damage": "damage", "mastery": "mastery", "damageType": "damage_type",
                  "armorClass": "shield_bonus" if official.get("armorTypeId") == 4 else "ac_base",
                  "strengthRequirement": "str_min"}
        for field, local in fields.items():
            if official.get(field) is not None and official[field] != row.get(local):
                raise ValueError(f"Check SRD {field}: {key}")
        if official.get("rarity") not in (None, "Varies", row["rarity"]):
            raise ValueError(f"Check SRD rarity: {key}")
        if bool(official.get("attunement")) != bool(row["attunement"]):
            raise ValueError(f"Check SRD attunement: {key}")
    is_magic = bool(row["magic"])
    result = clean(
        name=row["name_ru"], nameEn=row["name_en"], kind=item_kind(row, sheet),
        source=row["source_id"].lower(), page=row["page"], srdMatch=True if official else None,
        category=group["category"] if group else CATEGORIES.get(item_type, item_type),
        section=sheet, family=group["name_ru"] if group else None,
        tmPage=group["page"] if group else None, baseId=bare(row.get("base_item_id")),
        weight=weight, price=price, quantity=row.get("bundle_qty") or 1,
        rarity=rarity[row["rarity"]]["name_ru"] if row["rarity"] in rarity else None,
        attunement=bool(row["attunement"]) if is_magic else None,
        damage=dice(row.get("damage")), damageType=DAMAGE.get(row.get("damage_type")),
        versatile=dice(row.get("versatile_damage")), healing=dice(row.get("healing")),
        mastery=MASTERY.get(row.get("mastery")), attack=row.get("attack_mode"),
        properties=[p.lower().replace("-", "_") for p in (row.get("properties") or "").split("|") if p],
        ammoId=bare(row.get("ammo_id")), ac=row.get("ac_base"), resistance=DAMAGE.get(row.get("resistance")),
        addDex=bool(row["dex_mod"]) if row.get("dex_mod") is not None else None,
        stealthDisadvantage=bool(row["stealth_disadv"]) if row.get("stealth_disadv") is not None else None,
    )
    numeric = {
        "dex_cap": "dexCap", "str_min": "strength", "shield_bonus": "shieldBonus",
        "magic_ac_bonus": "magicAcBonus", "ac_bonus": "acBonus", "save_bonus": "saveBonus",
        "attack_bonus": "attackBonus", "damage_bonus": "damageBonus", "reach_ft": "reachFt",
        "range_ft": "rangeFt", "long_range_ft": "longRangeFt", "thrown_ft": "thrownFt",
        "thrown_long_ft": "thrownLongFt", "charges": "charges", "roll_d100": "d100", "dc": "dc",
    }
    for field, dest in numeric.items():
        if isinstance(row.get(field), (float, int)) and row[field]:
            result[dest] = row[field]
    if isinstance(row.get("charges"), str) and dice(row["charges"]):
        result["chargeRoll"] = dice(row["charges"])
    if is_magic and price is not None and key != "potion_of_healing" and key not in ("spell_scroll_0", "spell_scroll_1"):
        result["estimatedPrice"] = True
    if row.get("variant") and re.fullmatch("L[0-9]", row["variant"]):
        result["spellLevel"] = int(row["variant"][1])
    return result


def add_recipes(items, sheets, rows, groups, rarity, treasure):
    for part in sheets["Состав наборов"]:
        item = items[bare(part["pack_item_id"])]
        item.setdefault("contains", []).append({
            "id": bare(part["member_item_id"]), "quantity": part["quantity"],
        })
    for rec in sheets["Изготовление"]:
        item = items[bare(rec["product_item_id"])]
        item.setdefault("craft", []).append(clean(
            method=rec["method"], source="phb", page=rec["page"], tool=bare(rec["tool_item_id"]),
            batch=rec["batch"], cost=rec["material_gp"], days=rec["work_days"],
        ))
    tools = defaultdict(list)
    for row in treasure["Категории и инструменты ТМ"]:
        if row.get("tool_item_id"):
            tools[row["category"]].append(bare(row["tool_item_id"]))
    for key, row in rows.items():
        item = items[key]
        if not row.get("group_id") or row["rarity"] == "Artifact" or "craft" in item:
            continue
        category = groups[row["group_id"]]["category"]
        p = rarity[row["rarity"]]
        # The value of the base item is outside the magic materials table.
        # The two published ammunition price conventions distinguish
        # expendable projectiles from those that retain their magic.
        basis = (row.get("price_basis") or "").lower()
        expendable = "расход" in basis and "не применена" not in basis
        expendable |= category in ("Зелье", "Свиток") or "по цене зелья" in basis
        item["craft"] = [clean(
            method="magic", source="tm", page=221, tools=tools[category], skill="arcana",
            days=p["consumable_days" if expendable else "work_days"],
            cost=p["consumable_material_gp" if expendable else "material_gp"],
            consumable=expendable, baseId=item.get("baseId"),
        )]


def add_links(items, rows, tables):
    variants = defaultdict(list)
    for key, row in rows.items():
        if row.get("group_id"):
            variants[row["group_id"]].append(key)
    for row in tables["Случайная добыча"]:
        listed = row.get("item_id") or row.get("variant_ids")
        if listed:
            keys = [bare(k) for k in listed.split("|")]
        else:
            keys = [k for k in variants[row["group_id"]] if rows[k]["rarity"] == row["rarity"]]
        if len(keys) != row["variant_count"]:
            raise ValueError(f'Check treasure variants: {row["name_ru"]}')
        for key in keys:
            items[key].setdefault("loot", []).append({
                "theme": row["theme"], "min": row["d100_min"], "max": row["d100_max"],
                "page": row["page"],
            })
    for row in tables["Магия предметов"]:
        if row.get("spell_id"):
            keys = [bare(row["item_id"])] if row.get("item_id") else variants[row["group_id"]]
            for key in keys:
                links = items[key].setdefault("relatedSpells", [])
                if bare(row["spell_id"]) not in links:
                    links.append(bare(row["spell_id"]))
    # The same spell can be a candidate on many weapon forms. Store the school
    # constraint once per form rather than expanding thousands of combinations.
    for row in tables["Вплетённые заклинания"]:
        if row.get("item_id"):
            items[bare(row["item_id"])].setdefault("spellCandidates", []).append(bare(row["spell_id"]))
        else:
            for key in variants[row["group_id"]]:
                if items[key].get("spellLevel") == row["spell_level"]:
                    schools = items[key].setdefault("candidateSchools", [])
                    school = SCHOOLS[row["school"]]
                    if school not in schools:
                        schools.append(school)


# Concise search labels instead of the prose descriptions in the treasure tables.
ART = {
    25: ["Кувшин из серебра", "Костяная миниатюра", "Браслет из золота", "Парча с золотом",
         "Бархатная маска", "Чаша из меди", "Гравированные кости", "Карманное зеркало",
         "Шёлковый платочек", "Медальон с миниатюрой"],
    250: ["Перстень с гелиотропами", "Миниатюра из слоновой кости", "Браслет с самоцветами",
          "Серебряное колье", "Венец из бронзы", "Шёлк с золотой нитью", "Настенный гобелен",
          "Кубок с нефритом", "Бирюзовый зверинец", "Золотая клетка"],
    750: ["Чаша с лунным камнем", "Сборник траурных нот", "Арфа с цирконами", "Золотой кумир",
          "Гребень-дракон", "Пробка с аметистами", "Череп из электрума", "Двухцветная брошь",
          "Фигурка из обсидиана", "Золотая боевая маска"],
    2500: ["Цепь с опалом", "Старинное полотно", "Мантия с лунными камнями", "Платиновый браслет",
           "Перчатки с самоцветами", "Браслет на ногу", "Музыкальная шкатулка", "Диадема с аквамаринами",
           "Повязка с сапфирами", "Колье из розового жемчуга"],
    7500: ["Золотой венец", "Перстень из платины", "Фигурка с рубинами", "Изумрудный кубок",
           "Шкатулка с филигранью", "Золотые матрёшки", "Доска из нефрита", "Рог с самоцветами",
           "Золочёный экипаж или ладья", "Доспех с чёрным жемчугом"],
}


def items_catalog(tables, srd, equipment, treasure):
    groups = {r["group_id"]: r for r in tables["Группы ТМ"]}
    rarity = {r["rarity"]: r for r in treasure["Цена и создание ТМ"]}
    matches = {norm(r["name"]): r for r in srd}
    rows, items = {}, {}
    for sheet in SHEETS:
        for row in tables[sheet]:
            key = bare(row["item_id"])
            if key in rows:
                raise ValueError(f"Duplicate item: {key}")
            rows[key] = row
            items[key] = enrich_item(row, sheet, groups.get(row.get("group_id")), rarity, matches)

    add_recipes(items, equipment["sheets"], rows, groups, rarity, treasure)
    add_links(items, rows, tables)
    for sheet, field in (("Слитки и товары", "trade_id"), ("Драгоценные камни", "gem_id"),
                         ("Произведения искусства", "art_id")):
        for row in treasure[sheet]:
            key = "treasure_" + row[field].removeprefix("tmg_")
            name = ART[row["price_gp"]][row["roll_min"] - 1] if field == "art_id" else row["name_ru"]
            items[key] = clean(
                name=name, nameEn=row.get("name_en"), source="tm", page=row["page"],
                kind="treasure", category=sheet, price=row["price_gp"], weight=row.get("weight_lb"),
                quantity=row["quantity"], unit=row["unit"], die=row.get("die"),
                rollMin=row.get("roll_min"), rollMax=row.get("roll_max"),
            )
    return items


def generate(folder):
    def read(name):
        return json.loads((folder / (name + ".json")).read_text(encoding="utf-8-sig"))

    tables = read("TmBook/items4")
    spells = spells_catalog(read("PhbBook/phb_spells"), read("PhbBook/class_spells"),
                            read("SrdBook/spells_pdf"), tables)
    items = items_catalog(tables, read("SrdBook/creator-content-2024-v1")["items"],
                          read("PhbBook/equip"), read("TmBook/treasure"))
    return {"spells": spells, "items": items}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sources", type=Path)
    parser.add_argument("--out", type=Path, default=Path(__file__).resolve().parents[1] / "data")
    args = parser.parse_args()
    catalogs = generate(args.sources)
    args.out.mkdir(parents=True, exist_ok=True)
    for name, catalog in catalogs.items():
        # One entry per line keeps diffs readable without adding much to the Pages payload.
        lines = [json.dumps(k) + ":" + json.dumps(v, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
                 for k, v in catalog.items()]
        (args.out / (name + ".json")).write_text("{\n" + ",\n".join(lines) + "\n}\n",
                                                  encoding="utf-8", newline="\n")
        print(f"{name}: {len(catalog)}")


if __name__ == "__main__":
    main()
