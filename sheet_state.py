"""Validate optional play annotations. They grant no abilities or stat modifiers."""
import re

SLOTS = "head cloak amulet armor bracers belt boots ring1 ring2 main1 off1 main2 off2 eyes clothes gloves".split()
EXTRA = "climb fly swim vision blindsight resistances vulnerabilities retaliation tools".split()
KINDS = "weapon armor gear potion ammo tool ring".split()
FIELDS = "type damage damageType scaling properties protection requires effects".split()


def _check(ok):
    if not ok:
        raise ValueError("Проверьте заметки, ячейки снаряжения и личные предметы.")


def _line(value, limit, required=False):
    _check(isinstance(value, str) and len(value) <= limit and
           (not required or value.strip()) and
           not re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ud800-\udfff]", value))


def _number(value, maximum, minimum=0):
    _check(type(value) is int and minimum <= value <= maximum)


def validate_sheet(sheet, inventory):
    _check(isinstance(sheet, dict) and sheet.keys() <= {"notes", "gear", "active", "items", "extra"})
    notes, items = sheet.get("notes", []), sheet.get("items", [])
    gear, extra = sheet.get("gear", {}), sheet.get("extra", {})
    _check(isinstance(gear, dict) and gear.keys() <= set(SLOTS))
    _check(isinstance(extra, dict) and extra.keys() <= set(EXTRA))
    _number(sheet.get("active", 1), 2, 1)
    for value in extra.values():
        _line(value, 160)
    _check(isinstance(notes, list) and len(notes) <= 40 and isinstance(items, list) and len(items) <= 60)
    for note in notes:
        _check(isinstance(note, dict) and note.keys() == {"title", "body"})
        _line(note["title"], 80, True)
        _line(note["body"], 2500)
    counts = {row["id"]: row["qty"] for row in inventory}
    for item in items:
        _check(isinstance(item, dict) and item.keys() == {"id", "name", "kind", "qty", "cp", "grams", *FIELDS})
        key = item["id"]
        _check(isinstance(key, str) and re.fullmatch("custom_[0-9a-f]{24}", key)
               and key not in counts and item["kind"] in KINDS)
        _line(item["name"], 80, True)
        _number(item["qty"], 999, 1)
        _number(item["cp"], 999999999)
        _number(item["grams"], 9999999)
        for field in FIELDS:
            _line(item[field], 1000 if field == "effects" else 160)
        counts[key] = item["qty"]
    for current in ("1", "2"):
        left = counts.copy()
        for slot, key in gear.items():
            if slot.startswith(("main", "off")) and not slot.endswith(current):
                continue
            _check(isinstance(key, str) and left.get(key, 0) > 0)
            left[key] -= 1
