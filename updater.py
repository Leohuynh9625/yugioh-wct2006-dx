#!/usr/bin/env python3
"""
Card Database, Script, Banlist & Offline Artwork Updater for Yu-Gi-Oh! WCT 2006 HD.
Uses only Python standard library modules so it runs identically in Dev Mode and PyInstaller .exe.
"""

from __future__ import annotations

import concurrent.futures
import datetime
import gc
import io
import json
import os
import re
import shutil
import sqlite3
import stat
import threading
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path
from collections import Counter
from contextlib import nullcontext

USER_AGENT = "WCT2006HD/1.0"

CARDS_CDB_URL = "https://raw.githubusercontent.com/ProjectIgnis/BabelCDB/master/cards.cdb"
BABEL_CONTENTS_URL = "https://api.github.com/repos/ProjectIgnis/BabelCDB/contents"
SCRIPTS_ZIP_URL = "https://codeload.github.com/ProjectIgnis/CardScripts/zip/refs/heads/master"
BANLIST_URLS = {
    "TCG": "https://raw.githubusercontent.com/ProjectIgnis/LFLists/master/0TCG.lflist.conf",
    "OCG": "https://raw.githubusercontent.com/ProjectIgnis/LFLists/master/OCG.lflist.conf",
}
ART_FULL_URL = "https://images.ygoprodeck.com/images/cards/{id}.jpg"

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
    44508094, 70902743, 2403771, 63977008, 73580471, 50321796,
    84013237, 56832966, 65305468, 82633039, 94380860, 58058134,
    16178681, 94415058, 20409757, 70771599, 19665973,
    1861629, 98978921, 50588353, 85289965, 29301450, 86066372,
    14558127, 23434538, 97268402, 10045474, 27204311, 24224830,
    59438930, 38814750, 14532163, 24299458,
    89631139, 46986414, 70095154, 74677422, 38517737, 2129638,
}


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


def row_to_ocg_card(d_row, t_row) -> dict:
    code, ot, alias, setcode, ctype, atk, defense, level_raw, race, attr, category = d_row
    level = int(level_raw or 0) & 0xFF
    lscale = (int(level_raw or 0) >> 24) & 0xFF
    rscale = (int(level_raw or 0) >> 16) & 0xFF
    link_marker = int(defense or 0) if (int(ctype or 0) & 0x4000000) else 0
    if int(ctype or 0) & 0x4000000:
        defense = 0

    strings = []
    if t_row:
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
        "name": (t_row[1] if t_row else str(code)) or str(code),
        "strings": strings,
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


def parse_lflist(text: str) -> dict:
    list_name = ""
    limits: dict[str, int] = {}
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or line.startswith("$"):
            continue
        if line.startswith("!"):
            if list_name:
                break
            list_name = line[1:].strip()
            continue
        m = re.match(r"^(\d+)\s+([012])\b", line)
        if m:
            limits[m.group(1)] = int(m.group(2))
    return {"name": list_name or "Standard", "limits": limits}


def _http_get_bytes(url: str, timeout: int = 30) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def _safe_replace_file(src: Path, dst: Path, retries: int = 24, base_delay: float = 0.15) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    last_exc: Exception | None = None
    for attempt in range(retries):
        try:
            if dst.exists():
                try:
                    os.chmod(dst, stat.S_IWRITE | stat.S_IREAD)
                except OSError:
                    pass
            os.replace(src, dst)
            return
        except PermissionError as exc:
            last_exc = exc
            time.sleep(min(0.5, base_delay * (1.0 + attempt * 0.25)))
        except OSError as exc:
            if getattr(exc, "winerror", None) in (5, 32):
                last_exc = exc
                time.sleep(min(0.5, base_delay * (1.0 + attempt * 0.25)))
            else:
                raise
    # Fallback when an antivirus scanner holds src without FILE_SHARE_DELETE
    # while dst itself is writable in-place:
    try:
        if dst.exists():
            try:
                os.chmod(dst, stat.S_IWRITE | stat.S_IREAD)
            except OSError:
                pass
        shutil.copyfile(src, dst)
        for _ in range(10):
            try:
                src.unlink(missing_ok=True)
                break
            except OSError:
                time.sleep(0.1)
        return
    except Exception:
        if last_exc is not None:
            raise last_exc
        raise


def _safe_write_bytes(dst: Path, payload: bytes, retries: int = 24, base_delay: float = 0.15) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    last_exc: Exception | None = None
    for attempt in range(retries):
        try:
            if dst.exists():
                try:
                    os.chmod(dst, stat.S_IWRITE | stat.S_IREAD)
                except OSError:
                    pass
            with dst.open("wb") as fp:
                fp.write(payload)
                fp.flush()
            return
        except PermissionError as exc:
            last_exc = exc
            time.sleep(min(0.5, base_delay * (1.0 + attempt * 0.25)))
        except OSError as exc:
            if getattr(exc, "winerror", None) in (5, 32):
                last_exc = exc
                time.sleep(min(0.5, base_delay * (1.0 + attempt * 0.25)))
            else:
                raise
    if last_exc is not None:
        raise last_exc


def _download_to_file(url: str, dst: Path, timeout: int = 90) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_suffix(dst.suffix + ".tmp")
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp, tmp.open("wb") as fp:
        shutil.copyfileobj(resp, fp, length=128 * 1024)
    _safe_replace_file(tmp, dst)


def _read_cdb(path: Path) -> tuple[dict[int, tuple], dict[int, tuple]]:
    conn = sqlite3.connect(str(path))
    try:
        datas = {}
        for row in conn.execute(
            "SELECT id, ot, alias, setcode, type, atk, def, level, race, attribute, category FROM datas"
        ):
            datas[int(row[0])] = row
        texts = {}
        for row in conn.execute(
            "SELECT id, name, desc, str1, str2, str3, str4, str5, str6, str7, str8, str9, str10, str11, str12, str13, str14, str15, str16 FROM texts"
        ):
            texts[int(row[0])] = row
        return datas, texts
    finally:
        conn.close()


def _is_synthetic_art_id(aid: int) -> bool:
    if aid <= 0 or aid >= 100000000:
        return True
    return (
        (90000000 <= aid < 90005000)
        or (91000000 <= aid < 91005000)
        or (92000000 <= aid < 92005000)
    )


def artwork_id(card: dict) -> int:
    """Public image code only. The duel continues to use the installed Lua code."""
    aid = int(card.get("artId") or card.get("id") or 0)
    public = int(card.get("importCode") or 0)
    return public if aid >= 100_000_000 and 0 < public < 100_000_000 else aid


def _is_prerelease_card(card: dict) -> bool:
    if card.get("importCode") and card.get("isUnreleased") is False:
        return False
    if bool(card.get("isUnreleased")):
        return True
    try:
        return int(card.get("id") or 0) >= 100000000
    except (TypeError, ValueError):
        return False


def _match_import_codes(cards: list[dict], entries: list[dict]) -> dict[int, int]:
    """Only match unique English names and compatible frame types. Never infer by proximity."""
    names = Counter(c["name"] for c in cards if c.get("name"))
    reserved = {int(c.get(field) or 0) for c in cards for field in ("id", "artId", "importCode")}
    candidates = {}
    counts = Counter()
    for entry in entries:
        code = int(entry.get("id") or 0)
        name = entry.get("name")
        if not name or not 0 < code < 100_000_000:
            continue
        counts[code] += 1
        candidates[name] = None if name in candidates else (code, entry.get("type", "").lower())
    matches = {}
    for card in cards:
        cid = int(card["id"])
        name = card.get("name")
        candidate = candidates.get(name)
        if cid < 100_000_000 or names[name] != 1 or not candidate or card.get("importCode"):
            continue
        code, kind = candidate
        frame = card.get("frameType", "")
        if not frame or code in reserved or counts[code] != 1:
            continue
        if frame in kind.split() or (frame == "effect" and kind == "tuner monster"):
            matches[cid] = code
    return matches


def _release_candidates(cards: list[dict], codes: set[int]) -> dict[str, int]:
    # Never match on punctuation-stripped names alone.
    counts = Counter(c.get("name") for c in cards)
    return {
        c["name"]: idx for idx, c in enumerate(cards)
        if c.get("name") and counts[c["name"]] == 1 and _is_prerelease_card(c) and int(c["id"]) not in codes
    }


def _release_match(card: dict, upgraded: dict) -> bool:
    return (0 < upgraded["id"] < 100_000_000 and card.get("name") == upgraded["name"]
            and card.get("frameType") == upgraded["frameType"]
            and int(card.get("importCode") or upgraded["id"]) == upgraded["id"])


def _refresh_import_codes(cards: list[dict]) -> int:
    # This optional feed contains passcodes even before the corresponding CDB and Lua release.
    # It receives no deck or profile data. Failure leaves existing mappings untouched.
    if not any(int(c["id"]) >= 100_000_000 and not c.get("importCode") for c in cards):
        return 0
    try:
        raw = _http_get_bytes("https://db.ygoprodeck.com/api/v7/cardinfo.php?misc=yes", timeout=25)
        matches = _match_import_codes(cards, json.loads(raw)["data"])
    except (OSError, ValueError, TypeError, KeyError, AttributeError, OverflowError):
        return 0
    for card in cards:
        if int(card["id"]) in matches:
            card["importCode"] = matches[int(card["id"])]
    return len(matches)


def _collect_cached_full_ids(cache_full_dir: Path, bundle_full_dir: Path) -> set[int]:
    ids: set[int] = set()
    for folder in (cache_full_dir, bundle_full_dir):
        if not folder or not folder.is_dir():
            continue
        try:
            with os.scandir(folder) as it:
                for entry in it:
                    name = entry.name
                    if name.endswith(".jpg") and entry.is_file():
                        stem = name[:-4]
                        if stem.isdigit() and entry.stat().st_size > 500:
                            ids.add(int(stem))
        except OSError:
            pass
    return ids


def _atomic_write_json(path: Path, payload: object, compact: bool = True) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    text = (
        json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        if compact
        else json.dumps(payload, ensure_ascii=False, indent=2)
    )
    tmp.write_text(text, encoding="utf-8")
    _safe_replace_file(tmp, path)


class UpdateManager:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._cancel_event = threading.Event()
        self._job: dict = {
            "type": None,
            "running": False,
            "phase": "",
            "percent": 0,
            "done": 0,
            "total": 0,
            "message": "",
            "error": None,
            "result": None,
        }

    def _set_job(self, **kwargs) -> None:
        with self._lock:
            self._job.update(kwargs)

    def get_job_snapshot(self) -> dict:
        with self._lock:
            return dict(self._job)

    def cancel_job(self) -> dict:
        self._cancel_event.set()
        with self._lock:
            if self._job["running"]:
                self._job["message"] = "Stopping..."
            return dict(self._job)

    def get_status(
        self,
        cards_data: list,
        cache_full_dir: Path,
        bundle_full_dir: Path,
        data_dir: Path,
    ) -> dict:
        meta_path = data_dir / "update_meta.json"
        ban_path = data_dir / "banlist.json"
        meta = {}
        ban = {}
        if meta_path.is_file():
            try:
                meta = json.loads(meta_path.read_text(encoding="utf-8"))
            except Exception:
                pass
        if ban_path.is_file():
            try:
                ban = json.loads(ban_path.read_text(encoding="utf-8"))
            except Exception:
                pass

        cached_ids = _collect_cached_full_ids(cache_full_dir, bundle_full_dir)
        all_art_ids = set()
        for c in cards_data:
            aid = artwork_id(c)
            if aid > 0 and (not _is_synthetic_art_id(aid) or aid in cached_ids):
                all_art_ids.add(aid)

        art_cached = len(all_art_ids & cached_ids)
        art_total = len(all_art_ids)
        remaining = max(0, art_total - art_cached)

        ban_lists = ban.get("lists") or {}
        return {
            "cardCount": len(cards_data),
            "lastUpdated": meta.get("updatedAt") or "2026-11-12 (Base Build)",
            "banlists": {
                "TCG": (ban_lists.get("TCG") or {}).get("name") or "Not loaded",
                "OCG": (ban_lists.get("OCG") or {}).get("name") or "Not loaded",
            },
            "artCached": art_cached,
            "artTotal": art_total,
            "artRemaining": remaining,
            "artRemainingMb": round(remaining * 0.115),
            "job": self.get_job_snapshot(),
        }

    def _collect_eligible_cdb(
        self, data_dir: Path, include_unreleased: bool, reuse_recent_check: bool = True
    ) -> tuple[dict[int, tuple], dict[int, tuple], set[int]]:
        tmp_cdb = data_dir / "_tmp_check_cards.cdb"
        fresh = (
            reuse_recent_check
            and tmp_cdb.is_file()
            and tmp_cdb.stat().st_size > 100_000
            and (time.time() - tmp_cdb.stat().st_mtime) < 1800
        )
        if not fresh:
            _download_to_file(CARDS_CDB_URL, tmp_cdb, timeout=90)

        all_datas, all_texts = _read_cdb(tmp_cdb)
        prerelease_codes: set[int] = set()

        if include_unreleased:
            try:
                entries = json.loads(_http_get_bytes(BABEL_CONTENTS_URL, timeout=20).decode("utf-8"))
                for idx, item in enumerate(entries):
                    name = item.get("name") or ""
                    dl_url = item.get("download_url")
                    if not dl_url or not name.endswith(".cdb"):
                        continue
                    if "rush" in name.lower():
                        continue
                    if name.startswith("prerelease-") or name.startswith("release-"):
                        sub_cdb = data_dir / f"_tmp_extra_{idx}.cdb"
                        try:
                            _download_to_file(dl_url, sub_cdb, timeout=45)
                            sub_d, sub_t = _read_cdb(sub_cdb)
                            for cid, row in sub_d.items():
                                ot = int(row[1] or 0)
                                ctype = int(row[4] or 0)
                                if (ot & 8) != 0 or (ctype & 0x4000) != 0:
                                    continue
                                if cid not in all_datas:
                                    all_datas[cid] = row
                                    if cid in sub_t:
                                        all_texts[cid] = sub_t[cid]
                                    prerelease_codes.add(cid)
                        except Exception:
                            pass
                        finally:
                            sub_cdb.unlink(missing_ok=True)
            except Exception:
                pass

        return all_datas, all_texts, prerelease_codes

    def check_updates(
        self, data_dir: Path, cards_data: list, include_unreleased: bool = False
    ) -> dict:
        all_datas, all_texts, prerelease_codes = self._collect_eligible_cdb(
            data_dir, include_unreleased=include_unreleased, reuse_recent_check=False
        )

        tcg_conf = _http_get_bytes(BANLIST_URLS["TCG"], timeout=20).decode("utf-8", errors="ignore")
        ocg_conf = _http_get_bytes(BANLIST_URLS["OCG"], timeout=20).decode("utf-8", errors="ignore")
        tcg_parsed = parse_lflist(tcg_conf)
        ocg_parsed = parse_lflist(ocg_conf)

        ocg_full_path = data_dir / "ocg_cards_full.json"
        rom_codes: set[int] = set()
        rom_map = {}
        if ocg_full_path.is_file():
            try:
                raw_ocg = json.loads(ocg_full_path.read_text(encoding="utf-8"))
                rom_map = raw_ocg.get("romIdToOcgCode") or {}
                rom_codes = {int(v) for v in rom_map.values()}
            except Exception:
                pass

        existing_ids = {int(c["id"]) for c in cards_data} | rom_codes
        releases = _release_candidates(cards_data, {int(k) for k in rom_map})
        existing_norms = {normalize_name(c.get("name", "")) for c in cards_data}

        new_names: list[str] = []
        upgraded_names: list[str] = []
        seen_norms: set[str] = set()
        for cid in sorted(all_datas.keys()):
            d_row = all_datas[cid]
            t_row = all_texts.get(cid)
            ot = int(d_row[1] or 0)
            alias = int(d_row[2] or 0)
            ctype = int(d_row[4] or 0)
            if cid not in prerelease_codes:
                if (ot & 3) == 0 or (ot & 4) != 0:
                    continue
            if (ot & 8) != 0 or (ctype & 0x4000) != 0:
                continue
            if alias and alias in all_datas:
                continue
            cname = (t_row[1] if t_row else "") or ""
            if cid in existing_ids and (cid in prerelease_codes or cname not in releases
                                       or int(cards_data[releases[cname]]["id"]) != cid):
                continue
            nn = normalize_name(cname)
            if not nn or nn in seen_norms:
                continue
            if (cname in releases and (cid not in prerelease_codes or not cards_data[releases[cname]].get("importCode"))
                    and _release_match(cards_data[releases[cname]], cdb_row_to_ui_card(d_row, t_row))):
                seen_norms.add(nn)
                upgraded_names.append(cname)
                continue
            if nn in existing_norms:
                continue
            seen_norms.add(nn)
            new_names.append(cname)

        sample = (upgraded_names + new_names)[:8]
        return {
            "ok": True,
            "newCardsCount": len(new_names) + len(upgraded_names),
            "upgradedCardsCount": len(upgraded_names),
            "sampleNewCards": sample,
            "tcgBanlist": tcg_parsed["name"],
            "ocgBanlist": ocg_parsed["name"],
            "estimatedSizeMb": 18,
            "includeUnreleased": include_unreleased,
        }

    def start_apply_update(
        self,
        data_dir: Path,
        include_unreleased: bool,
        on_complete_reload_cb,
        before_swap_cb=None,
        *, automatic=False, publish_lock=None,
    ) -> dict:
        with self._lock:
            if automatic:
                try:
                    meta = json.loads((data_dir / "update_meta.json").read_text(encoding="utf-8"))
                    if 0 <= time.time() - float(meta.get("lastSyncAt", 0)) < 86400:
                        return {"ok": True, "skipped": True}
                except (OSError, ValueError, TypeError, AttributeError):
                    pass
            if self._job["running"]:
                return {"ok": False, "error": "Another update or download is already running.", "job": dict(self._job)}
            self._cancel_event.clear()
            self._job = {
                "type": "update",
                "running": True,
                "automatic": automatic,
                "phase": "backup",
                "percent": 5,
                "done": 0,
                "total": 100,
                "message": "Backing up current card data...",
                "error": None,
                "result": None,
            }

        t = threading.Thread(
            target=self._run_apply_update,
            args=(data_dir, include_unreleased, on_complete_reload_cb, before_swap_cb, publish_lock, automatic),
            daemon=True,
        )
        t.start()
        return {"ok": True, "job": self.get_job_snapshot()}

    def _run_apply_update(
        self,
        data_dir: Path,
        include_unreleased: bool,
        on_complete_reload_cb,
        before_swap_cb=None,
        publish_lock=None,
        automatic=False,
    ) -> None:
        backup_dir = data_dir / "_backup_update"
        if automatic:
            backup_dir = backup_dir / "auto"
        managed_files = (
            "all_cards.json",
            "ocg_cards_full.json",
            "ocg_scripts.zip",
            "banlist.json",
            "update_meta.json",
        )
        tmp_scripts = data_dir / "_tmp_scripts.zip"
        tmp_cdb = data_dir / "_tmp_check_cards.cdb"
        try:
            # 1. Backup
            backup_dir.mkdir(parents=True, exist_ok=True)
            backed_up = []
            for fname in managed_files:
                src = data_dir / fname
                if src.is_file():
                    shutil.copy2(src, backup_dir / fname)
                    backed_up.append(fname)

            # 2. Download CDB(s)
            self._set_job(phase="download_cdb", percent=20, message="Downloading latest card database...")
            all_datas, all_texts, prerelease_codes = self._collect_eligible_cdb(
                data_dir, include_unreleased=include_unreleased, reuse_recent_check=True
            )

            # 3. Download CardScripts zip directly into memory (avoids .zip.tmp AV locks)
            self._set_job(phase="download_scripts", percent=45, message="Downloading card effect scripts (Project Ignis)...")
            raw_scripts_zip = _http_get_bytes(SCRIPTS_ZIP_URL, timeout=180)

            # 4. Download Banlists
            self._set_job(phase="download_banlist", percent=60, message="Fetching TCG & OCG banlists...")
            tcg_conf = _http_get_bytes(BANLIST_URLS["TCG"], timeout=25).decode("utf-8", errors="ignore")
            ocg_conf = _http_get_bytes(BANLIST_URLS["OCG"], timeout=25).decode("utf-8", errors="ignore")
            tcg_list = parse_lflist(tcg_conf)
            ocg_list = parse_lflist(ocg_conf)

            if automatic and (not all_datas or not tcg_list["limits"] or not ocg_list["limits"]):
                raise ValueError("Incomplete database or banlist response")

            # 5. Merge data
            self._set_job(phase="merge_data", percent=75, message="Merging new cards & effect scripts...")
            all_cards_path = data_dir / "all_cards.json"
            existing_cards = json.loads(all_cards_path.read_text(encoding="utf-8"))

            ocg_full_path = data_dir / "ocg_cards_full.json"
            existing_ocg_bundle = json.loads(ocg_full_path.read_text(encoding="utf-8"))
            ocg_cards_map = existing_ocg_bundle.get("cards") or {}
            rom_id_map = existing_ocg_bundle.get("romIdToOcgCode") or {}

            rom_codes = {int(v) for v in rom_id_map.values()}
            existing_ids = {int(c["id"]) for c in existing_cards} | rom_codes
            existing_norms = {normalize_name(c.get("name", "")) for c in existing_cards}

            added_cards = 0
            upgraded_cards = 0
            pending_releases = []
            seen_new_norms: set[str] = set()
            merged_cards = list(existing_cards)
            releases = _release_candidates(existing_cards, {int(k) for k in rom_id_map})

            for cid in sorted(all_datas.keys()):
                d_row = all_datas[cid]
                t_row = all_texts.get(cid)
                ot = int(d_row[1] or 0)
                alias = int(d_row[2] or 0)
                ctype = int(d_row[4] or 0)

                if cid not in prerelease_codes:
                    if (ot & 3) == 0 or (ot & 4) != 0:
                        continue
                if (ot & 8) != 0 or (ctype & 0x4000) != 0:
                    continue
                if alias and alias in all_datas:
                    continue
                cname = (t_row[1] if t_row else "") or ""
                if cid in existing_ids and (cid in prerelease_codes or cname not in releases
                                           or int(existing_cards[releases[cname]]["id"]) != cid):
                    continue
                nn = normalize_name(cname)
                if not nn or nn in seen_new_norms:
                    continue

                if cname in releases:
                    idx = releases[cname]
                    old = merged_cards[idx]
                    upgraded = cdb_row_to_ui_card(d_row, t_row)
                    if not _release_match(old, upgraded):
                        continue
                    pending_releases.append((idx, cid, upgraded))
                    seen_new_norms.add(nn)
                    continue

                if nn in existing_norms:
                    continue
                seen_new_norms.add(nn)
                ui_card = cdb_row_to_ui_card(d_row, t_row)
                if cid in prerelease_codes or cid >= 100000000:
                    ui_card["isUnreleased"] = True
                merged_cards.append(ui_card)
                added_cards += 1

            for cid, d_row in all_datas.items():
                ocg_cards_map[str(cid)] = row_to_ocg_card(d_row, all_texts.get(cid))

            # Build flat ocg_scripts.zip in memory (avoids Defender locking .zip.tmp)
            old_zip_path = data_dir / "ocg_scripts.zip"
            written_scripts: set[str] = set()
            zip_buf = io.BytesIO()

            with zipfile.ZipFile(io.BytesIO(raw_scripts_zip), "r") as src_zf, zipfile.ZipFile(
                zip_buf, "w", zipfile.ZIP_DEFLATED, compresslevel=6
            ) as dst_zf:
                framework_entries = []
                official_entries = []
                fallback_buckets: dict[str, list[tuple[str, str]]] = {
                    "pre-errata": [],
                    "unofficial": [],
                    "pre-release": [],
                }
                for info in src_zf.infolist():
                    if info.is_dir():
                        continue
                    norm = info.filename.replace("\\", "/")
                    parts = norm.split("/")
                    # Strip top-level archive folder (e.g. CardScripts-master/)
                    rel_parts = parts[1:] if len(parts) > 1 else parts
                    if not rel_parts:
                        continue
                    fname = rel_parts[-1]
                    if not fname.endswith(".lua"):
                        continue
                    if len(rel_parts) == 1:
                        framework_entries.append((fname, info.filename))
                    elif len(rel_parts) == 2 and rel_parts[0] == "official":
                        official_entries.append((fname, info.filename))
                    elif len(rel_parts) == 2 and rel_parts[0] in fallback_buckets:
                        fallback_buckets[rel_parts[0]].append((fname, info.filename))

                if automatic and (not official_entries or not framework_entries):
                    raise ValueError("Incomplete effect script archive")

                for fname, arcname in sorted(framework_entries):
                    if fname not in written_scripts:
                        dst_zf.writestr(fname, src_zf.read(arcname))
                        written_scripts.add(fname)

                for fname, arcname in sorted(official_entries):
                    if fname not in written_scripts:
                        dst_zf.writestr(fname, src_zf.read(arcname))
                        written_scripts.add(fname)

                sub_order = ("pre-errata", "pre-release", "unofficial") if include_unreleased else ("pre-errata", "unofficial")
                for bucket in sub_order:
                    for fname, arcname in sorted(fallback_buckets[bucket]):
                        if fname in written_scripts:
                            continue
                        if fname.startswith("c") and fname[1:-4].isdigit():
                            code = int(fname[1:-4])
                            if code in all_datas or str(code) in ocg_cards_map:
                                dst_zf.writestr(fname, src_zf.read(arcname))
                                written_scripts.add(fname)

                if old_zip_path.is_file():
                    with zipfile.ZipFile(old_zip_path, "r") as old_zf:
                        for old_name in old_zf.namelist():
                            if old_name not in written_scripts and old_name.endswith(".lua"):
                                dst_zf.writestr(old_name, old_zf.read(old_name))
                                written_scripts.add(old_name)

            # Keep saved deck, inventory and skin IDs stable. Resolve the released
            # code through the same runtime mapping as ROM cards, only with usable Lua.
            for idx, cid, upgraded in pending_releases:
                old = merged_cards[idx]
                old_id = int(old["id"])
                if cid in prerelease_codes or (f"c{cid}.lua" not in written_scripts and upgraded["frameType"] != "normal"):
                    old["importCode"] = cid
                    continue
                upgraded.update(id=old_id, importCode=cid, isUnreleased=False)
                merged_cards[idx] = upgraded
                if old_id != cid:
                    rom_id_map[str(old_id)] = cid
                upgraded_cards += 1

            new_zip_bytes = zip_buf.getvalue()
            del raw_scripts_zip, zip_buf
            _refresh_import_codes(merged_cards)

            now_iso = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
            banlist_payload = {
                "updatedAt": now_iso,
                "lists": {
                    "TCG": tcg_list,
                    "OCG": ocg_list,
                },
            }
            meta_payload = {
                "updatedAt": now_iso,
                "lastSyncAt": int(time.time()),
                "cardCount": len(merged_cards),
                "addedCards": added_cards,
                "upgradedCards": upgraded_cards,
                "importCodeCount": sum(1 for c in merged_cards if c.get("importCode")),
                "totalScripts": len(written_scripts),
                "includeUnreleased": include_unreleased,
                "banlists": {
                    "TCG": tcg_list["name"],
                    "OCG": ocg_list["name"],
                },
            }

            self._set_job(phase="reload", percent=92, message="Saving & reloading game database...")
            # Readers see either the old database or the fully loaded new generation.
            # Network failures before this point never touch the active files.
            with (publish_lock or nullcontext()):
                if before_swap_cb:
                    before_swap_cb()
                try:
                    gc.collect()
                    _atomic_write_json(all_cards_path, merged_cards, compact=True)
                    _atomic_write_json(ocg_full_path, {"cards": ocg_cards_map, "romIdToOcgCode": rom_id_map}, compact=True)
                    _safe_write_bytes(old_zip_path, new_zip_bytes)
                    del new_zip_bytes
                    _atomic_write_json(data_dir / "banlist.json", banlist_payload, compact=True)
                    _atomic_write_json(data_dir / "update_meta.json", meta_payload, compact=False)

                    if on_complete_reload_cb:
                        on_complete_reload_cb()

                except Exception:
                    for fname in backed_up:
                        _safe_write_bytes(data_dir / fname, (backup_dir / fname).read_bytes())
                    if on_complete_reload_cb:
                        on_complete_reload_cb()
                    raise

            msg = f"Update complete! Added {added_cards} new cards."
            if upgraded_cards > 0:
                msg = f"Update complete! Added {added_cards} new, upgraded {upgraded_cards} released cards."
            self._set_job(
                running=False,
                phase="done",
                percent=100,
                message=msg,
                error=None,
                result={
                    "addedCards": added_cards,
                    "upgradedCards": upgraded_cards,
                    "lastSyncAt": meta_payload["lastSyncAt"],
                    "totalCards": len(merged_cards),
                    "totalScripts": len(written_scripts),
                    "tcgBanlist": tcg_list["name"],
                    "ocgBanlist": ocg_list["name"],
                    "updatedAt": now_iso,
                },
            )
        except Exception as exc:
            self._set_job(
                running=False,
                phase="error",
                message=f"Update failed: {exc}",
                error=str(exc),
            )
        finally:
            for p in (tmp_scripts, tmp_cdb, data_dir / "ocg_scripts.zip.tmp"):
                try:
                    p.unlink(missing_ok=True)
                except Exception:
                    pass

    def start_art_download(
        self, cards_data: list, cache_full_dir: Path, bundle_full_dir: Path
    ) -> dict:
        with self._lock:
            if self._job["running"]:
                return {"ok": False, "error": "Another update or download is already running.", "job": dict(self._job)}

            cached_ids = _collect_cached_full_ids(cache_full_dir, bundle_full_dir)
            todo: list[int] = []
            seen: set[int] = set()
            for c in cards_data:
                aid = artwork_id(c)
                if aid <= 0 or aid in seen or aid in cached_ids or _is_synthetic_art_id(aid):
                    continue
                seen.add(aid)
                todo.append(aid)

            if not todo:
                return {"ok": True, "alreadyComplete": True, "job": dict(self._job)}

            self._cancel_event.clear()
            self._job = {
                "type": "art",
                "running": True,
                "phase": "downloading",
                "percent": 0,
                "done": 0,
                "total": len(todo),
                "message": f"Downloading 0 / {len(todo)} card artworks...",
                "error": None,
                "result": None,
            }

        t = threading.Thread(
            target=self._run_art_download,
            args=(todo, cache_full_dir),
            daemon=True,
        )
        t.start()
        return {"ok": True, "job": self.get_job_snapshot()}

    def _run_art_download(self, todo: list[int], cache_full_dir: Path) -> None:
        cache_full_dir.mkdir(parents=True, exist_ok=True)
        total = len(todo)
        done = 0
        downloaded = 0
        failed = 0
        counter_lock = threading.Lock()

        def fetch_one(aid: int) -> None:
            nonlocal done, downloaded, failed
            if self._cancel_event.is_set():
                return
            dst = cache_full_dir / f"{aid}.jpg"
            if dst.is_file() and dst.stat().st_size > 500:
                with counter_lock:
                    done += 1
                return
            url = ART_FULL_URL.format(id=aid)
            ok = False
            for attempt in range(2):
                if self._cancel_event.is_set():
                    return
                try:
                    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
                    with urllib.request.urlopen(req, timeout=15) as resp:
                        data = resp.read()
                    if len(data) > 500 and data.startswith(b"\xff\xd8"):
                        tmp = cache_full_dir / f".tmp_bulk_{aid}.jpg"
                        tmp.write_bytes(data)
                        _safe_replace_file(tmp, dst)
                        ok = True
                        break
                except Exception:
                    time.sleep(0.15)
            with counter_lock:
                done += 1
                if ok:
                    downloaded += 1
                else:
                    failed += 1
                pct = int((done / total) * 100) if total else 100
                self._set_job(
                    done=done,
                    percent=pct,
                    message=f"Downloading {done:,} / {total:,} artworks ({downloaded:,} saved)...",
                )

        try:
            with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
                futures = [ex.submit(fetch_one, aid) for aid in todo]
                for fut in concurrent.futures.as_completed(futures):
                    if self._cancel_event.is_set():
                        for f in futures:
                            f.cancel()
                        break
                    fut.result()

            cancelled = self._cancel_event.is_set()
            self._set_job(
                running=False,
                phase="cancelled" if cancelled else "done",
                percent=int((done / total) * 100) if cancelled and total else 100,
                done=done,
                message=(
                    f"Paused after {downloaded:,} artworks saved."
                    if cancelled
                    else f"Offline artwork pack ready! Saved {downloaded:,} new artworks."
                ),
                result={"downloaded": downloaded, "failed": failed, "cancelled": cancelled},
            )
        except Exception as exc:
            self._set_job(
                running=False,
                phase="error",
                message=f"Artwork download error: {exc}",
                error=str(exc),
            )
