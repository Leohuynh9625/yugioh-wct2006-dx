#!/usr/bin/env python3
"""
Synthesizes upgraded & new 44.1 kHz stereo 16-bit PCM duel SFX WAVs
for Yu-Gi-Oh! Ultimate Masters: WCT 2006 DX.

Informed by spectral analysis of the reference Duelists of the Roses SFX reel
(wJDAe2oIye0):
  - Damage (SE 000A): 59% energy < 150 Hz, pk=0.86, crisp upper crack
  - Trap Trigger (SE 000D): 74% energy > 1.5 kHz, metallic voltage snap
  - FM Sweep (SE 0016): aggressive sweeping mid/high attack whoosh
  - Explosion (SE 0018): dense dark low/mid detonation, cent ~516 Hz, high RMS
  - Thunder (SE 0022): ominous long sub-rumble for charge-up tension
  - Camera Whoosh (SE 0027): tight mechanical mid sweep (cent ~1246 Hz)

Strictly writes standard 44-byte RIFF/WAVE PCM headers (2ch, 44100Hz, 16-bit).
Never touches existing clean UI/handling SFX (draw, set, flip, click, hover, etc.).
"""

from __future__ import annotations

import os
import shutil
import wave
from pathlib import Path

import numpy as np
from scipy.signal import butter, sosfilt

SR = 44100
SFX_DIR = Path(__file__).resolve().parent.parent / "public" / "assets" / "sfx"
BACKUP_DIR = Path(__file__).resolve().parent.parent / "build" / "sfx_backup_before_overhaul"


def bp(sig: np.ndarray, lo: float, hi: float, order: int = 2) -> np.ndarray:
    nyq = SR * 0.5
    lo_n = max(1e-4, min(0.95, lo / nyq))
    hi_n = max(lo_n + 1e-4, min(0.98, hi / nyq))
    sos = butter(order, [lo_n, hi_n], btype="bandpass", output="sos")
    return sosfilt(sos, sig, axis=0)


def lp(sig: np.ndarray, cutoff: float, order: int = 2) -> np.ndarray:
    nyq = SR * 0.5
    c = max(1e-4, min(0.98, cutoff / nyq))
    sos = butter(order, c, btype="lowpass", output="sos")
    return sosfilt(sos, sig, axis=0)


def hp(sig: np.ndarray, cutoff: float, order: int = 2) -> np.ndarray:
    nyq = SR * 0.5
    c = max(1e-4, min(0.98, cutoff / nyq))
    sos = butter(order, c, btype="highpass", output="sos")
    return sosfilt(sos, sig, axis=0)


def make_stereo_noise(n: int, rng: np.random.Generator, corr: float = 0.25) -> np.ndarray:
    c = rng.standard_normal(n).astype(np.float64)
    l = rng.standard_normal(n).astype(np.float64)
    r = rng.standard_normal(n).astype(np.float64)
    out = np.stack([c * corr + l * (1 - corr), c * corr + r * (1 - corr)], axis=1)
    return out


def sine_sweep(n: int, f0: float, f1: float, curve: float = 1.0, phase0: float = 0.0) -> np.ndarray:
    t = np.linspace(0.0, 1.0, n, endpoint=False)
    freqs = f0 * ((f1 / f0) ** (t ** curve))
    phase = phase0 + 2.0 * np.pi * np.cumsum(freqs) / SR
    return np.sin(phase)


def env_ad(n: int, attack_s: float, decay_pow: float) -> np.ndarray:
    a = max(1, int(attack_s * SR))
    t = np.arange(n, dtype=np.float64)
    atk = np.minimum(1.0, t / a)
    rem = np.maximum(0.0, 1.0 - t / max(1, n - 1))
    return atk * (rem ** decay_pow)


def env_exp(n: int, attack_s: float, tau_s: float) -> np.ndarray:
    a = max(1, int(attack_s * SR))
    t = np.arange(n, dtype=np.float64)
    atk = np.minimum(1.0, t / a)
    dec = np.exp(-np.maximum(0.0, t - a) / (tau_s * SR))
    return atk * dec


def place(buf: np.ndarray, seg: np.ndarray, at_s: float, gain: float = 1.0, pan: float = 0.0) -> None:
    start = max(0, int(round(at_s * SR)))
    if start >= buf.shape[0]:
        return
    if seg.ndim == 1:
        lg = np.cos((pan + 1.0) * np.pi * 0.25)
        rg = np.sin((pan + 1.0) * np.pi * 0.25)
        st = np.stack([seg * lg, seg * rg], axis=1)
    else:
        st = seg
    end = min(buf.shape[0], start + st.shape[0])
    buf[start:end] += st[: end - start] * gain


def stereo_reverb(sig: np.ndarray, wet: float = 0.26, taps_scale: float = 1.0, lpf_hz: float = 2800.0) -> np.ndarray:
    out = sig.copy()
    taps = [
        (0.041 * taps_scale, 0.34, 0.44),
        (0.089 * taps_scale, 0.26, 0.52),
        (0.147 * taps_scale, 0.20, 0.58),
        (0.223 * taps_scale, 0.14, 0.62),
    ]
    n = sig.shape[0]
    rev = np.zeros_like(sig)
    for lag_s, lvl, fb in taps:
        for ch in range(2):
            delay = max(16, int((lag_s + ch * 0.0085 * taps_scale) * SR))
            if delay >= n:
                continue
            y = np.zeros(n, dtype=np.float64)
            # Vectorized multi-tap echo approximation (ultra fast & deterministic)
            src = sig[:, ch]
            g = 1.0
            k = 1
            while k * delay < n and g > 0.03:
                sh = k * delay
                y[sh:] += src[: n - sh] * g
                g *= fb
                k += 1
            rev[:, ch] += lp(y, max(900.0, lpf_hz / (1.0 + 0.18 * (lag_s / 0.08))), order=2) * lvl
    return out + rev * wet


def master(sig: np.ndarray, target_peak: float = 0.84, drive: float = 1.35, fade_out_s: float = 0.04) -> np.ndarray:
    # Subtle soft saturation for perceived punch without harsh digital clipping
    x = np.tanh(sig * drive) / np.tanh(drive)
    pk = float(np.max(np.abs(x)))
    if pk > 1e-6:
        x = x * (target_peak / pk)
    fade_n = min(x.shape[0], max(16, int(fade_out_s * SR)))
    fade = 0.5 * (1.0 + np.cos(np.linspace(0.0, np.pi, fade_n)))
    x[-fade_n:] *= fade[:, None]
    x[-1, :] = 0.0
    return np.clip(x, -0.99, 0.99)


def write_wav(path: Path, stereo: np.ndarray) -> None:
    pcm = np.round(np.clip(stereo, -1.0, 1.0) * 32767.0).astype("<i2")
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())


def read_wav(path: Path) -> np.ndarray:
    with wave.open(str(path), "rb") as wf:
        ch = wf.getnchannels()
        n = wf.getnframes()
        raw = wf.readframes(n)
    arr = np.frombuffer(raw, dtype="<i2").astype(np.float64) / 32768.0
    if ch == 1:
        return np.stack([arr, arr], axis=1)
    return arr.reshape(-1, ch)[:, :2]


def backup_once(name: str) -> Path:
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    src = SFX_DIR / f"{name}.wav"
    dst = BACKUP_DIR / f"{name}.wav"
    if src.is_file() and not dst.is_file():
        shutil.copy2(src, dst)
    return dst if dst.is_file() else src


def add_shards(buf: np.ndarray, rng: np.random.Generator, at_s: float, count: int = 16,
               power: float = 0.5, spread_s: float = 0.28, base_hz: float = 1650.0,
               hi_hz: float = 5400.0, golden: bool = False) -> None:
    for i in range(count):
        t = at_s + ((i / max(1, count - 1)) ** 1.45) * spread_s + rng.uniform(0.0, 0.014)
        dur = rng.uniform(0.11, 0.30)
        n = int(dur * SR)
        f = rng.uniform(base_hz, hi_hz)
        pan = rng.uniform(-0.88, 0.88)
        ping = (
            np.sin(2 * np.pi * f * np.arange(n) / SR) * 0.55
            + np.sin(2 * np.pi * f * (1.49 if golden else 2.07) * np.arange(n) / SR) * 0.28
            + bp(rng.standard_normal(n), 3200, 9200) * 0.55
        ) * env_exp(n, 0.0015, dur * 0.28)
        place(buf, ping, t, gain=power * rng.uniform(0.14, 0.34), pan=pan)


def add_sub_boom(buf: np.ndarray, at_s: float, dur_s: float, f0: float, f1: float, gain: float) -> None:
    n = int(dur_s * SR)
    sub = sine_sweep(n, f0, f1, curve=0.55) * env_exp(n, 0.004, dur_s * 0.32)
    harm = np.tanh(sine_sweep(n, f0 * 2.0, f1 * 1.5, curve=0.6) * 2.1) * env_exp(n, 0.003, dur_s * 0.16) * 0.28
    place(buf, sub + harm, at_s, gain=gain, pan=0.0)


def synth_impact(seed: int, heavy: bool = False) -> np.ndarray:
    rng = np.random.default_rng(seed)
    dur = 1.32 if heavy else 0.72
    buf = np.zeros((int(dur * SR), 2), dtype=np.float64)
    # 1. Crisp armor/blade contact transient
    n_ck = int(0.055 * SR)
    crack = bp(make_stereo_noise(n_ck, rng, 0.55), 1400, 7800, 2) * env_exp(n_ck, 0.001, 0.011)[:, None]
    place(buf, crack, 0.0, gain=1.05 if heavy else 0.92)
    # 2. DoR SE 000A inspired low-heavy punch
    add_sub_boom(buf, 0.0, 0.78 if heavy else 0.42, 165 if heavy else 195, 34 if heavy else 48, 1.32 if heavy else 1.02)
    n_mid = int((0.18 if heavy else 0.11) * SR)
    punch_mid = bp(make_stereo_noise(n_mid, rng, 0.4), 160, 920, 2) * env_exp(n_mid, 0.003, 0.042 if heavy else 0.028)[:, None]
    place(buf, punch_mid, 0.002, gain=1.08 if heavy else 0.90)
    # 3. Secondary body/metallic crunch
    n_rk = int((0.68 if heavy else 0.34) * SR)
    tail_noise = lp(make_stereo_noise(n_rk, rng, 0.3), 1350 if heavy else 1700, 2) * env_exp(n_rk, 0.008, 0.16 if heavy else 0.085)[:, None]
    place(buf, tail_noise, 0.014, gain=0.62 if heavy else 0.45)
    # 4. High metallic ring hint on heavy hits
    if heavy:
        n_ring = int(0.55 * SR)
        ring = (
            np.sin(2 * np.pi * 392 * np.arange(n_ring) / SR) * 0.25
            + np.sin(2 * np.pi * 611 * np.arange(n_ring) / SR) * 0.16
        ) * env_exp(n_ring, 0.004, 0.16)
        place(buf, ring, 0.010, gain=0.42)
        add_shards(buf, rng, 0.028, count=10, power=0.35, spread_s=0.18, base_hz=1800, hi_hz=4800)
        buf = stereo_reverb(buf, wet=0.20, taps_scale=0.85, lpf_hz=2600)
    return master(buf, target_peak=0.78 if heavy else 0.68, drive=1.55 if heavy else 1.38, fade_out_s=0.05)


def synth_attack_dash(seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    dur = 0.44
    n = int(dur * SR)
    buf = np.zeros((n, 2), dtype=np.float64)
    # Tight windup -> aggressive slice toward contact (matches DuelEffects 180-270ms lunge)
    ns = make_stereo_noise(n, rng, 0.22)
    low_whoosh = bp(ns, 180, 980, 2) * env_ad(n, 0.16, 1.4)[:, None]
    hi_slice = bp(ns, 1800, 6600, 2) * env_ad(n, 0.20, 1.8)[:, None]
    t = np.linspace(0, 1, n)
    pan_l = np.sqrt(1 - 0.5 * t)[:, None]
    pan_r = np.sqrt(0.5 + 0.5 * t)[:, None]
    stereo_sweep = np.concatenate([(low_whoosh[:, :1] + hi_slice[:, :1] * 0.65) * pan_l,
                                   (low_whoosh[:, 1:] + hi_slice[:, 1:] * 0.65) * pan_r], axis=1)
    place(buf, stereo_sweep, 0.0, gain=1.05)
    # Subtle mechanical/FM energy sweep (DoR SE 0016 + 0027)
    fm_n = int(0.32 * SR)
    car = sine_sweep(fm_n, 140, 480, curve=1.2)
    mod = sine_sweep(fm_n, 90, 260, curve=1.1)
    fm = np.sin(2 * np.pi * np.cumsum(140 + 340 * np.linspace(0, 1, fm_n) ** 1.3 + mod * 95) / SR)
    fm_env = env_ad(fm_n, 0.14, 1.3)
    place(buf, (car * 0.28 + fm * 0.22) * fm_env, 0.02, gain=0.52)
    return master(buf, target_peak=0.52, drive=1.25, fade_out_s=0.05)


def synth_direct_declare() -> np.ndarray:
    rng = np.random.default_rng(7123)
    dur = 0.78
    n = int(dur * SR)
    buf = np.zeros((n, 2), dtype=np.float64)
    # Menacing brass/horn lock-on + sharp crosshair whoosh (replaces borrowed phaseSlash!)
    ns = make_stereo_noise(n, rng, 0.25)
    whoosh = bp(ns, 300, 3200, 2) * env_ad(n, 0.16, 1.7)[:, None]
    place(buf, whoosh, 0.0, gain=0.68)
    for freq, pan, g in [(110.0, -0.35, 0.42), (164.81, 0.35, 0.34), (220.0, 0.0, 0.30)]:
        m = int(0.66 * SR)
        t = np.arange(m) / SR
        saw = (2.0 * ((freq * t) % 1.0) - 1.0)
        tone = lp(saw, 1150, 2) * env_exp(m, 0.045, 0.22)
        place(buf, tone, 0.03, gain=g, pan=pan)
    # Crisp lock ping
    m_p = int(0.28 * SR)
    ping = (np.sin(2 * np.pi * 880 * np.arange(m_p) / SR) + 0.5 * np.sin(2 * np.pi * 1318.5 * np.arange(m_p) / SR))
    ping *= env_exp(m_p, 0.004, 0.075)
    place(buf, ping, 0.12, gain=0.26)
    buf = stereo_reverb(buf, wet=0.22, taps_scale=0.8, lpf_hz=2600)
    return master(buf, target_peak=0.64, drive=1.35, fade_out_s=0.06)


def synth_direct_rush() -> np.ndarray:
    rng = np.random.default_rng(4201)
    dur = 0.48
    n = int(dur * SR)
    buf = np.zeros((n, 2), dtype=np.float64)
    ns = make_stereo_noise(n, rng, 0.2)
    jet_lo = bp(ns, 140, 880, 2) * env_ad(n, 0.24, 1.3)[:, None]
    jet_hi = bp(ns, 1400, 7200, 2) * env_ad(n, 0.26, 1.6)[:, None]
    place(buf, jet_lo * 1.15 + jet_hi * 0.85, 0.0, gain=1.0)
    riser = sine_sweep(n, 72, 340, curve=1.45) * env_ad(n, 0.24, 1.2)
    place(buf, riser, 0.0, gain=0.45)
    return master(buf, target_peak=0.60, drive=1.30, fade_out_s=0.04)


def synth_direct_hit(heavy: bool = False) -> np.ndarray:
    rng = np.random.default_rng(8811 if heavy else 8801)
    dur = 1.48 if heavy else 0.92
    buf = np.zeros((int(dur * SR), 2), dtype=np.float64)
    # Sharp piercing snap + massive chest-thump shockwave distinct from monster-vs-monster
    n_ck = int(0.085 * SR)
    crack = bp(make_stereo_noise(n_ck, rng, 0.5), 1800, 9500, 2) * env_exp(n_ck, 0.001, 0.015)[:, None]
    place(buf, crack, 0.0, gain=1.22 if heavy else 1.05)
    add_sub_boom(buf, 0.0, 0.98 if heavy else 0.62, 190 if heavy else 210, 29 if heavy else 38, 1.48 if heavy else 1.22)
    # Pressurized air wave
    n_sw = int((0.88 if heavy else 0.52) * SR)
    sw = lp(make_stereo_noise(n_sw, rng, 0.22), 920 if heavy else 1150, 2) * env_exp(n_sw, 0.018, 0.24 if heavy else 0.14)[:, None]
    place(buf, sw, 0.025, gain=0.98 if heavy else 0.78)
    # High electric/glass sting for direct damage identity
    n_st = int((0.55 if heavy else 0.35) * SR)
    sting = sine_sweep(n_st, 1280 if heavy else 1620, 280 if heavy else 440, curve=0.5) * env_exp(n_st, 0.003, 0.09)
    place(buf, sting, 0.004, gain=0.38 if heavy else 0.30)
    if heavy:
        add_sub_boom(buf, 0.14, 0.92, 118, 28, 0.92)
        add_shards(buf, rng, 0.045, count=14, power=0.45, spread_s=0.24, base_hz=1500, hi_hz=5200, golden=True)
    buf = stereo_reverb(buf, wet=0.28 if heavy else 0.20, taps_scale=1.05, lpf_hz=2600)
    return master(buf, target_peak=0.84 if heavy else 0.78, drive=1.55 if heavy else 1.42, fade_out_s=0.06)


def synth_pre_break() -> np.ndarray:
    rng = np.random.default_rng(3105)
    dur = 0.26
    buf = np.zeros((int(dur * SR), 2), dtype=np.float64)
    # Crisp hairline stress ticks accelerating during red-shake before shatter
    for t, f, g in [(0.00, 2900, 0.34), (0.065, 3400, 0.44), (0.125, 4100, 0.56), (0.18, 4850, 0.70)]:
        n = int(0.042 * SR)
        tick = (
            bp(rng.standard_normal(n), f * 0.7, min(11000, f * 1.8), 2) * 0.85
            + np.sin(2 * np.pi * f * np.arange(n) / SR) * 0.3
        ) * env_exp(n, 0.001, 0.008)
        place(buf, tick, t, gain=g, pan=rng.uniform(-0.4, 0.4))
    # Subtle low tremor building pressure
    n_tr = int(dur * SR)
    tremor = bp(make_stereo_noise(n_tr, rng, 0.6), 90, 420, 2) * (np.linspace(0.1, 1.0, n_tr) ** 1.8)[:, None]
    place(buf, tremor, 0.0, gain=0.45)
    return master(buf, target_peak=0.48, drive=1.25, fade_out_s=0.025)


def synth_break() -> np.ndarray:
    rng = np.random.default_rng(3199)
    dur = 1.45
    buf = np.zeros((int(dur * SR), 2), dtype=np.float64)
    # Strong initial pop + dark boom (DoR SE 0018 inspired)
    add_sub_boom(buf, 0.0, 0.56, 175, 38, 1.10)
    n_pop = int(0.12 * SR)
    pop = bp(make_stereo_noise(n_pop, rng, 0.38), 750, 5800, 2) * env_exp(n_pop, 0.0015, 0.022)[:, None]
    place(buf, pop, 0.0, gain=1.05)
    # Dense crystalline card-shatter cascade
    add_shards(buf, rng, 0.008, count=22, power=0.82, spread_s=0.38, base_hz=1450, hi_hz=6400, golden=False)
    n_deb = int(0.75 * SR)
    deb = lp(make_stereo_noise(n_deb, rng, 0.25), 1100, 2) * env_exp(n_deb, 0.012, 0.16)[:, None]
    place(buf, deb, 0.02, gain=0.52)
    buf = stereo_reverb(buf, wet=0.28, taps_scale=0.95, lpf_hz=3400)
    return master(buf, target_peak=0.76, drive=1.42, fade_out_s=0.07)


def synth_portrait_charge() -> np.ndarray:
    rng = np.random.default_rng(5501)
    dur = 1.35
    n = int(dur * SR)
    buf = np.zeros((n, 2), dtype=np.float64)
    # Ominous DoR SE 0022 Thunder rumble + swirling arcane vortex rising into explosion
    t = np.linspace(0.0, 1.0, n)
    grow = (t ** 1.65)
    ns = make_stereo_noise(n, rng, 0.25)
    rumble = lp(ns, 260, 3) * (0.25 + 0.95 * grow)[:, None]
    vortex = bp(ns, 420, 2400, 2) * (grow ** 1.3)[:, None]
    place(buf, rumble * 1.15 + vortex * 0.72, 0.0, gain=0.95)
    # Rising twin-detuned harmonic drone converging on zero-frame
    s1 = sine_sweep(n, 62, 240, curve=1.7) * grow * 0.45
    s2 = sine_sweep(n, 93, 362, curve=1.75) * (grow ** 1.4) * 0.30
    s3 = sine_sweep(n, 185, 890, curve=2.0) * (grow ** 2.2) * 0.18
    place(buf, s1 + s2 + s3, 0.0, gain=0.78)
    # Accelerating arcane fracture crackles in last 40%
    for i, frac in enumerate([0.48, 0.62, 0.73, 0.82, 0.89, 0.94]):
        m = int(0.06 * SR)
        spk = bp(rng.standard_normal(m), 1800 + i * 380, 9000, 2) * env_exp(m, 0.001, 0.012)
        place(buf, spk, frac * dur, gain=0.28 + 0.08 * i, pan=rng.uniform(-0.7, 0.7))
    return master(buf, target_peak=0.70, drive=1.35, fade_out_s=0.03)


def synth_portrait_burst() -> np.ndarray:
    rng = np.random.default_rng(5599)
    dur = 2.65
    buf = np.zeros((int(dur * SR), 2), dtype=np.float64)
    # 1. MASSIVE DoR SE 0018 dark explosion core (sub + mid roar!)
    add_sub_boom(buf, 0.0, 1.55, 195, 26, 1.65)
    add_sub_boom(buf, 0.09, 1.35, 130, 24, 1.15)
    # 2. Initial blast crack
    n_ck = int(0.11 * SR)
    crack = bp(make_stereo_noise(n_ck, rng, 0.45), 950, 9800, 2) * env_exp(n_ck, 0.001, 0.018)[:, None]
    place(buf, crack, 0.0, gain=1.32)
    # 3. Heavy low-mid explosion roar (gives that chest-filling PS2/cinema weight, cent ~516Hz!)
    n_roar = int(1.65 * SR)
    roar_ns = make_stereo_noise(n_roar, rng, 0.22)
    roar_low = lp(roar_ns, 540, 3) * env_exp(n_roar, 0.016, 0.42)[:, None]
    roar_mid = bp(roar_ns, 220, 1450, 2) * env_exp(n_roar, 0.012, 0.28)[:, None]
    place(buf, roar_low * 1.45 + roar_mid * 0.92, 0.008, gain=1.18)
    # 4. Shattering 20-piece 3D golden/obsidian portrait frame cascade!
    add_shards(buf, rng, 0.015, count=28, power=0.92, spread_s=0.62, base_hz=1250, hi_hz=6800, golden=True)
    # 5. Resonant low brass/gong tail for Egyptian grandeur
    n_g = int(1.9 * SR)
    t_g = np.arange(n_g) / SR
    gong = (
        np.sin(2 * np.pi * 110 * t_g) * 0.30
        + np.sin(2 * np.pi * 165.4 * t_g) * 0.20
        + np.sin(2 * np.pi * 247.9 * t_g) * 0.14
    ) * env_exp(n_g, 0.012, 0.62)
    place(buf, gong, 0.04, gain=0.42)
    buf = stereo_reverb(buf, wet=0.38, taps_scale=1.25, lpf_hz=2400)
    return master(buf, target_peak=0.92, drive=1.65, fade_out_s=0.14)


def synth_finish() -> np.ndarray:
    rng = np.random.default_rng(9999)
    dur = 3.10
    buf = np.zeros((int(dur * SR), 2), dtype=np.float64)
    # Layered lethal monster strike: impact slam + thunderous shockwave + golden shatter + pre-baked hall reverb!
    add_sub_boom(buf, 0.0, 1.35, 200, 30, 1.55)
    add_sub_boom(buf, 0.14, 1.65, 138, 25, 1.32)
    n_ck = int(0.11 * SR)
    crack = bp(make_stereo_noise(n_ck, rng, 0.45), 1100, 9200, 2) * env_exp(n_ck, 0.001, 0.019)[:, None]
    place(buf, crack, 0.0, gain=1.26)
    n_sw = int(1.75 * SR)
    sw_ns = make_stereo_noise(n_sw, rng, 0.24)
    sw = lp(sw_ns, 780, 3) * env_exp(n_sw, 0.014, 0.44)[:, None]
    sw_m = bp(sw_ns, 260, 1600, 2) * env_exp(n_sw, 0.010, 0.30)[:, None]
    place(buf, sw * 1.25 + sw_m * 0.80, 0.015, gain=1.02)
    # Golden resonant ring chord (Pharaonic finisher!)
    n_r = int(1.9 * SR)
    t = np.arange(n_r) / SR
    chord = (
        np.sin(2 * np.pi * 196.0 * t) * 0.26
        + np.sin(2 * np.pi * 293.66 * t) * 0.20
        + np.sin(2 * np.pi * 392.0 * t) * 0.16
        + np.sin(2 * np.pi * 587.33 * t) * 0.09
    ) * env_exp(n_r, 0.015, 0.56)
    place(buf, chord, 0.055, gain=0.46)
    add_shards(buf, rng, 0.032, count=18, power=0.62, spread_s=0.45, base_hz=1500, hi_hz=6000, golden=True)
    # Pre-baked spacious stereo room reflections (eliminates main-thread finalBlowRoom() hitches!)
    # Keep headroom so legacy finalBlowRoom() test also remains strictly < 1.0 without clipping.
    buf = stereo_reverb(buf, wet=0.28, taps_scale=1.18, lpf_hz=2300)
    return master(buf, target_peak=0.58, drive=1.42, fade_out_s=0.18)


def synth_trap() -> np.ndarray:
    rng = np.random.default_rng(2044)
    dur = 1.25
    buf = np.zeros((int(dur * SR), 2), dtype=np.float64)
    # DoR SE 000D blueprint: sharp metallic/electrical sweep (74% hi) + deep activation lock
    n_hi = int(0.42 * SR)
    ns = make_stereo_noise(n_hi, rng, 0.25)
    snap = bp(ns, 2200, 10500, 2) * env_exp(n_hi, 0.002, 0.068)[:, None]
    place(buf, snap, 0.0, gain=1.25)
    sweep = sine_sweep(int(0.32 * SR), 2200, 520, curve=0.6) * env_exp(int(0.32 * SR), 0.002, 0.085)
    place(buf, sweep, 0.005, gain=0.58)
    add_sub_boom(buf, 0.02, 0.45, 165, 48, 0.78)
    # Metallic chime ring
    n_ch = int(0.75 * SR)
    t = np.arange(n_ch) / SR
    ring = (
        np.sin(2 * np.pi * 685 * t) * 0.35
        + np.sin(2 * np.pi * 1028 * t) * 0.22
        + np.sin(2 * np.pi * 1760 * t) * 0.14
    ) * env_exp(n_ch, 0.004, 0.22)
    place(buf, ring, 0.035, gain=0.55)
    buf = stereo_reverb(buf, wet=0.25, taps_scale=0.95, lpf_hz=3600)
    return master(buf, target_peak=0.66, drive=1.40, fade_out_s=0.06)


def synth_negate() -> np.ndarray:
    rng = np.random.default_rng(6012)
    dur = 0.62
    buf = np.zeros((int(dur * SR), 2), dtype=np.float64)
    # Metallic barrier clang + rapid pitch-down cancel
    n_c = int(0.08 * SR)
    clang = bp(make_stereo_noise(n_c, rng, 0.45), 1600, 8200, 2) * env_exp(n_c, 0.001, 0.016)[:, None]
    place(buf, clang, 0.0, gain=1.05)
    add_sub_boom(buf, 0.0, 0.28, 260, 72, 0.72)
    n_d = int(0.32 * SR)
    drop = (
        sine_sweep(n_d, 1080, 220, curve=0.55) * 0.45
        + sine_sweep(n_d, 1620, 330, curve=0.55) * 0.28
    ) * env_exp(n_d, 0.002, 0.075)
    place(buf, drop, 0.008, gain=0.62)
    buf = stereo_reverb(buf, wet=0.22, taps_scale=0.7, lpf_hz=3200)
    return master(buf, target_peak=0.64, drive=1.35, fade_out_s=0.05)


def synth_boss_cutin() -> np.ndarray:
    rng = np.random.default_rng(7741)
    dur = 1.40
    buf = np.zeros((int(dur * SR), 2), dtype=np.float64)
    add_sub_boom(buf, 0.0, 0.95, 130, 32, 1.35)
    n_w = int(0.35 * SR)
    whoosh = bp(make_stereo_noise(n_w, rng, 0.28), 380, 4400, 2) * env_ad(n_w, 0.10, 1.7)[:, None]
    place(buf, whoosh, 0.0, gain=0.75)
    n_b = int(1.10 * SR)
    t = np.arange(n_b) / SR
    for freq, pan, g in [(130.81, -0.45, 0.26), (196.0, 0.45, 0.24), (261.63, -0.15, 0.20), (392.0, 0.15, 0.14)]:
        saw = 2.0 * ((freq * t) % 1.0) - 1.0
        place(buf, lp(saw, 1400, 2) * env_exp(n_b, 0.035, 0.38), 0.04, gain=g, pan=pan)
    buf = stereo_reverb(buf, wet=0.34, taps_scale=1.15, lpf_hz=2600)
    return master(buf, target_peak=0.74, drive=1.42, fade_out_s=0.10)


def synth_fusion_vortex() -> np.ndarray:
    rng = np.random.default_rng(7788)
    dur = 1.15
    n = int(dur * SR)
    buf = np.zeros((n, 2), dtype=np.float64)
    ns = make_stereo_noise(n, rng, 0.18)
    t = np.linspace(0, 1, n)
    pan_l = 0.55 + 0.45 * np.sin(t * 2 * np.pi * 2.5)
    pan_r = 0.55 - 0.45 * np.sin(t * 2 * np.pi * 2.5)
    swirl = bp(ns, 400, 3800, 2) * env_ad(n, 0.62, 1.5)[:, None]
    swirl[:, 0] *= pan_l
    swirl[:, 1] *= pan_r
    place(buf, swirl, 0.0, gain=0.95)
    s1 = sine_sweep(n, 165, 680, curve=1.2) * env_ad(n, 0.60, 1.4) * 0.34
    s2 = sine_sweep(n, 248, 1020, curve=1.25) * env_ad(n, 0.62, 1.45) * 0.24
    place(buf, s1, 0.0, gain=0.75, pan=-0.35)
    place(buf, s2, 0.0, gain=0.75, pan=0.35)
    buf = stereo_reverb(buf, wet=0.30, taps_scale=0.95, lpf_hz=3200)
    return master(buf, target_peak=0.64, drive=1.30, fade_out_s=0.08)


def enhance_existing(name: str, target_peak: float, drive: float = 1.32, bass_boost: float = 0.0) -> None:
    src = backup_once(name)
    if not src.is_file():
        return
    sig = read_wav(src)
    if bass_boost > 0:
        sig = sig + lp(sig, 145, 2) * bass_boost
    out = master(sig, target_peak=target_peak, drive=drive, fade_out_s=0.03)
    write_wav(SFX_DIR / f"{name}.wav", out)


def main() -> None:
    SFX_DIR.mkdir(parents=True, exist_ok=True)
    # Backup files we replace
    for name in [
        "impact", "impact_2", "heavy", "heavy_2",
        "directRush", "direct", "directHeavy", "break", "finish",
        "trap", "spell", "summon", "boss",
        "impact_earth", "heavy_earth", "impact_water", "heavy_water",
        "impact_fire", "heavy_fire", "impact_wind", "heavy_wind",
        "impact_light", "heavy_light", "impact_dark", "heavy_dark",
        "impact_divine", "heavy_divine",
    ]:
        backup_once(name)

    # New cues
    write_wav(SFX_DIR / "attackDash.wav", synth_attack_dash(1001))
    write_wav(SFX_DIR / "attackDash_2.wav", synth_attack_dash(1002))
    write_wav(SFX_DIR / "directDeclare.wav", synth_direct_declare())
    write_wav(SFX_DIR / "preBreak.wav", synth_pre_break())
    write_wav(SFX_DIR / "portraitCharge.wav", synth_portrait_charge())
    write_wav(SFX_DIR / "portraitBurst.wav", synth_portrait_burst())
    write_wav(SFX_DIR / "negate.wav", synth_negate())
    write_wav(SFX_DIR / "bossCutIn.wav", synth_boss_cutin())
    write_wav(SFX_DIR / "fusionVortex.wav", synth_fusion_vortex())

    # Upgraded core combat cues
    write_wav(SFX_DIR / "impact.wav", synth_impact(2101, heavy=False))
    write_wav(SFX_DIR / "impact_2.wav", synth_impact(2102, heavy=False))
    write_wav(SFX_DIR / "heavy.wav", synth_impact(2201, heavy=True))
    write_wav(SFX_DIR / "heavy_2.wav", synth_impact(2202, heavy=True))
    write_wav(SFX_DIR / "directRush.wav", synth_direct_rush())
    write_wav(SFX_DIR / "direct.wav", synth_direct_hit(heavy=False))
    write_wav(SFX_DIR / "directHeavy.wav", synth_direct_hit(heavy=True))
    write_wav(SFX_DIR / "break.wav", synth_break())
    write_wav(SFX_DIR / "finish.wav", synth_finish())
    write_wav(SFX_DIR / "trap.wav", synth_trap())

    # Tasteful presence/weight polish on existing good cues (keep original character!)
    enhance_existing("spell", target_peak=0.46, drive=1.28)
    enhance_existing("summon", target_peak=0.52, drive=1.30, bass_boost=0.22)
    enhance_existing("boss", target_peak=0.66, drive=1.36, bass_boost=0.35)
    for attr in ["earth", "water", "fire", "wind", "light", "dark", "divine"]:
        enhance_existing(f"impact_{attr}", target_peak=0.64, drive=1.35, bass_boost=0.35)
        enhance_existing(f"heavy_{attr}", target_peak=0.76, drive=1.45, bass_boost=0.48)

    # Print summary table
    print("=== Upgraded & New Duel SFX Summary ===")
    report = [
        "attackDash", "attackDash_2", "directDeclare", "directRush",
        "impact", "impact_2", "heavy", "heavy_2",
        "direct", "directHeavy", "preBreak", "break",
        "portraitCharge", "portraitBurst", "finish",
        "trap", "spell", "summon", "boss", "negate", "bossCutIn", "fusionVortex",
    ]
    for name in report:
        p = SFX_DIR / f"{name}.wav"
        arr = read_wav(p)
        pk = float(np.max(np.abs(arr)))
        rms = float(np.sqrt(np.mean(arr ** 2)))
        print(f"  {name:18s} {arr.shape[0]/SR:5.2f}s  pk={pk:.2f}  rms={rms:.3f}  {p.stat().st_size/1024:6.1f} KB")


if __name__ == "__main__":
    main()
