"""Deep-merges a JSON fragment {"en": {...}, "fr": {...}, "ar"?: {...}} (stdin) into messages/<locale>.json."""
import json, sys, pathlib

def merge(base, extra):
    for key, value in extra.items():
        if isinstance(value, dict) and isinstance(base.get(key), dict):
            merge(base[key], value)
        else:
            base[key] = value

fragment = json.load(sys.stdin)
for locale in ("en", "fr", "ar"):
    if locale not in fragment:
        continue
    path = pathlib.Path(__file__).parent.parent / "messages" / f"{locale}.json"
    data = json.loads(path.read_text()) if path.exists() else {}
    merge(data, fragment[locale])
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
