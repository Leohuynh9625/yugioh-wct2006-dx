#!/usr/bin/env python3
"""
Standalone Native Windows Desktop Entrypoint for Yu-Gi-Oh! Ultimate Masters: WCT 2006 DX.
Embeds the local HTTP/art-cache server in-process and renders the game inside a native
Windows Edge WebView2 application window (zero browser tabs or external terminal).

When frozen with PyInstaller, external updater.py / server.py sitting next to the .exe
override the bundled copies so backend fixes apply live without rebuilding the .exe.
"""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

import webview
import updater as _bundled_updater  # noqa: F401 - ensure PyInstaller freezes updater
import server as _bundled_server  # noqa: F401 - ensure PyInstaller freezes server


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

    def toggle_fullscreen(self) -> bool:
        if self._window is not None:
            self._window.toggle_fullscreen()
            return True
        return False


def main() -> None:
    start_bg_server = _resolve_start_background_server()
    http_server, port = start_bg_server("127.0.0.1", 0)
    api = DesktopApi()
    window = webview.create_window(
        title="Yu-Gi-Oh! Ultimate Masters: WCT 2006 DX",
        url=f"http://127.0.0.1:{port}/",
        width=1600,
        height=940,
        min_size=(1120, 720),
        background_color="#060913",
        js_api=api,
        text_select=False,
    )
    api.attach(window)
    try:
        webview.start(gui="edgechromium")
    finally:
        http_server.shutdown()
        http_server.server_close()


if __name__ == "__main__":
    main()
