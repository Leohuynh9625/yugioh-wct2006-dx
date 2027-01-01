import { RATE, renderCue, finalBlowRoom } from "./duel_sfx.js";

/**
 * Soft V2 WAV effects with procedural WebAudio fallback for WCT 2006 HD.
 */

// Linear trims for 400 ms momentary loudness at the default SFX volume.
// Keep card handling softer than combat, with a small lift for finishers.
const CUE_LEVELS = {
  draw: 1.54, flip: 1.34, set: .94, reveal: .8, phase: 1.18,
  spell: 1, trap: .94, chain: .8, battle: .87,
  summon: .93, special: .9, boss: .79, ritual: .76,
  impact: .86, heavy: .85, break: .83,
  directRush: 1.24, direct: 1.12, directHeavy: 1.26, finish: 1.3,
};

const VARIANTS = { draw: 3, discard: 2, set: 2, flip: 2, impact: 2, heavy: 2, attackDash: 2 };
const ATTRIBUTES = ["earth", "water", "fire", "wind", "light", "dark", "divine"];
const SUMMON_KINDS = ["fusion", "synchro", "xyz", "pendulum", "link"];
const SCREENS = ["hub", "campaign", "deck", "shop", "gallery", "arena", "settings", "duel"];
const ESSENTIAL_SAMPLE_KEYS = [
  "hover", "click",
  "draw", "set", "flip", "reveal", "phase", "battle",
  "summon", "special", "boss", "spell", "trap", "chain",
  "attackDash", "directDeclare", "directRush",
  "impact", "heavy", "direct", "directHeavy",
  "preBreak", "break", "portraitCharge", "portraitBurst", "finish",
  "negate", "land", "landHeavy", "landBoss",
  "tributeSoul", "banish", "lpTick", "recover",
];
const SAMPLE_KEYS = [
  ...ESSENTIAL_SAMPLE_KEYS,
  ...SCREENS.map(screen => `screen_${screen}`),
  "ritual", "shuffle", "handShuffle", "discard", "mill", "packRip", "packRare",
  "victory", "defeat", "controlSteal", "equipAttach",
  "pharaohReady", "pharaohAwaken", "bossCutIn", "fusionVortex", ...SUMMON_KINDS,
  ...Object.entries(VARIANTS).flatMap(([key, count]) =>
    Array.from({ length: count - 1 }, (_, i) => `${key}_${i + 2}`)),
  ...ATTRIBUTES.flatMap(attr => [`impact_${attr}`, `heavy_${attr}`]),
];
const UNIQUE_SAMPLE_KEYS = [...new Set(SAMPLE_KEYS)];
const ESSENTIAL_SET = new Set(ESSENTIAL_SAMPLE_KEYS);
const MAX_ACTIVE_VOICES = 14;
const CUE_COOLDOWN_MS = {
  lpTick: 35,
  recover: 40,
  break: 55,
  preBreak: 70,
  impact: 45,
  heavy: 55,
  attackDash: 70,
  draw: 40,
  flip: 35,
  set: 40,
};

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.volume = 0.65;
    this.lastHoverAt = 0;
    this.cues = new Map();
    this.samples = new Map();
    this.rawBuffers = new Map();
    this.variantIndex = new Map();
    this.lastPlayedAt = new Map();
    this.activeVoices = 0;
    this.sfxBus = null;
    this._fetchPromise = null;
    this._fetchDone = false;
    this._decoding = false;
    this.samplesReady = null;
  }

  _canSpawnVoice(key) {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const cooldown = CUE_COOLDOWN_MS[key] || 0;
    if (cooldown > 0) {
      const last = this.lastPlayedAt.get(key) || 0;
      if (now - last < cooldown) return false;
      this.lastPlayedAt.set(key, now);
    }
    if (this.activeVoices >= MAX_ACTIVE_VOICES && key !== "finish" && key !== "portraitBurst") {
      return false;
    }
    return true;
  }

  _trackVoice(voice) {
    this.activeVoices++;
    voice.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    };
  }

  // Fetch WAV bytes into memory EVEN when muted (without creating AudioContext)
  // so unmuting or first combat impact has zero network latency.
  async preload({ essentialOnly = false, onProgress = null, timeoutMs = 8000 } = {}) {
    if (typeof fetch !== "function") return { loaded: 0, total: 0 };
    const keys = essentialOnly ? ESSENTIAL_SAMPLE_KEYS : UNIQUE_SAMPLE_KEYS;
    let done = 0;
    const total = keys.length;
    const pending = keys.filter((k) => !this.samples.has(k) && !this.rawBuffers.has(k));
    done = total - pending.length;
    onProgress?.(done, total);
    if (!pending.length) {
      if (this.ctx) await this._decodeRawBuffers(this.ctx, keys);
      return { loaded: total, total };
    }

    let idx = 0;
    const deadline = Date.now() + timeoutMs;
    const worker = async () => {
      while (idx < pending.length && Date.now() < deadline) {
        const key = pending[idx++];
        try {
          const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
          const t = ctrl ? setTimeout(() => ctrl.abort(), 3500) : null;
          const response = await fetch(`/assets/sfx/${key}.wav`, ctrl ? { signal: ctrl.signal } : undefined);
          if (t) clearTimeout(t);
          if (!response.ok) {
            done++;
            onProgress?.(done, total);
            continue;
          }
          const ab = await response.arrayBuffer();
          this.rawBuffers.set(key, ab);
          if (this.ctx) {
            try {
              const buffer = await this.ctx.decodeAudioData(ab.slice(0));
              this.samples.set(key, buffer);
              this.rawBuffers.delete(key);
            } catch {
              // Keep procedural fallback
            }
          }
        } catch {
          // Offline/timeout/missing: leave this key on procedural fallback
        }
        done++;
        onProgress?.(done, total);
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    return { loaded: done, total };
  }

  async _decodeRawBuffers(ctx, keys = UNIQUE_SAMPLE_KEYS) {
    if (this._decoding || !ctx) return;
    this._decoding = true;
    try {
      for (const key of keys) {
        if (this.samples.has(key)) continue;
        const ab = this.rawBuffers.get(key);
        if (!ab) continue;
        try {
          const buffer = await ctx.decodeAudioData(ab.slice(0));
          this.samples.set(key, buffer);
          this.rawBuffers.delete(key);
        } catch {
          this.rawBuffers.delete(key);
        }
      }
    } finally {
      this._decoding = false;
    }
  }

  isEssentialReady() {
    let count = 0;
    for (const k of ESSENTIAL_SAMPLE_KEYS) {
      if (this.samples.has(k) || this.rawBuffers.has(k)) count++;
    }
    return count >= Math.floor(ESSENTIAL_SAMPLE_KEYS.length * 0.85);
  }

  // Decode ahead of playback, limiting concurrent requests to the local server.
  // Never replay a late sample over the synth that already covered its event.
  async _preloadSamples(ctx) {
    await this._decodeRawBuffers(ctx, ESSENTIAL_SAMPLE_KEYS);
    await this.preload({ essentialOnly: true, timeoutMs: 6000 });
    await this._decodeRawBuffers(ctx, UNIQUE_SAMPLE_KEYS);
    void this.preload({ essentialOnly: false, timeoutMs: 12000 });
    this._fetchDone = true;
  }

  _prepareCtx() {
    if (this.ctx || this.muted || typeof window === "undefined") return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
    } catch {
      return;
    }
    this.samplesReady = this._preloadSamples(this.ctx);
  }

  _ensureCtx() {
    if (this.muted) return null;
    this._prepareCtx();
    if (!this.ctx) return null;
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setMuted(m) {
    this.muted = Boolean(m);
    this._prepareCtx();
    this._syncSfxVolume();
    if (typeof bgm !== "undefined") bgm.refreshPlayback();
  }

  setVolume(v) {
    const n = Number(v);
    this.volume = Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0.65;
    this._syncSfxVolume();
  }

  _gain(level = 0.25) {
    const ctx = this._ensureCtx();
    if (!ctx) return null;
    const g = ctx.createGain();
    g.gain.value = level;
    g.connect(this._output(ctx));
    return { ctx, g };
  }

  hover() {
    const now = performance.now();
    if (now - this.lastHoverAt < 55) return;
    this.lastHoverAt = now;
    if (this._playSample("hover")) return;
    const node = this._gain(.74);
    if (!node) return;
    const { ctx, g } = node;
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(620, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.045);
    g.gain.setValueAtTime(g.gain.value, ctx.currentTime + 0.023);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.05);
    osc.connect(g);
    osc.start();
    osc.stop(ctx.currentTime + 0.055);
  }

  click() {
    if (this._playSample("click")) return;
    const node = this._gain(.56);
    if (!node) return;
    const { ctx, g } = node;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(520, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(320, ctx.currentTime + 0.07);
    g.gain.setValueAtTime(g.gain.value, ctx.currentTime + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
    osc.connect(g);
    osc.start();
    osc.stop(ctx.currentTime + 0.085);
  }

  _syncSfxVolume() {
    if (this.sfxBus) this.sfxBus.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, .005);
  }

  getEffectsOutput() {
    const ctx = this._ensureCtx();
    return ctx ? this._output(ctx) : null;
  }

  _output(ctx) {
    if (!this.sfxBus) {
      this.sfxBus = ctx.createGain();
      this.sfxBus.gain.value = this.volume;
      // Preserve short attacks even after silence. Only soften overlapping peaks.
      const limiter = ctx.createWaveShaper();
      limiter.curve = Float32Array.from({ length: 4097 }, (_, i) => {
        const x = i / 2048 - 1;
        const excess = Math.abs(x) - .68;
        return excess <= 0 ? x : Math.sign(x) * (.68 + .28 * Math.tanh(excess / .28));
      });
      this.sfxBus.connect(limiter);
      limiter.connect(ctx.destination);
    }
    return this.sfxBus;
  }

  _playSample(key, durationMs, gainScale = 1) {
    if (this.muted) return false;
    if (!this._canSpawnVoice(key)) return true;
    const count = VARIANTS[key];
    let buffer;
    if (count) {
      const index = this.variantIndex.get(key) || 0;
      buffer = this.samples.get(index ? `${key}_${index + 1}` : key);
      if (buffer || this.samples.has(key)) this.variantIndex.set(key, (index + 1) % count);
    }
    buffer ??= this.samples.get(key);
    if (!buffer) return false;
    const ctx = this._ensureCtx();
    if (!ctx) return false;
    const voice = ctx.createBufferSource();
    voice.buffer = buffer;
    if (durationMs > 0) {
      const rawRate = (buffer.duration * 1000) / durationMs;
      voice.playbackRate.value = Math.max(0.55, Math.min(2.2, rawRate));
    }
    this._trackVoice(voice);
    if (gainScale !== 1) {
      const g = ctx.createGain();
      g.gain.value = Math.max(0, Math.min(1.5, gainScale));
      voice.connect(g);
      g.connect(this._output(ctx));
    } else {
      voice.connect(this._output(ctx));
    }
    voice.start();
    return true;
  }

  _cue(name) {
    if (this._playSample(name)) return;
    const ctx = this._ensureCtx();
    if (!ctx) return;
    if (!this.cues.has(name)) {
      const samples = renderCue(name);
      const buffer = ctx.createBuffer(1, samples.length, RATE);
      buffer.copyToChannel(samples, 0);
      this.cues.set(name, buffer);
    }
    const voice = ctx.createBufferSource();
    voice.buffer = this.cues.get(name);
    voice.playbackRate.value = .98 + Math.random() * .04;
    const gain = ctx.createGain();
    gain.gain.value = CUE_LEVELS[name];
    voice.connect(gain);
    gain.connect(this._output(ctx));
    voice.start();
  }

  draw() { this._cue("draw"); }
  setCard() { this._cue("set"); }
  discard() { if (!this._playSample("discard")) this.cardFlip(); }
  mill() { if (!this._playSample("mill")) this.cardFlip(); }
  handShuffle(gatherMs = 300) {
    const durationMs = Math.min(300, gatherMs);
    if (!this._playSample("handShuffle", durationMs)) this.shuffle(durationMs, 4);
  }

  // Triggered on board contact, independent of the summon sound at launch.
  summonLand(force = 0) {
    const key = force >= .65 ? "landBoss" : force > 0 ? "landHeavy" : "land";
    if (this._playSample(key)) return;
    const node = this._gain(.47 + .22 * force);
    if (!node) return;
    const { ctx, g } = node;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(245, t);
    osc.frequency.exponentialRampToValueAtTime(72 - 24 * force, t + .05);
    g.gain.exponentialRampToValueAtTime(.0001, t + .32 + .14 * force);
    osc.connect(g);
    osc.start(t);
    osc.stop(t + .47);
  }

  ritualSummon() { this._cue("ritual"); }

  shuffle(durationMs, packets) {
    if (this._playSample("shuffle", durationMs)) return;
    const node = this._gain(1.15);
    if (!node) return;
    const { ctx, g } = node;
    const length = Math.ceil(ctx.sampleRate * durationMs / 1000);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    const rustle = (at, seconds, volume, pitch) => {
      const start = Math.floor(length * at);
      const n = Math.min(length - start, Math.floor(ctx.sampleRate * seconds));
      for (let i = 0; i < n; i++) {
        const t = i / ctx.sampleRate;
        const noise = Math.random() * 2 - 1;
        const tap = Math.sin(2 * Math.PI * pitch * t);
        data[start + i] += volume * (0.65 * noise + 0.35 * tap) * (1 - i / n) ** 3;
      }
    };
    rustle(0.08, 0.12, 0.32, 260);
    for (let i = 0; i < packets; i++) {
      rustle(0.42 + 0.30 * i / (packets - 1), 0.036, 0.62, 460 + (i % 2) * 120);
    }
    rustle(0.93, 0.055, 0.85, 180);
    const src = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 5200;
    src.buffer = buffer;
    src.connect(filter);
    filter.connect(g);
    src.start();
  }

  summon(isBoss = false) { this._cue(isBoss ? "boss" : "summon"); }

  activateSpell() { this._cue("spell"); }

  activateTrap() { this._cue("trap"); }

  directRush() { this._cue("directRush"); }
  directDeclare() {
    if (this._playSample("directDeclare")) return;
    this._cue("battle");
  }
  attackDash(durationMs) {
    if (this._playSample("attackDash", durationMs)) return;
    this._cue("directRush");
  }
  preBreak() {
    if (this._playSample("preBreak")) return;
    const node = this._gain(0.24);
    if (!node) return;
    const { ctx, g } = node;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(2200, t);
    osc.frequency.exponentialRampToValueAtTime(4200, t + 0.16);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    osc.connect(g);
    osc.start(t);
    osc.stop(t + 0.19);
  }
  negate() {
    if (this._playSample("negate")) return;
    this._cue("chain");
  }
  portraitCharge(durationMs) {
    if (this._playSample("portraitCharge", durationMs)) return;
    const node = this._gain(0.28);
    if (!node) return;
    const { ctx, g } = node;
    const dur = Math.max(0.2, Math.min(2.0, (durationMs || 770) / 1000));
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(68, t);
    osc.frequency.exponentialRampToValueAtTime(280, t + dur);
    g.gain.setValueAtTime(0.02, t);
    g.gain.linearRampToValueAtTime(0.32, t + dur);
    osc.connect(g);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }
  portraitBurst() {
    if (this._playSample("portraitBurst")) return;
    this._cue("finish");
  }
  directHit(heavy = false) { this._cue(heavy ? "directHeavy" : "direct"); }

  attackImpact(heavy = false, attribute = "") {
    const key = heavy ? "heavy" : "impact";
    const attr = String(attribute).toLowerCase();
    if (ATTRIBUTES.includes(attr) && this._playSample(`${key}_${attr}`)) return;
    this._cue(key);
  }

  shatter() { this._cue("break"); }

  lpTick(recover = false) {
    if (this._playSample(recover ? "recover" : "lpTick")) return;
    const node = this._gain(.2);
    if (!node) return;
    const { ctx, g } = node;
    const osc = ctx.createOscillator();
    osc.type = "square";
    osc.frequency.value = 1180;
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.03);
    osc.connect(g);
    osc.start();
    osc.stop(ctx.currentTime + 0.035);
  }

  packRip(isRare = false) {
    if (this._playSample(isRare ? "packRare" : "packRip")) return;
    const node = this._gain(.43);
    if (!node) return;
    const { ctx, g } = node;
    const t = ctx.currentTime;
    const notes = isRare ? [523.25, 659.25, 783.99, 1046.5, 1318.5] : [440, 554.37, 659.25];
    notes.forEach((f, i) => {
      const osc = ctx.createOscillator();
      osc.type = isRare ? "triangle" : "sine";
      osc.frequency.setValueAtTime(f, t + i * 0.06);
      osc.connect(g);
      osc.start(t + i * 0.06);
      osc.stop(t + i * 0.06 + 0.28);
    });
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
  }

  victory(won = true) {
    if (this._playSample(won ? "victory" : "defeat")) return;
    const node = this._gain(.55);
    if (!node) return;
    const { ctx, g } = node;
    const t = ctx.currentTime;
    const notes = won ? [392, 493.88, 587.33, 783.99] : [330, 293.66, 261.63, 196];
    notes.forEach((f, i) => {
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(f, t + i * 0.12);
      osc.connect(g);
      osc.start(t + i * 0.12);
      osc.stop(t + i * 0.12 + 0.4);
    });
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
  }

  phaseSlash(isBattle = false) { this._cue(isBattle ? "battle" : "phase"); }

  cutIn() {
    const node = this._gain(0.24);
    if (!node) return;
    const { ctx, g } = node;
    const t = ctx.currentTime;
    [220, 329.63, 440, 659.25].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = i === 0 ? "sawtooth" : "triangle";
      osc.frequency.setValueAtTime(freq, t + i * 0.02);
      og.gain.setValueAtTime(0.24, t + i * 0.02);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.52);
      osc.connect(og);
      og.connect(this._output(ctx));
      osc.start(t + i * 0.02);
      osc.stop(t + 0.55);
    });
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
  }

  cardFlip() { this._cue("flip"); }

  tributeSoul() {
    if (this._playSample("tributeSoul")) return;
    const node = this._gain(.53);
    if (!node) return;
    const { ctx, g } = node;
    const t = ctx.currentTime;
    [392, 523.25, 659.25].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t + i * 0.05);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.4, t + 0.35);
      osc.connect(g);
      osc.start(t + i * 0.05);
      osc.stop(t + 0.38);
    });
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
  }

  specialSummon(isFusion = false, kind = "") {
    const type = String(kind).toLowerCase();
    if (SUMMON_KINDS.includes(type) && this._playSample(type)) return;
    this._cue(isFusion ? "boss" : "special");
  }

  banish() {
    if (this._playSample("banish")) return;
    const node = this._gain(.49);
    if (!node) return;
    const { ctx, g } = node;
    const t = ctx.currentTime;
    const sub = ctx.createOscillator();
    sub.type = "sawtooth";
    sub.frequency.setValueAtTime(480, t);
    sub.frequency.exponentialRampToValueAtTime(62, t + 0.42);
    sub.connect(g);
    sub.start(t);
    sub.stop(t + 0.44);
    const shimmer = ctx.createOscillator();
    shimmer.type = "sine";
    shimmer.frequency.setValueAtTime(980, t);
    shimmer.frequency.exponentialRampToValueAtTime(220, t + 0.36);
    shimmer.connect(g);
    shimmer.start(t);
    shimmer.stop(t + 0.38);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
  }

  reveal() { this._cue("reveal"); }

  controlSteal() {
    if (this._playSample("controlSteal")) return;
    const node = this._gain(.68);
    if (!node) return;
    const { ctx, g } = node;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(340, t);
    osc.frequency.exponentialRampToValueAtTime(920, t + 0.22);
    osc.frequency.exponentialRampToValueAtTime(640, t + 0.42);
    osc.connect(g);
    osc.start(t);
    osc.stop(t + 0.44);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
  }

  fusionVortex() {
    if (this._playSample("fusionVortex")) return;
    const node = this._gain(.5);
    if (!node) return;
    const { ctx, g } = node;
    const t = ctx.currentTime;
    [220, 330].forEach((base, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? "sawtooth" : "triangle";
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(base * 3.8, t + 0.72);
      osc.connect(g);
      osc.start(t);
      osc.stop(t + 0.75);
    });
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
  }

  bossCutIn() {
    if (this._playSample("bossCutIn")) return;
    const node = this._gain(.59);
    if (!node) return;
    const { ctx, g } = node;
    const t = ctx.currentTime;
    const sub = ctx.createOscillator();
    sub.type = "sine";
    sub.frequency.setValueAtTime(118, t);
    sub.frequency.exponentialRampToValueAtTime(34, t + 0.55);
    sub.connect(g);
    sub.start(t);
    sub.stop(t + 0.58);
    [261.63, 329.63, 392.0, 523.25].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(f, t + i * 0.035);
      og.gain.setValueAtTime(0.13, t + i * 0.035);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.75);
      osc.connect(og);
      og.connect(this._output(ctx));
      osc.start(t + i * 0.035);
      osc.stop(t + 0.78);
    });
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.75);
  }

  chainClank() { this._cue("chain"); }

  finalBlow(returnMs) {
    // finish.wav already includes pre-baked stereo room reflections so we avoid
    // synchronous JS convolution/delay-line computation on the explosion frame.
    if (returnMs == null) return this._cue("finish");
    if (returnMs <= 0) return;
    const sample = this.samples.get("finish");
    if (sample) {
      if (this.muted) return;
      const ctx = this._ensureCtx();
      if (!ctx) return;
      const voice = ctx.createBufferSource();
      voice.buffer = sample;
      const gain = ctx.createGain();
      const t = ctx.currentTime;
      const playSec = Math.min(sample.duration, Math.max(0.45, returnMs / 1000));
      gain.gain.setValueAtTime(1.0, t);
      gain.gain.setValueAtTime(1.0, t + Math.max(0.05, playSec - 0.18));
      gain.gain.linearRampToValueAtTime(0.0001, t + playSec);
      voice.connect(gain);
      gain.connect(this._output(ctx));
      this._trackVoice(voice);
      voice.start(t);
      voice.stop(t + playSec + 0.02);
      return;
    }
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const rate = RATE;
    const seconds = returnMs / 1000;
    const buffer = ctx.createBuffer(1, Math.max(1, Math.round(rate * seconds)), rate);
    buffer.copyToChannel(finalBlowRoom(renderCue("finish"), rate, 0, seconds), 0);
    const voice = ctx.createBufferSource();
    voice.buffer = buffer;
    this._trackVoice(voice);
    voice.connect(this._output(ctx));
    voice.start();
  }

  equipAttach() {
    if (this._playSample("equipAttach")) return;
    const node = this._gain(.52);
    if (!node) return;
    const { ctx, g } = node;
    const t = ctx.currentTime;
    [440, 659.25, 880, 1318.5].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = i % 2 === 0 ? "triangle" : "sine";
      osc.frequency.setValueAtTime(freq, t + i * 0.045);
      osc.connect(g);
      osc.start(t + i * 0.045);
      osc.stop(t + i * 0.045 + 0.22);
    });
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.44);
  }

  pharaohReady() {
    if (this._playSample("pharaohReady")) return;
    const node = this._gain(.39);
    if (!node) return;
    const { ctx, g } = node;
    const t = ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t + i * 0.055);
      osc.connect(g);
      osc.start(t + i * 0.055);
      osc.stop(t + i * 0.055 + 0.34);
    });
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.62);
  }

  pharaohAwaken() {
    if (this._playSample("pharaohAwaken")) return;
    const node = this._gain(0.28);
    if (!node) return;
    const { ctx, g } = node;
    const t = ctx.currentTime;
    [146.83, 220, 293.66, 440, 587.33, 880].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = i < 2 ? "sawtooth" : "triangle";
      osc.frequency.setValueAtTime(freq * 0.96, t + i * 0.035);
      osc.frequency.exponentialRampToValueAtTime(freq, t + i * 0.035 + 0.14);
      og.gain.setValueAtTime(i < 2 ? 0.24 : 0.19, t + i * 0.035);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.95);
      osc.connect(og);
      og.connect(this._output(ctx));
      osc.start(t + i * 0.035);
      osc.stop(t + 1.0);
    });
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.95);
  }

  /**
   * Tailored procedural transition stingers so switching menus or entering duels
   * feels seamless and masks any BGM crossfade / filter sweep.
   */
  screenTransition(screenName) {
    if (this._playSample(SCREENS.includes(screenName) ? `screen_${screenName}` : "screen_hub")) return;
    // Match the different noise and tone envelopes across menu transitions.
    const levels = { campaign: 1.65, deck: 5.8, shop: 1.65, gallery: 3.4,
      arena: 3, settings: 8.2, duel: 1.25, hub: 3.8 };
    const node = this._gain(Object.hasOwn(levels, screenName) ? levels[screenName] : levels.hub);
    if (!node) return;
    const { ctx, g } = node;
    const t = ctx.currentTime;

    const makeNoiseBurst = (dur, startFreq, endFreq, q = 2.0, amp = 0.25, delay = 0) => {
      const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        const p = i / len;
        data[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * p);
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.Q.value = q;
      filter.frequency.setValueAtTime(startFreq, t + delay);
      filter.frequency.exponentialRampToValueAtTime(endFreq, t + delay + dur);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(amp, t + delay);
      ng.gain.exponentialRampToValueAtTime(0.001, t + delay + dur + 0.02);
      src.connect(filter);
      filter.connect(ng);
      ng.connect(g);
      src.start(t + delay);
    };

    const tone = (type, f0, f1, dur, amp = 0.14, delay = 0) => {
      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f0, t + delay);
      if (f1 && f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, t + delay + dur);
      og.gain.setValueAtTime(0.0001, t + delay);
      og.gain.linearRampToValueAtTime(amp, t + delay + Math.min(0.025, dur * 0.2));
      og.gain.exponentialRampToValueAtTime(0.001, t + delay + dur);
      osc.connect(og);
      og.connect(g);
      osc.start(t + delay);
      osc.stop(t + delay + dur + 0.03);
    };

    switch (screenName) {
      case "campaign":
        // Steel blade shimmer + deep gong swell
        makeNoiseBurst(0.22, 1800, 6200, 3.5, 0.26, 0);
        tone("triangle", 110, 82, 0.55, 0.26, 0.02);
        tone("sine", 220, 214, 0.5, 0.14, 0.03);
        tone("sawtooth", 587.33, 523.25, 0.28, 0.06, 0.04);
        break;
      case "deck":
        // Crisp 3-card riffle swoosh
        makeNoiseBurst(0.075, 1600, 3400, 1.8, 0.3, 0);
        makeNoiseBurst(0.075, 1900, 3900, 1.8, 0.28, 0.055);
        makeNoiseBurst(0.09, 2200, 4400, 1.6, 0.24, 0.11);
        tone("triangle", 392, 523.25, 0.18, 0.1, 0.08);
        break;
      case "shop":
        // Shimmering coin/crystal arpeggio
        [783.99, 1046.5, 1318.5, 1567.98].forEach((f, i) => {
          tone("sine", f, f * 1.005, 0.28, 0.13, i * 0.045);
        });
        makeNoiseBurst(0.18, 4200, 7600, 4.0, 0.08, 0.02);
        break;
      case "gallery":
        // Warm page turn + glass chime
        makeNoiseBurst(0.16, 900, 2300, 1.2, 0.24, 0);
        tone("sine", 659.25, 659.25, 0.34, 0.12, 0.05);
        tone("triangle", 987.77, 987.77, 0.28, 0.07, 0.09);
        break;
      case "arena":
        // Stadium horn pulse + crisp snare accent
        tone("sawtooth", 146.83, 146.83, 0.42, 0.12, 0);
        tone("sawtooth", 220, 220, 0.42, 0.1, 0.01);
        tone("triangle", 293.66, 293.66, 0.38, 0.09, 0.02);
        makeNoiseBurst(0.1, 1400, 3000, 1.4, 0.22, 0.02);
        break;
      case "settings":
        // Tactile mechanical switch + clean sweep
        tone("square", 640, 420, 0.055, 0.09, 0);
        makeNoiseBurst(0.12, 1200, 600, 2.2, 0.14, 0.02);
        break;
      case "duel":
        // Dramatic whoosh riser + sub-bass drop into Duel Start
        makeNoiseBurst(0.38, 320, 5200, 1.6, 0.34, 0);
        tone("sine", 130, 36, 0.65, 0.38, 0.16);
        tone("sawtooth", 146.83, 73.42, 0.46, 0.14, 0.16);
        tone("triangle", 293.66, 440, 0.32, 0.12, 0.04);
        break;
      case "hub":
      default:
        // Soft return chime + warm air sweep
        makeNoiseBurst(0.14, 2400, 900, 1.5, 0.14, 0);
        tone("triangle", 523.25, 392, 0.26, 0.11, 0.01);
        tone("sine", 659.25, 523.25, 0.28, 0.08, 0.05);
        break;
    }
  }
}

// =====================================================================
// Dynamic BGM Engine (6 menu + 3 eras × 3 tiers + 4 special tracks)
// Supports .ogg / .mp3 / .wav files in public/assets/bgm/
// with zero hard-cuts, EQ filter sweeps, transition ducking, and
// 132 BPM bar-aligned monotonic escalation (Battle -> Keycard -> Climax).
// =====================================================================

const DUEL_BPM = 132;
const DUEL_BAR_SEC = (60 / DUEL_BPM) * 4; // ~1.818s per 4/4 bar
const TIER_NAMES = ["battle", "keycard", "climax"];

const MENU_PROFILES = {
  hub:      { track: "menu_main",   cutoff: 18000, gain: 1.00, fade: 0.9 },
  tournament: { track: "menu_tournament", cutoff: 18000, gain: 0.95, fade: 1.15 },
  campaign: { track: "menu_campaign", cutoff: 18000, gain: 0.90, fade: 1.0 },
  arena:    { track: "menu_arena", cutoff: 18000, gain: 0.94, fade: 1.0 },
  settings: { track: "menu_main",   cutoff: 1450,  gain: 0.56, fade: 0.4 },
  deck:     { track: "menu_lounge", cutoff: 16000, gain: 0.88, fade: 1.15 },
  shop:     { track: "menu_shop",   cutoff: 19000, gain: 0.94, fade: 1.15 },
  gallery:  { track: "menu_lounge", cutoff: 4200,  gain: 0.80, fade: 1.0 },
};

const SPECIAL_LABELS = {
  special_finals: "GRAND FINALS",
  special_glitch: "GLITCH BOSS",
  special_final_boss: "FINAL BOSS",
  special_atem: "PHARAOH ATEM",
};

function duelTheme({ mode, isTournament, tournamentRoundLabel, cpuOpponent, playerDeck }) {
  if (mode === "puzzle") return null;
  if (isTournament && tournamentRoundLabel === "GRAND FINALS") return "special_finals";
  if (cpuOpponent?.isGlitchBoss || (mode === "spectate" && playerDeck?.isGlitchBoss)) return "special_glitch";
  // Envoy of Chaos is explicitly the WCT 2006 final boss, independent of AI tier.
  if (mode === "cpu" && !isTournament && cpuOpponent?.id === "cpu_chaos") return "special_final_boss";
  return null;
}

const ERA_EQ = {
  MR1: { lowGain: 1.0,  highGain: 0.0, cutoff: 18500 },
  MR2: { lowGain: 0.5,  highGain: 2.2, cutoff: 19500 },
  MR5: { lowGain: 2.8,  highGain: 2.8, cutoff: 20000 },
};

class BgmManager {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.filter = null;
    this.lowShelf = null;
    this.highShelf = null;
    this.volume = 0.45;
    this.enabled = true;
    this.duckMult = 1.0;

    this.manifest = null;
    this.manifestPromise = null;
    this.probeCache = new Map();

    // Two-deck crossfade slots (supports both WebAudio and fallback HTMLAudio)
    this.decks = [null, null]; // { slot, el, srcNode, gainNode, trackId, url, fadeRaf }
    this.activeSlot = -1;

    this.mode = "idle"; // "idle" | "menu" | "loading" | "duel"
    this.duelTheme = null;
    this.requestId = 0; // Only the latest screen or duel cue may start playback.
    this.currentScreen = "hub";
    this.duelEra = "MR5";
    this.duelTier = 0; // 0: battle, 1: keycard, 2: climax
    this.activeLabel = "";
    this.onStateChange = null;
    this._unlocked = false;
  }

  _ensureGraph() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        this.ctx = new AC();
        this.lowShelf = this.ctx.createBiquadFilter();
        this.lowShelf.type = "lowshelf";
        this.lowShelf.frequency.value = 140;
        this.highShelf = this.ctx.createBiquadFilter();
        this.highShelf.type = "highshelf";
        this.highShelf.frequency.value = 3400;
        this.filter = this.ctx.createBiquadFilter();
        this.filter.type = "lowpass";
        this.filter.frequency.value = 18000;
        this.filter.Q.value = 0.7;
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0;

        this.lowShelf.connect(this.highShelf);
        this.highShelf.connect(this.filter);
        this.filter.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);
      } catch {
        return null;
      }
    }
    if (this.ctx.state === "suspended" && this._unlocked) {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock() {
    this._unlocked = true;
    const ctx = this._ensureGraph();
    if (ctx && ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    if (this.enabled && !sfx.muted) {
      const active = this.decks[this.activeSlot];
      if (active?.el && active.el.paused && active.el.src) {
        active.el.play().catch(() => {});
      } else if (this.mode === "menu" && !active) {
        this.enterMenuScreen(this.currentScreen, { silentFallback: true });
      }
    }
    this.syncOutput();
  }

  setVolume(v) {
    const n = Number(v);
    this.volume = Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0.45;
    this.syncOutput(0.18);
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    this.refreshPlayback();
  }

  refreshPlayback() {
    ++this.requestId;
    if (!this.enabled || sfx.muted) {
      this.syncOutput(0.25);
      setTimeout(() => {
        if (!this.enabled) {
          this.decks.forEach((d) => d?.el?.pause());
        }
      }, 280);
    } else if (this.mode === "menu") {
      this.enterMenuScreen(this.currentScreen, { silentFallback: true });
    } else if (this.mode === "duel") {
      const tierName = TIER_NAMES[this.duelTier] || "battle";
      this._playDuelTrack(this.duelEra, tierName, 0.45, false);
    } else {
      this.syncOutput(0.35);
    }
    this._emitState();
  }

  syncOutput(rampSec = 0.2) {
    const target = this.enabled && !sfx.muted ? this.volume * this.duckMult : 0;
    if (this.masterGain && this.ctx) {
      const t = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(t);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, t);
      this.masterGain.gain.linearRampToValueAtTime(target, t + Math.max(0.02, rampSec));
    }
    for (const deck of this.decks) {
      if (deck && !deck.gainNode) deck.el.volume = Math.min(1, target * deck.trackGain);
    }
    if (sfx.muted) {
      this.decks.forEach((d) => d?.el?.pause());
    } else if (this.enabled && this._unlocked && this.mode !== "idle") {
      const active = this.decks[this.activeSlot];
      if (active?.el?.paused && active.el.src) {
        active.el.play().catch(() => {});
      }
    }
  }

  duck(multiplier = 0.65, holdMs = 190, recoverMs = 420) {
    if (!this.enabled || sfx.muted || this.volume <= 0.001) return;
    if (this._duckTimer) clearTimeout(this._duckTimer);
    this.duckMult = Math.max(0.05, Math.min(1, multiplier));
    this.syncOutput(0.07);
    if (holdMs > 0) {
      this._duckTimer = setTimeout(() => {
        this._duckTimer = null;
        this.duckMult = 1.0;
        this.syncOutput(recoverMs / 1000);
      }, holdMs);
    }
  }

  _rampFilter(cutoff, eq = null, rampSec = 0.45) {
    const ctx = this._ensureGraph();
    if (!ctx || !this.filter) return;
    const t = ctx.currentTime;
    const c = Math.max(250, Math.min(20000, cutoff));
    this.filter.frequency.cancelScheduledValues(t);
    this.filter.frequency.setValueAtTime(this.filter.frequency.value, t);
    this.filter.frequency.exponentialRampToValueAtTime(c, t + Math.max(0.05, rampSec));
    if (eq && this.lowShelf && this.highShelf) {
      this.lowShelf.gain.cancelScheduledValues(t);
      this.lowShelf.gain.setValueAtTime(this.lowShelf.gain.value, t);
      this.lowShelf.gain.linearRampToValueAtTime(eq.lowGain, t + rampSec);
      this.highShelf.gain.cancelScheduledValues(t);
      this.highShelf.gain.setValueAtTime(this.highShelf.gain.value, t);
      this.highShelf.gain.linearRampToValueAtTime(eq.highGain, t + rampSec);
    }
  }

  async _loadManifest() {
    if (this.manifest) return this.manifest;
    if (!this.manifestPromise) {
      this.manifestPromise = (async () => {
        try {
          const resp = await fetch("/api/bgm/list", { cache: "no-store" });
          if (resp.ok) {
            const data = await resp.json();
            if (data && typeof data.tracks === "object") {
              this.manifest = data.tracks;
              return this.manifest;
            }
          }
        } catch {
          // Server may not have been restarted yet after adding /api/bgm/list; fall back to HEAD/range probe.
        }
        this.manifest = {};
        return this.manifest;
      })();
    }
    return this.manifestPromise;
  }

  async _resolveUrl(trackId) {
    const map = await this._loadManifest();
    if (Object.keys(map).length > 0) {
      return map[trackId] || null;
    }
    if (this.probeCache.has(trackId)) return this.probeCache.get(trackId);
    const exts = [".ogg", ".mp3", ".wav", ".m4a", ".flac"];
    for (const ext of exts) {
      const url = `/assets/bgm/${trackId}${ext}`;
      try {
        const r = await fetch(url, { method: "GET", headers: { Range: "bytes=0-0" } });
        if (r.ok || r.status === 206) {
          this.probeCache.set(trackId, url);
          return url;
        }
      } catch {
        // Ignore missing optional file
      }
    }
    this.probeCache.set(trackId, null);
    return null;
  }

  async _resolveDuelTrack(era, tierName) {
    const eraKey = String(era || "MR5").toLowerCase();
    const candidates = [
      `${eraKey}_${tierName}`,
      `mr1_${tierName}`,
      eraKey === "mr5" ? "mr2_battle" : null,
      `${eraKey}_battle`,
      "mr1_battle",
    ].filter(Boolean);

    for (const id of candidates) {
      const url = await this._resolveUrl(id);
      if (url) return { id, url, isFallback: id !== `${eraKey}_${tierName}` };
    }
    // Legacy compatibility if the user still uses public/assets/audio/duel.mp3
    const map = await this._loadManifest();
    if (map._legacy_duel) {
      return { id: "_legacy_duel", url: map._legacy_duel, isFallback: true };
    }
    if (!this.probeCache.has("_legacy_duel")) {
      try {
        const r = await fetch("/assets/audio/duel.mp3", { method: "GET", headers: { Range: "bytes=0-0" } });
        this.probeCache.set("_legacy_duel", r.ok || r.status === 206 ? "/assets/audio/duel.mp3" : null);
      } catch {
        this.probeCache.set("_legacy_duel", null);
      }
    }
    const leg = this.probeCache.get("_legacy_duel");
    return leg ? { id: "_legacy_duel", url: leg, isFallback: true } : null;
  }

  _buildDeck(slot, url, trackId) {
    const ctx = this._ensureGraph();
    const el = new Audio(url);
    el.loop = true;
    el.preload = "auto";
    let srcNode = null;
    let gainNode = null;
    if (ctx && this.lowShelf) {
      try {
        srcNode = ctx.createMediaElementSource(el);
        gainNode = ctx.createGain();
        gainNode.gain.value = 0;
        srcNode.connect(gainNode);
        gainNode.connect(this.lowShelf);
      } catch {
        srcNode = null;
        gainNode = null;
      }
    }
    return { slot, el, srcNode, gainNode, trackId, url, fadeTimer: null };
  }

  _disposeDeck(deck) {
    if (!deck) return;
    if (deck.fadeTimer) clearTimeout(deck.fadeTimer);
    try {
      deck.el.pause();
      deck.el.removeAttribute("src");
      deck.el.load();
    } catch {}
    try {
      deck.srcNode?.disconnect();
      deck.gainNode?.disconnect();
    } catch {}
  }

  _crossfadeTo(trackId, url, { fadeSec = 1.0, trackGain = 1.0, alignBarFromActive = false } = {}) {
    const cur = this.decks[this.activeSlot];
    if (cur && cur.url === url && cur.trackId === trackId) {
      cur.trackGain = trackGain;
      if (cur.gainNode && this.ctx) {
        const t = this.ctx.currentTime;
        cur.gainNode.gain.cancelScheduledValues(t);
        cur.gainNode.gain.setValueAtTime(cur.gainNode.gain.value, t);
        cur.gainNode.gain.linearRampToValueAtTime(trackGain, t + Math.max(0.15, fadeSec * 0.5));
      }
      this.syncOutput(0.25);
      return;
    }

    const nextSlot = this.activeSlot === 0 ? 1 : 0;
    const prevDeck = cur;
    const oldNext = this.decks[nextSlot];
    if (oldNext) this._disposeDeck(oldNext);

    const nextDeck = this._buildDeck(nextSlot, url, trackId);
    nextDeck.trackGain = trackGain;
    this.decks[nextSlot] = nextDeck;
    this.activeSlot = nextSlot;

    const seekToBar = () => {
      if (!alignBarFromActive || !prevDeck?.el || !Number.isFinite(prevDeck.el.currentTime) || prevDeck.el.currentTime <= 0) {
        return;
      }
      const phaseInBar = prevDeck.el.currentTime % DUEL_BAR_SEC;
      const dur = nextDeck.el.duration;
      const aligned = (Number.isFinite(dur) && dur > DUEL_BAR_SEC)
        ? (prevDeck.el.currentTime % dur)
        : phaseInBar;
      try { nextDeck.el.currentTime = Math.max(0, aligned); } catch {}
    };

    if (alignBarFromActive) {
      if (nextDeck.el.readyState >= 1) seekToBar();
      else nextDeck.el.addEventListener("loadedmetadata", seekToBar, { once: true });
    }
    // HTMLAudio without a gain node cannot schedule a fade. Avoid overlapping
    // full-volume tracks and set the new volume before syncOutput starts playback.
    if (prevDeck && !prevDeck.gainNode) prevDeck.el.pause();
    this.syncOutput(0.18);
    if (nextDeck.gainNode && this.ctx) {
      const t = this.ctx.currentTime;
      nextDeck.gainNode.gain.setValueAtTime(0.0001, t);
      nextDeck.gainNode.gain.linearRampToValueAtTime(trackGain, t + Math.max(0.08, fadeSec));
    }

    if (prevDeck) {
      if (prevDeck.fadeTimer) clearTimeout(prevDeck.fadeTimer);
      if (prevDeck.gainNode && this.ctx) {
        const t = this.ctx.currentTime;
        prevDeck.gainNode.gain.cancelScheduledValues(t);
        prevDeck.gainNode.gain.setValueAtTime(prevDeck.gainNode.gain.value, t);
        prevDeck.gainNode.gain.linearRampToValueAtTime(0.0001, t + Math.max(0.08, fadeSec));
      }
      const killRef = prevDeck;
      prevDeck.fadeTimer = setTimeout(() => {
        if (this.decks[killRef.slot] === killRef) {
          this._disposeDeck(killRef);
          this.decks[killRef.slot] = null;
        }
      }, Math.ceil(fadeSec * 1000) + 120);
    }
  }

  async enterMenuScreen(screenName, { silentFallback = false } = {}) {
    const request = ++this.requestId;
    const prof = MENU_PROFILES[screenName] || MENU_PROFILES.hub;
    this.mode = "menu";
    this.currentScreen = screenName;
    this.duckMult = 1.0;

    if (!this.enabled || sfx.muted) {
      this.activeLabel = `${prof.track.toUpperCase()} (MUTED)`;
      this._emitState();
      return;
    }

    let url = await this._resolveUrl(prof.track);
    let resolvedId = prof.track;
    if (!url && prof.track === "menu_shop") {
      url = await this._resolveUrl("menu_lounge");
      resolvedId = "menu_lounge";
    }
    if (!url && prof.track !== "menu_main") {
      url = await this._resolveUrl("menu_main");
      resolvedId = "menu_main";
    }
    if (request !== this.requestId) return;
    this._rampFilter(prof.cutoff, ERA_EQ.MR1, prof.fade);

    if (!url) {
      this.activeLabel = "NO BGM FILES";
      if (!silentFallback) this._emitState();
      return;
    }

    this.activeLabel = resolvedId === "menu_tournament" ? "TOURNAMENT • BRACKETS OF STEEL"
      : resolvedId.toUpperCase().replace("_", " • ");
    this._crossfadeTo(resolvedId, url, { fadeSec: prof.fade, trackGain: prof.gain });
    this._emitState();
  }

  prepareDuelTransition() {
    ++this.requestId;
    this.mode = "loading";
    // Duck & muffle menu smoothly during Duel loading so it never hard-cuts
    this._rampFilter(720, null, 0.35);
    this.duck(0.28, 0);
  }

  async startDuel(ruleset = "MR5", config = {}) {
    this.mode = "duel";
    this.duelTheme = duelTheme(config);
    this.duelEra = ["MR1", "MR2", "MR5"].includes(ruleset) ? ruleset : "MR5";
    this.duelTier = 0;
    this.duckMult = 1.0;
    await this._playDuelTrack(this.duelEra, "battle", 0.75, false);
  }

  async _playDuelTrack(era, tierName, fadeSec = 1.0, alignBar = true) {
    const request = ++this.requestId;
    if (!this.enabled || sfx.muted) {
      this.activeLabel = `${era} • ${tierName.toUpperCase()} (OFF)`;
      this._emitState();
      return;
    }
    const theme = this.duelTheme;
    const specialUrl = theme && await this._resolveUrl(theme);
    const found = specialUrl ? { id: theme, url: specialUrl } : await this._resolveDuelTrack(era, tierName);
    if (request !== this.requestId) return;
    const eq = ERA_EQ[era] || ERA_EQ.MR5;
    // Slight brightness lift as duel escalates even if falling back to 1 track
    const tierCutoffBoost = tierName === "climax" ? 2000 : tierName === "keycard" ? 800 : 0;
    const tierGain = tierName === "climax" ? 1.0 : tierName === "keycard" ? 0.94 : 0.86;
    this._rampFilter(Math.min(20000, eq.cutoff + tierCutoffBoost), eq, Math.max(0.35, fadeSec));

    if (!found) {
      this.activeLabel = "ADD FILES TO public/assets/bgm/";
      this._emitState();
      return;
    }

    this.activeLabel = SPECIAL_LABELS[found.id] || `${era} • ${tierName.toUpperCase()}${found.isFallback ? " (BASE)" : ""}`;
    this._crossfadeTo(found.id, found.url, {
      fadeSec,
      trackGain: tierGain,
      alignBarFromActive: alignBar && !specialUrl,
    });
    this._emitState();
  }

  /**
   * Monotonic escalation (0: battle -> 1: keycard -> 2: climax).
   * Never drops down mid-duel, keeping Master Duel intensity curve.
   */
  escalateDuelTier(nextTier) {
    if (this.mode !== "duel") return;
    const clamped = Math.max(0, Math.min(2, Number(nextTier) || 0));
    if (clamped <= this.duelTier) return;
    this.duelTier = clamped;
    const tierName = TIER_NAMES[clamped];
    const fadeSec = clamped === 2 ? 0.75 : 1.1;
    return this._playDuelTrack(this.duelEra, tierName, fadeSec, true);
  }

  awakenAtem() {
    // Low LP often triggered Climax first. Takeover still needs its own intro.
    if (this.mode !== "duel" || this.duelTheme === "special_atem") return;
    this.duelTheme = "special_atem";
    this.duelTier = 2;
    return this._playDuelTrack(this.duelEra, "climax", 0.75, false);
  }

  duckForEnding() {
    ++this.requestId;
    this._rampFilter(2200, null, 0.55);
    this.duck(0.28, 0);
  }

  fadeOutDuel(durationMs = 600) {
    ++this.requestId;
    this.mode = "idle";
    const active = this.decks[this.activeSlot];
    if (!active) return;
    const fadeSec = Math.max(0.1, durationMs / 1000);
    if (!active.gainNode) active.el.pause();
    if (active.gainNode && this.ctx) {
      const t = this.ctx.currentTime;
      active.gainNode.gain.cancelScheduledValues(t);
      active.gainNode.gain.setValueAtTime(active.gainNode.gain.value, t);
      active.gainNode.gain.linearRampToValueAtTime(0.0001, t + fadeSec);
    }
    const killRef = active;
    if (killRef.fadeTimer) clearTimeout(killRef.fadeTimer);
    killRef.fadeTimer = setTimeout(() => {
      if (this.decks[killRef.slot] === killRef && this.mode === "idle") {
        this._disposeDeck(killRef);
        this.decks[killRef.slot] = null;
        this.activeSlot = -1;
      }
    }, Math.ceil(durationMs) + 80);
  }

  async getAvailableTracks() {
    const map = await this._loadManifest();
    return Object.keys(map).filter((k) => k !== "_legacy_duel");
  }

  _emitState() {
    if (typeof this.onStateChange === "function") {
      try {
        this.onStateChange({
          enabled: this.enabled,
          muted: sfx.muted,
          volume: this.volume,
          mode: this.mode,
          era: this.duelEra,
          tier: this.duelTier,
          tierName: TIER_NAMES[this.duelTier] || "battle",
          label: this.activeLabel,
        });
      } catch {}
    }
  }
}

export const bgm = new BgmManager();
export const sfx = new SoundEngine();
