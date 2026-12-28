#!/usr/bin/env python3
"""
Build a clean, player-ready Full Offline release of Yu-Gi-Oh! Ultimate Masters: WCT 2006 DX.

Outputs to a standalone target folder (default: ../Ultimate Master Final v1) without
touching the DevKit YuGiOh_WCT2006_HD.exe or data/player_profile.json.
"""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUT = ROOT.parent / "Ultimate Master Final v1"
BUILD_TMP = ROOT / "build" / "release_pyi"

ESSENTIAL_DATA_FILES = [
    "all_cards.json",
    "all_packs.json",
    "banlist.json",
    "ocg_cards.json",
    "ocg_cards_full.json",
    "ocg_scripts.json",
    "ocg_scripts.zip",
    "ocg_strings.json",
    "update_meta.json",
    "wct2006_cards.json",
    "wct2006_packs.json",
]

DEV_ONLY_PUBLIC_FILES = {
    "vfx.html",
    "css/dx.css",
    "js/dx.js",
    "js/dx_previews.js",
    "js/dx_impact.js",
}

VFX_ENTRY_RE = re.compile(r'^[ \t]*<a href="/vfx\.html" class="dx-entry"[^>]*>.*?</a>\r?\n?', re.MULTILINE)

PLAYER_README = """Yu-Gi-Oh! Ultimate Masters: World Championship 2006 DX
======================================================

HOW TO PLAY
-----------
1. Extract this entire folder anywhere on your PC (do not run from inside a .zip).
2. Double-click YuGiOh_WCT2006_DX.exe to launch the game.
   - No Python installation required.
   - Requires Windows 10/11 (Edge WebView2 Runtime is built into Windows).
   - Full Offline edition: includes 9,200+ HD card artworks and the full OCGCore card database.

WINDOWS SMARTSCREEN NOTE
------------------------
Because this indie fan build is not digitally code-signed, Windows Defender SmartScreen
may show "Windows protected your PC" on first launch. Click "More info" -> "Run anyway".

SAVE DATA & DECKS
-----------------
- Your progress (DP, unlocked cards, custom decks, settings) is automatically created
  and saved to: data\\player_profile.json
- To back up your save, copy data\\player_profile.json.
- To import decks from YGOPRODeck, copy a YDKE code (ydke://...) or .ydk file and use
  Import in Deck Studio.

CREDITS
-------
- Card data & artwork: YGOPRODeck (https://ygoprodeck.com/)
- Duel rules engine & scripts: Project Ignis (BabelCDB, CardScripts, LFLists)
"""


def run_pyinstaller() -> Path:
    dist_dir = BUILD_TMP / "dist"
    work_dir = BUILD_TMP / "work"
    spec_dir = BUILD_TMP / "spec"
    if BUILD_TMP.exists():
        shutil.rmtree(BUILD_TMP)
    dist_dir.mkdir(parents=True, exist_ok=True)

    icon_path = ROOT / "assets" / "wct2006_hd.ico"
    cmd = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--onedir",
        "--noconsole",
        "--name",
        "YuGiOh_WCT2006_DX",
        "--distpath",
        str(dist_dir),
        "--workpath",
        str(work_dir),
        "--specpath",
        str(spec_dir),
        "--paths",
        str(ROOT),
        "--hidden-import",
        "server",
        "--hidden-import",
        "updater",
        "--collect-all",
        "webview",
    ]
    for opt_pkg in ("clr_loader", "pythonnet"):
        if importlib.util.find_spec(opt_pkg) is not None:
            cmd.extend(["--collect-all", opt_pkg])
    if icon_path.is_file():
        cmd.extend(["--icon", str(icon_path)])
    cmd.append(str(ROOT / "desktop_app.py"))

    print("[1/4] Building YuGiOh_WCT2006_DX.exe with PyInstaller (--onedir)...")
    subprocess.run(cmd, cwd=str(ROOT), check=True)
    built = dist_dir / "YuGiOh_WCT2006_DX"
    if not (built / "YuGiOh_WCT2006_DX.exe").is_file():
        raise RuntimeError(f"Expected exe not found at {built}")
    return built


def copy_clean_tree(src: Path, dst: Path, exclude_rel: set[str] | None = None) -> int:
    count = 0
    for item in src.rglob("*"):
        if item.is_dir():
            continue
        name = item.name
        if name.startswith(".tmp_") or name.endswith(".tmp"):
            continue
        rel = item.relative_to(src)
        if exclude_rel and rel.as_posix() in exclude_rel:
            continue
        target = dst / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(item, target)
        count += 1
    return count


def strip_dev_ui(public_dst: Path) -> None:
    main_js = public_dst / "js" / "main.js"
    if main_js.is_file():
        original = main_js.read_text(encoding="utf-8")
        patched, n = VFX_ENTRY_RE.subn("", original)
        if n == 0:
            raise RuntimeError("Could not find DX VFX TEST ROOM link in public/js/main.js")
        main_js.write_text(patched, encoding="utf-8")
    for rel in DEV_ONLY_PUBLIC_FILES:
        p = public_dst / rel
        if p.is_file():
            p.unlink()


def assemble_release(built_dir: Path, out_dir: Path, offline: bool) -> None:
    if out_dir.exists():
        print(f"Removing existing output folder: {out_dir}")
        shutil.rmtree(out_dir)

    print(f"[2/4] Copying executable & runtime to {out_dir}...")
    shutil.copytree(built_dir, out_dir)

    print("[3/4] Copying public/ and clean data/ (excluding personal save & dev UI)...")
    pub_count = copy_clean_tree(ROOT / "public", out_dir / "public", exclude_rel=DEV_ONLY_PUBLIC_FILES)
    strip_dev_ui(out_dir / "public")
    print(f"  - public/: {pub_count} files (VFX Test Room hidden)")

    data_dst = out_dir / "data"
    data_dst.mkdir(parents=True, exist_ok=True)
    copied_data = 0
    for fname in ESSENTIAL_DATA_FILES:
        src = ROOT / "data" / fname
        if src.is_file():
            shutil.copy2(src, data_dst / fname)
            copied_data += 1
        else:
            print(f"  [WARN] Missing optional data file: {fname}")
    print(f"  - data/: {copied_data} essential files (player_profile.json excluded)")

    # Double-check personal save is NEVER present
    if (data_dst / "player_profile.json").exists():
        raise RuntimeError("Safety abort: player_profile.json must not be in release!")

    if offline:
        print("[4/4] Copying full offline artwork cache/ (crop + full)...")
        crop_count = copy_clean_tree(ROOT / "cache" / "crop", out_dir / "cache" / "crop")
        full_count = copy_clean_tree(ROOT / "cache" / "full", out_dir / "cache" / "full")
        print(f"  - cache/crop/: {crop_count} files")
        print(f"  - cache/full/: {full_count} files")
    else:
        print("[4/4] Creating empty cache/ (online auto-download mode)...")
        (out_dir / "cache" / "crop").mkdir(parents=True, exist_ok=True)
        (out_dir / "cache" / "full").mkdir(parents=True, exist_ok=True)

    (out_dir / "decks").mkdir(parents=True, exist_ok=True)
    (out_dir / "README.txt").write_text(PLAYER_README, encoding="utf-8")


def create_zip_and_sha256(out_dir: Path, zip_path: Path) -> None:
    print(f"Creating release archive: {zip_path} ...")
    if zip_path.exists():
        zip_path.unlink()
    base_name = out_dir.name
    # Store JPEGs/PNGs/WASM/ZIP without wasting CPU on incompressible media, deflate text/JSON/JS/CSS
    no_compress_ext = {".jpg", ".jpeg", ".png", ".webp", ".mp3", ".ogg", ".zip", ".wasm"}
    with zipfile.ZipFile(zip_path, "w", allowZip64=True) as zf:
        for file_path in sorted(out_dir.rglob("*")):
            if not file_path.is_file():
                continue
            rel_posix = file_path.relative_to(out_dir).as_posix()
            if rel_posix == "data/player_profile.json":
                continue
            arcname = f"{base_name}/{rel_posix}"
            comp = zipfile.ZIP_STORED if file_path.suffix.lower() in no_compress_ext else zipfile.ZIP_DEFLATED
            zf.write(file_path, arcname=arcname, compress_type=comp)

    h = hashlib.sha256()
    with zip_path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    digest = h.hexdigest()
    sha_path = zip_path.with_suffix(zip_path.suffix + ".sha256")
    sha_path.write_text(f"{digest}  {zip_path.name}\n", encoding="utf-8")
    size_mb = zip_path.stat().st_size / (1024 * 1024)
    print(f"DONE: {zip_path.name} ({size_mb:.1f} MB) | SHA256: {digest}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Build Yu-Gi-Oh! WCT 2006 DX player release.")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help="Target release folder path")
    parser.add_argument("--online-only", action="store_true", help="Skip copying cache/ artwork")
    parser.add_argument("--zip", type=Path, default=None, help="Optional output .zip archive path")
    args = parser.parse_args()

    built_dir = run_pyinstaller()
    assemble_release(built_dir, args.out.resolve(), offline=not args.online_only)
    if args.zip is not None:
        create_zip_and_sha256(args.out.resolve(), args.zip.resolve())


if __name__ == "__main__":
    main()
