"""Cross-check the static Pages implementation against Flask's rule engine."""

import json
import shutil
import subprocess
import unittest
from itertools import batched, product
from pathlib import Path

from rules import RULES, calculate


NODE = shutil.which("node")
DEMO = Path(__file__).with_name("demo.mjs")


def examples():
    # Cover every supported class, armor set, species and background. Include
    # low STR, a negative DEX modifier, medium armor's cap and both bonus modes.
    for class_id, cls in RULES["classes"].items():
        for species_id, background_id, armor_id in product(
            RULES["species"], RULES["backgrounds"], cls["armor"]
        ):
            bg = RULES["backgrounds"][background_id]
            skills = [s for s in cls["skills"] if s not in bg["skills"]]
            for base, values in [
                (cls["recommended"], [1, 1, 1]),
                (dict(str=8, dex=15, con=14, int=12, wis=13, cha=10), [2, 1, 0]),
                (dict(str=13, dex=8, con=10, int=15, wis=12, cha=14), [0, 1, 2]),
            ]:
                bonus = dict.fromkeys(RULES["abilities"], 0)
                bonus.update(zip(bg["abilities"], values))
                data = {
                    "classId": class_id, "speciesId": species_id,
                    "backgroundId": background_id, "armorId": armor_id,
                    "skills": skills[:cls["skillCount"]], "base": base, "bonus": bonus,
                }
                yield data, calculate(data)


@unittest.skipUnless(NODE, "Node.js is required for static-site checks")
class DemoTests(unittest.TestCase):
    def run_node(self, *args, data=""):
        result = subprocess.run(
            [NODE, str(DEMO), *args],
            input=data, capture_output=True, encoding="utf-8", timeout=30,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        return result.stdout.strip()

    def test_static_drafts_and_validation(self):
        self.run_node()

    def test_pages_equals_python(self):
        # The full set now exceeds 49,000 variants. Bound peak memory in both runtimes.
        count = 0
        for cases in batched(examples(), 4096):
            self.assertEqual(self.run_node("--parity", data=json.dumps(cases, ensure_ascii=False)), str(len(cases)))
            count += len(cases)
        self.assertGreater(count, 1000)
