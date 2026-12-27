#!/usr/bin/env python3
"""
Tests Windows-safe file replacement (_safe_replace_file) against transient locks
and verifies server.py holds zero persistent handles on data/ocg_scripts.zip.
"""

from __future__ import annotations

import ctypes
import os
import sys
import tempfile
import threading
import time
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

import server  # noqa: E402
from updater import _safe_replace_file, _safe_write_bytes  # noqa: E402

GENERIC_READ = 0x80000000
FILE_SHARE_READ = 0x00000001
OPEN_EXISTING = 3
FILE_ATTRIBUTE_NORMAL = 0x80
INVALID_HANDLE_VALUE = ctypes.c_void_p(-1).value


def open_defender_like_handle(path: Path):
    """Opens path for read with FILE_SHARE_READ only (no FILE_SHARE_DELETE), mimicking AV scan."""
    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    k32.CreateFileW.restype = ctypes.c_void_p
    handle = k32.CreateFileW(
        str(path),
        GENERIC_READ,
        FILE_SHARE_READ,
        None,
        OPEN_EXISTING,
        FILE_ATTRIBUTE_NORMAL,
        None,
    )
    if handle == INVALID_HANDLE_VALUE:
        raise OSError(f"CreateFileW failed: err={ctypes.get_last_error()}")
    return k32, handle


def main() -> int:
    with tempfile.TemporaryDirectory() as td:
        tmp_dir = Path(td)

        # 1. Transient target lock released after 350ms -> _safe_replace_file retries and succeeds
        dst1 = tmp_dir / "target1.zip"
        src1 = tmp_dir / "target1.zip.tmp"
        dst1.write_bytes(b"old-content-1")
        src1.write_bytes(b"new-content-1")

        k32, h1 = open_defender_like_handle(dst1)

        def release_later():
            time.sleep(0.35)
            k32.CloseHandle(ctypes.c_void_p(h1))

        t = threading.Thread(target=release_later, daemon=True)
        t.start()
        _safe_replace_file(src1, dst1, retries=20, base_delay=0.05)
        t.join(timeout=2)
        assert dst1.read_bytes() == b"new-content-1", "dst1 must contain updated bytes"
        assert not src1.exists(), "src1 should be moved away after retry"
        print("[PASS] 1. Transient Windows target lock recovered via retry")

        # 2. Source .tmp held open without FILE_SHARE_DELETE (Windows Defender scan) -> fallback copy succeeds
        dst2 = tmp_dir / "target2.zip"
        src2 = tmp_dir / "target2.zip.tmp"
        dst2.write_bytes(b"old-content-2")
        src2.write_bytes(b"new-content-2-av-scan")

        k32_2, h2 = open_defender_like_handle(src2)
        try:
            _safe_replace_file(src2, dst2, retries=3, base_delay=0.03)
        finally:
            k32_2.CloseHandle(ctypes.c_void_p(h2))
        assert dst2.read_bytes() == b"new-content-2-av-scan", "dst2 must contain copied bytes"
        print("[PASS] 2. Source AV-style read lock (no FILE_SHARE_DELETE) recovered via copy fallback")

        # 3. _safe_write_bytes direct in-place write recovers from transient target lock
        dst3 = tmp_dir / "in_memory_target.zip"
        dst3.write_bytes(b"old-zip")
        k32_3, h3 = open_defender_like_handle(dst3)

        def release_dst3():
            time.sleep(0.25)
            k32_3.CloseHandle(ctypes.c_void_p(h3))

        t3 = threading.Thread(target=release_dst3, daemon=True)
        t3.start()
        _safe_write_bytes(dst3, b"new-in-memory-zip", retries=20, base_delay=0.05)
        t3.join(timeout=2)
        assert dst3.read_bytes() == b"new-in-memory-zip", "dst3 must contain in-memory payload"
        print("[PASS] 3. _safe_write_bytes recovered from transient Windows lock with zero .tmp file")

    # 4. server.py must hold zero persistent ZipFile handle on data/ocg_scripts.zip
    server.load_databases()
    bundle = server.build_duel_bundle([89631139, 46986414])
    assert bundle["ocgCards"]["cards"], "Expected cards in duel bundle"
    assert bundle["ocgScripts"], "Expected scripts in duel bundle"
    assert server.OCG_SCRIPTS_ZIP is None, "server.OCG_SCRIPTS_ZIP must remain None (no persistent handle)"
    zpath = server.DATA_DIR / "ocg_scripts.zip"
    os.replace(zpath, zpath)
    with open(zpath, "r+b"):
        pass
    print("[PASS] 4. server.py holds 0 persistent handles on data/ocg_scripts.zip after load & bundle build")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
