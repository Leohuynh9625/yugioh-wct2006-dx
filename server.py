#!/usr/bin/env python3
"""
Local PC backend for Yu-Gi-Oh! Ultimate Masters: WCT 2006 HD.
Serves static assets, WCT 2006 ROM card/pack data, standalone player profile,
and disk-cached HD card artwork proxied from YGOPRODeck.
"""

import base64
import ctypes
from ctypes import wintypes
import gzip
import json
import math
import mimetypes
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.request
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

from updater import UpdateManager, artwork_id

HOST = "127.0.0.1"
PORT = int(os.environ.get("WCT2006_PORT", "8766"))

IS_FROZEN = getattr(sys, "frozen", False)
BUNDLE_DIR = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
APP_DIR = Path(sys.executable).resolve().parent if IS_FROZEN else Path(__file__).resolve().parent

PUBLIC_DIR = (APP_DIR / "public") if (APP_DIR / "public" / "index.html").exists() else (BUNDLE_DIR / "public")
DATA_DIR = APP_DIR / "data"
BUNDLE_DATA_DIR = BUNDLE_DIR / "data"
CACHE_CROP_DIR = APP_DIR / "cache" / "crop"
CACHE_FULL_DIR = APP_DIR / "cache" / "full"
BUNDLE_CROP_DIR = BUNDLE_DIR / "cache" / "crop"
BUNDLE_FULL_DIR = BUNDLE_DIR / "cache" / "full"

CARDS_FILE = (DATA_DIR / "wct2006_cards.json") if (DATA_DIR / "wct2006_cards.json").exists() else (BUNDLE_DATA_DIR / "wct2006_cards.json")
PACKS_FILE = (DATA_DIR / "wct2006_packs.json") if (DATA_DIR / "wct2006_packs.json").exists() else (BUNDLE_DATA_DIR / "wct2006_packs.json")
PROFILE_FILE = DATA_DIR / "player_profile.json"

USER_AGENT = "WCT2006HD/1.0"
ART_URLS = {
    "crop": "https://images.ygoprodeck.com/images/cards_cropped/{id}.jpg",
    "full": "https://images.ygoprodeck.com/images/cards/{id}.jpg",
}

MIME_MAP = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".wasm": "application/wasm",
    ".mp3": "audio/mpeg",
    ".ogg": "audio/ogg",
    ".wav": "audio/wav",
    ".flac": "audio/flac",
    ".m4a": "audio/mp4",
    ".mp4": "video/mp4",
}

PROFILE_LOCK = threading.Lock()
ART_LOCKS: dict[str, threading.Lock] = {}
ART_LOCKS_GUARD = threading.Lock()
FETCH_SEMAPHORE = threading.Semaphore(4)

CARDS_DATA = []
PACKS_DATA = []
CARDS_BY_ID = {}
VALID_ART_IDS = set()
BANLIST_DATA = {"updatedAt": None, "lists": {}}
UPDATE_META = {}
PASSCODE_ALIASES = {}
BOOTSTRAP_STATIC_PREFIX = b'{"cards":[],"packs":[],"banlist":{},"updateMeta":{},"passcodeAliases":{},"profile":'
UPDATER = UpdateManager()

OCG_CARDS_FULL = None
OCG_ROM_TO_CODE = {}
OCG_TOKEN_CODES = []
OCG_SCRIPTS_ZIP = None
OCG_SCRIPTS_ZIP_PATH: Path | None = None
OCG_SCRIPTS_ZIP_NAMES = set()
OCG_FRAMEWORK_SCRIPTS = {}
OCG_LOCK = threading.RLock()
ART_RETRY_AFTER = {}
PREFETCH_LOCK = threading.Lock()
SERVER_STOPPING = threading.Event()


class GameServer(ThreadingHTTPServer):
    def server_close(self):
        # If the window closes during a database swap, let it finish. An ongoing
        # download may be abandoned without changing installed files.
        SERVER_STOPPING.set()
        with OCG_LOCK:
            super().server_close()


def _prepare_publish():
    if SERVER_STOPPING.is_set():
        raise RuntimeError("Game is closing")
    close_ocg_handles()

REF_CODE_RE = re.compile(r"(?<![A-Za-z0-9_])(\d{5,9})(?![A-Za-z0-9_])")
LOAD_CARD_SCRIPT_RE = re.compile(r"c(\d{5,9})\.lua")


def _apply_process_fullscreen_frame(is_fullscreen: bool) -> int:
    """Clear 1px Windows DWM glass margin / border stroke on this process's fullscreen window."""
    if sys.platform != "win32":
        return 0
    try:
        user32 = ctypes.windll.user32
        dwm = ctypes.windll.dwmapi
        pid = os.getpid()

        class _Margins(ctypes.Structure):
            _fields_ = [
                ("cxLeftWidth", ctypes.c_int),
                ("cxRightWidth", ctypes.c_int),
                ("cyTopHeight", ctypes.c_int),
                ("cyBottomHeight", ctypes.c_int),
            ]

        hwnds = []
        enum_proc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

        def _cb(hwnd, _lparam):
            if not user32.IsWindowVisible(hwnd):
                return True
            win_pid = wintypes.DWORD(0)
            user32.GetWindowThreadProcessId(hwnd, ctypes.byref(win_pid))
            if win_pid.value == pid:
                hwnds.append(hwnd)
            return True

        user32.EnumWindows(enum_proc(_cb), 0)
        margins = _Margins(0, 0, 0, 0)
        ncrp = ctypes.c_int(1 if is_fullscreen else 2)
        corner = ctypes.c_int(1 if is_fullscreen else 0)
        border = ctypes.c_uint(0xFFFFFFFE if is_fullscreen else 0xFFFFFFFF)
        ico_path = APP_DIR / "assets" / "wct2006_hd.ico"
        h_big = None
        h_small = None
        if ico_path.is_file():
            user32.LoadImageW.argtypes = [
                wintypes.HINSTANCE,
                wintypes.LPCWSTR,
                wintypes.UINT,
                ctypes.c_int,
                ctypes.c_int,
                wintypes.UINT,
            ]
            user32.LoadImageW.restype = wintypes.HANDLE
            user32.SendMessageW.argtypes = [
                wintypes.HWND,
                wintypes.UINT,
                wintypes.WPARAM,
                wintypes.LPARAM,
            ]
            user32.SendMessageW.restype = wintypes.LPARAM
            h_big = user32.LoadImageW(None, str(ico_path), 1, 256, 256, 0x0010)
            h_small = user32.LoadImageW(None, str(ico_path), 1, 32, 32, 0x0010)
        for hwnd in hwnds:
            dwm.DwmExtendFrameIntoClientArea(hwnd, ctypes.byref(margins))
            dwm.DwmSetWindowAttribute(hwnd, 2, ctypes.byref(ncrp), 4)
            dwm.DwmSetWindowAttribute(hwnd, 33, ctypes.byref(corner), 4)
            dwm.DwmSetWindowAttribute(hwnd, 34, ctypes.byref(border), 4)
            user32.SetWindowPos(hwnd, 0, 0, 0, 0, 0, 0x0037)
            if h_big:
                user32.SendMessageW(hwnd, 0x0080, 1, h_big)
            if h_small:
                user32.SendMessageW(hwnd, 0x0080, 0, h_small)
        return len(hwnds)
    except Exception:
        return 0


def _quit_process_gracefully() -> None:
    """Close this game's desktop window(s) and terminate the local server cleanly."""
    if sys.platform == "win32":
        try:
            user32 = ctypes.windll.user32
            pid = os.getpid()
            enum_proc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

            def _cb(hwnd, _lparam):
                win_pid = wintypes.DWORD(0)
                user32.GetWindowThreadProcessId(hwnd, ctypes.byref(win_pid))
                if win_pid.value == pid and user32.IsWindowVisible(hwnd):
                    # WM_CLOSE = 0x0010
                    user32.PostMessageW(hwnd, 0x0010, 0, 0)
                return True

            user32.EnumWindows(enum_proc(_cb), 0)
        except Exception:
            pass
    time.sleep(0.35)
    os._exit(0)


def default_profile() -> dict:
    return {
        "version": 1,
        "duelistName": "WCT Challenger",
        "dp": 1500,
        "wins": 0,
        "losses": 0,
        "streak": 0,
        "tournamentsWon": 0,
        "tournamentBestRound": 0,
        "activeTournament": None,
        "unlockedTier": 2,
        "defeatedCpuIds": [],
        "solvedPuzzles": [],
        "sandboxUnlockAll": False,
        "initializedStarterTrunk": False,
        "activeDeckId": "starter_balanced",
        "ownedCards": {},
        "customDecks": {},
        "cardSkins": {},
        "glitchBossDeck": None,
        "settings": {
            "muted": False,
            "volume": 0.65,
            "sfxVolume": 0.65,
            "musicVolume": 0.45,
            "duelBgm": True,
            "chainMode": "AUTO",
            "aiSpeed": "normal",
            "ruleset": "AUTO",
            "banlist": "TCG",
            "includeUnreleased": True,
            "matchFormat": "bo1",
            "showZoneOutlines": True,
        },
    }


def load_profile() -> dict:
    with PROFILE_LOCK:
        if PROFILE_FILE.exists():
            try:
                data = json.loads(PROFILE_FILE.read_text(encoding="utf-8"))
                base = default_profile()
                base.update(data)
                if "settings" in data and isinstance(data["settings"], dict):
                    merged_settings = default_profile()["settings"]
                    merged_settings.update(data["settings"])
                    base["settings"] = merged_settings
                return base
            except Exception:
                pass
        prof = default_profile()
        save_profile_unlocked(prof)
        return prof


def save_profile_unlocked(prof: dict) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    tmp = PROFILE_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(prof, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(PROFILE_FILE)


def save_profile(prof: dict) -> dict:
    with PROFILE_LOCK:
        base = default_profile()
        base.update(prof)
        save_profile_unlocked(base)
        return base


def get_art_lock(key: str) -> threading.Lock:
    with ART_LOCKS_GUARD:
        if key not in ART_LOCKS:
            ART_LOCKS[key] = threading.Lock()
        return ART_LOCKS[key]


def _manga_focus_rays(cx: float, cy: float, inner_r: float, outer_r: float, count: int = 48) -> str:
    rays = []
    for i in range(count):
        ang = (2.0 * math.pi * i) / count + ((i % 3) - 1) * 0.012
        tip_r = inner_r + ((i * 29) % 42)
        half_w = 0.014 + ((i * 17) % 5) * 0.0045
        tx = cx + math.cos(ang) * tip_r
        ty = cy + math.sin(ang) * tip_r
        lx = cx + math.cos(ang - half_w) * outer_r
        ly = cy + math.sin(ang - half_w) * outer_r
        rx = cx + math.cos(ang + half_w) * outer_r
        ry = cy + math.sin(ang + half_w) * outer_r
        op = 0.28 + ((i * 19) % 7) * 0.09
        col = "#f8fafc" if (i % 2 == 0) else "#cbd5e1"
        rays.append(
            f'<polygon points="{tx:.1f},{ty:.1f} {lx:.1f},{ly:.1f} {rx:.1f},{ry:.1f}" fill="{col}" fill-opacity="{op:.2f}"/>'
        )
    return "\n    ".join(rays)


def build_unreleased_svg(card_id: int, kind: str = "crop") -> bytes:
    card = CARDS_BY_ID.get(card_id, {})
    name = (card.get("name") or "Unreleased Card").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    attr = (card.get("attribute") or card.get("frameType") or "UNRELEASED").upper()
    atk = card.get("atk")
    defn = card.get("def")
    stats = f"ATK {atk} / DEF {defn}" if atk is not None else attr

    if kind == "full":
        rays = _manga_focus_rays(210.0, 266.0, 82.0, 285.0, 48)
        svg = f"""<svg xmlns="http://www.w3.org/2000/svg" width="420" height="612" viewBox="0 0 420 612">
  <defs>
    <clipPath id="artClip"><rect x="34" y="96" width="352" height="340" rx="4"/></clipPath>
    <radialGradient id="focusVoid" cx="50%" cy="50%" r="55%">
      <stop offset="0%" stop-color="#050508" stop-opacity="0.96"/>
      <stop offset="55%" stop-color="#050508" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#020204" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="420" height="612" rx="14" fill="#0b0d14" stroke="#334155" stroke-width="10"/>
  <rect x="12" y="12" width="396" height="588" rx="8" fill="none" stroke="#64748b" stroke-width="1.5"/>
  <rect x="24" y="24" width="372" height="52" rx="5" fill="#111622" stroke="#475569" stroke-width="2"/>
  <text x="38" y="57" font-family="Segoe UI, sans-serif" font-size="21" font-weight="700" fill="#f8fafc">{name[:23]}</text>
  <rect x="336" y="34" width="48" height="32" rx="4" fill="#1e293b" stroke="#94a3b8" stroke-width="1.5"/>
  <text x="360" y="56" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="14" font-weight="800" fill="#f8fafc">PRE</text>
  <rect x="34" y="96" width="352" height="340" rx="4" fill="#040407" stroke="#475569" stroke-width="3"/>
  <g clip-path="url(#artClip)">
    <rect x="34" y="96" width="352" height="340" fill="#040407"/>
    {rays}
    <circle cx="210" cy="266" r="140" fill="url(#focusVoid)"/>
    <text x="210" y="335" text-anchor="middle" font-family="Impact, Arial Black, Segoe UI, sans-serif" font-size="195" font-weight="900" fill="#000000" stroke="#000000" stroke-width="14">?</text>
    <text x="210" y="335" text-anchor="middle" font-family="Impact, Arial Black, Segoe UI, sans-serif" font-size="195" font-weight="900" fill="#ffffff">?</text>
  </g>
  <rect x="24" y="452" width="372" height="136" rx="5" fill="#111622" stroke="#475569" stroke-width="2"/>
  <text x="210" y="508" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="22" font-weight="700" fill="#e2e8f0">{stats}</text>
  <text x="210" y="548" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="15" font-weight="700" letter-spacing="2" fill="#94a3b8">UNRELEASED CARD</text>
</svg>"""
        return svg.encode("utf-8")

    rays = _manga_focus_rays(200.0, 200.0, 88.0, 310.0, 48)
    svg = f"""<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
  <defs>
    <radialGradient id="focusVoid" cx="50%" cy="50%" r="55%">
      <stop offset="0%" stop-color="#040407" stop-opacity="0.96"/>
      <stop offset="55%" stop-color="#040407" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#020204" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="400" height="400" fill="#040407"/>
  {rays}
  <circle cx="200" cy="200" r="155" fill="url(#focusVoid)"/>
  <text x="200" y="278" text-anchor="middle" font-family="Impact, Arial Black, Segoe UI, sans-serif" font-size="220" font-weight="900" fill="#000000" stroke="#000000" stroke-width="16">?</text>
  <text x="200" y="278" text-anchor="middle" font-family="Impact, Arial Black, Segoe UI, sans-serif" font-size="220" font-weight="900" fill="#ffffff">?</text>
</svg>"""
    return svg.encode("utf-8")


def build_fallback_svg(card_id: int, kind: str = "crop") -> bytes:
    card = CARDS_BY_ID.get(card_id, {})
    name = (card.get("name") or "WCT 2006 Card").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    attr = (card.get("attribute") or card.get("frameType") or "MONSTER").upper()
    atk = card.get("atk")
    defn = card.get("def")
    stats = f"ATK {atk} / DEF {defn}" if atk is not None else attr
    if kind == "full":
        svg = f"""<svg xmlns="http://www.w3.org/2000/svg" width="420" height="612" viewBox="0 0 420 612">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#334155"/>
      <stop offset="100%" stop-color="#0f172a"/>
    </linearGradient>
  </defs>
  <rect width="420" height="612" rx="14" fill="url(#bg)" stroke="#c59334" stroke-width="10"/>
  <rect x="24" y="24" width="372" height="52" rx="6" fill="rgba(0,0,0,0.45)" stroke="#f5c451" stroke-width="2"/>
  <text x="40" y="58" font-family="Segoe UI, sans-serif" font-size="22" font-weight="700" fill="#f8fafc">{name[:24]}</text>
  <rect x="34" y="106" width="352" height="310" rx="6" fill="#070b17" stroke="#c59334" stroke-width="3"/>
  <polygon points="210,155 315,345 105,345" fill="none" stroke="#f5c451" stroke-width="5"/>
  <circle cx="210" cy="272" r="34" fill="none" stroke="#38bdf8" stroke-width="4"/>
  <rect x="24" y="438" width="372" height="146" rx="6" fill="rgba(0,0,0,0.5)" stroke="#c59334" stroke-width="2"/>
  <text x="210" y="505" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="22" font-weight="700" fill="#f5c451">{stats}</text>
  <text x="210" y="542" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="16" fill="#94a3b8">WCT 2006 TOKEN / CARD</text>
</svg>"""
        return svg.encode("utf-8")
    svg = f"""<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#172038"/>
      <stop offset="100%" stop-color="#0a0e1a"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="45%" r="50%">
      <stop offset="0%" stop-color="#f5c451" stop-opacity="0.32"/>
      <stop offset="100%" stop-color="#f5c451" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="400" height="400" fill="url(#bg)"/>
  <circle cx="200" cy="180" r="145" fill="url(#glow)"/>
  <polygon points="200,55 315,255 85,255" fill="none" stroke="#f5c451" stroke-width="5" opacity="0.85"/>
  <circle cx="200" cy="182" r="36" fill="none" stroke="#f5c451" stroke-width="4" opacity="0.9"/>
  <text x="200" y="315" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="22" font-weight="700" fill="#f8fafc">{name[:26]}</text>
  <text x="200" y="348" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="16" fill="#f5c451">{stats}</text>
</svg>"""
    return svg.encode("utf-8")


def build_cropped_from_full_svg(full_jpeg: bytes, is_pendulum: bool = False) -> bytes:
    b64 = base64.b64encode(full_jpeg).decode("ascii")
    vx, vy, vw, vh = (144, 212, 524, 524) if is_pendulum else (96, 215, 621, 621)
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="{vx} {vy} {vw} {vh}">'
        f'<image href="data:image/jpeg;base64,{b64}" x="0" y="0" width="813" height="1185" preserveAspectRatio="none"/>'
        f"</svg>"
    )
    return svg.encode("utf-8")


def _crop_fallback_from_full(card_id: int, fetch_id: int, card_meta: dict | None) -> bytes | None:
    if fetch_id <= 0:
        return None
    full_bytes: bytes | None = None
    for folder in (CACHE_FULL_DIR, BUNDLE_FULL_DIR):
        p = folder / f"{fetch_id}.jpg"
        if p.is_file() and p.stat().st_size > 500:
            data = p.read_bytes()
            if data.startswith(b"\xff\xd8"):
                full_bytes = data
                break
    if full_bytes is None and fetch_id >= 100000000 and ART_RETRY_AFTER.get(("full", fetch_id), 0) <= time.monotonic():
        data, mime = fetch_or_get_art("full", card_id)
        if mime == "image/jpeg" and data.startswith(b"\xff\xd8"):
            full_bytes = data
    if full_bytes is None:
        return None
    is_pend = bool(card_meta and (card_meta.get("isPendulum") or card_meta.get("frameType") == "pendulum"))
    return build_cropped_from_full_svg(full_bytes, is_pendulum=is_pend)


def is_synthetic_rom_id(card_id: int) -> bool:
    if card_id <= 0:
        return True
    if card_id in VALID_ART_IDS:
        return False
    return (
        (90000000 <= card_id < 90005000)
        or (91000000 <= card_id < 91005000)
        or (92000000 <= card_id < 92005000)
    )


def fetch_or_get_art(kind: str, card_id: int) -> tuple[bytes, str]:
    card_meta = CARDS_BY_ID.get(card_id)
    fetch_id = artwork_id(card_meta) if card_meta else card_id
    is_unreleased = bool(card_meta and card_meta.get("isUnreleased")) or (fetch_id >= 100000000)

    cache_dir = CACHE_CROP_DIR if kind == "crop" else CACHE_FULL_DIR
    bundled_dir = BUNDLE_CROP_DIR if kind == "crop" else BUNDLE_FULL_DIR

    if fetch_id > 0:
        cache_dir.mkdir(parents=True, exist_ok=True)
        cache_file = cache_dir / f"{fetch_id}.jpg"
        if cache_file.exists() and cache_file.stat().st_size > 500:
            return cache_file.read_bytes(), "image/jpeg"

        bundled_file = bundled_dir / f"{fetch_id}.jpg"
        if bundled_file.exists() and bundled_file.stat().st_size > 500:
            return bundled_file.read_bytes(), "image/jpeg"

    if is_synthetic_rom_id(fetch_id):
        return build_fallback_svg(card_id, kind), "image/svg+xml"

    cache_file = cache_dir / f"{fetch_id}.jpg"
    lock = get_art_lock(f"{kind}:{fetch_id}")
    with lock:
        if cache_file.exists() and cache_file.stat().st_size > 500:
            return cache_file.read_bytes(), "image/jpeg"
        # Preserve local art if an official image is not available yet.
        original = int(card_meta.get("artId") or card_id) if card_meta else card_id
        if original != fetch_id:
            for folder in (cache_dir, bundled_dir):
                local = folder / f"{original}.jpg"
                if local.is_file() and local.stat().st_size > 500:
                    return local.read_bytes(), "image/jpeg"
        retry_key = (kind, fetch_id)
        if ART_RETRY_AFTER.get(retry_key, 0) > time.monotonic():
            if kind == "crop":
                cropped_svg = _crop_fallback_from_full(card_id, fetch_id, card_meta)
                if cropped_svg is not None:
                    return cropped_svg, "image/svg+xml"
            return (build_unreleased_svg(card_id, kind) if is_unreleased else build_fallback_svg(card_id, kind)), "image/svg+xml"
        url = ART_URLS[kind].format(id=fetch_id)
        for attempt in range(2):
            with FETCH_SEMAPHORE:
                req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
                try:
                    with urllib.request.urlopen(req, timeout=12) as resp:
                        data = resp.read()
                    if len(data) > 500 and data.startswith(b"\xff\xd8"):
                        ART_RETRY_AFTER.pop(retry_key, None)
                        tmp = cache_dir / f".tmp_{fetch_id}.jpg"
                        tmp.write_bytes(data)
                        tmp.replace(cache_file)
                        return data, "image/jpeg"
                except urllib.error.HTTPError as exc:
                    if exc.code == 404:
                        break
                except Exception:
                    pass
                time.sleep(0.06)
            time.sleep(0.35)
        ART_RETRY_AFTER[retry_key] = time.monotonic() + 900

    if kind == "crop":
        cropped_svg = _crop_fallback_from_full(card_id, fetch_id, card_meta)
        if cropped_svg is not None:
            return cropped_svg, "image/svg+xml"
    return (build_unreleased_svg(card_id, kind) if is_unreleased else build_fallback_svg(card_id, kind)), "image/svg+xml"


def _prefetch_releases() -> None:
    # One low-priority stream for newly mapped cards. Crops load on first display.
    if not PREFETCH_LOCK.acquire(blocking=False):
        return
    try:
        for card in CARDS_DATA:
            if SERVER_STOPPING.is_set():
                break
            if not (card.get("importCode") or card.get("isUnreleased")):
                continue
            aid = artwork_id(card)
            if not 0 < aid < 100_000_000:
                continue
            if any((folder / f"{aid}.jpg").is_file() for folder in (CACHE_FULL_DIR, BUNDLE_FULL_DIR)):
                continue
            try:
                fetch_or_get_art("full", card["id"])
            except OSError:
                pass
            time.sleep(0.35)
    finally:
        PREFETCH_LOCK.release()


def _reload_after_update() -> None:
    reload_all_databases()
    if not SERVER_STOPPING.is_set():
        threading.Thread(target=_prefetch_releases, daemon=True).start()


class WCTHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args) -> None:
        # Suppress noisy static file logs; only log errors if needed
        pass

    def _send_bytes(self, status: int, body: bytes, content_type: str, cache_control: str = "no-cache", allow_gzip: bool = False) -> None:
        use_gzip = allow_gzip and len(body) >= 2048 and "gzip" in (self.headers.get("Accept-Encoding") or "").lower()
        payload = gzip.compress(body, compresslevel=1) if use_gzip else body
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", cache_control)
        if use_gzip:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        self.end_headers()
        self.wfile.write(payload)

    def _send_json(self, status: int, payload: object, cache_control: str = "no-store") -> None:
        body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self._send_bytes(status, body, "application/json; charset=utf-8", cache_control, allow_gzip=True)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/api/health":
            self._send_json(200, {"ok": True, "cards": len(CARDS_DATA), "packs": len(PACKS_DATA)})
            return

        if path == "/api/bootstrap":
            prof = load_profile()
            prof_json = json.dumps(prof, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            with OCG_LOCK:
                body = BOOTSTRAP_STATIC_PREFIX + prof_json + b"}"
            self._send_bytes(200, body, "application/json; charset=utf-8", "no-store", allow_gzip=True)
            return

        if path == "/api/banlist":
            self._send_json(200, BANLIST_DATA)
            return

        if path == "/api/update/job":
            self._send_json(200, UPDATER.get_job_snapshot())
            return

        if path == "/api/update/status":
            self._send_json(200, UPDATER.get_status(CARDS_DATA, CACHE_FULL_DIR, BUNDLE_FULL_DIR, DATA_DIR))
            return

        if path == "/api/profile":
            self._send_json(200, load_profile())
            return

        if path == "/api/bgm/list":
            tracks = {}
            bgm_dir = PUBLIC_DIR / "assets" / "bgm"
            if bgm_dir.is_dir():
                for ext in (".ogg", ".mp3", ".wav", ".m4a", ".flac"):
                    for f in sorted(bgm_dir.glob(f"*{ext}")):
                        if f.is_file() and f.stem not in tracks:
                            tracks[f.stem] = f"/assets/bgm/{f.name}"
            legacy_duel = PUBLIC_DIR / "assets" / "audio" / "duel.mp3"
            if legacy_duel.is_file():
                tracks.setdefault("_legacy_duel", "/assets/audio/duel.mp3")
            self._send_json(200, {"tracks": tracks})
            return

        if path in ("/api/ocg/cards", "/api/ocg/scripts", "/api/ocg/strings"):
            tail = path.rsplit("/", 1)[-1]
            fname = "ocg_cards_full.json" if (tail == "cards" and _resolve_data_file("ocg_cards_full.json").is_file()) else f"ocg_{tail}.json"
            src = _resolve_data_file(fname)
            if not src.is_file():
                self._send_json(404, {"error": f"{fname} not found"})
                return
            cc = "no-cache" if tail == "cards" else "public, max-age=86400"
            self._send_bytes(200, src.read_bytes(), "application/json; charset=utf-8", cc, allow_gzip=True)
            return

        m_art = re.match(r"^/api/art/(crop|full)/(\d+)$", path)
        if m_art:
            kind = m_art.group(1)
            cid = int(m_art.group(2))
            data, ctype = fetch_or_get_art(kind, cid)
            cc = "public, max-age=604800" if ctype == "image/jpeg" else "no-store"
            self._send_bytes(200, data, ctype, cc)
            return

        # Static file serving
        rel = "index.html" if path == "/" else path.lstrip("/")
        target = (PUBLIC_DIR / rel).resolve()
        if not str(target).startswith(str(PUBLIC_DIR.resolve())) or not target.is_file():
            self._send_json(404, {"error": "Not found"})
            return

        ext = target.suffix.lower()
        ctype = MIME_MAP.get(ext) or mimetypes.guess_type(str(target))[0] or "application/octet-stream"
        range_hdr = self.headers.get("Range")
        st = target.stat()
        total = st.st_size
        etag = f'"{st.st_mtime_ns:x}-{total:x}"'
        is_media = ctype.startswith(("audio/", "video/"))
        if is_media:
            cc = "public, max-age=3600, must-revalidate"
        elif ext in (".wasm", ".woff2"):
            cc = "public, max-age=86400, must-revalidate"
        elif rel.startswith("assets/") and ext in (".png", ".jpg", ".jpeg", ".webp", ".svg", ".ico"):
            cc = "public, max-age=3600, must-revalidate"
        else:
            cc = "no-cache"
        if not range_hdr and self.headers.get("If-None-Match") == etag:
            self.send_response(304)
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", cc)
            self.end_headers()
            return
        if is_media:
            if range_hdr:
                m_rng = re.match(r"bytes=(\d*)-(\d*)", range_hdr.strip())
                if m_rng:
                    start = int(m_rng.group(1)) if m_rng.group(1) else 0
                    end = int(m_rng.group(2)) if m_rng.group(2) else total - 1
                    start = max(0, min(start, max(0, total - 1)))
                    end = max(start, min(end, max(0, total - 1)))
                    length = end - start + 1
                    with target.open("rb") as fh:
                        fh.seek(start)
                        chunk = fh.read(length)
                    self.send_response(206)
                    self.send_header("Content-Type", ctype)
                    self.send_header("Accept-Ranges", "bytes")
                    self.send_header("Content-Range", f"bytes {start}-{end}/{total}")
                    self.send_header("Content-Length", str(len(chunk)))
                    self.send_header("ETag", etag)
                    self.send_header("Cache-Control", cc)
                    self.end_headers()
                    self.wfile.write(chunk)
                    return
            data = target.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", cc)
            self.end_headers()
            self.wfile.write(data)
            return
        data = target.read_bytes()
        use_gzip = ext in (".js", ".mjs", ".css", ".html", ".json", ".svg") and len(data) >= 2048 and "gzip" in (self.headers.get("Accept-Encoding") or "").lower()
        payload = gzip.compress(data, compresslevel=1) if use_gzip else data
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("ETag", etag)
        self.send_header("Cache-Control", cc)
        if use_gzip:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        self.end_headers()
        self.wfile.write(payload)

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/api/app/quit":
            self._send_json(200, {"ok": True})
            threading.Thread(target=_quit_process_gracefully, daemon=True).start()
            return

        if parsed.path == "/api/window/fullscreen-frame":
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            try:
                body = json.loads(raw.decode("utf-8"))
                is_fs = bool(body.get("fullscreen", True))
                updated = _apply_process_fullscreen_frame(is_fs)
                self._send_json(200, {"ok": True, "updated": updated})
            except Exception as exc:
                self._send_json(200, {"ok": False, "error": str(exc)})
            return

        if parsed.path == "/api/ocg/duel-bundle":
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            try:
                body = json.loads(raw.decode("utf-8"))
                codes = body.get("codes") or []
                bundle = build_duel_bundle(codes)
                self._send_json(200, bundle)
            except Exception as exc:
                self._send_json(400, {"error": str(exc)})
            return

        if parsed.path == "/api/profile":
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            try:
                incoming = json.loads(raw.decode("utf-8"))
                if not isinstance(incoming, dict):
                    raise ValueError("Profile payload must be object")
                saved = save_profile(incoming)
                self._send_json(200, saved)
            except Exception as exc:
                self._send_json(400, {"error": str(exc)})
            return

        if parsed.path == "/api/update/check":
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            try:
                body = json.loads(raw.decode("utf-8"))
                include_unreleased = bool(body.get("includeUnreleased", True))
                res = UPDATER.check_updates(DATA_DIR, CARDS_DATA, include_unreleased=include_unreleased)
                self._send_json(200, res)
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return

        if parsed.path in ("/api/update/apply", "/api/update/auto"):
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            try:
                body = json.loads(raw.decode("utf-8"))
                include_unreleased = bool(body.get("includeUnreleased", True))
                res = UPDATER.start_apply_update(
                    DATA_DIR, include_unreleased, _reload_after_update, before_swap_cb=_prepare_publish,
                    automatic=parsed.path == "/api/update/auto", publish_lock=OCG_LOCK,
                )
                if res.get("skipped"):
                    threading.Thread(target=_prefetch_releases, daemon=True).start()
                self._send_json(200, res)
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return

        if parsed.path == "/api/art/download-all":
            try:
                res = UPDATER.start_art_download(CARDS_DATA, CACHE_FULL_DIR, BUNDLE_FULL_DIR)
                self._send_json(200, res)
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return

        if parsed.path == "/api/art/cancel":
            self._send_json(200, {"ok": True, "job": UPDATER.cancel_job()})
            return

        self._send_json(404, {"error": "Not found"})


def _resolve_data_file(fname: str) -> Path:
    p = DATA_DIR / fname
    return p if p.exists() else (BUNDLE_DATA_DIR / fname)


def _ensure_ocg_full_loaded() -> None:
    global OCG_CARDS_FULL, OCG_ROM_TO_CODE, OCG_TOKEN_CODES, OCG_SCRIPTS_ZIP, OCG_SCRIPTS_ZIP_PATH, OCG_SCRIPTS_ZIP_NAMES, OCG_FRAMEWORK_SCRIPTS
    with OCG_LOCK:
        if OCG_CARDS_FULL is None:
            cards_p = _resolve_data_file("ocg_cards_full.json")
            if not cards_p.exists():
                cards_p = _resolve_data_file("ocg_cards.json")
            if cards_p.exists():
                raw = json.loads(cards_p.read_text(encoding="utf-8"))
                OCG_CARDS_FULL = raw.get("cards", {})
                OCG_ROM_TO_CODE = raw.get("romIdToOcgCode", {})
                OCG_TOKEN_CODES = [
                    int(k) for k, v in OCG_CARDS_FULL.items()
                    if (int(v.get("type") or 0) & 0x4000) != 0
                ]
            else:
                OCG_CARDS_FULL = {}

        if OCG_SCRIPTS_ZIP_PATH is None:
            zpath = _resolve_data_file("ocg_scripts.zip")
            if zpath.exists():
                with zipfile.ZipFile(zpath, "r") as zf:
                    OCG_SCRIPTS_ZIP_NAMES = set(zf.namelist())
                    OCG_FRAMEWORK_SCRIPTS = {
                        name: zf.read(name).decode("utf-8", errors="ignore")
                        for name in OCG_SCRIPTS_ZIP_NAMES
                        if not re.match(r"^c\d+\.lua$", name)
                    }
                OCG_SCRIPTS_ZIP_PATH = zpath


def build_duel_bundle(requested_ids: list) -> dict:
    with OCG_LOCK:
        return _build_duel_bundle_locked(requested_ids)


def _build_duel_bundle_locked(requested_ids: list) -> dict:
    with OCG_LOCK:
        static_payload = {
            "cards": CARDS_DATA,
            "packs": PACKS_DATA,
            "banlist": BANLIST_DATA,
            "updateMeta": UPDATE_META,
            "passcodeAliases": PASSCODE_ALIASES,
        }
        raw_static = json.dumps(static_payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        BOOTSTRAP_STATIC_PREFIX = raw_static[:-1] + b',"profile":'

    _ensure_ocg_full_loaded()
    cards_out = {}
    scripts_out = dict(OCG_FRAMEWORK_SCRIPTS)
    rom_map_out = {}

    queue = list(OCG_TOKEN_CODES)
    for raw_id in requested_ids:
        try:
            rid = int(raw_id)
        except (TypeError, ValueError):
            continue
        rid_str = str(rid)
        if rid_str in OCG_ROM_TO_CODE:
            mapped = int(OCG_ROM_TO_CODE[rid_str])
            rom_map_out[rid_str] = mapped
            queue.append(mapped)
        queue.append(rid)

    visited = set()
    with OCG_LOCK:
        zpath = OCG_SCRIPTS_ZIP_PATH or _resolve_data_file("ocg_scripts.zip")
        zf = zipfile.ZipFile(zpath, "r") if zpath.exists() else None
        try:
            while queue:
                code = int(queue.pop())
                if code <= 0 or code in visited:
                    continue
                visited.add(code)
                cstr = str(code)
                c_entry = OCG_CARDS_FULL.get(cstr)
                if c_entry:
                    cards_out[cstr] = c_entry
                    alias = int(c_entry.get("alias") or 0)
                    if alias > 0 and alias not in visited:
                        queue.append(alias)

                sname = f"c{code}.lua"
                if zf is not None and sname in OCG_SCRIPTS_ZIP_NAMES:
                    lua_txt = zf.read(sname).decode("utf-8", errors="ignore")
                    scripts_out[sname] = lua_txt
                    for m in REF_CODE_RE.finditer(lua_txt):
                        ref = int(m.group(1))
                        if ref not in visited and (str(ref) in OCG_CARDS_FULL or f"c{ref}.lua" in OCG_SCRIPTS_ZIP_NAMES):
                            queue.append(ref)
                    for m in LOAD_CARD_SCRIPT_RE.finditer(lua_txt):
                        ref = int(m.group(1))
                        if ref not in visited and (str(ref) in OCG_CARDS_FULL or f"c{ref}.lua" in OCG_SCRIPTS_ZIP_NAMES):
                            queue.append(ref)
                    for off in range(1, 6):
                        cand = code + off
                        cand_entry = OCG_CARDS_FULL.get(str(cand))
                        if cand not in visited and cand_entry and (int(cand_entry.get("type") or 0) & 0x4000) != 0:
                            queue.append(cand)
        finally:
            if zf is not None:
                zf.close()

    return {
        "ocgCards": {
            "cards": cards_out,
            "romIdToOcgCode": rom_map_out,
        },
        "ocgScripts": scripts_out,
    }


def close_ocg_handles() -> None:
    global OCG_SCRIPTS_ZIP, OCG_SCRIPTS_ZIP_PATH
    with OCG_LOCK:
        if OCG_SCRIPTS_ZIP is not None:
            try:
                OCG_SCRIPTS_ZIP.close()
            except Exception:
                pass
            OCG_SCRIPTS_ZIP = None
        OCG_SCRIPTS_ZIP_PATH = None


def reload_all_databases() -> None:
    global OCG_CARDS_FULL, OCG_ROM_TO_CODE, OCG_TOKEN_CODES, OCG_SCRIPTS_ZIP, OCG_SCRIPTS_ZIP_PATH, OCG_SCRIPTS_ZIP_NAMES, OCG_FRAMEWORK_SCRIPTS
    with OCG_LOCK:
        if OCG_SCRIPTS_ZIP is not None:
            try:
                OCG_SCRIPTS_ZIP.close()
            except Exception:
                pass
        OCG_CARDS_FULL = None
        OCG_ROM_TO_CODE = {}
        OCG_TOKEN_CODES = []
        OCG_SCRIPTS_ZIP = None
        OCG_SCRIPTS_ZIP_PATH = None
        OCG_SCRIPTS_ZIP_NAMES = set()
        OCG_FRAMEWORK_SCRIPTS = {}
    load_databases()


def load_databases() -> None:
    global CARDS_DATA, PACKS_DATA, CARDS_BY_ID, VALID_ART_IDS, BANLIST_DATA, UPDATE_META, PASSCODE_ALIASES, BOOTSTRAP_STATIC_PREFIX
    cards_src = _resolve_data_file("all_cards.json")
    if not cards_src.exists():
        cards_src = _resolve_data_file("wct2006_cards.json")
    packs_src = _resolve_data_file("all_packs.json")
    if not packs_src.exists():
        packs_src = _resolve_data_file("wct2006_packs.json")
    if cards_src.exists():
        CARDS_DATA = json.loads(cards_src.read_text(encoding="utf-8"))
        CARDS_BY_ID = {c["id"]: c for c in CARDS_DATA}
        VALID_ART_IDS = {int(c["artId"]) for c in CARDS_DATA if (c.get("artId") or 0) > 0}
    if packs_src.exists():
        PACKS_DATA = json.loads(packs_src.read_text(encoding="utf-8"))

    ban_src = _resolve_data_file("banlist.json")
    if ban_src.is_file():
        try:
            BANLIST_DATA = json.loads(ban_src.read_text(encoding="utf-8"))
        except Exception:
            BANLIST_DATA = {"updatedAt": None, "lists": {}}
    else:
        BANLIST_DATA = {"updatedAt": None, "lists": {}}

    meta_src = _resolve_data_file("update_meta.json")
    if meta_src.is_file():
        try:
            UPDATE_META = json.loads(meta_src.read_text(encoding="utf-8"))
        except Exception:
            UPDATE_META = {}
    else:
        UPDATE_META = {}

    aliases_src = _resolve_data_file("passcode_aliases.json")
    if aliases_src.is_file():
        try:
            raw_aliases = json.loads(aliases_src.read_text(encoding="utf-8"))
            PASSCODE_ALIASES = raw_aliases if isinstance(raw_aliases, dict) else {}
        except Exception:
            PASSCODE_ALIASES = {}
    else:
        PASSCODE_ALIASES = {}

    with OCG_LOCK:
        static_payload = {
            "cards": CARDS_DATA,
            "packs": PACKS_DATA,
            "banlist": BANLIST_DATA,
            "updateMeta": UPDATE_META,
            "passcodeAliases": PASSCODE_ALIASES,
        }
        raw_static = json.dumps(static_payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        BOOTSTRAP_STATIC_PREFIX = raw_static[:-1] + b',"profile":'

    _ensure_ocg_full_loaded()


def start_background_server(host: str = HOST, port: int = 0) -> tuple[ThreadingHTTPServer, int]:
    load_databases()
    CACHE_CROP_DIR.mkdir(parents=True, exist_ok=True)
    CACHE_FULL_DIR.mkdir(parents=True, exist_ok=True)
    load_profile()

    SERVER_STOPPING.clear()
    server = GameServer((host, port), WCTHandler)
    actual_port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, actual_port


def main() -> None:
    load_databases()
    CACHE_CROP_DIR.mkdir(parents=True, exist_ok=True)
    CACHE_FULL_DIR.mkdir(parents=True, exist_ok=True)
    load_profile()

    server = GameServer((HOST, PORT), WCTHandler)
    print(f"Yu-Gi-Oh! WCT 2006 HD server running at http://{HOST}:{PORT}/ ({len(CARDS_DATA)} cards, {len(PACKS_DATA)} packs)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
