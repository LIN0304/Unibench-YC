"""The historical catalog recovery command can validate without overwriting it."""

import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
SCRIPT = ROOT / "scripts/recover-catalog.py"
spec = importlib.util.spec_from_file_location("catalog_recovery_test", SCRIPT)
recovery = importlib.util.module_from_spec(spec)
spec.loader.exec_module(recovery)


class CatalogRecoveryTests(unittest.TestCase):
    def test_real_check_preserves_all_original_artifacts(self):
        files = list((ROOT / "data/raw").glob("*"))
        before = {str(path): (path.read_bytes(), path.stat().st_mtime_ns) for path in files if path.is_file()}
        result = subprocess.run([sys.executable, str(SCRIPT), "--check"], capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout)["records"], 527)
        for name, (content, timestamp) in before.items():
            self.assertEqual(Path(name).read_bytes(), content)
            self.assertEqual(Path(name).stat().st_mtime_ns, timestamp)

    def test_inert_json_only_recovery(self):
        source = (ROOT / "data/raw/benchmark_atlas.original.html").read_text()
        self.assertEqual(recovery.extract(source)["benchmarks"][0]["id"], "B0001")
        with self.assertRaisesRegex(ValueError, "got 2"):
            recovery.extract(source + source)

    def test_nonobject_json_has_a_clear_error(self):
        for value in [[], None, 42, "invalid"]:
            with self.subTest(value=value):
                source = '<script id="atlas-data" type="application/json">' + json.dumps(value) + '</script>'
                with self.assertRaisesRegex(ValueError, "JSON object"):
                    recovery.extract(source)


if __name__ == "__main__":
    unittest.main()
