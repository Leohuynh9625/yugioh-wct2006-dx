/**
 * 3-Tier Smart Asset Preloader & Bounded LRU Image Cache
 * for Yu-Gi-Oh! Ultimate Masters: WCT 2006 DX.
 *
 * Tiers:
 *   1. Essential (Intro -> Hub): shared chrome, hub sprites, capital bg, card_back, core SFX bytes.
 *   2. Idle Background (after Hub loads): remaining SFX, lightweight 104/ avatars, temple backdrops.
 *   3. Contextual (Pre-Duel): 1 arena pack, opponent standee/avatar, 2 active decks' art (capped),
 *      OCGCore bundle + token art, and essential SFX readiness.
 *
 * Never loads all 14,000+ card scans into RAM/VRAM.
 */

import { sfx } from "../audio.js";
import { resolveArenaTheme } from "./arena_theme.js";

const MAX_LRU_IMAGES = 220;
const MAX_DUEL_DECK_ARTS = 160;
const DEFAULT_IMG_TIMEOUT_MS = 3800;

// Bounded LRU cache holding decoded Image elements for instant reuse
class LruImageCache {
  constructor(limit = MAX_LRU_IMAGES) {
    this.limit = limit;
    this.map = new Map();
  }

  has(url) {
    return this.map.has(url);
  }

  get(url) {
    if (!this.map.has(url)) return null;
    const val = this.map.get(url);
    this.map.delete(url);
    this.map.set(url, val);
    return val;
  }

  set(url, img) {
    if (this.map.has(url)) {
      this.map.delete(url);
    } else if (this.map.size >= this.limit) {
      const oldestKey = this.map.keys().next().value;
      const old = this.map.get(oldestKey);
      this.map.delete(oldestKey);
      if (old) {
        old.onload = null;
        old.onerror = null;
      }
    }
    this.map.set(url, img);
  }

  size() {
    return this.map.size;
  }

  clear() {
    for (const img of this.map.values()) {
      if (img) {
        img.onload = null;
        img.onerror = null;
      }
    }
    this.map.clear();
  }
}

export const imageCache = new LruImageCache(MAX_LRU_IMAGES);

export const TIER1_HUB_ASSETS = [
  "/assets/temple/capital.jpg",
  "/assets/card_back.png",
  "/assets/hub/logo.png",
  "/assets/hub/menu.png",
  "/assets/hub/plaque.png",
  "/assets/hub/frame.png",
  "/assets/hub/hud.png",
  "/assets/hub/hud-icon.png",
  "/assets/hub/equipped.png",
  "/assets/hub/change.png",
  "/assets/shared/header/lintel.png",
  "/assets/shared/header/cap-left.png",
  "/assets/shared/header/cap-right.png",
  "/assets/shared/modal/frame.png",
  "/assets/shared/modal/ribbon.png",
];

const TIER2_TEMPLE_ASSETS = [
  "/assets/temple/citadel.jpg",
  "/assets/temple/portal.jpg",
  "/assets/temple/courtyard.jpg",
  "/assets/temple/library.jpg",
  "/assets/temple/rotunda.jpg",
  "/assets/temple/gateway.jpg",
  "/assets/temple/passage.jpg",
  "/assets/temple/obelisk.jpg",
  "/assets/temple/workbench.jpg",
  "/assets/loading/sanctum-bg.jpg",
  "/assets/loading/crest-seal.png",
];

export const LOADING_ASSETS = [
  "/assets/loading/sanctum-bg.jpg",
  "/assets/loading/crest-seal.png",
  "/assets/arena/hooded-duelist.png",
  "/assets/arena_vs.png",
  "/assets/temple/portal.jpg",
];

export function loadImage(url, timeoutMs = DEFAULT_IMG_TIMEOUT_MS) {
  if (!url || typeof Image === "undefined") return Promise.resolve(false);
  const existing = imageCache.get(url);
  if (existing?.complete && existing.naturalWidth > 0) return Promise.resolve(true);

  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      if (ok && img.naturalWidth > 0) imageCache.set(url, img);
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    img.onload = () => finish(true);
    img.onerror = () => finish(false);
    img.src = url;
  });
}

async function loadBatch(urls, { concurrency = 6, timeoutMs = DEFAULT_IMG_TIMEOUT_MS, onItem = null } = {}) {
  const unique = [...new Set(urls.filter(Boolean))];
  if (!unique.length) return { ok: 0, fail: 0, total: 0 };
  let idx = 0;
  let ok = 0;
  let fail = 0;
  const total = unique.length;

  const worker = async () => {
    while (idx < total) {
      const url = unique[idx++];
      const good = await loadImage(url, timeoutMs);
      if (good) ok++;
      else fail++;
      onItem?.(ok + fail, total, url, good);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, total) }, worker));
  return { ok, fail, total };
}

function warmVideoMetadata(url, timeoutMs = 2600) {
  if (!url || typeof document === "undefined") return Promise.resolve(false);
  return new Promise((resolve) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      v.onloadeddata = v.onloadedmetadata = v.onerror = null;
      v.removeAttribute("src");
      v.load();
      resolve(ok);
    };
    const timer = setTimeout(() => done(false), timeoutMs);
    v.onloadedmetadata = () => done(true);
    v.onerror = () => done(false);
    v.src = url.endsWith("/loop.mp4") ? `${url}?v=source24-1` : url;
  });
}

// Tier 1: Preload critical Hub sprites, local fonts, loading screen assets, and core SFX bytes
// while the user reads the Intro letter (never blocks boot if network/asset is missing).
let tier1Promise = null;
export function preloadEssentialTier1(onProgress) {
  if (tier1Promise) return tier1Promise;
  tier1Promise = (async () => {
    const t0 = performance.now();
    const imgUrls = [...LOADING_ASSETS, ...TIER1_HUB_ASSETS];
    let imgDone = 0;
    let sfxDone = 0;
    let sfxTotal = 34;
    const emit = (stage) => {
      const pct = Math.min(100, Math.round(((imgDone + sfxDone) / Math.max(1, imgUrls.length + sfxTotal)) * 100));
      onProgress?.({ percent: pct, stage, done: imgDone + sfxDone, total: imgUrls.length + sfxTotal });
    };
    const [imgRes, sfxRes] = await Promise.all([
      loadBatch(imgUrls, {
        concurrency: 6,
        timeoutMs: 3500,
        onItem: (d) => {
          imgDone = d;
          emit("Loading Sanctuary & UI");
        },
      }),
      sfx.preload({
        essentialOnly: true,
        timeoutMs: 6000,
        onProgress: (d, t) => {
          sfxDone = d;
          sfxTotal = Math.max(1, t);
          emit("Warming Duel Audio");
        },
      }),
      document.fonts?.ready
        ? Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1200))])
        : Promise.resolve(),
    ]);
    emit("Ready");
    return { ms: Math.round(performance.now() - t0), imgRes, sfxRes };
  })();
  return tier1Promise;
}

// Tier 2: Low-priority idle background preloading after Hub opens
let tier2Started = false;
export function startBackgroundTier2() {
  if (tier2Started || typeof window === "undefined") return;
  tier2Started = true;
  const runIdle = (fn) => {
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(fn, { timeout: 2500 });
    } else {
      setTimeout(fn, 600);
    }
  };
  runIdle(async () => {
    // 1. Remaining SFX WAV bytes (low concurrency so UI stays snappy)
    void sfx.preload({ essentialOnly: false, timeoutMs: 18000 });
    // 2. Temple background art for secondary screens
    await loadBatch(TIER2_TEMPLE_ASSETS, { concurrency: 2, timeoutMs: 4500 });
  });
}

function collectDeckArtIds(deck, byId, byName, extraIds = []) {
  const ids = new Set();
  const pushId = (raw) => {
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return;
    const card = byId?.get(n);
    const art = Number(card?.artId || n);
    if (art > 0) ids.add(art);
  };
  const pushNames = (names) => {
    if (!Array.isArray(names) || !byName) return;
    for (const nm of names) {
      const c = byName.get(String(nm).toLowerCase());
      if (c) pushId(c.artId || c.id);
    }
  };
  for (const id of deck?.mainIds || []) pushId(id);
  for (const id of deck?.fusionIds || []) pushId(id);
  for (const id of extraIds) pushId(id);
  pushNames(deck?.mainNames);
  pushNames(deck?.fusionNames);
  return [...ids];
}

// Tier 3: Contextual Pre-Duel preloading (1 arena + opponent avatar/standee + 2 active decks + core SFX)
export async function preloadDuelContext(extra, { byId, byName, profile, onProgress, prepareBundleFn, timeoutMs = 9500 } = {}) {
  const t0 = performance.now();
  const arenaTheme = resolveArenaTheme(extra?.cpuOpponent, extra?.mode, profile?.settings?.arenaMode);

  // Build deduplicated target lists
  const arenaUrls = [];
  if (arenaTheme) {
    if (arenaTheme.background) arenaUrls.push(arenaTheme.background);
    if (arenaTheme.surface) arenaUrls.push(arenaTheme.surface);
    if (arenaTheme.frame) arenaUrls.push(arenaTheme.frame);
    if (arenaTheme.portrait) arenaUrls.push(arenaTheme.portrait);
  } else {
    arenaUrls.push("/assets/playmat_arena.png");
  }
  arenaUrls.push("/assets/card_back.png");

  const avatarUrls = [];
  const opp = extra?.cpuOpponent;
  if (opp?.avatarId && extra?.mode !== "puzzle") {
    avatarUrls.push(`/assets/avatars/104/${opp.avatarId}.png`);
    if (opp.portraitOnly) {
      avatarUrls.push(`/assets/avatars/400/${opp.avatarId}.png`);
    } else {
      avatarUrls.push(`/assets/avatars/standee/${opp.avatarId}.png`);
    }
  }
  avatarUrls.push("/assets/avatars/pepe-player.png");

  const p0Ids = collectDeckArtIds(extra?.playerDeck, byId, byName);
  const p1Ids = collectDeckArtIds(opp, byId, byName);
  const deckArtIds = [...new Set([...p0Ids, ...p1Ids])].slice(0, MAX_DUEL_DECK_ARTS);
  // Load full scans (used on 3D board & hand cards); skip duplicates
  const deckArtUrls = deckArtIds.map((id) => `/api/art/full/${id}`);

  const weights = {
    engine: 28,
    arena: 22,
    avatars: 10,
    audio: 14,
    cards: 26,
  };
  const prog = { engine: 0, arena: 0, avatars: 0, audio: 0, cards: 0 };
  let lastStage = "Preparing Duel Engine & Scripts";

  const emit = (stage = lastStage) => {
    lastStage = stage;
    const pct = Math.min(100, Math.round(
      prog.engine * weights.engine +
      prog.arena * weights.arena +
      prog.avatars * weights.avatars +
      prog.audio * weights.audio +
      prog.cards * weights.cards
    ));
    onProgress?.({
      percent: pct,
      stage,
      arenaId: arenaTheme?.id || "classic",
      cardCount: deckArtUrls.length,
      cacheSize: imageCache.size(),
    });
  };

  emit("Preparing Duel Engine & Scripts");

  const engineTask = (async () => {
    if (typeof prepareBundleFn === "function") {
      await prepareBundleFn(extra);
    }
    prog.engine = 1;
    emit("Engine Ready");
  })();

  const arenaTask = (async () => {
    const res = await loadBatch(arenaUrls, {
      concurrency: 4,
      timeoutMs: 4500,
      onItem: (d, tot) => {
        prog.arena = Math.min(0.85, (d / Math.max(1, tot)) * 0.85);
        emit("Loading Arena Stage");
      },
    });
    if (arenaTheme?.video) {
      await warmVideoMetadata(arenaTheme.video, 1800);
    }
    prog.arena = 1;
    emit("Arena Ready");
    return res;
  })();

  const avatarTask = (async () => {
    const res = await loadBatch(avatarUrls, {
      concurrency: 3,
      timeoutMs: 3000,
      onItem: (d, tot) => {
        prog.avatars = d / Math.max(1, tot);
        emit("Summoning Duelists");
      },
    });
    prog.avatars = 1;
    return res;
  })();

  const audioTask = (async () => {
    if (sfx.isEssentialReady()) {
      prog.audio = 1;
      return { skipped: true };
    }
    const res = await sfx.preload({
      essentialOnly: true,
      timeoutMs: 4500,
      onProgress: (d, tot) => {
        prog.audio = d / Math.max(1, tot);
        emit("Calibrating Duel Audio");
      },
    });
    prog.audio = 1;
    return res;
  })();

  // Deck artwork starts slightly after engine starts or immediately in parallel;
  // bounded concurrency (6) and overall deadline ensure duel never hangs.
  const cardsTask = (async () => {
    if (!deckArtUrls.length) {
      prog.cards = 1;
      return { ok: 0, fail: 0, total: 0 };
    }
    const res = await loadBatch(deckArtUrls, {
      concurrency: 6,
      timeoutMs: 2800,
      onItem: (d, tot) => {
        prog.cards = d / Math.max(1, tot);
        emit(`Preloading Deck Artwork (${d}/${tot})`);
      },
    });
    prog.cards = 1;
    return res;
  })();

  // Engine bundle is strictly required; visual/audio preloads fail open at timeoutMs
  await engineTask;
  await Promise.race([
    Promise.allSettled([arenaTask, avatarTask, audioTask, cardsTask]),
    new Promise((resolve) => setTimeout(resolve, timeoutMs)),
  ]);

  prog.arena = prog.avatars = prog.audio = prog.cards = 1;
  emit("Entering Duel");
  return {
    ms: Math.round(performance.now() - t0),
    arenaId: arenaTheme?.id || "classic",
    deckArtCount: deckArtUrls.length,
    cacheSize: imageCache.size(),
  };
}

export function getPreloaderStats() {
  return {
    lruImages: imageCache.size(),
    maxLruImages: MAX_LRU_IMAGES,
    sfxEssentialReady: sfx.isEssentialReady(),
    sfxLoadedCount: sfx.samples.size,
    sfxRawCachedCount: sfx.rawBuffers.size,
  };
}
