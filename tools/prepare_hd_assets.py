#!/usr/bin/env python3
"""
Download offline Three.js module + pre-cache cropped & full 813x1185 official card scans
for 100% of cards used in Starter Decks, CPU Opponents, Duel Puzzles, and Pack Covers.
"""

import concurrent.futures
import json
import re
import time
import urllib.request
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
VENDOR_DIR = BASE_DIR / "public" / "js" / "vendor"
CACHE_CROP_DIR = BASE_DIR / "cache" / "crop"
CACHE_FULL_DIR = BASE_DIR / "cache" / "full"
CARDS_FILE = BASE_DIR / "data" / "wct2006_cards.json"
PACKS_FILE = BASE_DIR / "data" / "wct2006_packs.json"
PRESETS_FILE = BASE_DIR / "public" / "js" / "data" / "presets.js"

THREE_URL = "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js"
CROP_ART_URL = "https://images.ygoprodeck.com/images/cards_cropped/{id}.jpg"
FULL_ART_URL = "https://images.ygoprodeck.com/images/cards/{id}.jpg"
USER_AGENT = "WCT2006HD/1.0"


def download_three() -> None:
    VENDOR_DIR.mkdir(parents=True, exist_ok=True)
    out = VENDOR_DIR / "three.module.min.js"
    if out.exists() and out.stat().st_size > 100000:
        print(f"Three.js already present: {out}")
        return
    print("Downloading offline Three.js r170...")
    req = urllib.request.Request(THREE_URL, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=20) as r:
        data = r.read()
    out.write_bytes(data)
    print(f"Saved Three.js ({len(data)} bytes) -> {out}")


def download_art(task: tuple[str, int]) -> bool:
    kind, art_id = task
    out_dir = CACHE_CROP_DIR if kind == "crop" else CACHE_FULL_DIR
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / f"{art_id}.jpg"
    if out.exists() and out.stat().st_size > 1000:
        return True
    url = (CROP_ART_URL if kind == "crop" else FULL_ART_URL).format(id=art_id)
    for _ in range(2):
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=15) as r:
                data = r.read()
            if len(data) > 1000:
                tmp = out_dir / f".tmp_{art_id}.jpg"
                tmp.write_bytes(data)
                tmp.replace(out)
                return True
        except Exception:
            time.sleep(0.4)
    return False


def main() -> None:
    download_three()
    cards = json.loads(CARDS_FILE.read_text(encoding="utf-8"))
    packs = json.loads(PACKS_FILE.read_text(encoding="utf-8"))
    presets_txt = PRESETS_FILE.read_text(encoding="utf-8")

    by_name = {}
    for c in cards:
        by_name[c["name"].lower()] = c
        if c.get("romName"):
            by_name[c["romName"].lower()] = c

    needed_ids = {p["coverArtId"] for p in packs if p.get("coverArtId")}
    for m in re.findall(r'"([^"]+)"', presets_txt):
        c = by_name.get(m.lower())
        if c and c.get("artId"):
            needed_ids.add(c["artId"])
    for p in CACHE_CROP_DIR.glob("*.jpg"):
        if p.stem.isdigit():
            needed_ids.add(int(p.stem))

    tasks = [(kind, aid) for aid in sorted(needed_ids) for kind in ("crop", "full")]
    print(f"Ensuring crop + full scans for {len(needed_ids)} core cards ({len(tasks)} files)...")
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
        results = list(ex.map(download_art, tasks))
    ok = sum(1 for r in results if r)
    print(f"Pre-cached {ok}/{len(tasks)} crop+full art files!")


if __name__ == "__main__":
    main()
