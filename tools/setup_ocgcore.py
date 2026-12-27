#!/usr/bin/env python3
"""
Builds the offline OCGCore (EDOPro ygopro-core WASM) runtime and card/script data bundle
for Yu-Gi-Oh! Ultimate Masters: WCT 2006 HD.

Outputs:
  - public/js/vendor/ocgcore/         (ocgcore-wasm ESM + ocgcore.sync.wasm)
  - data/ocg_cards.json               (OcgCardData + strings + romIdToOcgCode map)
  - data/ocg_scripts.json             (Core framework Lua + WCT2006 official Lua + recursive closure)
  - data/ocg_strings.json             (strings.conf parsed into victory/system/counter/setname maps)
  - build/ocg_tmp/ocgcore_types.d.ts  (TypeScript API reference for exact message/response shapes)
"""

import json
import os
import re
import shutil
import sqlite3
import subprocess
import tarfile
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TMP_DIR = ROOT / "build" / "ocg_tmp"
VENDOR_DIR = ROOT / "public" / "js" / "vendor" / "ocgcore"
DATA_DIR = ROOT / "data"

OCGCORE_TGZ_URL = "https://registry.npmjs.org/ocgcore-wasm/-/ocgcore-wasm-0.1.7.tgz"
CARDS_CDB_URL = "https://raw.githubusercontent.com/ProjectIgnis/BabelCDB/master/cards.cdb"
STRINGS_URLS = [
    "https://raw.githubusercontent.com/ProjectIgnis/Distribution/master/strings.conf",
    "https://raw.githubusercontent.com/ProjectIgnis/DeltaPuppetOfStrings/master/strings.conf",
    "https://raw.githubusercontent.com/Fluorohydride/ygopro/master/strings.conf",
]
CARDSCRIPTS_REPO = "https://github.com/ProjectIgnis/CardScripts.git"

# Explicit mapping for synthetic ROM IDs whose card names might differ slightly in BabelCDB
NAME_OVERRIDES = {
    "hidden soldier": "hidden soldiers",
    "fluffy token": "fluff token",
}


def download_file(url: str, dst: Path) -> None:
    if dst.exists() and dst.stat().st_size > 0:
        print(f"[cached] {dst.name} ({dst.stat().st_size} bytes)")
        return
    print(f"[download] {url} -> {dst}")
    req = urllib.request.Request(url, headers={"User-Agent": "WCT2006HD/1.0"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        data = resp.read()
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_bytes(data)
    print(f"[ok] {dst.name} ({len(data)} bytes)")


def setup_ocgcore_wasm() -> None:
    tgz_path = TMP_DIR / "ocgcore-wasm-0.1.7.tgz"
    download_file(OCGCORE_TGZ_URL, tgz_path)
    extract_dir = TMP_DIR / "npm_pkg"
    if extract_dir.exists():
        shutil.rmtree(extract_dir)
    extract_dir.mkdir(parents=True, exist_ok=True)
    with tarfile.open(tgz_path, "r:gz") as tf:
        tf.extractall(extract_dir)

    pkg_dir = extract_dir / "package"
    dist_dir = pkg_dir / "dist"
    lib_dir = pkg_dir / "lib"

    if VENDOR_DIR.exists():
        shutil.rmtree(VENDOR_DIR)
    VENDOR_DIR.mkdir(parents=True, exist_ok=True)

    for f in dist_dir.iterdir():
        if f.is_file() and f.suffix in (".js", ".mjs"):
            shutil.copy2(f, VENDOR_DIR / f.name)
    # Save type definitions for engineering reference
    dts_files = [f for f in dist_dir.iterdir() if f.is_file() and f.name.endswith(".d.ts")]
    if dts_files:
        combined = []
        for f in sorted(dts_files):
            combined.append(f"// === {f.name} ===\n" + f.read_text(encoding="utf-8", errors="ignore"))
        (TMP_DIR / "ocgcore_types.d.ts").write_text("\n\n".join(combined), encoding="utf-8")

    # Copy sync + jspi wasm & check imports inside index.js
    wasm_sync = lib_dir / "ocgcore.sync.wasm"
    if wasm_sync.exists():
        shutil.copy2(wasm_sync, VENDOR_DIR / "ocgcore.sync.wasm")
    for extra in ("ocgcore.sync.mjs",):
        p = lib_dir / extra
        if p.exists():
            shutil.copy2(p, VENDOR_DIR / extra)

    print(f"[ok] Extracted ocgcore-wasm files into {VENDOR_DIR}: {[p.name for p in VENDOR_DIR.iterdir()]}")


def clone_card_scripts() -> Path:
    scripts_dir = TMP_DIR / "CardScripts"
    if (scripts_dir / "constant.lua").exists():
        print(f"[cached] CardScripts repo exists at {scripts_dir}")
        return scripts_dir
    if scripts_dir.exists():
        shutil.rmtree(scripts_dir)
    print(f"[git] Cloning {CARDSCRIPTS_REPO} (shallow)...")
    subprocess.run(
        ["git", "clone", "--depth", "1", CARDSCRIPTS_REPO, str(scripts_dir)],
        check=True,
    )
    return scripts_dir


def download_strings_conf() -> Path:
    dst = TMP_DIR / "strings.conf"
    if dst.exists() and dst.stat().st_size > 0:
        print(f"[cached] strings.conf ({dst.stat().st_size} bytes)")
        return dst
    last_err = None
    for url in STRINGS_URLS:
        try:
            download_file(url, dst)
            return dst
        except Exception as err:
            last_err = err
            print(f"[warn] strings.conf failed from {url}: {err}")
    raise RuntimeError(f"Could not download strings.conf: {last_err}")


def normalize_name(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (name or "").lower())


def decode_setcodes(raw_setcode: int) -> list[int]:
    if not raw_setcode:
        return []
    val = int(raw_setcode) & 0xFFFFFFFFFFFFFFFF
    out = []
    for shift in (0, 16, 32, 48):
        part = (val >> shift) & 0xFFFF
        if part != 0:
            out.append(part)
    return out


STANDARD_SYSTEM_STRINGS = {
    "1": "Normal Summon",
    "2": "Special Summon",
    "3": "Flip Summon",
    "4": "Equip",
    "5": "To Graveyard",
    "6": "Banish",
    "7": "To Hand",
    "8": "To Deck",
    "10": "Remove Counter",
    "11": "Pay LP",
    "12": "Remove Overlay Material",
    "20": "Draw Phase",
    "21": "Standby Phase",
    "22": "Main Phase 1",
    "24": "Battle Phase",
    "25": "Main Phase 2",
    "26": "End Phase",
    "27": "Battle Start",
    "28": "Battle Step",
    "29": "Damage Step",
    "30": "Battle Replay! Continue attack?",
    "31": "Attack opponent directly?",
    "40": "Damage Calculation",
    "70": "Monster Card",
    "71": "Spell Card",
    "72": "Trap Card",
    "90": "Normal Summon without Tribute?",
    "91": "Normal Summon (extra)?",
    "92": "Tribute opponent's monster for Summon?",
    "93": "Continue selecting Fusion Materials?",
    "94": "Activate this effect now?",
    "95": "Use [%ls]'s effect?",
    "96": "Use [%ls] instead to prevent destruction?",
    "97": "Use [%ls] instead to banish/replace?",
    "98": "Proceed with Special Summon?",
    "200": "Activate [%ls]'s effect on the field?",
    "201": "Activate [%ls]'s effect?",
    "202": "Apply [%ls]'s effect?",
    "203": "Chain another card?",
    "204": "Destroy [%ls] instead?",
    "210": "Continue selecting?",
    "211": "Round result: Tie!",
    "212": "Coin toss: Heads",
    "213": "Coin toss: Tails",
    "214": "Dice roll",
    "220": "Select card",
    "221": "Activate Triggered Effect of [%ls]?",
    "222": "Activate Ignition Effect?",
    "500": "Select card(s) to Tribute",
    "501": "Select card(s) to discard",
    "502": "Select card(s) to destroy",
    "503": "Select card(s) to banish",
    "504": "Select card(s) to send to Graveyard",
    "505": "Select card(s) to return to Hand",
    "506": "Select card(s) to add to Hand",
    "507": "Select card(s) to return to Deck",
    "508": "Select monster to Summon",
    "509": "Select monster to Special Summon",
    "510": "Select card to Set",
    "511": "Select Fusion Material",
    "512": "Select Ritual Tribute",
    "513": "Select Xyz Material",
    "514": "Face-up Attack Position",
    "515": "Face-up Defense Position",
    "516": "Face-down Defense Position",
    "517": "Face-down Attack Position",
    "518": "Select card to equip",
    "519": "Select Equip Target",
    "520": "Select monster to take control of",
    "521": "Select card to place in Zone",
    "522": "Select Spell/Trap target",
    "523": "Select card to negate",
    "524": "Select card to reveal",
    "525": "Select monster",
    "526": "Select card from Graveyard",
    "527": "Select card from Banished zone",
    "528": "Select monster to change battle position",
    "529": "Select card to flip face-up",
    "530": "Select card to flip face-down",
    "531": "Select monster to attach",
    "532": "Select Fusion Monster",
    "533": "Select Ritual Monster",
    "549": "Select attack target",
    "550": "Select effect to activate",
    "551": "Select target for effect",
    "552": "Select counter to remove",
    "553": "Select counter to add",
    "554": "Select a Card Type",
    "555": "Select an option",
    "556": "Select effect to resolve",
    "560": "Select",
    "561": "Select battle position",
    "562": "Declare Attribute",
    "563": "Declare Monster Type",
    "564": "Declare a Card Name",
    "565": "Declare a number",
    "566": "Select effect",
    "567": "Declare Level",
    "568": "Select card to rearrange",
    "569": "Select Zone",
    "570": "Select Zone to disable",
    "571": "Confirm card(s)",
    "572": "Order cards (top to bottom)",
    "573": "Select Tribute(s)",
    "574": "Select card(s) matching Level/Value",
    "575": "Optional: Select additional card or Confirm",
    "576": "Select ATK or DEF",
    "577": "Select card to apply effect to",
    "1000": "Deck",
    "1001": "Hand",
    "1002": "Monster Zone",
    "1003": "Spell/Trap Zone",
    "1004": "Graveyard",
    "1005": "Banished",
    "1006": "Extra Deck",
    "1008": "Field Spell Zone",
    "1010": "EARTH",
    "1011": "WATER",
    "1012": "FIRE",
    "1013": "WIND",
    "1014": "LIGHT",
    "1015": "DARK",
    "1016": "DIVINE",
    "1020": "Warrior",
    "1021": "Spellcaster",
    "1022": "Fairy",
    "1023": "Fiend",
    "1024": "Zombie",
    "1025": "Machine",
    "1026": "Aqua",
    "1027": "Pyro",
    "1028": "Rock",
    "1029": "Winged Beast",
    "1030": "Plant",
    "1031": "Insect",
    "1032": "Thunder",
    "1033": "Dragon",
    "1034": "Beast",
    "1035": "Beast-Warrior",
    "1036": "Dinosaur",
    "1037": "Fish",
    "1038": "Sea Serpent",
    "1039": "Reptile",
    "1040": "Psychic",
    "1041": "Divine-Beast",
    "1050": "Monster",
    "1051": "Spell",
    "1052": "Trap",
    "1054": "Normal",
    "1055": "Effect",
    "1056": "Fusion",
    "1057": "Ritual",
    "1058": "Synchro",
    "1061": "Spirit",
    "1062": "Union",
    "1064": "Token",
    "1066": "Quick-Play",
    "1067": "Continuous",
    "1068": "Equip",
    "1069": "Field",
    "1070": "Counter",
    "1071": "Flip",
    "1072": "Toon",
    "1073": "Xyz",
    "1074": "Pendulum",
    "1075": "Tuner",
    "1076": "Link",
    "1079": "Maximum Summon",
    "1105": "Return to Hand",
    "1160": "Activate as Spell",
    "1161": "Activate Effect",
    "1162": "Activate Pendulum Effect",
    "1163": "Pendulum Summon",
    "1164": "Synchro Summon",
    "1165": "Xyz Summon",
    "1166": "Link Summon",
    "1167": "Special Summon",
    "1168": "Fusion Summon",
    "1169": "Ritual Summon",
    "1170": "Fusion Summon",
    "1171": "Ritual Summon",
    "1172": "Synchro Summon",
    "1173": "Xyz Summon",
    "1174": "Link Summon",
    "1213": "Yes",
    "1214": "No",
    "3205": "Can attack directly",
    "3206": "Cannot attack",
    "3207": "Cannot attack directly",
    "3208": "Inflicts piercing battle damage",
    "3302": "Cannot activate its effects",
    "3303": "Cannot be Tributed",
    "3304": "Cannot be Tributed for a Tribute Summon",
    "3313": "Cannot change battle position",
    "3314": "Effects are negated",
}

STANDARD_VICTORY_STRINGS = {
    "0": "Surrender",
    "1": "Life Points reached 0",
    "2": "No cards left to draw (Deck Out)",
    "3": "Turn / Time Limit Victory",
    "4": "Victory by Card Effect",
    "16": "Exodia the Forbidden One",
    "17": "Final Countdown",
    "18": "Vennominaga the Deity of Poisonous Snakes",
    "19": "Holactie the Creator of Light",
    "20": "Exodius the Ultimate Forbidden Lord",
    "21": "Destiny Board",
    "22": "Last Turn",
}


def parse_strings_conf(path: Path) -> dict:
    system = dict(STANDARD_SYSTEM_STRINGS)
    victory = dict(STANDARD_VICTORY_STRINGS)
    counter = {}
    setname = {}
    for raw_line in path.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if not line.startswith("!"):
            continue
        parts = line[1:].split(None, 2)
        if len(parts) < 3:
            continue
        kind, key_str, text = parts
        try:
            key = int(key_str, 0)
        except ValueError:
            continue
        kstr = str(key)
        if kind == "system":
            system[kstr] = text
        elif kind == "victory":
            victory[kstr] = text
        elif kind == "counter":
            counter[kstr] = text
        elif kind == "setname":
            setname[kstr] = text
    return {"system": system, "victory": victory, "counter": counter, "setname": setname}


def row_to_ocg_card(d_row, t_row) -> dict:
    # datas columns: id, ot, alias, setcode, type, atk, def, level, race, attribute, category
    # texts columns: id, name, desc, str1..str16
    code, ot, alias, setcode, ctype, atk, defense, level_raw, race, attr, category = d_row
    level = int(level_raw) & 0xFF
    lscale = (int(level_raw) >> 24) & 0xFF
    rscale = (int(level_raw) >> 16) & 0xFF
    link_marker = int(defense) if (int(ctype) & 0x4000000) else 0
    if int(ctype) & 0x4000000:
        defense = 0

    strings = []
    if t_row:
        # str1..str16 are at indices 3..18
        for idx in range(3, min(19, len(t_row))):
            strings.append(t_row[idx] or "")
    while len(strings) < 16:
        strings.append("")

    return {
        "code": int(code),
        "alias": int(alias or 0),
        "setcodes": decode_setcodes(setcode or 0),
        "type": int(ctype or 0),
        "level": level,
        "attribute": int(attr or 0),
        "race": int(race or 0),
        "attack": int(atk if atk is not None else 0),
        "defense": int(defense if defense is not None else 0),
        "lscale": lscale,
        "rscale": rscale,
        "linkMarker": link_marker,
        "name": t_row[1] if t_row else str(code),
        "strings": strings,
    }


CDB_RACE_NAMES = {
    0x1: "Warrior",
    0x2: "Spellcaster",
    0x4: "Fairy",
    0x8: "Fiend",
    0x10: "Zombie",
    0x20: "Machine",
    0x40: "Aqua",
    0x80: "Pyro",
    0x100: "Rock",
    0x200: "Winged Beast",
    0x400: "Plant",
    0x800: "Insect",
    0x1000: "Thunder",
    0x2000: "Dragon",
    0x4000: "Beast",
    0x8000: "Beast-Warrior",
    0x10000: "Dinosaur",
    0x20000: "Fish",
    0x40000: "Sea Serpent",
    0x80000: "Reptile",
    0x100000: "Psychic",
    0x200000: "Divine-Beast",
    0x400000: "Creator-God",
    0x800000: "Wyrm",
    0x1000000: "Cyberse",
    0x2000000: "Illusion",
}

CDB_ATTR_NAMES = {
    0x01: "EARTH",
    0x02: "WATER",
    0x04: "FIRE",
    0x08: "WIND",
    0x10: "LIGHT",
    0x20: "DARK",
    0x40: "DIVINE",
}

ICONIC_UR_CODES = {
    44508094, 70902743, 2403771, 63977008, 73580471, 50321796,  # Stardust, RDA, Power Tool, Junk Synchron, Black Rose, Brionac
    84013237, 56832966, 65305468, 82633039, 94380860, 58058134,  # Utopia, Utopia Ray, F0, Castel, Ragnazero
    16178681, 94415058, 20409757, 70771599, 19665973,            # Odd-Eyes, Stargazer, Timegazer, Nirvana
    1861629, 98978921, 50588353, 85289965, 29301450, 86066372,   # Decode Talker, Link Spider, Halqifibrax, Borrelsword, S:P, Accesscode
    14558127, 23434538, 97268402, 10045474, 27204311, 24224830,  # Ash Blossom, Maxx C, Effect Veiler, Imperm, Nibiru, Called by
    59438930, 38814750, 14532163, 24299458,                      # Ghost Ogre, Psy-Framegear Gamma, Lightning Storm, Droplet
    89631139, 46986414, 70095154, 74677422, 38517737, 2129638,   # BEWD, DM, Cyber Dragon, Red-Eyes, Alternative BE, Dark Magical Circle
}


def cdb_row_to_ui_card(d_row, t_row) -> dict:
    code, ot, alias, setcode, ctype, atk, defense, level_raw, race, attr, category = d_row
    ctype = int(ctype or 0)
    level = int(level_raw or 0) & 0xFF
    lscale = (int(level_raw or 0) >> 24) & 0xFF
    rscale = (int(level_raw or 0) >> 16) & 0xFF
    is_spell = bool(ctype & 0x2)
    is_trap = bool(ctype & 0x4)
    is_link = bool(ctype & 0x4000000)
    is_xyz = bool(ctype & 0x800000)
    is_synchro = bool(ctype & 0x2000)
    is_fusion = bool(ctype & 0x40)
    is_ritual = bool(ctype & 0x80)
    is_pendulum = bool(ctype & 0x1000000)
    is_tuner = bool(ctype & 0x1000)
    is_extra = is_fusion or is_synchro or is_xyz or is_link

    if is_link:
        frame = "link"
        type_label = "Link Monster"
    elif is_xyz:
        frame = "xyz"
        type_label = "Xyz Monster"
    elif is_synchro:
        frame = "synchro"
        type_label = "Synchro Monster"
    elif is_fusion:
        frame = "fusion"
        type_label = "Fusion Monster"
    elif is_pendulum:
        frame = "pendulum"
        type_label = "Pendulum Monster"
    elif is_ritual and not is_spell:
        frame = "ritual"
        type_label = "Ritual Monster"
    elif is_spell:
        frame = "spell"
        type_label = "Spell Card"
    elif is_trap:
        frame = "trap"
        type_label = "Trap Card"
    elif ctype & 0x20:
        frame = "effect"
        type_label = "Effect Monster"
    else:
        frame = "normal"
        type_label = "Normal Monster"

    race_str = ""
    if is_spell:
        if ctype & 0x10000:
            race_str = "Quick-Play"
        elif ctype & 0x20000:
            race_str = "Continuous"
        elif ctype & 0x40000:
            race_str = "Equip"
        elif ctype & 0x80000:
            race_str = "Field"
        elif ctype & 0x80:
            race_str = "Ritual"
        else:
            race_str = "Normal"
    elif is_trap:
        if ctype & 0x20000:
            race_str = "Continuous"
        elif ctype & 0x100000:
            race_str = "Counter"
        else:
            race_str = "Normal"
    else:
        race_str = CDB_RACE_NAMES.get(int(race or 0), "Monster")

    attr_str = None if (is_spell or is_trap) else CDB_ATTR_NAMES.get(int(attr or 0), "DARK")
    link_marker = int(defense or 0) if is_link else 0
    atk_val = None if (is_spell or is_trap) else int(atk if atk is not None else 0)
    def_val = None if (is_spell or is_trap or is_link) else int(defense if defense is not None else 0)

    rarity = "Common"
    if int(code) in ICONIC_UR_CODES or (is_extra and (atk_val or 0) >= 2500):
        rarity = "Ultra Rare"
    elif is_extra or is_pendulum or (atk_val or 0) >= 2400:
        rarity = "Super Rare"
    elif (ctype & 0x10000) or (ctype & 0x100000) or is_tuner or (atk_val or 0) >= 1800:
        rarity = "Rare"

    return {
        "id": int(code),
        "artId": int(code),
        "name": (t_row[1] if t_row else str(code)) or str(code),
        "type": type_label,
        "frameType": frame,
        "desc": (t_row[2] if t_row and len(t_row) > 2 else "") or "",
        "atk": atk_val,
        "def": def_val,
        "level": None if (is_spell or is_trap) else level,
        "race": race_str,
        "attribute": attr_str,
        "rarity": rarity,
        "isToken": False,
        "lscale": lscale,
        "rscale": rscale,
        "linkRating": level if is_link else 0,
        "linkMarker": link_marker,
        "isExtra": is_extra,
        "isPendulum": is_pendulum,
        "isTuner": is_tuner,
        "era": "modern",
    }


def synthesize_fallback_ocg_card(card: dict) -> dict:
    # Convert wct2006_cards.json schema -> OcgCardData when absent from BabelCDB
    frame = (card.get("frameType") or "").lower()
    race_str = (card.get("race") or "").lower()
    attr_str = (card.get("attribute") or "").upper()

    ctype = 0
    if frame == "spell":
        ctype = 0x2
        if race_str == "quick-play":
            ctype |= 0x10000
        elif race_str == "continuous":
            ctype |= 0x20000
        elif race_str == "equip":
            ctype |= 0x40000
        elif race_str == "field":
            ctype |= 0x80000
        elif race_str == "ritual":
            ctype |= 0x80
    elif frame == "trap":
        ctype = 0x4
        if race_str == "continuous":
            ctype |= 0x20000
        elif race_str == "counter":
            ctype |= 0x100000
    else:
        ctype = 0x1 | (0x10 if frame == "normal" else 0x20)
        if frame == "fusion":
            ctype = 0x1 | 0x40 | 0x20
        elif frame == "ritual":
            ctype = 0x1 | 0x80 | 0x20
        elif frame == "token":
            ctype = 0x1 | 0x4000

    attr_map = {"EARTH": 0x01, "WATER": 0x02, "FIRE": 0x04, "WIND": 0x08, "LIGHT": 0x10, "DARK": 0x20, "DIVINE": 0x40}
    race_map = {
        "warrior": 0x1, "spellcaster": 0x2, "fairy": 0x4, "fiend": 0x8, "zombie": 0x10,
        "machine": 0x20, "aqua": 0x40, "pyro": 0x80, "rock": 0x100, "winged beast": 0x200,
        "plant": 0x400, "insect": 0x800, "thunder": 0x1000, "dragon": 0x2000, "beast": 0x4000,
        "beast-warrior": 0x8000, "dinosaur": 0x10000, "fish": 0x20000, "sea serpent": 0x40000,
        "reptile": 0x80000,
    }
    return {
        "code": int(card["id"]),
        "alias": 0,
        "setcodes": [],
        "type": ctype,
        "level": int(card.get("level") or 0),
        "attribute": attr_map.get(attr_str, 0),
        "race": race_map.get(race_str, 0),
        "attack": int(card.get("atk") or 0),
        "defense": int(card.get("def") or 0),
        "lscale": 0,
        "rscale": 0,
        "linkMarker": 0,
        "name": card.get("name") or str(card["id"]),
        "strings": [""] * 16,
    }


def extract_referenced_codes(lua_text: str) -> set[int]:
    out = set()
    # Match integer literals of 5..9 digits (Konami passcodes and tokens)
    for m in re.finditer(r"(?<![A-Za-z0-9_])(\d{5,9})(?![A-Za-z0-9_])", lua_text):
        try:
            out.add(int(m.group(1)))
        except ValueError:
            pass
    return out


def build_data_bundle(scripts_dir: Path, cdb_path: Path, strings_path: Path) -> None:
    wct_cards = json.loads((DATA_DIR / "wct2006_cards.json").read_text(encoding="utf-8"))
    print(f"[info] Loaded {len(wct_cards)} cards from wct2006_cards.json")

    conn = sqlite3.connect(str(cdb_path))
    cur = conn.cursor()

    all_datas = {r[0]: r for r in cur.execute("SELECT id, ot, alias, setcode, type, atk, def, level, race, attribute, category FROM datas")}
    all_texts = {r[0]: r for r in cur.execute("SELECT * FROM texts")}

    by_exact_lower = {}
    by_norm = {}
    for cid, t_row in all_texts.items():
        if cid not in all_datas:
            continue
        cname = t_row[1] or ""
        clow = cname.lower().strip()
        cnorm = normalize_name(cname)
        # Prefer standard non-prerelease / canonical codes if duplicates exist
        if clow not in by_exact_lower or cid < by_exact_lower[clow]:
            by_exact_lower[clow] = cid
        if cnorm not in by_norm or cid < by_norm[cnorm]:
            by_norm[cnorm] = cid

    rom_id_to_ocg_code = {}
    needed_codes = set()
    missing_wct = []

    for c in wct_cards:
        rid = int(c["id"])
        art_id = int(c.get("artId") or 0)
        cand_code = None
        if art_id > 0 and art_id in all_datas:
            cand_code = art_id
        elif rid > 0 and rid in all_datas:
            cand_code = rid
        else:
            name_low = (c.get("name") or "").lower().strip()
            name_low = NAME_OVERRIDES.get(name_low, name_low)
            if name_low in by_exact_lower:
                cand_code = by_exact_lower[name_low]
            else:
                cnorm = normalize_name(name_low)
                if cnorm in by_norm:
                    cand_code = by_norm[cnorm]

        if cand_code is not None:
            rom_id_to_ocg_code[str(rid)] = int(cand_code)
            needed_codes.add(int(cand_code))
        else:
            missing_wct.append(c)
            rom_id_to_ocg_code[str(rid)] = rid

    print(f"[info] Resolved {len(wct_cards) - len(missing_wct)}/{len(wct_cards)} WCT2006 cards in BabelCDB")
    if missing_wct:
        print(f"[warn] Synthesizing fallback OcgCardData for {len(missing_wct)} unmatched cards: {[m['name'] for m in missing_wct]}")

    # 1. Pack all root Lua framework files in CardScripts root
    ocg_scripts = {}
    token_constants_codes = set()
    for lua_file in sorted(scripts_dir.glob("*.lua")):
        txt = lua_file.read_text(encoding="utf-8", errors="ignore")
        ocg_scripts[lua_file.name] = txt
        if lua_file.name == "constant.lua":
            token_constants_codes |= extract_referenced_codes(txt)

    # Also grab any TOKEN rows from all_datas (0x4000) referenced in constant.lua or anywhere
    for cid, d_row in all_datas.items():
        if int(d_row[4] or 0) & 0x4000:
            if cid in token_constants_codes or cid in needed_codes:
                needed_codes.add(cid)

    # Known utility/script subdirs inside CardScripts
    official_dir = scripts_dir / "official"
    # Preload index of available scripts in official/ (with fallback for cards in pre-errata/pre-release/unofficial)
    script_lookup = {}
    if official_dir.exists():
        for lf in official_dir.glob("*.lua"):
            script_lookup[lf.name] = lf
    for sub in ("pre-errata", "pre-release", "unofficial"):
        sub_dir = scripts_dir / sub
        if not sub_dir.exists():
            continue
        for lf in sub_dir.glob("*.lua"):
            if lf.name not in script_lookup and lf.stem.startswith("c") and lf.stem[1:].isdigit():
                if int(lf.stem[1:]) in all_datas:
                    script_lookup[lf.name] = lf

    # Recursive closure over aliases + Lua referenced codes (tokens, monsters, counters)
    processed_codes = set()
    queue = list(needed_codes)
    while queue:
        code = queue.pop()
        if code in processed_codes:
            continue
        processed_codes.add(code)

        d_row = all_datas.get(code)
        if d_row:
            alias = int(d_row[2] or 0)
            if alias and alias not in processed_codes and alias in all_datas:
                queue.append(alias)

        s_name = f"c{code}.lua"
        if s_name in script_lookup and s_name not in ocg_scripts:
            txt = script_lookup[s_name].read_text(encoding="utf-8", errors="ignore")
            ocg_scripts[s_name] = txt
            for ref in extract_referenced_codes(txt):
                if ref not in processed_codes and (ref in all_datas or f"c{ref}.lua" in script_lookup):
                    queue.append(ref)
            # Dynamic token passcodes created via id+1..id+5 (e.g. Scapegoat 73915051 -> 73915052..73915055)
            for off in range(1, 6):
                cand = code + off
                if cand not in processed_codes and cand in all_datas and (int(all_datas[cand][4] or 0) & 0x4000):
                    queue.append(cand)

    # Build final OcgCardData map
    ocg_cards_map = {}
    for code in sorted(processed_codes):
        d_row = all_datas.get(code)
        if not d_row:
            continue
        t_row = all_texts.get(code)
        ocg_cards_map[str(code)] = row_to_ocg_card(d_row, t_row)

    for mc in missing_wct:
        ocg_cards_map[str(mc["id"])] = synthesize_fallback_ocg_card(mc)
        stub_name = f"c{mc['id']}.lua"
        if stub_name not in ocg_scripts:
            ocg_scripts[stub_name] = "local s,id=GetID()\nfunction s.initial_effect(c)\nend\n"

    ocg_cards_bundle = {
        "cards": ocg_cards_map,
        "romIdToOcgCode": rom_id_to_ocg_code,
    }
    ocg_strings = parse_strings_conf(strings_path)

    (DATA_DIR / "ocg_cards.json").write_text(json.dumps(ocg_cards_bundle, separators=(",", ":")), encoding="utf-8")
    (DATA_DIR / "ocg_scripts.json").write_text(json.dumps(ocg_scripts, separators=(",", ":")), encoding="utf-8")
    (DATA_DIR / "ocg_strings.json").write_text(json.dumps(ocg_strings, separators=(",", ":")), encoding="utf-8")

    # -------------------------------------------------------------------------
    # Full Modern Master Rule 5 Export (all ~14.5k cards + 8 Modern Packs + Zip)
    # -------------------------------------------------------------------------
    full_ocg_cards_map = {}
    for cid, d_row in all_datas.items():
        full_ocg_cards_map[str(cid)] = row_to_ocg_card(d_row, all_texts.get(cid))
    for mc in missing_wct:
        full_ocg_cards_map[str(mc["id"])] = synthesize_fallback_ocg_card(mc)

    full_ocg_bundle = {
        "cards": full_ocg_cards_map,
        "romIdToOcgCode": rom_id_to_ocg_code,
    }
    (DATA_DIR / "ocg_cards_full.json").write_text(json.dumps(full_ocg_bundle, separators=(",", ":")), encoding="utf-8")

    zip_path = DATA_DIR / "ocg_scripts.zip"
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        added_names = set()
        for lua_file in sorted(scripts_dir.glob("*.lua")):
            zf.write(lua_file, lua_file.name)
            added_names.add(lua_file.name)
        for lf in sorted(script_lookup.values()):
            if lf.name not in added_names:
                zf.write(lf, lf.name)
                added_names.add(lf.name)
        for mc in missing_wct:
            stub_name = f"c{mc['id']}.lua"
            if stub_name not in added_names:
                zf.writestr(stub_name, "local s,id=GetID()\nfunction s.initial_effect(c)\nend\n")
                added_names.add(stub_name)

    # Build data/all_cards.json keeping all 2,053 WCT 2006 cards first with original IDs
    wct_codes_used = set(rom_id_to_ocg_code.values())
    wct_names_used = {normalize_name(c.get("name", "")) for c in wct_cards}
    wct_ids_used = {int(c["id"]) for c in wct_cards}

    all_ui_cards = []
    for c in wct_cards:
        enriched = dict(c)
        ocg_code = rom_id_to_ocg_code.get(str(c["id"]))
        d_row = all_datas.get(ocg_code) if ocg_code else None
        ctype = int(d_row[4] or 0) if d_row else 0
        enriched["lscale"] = 0
        enriched["rscale"] = 0
        enriched["linkRating"] = 0
        enriched["linkMarker"] = 0
        enriched["isExtra"] = (c.get("frameType") == "fusion")
        enriched["isPendulum"] = False
        enriched["isTuner"] = bool(ctype & 0x1000)
        enriched["era"] = "classic"
        all_ui_cards.append(enriched)

    modern_cards = []
    seen_modern_norms = set()
    for cid in sorted(all_datas.keys()):
        d_row = all_datas[cid]
        t_row = all_texts.get(cid)
        ot = int(d_row[1] or 0)
        alias = int(d_row[2] or 0)
        ctype = int(d_row[4] or 0)
        # Keep legal OCG/TCG non-token cards; skip alternate-art aliases unless alias missing
        if (ot & 3) == 0 or (ctype & 0x4000) != 0:
            continue
        if alias and alias in all_datas:
            continue
        if cid in wct_codes_used or cid in wct_ids_used:
            continue
        cname = (t_row[1] if t_row else "") or ""
        if not cname:
            continue
        nn = normalize_name(cname)
        if not nn or nn in wct_names_used or nn in seen_modern_norms:
            continue
        seen_modern_norms.add(nn)
        card_obj = cdb_row_to_ui_card(d_row, t_row)
        modern_cards.append(card_obj)
        all_ui_cards.append(card_obj)

    (DATA_DIR / "all_cards.json").write_text(json.dumps(all_ui_cards, separators=(",", ":")), encoding="utf-8")

    # Build data/all_packs.json: 12 classic WCT 2006 packs + 8 Modern Packs
    classic_packs = json.loads((DATA_DIR / "wct2006_packs.json").read_text(encoding="utf-8"))
    for p in classic_packs:
        p["era"] = "classic"

    synchro_ids = [c["id"] for c in modern_cards if c["frameType"] == "synchro" or (c.get("isTuner") and not c.get("isExtra"))]
    xyz_ids = [c["id"] for c in modern_cards if c["frameType"] == "xyz"]
    pend_ids = [c["id"] for c in modern_cards if c["isPendulum"]]
    link_ids = [c["id"] for c in modern_cards if c["frameType"] == "link"]

    legacy_kw = ("blue-eyes", "dark magician", "cyber dragon", "red-eyes", "hero", "necro", "chaos", "black luster", "buster blader", "toon", "harpy", "harpie")
    legacy_ids = [c["id"] for c in modern_cards if any(k in c["name"].lower() for k in legacy_kw)]

    staple_kw = ("ash blossom", "maxx", "effect veiler", "infinite impermanence", "nibiru", "called by the grave", "forbidden droplet", "lightning storm", "ghost ogre", "ghost belle", "d.d. crow", "droll", "psy-frame", "crossout", "triple tactics", "evenly matched", "solemn", "pot of", "dark ruler", "super polymerization", "foolish", "twin twisters", "cosmic cyclone", "kaiju")
    staple_ids = [c["id"] for c in modern_cards if any(k in c["name"].lower() for k in staple_kw) or c["frameType"] in ("spell", "trap") and c["id"] in ICONIC_UR_CODES]
    if len(staple_ids) < 80:
        staple_ids.extend([c["id"] for c in modern_cards if c["frameType"] in ("spell", "trap") and c["id"] not in staple_ids][:220])

    fus_rit_ids = [c["id"] for c in modern_cards if c["frameType"] in ("fusion", "ritual") and not c["isPendulum"]]

    already_in_mod = set(synchro_ids) | set(xyz_ids) | set(pend_ids) | set(link_ids) | set(legacy_ids) | set(staple_ids) | set(fus_rit_ids)
    archive_ids = [c["id"] for c in modern_cards if c["id"] not in already_in_mod]

    def pick_pack_cover(pool, preferred_id):
        if preferred_id in all_datas:
            return preferred_id
        return pool[0] if pool else 89631139

    modern_packs = [
        {
            "id": "mod_synchro",
            "name": "Stardust Overdrive (5D's)",
            "code": "5DS-01",
            "era": "modern",
            "cost": 250,
            "subtitle": "Synchro Monsters & Tuners Era Expansion",
            "color": "#e2e8f0",
            "coverArtId": pick_pack_cover(synchro_ids, 44508094),
            "cardIds": synchro_ids,
        },
        {
            "id": "mod_xyz",
            "name": "Astral Number Galaxy (ZEXAL)",
            "code": "ZEX-01",
            "era": "modern",
            "cost": 250,
            "subtitle": "Xyz Monsters & Rank-Up Overlay Arsenal",
            "color": "#facc15",
            "coverArtId": pick_pack_cover(xyz_ids, 84013237),
            "cardIds": xyz_ids,
        },
        {
            "id": "mod_pendulum",
            "name": "Pendulum Evolution (ARC-V)",
            "code": "ARC-01",
            "era": "modern",
            "cost": 250,
            "subtitle": "Pendulum Magicians, Odd-Eyes & Scales",
            "color": "#10b981",
            "coverArtId": pick_pack_cover(pend_ids, 16178681),
            "cardIds": pend_ids,
        },
        {
            "id": "mod_link",
            "name": "Cyberse Link Circuit (VRAINS)",
            "code": "VRN-01",
            "era": "modern",
            "cost": 280,
            "subtitle": "Link Monsters & Extra Monster Zone Power",
            "color": "#3b82f6",
            "coverArtId": pick_pack_cover(link_ids, 1861629),
            "cardIds": link_ids,
        },
        {
            "id": "mod_legacy",
            "name": "Legacy Archetype Support",
            "code": "LEG-01",
            "era": "modern",
            "cost": 250,
            "subtitle": "Modern Blue-Eyes, Dark Magician, Cyber Dragon & HERO",
            "color": "#f59e0b",
            "coverArtId": pick_pack_cover(legacy_ids, 38517737),
            "cardIds": legacy_ids,
        },
        {
            "id": "mod_staples",
            "name": "Modern Staples & Hand Traps",
            "code": "STP-01",
            "era": "modern",
            "cost": 300,
            "subtitle": "Ash Blossom, Maxx 'C', Imperm, Droplet & Modern Spells",
            "color": "#ec4899",
            "coverArtId": pick_pack_cover(staple_ids, 14558127),
            "cardIds": staple_ids,
        },
        {
            "id": "mod_fusion_ritual",
            "name": "Master Fusion & Ritual Vault",
            "code": "FUS-01",
            "era": "modern",
            "cost": 240,
            "subtitle": "Post-2006 Fusion & Ritual Boss Monsters",
            "color": "#a855f7",
            "coverArtId": pick_pack_cover(fus_rit_ids, 94977269),
            "cardIds": fus_rit_ids,
        },
        {
            "id": "mod_archive",
            "name": "Ultimate Modern Archive",
            "code": "MOD-ALL",
            "era": "modern",
            "cost": 200,
            "subtitle": f"Full Main Deck & Modern Support Collection ({len(archive_ids):,} Cards)",
            "color": "#06b6d4",
            "coverArtId": pick_pack_cover(archive_ids, 44508094),
            "cardIds": archive_ids,
        },
    ]
    all_packs = modern_packs + classic_packs
    (DATA_DIR / "all_packs.json").write_text(json.dumps(all_packs, separators=(",", ":")), encoding="utf-8")

    print(f"[done] data/ocg_cards.json      -> {len(ocg_cards_map)} cards ({(DATA_DIR / 'ocg_cards.json').stat().st_size // 1024} KB)")
    print(f"[done] data/ocg_cards_full.json -> {len(full_ocg_cards_map)} cards ({(DATA_DIR / 'ocg_cards_full.json').stat().st_size // 1024} KB)")
    print(f"[done] data/ocg_scripts.zip     -> {len(added_names)} scripts ({zip_path.stat().st_size // 1024} KB)")
    print(f"[done] data/all_cards.json      -> {len(all_ui_cards)} UI cards ({(DATA_DIR / 'all_cards.json').stat().st_size // 1024} KB)")
    print(f"[done] data/all_packs.json      -> {len(all_packs)} packs ({(DATA_DIR / 'all_packs.json').stat().st_size // 1024} KB)")
    print(f"[done] data/ocg_strings.json    -> {(DATA_DIR / 'ocg_strings.json').stat().st_size // 1024} KB")


def main() -> None:
    TMP_DIR.mkdir(parents=True, exist_ok=True)
    setup_ocgcore_wasm()
    cdb_path = TMP_DIR / "cards.cdb"
    download_file(CARDS_CDB_URL, cdb_path)
    strings_path = download_strings_conf()
    scripts_dir = clone_card_scripts()
    build_data_bundle(scripts_dir, cdb_path, strings_path)


if __name__ == "__main__":
    main()
