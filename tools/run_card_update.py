#!/usr/bin/env python3
"""
Standalone CLI card database, script & banlist updater for Yu-Gi-Oh! WCT 2006 HD.
Updates ./data/ directly using the Windows-safe retry/copy-fallback updater.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from server import DATA_DIR, close_ocg_handles, reload_all_databases  # noqa: E402
from updater import UpdateManager  # noqa: E402


def read_profile_include_unreleased() -> bool:
    prof_path = DATA_DIR / "player_profile.json"
    if not prof_path.is_file():
        return True
    try:
        prof = json.loads(prof_path.read_text(encoding="utf-8"))
        val = (prof.get("settings") or {}).get("includeUnreleased")
        return True if val is None else bool(val)
    except Exception:
        return True


def main() -> int:
    parser = argparse.ArgumentParser(description="Update WCT 2006 HD card database, scripts & banlists")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--include-unreleased", action="store_true", help="Include prerelease/unreleased cards")
    group.add_argument("--official-only", action="store_true", help="Include official released cards only")
    args = parser.parse_args()

    if args.include_unreleased:
        include_unreleased = True
    elif args.official_only:
        include_unreleased = False
    else:
        include_unreleased = read_profile_include_unreleased()

    print(f"=== WCT 2006 HD Card Updater (includeUnreleased={include_unreleased}) ===")
    print(f"Target data dir: {DATA_DIR}")

    updater = UpdateManager()
    res = updater.start_apply_update(
        DATA_DIR,
        include_unreleased,
        reload_all_databases,
        before_swap_cb=close_ocg_handles,
    )
    if not res.get("ok"):
        print(f"[ERROR] {res.get('error')}")
        return 1

    last_line = None
    while True:
        snap = updater.get_job_snapshot()
        line = f"[{snap.get('percent', 0):3d}%] {snap.get('phase', '')}: {snap.get('message', '')}"
        if line != last_line:
            print(line, flush=True)
            last_line = line
        if not snap.get("running"):
            if snap.get("phase") == "done":
                result = snap.get("result") or {}
                print(
                    f"DONE! Total cards={result.get('totalCards')}, "
                    f"added={result.get('addedCards')}, upgraded={result.get('upgradedCards')}, "
                    f"scripts={result.get('totalScripts')}, "
                    f"TCG={result.get('tcgBanlist')}, OCG={result.get('ocgBanlist')}"
                )
                return 0
            print(f"[FAILED] {snap.get('error') or snap.get('message')}")
            return 1
        time.sleep(0.5)


if __name__ == "__main__":
    raise SystemExit(main())
