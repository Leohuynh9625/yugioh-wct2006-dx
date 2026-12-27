#!/usr/bin/env python3
"""
Batch-generates the 11 dynamic BGM tracks for Yu-Gi-Oh! WCT 2006 HD
using the local ACE-Step 1.5 REST API (default: http://127.0.0.1:8001).

Zero third-party dependencies (stdlib only).
Outputs directly to: public/assets/bgm/<track_id>.mp3
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
BGM_DIR = ROOT_DIR / "public" / "assets" / "bgm"
DEFAULT_API = "http://127.0.0.1:8001"
DEFAULT_ACESTEP_DIR = Path(r"E:\ACE-Step-1.5")

TRACKS = [
    {
        "id": "mr1_battle",
        "group": "base3",
        "task_type": "text2music",
        "src": None,
        "strength": 1.0,
        "bpm": 132,
        "key_scale": "D minor",
        "time_signature": "4",
        "duration": 140,
        "prompt": (
            "video game duel bgm, classic trading card battle soundtrack, orchestral hybrid, "
            "ancient egyptian fantasy undertone, crisp staccato cello ostinato, heroic string lead, "
            "subtle brass stabs, steady tight percussion, tactical tense groove, loopable clean mix, "
            "no vocals, instrumental"
        ),
        "lyrics": "[intro]\n[main theme]\n[variation]\n[bridge]\n[main theme]\n[outro]",
    },
    {
        "id": "mr1_keycard",
        "group": "base3",
        "task_type": "cover",
        "src": "mr1_battle",
        "strength": 0.62,
        "bpm": 132,
        "key_scale": "D minor",
        "time_signature": "4",
        "duration": 140,
        "prompt": (
            "video game boss summon theme, epic orchestral hybrid, soaring violin melody, "
            "triumphant french horn fanfare, thunderous taiko drums, dramatic harpsichord accent, "
            "ascending brass swells, high stakes heroic energy, dynamic mix, loopable, "
            "no vocals, instrumental"
        ),
        "lyrics": "[intro]\n[build up]\n[main theme]\n[heroic chorus]\n[bridge]\n[climax]\n[outro]",
    },
    {
        "id": "mr1_climax",
        "group": "base3",
        "task_type": "cover",
        "src": "mr1_keycard",
        "strength": 0.65,
        "bpm": 132,
        "key_scale": "D minor",
        "time_signature": "4",
        "duration": 140,
        "prompt": (
            "video game final climax battle soundtrack, massive symphonic orchestral rock, "
            "rapid double-time strings, booming epic brass section, heavy pounding war drums, "
            "passionate electric guitar backing, urgent desperate crescendo, grand finale energy, "
            "no vocals, instrumental"
        ),
        "lyrics": "[build up]\n[drop]\n[main theme]\n[intense duel]\n[orchestral swell]\n[final climax]\n[outro]",
    },
    {
        "id": "menu_main",
        "group": "full11",
        "task_type": "text2music",
        "src": None,
        "strength": 1.0,
        "bpm": 104,
        "key_scale": "D minor",
        "time_signature": "4",
        "duration": 125,
        "prompt": (
            "video game main menu bgm, dark ancient fantasy orchestral, mysterious yet noble, "
            "warm french horns, subtle harp arpeggios, soft pizzicato strings, distant deep timpani pulse, "
            "atmospheric synth pad, clean balanced mix, seamless loopable, no vocals, instrumental"
        ),
        "lyrics": "[intro]\n[ambient theme]\n[main motif]\n[subtle swell]\n[bridge]\n[main motif]\n[outro]",
    },
    {
        "id": "menu_lounge",
        "group": "full11",
        "task_type": "text2music",
        "src": None,
        "strength": 1.0,
        "bpm": 96,
        "key_scale": "D minor",
        "time_signature": "4",
        "duration": 125,
        "prompt": (
            "video game shop and deck builder bgm, cozy mystical lounge, warm acoustic guitar, "
            "soft grand piano melody, light celesta chimes, gentle brush percussion, upright bass, "
            "relaxed strategic focus, clean warm analog mix, loopable, no vocals, instrumental"
        ),
        "lyrics": "[intro]\n[soft piano theme]\n[gentle groove]\n[melody variation]\n[bridge]\n[main theme]\n[outro]",
    },
    {
        "id": "mr2_battle",
        "group": "full11",
        "task_type": "cover",
        "src": "mr1_battle",
        "strength": 0.58,
        "bpm": 132,
        "key_scale": "D minor",
        "time_signature": "4",
        "duration": 140,
        "prompt": (
            "video game duel bgm, futuristic orchestral synthwave hybrid, sleek metallic percussion, "
            "arpeggiated analog synth pulse, crisp violin melody, tight electronic bassline, "
            "high speed highway energy, tactical modern anime soundtrack, clean mix, loopable, "
            "no vocals, instrumental"
        ),
        "lyrics": "[intro]\n[synth pulse]\n[main theme]\n[variation]\n[bridge]\n[main theme]\n[outro]",
    },
    {
        "id": "mr2_keycard",
        "group": "full11",
        "task_type": "cover",
        "src": "mr1_keycard",
        "strength": 0.58,
        "bpm": 132,
        "key_scale": "D minor",
        "time_signature": "4",
        "duration": 140,
        "prompt": (
            "video game synchro summon theme, soaring cyber orchestral rock, bright lead synth and violin unison, "
            "punchy brass hits, driving breakbeat drums, rising futuristic energy, shimmering bells, "
            "heroic speed climax, loopable, no vocals, instrumental"
        ),
        "lyrics": "[intro]\n[build up]\n[drop]\n[main theme]\n[bridge]\n[climax]\n[outro]",
    },
    {
        "id": "mr2_climax",
        "group": "full11",
        "task_type": "cover",
        "src": "mr1_climax",
        "strength": 0.60,
        "bpm": 132,
        "key_scale": "D minor",
        "time_signature": "4",
        "duration": 140,
        "prompt": (
            "video game final overdrive battle bgm, explosive electronic symphonic rock, screaming synth lead, "
            "rapid electric guitar riffs, full orchestra strings and brass, thunderous double-kick drums, "
            "high adrenaline astral finale, intense crescendo, no vocals, instrumental"
        ),
        "lyrics": "[build up]\n[drop]\n[main theme]\n[lead solo]\n[orchestral climax]\n[final climax]\n[outro]",
    },
    {
        "id": "mr5_battle",
        "group": "full11",
        "task_type": "cover",
        "src": "mr1_battle",
        "strength": 0.55,
        "bpm": 132,
        "key_scale": "D minor",
        "time_signature": "4",
        "duration": 140,
        "prompt": (
            "video game modern cyber duel bgm, dark orchestral industrial electronic hybrid, "
            "sharp glitch percussion accents, deep sub bass pulse, tense pizzicato strings, "
            "futuristic synth plucks, cold precision competitive esports feel, loopable clean mix, "
            "no vocals, instrumental"
        ),
        "lyrics": "[intro]\n[pulse groove]\n[main theme]\n[digital break]\n[main theme]\n[outro]",
    },
    {
        "id": "mr5_keycard",
        "group": "full11",
        "task_type": "cover",
        "src": "mr1_keycard",
        "strength": 0.55,
        "bpm": 132,
        "key_scale": "D minor",
        "time_signature": "4",
        "duration": 140,
        "prompt": (
            "video game apex boss summon bgm, heavy modern symphonic metal electronic hybrid, "
            "razor sharp distorted guitar chugs, soaring dark brass fanfare, rapid arpeggiated cyber synth, "
            "huge cinematic impacts, commanding intimidation, high energy, loopable, "
            "no vocals, instrumental"
        ),
        "lyrics": "[intro]\n[riser]\n[drop]\n[main theme]\n[intense bridge]\n[climax]\n[outro]",
    },
    {
        "id": "mr5_climax",
        "group": "full11",
        "task_type": "cover",
        "src": "mr1_climax",
        "strength": 0.58,
        "bpm": 132,
        "key_scale": "D minor",
        "time_signature": "4",
        "duration": 140,
        "prompt": (
            "video game ultimate final boss theme, colossal symphonic metal dubstep hybrid, "
            "relentless double bass drums, roaring orchestral brass, blazing electric guitar solo, "
            "dramatic strings ostinato, chaotic high stakes finale, massive wall of sound, "
            "no vocals, instrumental"
        ),
        "lyrics": "[build up]\n[massive drop]\n[main theme]\n[guitar solo]\n[final crescendo]\n[final climax]\n[outro]",
    },
]


def http_json(url: str, payload: dict | None = None, timeout: int = 30) -> dict:
    headers = {}
    data = None
    method = "GET"
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"
        method = "POST"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def is_api_healthy(api_base: str) -> bool:
    try:
        resp = http_json(f"{api_base}/health", timeout=5)
        return bool(resp)
    except Exception:
        return False


def maybe_start_api(api_base: str, acestep_dir: Path) -> bool:
    if is_api_healthy(api_base):
        return True
    bat = acestep_dir / "start_api_server.bat"
    if not bat.is_file():
        print(f"[ERROR] Khong tim thay: {bat}")
        return False
    print(f"[ACE-Step] Dang khoi dong API server tu: {bat}")
    print("[ACE-Step] Lan dau co the mat 1-3 phut de load model len GPU...")
    env = os.environ.copy()
    env["CHECK_UPDATE"] = "false"
    subprocess.Popen(
        ["cmd.exe", "/c", str(bat)],
        cwd=str(acestep_dir),
        env=env,
        creationflags=getattr(subprocess, "CREATE_NEW_CONSOLE", 0),
    )
    deadline = time.time() + 300
    while time.time() < deadline:
        if is_api_healthy(api_base):
            print("[ACE-Step] API server da san sang!")
            return True
        time.sleep(3)
        print(".", end="", flush=True)
    print("\n[ERROR] Het thoi gian cho ACE-Step API khoi dong (300s).")
    return False


def download_audio(api_base: str, file_path_url: str, out_file: Path) -> None:
    if file_path_url.startswith("http://") or file_path_url.startswith("https://"):
        url = file_path_url
    else:
        url = f"{api_base}{file_path_url}"
    req = urllib.request.Request(url, method="GET")
    tmp = out_file.with_suffix(out_file.suffix + ".tmp")
    with urllib.request.urlopen(req, timeout=120) as resp:
        tmp.write_bytes(resp.read())
    tmp.replace(out_file)


def generate_one(api_base: str, spec: dict, audio_format: str, steps: int, force: bool, duration_override: int | None) -> bool:
    out_file = BGM_DIR / f"{spec['id']}.{audio_format}"
    if out_file.exists() and not force:
        print(f"[SKIP] {out_file.name} da ton tai (them --force de tao lai).")
        return True

    task_type = spec["task_type"]
    src_path = None
    if task_type == "cover" and spec.get("src"):
        candidate = BGM_DIR / f"{spec['src']}.{audio_format}"
        if candidate.is_file():
            src_path = str(candidate.resolve())
        else:
            # Check alternative extensions if user replaced source manually
            for ext in ("mp3", "ogg", "wav", "flac"):
                alt = BGM_DIR / f"{spec['src']}.{ext}"
                if alt.is_file():
                    src_path = str(alt.resolve())
                    break
        if not src_path:
            print(f"[WARN] Khong tim thay file nguon '{spec['src']}' -> fallback sang text2music cho {spec['id']}.")
            task_type = "text2music"

    dur = int(duration_override or spec["duration"])
    payload = {
        "prompt": spec["prompt"],
        "lyrics": spec["lyrics"],
        "bpm": spec["bpm"],
        "key_scale": spec["key_scale"],
        "time_signature": spec["time_signature"],
        "audio_duration": dur,
        "audio_format": audio_format,
        "inference_steps": steps,
        "batch_size": 1,
        "thinking": False,
        "use_cot_caption": False,
        "use_cot_language": False,
        "task_type": task_type,
        "use_random_seed": True,
    }
    if src_path:
        payload["src_audio_path"] = src_path
        payload["audio_cover_strength"] = spec["strength"]

    print(f"\n[GEN] {spec['id']} ({task_type}, {spec['bpm']} BPM, {spec['key_scale']}, {dur}s)...")
    try:
        submit = http_json(f"{api_base}/release_task", payload=payload, timeout=60)
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="ignore")
        print(f"[FAIL] HTTP {e.code} khi gui task {spec['id']}: {body}")
        return False
    except Exception as e:
        print(f"[FAIL] Khong gui duoc task {spec['id']}: {e}")
        return False

    task_id = (submit.get("data") or {}).get("task_id")
    if not task_id:
        print(f"[FAIL] Khong nhan duoc task_id: {submit}")
        return False

    t0 = time.time()
    while True:
        time.sleep(2.5)
        try:
            q = http_json(f"{api_base}/query_result", payload={"task_id_list": [task_id]}, timeout=30)
        except Exception as e:
            print(f"  [WARN] Loi poll {e}, thu lai...")
            continue

        rows = q.get("data") or []
        if not rows:
            continue
        item = rows[0]
        status = item.get("status")
        elapsed = int(time.time() - t0)
        if status == 0:
            print(f"  ... dang sinh ({elapsed}s)", end="\r", flush=True)
            if elapsed > 600:
                print(f"\n[FAIL] Timeout sinh {spec['id']} (>600s).")
                return False
            continue
        if status == 2:
            print(f"\n[FAIL] ACE-Step bao loi cho {spec['id']}: {item}")
            return False
        if status == 1:
            raw_res = item.get("result") or "[]"
            res_list = json.loads(raw_res) if isinstance(raw_res, str) else raw_res
            if not res_list or not res_list[0].get("file"):
                print(f"\n[FAIL] Khong co URL file tra ve cho {spec['id']}: {item}")
                return False
            file_url = res_list[0]["file"]
            download_audio(api_base, file_url, out_file)
            size_mb = out_file.stat().st_size / (1024 * 1024)
            print(f"  [OK] Da luu {out_file.name} ({size_mb:.2f} MB, {elapsed}s)   ")
            return True


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate Yu-Gi-Oh WCT 2006 HD BGM with ACE-Step 1.5")
    parser.add_argument("--mode", choices=["base3", "full11"], default="base3", help="base3 (mr1_*) or full11 (all tracks)")
    parser.add_argument("--only", type=str, default="", help="Generate only a single track id (e.g. mr1_climax)")
    parser.add_argument("--api", type=str, default=DEFAULT_API, help="ACE-Step API base URL")
    parser.add_argument("--acestep-dir", type=str, default=str(DEFAULT_ACESTEP_DIR), help="Path to ACE-Step-1.5")
    parser.add_argument("--format", choices=["mp3", "wav", "flac"], default="mp3")
    parser.add_argument("--steps", type=int, default=8, help="Inference steps (turbo: 8, sft/base: 32-64)")
    parser.add_argument("--duration", type=int, default=0, help="Override duration in seconds (0 = use defaults)")
    parser.add_argument("--auto-start", action="store_true", help="Auto-start E:\\ACE-Step-1.5\\start_api_server.bat if down")
    parser.add_argument("--force", action="store_true", help="Overwrite existing audio files")
    args = parser.parse_args()

    BGM_DIR.mkdir(parents=True, exist_ok=True)
    api_base = args.api.rstrip("/")

    if not is_api_healthy(api_base):
        if args.auto_start:
            if not maybe_start_api(api_base, Path(args.acestep_dir)):
                return 1
        else:
            print(f"[ERROR] ACE-Step API chua chay tai {api_base}.")
            print("Hay chay E:\\ACE-Step-1.5\\start_api_server.bat truoc, hoac them tham so --auto-start.")
            return 1

    if args.only:
        todo = [t for t in TRACKS if t["id"] == args.only]
        if not todo:
            print(f"[ERROR] Khong co track id '{args.only}'. Hop le: {', '.join(t['id'] for t in TRACKS)}")
            return 1
    elif args.mode == "base3":
        todo = [t for t in TRACKS if t["group"] == "base3"]
    else:
        todo = list(TRACKS)

    print(f"Thu muc xuat: {BGM_DIR}")
    print(f"So track se xu ly: {len(todo)} (format={args.format}, steps={args.steps})")

    ok_count = 0
    dur_override = args.duration if args.duration > 0 else None
    for spec in todo:
        if generate_one(api_base, spec, args.format, args.steps, args.force, dur_override):
            ok_count += 1

    print(f"\n=== HOAN TAT: {ok_count}/{len(todo)} track thanh cong ===")
    print("Vao game bam F5 (hoac khoi dong lai 1 lan neu chua restart server.py) la nghe ngay!")
    return 0 if ok_count == len(todo) else 2


if __name__ == "__main__":
    raise SystemExit(main())
