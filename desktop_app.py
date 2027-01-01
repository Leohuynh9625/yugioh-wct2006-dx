#!/usr/bin/env python3
"""
Standalone Native Windows Desktop Entrypoint for Yu-Gi-Oh! Ultimate Masters: WCT 2006 DX.
Embeds the local HTTP/art-cache server in-process and renders the game inside a native
Windows Edge WebView2 application window (zero browser tabs or external terminal).

When frozen with PyInstaller, external updater.py / server.py sitting next to the .exe
override the bundled copies so backend fixes apply live without rebuilding the .exe.
"""

from __future__ import annotations

import ctypes
from ctypes import wintypes
import importlib.util
import sys
from pathlib import Path

import webview
import updater as _bundled_updater  # noqa: F401 - ensure PyInstaller freezes updater
import server as _bundled_server  # noqa: F401 - ensure PyInstaller freezes server


class _DwmMargins(ctypes.Structure):
    _fields_ = [
        ("cxLeftWidth", ctypes.c_int),
        ("cxRightWidth", ctypes.c_int),
        ("cyTopHeight", ctypes.c_int),
        ("cyBottomHeight", ctypes.c_int),
    ]


def _sync_dwm_border(hwnd: int, is_fullscreen: bool) -> None:
    """Clear pywebview's 1px DWM glass margin & white border stroke in fullscreen on Windows."""
    if sys.platform != "win32" or not hwnd:
        return
    try:
        dwm = ctypes.windll.dwmapi
        margins = _DwmMargins(0, 0, 0, 0)
        dwm.DwmExtendFrameIntoClientArea(wintypes.HWND(hwnd), ctypes.byref(margins))
        # DWMWA_NCRENDERING_POLICY = 2 (1 = DISABLED, 2 = ENABLED)
        ncrp = ctypes.c_int(1 if is_fullscreen else 2)
        dwm.DwmSetWindowAttribute(wintypes.HWND(hwnd), 2, ctypes.byref(ncrp), 4)
        # DWMWA_WINDOW_CORNER_PREFERENCE = 33 (1 = DONOTROUND, 0 = DEFAULT)
        corner = ctypes.c_int(1 if is_fullscreen else 0)
        dwm.DwmSetWindowAttribute(wintypes.HWND(hwnd), 33, ctypes.byref(corner), 4)
        # DWMWA_BORDER_COLOR = 34 (0xFFFFFFFE = NONE, 0xFFFFFFFF = DEFAULT)
        border = ctypes.c_uint(0xFFFFFFFE if is_fullscreen else 0xFFFFFFFF)
        dwm.DwmSetWindowAttribute(wintypes.HWND(hwnd), 34, ctypes.byref(border), 4)
        # SWP_NOMOVE|SWP_NOSIZE|SWP_NOZORDER|SWP_NOACTIVATE|SWP_FRAMECHANGED = 0x37
        ctypes.windll.user32.SetWindowPos(wintypes.HWND(hwnd), 0, 0, 0, 0, 0, 0x0037)
    except Exception:
        pass


def _load_external_module(mod_name: str, file_path: Path):
    spec = importlib.util.spec_from_file_location(mod_name, str(file_path))
    if spec is None or spec.loader is None:
        return None
    mod = importlib.util.module_from_spec(spec)
    sys.modules[mod_name] = mod
    spec.loader.exec_module(mod)
    return mod


def _resolve_start_background_server():
    if getattr(sys, "frozen", False):
        app_dir = Path(sys.executable).resolve().parent
        ext_updater = app_dir / "updater.py"
        ext_server = app_dir / "server.py"
        if ext_server.is_file():
            try:
                if ext_updater.is_file():
                    _load_external_module("updater", ext_updater)
                ext_srv_mod = _load_external_module("server", ext_server)
                if ext_srv_mod is not None and hasattr(ext_srv_mod, "start_background_server"):
                    return ext_srv_mod.start_background_server
            except Exception:
                # Fall back cleanly to bundled modules if an external edit is broken
                sys.modules["updater"] = _bundled_updater
                sys.modules["server"] = _bundled_server
    return _bundled_server.start_background_server


class DesktopApi:
    def __init__(self) -> None:
        self._window = None

    def attach(self, window) -> None:
        self._window = window

    def sync_border(self) -> None:
        try:
            native = getattr(self._window, "native", None)
            if native is not None:
                hwnd = native.Handle.ToInt32()
                _sync_dwm_border(hwnd, bool(getattr(native, "is_fullscreen", False)))
        except Exception:
            pass

    def toggle_fullscreen(self) -> bool:
        if self._window is not None:
            self._window.toggle_fullscreen()
            self.sync_border()
            return True
        return False

    def close_app(self) -> bool:
        if self._window is not None:
            self._window.destroy()
            return True
        return False


def main() -> None:
    start_bg_server = _resolve_start_background_server()
    http_server, port = start_bg_server("127.0.0.1", 0)
    api = DesktopApi()
    window = webview.create_window(
        title="Ultimate Masters Fanmade",
        url=f"http://127.0.0.1:{port}/",
        width=1600,
        height=940,
        min_size=(1120, 720),
        fullscreen=True,
        shadow=False,
        background_color="#060913",
        js_api=api,
        text_select=False,
    )
    api.attach(window)
    window.events.shown += api.sync_border
    base_dir = Path(sys.executable).resolve().parent if getattr(sys, "frozen", False) else Path(__file__).resolve().parent
    icon_file = base_dir / "assets" / "wct2006_hd.ico"
    try:
        webview.start(gui="edgechromium", icon=str(icon_file) if icon_file.is_file() else None)
    finally:
        http_server.shutdown()
        http_server.server_close()


if __name__ == "__main__":
    main()
