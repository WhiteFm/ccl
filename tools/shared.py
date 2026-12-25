"""Filter a finalized Character Rules v1 release into a reviewable CCL projection.

No local catalog or source release is modified. Only fields handled below are imported.
"""

import argparse
import hashlib
import json
import re
from copy import deepcopy
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
PACKAGE = "tts.ccl.characters"
PUBLIC = ("character_rules.v1.json", "schema.json", "NOTICE.md")
LEVEL_FIELDS = {"slots": "slots", "cantrips": "cantrips", "prepared": "prepared",
                "pact_slots": "pactSlots", "pact_level": "pactLevel"}
DOMAINS = {"class": "classes", "subclass": "subclasses", "feat": "feats", "skill": "skills"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def unique_pairs(items):
    result = {}
    for key, value in items:
        require(key not in result, f"Повтор поля {key}")
        result[key] = value
    return result


def decode(raw):
    obj = json.loads(raw.decode("utf-8-sig"), object_pairs_hook=unique_pairs)
    require(isinstance(obj, dict), "Ожидается объект JSON")
    return obj


def release(root):
    """Check integrity before parsing the payload. Only read fixed public filenames."""
    root = Path(root).resolve()
    path = root / "manifest.json"
    require(path.is_file() and path.resolve().parent == root, "Нет манифеста завершённого выпуска")
    manifest = decode(path.read_bytes())
    files = manifest.get("files", manifest.get("sha256"))
    if isinstance(files, list):
        files = unique_pairs((f["path"], f["sha256"]) for f in files)
    require(isinstance(files, dict), "В манифесте нет перечня файлов")
    raw = {}
    for name in PUBLIC:
        key = "public/" + name
        entry = files.get(key)
        digest = entry.get("sha256") if isinstance(entry, dict) else entry
        require(isinstance(digest, str) and re.fullmatch("[0-9a-fA-F]{64}", digest),
                f"Нет контрольной суммы {key}")
        path = root / key
        require(path.resolve() == path, f"Ссылка за пределы пакета {key}")
        raw[name] = path.read_bytes()
        require(hashlib.sha256(raw[name]).hexdigest() == digest.lower(), f"Не совпала сумма {key}")

    data, schema = (decode(raw[k]) for k in PUBLIC[:2])
    require(raw["NOTICE.md"].strip() and isinstance(data.get("attribution"), str) and data["attribution"].strip(),
            "Отсутствуют сведения об атрибуции")
    required = schema.get("required", [])
    require(schema.get("type") == "object" and set(required) <= data.keys(), "Неполный выпуск")
    require(isinstance(schema.get("properties"), dict), "Нет описания полей выпуска")
    for field, expected in (("package_id", PACKAGE), ("schema_version", 1), ("version", data.get("version"))):
        require(type(data.get(field)) is type(expected) and data[field] == expected
                and manifest.get(field, expected) == expected, f"Проверьте {field} выпуска")
        spec = schema["properties"][field]
        require(spec.get("const", expected) == expected, f"Неверное поле схемы {field}")
    require(isinstance(data["version"], str) and data["version"].strip()
            and isinstance(data.get("rules"), dict), "Не указаны версия или профиль правил")
    for table in (*DOMAINS.values(), "mapping", "features", "class_levels", "advancement"):
        rows = data.get(table)
        fields = schema["properties"][table]["items"]["required"]
        require(isinstance(rows, list) and all(isinstance(row, dict) and set(fields) <= row.keys()
                                                for row in rows), f"Неполная таблица {table}")
    return data


def identifier(value):
    require(isinstance(value, str) and re.fullmatch(r"[a-zA-Z0-9_.:-]+", value),
            "Неверный идентификатор записи")
    return value


def index(rows, field):
    return unique_pairs((identifier(r[field]), r) for r in rows)


def mapped(data, pending):
    """Null mappings stay unresolved. No reconstruction from localized names."""
    ids = {}
    for row in data["mapping"]:
        domain, key = row["domain"], row["ccl_id"]
        if domain not in DOMAINS or key is None:
            continue
        pair = (domain, identifier(row["canonical_id"]))
        require(pair not in ids, f"Повтор соответствия {pair}")
        ids[pair] = identifier(key)
    require(len({(dom, key) for (dom, _), key in ids.items()}) == len(ids),
            "Повтор идентификатора CCL в одном домене")
    for domain, table in DOMAINS.items():
        rows = index(data[table], domain + "_id")
        for cid, row in rows.items():
            value = ids.get((domain, cid))
            require(value == row["ccl_id"], f"Расхождение таблицы соответствий {cid}")
            if value is None:
                pending.append(f"Нет соответствия для {cid}")
        require(all(cid in rows for dom, cid in ids if dom == domain), f"Разорванная ссылка {domain}")
    return ids


def natural(value, maximum=100):
    require(type(value) is int and 0 <= value <= maximum, "Ожидается допустимое целое значение")
    return value


def slots(values):
    require(isinstance(values, list) and len(values) == 9, "Нужны девять значений ячеек")
    return [natural(x, 9) for x in values]


def public_links(data, local, issues):
    """Match explicit IDs only. A null link never creates or removes a local option."""
    base = deepcopy(local["rules"])
    tables = {"class": base["classes"], "skill": base["skills"],
              "species": base.get("species", {}), "background": base.get("backgrounds", {})}
    views = {"rules": base}
    for domain, table in (("spell", "spells"), ("item", "items")):
        if table in local:
            views[table] = deepcopy(local[table])
            tables[domain] = views[table]
    entity_ids = {"class": ("classes", "class_id"), "skill": ("skills", "skill_id"),
                  "species": ("species", "species_id"), "background": ("backgrounds", "background_id"),
                  "spell": ("spells", "spell_id"), "item": ("equipment", "item_id")}
    sources = {key: index(data[table], field) for key, (table, field) in entity_ids.items()
               if key in tables and table in data}
    pairs = {}
    counts = {}
    for entry in data["mapping"]:
        domain, key = entry["domain"], entry["ccl_id"]
        if key is None or domain not in tables or domain not in sources:
            continue
        key = identifier(key)
        cid = identifier(entry["canonical_id"])
        require(cid in sources[domain], f"Нет исходной записи {domain} {cid}")
        require(key in tables[domain], f"Неизвестный ключ CCL {domain} {key}")
        source = sources[domain][cid]
        require(source.get("ccl_id", key) == key, f"Неверное соответствие {cid}")
        require((domain, cid) not in pairs and (domain, key) not in pairs.values(),
                f"Неоднозначное соответствие {cid}")
        pairs[domain, cid] = (domain, key)
        dest = tables[domain][key]
        require(dest.get("canonicalId", cid) == cid, f"Попытка сменить постоянный ID {cid}")
        dest["canonicalId"] = cid
        counts[domain] = counts.get(domain, 0) + 1
        if domain == "spell" and source["level"] != dest["level"]:
            issues.append(f"Неверный круг {cid}")
    for (domain, cid), (_, key) in pairs.items():
        if domain == "background":
            bg = sources[domain][cid]
            local_bg = tables[domain][key]
            if set(bg["abilities"]) != set(local_bg["abilities"]):
                issues.append(f"Характеристики предыстории {cid}")
            skills = {pairs["skill", sid][1] for sid in bg["skill_ids"]}
            if skills != set(local_bg["skills"]):
                issues.append(f"Навыки предыстории {cid}")
    if "source" in base:
        base["source"]["characterRules"] = {"package": PACKAGE, "schema": 1,
                                             "version": identifier(data["version"])}
    return views, counts


def public_projection(data, views, counts):
    """Project the reviewed Russian summaries and typed relationships from the public edition."""
    rules = views["rules"]
    classes = views["classes"]
    links = {(r["domain"], r["canonical_id"]): r["ccl_id"] for r in data["mapping"] if r["ccl_id"] is not None}
    require(data["attribution"] == rules["source"]["attribution"], "Проверьте атрибуцию выпуска")

    def label(value):
        require(isinstance(value, str) and value.strip() and len(value) <= 900
                and not re.search(r"[<>\x00-\x1f]|https?://|\b(SRD|СРД|TTS|ТТС)\b", value, re.I),
                "Недопустимый текст в кратком описании")
        return re.sub(r"\bХП\b", "ОЗ", value)

    def desc(row):
        return label(row["description_ru"])

    def linked(domain, key):
        return identifier(links[domain, key])

    def localized(row):
        return {"name": label(row["name_ru"]), "nameEn": label(row["name_en"])}

    for r in data["treasure_refs"]:
        item = views["items"][linked("treasure", r["treasure_id"])]
        require(item["kind"] == "treasure", "Ценность не найдена")
        item["canonicalId"] = identifier(r["treasure_id"])
    counts["treasure"] = len(data["treasure_refs"])
    languages = {}
    for key, row in index(data["languages"], "language_id").items():
        require(row["category"] in ("standard", "rare") and type(row["granted_initially"]) is bool,
                "Неверная категория языка")
        languages[key] = dict(**localized(row), category=row["category"], initial=row["granted_initially"])
    rules["languages"] = languages

    traits = {}
    for key, row in index(data["traits"], "trait_id").items():
        gate = row["variant_gate"]
        require(gate in ("all", "selected_variant_only", "active_revelation_only"), "Неверная привязка особенности")
        traits[key] = dict(**localized(row), cls=linked("species", row["species_id"]), level=natural(row["level_min"], 20),
                           description=desc(row), gate=gate, variant=row["variant_id"], mode=identifier(row["mode"]))
    rules["traits"] = traits
    for row in data["species"]:
        key = linked("species", row["species_id"])
        sp = rules["species"][key]
        sp["traitIds"] = [t for t in row["base_trait_ids"] if traits[t]["gate"] == "all"]
        sp["forms"] = {}
    for row in data["variants"]:
        sp = rules["species"][linked("species", row["species_id"])]
        cid = identifier(row["variant_id"])
        if row["selection"] == "per_activation":
            sp["forms"][cid] = dict(**localized(row), description=desc(row), level=natural(row["level_min"], 20))
        else:
            line = sp["lineages"][linked("variant", cid)]
            line["canonicalId"] = cid
            line["traitIds"] = [t for t in row["trait_ids"] if traits[t]["gate"] == "selected_variant_only"
                                and traits[t]["variant"] == cid]

    for row in data["origin_aliases"]:
        option = rules["originFeats"][row["ccl_id"]]
        option["canonicalId"] = identifier(row["feat_id"])
    terms = views["terms"]
    for row in data["terms_aliases"]:
        terms[row["ccl_id"]]["canonicalId"] = identifier(row["term_id"])
    distinct = {"core.attack": "Действие «Атака»", "core.shove": "Толчок без оружия",
                "school.enchantment": "Школа очарования", "spell.touch": "Касание при наложении"}
    for row in data["terms"]:
        if not row["ccl_aliases"]:
            key = identifier(row["term_id"])
            terms[key] = dict(name=distinct.get(key, label(row["name_ru"])), nameEn=label(row["name_en"]),
                              kind="Правила игры", description=desc(row), aliases=[], canonicalId=key)

    shared = index(data["features"], "feature_id")
    for cls in rules["classes"]:
        book = classes[cls]
        book["tracks"] = {}
        for node in [book, *book["subclasses"].values()]:
            node["grants"] = []
            for entry in node["features"]:
                src = shared[entry["id"]]
                entry.update(description=desc(src), nameEn=label(src["name_en"]),
                             kind=identifier(src["kind"]))
    for track in data["class_resource_tracks"]:
        owner = classes[linked("class", track["class_id"])]
        key = identifier(track["metric"])
        values = track["by_class_level"]
        if values is not None:
            require(values == [v[key] for v in owner["levels"]], "Расхождение лимитов ресурса " + key)
        owner["tracks"][key] = dict(id=identifier(track["resource_id"]), refresh=identifier(track["refresh_code"]),
                                    capacity=identifier(track["capacity_formula"]))
    for row in data["spell_grants"]:
        owner = classes[linked("class", row["class_id"])]
        if row["subclass_id"]:
            owner = owner["subclasses"][linked("subclass", row["subclass_id"])]
        spell = linked("spell", row["spell_id"])
        require(row["always_prepared"] and not row["uses_preparation_capacity"] and spell in views["spells"],
                "Проверьте правила подготовки")
        grant = dict(id=identifier(row["grant_id"]), level=natural(row["level_min"], 20),
                     spellId=spell, option=row["requires_option"], always=True)
        if row.get("requires_held_map"):
            grant["map"] = True
        owner["grants"].append(grant)
    counts.update(variants=len(data["variants"]), features=len(shared), traits=len(traits),
                  grants=len(data["spell_grants"]), languages=len(languages), terms=len(terms))


def project(data, local):
    """Return local-shaped candidates and an audit. Only the full projection imports public summaries. Effects are never executed."""
    classes, feats = deepcopy(local["classes"]), deepcopy(local["feats"])
    base = local["rules"]
    pending, differences = [], []
    ids = mapped(data, pending)
    targets = {}
    features = {}
    levels = set()
    advancement = index(data["advancement"], "advancement_id")
    require(len(advancement) == len(classes["advancement"]), "Неполная таблица опыта")

    def change(row, source, field, value, compare_only=False):
        if row.get(field) != value:
            differences.append({"id": source, "field": field, "local": row.get(field), "shared": value})
            if not compare_only:
                row[field] = value

    def remember(key, obj, cid):
        require(key not in targets and obj is not None, f"Неизвестный класс или подкласс {cid}")
        targets[key] = obj
        require(obj.get("canonicalId", cid) == cid, f"Сменился постоянный ID {cid}")
        obj["canonicalId"] = cid
        for feat in obj["features"]:
            require(feat["id"] not in features, "Повтор ID умения в CCL")
            features[feat["id"]] = (key, feat)
        start = 3 if key[1] else 1
        levels.update((key, level["level"]) for level in obj["levels"] if level["level"] >= start)

    for row in data["skills"]:
        sid = row["skill_id"]
        key = ids.get(("skill", sid))
        if key in base["skills"]:
            change(base["skills"][key], sid, "ability", row["ability"], compare_only=True)
    for row in data["classes"]:
        cid = row["class_id"]
        key = ids.get(("class", cid))
        require(key in base["classes"], f"Нужна привязка класса {cid}")
        remember((cid, None), classes.get(key), cid)
        original = base["classes"][key]
        skills = [ids["skill", s] for s in row["skill_ids"]]
        require(set(skills) <= base["skills"].keys() and len(set(skills)) == len(skills),
                f"Неверные навыки {cid}")
        require(all(s in base["abilities"] for s in row["saves"]) and len(set(row["saves"])) == 2,
                f"Неверные спасброски {cid}")
        for field, value in (
            ("hitDie", natural(row["hit_die"])), ("skillCount", natural(row["skill_count"])),
            ("skills", sorted(skills)), ("saves", sorted(row["saves"])),
            ("multiclass", row["multiclass_requirements"]), ("spellAbility", row["spell_ability"]),
            ("caster", None if row["casting"] == "none" else row["casting"]),
        ):
            ref = {field: sorted(original[field])} if field in ("skills", "saves") else original
            change(ref, cid, field, value, compare_only=True)
    require(len(targets) == len(base["classes"]), "Не все классы представлены")

    for row in data["subclasses"]:
        cid, sid = row["class_id"], row["subclass_id"]
        key = ids.get(("subclass", sid))
        parent = targets[cid, None]
        remember((cid, sid), parent["subclasses"].get(key), sid)
    require(len(targets) == sum(1 + len(classes[k]["subclasses"]) for k in base["classes"]),
            "Не все подклассы представлены")

    for lid, row in index(data["class_levels"], "level_id").items():
        key = row["class_id"], row["subclass_id"]
        n = natural(row["level"], 20)
        require((key, n) in levels, f"Чужой или повторный уровень {lid}")
        levels.remove((key, n))
        target = targets[key]["levels"][n - 1]
        require(target["level"] == n, "Неверная последовательность местных уровней")
        target["canonicalId"] = lid
        for src, dst in LEVEL_FIELDS.items():
            value = row[src]
            if value is None and src in ("cantrips", "prepared"):
                if target.get(dst):
                    pending.append(f"Неизвестное значение {lid}.{src}")
                continue
            change(target, lid, dst, slots(value) if src == "slots" else natural(value))
    require(not levels, "Отсутствуют уровни классов")

    for n, (aid, row) in enumerate(sorted(advancement.items(), key=lambda pair: pair[1]["level"]), 1):
        require(natural(row["level"], 20) == n, "Пропуск или повтор в таблице опыта")
        target = classes["advancement"][n - 1]
        target["canonicalId"] = aid
        change(target, aid, "slots", slots(row["slots"]))
        change(target, aid, "pb", natural(row["proficiency"], 6))
        change(target, aid, "xp", natural(row["xp_min"], 1_000_000))

    for fid, row in index(data["features"], "feature_id").items():
        require(row["mode"] in ("manual", "auto", "assisted"), f"Неизвестный режим {fid}")
        key = row["class_id"], row["subclass_id"]
        require(key in targets, f"Чужой класс умения {fid}")
        if fid not in features:
            pending.append(f"Новое умение {fid}")
            continue
        expected, target = features.pop(fid)
        require(expected == key, f"Сменился владелец умения {fid}")
        target["canonicalId"] = fid
        target["mode"] = row["mode"]
        level = natural(row["level_min"], 20)
        require(level >= (3 if key[1] else 1), f"Неверный уровень умения {fid}")
        change(target, fid, "level", level)
    pending.extend(f"Нет умения {fid}" for fid in features)
    for row in data["feats"]:
        fid = row["feat_id"]
        key = ids.get(("feat", fid))
        if key not in feats:
            pending.append(f"Неизвестная черта {fid}")
            continue
        require(row["mode"] in ("manual", "auto", "assisted"), f"Неизвестный режим {fid}")
        require(feats[key].get("canonicalId", fid) == fid, f"Сменился постоянный ID {fid}")
        feats[key]["canonicalId"] = fid
        feats[key]["mode"] = row["mode"]
        change(feats[key], fid, "minLevel", natural(row["level_min"], 20))
    pending.extend(f"Нет черты {key}" for key, r in feats.items() if not r.get("canonicalId"))
    views, counts = public_links(data, local, pending)
    views.update(classes=classes, feats=feats)
    if "terms" in local and not pending:
        views["terms"] = deepcopy(local["terms"])
        public_projection(data, views, counts)
    report = {"version": data["version"], "linked": counts, "differences": differences, "unresolved": pending}
    return views, report


def main():
    parser = argparse.ArgumentParser(description="Сравнить завершённый выпуск правил с каталогом CCL")
    parser.add_argument("release", type=Path)
    parser.add_argument("--stage", help="Имя нового каталога для просмотра в instance/shared")
    args = parser.parse_args()
    try:
        data = release(args.release)
        local = {k: decode((ROOT / "data" / f"{k}.json").read_bytes()) for k in ("rules", "classes", "feats", "spells", "items", "terms")}
        candidates, report = project(data, local)
        print(json.dumps(report, ensure_ascii=False, indent=2))
        if args.stage:
            require(not report["unresolved"], "Остались неподтверждённые записи")
            require(re.fullmatch(r"[a-zA-Z0-9_-]+", args.stage), "Укажите имя каталога без пути")
            dest = ROOT / "instance" / "shared" / args.stage
            require(dest.resolve() == dest, "Недопустимый каталог")
            dest.mkdir(parents=True, exist_ok=False)
            for key, value in {**candidates, "report": report}.items():
                (dest / f"{key}.json").write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n",
                                                  encoding="utf-8")
        return int(bool(report["differences"] or report["unresolved"]))
    except (OSError, KeyError, TypeError, IndexError, ValueError) as error:
        parser.exit(2, f"Выпуск отклонён — {error}\n")


if __name__ == "__main__":
    raise SystemExit(main())
