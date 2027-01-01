/**
 * Top-level Game Shell & Fullscreen Title Menu Router for Yu-Gi-Oh! WCT 2006 HD.
 * Zero web-dashboard navbars, zero raw <select> chrome, zero emojis.
 */

import { arenaControls, musicControls, sfxControls, bindDuelSettings } from "./ui/duel_settings.js";
import { prepareIntro } from "./ui/intro.js";
import { mountDuelLoadingScreen } from "./ui/loading_screen.js";
import { preloadEssentialTier1, startBackgroundTier2, preloadDuelContext } from "./ui/preloader.js";
import { gameHeader } from "./ui/game_header.js";
import { arenaReports, mountArenaReports } from "./ui/arena_report.js";
import { sfx, bgm } from "./audio.js";
import { prepareTokenArt, recoverBossPortrait } from "./ui/token_art.js";
import { vfx } from "./vfx.js";
import {
  STARTER_DECKS,
  CPU_OPPONENTS,
  buildCardLookup,
  resolveCardByName,
  resolveNamesToCards,
  resolveDeckCoverCard,
} from "./data/presets.js";
import { buildDeckResolver, parseDeckInput } from "./data/deck_import.js";
import { matchBossToDeck } from "./data/boss_match.js";
import { artCropUrl, artFullUrl, createGlitchAvatarHtml, createHdCard, escapeHtml, SVG_ICONS } from "./ui/card_render.js";
import { loadOcgRuntime } from "./engine/ocg_engine.js";
import { inferBossNativeEra, formatRulesetShort } from "./engine/boss_profiles.js";
import { synthesizeBossSideDeck, createBanLimitLookup } from "./engine/match_side_ai.js";
import { ATEM_MIRACLE_CODES, isAtemTagAllowed } from "./engine/atem_tag.js";
import { startDuelScreen } from "./ui/board_ui.js";
import { renderPackShop } from "./ui/pack_shop.js";
import { renderDeckBuilder } from "./ui/deck_builder.js";
import { renderCardGallery } from "./ui/card_gallery.js";
import { renderTournamentScreen } from "./ui/tournament_ui.js";
import { openGameModal, openConfirmModal, openEquipDeckModal } from "./ui/ui_kit.js";

const state = {
  cards: [],
  packs: [],
  profile: null,
  banlist: null,
  updateMeta: null,
  passcodeAliases: null,
  byId: new Map(),
  byName: new Map(),
  ocgRuntime: null,
  screen: "hub",
  cleanupDuel: null,
  cleanupScreen: null,
};

let pendingCatalog = null;
let hasNavigated = false;

async function reloadBootstrap(defer = false) {
  const res = await fetch("/api/bootstrap");
  if (!res.ok) throw new Error(`Failed reloading game data (${res.status})`);
  const data = await res.json();
  if (defer && state.screen !== "hub") {
    // Do not replace a running duel's lookups or discard unsaved deck edits.
    pendingCatalog = data;
  } else {
    installCatalog(data);
  }
  return data;
}

function installCatalog(data) {
  pendingCatalog = null;
  state.cards = data.cards;
  state.packs = data.packs;
  state.banlist = data.banlist || null;
  state.updateMeta = data.updateMeta || null;
  state.passcodeAliases = data.passcodeAliases || {};
  const lookup = buildCardLookup(state.cards);
  state.byId.clear();
  for (const [k, v] of lookup.byId.entries()) state.byId.set(k, v);
  state.byName.clear();
  for (const [k, v] of lookup.byName.entries()) state.byName.set(k, v);
  state.ocgRuntime?.refreshCardIndex?.();
}

function notify(message, type = "info") {
  const root = document.getElementById("toast-root");
  if (!root) return;

  const scheduleHide = (el) => {
    if (el._hideTimer) clearTimeout(el._hideTimer);
    if (el._removeTimer) clearTimeout(el._removeTimer);
    el.classList.remove("fade-out");
    el._hideTimer = setTimeout(() => {
      el.classList.add("fade-out");
      el._removeTimer = setTimeout(() => el.remove(), 300);
    }, 2600);
  };

  for (const child of root.children) {
    if (child.dataset.msg === message && !child.classList.contains("fade-out")) {
      child.className = `toast-item toast-${type}`;
      void child.offsetWidth;
      child.classList.add("toast-pulse");
      scheduleHide(child);
      return;
    }
  }

  while (root.children.length >= 2) {
    const oldest = root.firstElementChild;
    if (oldest._hideTimer) clearTimeout(oldest._hideTimer);
    if (oldest._removeTimer) clearTimeout(oldest._removeTimer);
    oldest.remove();
  }

  const t = document.createElement("div");
  t.className = `toast-item toast-${type}`;
  t.dataset.msg = message;
  t.textContent = message;
  root.appendChild(t);
  scheduleHide(t);
}

function syncObjectInPlace(target, source) {
  if (!target || !source || typeof source !== "object") return;
  for (const key of Object.keys(target)) {
    if (!(key in source)) delete target[key];
  }
  for (const [k, v] of Object.entries(source)) {
    if (
      v &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      target[k] &&
      typeof target[k] === "object" &&
      !Array.isArray(target[k])
    ) {
      syncObjectInPlace(target[k], v);
    } else {
      target[k] = v;
    }
  }
}

async function saveProfile() {
  if (!state.profile) return;
  try {
    const res = await fetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(state.profile),
    });
    if (res.ok) {
      const updated = await res.json();
      syncObjectInPlace(state.profile, updated);
      return true;
    }
  } catch (err) {
    console.error("Failed saving profile", err);
  }
  return false;
}

function seedStarterTrunkIfNeeded() {
  if (state.profile.initializedStarterTrunk) return false;
  for (const deck of STARTER_DECKS) {
    const all = [
      ...resolveNamesToCards(state.byName, deck.mainNames),
      ...resolveNamesToCards(state.byName, deck.fusionNames || []),
    ];
    const counts = new Map();
    for (const c of all) counts.set(c.id, (counts.get(c.id) || 0) + 1);
    for (const [id, cnt] of counts.entries()) {
      state.profile.ownedCards[id] = Math.max(state.profile.ownedCards[id] || 0, cnt);
    }
  }
  state.profile.initializedStarterTrunk = true;
  return true;
}

function getActiveDeck() {
  const id = state.profile.activeDeckId || STARTER_DECKS[0].id;
  if (state.profile.customDecks?.[id]) {
    const cd = state.profile.customDecks[id];
    if ((cd.mainIds || []).length >= 40) {
      return { id, ...cd, sideIds: [...(cd.sideIds || [])] };
    }
  }
  const st = STARTER_DECKS.find((d) => d.id === id) || STARTER_DECKS[0];
  return {
    id: st.id,
    name: st.name,
    coverCardName: st.coverCardName,
    mainIds: resolveNamesToCards(state.byName, st.mainNames).map((c) => c.id),
    fusionIds: resolveNamesToCards(state.byName, st.fusionNames || []).map((c) => c.id),
    sideIds: [],
  };
}

async function syncNativeFullscreenFrame(isFullscreen) {
  if (!window.pywebview?.api) return;
  try {
    await fetch("/api/window/fullscreen-frame", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fullscreen: Boolean(isFullscreen) }),
    });
  } catch {
    // Ignore on non-desktop runtimes
  }
}

function isWindowFullscreen() {
  return (
    window.innerWidth >= window.screen.width - 8 &&
    window.innerHeight >= window.screen.height - 8
  );
}

async function toggleFullscreen() {
  sfx.click();
  if (window.pywebview?.api?.toggle_fullscreen) {
    await window.pywebview.api.toggle_fullscreen();
    setTimeout(() => void syncNativeFullscreenFrame(isWindowFullscreen()), 80);
  } else if (!document.fullscreenElement) {
    await document.documentElement.requestFullscreen().catch(() => {});
  } else {
    await document.exitFullscreen().catch(() => {});
  }
}

async function prepareDuelBundle(extra) {
  const codeSet = new Set();
  const addId = (c) => {
    if (!c) return;
    codeSet.add(Number(c.id || c));
  };
  const p0MainCards = [];
  const p0FusCards = [];
  for (const id of extra?.playerDeck?.mainIds || []) {
    addId(id);
    const c = state.byId.get(id);
    if (c) p0MainCards.push(c);
  }
  for (const id of extra?.playerDeck?.fusionIds || []) {
    addId(id);
    const c = state.byId.get(id);
    if (c) p0FusCards.push(c);
  }
  for (const id of extra?.playerDeck?.sideIds || []) addId(id);

  const isBo3 = extra?.isTournament || extra?.matchFormat === "bo3";
  const getBanLimit = createBanLimitLookup(state.banlist, state.profile?.settings?.banlist || "TCG");
  if (isBo3 && extra?.mode === "spectate" && !(extra?.playerDeck?.sideIds?.length)) {
    for (const c of synthesizeBossSideDeck(extra.playerDeck, p0MainCards, p0FusCards, state.byName, getBanLimit)) addId(c);
  }

  if (extra?.cpuOpponent) {
    const p1MainCards = [];
    const p1FusCards = [];
    if (Array.isArray(extra.cpuOpponent.mainIds)) {
      for (const id of extra.cpuOpponent.mainIds) {
        addId(id);
        const c = state.byId.get(id);
        if (c) p1MainCards.push(c);
      }
    } else {
      for (const c of resolveNamesToCards(state.byName, extra.cpuOpponent.mainNames)) {
        addId(c);
        p1MainCards.push(c);
      }
    }
    if (Array.isArray(extra.cpuOpponent.fusionIds)) {
      for (const id of extra.cpuOpponent.fusionIds) {
        addId(id);
        const c = state.byId.get(id);
        if (c) p1FusCards.push(c);
      }
    } else {
      for (const c of resolveNamesToCards(state.byName, extra.cpuOpponent.fusionNames || [])) {
        addId(c);
        p1FusCards.push(c);
      }
    }
    if (Array.isArray(extra.cpuOpponent.sideIds)) {
      for (const id of extra.cpuOpponent.sideIds) addId(id);
    } else if (Array.isArray(extra.cpuOpponent.sideNames)) {
      for (const c of resolveNamesToCards(state.byName, extra.cpuOpponent.sideNames)) addId(c);
    } else if (isBo3) {
      for (const c of synthesizeBossSideDeck(extra.cpuOpponent, p1MainCards, p1FusCards, state.byName, getBanLimit)) addId(c);
    }
  }
  if (!extra?.isTournament && isAtemTagAllowed(extra?.mode, extra?.cpuOpponent)) {
    for (const id of ATEM_MIRACLE_CODES) addId(id);
  }
  const resp = await fetch("/api/ocg/duel-bundle", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ codes: [...codeSet] }),
  });
  if (!resp.ok) throw new Error(`Failed preparing OCGCore duel bundle (${resp.status})`);
  const bundle = await resp.json();
  state.ocgRuntime.mergeBundle(bundle);
  // Warm in parallel with the duel intro. Missing art must never stall a match.
  prepareTokenArt(state.ocgRuntime, bundle);
}

async function navigate(screenName, extra = null) {
  if (state.cleanupDuel) {
    state.cleanupDuel();
    state.cleanupDuel = null;
  }
  if (state.cleanupScreen) {
    state.cleanupScreen();
    state.cleanupScreen = null;
  }
  if (pendingCatalog) installCatalog(pendingCatalog);
  const prevScreen = state.screen;
  state.screen = screenName;
  if (hasNavigated && screenName !== prevScreen) {
    if (screenName === "duel") {
      bgm.prepareDuelTransition();
    } else {
      bgm.duck(0.68, 170, 420);
    }
    sfx.screenTransition(screenName);
  }
  hasNavigated = true;
  if (screenName !== "duel") {
    bgm.enterMenuScreen(screenName);
  }
  const root = document.getElementById("screen-root");
  const returnTarget = extra?.returnTo || "hub";
  const backLabel = extra?.backLabel || (returnTarget === "tournament" ? "TOURNAMENT" : "MENU");
  const ctx = {
    cards: state.cards,
    packs: state.packs,
    profile: state.profile,
    banlist: state.banlist,
    updateMeta: state.updateMeta,
    passcodeAliases: state.passcodeAliases,
    byId: state.byId,
    byName: state.byName,
    ocgRuntime: state.ocgRuntime,
    cpuOpponents: CPU_OPPONENTS,
    resolveCard: (n) => resolveCardByName(state.byName, n),
    resolveList: (ns) => resolveNamesToCards(state.byName, ns),
    saveProfile,
    reloadBootstrap,
    notify,
    navigate,
    getActiveDeck,
    backLabel,
    returnTo: returnTarget,
    onBack: () => navigate(returnTarget),
  };

  if (screenName === "hub") renderTitleMenu(root, ctx);
  else if (screenName === "campaign") renderCampaign(root, ctx, extra?.bossId);
  else if (screenName === "tournament") renderTournamentScreen(root, ctx);
  else if (screenName === "arena") renderAiArena(root, ctx);
  else if (screenName === "shop") renderPackShop(root, ctx);
  else if (screenName === "deck") state.cleanupScreen = renderDeckBuilder(root, ctx);
  else if (screenName === "gallery") state.cleanupScreen = renderCardGallery(root, ctx);
  else if (screenName === "settings") state.cleanupScreen = renderSettings(root, ctx);
  else if (screenName === "duel") {
    const loader = mountDuelLoadingScreen(root, extra, ctx.profile);
    const returnFromDuel = () => navigate(extra?.returnTo || "campaign", { bossId: extra?.cpuOpponent?.id });
    try {
      await preloadDuelContext(extra, {
        byId: state.byId,
        byName: state.byName,
        profile: ctx.profile,
        prepareBundleFn: prepareDuelBundle,
        onProgress: (p) => loader.update(p),
      });
    } catch (err) {
      console.error(err);
      notify(err.message, "error");
      returnFromDuel();
      return;
    }
    if (state.screen !== "duel") return;
    await loader.leave();
    if (state.screen !== "duel") return;
    state.cleanupDuel = startDuelScreen(
      root,
      { ...ctx, onExit: returnFromDuel },
      extra
    );
  }
}

const TITLE_ACTIONS = [
  ["campaign", "Campaign Duel", '<g fill="currentColor" stroke-width="1.8"><path d="m2 2 4 1 12 13-2 2L3 6zM13 19l6-6m-2 4 5 5M22 2l-4 1-5 6 2 2 6-5zM9 13l-3 3 2 2 3-3M5 13l6 6m-4-2-5 5"/></g>'],
  ["tournament", "Tournament", '<path d="M6 3h12v4a6 6 0 0 1-12 0V3zm0 2H3v2a3 3 0 0 0 3 3m12-5h3v2a3 3 0 0 1-3 3M12 13v4m-4 4h8m-6-4h4l1 4H9l1-4z"/>'],
  ["deck", "Deck Studio", '<path d="m7 19-5-1 2-15 11 1-.4 2M10 21H7V6h11v2"/><path d="m14 7 9 3-4 13-9-3z"/>'],
  ["shop", "Card Shop", '<path d="M1 3h3l3 13h12l3-10H5m2 6h13"/><circle cx="9" cy="20" r="1.6"/><circle cx="18" cy="20" r="1.6"/>'],
  ["gallery", "Card Gallery", '<path d="M12 6Q8 3 1.5 4v15q6-1 10.5 2 4.5-3 10.5-2V4Q16 3 12 6v15"/>'],
  ["arena", "Auto Arena", '<ellipse cx="12" cy="10" rx="10.5" ry="3.6"/><path d="M1.5 10 3 18q9 6 18 0l1.5-8M6 13l.8 6.8M18 13l-.8 6.8M10 20.7V18a2 2 0 0 1 4 0v2.7M5 7.2V2l3 1.4-3 1.4M19 7.2V2l-3 1.4 3 1.4"/>'],
  ["settings", "Options", '<path fill="currentColor" fill-rule="evenodd" stroke="none" d="M10 1h4l.6 2.7 1.7.7 2.4-1.5 2.8 2.8L20 8.1l.7 1.7 2.3.5v3.6l-2.5.6-.8 1.8 1.5 2.2-2.7 2.8-2.5-1.5-1.6.7L14 23h-4l-.6-2.6-1.7-.7-2.4 1.5-2.8-2.8L4 16l-.7-1.6L1 14v-4l2.5-.6.7-1.7-1.5-2.4 2.8-2.8L8 4l1.5-.6zM16 12a4 4 0 1 0-8 0 4 4 0 0 0 8 0"/>'],
];

function renderTitleMenu(root, ctx) {
  const activeDeck = getActiveDeck();
  const starterMatch = STARTER_DECKS.find((d) => d.id === activeDeck.id);
  const aceCard =
    resolveDeckCoverCard(activeDeck, state.byId, state.byName, starterMatch) ||
    state.byId.get(activeDeck.mainIds[0]) ||
    state.cards[0];

  root.innerHTML = `
    <div class="title-screen">
      <img class="title-duelist" src="/assets/title_duelist.png" alt="" draggable="false" />
      <span class="title-embers" aria-hidden="true"></span>
      <!-- Top-Right Duelist License & System Buttons -->
      <div class="title-top-hud">
        <a href="/ui-kit.html" class="dx-entry">DX · UI KIT</a>
        <a href="/vfx.html" class="dx-entry">DX · VFX TEST ROOM</a>
        <div class="license-plate">
          <span>${escapeHtml(ctx.profile.duelistName || "WCT Challenger")}</span>
          <strong>${ctx.profile.wins}W - ${ctx.profile.losses}L${
            ctx.profile.tournamentsWon > 0
              ? ` <span class="license-trophy" title="Championships Won"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 3h12v4a6 6 0 0 1-12 0V3zm0 2H3v2a3 3 0 0 0 3 3m12-5h3v2a3 3 0 0 1-3 3M12 13v4m-4 4h8"/></svg>×${ctx.profile.tournamentsWon}</span>`
              : ""
          }</strong>
        </div>
        <div class="dp-crest">${SVG_ICONS.dp} ${ctx.profile.dp.toLocaleString()} DP</div>
        <button id="title-btn-fs" class="game-icon-btn" title="Fullscreen (F11)">${SVG_ICONS.fullscreen}</button>
      </div>

      <!-- Left Brand Emblem & Angled Menu Blades -->
      <div class="title-left-column">
        <h1 class="game-logo-lockup">
          <img src="/assets/hub/logo.png" width="1729" height="910" alt="Yu-Gi-Oh! Ultimate Masters" />
          <span class="logo-sub">
            World Championship <span class="logo-era">${escapeHtml(formatRulesetShort(ctx.profile.settings?.ruleset || "AUTO"))}</span>
          </span>
        </h1>

        <nav class="title-menu-stack" aria-label="Main menu">
          ${TITLE_ACTIONS.map(([screen, label, icon]) => `
            <button type="button" class="menu-blade" data-go="${screen}">
              <span class="mb-face">
                <span class="mb-icon">
                  <svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.65"
                    fill="none" stroke-linecap="round" stroke-linejoin="round">${icon}</svg>
                </span>
                <span class="mb-label">${label}</span>
              </span>
            </button>
          `).join("")}
          <button type="button" id="title-btn-exit" class="menu-blade is-exit">
            <span class="mb-face">
              <span class="mb-icon">
                <svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8"
                  fill="none" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>
                </svg>
              </span>
              <span class="mb-label">Exit</span>
            </span>
          </button>
        </nav>
      </div>

      <!-- Right Floating 3D Ace Card & Active Deck Switcher -->
      <div class="title-right-showcase">
        <div class="ace-card-stage" id="ace-card-stage"></div>
        <div class="active-deck-plaque">
          <div class="adp-tag">EQUIPPED DECK</div>
          <div class="adp-name">${escapeHtml(activeDeck.name)}</div>
          <div class="adp-counts">${activeDeck.mainIds.length} Main • ${(activeDeck.fusionIds || []).length} Extra${(activeDeck.sideIds || []).length ? ` • ${activeDeck.sideIds.length} Side` : ""}</div>
          <button id="btn-swap-deck" class="blade-btn blade-gold btn-xs">CHANGE DECK</button>
        </div>
      </div>
    </div>
  `;

  const aceEl = createHdCard(aceCard, { size: "showcase", tilt: true });
  root.querySelector("#ace-card-stage").appendChild(aceEl);

  root.querySelectorAll(".menu-blade[data-go]").forEach((btn) => {
    btn.addEventListener("mouseenter", () => sfx.hover());
    btn.addEventListener("click", () => {
      sfx.click();
      navigate(btn.dataset.go);
    });
  });

  const exitBtn = root.querySelector("#title-btn-exit");
  exitBtn?.addEventListener("mouseenter", () => sfx.hover());
  exitBtn?.addEventListener("click", () => {
    sfx.click();
    openConfirmModal({
      tag: "EXIT GAME",
      tagTone: "danger",
      title: "DO YOU WANT TO QUIT?",
      size: "sm",
      actions: [
        {
          id: "btn-exit-yes",
          label: "YES",
          variant: "danger",
          onClick: async () => {
            sfx.click();
            if (window.pywebview?.api?.close_app) {
              await window.pywebview.api.close_app();
            } else {
              await fetch("/api/app/quit", { method: "POST" }).catch(() => {});
              window.close();
            }
          },
        },
        {
          id: "btn-exit-no",
          label: "NO",
          variant: "dark",
        },
      ],
    });
  });

  root.querySelector("#title-btn-fs").addEventListener("click", toggleFullscreen);

  root.querySelector("#btn-swap-deck").addEventListener("click", () => {
    sfx.click();
    openEquipDeckModal({
      profile: ctx.profile,
      byId: state.byId,
      byName: state.byName,
      activeDeckId: activeDeck.id,
      tag: "EQUIP DECK",
      title: "CHOOSE YOUR DUEL DECK",
      onPick: async ({ id, name, isDraft }) => {
        ctx.profile.activeDeckId = id;
        await saveProfile();
        if (isDraft) {
          sfx.click();
          notify(`"${name}" has under 40 Main cards — opening Deck Studio to finish it.`, "info");
          navigate("deck");
          return;
        }
        sfx.activateSpell();
        renderTitleMenu(root, ctx);
        notify(`Equipped "${name}"!`, "success");
      },
    });
  });
}

function renderCampaign(root, ctx, bossId) {
  const boss = CPU_OPPONENTS.find(cpu => cpu.id === bossId);
  let selectedTier = boss?.tier ?? 1;
  let selectedId = boss?.id;
  const tiers = ["Novice", "Challenger", "Championship", "WCT Legends", "Modern Era", "Apex Legends"];
  const numbers = ["I", "II", "III", "IV", "V", "VI"];
  const isOpen = t => t >= 5 || ctx.profile.sandboxUnlockAll || (ctx.profile.unlockedTier || 2) >= t;
  const reward = dp => `+${dp.toLocaleString("en-US")} DP`;

  let cachedResolver = null;
  let cachedGlitchOcgMap = null;
  const getResolver = () => (cachedResolver ||= buildDeckResolver(ctx.cards, ctx.passcodeAliases));
  const ensureGlitchOcgMap = async () => {
    if (state.ocgRuntime?.cardsMap && Object.keys(state.ocgRuntime.cardsMap).length > 0) {
      return state.ocgRuntime.cardsMap;
    }
    if (cachedGlitchOcgMap) return cachedGlitchOcgMap;
    try {
      const r = await fetch("/api/ocg/cards");
      if (r.ok) {
        const d = await r.json();
        cachedGlitchOcgMap = d?.cards || {};
        return cachedGlitchOcgMap;
      }
    } catch {
      // Ignore offline/missing fallback
    }
    return null;
  };

  function openGlitchDeckModal() {
    const modalRoot = document.getElementById("modal-root");
    if (!modalRoot) return;

    const current = ctx.profile.glitchBossDeck;
    const playerDecks = [
      ...Object.values(ctx.profile.customDecks || {}).map((d) => ({
        name: d.name || "Custom Deck",
        mainIds: [...(d.mainIds || [])],
        fusionIds: [...(d.fusionIds || [])],
      })),
      ...STARTER_DECKS.map((sd) => ({
        name: sd.name,
        mainIds: resolveNamesToCards(state.byName, sd.mainNames).map((c) => c.id),
        fusionIds: resolveNamesToCards(state.byName, sd.fusionNames || []).map((c) => c.id),
      })),
    ].filter((d) => d.mainIds.length >= 20);

    let stagedDeckIds = current?.mainIds?.length
      ? { mainIds: [...current.mainIds], fusionIds: [...(current.fusionIds || [])] }
      : null;

    const modal = openGameModal({
      modalRoot,
      tag: "ANOMALY // CUSTOM OPPONENT DECK",
      tagTone: "cyan",
      title: "LOAD DECK FOR UNKNOWN // GLITCH",
      size: "md",
      extraClass: "import-modal glitch-import-modal",
      closeOnBackdrop: true,
      bodyHtml: `
        <p class="import-hint">
          Paste a <code>.ydk</code> file, <code>ydke://</code> link, or YGOPro / MasterDuelMeta text decklist, load a local <code>.ydk</code> file, or copy one of your own decks below.
        </p>

        <div class="import-row">
          <input id="glitch-deck-name" class="game-input" type="text" maxlength="40"
            placeholder="Boss Deck Name (e.g. Tearlaments)"
            value="${escapeHtml(current?.name || "")}" />
          <input id="glitch-ydk-file" type="file" accept=".ydk,.txt" style="display:none" />
          <button id="btn-glitch-load-file" class="blade-btn blade-dark btn-xs">LOAD .YDK FILE</button>
        </div>

        <div class="glitch-copy-section">
          <span class="glitch-copy-label">COPY FROM MY DECKS:</span>
          <div class="glitch-deck-pills" id="glitch-deck-pills">
            ${playerDecks
              .map(
                (d, idx) =>
                  `<button type="button" class="glitch-deck-pill" data-idx="${idx}">${escapeHtml(d.name)} (${d.mainIds.length}/${d.fusionIds.length})</button>`
              )
              .join("")}
          </div>
        </div>

        <textarea id="glitch-deck-input" class="game-input glitch-deck-textarea" rows="8"
          placeholder="#main&#10;89631139&#10;...&#10;or plain text like:&#10;3x Blue-Eyes White Dragon&#10;or ydke://..."></textarea>

        <div class="glitch-parse-status" id="glitch-parse-status">
          ${
            stagedDeckIds
              ? `Active custom deck: <strong>${escapeHtml(current.name || "Custom")}</strong> (Main ${stagedDeckIds.mainIds.length} / Extra ${stagedDeckIds.fusionIds.length})`
              : "No custom deck loaded yet (currently using Default Apex Chaos)."
          }
        </div>
      `,
      footerHtml: `
        <button id="btn-glitch-save" class="blade-btn blade-gold">SAVE TO GLITCH BOSS</button>
        <button id="btn-glitch-reset" class="blade-btn blade-dark">RESET DEFAULT</button>
        <button id="btn-glitch-cancel" class="blade-btn blade-dark">CANCEL</button>
      `,
    });
    if (!modal) return;
    const closeModal = () => modal.close();

    const nameInput = modalRoot.querySelector("#glitch-deck-name");
    const textarea = modalRoot.querySelector("#glitch-deck-input");
    const fileInput = modalRoot.querySelector("#glitch-ydk-file");
    const statusEl = modalRoot.querySelector("#glitch-parse-status");

    let glitchOcgFetchStarted = false;
    async function updateStatusFromText() {
      const raw = textarea.value.trim();
      if (!raw) {
        if (stagedDeckIds) {
          statusEl.innerHTML = `Ready: Main <strong>${stagedDeckIds.mainIds.length}</strong> / Extra <strong>${stagedDeckIds.fusionIds.length}</strong>`;
        } else {
          statusEl.textContent = "Paste decklist or pick one of your decks above.";
        }
        return null;
      }
      stagedDeckIds = null;
      let ocgMap = state.ocgRuntime?.cardsMap || cachedGlitchOcgMap || null;
      let parsed = parseDeckInput(raw, getResolver(), ocgMap);
      if (parsed.unresolvedCodes.length > 0 && !ocgMap && !glitchOcgFetchStarted) {
        glitchOcgFetchStarted = true;
        ocgMap = await ensureGlitchOcgMap();
        parsed = parseDeckInput(textarea.value.trim(), getResolver(), ocgMap);
      }
      const warn = parsed.notFound.length
        ? ` • <span style="color:#f87171">${parsed.notFound.length} unknown skipped</span>`
        : "";
      statusEl.innerHTML = `Parsed [${parsed.format}]: Main <strong>${parsed.mainCount}</strong> / Extra <strong>${parsed.extraCount}</strong>${warn}`;
      return parsed;
    }

    textarea.addEventListener("input", updateStatusFromText);

    modalRoot.querySelector("#btn-glitch-load-file").addEventListener("click", () => {
      sfx.click();
      fileInput.click();
    });

    fileInput.addEventListener("change", async (ev) => {
      const file = ev.target.files?.[0];
      if (!file) return;
      textarea.value = await file.text();
      if (!nameInput.value.trim()) {
        nameInput.value = file.name.replace(/\.(ydk|txt)$/i, "");
      }
      updateStatusFromText();
    });

    modalRoot.querySelectorAll(".glitch-deck-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        sfx.click();
        const picked = playerDecks[Number(pill.dataset.idx)];
        if (!picked) return;
        modalRoot.querySelectorAll(".glitch-deck-pill").forEach((p) => p.classList.remove("active"));
        pill.classList.add("active");
        stagedDeckIds = {
          mainIds: [...picked.mainIds],
          fusionIds: [...picked.fusionIds],
          sideIds: [...(picked.sideIds || [])],
        };
        nameInput.value = picked.name;
        textarea.value = "";
        statusEl.innerHTML = `Selected Deck: <strong>${escapeHtml(picked.name)}</strong> (Main ${picked.mainIds.length} / Extra ${picked.fusionIds.length}${picked.sideIds?.length ? ` / Side ${picked.sideIds.length}` : ""})`;
      });
    });

    modalRoot.querySelector("#btn-glitch-save").addEventListener("click", async () => {
      sfx.click();
      let finalIds = stagedDeckIds;
      if (!finalIds && textarea.value.trim()) {
        const ocgMap = state.ocgRuntime?.cardsMap || cachedGlitchOcgMap || (await ensureGlitchOcgMap());
        const parsed = parseDeckInput(textarea.value, getResolver(), ocgMap);
        finalIds = { mainIds: parsed.mainIds, fusionIds: parsed.fusionIds, sideIds: parsed.sideIds || [] };
      }
      if (!finalIds || finalIds.mainIds.length < 20) {
        notify("Deck needs at least 20 valid Main Deck cards.", "error");
        return;
      }
      const deckName = nameInput.value.trim() || "Custom Import";
      ctx.profile.glitchBossDeck = {
        name: deckName,
        mainIds: finalIds.mainIds.slice(0, 60),
        fusionIds: (finalIds.fusionIds || []).slice(0, 15),
        sideIds: (finalIds.sideIds || []).slice(0, 15),
      };
      await saveProfile();
      notify(`Loaded "${deckName}" into UNKNOWN // GLITCH.`, "success");
      closeModal();
      renderTier();
    });

    modalRoot.querySelector("#btn-glitch-reset").addEventListener("click", async () => {
      sfx.click();
      ctx.profile.glitchBossDeck = null;
      await saveProfile();
      notify("UNKNOWN // GLITCH reset to Default Apex Chaos.", "info");
      closeModal();
      renderTier();
    });

    modalRoot.querySelector("#btn-glitch-cancel").addEventListener("click", () => {
      sfx.click();
      closeModal();
    });
  }

  root.innerHTML = `
    <div class="campaign-hall">
      ${gameHeader("camp", `WCT CHAMPIONSHIP • CLASSIC &amp; MODERN`, ctx.profile.dp)}

      <section class="camp-roster">
        <nav id="tier-tabs" aria-label="Campaign tiers"></nav>
        <div id="cpu-grid"></div>
        <nav class="camp-pages" aria-label="Opponent pages" hidden>
          <button aria-label="Previous page">◀</button>
          <span aria-live="polite"></span>
          <button aria-label="Next page">▶</button>
        </nav>
      </section>
      <aside class="camp-preview"></aside>
    </div>
  `;

  root.querySelector("#camp-btn-back").addEventListener("click", () => {
    sfx.click();
    ctx.onBack();
  });

  const pageSize = 8;
  const bossIndex = CPU_OPPONENTS.filter(cpu => cpu.tier === selectedTier).indexOf(boss);
  let page = Math.floor(Math.max(0, bossIndex) / pageSize);
  let pageCount = 1;
  const grid = root.querySelector("#cpu-grid");
  const pager = root.querySelector(".camp-pages");
  const [prev, next] = pager.querySelectorAll("button");
  function changePage(step) {
    if (page + step < 0 || page + step >= pageCount) return;
    page += step;
    sfx.click();
    renderPage();
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      grid.animate([{ opacity: .45, transform: `translateX(${step * 18}px)` },
                    { opacity: 1, transform: "translateX(0)" }], {duration: 180, easing: "ease-out"});
    }
  }
  prev.onclick = () => changePage(-1);
  next.onclick = () => changePage(1);
  function onPageKey(ev) {
    if (pageCount < 2 || ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey ||
        document.querySelector("#modal-root > *") || ev.target.closest?.("input,textarea,[contenteditable]")) return;
    if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return;
    ev.preventDefault();
    if (!ev.repeat) changePage(ev.key === "ArrowLeft" ? -1 : 1);
  }
  window.addEventListener("keydown", onPageKey);
  state.cleanupScreen = () => window.removeEventListener("keydown", onPageKey);

  let lastWheel = -Infinity;
  root.querySelector(".camp-roster").addEventListener("wheel", ev => {
    if (pageCount < 2 || !ev.deltaY || ev.ctrlKey || document.querySelector("#modal-root > *")) return;
    ev.preventDefault();
    const now = performance.now();
    if (now - lastWheel < 300) return;
    lastWheel = now;
    changePage(Math.sign(ev.deltaY));
  }, {passive: false});

  function renderTier() {
    const tabsEl = root.querySelector("#tier-tabs");
    tabsEl.innerHTML = "";
    tiers.forEach((label, index) => {
      const t = index + 1;
      const btn = document.createElement("button");
      const baseDp = Math.min(...CPU_OPPONENTS.filter(c => c.tier === t).map(c => c.rewardDp));
      btn.setAttribute("aria-pressed", String(t === selectedTier));
      btn.innerHTML = `<span>Tier ${numbers[index]}${isOpen(t) ? "" : " · Locked"}</span>
        <strong>${label}</strong><b>${reward(baseDp)}</b>`;
      btn.onclick = () => {
        sfx.click();
        if (selectedTier !== t) page = 0;
        selectedTier = t;
        renderTier();
        tabsEl.children[index].focus({preventScroll: true});
      };
      tabsEl.appendChild(btn);
    });

    renderPage();
  }

  function renderPage() {
    const unlocked = isOpen(selectedTier);
    const preview = root.querySelector(".camp-preview");
    const roster = CPU_OPPONENTS.filter(c => c.tier === selectedTier);
    pageCount = Math.ceil(roster.length / pageSize);
    pager.hidden = pageCount <= 1;
    prev.disabled = page === 0;
    next.disabled = page >= pageCount - 1;
    pager.querySelector("span").textContent = `${page + 1} / ${pageCount}`;
    const opponents = roster.slice(page * pageSize, (page + 1) * pageSize);
    if (!opponents.some(c => c.id === selectedId)) selectedId = opponents[0].id;
    grid.replaceChildren();

    for (const cpu of opponents) {
      const avCard = resolveCardByName(state.byName, cpu.avatarCardName);
      const alternate = cpu.alternateArtName && resolveCardByName(state.byName, cpu.alternateArtName);
      const customGlitch = cpu.isGlitchBoss ? ctx.profile.glitchBossDeck : null;
      const bossCards =
        cpu.isGlitchBoss && customGlitch?.mainIds?.length
          ? [...customGlitch.mainIds, ...(customGlitch.fusionIds || [])].map((id) => state.byId.get(id)).filter(Boolean)
          : [
              ...resolveNamesToCards(state.byName, cpu.mainNames),
              ...resolveNamesToCards(state.byName, cpu.fusionNames || []),
            ];
      const bossEra = inferBossNativeEra(cpu, bossCards);
      const portraitHtml = cpu.isGlitchBoss
        ? createGlitchAvatarHtml()
        : cpu.avatarId
          ? `<img src="/assets/avatars/400/${escapeHtml(cpu.avatarId)}.png" alt="${escapeHtml(cpu.name)}" />`
          : `<img src="${artCropUrl(avCard)}" alt="${escapeHtml(cpu.name)}" />`;
      const deckLabel = escapeHtml(customGlitch?.name || "Custom");
      const glitchMetaHtml = cpu.isGlitchBoss
        ? `<div class="plaque-glitch-meta">${
            customGlitch?.mainIds?.length
              ? `<span title="${deckLabel}">${deckLabel}</span> [${customGlitch.mainIds.length}/${(customGlitch.fusionIds || []).length}]`
              : "Default: Apex Chaos [40/6]"
          }</div>`
        : "";
      const title = `<span class="camp-title${cpu.title.length > 22 ? " long-title" : ""}">${escapeHtml(cpu.title)}</span>`;
      const nameLabel = `<strong class="camp-name${cpu.name.length > 16 ? " long-name" : ""}">${escapeHtml(cpu.name)}</strong>`;
      const cardEl = document.createElement("article");
      cardEl.className = "camp-card";
      cardEl.innerHTML = `
        <button class="camp-pick" aria-pressed="false">
          <span class="camp-art">${portraitHtml}</span>
          <span class="camp-foot">${title}${nameLabel}</span>
        </button>`;
      if (!cpu.avatarId && !cpu.isGlitchBoss) {
        recoverBossPortrait(cardEl.querySelector(".camp-art img"), avCard, alternate);
      }
      function duel() {
        if (!unlocked) return;
        sfx.click();
        const matchFormat = ctx.profile.settings?.matchFormat === "bo3" ? "bo3" : "bo1";
        const activeCpu =
          cpu.isGlitchBoss && customGlitch?.mainIds?.length
            ? {
                ...cpu,
                name: customGlitch.name ? `GLITCH // ${customGlitch.name}` : cpu.name,
                mainIds: customGlitch.mainIds,
                fusionIds: customGlitch.fusionIds || [],
                sideIds: customGlitch.sideIds || [],
              }
            : cpu;
        navigate("duel", {
          mode: "cpu",
          matchFormat,
          cpuOpponent: activeCpu,
          playerDeck: getActiveDeck(),
          returnTo: "campaign",
        });
      }

      const pick = cardEl.querySelector(".camp-pick");
      function selectBoss() {
        selectedId = cpu.id;
        grid.querySelector(".selected")?.classList.remove("selected");
        grid.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
        cardEl.classList.add("selected");
        pick.setAttribute("aria-pressed", "true");
        const curFmt = ctx.profile.settings?.matchFormat === "bo3" ? "bo3" : "bo1";
        const fmtReward = curFmt === "bo3" ? reward(Math.round(cpu.rewardDp * 1.6)) : reward(cpu.rewardDp);
        const fmtAction = unlocked ? `${curFmt === "bo3" ? "MATCH BO3" : "DUEL"} • ${fmtReward}` : "LOCKED";
        const figure = cpu.avatarId && !cpu.portraitOnly
          ? `<img class="camp-standee" src="/assets/avatars/standee/${escapeHtml(cpu.avatarId)}.png" alt="">`
          : portraitHtml;
        preview.innerHTML = `
          <div class="camp-seal"></div>
          <div class="camp-figure">${figure}</div>
          <div class="camp-panel">
            <div class="camp-heading">
              ${title}
              <span class="camp-era">${escapeHtml(bossEra)}</span>
            </div>
            ${nameLabel}
            ${glitchMetaHtml}
            ${cpu.isGlitchBoss ? '<button class="camp-import">IMPORT DECK</button>' : ""}
            <div class="match-fmt-toggle" role="group" aria-label="Match format">
              <button type="button" class="mft-opt ${curFmt === "bo1" ? "active" : ""}" data-mfmt="bo1" aria-pressed="${curFmt === 'bo1'}">SINGLE (Bo1)</button>
              <button type="button" class="mft-opt ${curFmt === "bo3" ? "active" : ""}" data-mfmt="bo3" aria-pressed="${curFmt === 'bo3'}">MATCH (Bo3)</button>
            </div>
            <button class="camp-duel" ${unlocked ? "" : "disabled"}>
              ${unlocked ? fmtAction : "LOCKED · WIN 2 IN PREV TIER"}
            </button>
          </div>`;
        if (!cpu.avatarId && !cpu.isGlitchBoss) {
          recoverBossPortrait(preview.querySelector(".camp-figure img"), avCard, alternate);
        }
        const standee = preview.querySelector(".camp-standee");
        if (standee) standee.onerror = () => { standee.parentElement.innerHTML = portraitHtml; };
        preview.querySelectorAll("[data-mfmt]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            sfx.click();
            const nextFmt = btn.dataset.mfmt === "bo3" ? "bo3" : "bo1";
            ctx.profile.settings ??= {};
            ctx.profile.settings.matchFormat = nextFmt;
            await saveProfile();
            if (btn.isConnected) {
              selectBoss();
              preview.querySelector('.mft-opt.active').focus({ preventScroll: true });
            }
          });
        });
        preview.querySelector(".camp-duel").onclick = duel;
        preview.querySelector(".camp-import")?.addEventListener("click", () => {
          sfx.click();
          openGlitchDeckModal();
        });
      }
      pick.onclick = () => { sfx.click(); selectBoss(); };
      grid.appendChild(cardEl);
      if (cpu.id === selectedId) selectBoss();
    }
  }

  renderTier();
}

function renderAiArena(root, ctx) {
  const resolveSlotBoss = (slot) =>
    matchBossToDeck(slot, {
      byId: state.byId,
      cpuOpponents: CPU_OPPONENTS,
      glitchBossDeck: ctx.profile.glitchBossDeck || null,
    });

  if (!state.aiArenaDecks) {
    const active = getActiveDeck();
    const defaultBoss = CPU_OPPONENTS.find((c) => c.tier === 6 && !c.isGlitchBoss) || CPU_OPPONENTS[0];
    const bossMain = Array.isArray(defaultBoss.mainIds)
      ? [...defaultBoss.mainIds]
      : resolveNamesToCards(state.byName, defaultBoss.mainNames).map((c) => c.id);
    const bossExtra = Array.isArray(defaultBoss.fusionIds)
      ? [...defaultBoss.fusionIds]
      : resolveNamesToCards(state.byName, defaultBoss.fusionNames || []).map((c) => c.id);
    state.aiArenaDecks = [
      {
        name: active.name,
        mainIds: [...(active.mainIds || [])],
        fusionIds: [...(active.fusionIds || [])],
        sideIds: [...(active.sideIds || [])],
      },
      {
        name: defaultBoss.name,
        mainIds: bossMain,
        fusionIds: bossExtra,
        sideIds: [],
        bossId: defaultBoss.id,
      },
    ];
  }

  const getAllPresetDecks = () => {
    const custom = Object.values(ctx.profile.customDecks || {}).map((d) => {
      const cover = resolveDeckCoverCard(d, state.byId, state.byName, null) || state.byId.get(d.mainIds?.[0]);
      const mainIds = [...(d.mainIds || [])];
      const fusionIds = [...(d.fusionIds || [])];
      const sideIds = [...(d.sideIds || [])];
      return {
        group: "MY DECKS",
        badge: "MY",
        name: d.name || "Custom Deck",
        desc: `Custom (${mainIds.length} Main • ${fusionIds.length} Extra • ${sideIds.length} Side)`,
        thumbUrl: cover ? artCropUrl(cover) : "",
        mainIds,
        fusionIds,
        sideIds,
      };
    });
    const starters = STARTER_DECKS.map((sd) => {
      const cover = resolveCardByName(state.byName, sd.coverCardName);
      const mainIds = resolveNamesToCards(state.byName, sd.mainNames).map((c) => c.id);
      const fusionIds = resolveNamesToCards(state.byName, sd.fusionNames || []).map((c) => c.id);
      return {
        group: "STARTERS",
        badge: "STARTER",
        name: sd.name,
        desc: `Starter (${mainIds.length} Main • ${fusionIds.length} Extra • 0 Side)`,
        thumbUrl: cover ? artCropUrl(cover) : "",
        mainIds,
        fusionIds,
      };
    });
    const bosses = CPU_OPPONENTS.map((cpu) => {
      const customGlitch = cpu.isGlitchBoss ? ctx.profile.glitchBossDeck : null;
      const mainIds = cpu.isGlitchBoss && customGlitch?.mainIds?.length
        ? [...customGlitch.mainIds]
        : Array.isArray(cpu.mainIds)
          ? [...cpu.mainIds]
          : resolveNamesToCards(state.byName, cpu.mainNames || []).map((c) => c.id);
      const fusionIds = cpu.isGlitchBoss && customGlitch?.mainIds?.length
        ? [...(customGlitch.fusionIds || [])]
        : Array.isArray(cpu.fusionIds)
          ? [...cpu.fusionIds]
          : resolveNamesToCards(state.byName, cpu.fusionNames || []).map((c) => c.id);
      const avCard = resolveCardByName(state.byName, cpu.avatarCardName);
      const displayName = cpu.isGlitchBoss && customGlitch?.name
        ? `GLITCH // ${customGlitch.name}`
        : cpu.name;
      return {
        group: "BOSSES",
        badge: cpu.isGlitchBoss ? "GLITCH" : "BOSS",
        name: displayName,
        desc: `${cpu.isGlitchBoss ? "Glitch" : "Boss"} (${mainIds.length} Main • ${fusionIds.length} Extra)`,
        bossId: cpu.id,
        isGlitchBoss: Boolean(cpu.isGlitchBoss),
        thumbUrl: cpu.isGlitchBoss
          ? ""
          : cpu.avatarId
            ? `/assets/avatars/104/${escapeHtml(cpu.avatarId)}.png`
            : (avCard ? artCropUrl(avCard) : ""),
        mainIds,
        fusionIds,
      };
    });
    return [...custom, ...starters, ...bosses].filter((d) => d.mainIds.length >= 20);
  };

  const arenaLabels = ["YOU", "OPPS"];
  const openArenaDeckModal = (slotIdx) => {
    const modalRoot = document.getElementById("modal-root");
    if (!modalRoot) return;
    const current = state.aiArenaDecks[slotIdx];
    const presets = getAllPresetDecks();
    let activeGroup = "ALL";
    const activePresetIdx = presets.findIndex((p) =>
      current?.bossId ? p.bossId === current.bossId : !p.bossId && p.name === current?.name
    );

    const arenaModal = openGameModal({
      modalRoot,
      tag: `AUTO ARENA • ${arenaLabels[slotIdx]}`,
      title: "CHOOSE YOUR DUEL DECK",
      size: "md",
      extraClass: "arena-picker-modal",
      closeOnBackdrop: true,
      bodyHtml: `
        <div class="arena-picker-toolbar">
          <input id="arena-deck-search" class="game-input arena-search-input" type="text" placeholder="Search deck..." />
          <div class="arena-filter-tabs" id="arena-filter-tabs">
            <button type="button" class="gtab active" data-grp="ALL">ALL</button>
            <button type="button" class="gtab" data-grp="MY DECKS">MY</button>
            <button type="button" class="gtab" data-grp="STARTERS">STARTER</button>
            <button type="button" class="gtab" data-grp="BOSSES">BOSS</button>
          </div>
        </div>
        <div class="deck-picker-grid arena-picker-grid" id="arena-picker-grid"></div>
      `,
      footerHtml: `
        <button type="button" id="btn-arena-cancel" class="blade-btn blade-dark">CANCEL</button>
      `,
    });
    if (!arenaModal) return;
    const close = () => arenaModal.close();
    const searchInput = modalRoot.querySelector("#arena-deck-search");
    const gridEl = modalRoot.querySelector("#arena-picker-grid");

    const renderPresetGrid = () => {
      gridEl.scrollTop = 0;
      const q = (searchInput.value || "").toLowerCase().trim();
      const filtered = presets
        .map((d, idx) => ({ d, idx }))
        .filter(({ d }) => {
          if (activeGroup !== "ALL" && d.group !== activeGroup) return false;
          if (q && !d.name.toLowerCase().includes(q) && !d.desc.toLowerCase().includes(q)) return false;
          return true;
        });

      if (!filtered.length) {
        gridEl.innerHTML = `<div class="arena-grid-empty">No matching decks found.</div>`;
        return;
      }
      gridEl.innerHTML = filtered
        .map(
          ({ d, idx }) => `
            <button type="button" class="deck-pick-option with-thumb ${idx === activePresetIdx ? "active" : ""}" data-idx="${idx}">
              ${
                d.isGlitchBoss
                  ? `<span class="deck-pick-thumb is-glitch">${createGlitchAvatarHtml()}</span>`
                  : d.thumbUrl
                    ? `<img class="deck-pick-thumb" src="${d.thumbUrl}" alt="" loading="lazy" />`
                    : `<span class="deck-pick-thumb"></span>`
              }
              <span class="deck-pick-meta">
                <strong>${escapeHtml(d.name)}</strong>
                <span>${escapeHtml(d.desc)}</span>
              </span>
            </button>`
        )
        .join("");

      gridEl.querySelectorAll(".deck-pick-option").forEach((cardBtn) => {
        cardBtn.addEventListener("click", () => {
          const idx = Number(cardBtn.dataset.idx);
          const picked = presets[idx];
          if (!picked || picked.mainIds.length < 20) {
            notify("Deck needs at least 20 valid Main Deck cards.", "error");
            return;
          }
          sfx.click();
          state.aiArenaDecks[slotIdx] = {
            name: picked.name || `${arenaLabels[slotIdx]} Deck`,
            mainIds: picked.mainIds.slice(0, 60),
            fusionIds: (picked.fusionIds || []).slice(0, 15),
            sideIds: (picked.sideIds || []).slice(0, 15),
            bossId: picked.bossId || null,
            isGlitchBoss: Boolean(picked.isGlitchBoss),
          };
          arenaModal.close({ restoreFocus: false });
          renderAiArena(root, ctx);
        });
      });
    };

    searchInput.addEventListener("input", renderPresetGrid);
    modalRoot.querySelectorAll("#arena-filter-tabs .gtab").forEach((tab) => {
      tab.addEventListener("click", () => {
        sfx.click();
        activeGroup = tab.dataset.grp;
        modalRoot.querySelectorAll("#arena-filter-tabs .gtab").forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        renderPresetGrid();
      });
    });
    modalRoot.querySelector("#btn-arena-cancel").addEventListener("click", () => {
      sfx.click();
      close();
    });

    renderPresetGrid();
  };

  const getSlotAceCard = (d) => {
    if (!d) return state.cards[0];
    const picked = resolveDeckCoverCard(d, state.byId, state.byName, null);
    if (picked) return picked;
    // Fallback: pick highest ATK Extra/Main monster so the showcase shows a boss card like Odin / Dark Magician
    const candidates = [...(d.fusionIds || []), ...(d.mainIds || [])]
      .map((id) => state.byId.get(id))
      .filter((c) => c && (c.frameType || "").toLowerCase() !== "spell" && (c.frameType || "").toLowerCase() !== "trap");
    if (candidates.length > 0) {
      candidates.sort((a, b) => Number(b.atk || 0) - Number(a.atk || 0));
      return candidates[0];
    }
    return state.byId.get(d?.mainIds?.[0]) || state.byId.get(d?.fusionIds?.[0]) || state.cards[0];
  };

  state.cleanupScreen?.();
  const reports = arenaReports(state.aiArenaDecks, ctx);
  // Keep the matchup anonymous until START DUEL, including after a swap.
  const renderArenaStandee = (side) => `
    <div class="arena-standee is-ai${side}" aria-hidden="true">
      <img class="arena-hooded-img" src="/assets/arena/hooded-duelist.png" alt="" draggable="false" />
    </div>`;
  const renderSlotShowcase = (slotIdx) => {
    const d = state.aiArenaDecks[slotIdx];
    const deckName = d?.name || arenaLabels[slotIdx];
    return `
      <div class="arena-showcase-col ${slotIdx === 1 ? "is-ai2" : "is-ai1"}">
        <div class="ace-card-stage arena-card-stage" id="arena-card-stage-${slotIdx}"></div>
        <div class="active-deck-plaque arena-deck-plaque">
          <div class="adp-name" title="${escapeHtml(deckName)}">${escapeHtml(deckName)}</div>
          <div class="arena-deck-actions"><button type="button" class="blade-btn blade-gold btn-xs btn-arena-change" data-slot="${slotIdx}">CHANGE DECK</button>
          <button type="button" class="arena-report-btn" id="arena-report-${slotIdx}"></button></div>
        </div>
      </div>
    `;
  };

  root.innerHTML = `
    <div class="arena-screen">
      ${gameHeader("arena", `AUTO ARENA • SPECTATE MODE`)}

      <div class="arena-stage-wrap">
        ${renderArenaStandee(1)}
        ${renderArenaStandee(2)}
        <div class="arena-vs-stage">
          ${renderSlotShowcase(0)}
          <div class="arena-center-vs">
            <img class="arena-vs-badge" src="/assets/arena_vs.png" alt="VS" draggable="false">
            <button type="button" id="btn-arena-swap" class="blade-btn blade-dark btn-xs">⇄ SWAP</button>
          </div>
          ${renderSlotShowcase(1)}
        </div>

        <div class="arena-launch-bar">
          <div class="match-fmt-toggle arena-fmt-toggle" role="group" aria-label="Arena match format">
            <button type="button" class="mft-opt ${ctx.profile.settings?.matchFormat !== "bo3" ? "active" : ""}" data-afmt="bo1">SINGLE (Bo1)</button>
            <button type="button" class="mft-opt ${ctx.profile.settings?.matchFormat === "bo3" ? "active" : ""}" data-afmt="bo3">MATCH (Bo3)</button>
          </div>
          <button type="button" id="btn-arena-start" class="blade-btn blade-gold btn-arena-start">START DUEL</button>
          <span class="arena-note">Pause or adjust the speed during the duel.</span>
        </div>
      </div>
    </div>
  `;

  [0, 1].forEach((slotIdx) => {
    const stage = root.querySelector(`#arena-card-stage-${slotIdx}`);
    if (!stage) return;
    const aceCard = getSlotAceCard(state.aiArenaDecks[slotIdx]);
    const cardEl = createHdCard(aceCard, { size: "showcase", tilt: true });
    stage.appendChild(cardEl);
  });

  state.cleanupScreen = mountArenaReports(root, reports);
  root.querySelector("#arena-btn-back").addEventListener("click", () => {
    sfx.click();
    ctx.onBack();
  });
  root.querySelectorAll(".btn-arena-change").forEach((btn) => {
    btn.addEventListener("click", () => {
      sfx.click();
      openArenaDeckModal(Number(btn.dataset.slot));
    });
  });
  root.querySelector("#btn-arena-swap").addEventListener("click", () => {
    sfx.click();
    state.aiArenaDecks = [state.aiArenaDecks[1], state.aiArenaDecks[0]];
    renderAiArena(root, ctx);
  });
  root.querySelectorAll("[data-afmt]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      sfx.click();
      const nextFmt = btn.dataset.afmt === "bo3" ? "bo3" : "bo1";
      ctx.profile.settings ??= {};
      ctx.profile.settings.matchFormat = nextFmt;
      root.querySelectorAll("[data-afmt]").forEach((b) => b.classList.toggle("active", b.dataset.afmt === nextFmt));
      await saveProfile();
    });
  });
  root.querySelector("#btn-arena-start").addEventListener("click", () => {
    sfx.click();
    const [ai1, ai2] = state.aiArenaDecks;
    if (!ai1?.mainIds?.length || !ai2?.mainIds?.length) {
      notify("Load valid decks for both sides first.", "error");
      return;
    }
    const ai1Boss = resolveSlotBoss(ai1);
    const ai2Boss = resolveSlotBoss(ai2);
    const arenaFmt = ctx.profile.settings?.matchFormat === "bo3" ? "bo3" : "bo1";
    navigate("duel", {
      mode: "spectate",
      matchFormat: arenaFmt,
      arenaSamples: reports.map(r=>r.sample),
      playerDeck: {
        id: "arena_ai1",
        tier: 6, // AUTO ruleset only. Arena AI ignores tiers.
        name: ai1.name,
        mainIds: ai1.mainIds,
        fusionIds: ai1.fusionIds || [],
        sideIds: ai1.sideIds || [],
        avatarId: ai1Boss.avatarId || null,
        isGlitchBoss: Boolean(ai1Boss.isGlitchBoss),
      },
      cpuOpponent: {
        id: "arena_ai2",
        bossId: ai2.bossId || ai2Boss.id,
        tier: 6, // Keep AUTO on MR5 for both sides.
        name: ai2.name,
        rewardDp: 0,
        avatarId: ai2Boss.isGlitchBoss ? null : (ai2Boss.avatarId || null),
        isGlitchBoss: Boolean(ai2Boss.isGlitchBoss),
        avatarCardName: ai2Boss.avatarCardName,
        mainIds: ai2.mainIds,
        fusionIds: ai2.fusionIds || [],
        sideIds: ai2.sideIds || [],
      },
      returnTo: "arena",
    });
  });
}

function renderSettings(root, ctx) {
  const icon = (name) => `<img class="opt-icon" src="/assets/options/icons/${name}.png" alt="" aria-hidden="true" draggable="false" />`;
  const activeRulesetPref = ctx.profile.settings?.ruleset || "AUTO";
  const activeBanlist = ctx.profile.settings?.banlist || "TCG";
  const tcgName = ctx.banlist?.lists?.TCG?.name || "Not loaded";
  const ocgName = ctx.banlist?.lists?.OCG?.name || "Not loaded";
  const updatedLabel = ctx.updateMeta?.updatedAt || "2026-11-12 (Base Build)";

  root.innerHTML = `
    <div class="vault-screen-bg">
      ${gameHeader("set", `GAME OPTIONS &amp; SANDBOX`, ctx.profile.dp)}

      <div class="settings-body">
        <div class="settings-card">
          <div class="setting-row">
            <div>
              <h4>${icon("sandbox")}SANDBOX MODE</h4>
              <p>Enabling Sandbox unlocks all tiers and all cards.</p>
            </div>
            <button id="set-sandbox" class="blade-btn ${ctx.profile.sandboxUnlockAll ? "blade-gold" : "blade-dark"}">
              ${ctx.profile.sandboxUnlockAll ? "ENABLED" : "DISABLED"}
            </button>
          </div>

          <div class="setting-row">
            <div>
              <h4>${icon("ruleset")}MASTER RULE / FORMAT</h4>
              <p>Auto matches the boss era (T1–4 MR1, T5 MR2, T6 MR5). Link or Pendulum cards in either deck always trigger MR5.</p>
            </div>
            <div class="game-tab-strip">
              <button class="gtab ${activeRulesetPref === "AUTO" ? "active" : ""}" data-ruleset="AUTO">AUTO <small>ERA-SYNC</small></button>
              <button class="gtab ${activeRulesetPref === "MR5" ? "active" : ""}" data-ruleset="MR5">MR5 <small>MODERN</small></button>
              <button class="gtab ${activeRulesetPref === "MR2" ? "active" : ""}" data-ruleset="MR2">MR2 <small>5D'S / XYZ</small></button>
              <button class="gtab ${activeRulesetPref === "MR1" ? "active" : ""}" data-ruleset="MR1">MR1 <small>2006</small></button>
            </div>
          </div>

          <div class="setting-row">
            <div>
              <h4>${icon("banlist")}BANLIST FORMAT</h4>
              <p>${escapeHtml(tcgName)} (West/VN) · ${escapeHtml(ocgName)} (Japan/Asia) · OFF removes card limits.</p>
            </div>
            <div class="game-tab-strip">
              <button class="gtab ${activeBanlist === "TCG" ? "active" : ""}" data-banlist="TCG">TCG</button>
              <button class="gtab ${activeBanlist === "OCG" ? "active" : ""}" data-banlist="OCG">OCG</button>
              <button class="gtab ${activeBanlist === "OFF" ? "active" : ""}" data-banlist="OFF">OFF</button>
            </div>
          </div>

          <div class="setting-row">
            <div>
              <h4>${icon("arena")}DUEL ARENA</h4>
              <p>Auto follows the boss and your motion settings. Classic restores the original board. Static skips video. Animated plays video when available.</p>
            </div>
            ${arenaControls(ctx.profile.settings)}
          </div>

          <div class="setting-row">
            <div>
              <h4>${icon("pacing")}CPU TURN PACING</h4>
              <p>Set the delay between summons, attacks and flips.</p>
            </div>
            <div class="game-tab-strip">
              <button class="gtab ${ctx.profile.settings.aiSpeed === "slow" ? "active" : ""}" data-speed="slow">SLOW (1.5s)</button>
              <button class="gtab ${(!ctx.profile.settings.aiSpeed || ctx.profile.settings.aiSpeed === "normal") ? "active" : ""}" data-speed="normal">NORMAL (1.1s)</button>
              <button class="gtab ${ctx.profile.settings.aiSpeed === "fast" ? "active" : ""}" data-speed="fast">FAST (0.6s)</button>
            </div>
          </div>

          <div class="setting-row">
            <div>
              <h4>${icon("bgm")}BACKGROUND MUSIC</h4>
              <p id="bgm-status-line">Keep it at 45% or 70% for the best experience.</p>
            </div>
            ${musicControls(ctx.profile.settings)}
          </div>

          <div class="setting-row">
            <div>
              <h4>${icon("sfx")}SOUND EFFECTS (SFX)</h4>
              <p>Adjust menu clicks, card sounds and duel effects.</p>
            </div>
            ${sfxControls(ctx.profile.settings)}
          </div>

          <div class="setting-row">
            <div>
              <h4>${icon("dp")}DUELIST POINTS</h4>
              <p>Grant +5,000 DP to open additional WCT 2006 Booster Packs.</p>
            </div>
            <button id="btn-grant-dp" class="blade-btn blade-gold">+5,000 DP</button>
          </div>
        </div>

        <div class="settings-card">
          <div class="setting-row setting-row-col">
            <div class="setting-row-head">
              <div>
                <h4>${icon("updates")}CARD &amp; BANLIST UPDATES</h4>
                <p id="upd-meta-line">Daily sync on launch · <strong>${ctx.cards.length.toLocaleString()}</strong> cards · <span>Updated <strong>${escapeHtml(updatedLabel)}</strong></span></p>
              </div>
              <div class="setting-actions-inline">
                <button id="btn-check-updates" class="blade-btn blade-gold">CHECK FOR UPDATES</button>
              </div>
            </div>
            <div id="update-preview-box" class="update-preview-box hidden"></div>
            <div id="update-progress-wrap" class="update-progress-wrap hidden">
              <div class="update-progress-track"><div id="update-progress-fill" class="update-progress-fill" style="width:0%"></div></div>
              <div id="update-progress-msg" class="update-progress-msg"></div>
            </div>
          </div>

          <div class="setting-row setting-row-col">
            <div class="setting-row-head">
              <div>
                <h4>${icon("artwork")}OFFLINE ARTWORK PACK</h4>
                <p id="art-pack-status">Checking cached card artwork...</p>
              </div>
              <button id="btn-art-download" class="blade-btn blade-dark">DOWNLOAD ALL ARTWORK</button>
            </div>
            <div id="art-progress-wrap" class="update-progress-wrap hidden">
              <div class="update-progress-track"><div id="art-progress-fill" class="update-progress-fill" style="width:0%"></div></div>
              <div id="art-progress-msg" class="update-progress-msg"></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  let pollTimer = null;
  let lastRunningType = null;
  let autoLockRetryUsed = false;

  const stopPolling = () => {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const applyStatusToUi = async (st) => {
    if (!root.querySelector("#art-pack-status")) {
      stopPolling();
      return;
    }
    const artEl = root.querySelector("#art-pack-status");
    const artBtn = root.querySelector("#btn-art-download");
    const updBtn = root.querySelector("#btn-check-updates");
    const updWrap = root.querySelector("#update-progress-wrap");
    const updFill = root.querySelector("#update-progress-fill");
    const updMsg = root.querySelector("#update-progress-msg");
    const artWrap = root.querySelector("#art-progress-wrap");
    const artFill = root.querySelector("#art-progress-fill");
    const artMsg = root.querySelector("#art-progress-msg");

    if (artEl) {
      if (st.artRemaining <= 0) {
        artEl.innerHTML = `<strong>${st.artCached.toLocaleString()} / ${st.artTotal.toLocaleString()}</strong> artworks cached locally — 100% ready offline!`;
        if (artBtn) {
          artBtn.textContent = "ALL ARTWORK CACHED";
          artBtn.disabled = true;
        }
      } else {
        artEl.innerHTML = `<strong>${st.artCached.toLocaleString()} / ${st.artTotal.toLocaleString()}</strong> cached · <strong>${st.artRemaining.toLocaleString()}</strong> missing (~${st.artRemainingMb.toLocaleString()} MB)`;
        if (artBtn) artBtn.disabled = false;
      }
    }

    const job = st.job || {};
    if (job.running) {
      lastRunningType = job.type;
      if (job.type === "update") {
        updWrap?.classList.remove("hidden");
        if (updFill) updFill.style.width = `${job.percent || 0}%`;
        if (updMsg) updMsg.textContent = `${job.percent || 0}% — ${job.message || ""}`;
        if (updBtn) updBtn.disabled = true;
        if (artBtn) artBtn.disabled = true;
      } else if (job.type === "art") {
        artWrap?.classList.remove("hidden");
        if (artFill) artFill.style.width = `${job.percent || 0}%`;
        if (artMsg) artMsg.textContent = `${job.percent || 0}% — ${job.message || ""}`;
        if (artBtn) {
          artBtn.textContent = "STOP DOWNLOAD";
          artBtn.className = "blade-btn blade-gold";
          artBtn.disabled = false;
        }
        if (updBtn) updBtn.disabled = true;
      }
      if (!pollTimer) {
        pollTimer = setInterval(refreshStatus, 800);
      }
    } else {
      if (artBtn && st.artRemaining > 0) {
        artBtn.textContent = "DOWNLOAD ALL ARTWORK";
        artBtn.className = "blade-btn blade-dark";
      }
      if (updBtn) updBtn.disabled = false;

      if (lastRunningType === "update") {
        lastRunningType = null;
        stopPolling();
        if (job.error) {
          if (!autoLockRetryUsed && /WinError\s*(5|32)|Access is denied|being used by another process/i.test(String(job.error))) {
            autoLockRetryUsed = true;
            if (updWrap) updWrap.classList.remove("hidden");
            if (updMsg) updMsg.textContent = "Finalizing files after Windows security scan — retrying automatically...";
            if (updBtn) updBtn.disabled = true;
            if (artBtn) artBtn.disabled = true;
            setTimeout(async () => {
              if (!root.querySelector("#art-pack-status")) return;
              try {
                const retryResp = await fetch("/api/update/apply", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ includeUnreleased: true }),
                });
                const retryData = await retryResp.json();
                if (retryResp.ok && retryData.ok) {
                  lastRunningType = "update";
                  refreshStatus();
                  if (!pollTimer) pollTimer = setInterval(refreshStatus, 800);
                  return;
                }
              } catch {
                // Fall through to error message below
              }
              const safeErr = /https?:|github|ignis|ygopro|urllib|errno|getaddrinfo/i.test(String(job.error || ""))
                ? "Unable to complete update. Please check your internet connection."
                : (job.message || "Update failed. Please try again.");
              if (updMsg) updMsg.textContent = safeErr;
              if (updBtn) updBtn.disabled = false;
              notify(safeErr, "error");
            }, 1200);
            return;
          }
          const safeErr = /https?:|github|ignis|ygopro|urllib|errno|getaddrinfo/i.test(String(job.error || ""))
            ? "Unable to complete update. Please check your internet connection."
            : (job.message || "Update failed. Please try again.");
          if (updMsg) updMsg.textContent = safeErr;
          notify(safeErr, "error");
        } else {
          await ctx.reloadBootstrap();
          ctx.cards = state.cards;
          ctx.banlist = state.banlist;
          ctx.updateMeta = state.updateMeta;
          ctx.passcodeAliases = state.passcodeAliases;
          const added = job.result?.addedCards ?? 0;
          notify(`Cards updated! ${added} new · ${job.result?.upgradedCards || 0} released.`, "success");
          renderSettings(root, { ...ctx, cards: state.cards, banlist: state.banlist, updateMeta: state.updateMeta, passcodeAliases: state.passcodeAliases });
        }
        return;
      }

      if (lastRunningType === "art") {
        lastRunningType = null;
        stopPolling();
        if (artWrap) artWrap.classList.remove("hidden");
        if (artFill) artFill.style.width = `${job.percent || 0}%`;
        if (artMsg) artMsg.textContent = job.message || "";
        notify(job.message || "Artwork download finished.", job.error ? "error" : "success");
      }
    }
  };

  const refreshStatus = async () => {
    try {
      const r = await fetch("/api/update/status");
      if (r.ok) {
        const st = await r.json();
        await applyStatusToUi(st);
      }
    } catch {
      // Ignore transient polling errors
    }
  };

  refreshStatus();

  root.querySelector("#set-btn-back").addEventListener("click", () => {
    stopPolling();
    sfx.click();
    ctx.onBack();
  });

  root.querySelector("#set-sandbox").addEventListener("click", async (e) => {
    sfx.click();
    ctx.profile.sandboxUnlockAll = !ctx.profile.sandboxUnlockAll;
    e.currentTarget.className = `blade-btn ${ctx.profile.sandboxUnlockAll ? "blade-gold" : "blade-dark"}`;
    e.currentTarget.textContent = ctx.profile.sandboxUnlockAll ? "ENABLED" : "DISABLED";
    await saveProfile();
    notify(ctx.profile.sandboxUnlockAll ? "Sandbox Mode ENABLED!" : "Sandbox Mode disabled.", "success");
  });

  root.querySelectorAll("[data-ruleset]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      sfx.click();
      root.querySelectorAll("[data-ruleset]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      ctx.profile.settings.ruleset = btn.dataset.ruleset;
      await saveProfile();
      notify(`Master Rule set to ${btn.textContent.trim()}`, "success");
    });
  });

  root.querySelectorAll("[data-banlist]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      sfx.click();
      root.querySelectorAll("[data-banlist]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      ctx.profile.settings.banlist = btn.dataset.banlist;
      await saveProfile();
      notify(`Banlist set to ${btn.dataset.banlist}`, "success");
    });
  });

  bindDuelSettings(root, ctx.profile, saveProfile);

  root.querySelectorAll("[data-speed]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      sfx.click();
      root.querySelectorAll("[data-speed]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      ctx.profile.settings.aiSpeed = btn.dataset.speed;
      await saveProfile();
    });
  });

  root.querySelector("#btn-grant-dp").addEventListener("click", async () => {
    ctx.profile.dp += 5000;
    await saveProfile();
    sfx.packRip(true);
    stopPolling();
    renderSettings(root, ctx);
    notify("+5,000 DP granted!", "success");
  });

  root.querySelector("#btn-check-updates").addEventListener("click", async (e) => {
    sfx.click();
    const btn = e.currentTarget;
    const box = root.querySelector("#update-preview-box");
    btn.disabled = true;
    btn.textContent = "CHECKING...";
    box.classList.remove("hidden");
    box.innerHTML = `<span>Checking for updates...</span>`;
    try {
      const resp = await fetch("/api/update/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ includeUnreleased: true }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || "Check failed");
      const sample = (data.sampleNewCards || []).length
        ? `<div class="update-sample">Examples: ${escapeHtml(data.sampleNewCards.join(", "))}</div>`
        : "";
      box.innerHTML = `
        <div class="update-preview-top">
          <div>
            <strong>${data.newCardsCount > 0 ? `+${data.newCardsCount.toLocaleString()} new cards available` : "Card pool is up to date"}</strong>
            <div>Banlists: TCG (${escapeHtml(data.tcgBanlist)}) · OCG (${escapeHtml(data.ocgBanlist)}) · ~${data.estimatedSizeMb} MB</div>
            ${sample}
          </div>
          <button id="btn-apply-update" class="blade-btn blade-gold">${data.newCardsCount > 0 ? "UPDATE NOW" : "SYNC BANLIST & SCRIPTS"}</button>
        </div>
      `;
      box.querySelector("#btn-apply-update").addEventListener("click", async () => {
        sfx.click();
        autoLockRetryUsed = false;
        box.classList.add("hidden");
        const applyResp = await fetch("/api/update/apply", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ includeUnreleased: true }),
        });
        const applyData = await applyResp.json();
        if (!applyResp.ok || !applyData.ok) {
          notify(applyData.error || "Could not start update.", "error");
          return;
        }
        lastRunningType = "update";
        refreshStatus();
        if (!pollTimer) pollTimer = setInterval(refreshStatus, 800);
      });
    } catch (err) {
      box.innerHTML = `<span class="update-err">Could not check updates. Please check your internet connection and try again.</span>`;
    } finally {
      btn.disabled = false;
      btn.textContent = "CHECK FOR UPDATES";
    }
  });

  root.querySelector("#btn-art-download").addEventListener("click", async (e) => {
    sfx.click();
    if (lastRunningType === "art") {
      await fetch("/api/art/cancel", { method: "POST" });
      return;
    }
    const resp = await fetch("/api/art/download-all", { method: "POST" });
    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      notify(data.error || "Could not start artwork download.", "error");
      return;
    }
    if (data.alreadyComplete) {
      notify("All card artworks are already cached locally!", "success");
      refreshStatus();
      return;
    }
    lastRunningType = "art";
    refreshStatus();
    if (!pollTimer) pollTimer = setInterval(refreshStatus, 800);
  });

  return stopPolling;
}

function applyAutoUiScale() {
  const vw = window.innerWidth || 1600;
  const vh = window.innerHeight || 900;
  const raw = Math.min(vw / 1600, vh / 900);
  const scale = Math.round(Math.max(1, Math.min(2.0, raw)) * 100) / 100;
  const rootStyle = document.documentElement.style;
  rootStyle.setProperty("--ui-scale", String(scale));
  rootStyle.setProperty("--app-w", `${(vw / scale).toFixed(2)}px`);
  rootStyle.setProperty("--app-h", `${(vh / scale).toFixed(2)}px`);
  rootStyle.zoom = "";
}

async function boot() {
  applyAutoUiScale();
  window.addEventListener("resize", applyAutoUiScale);
  vfx.init();
  const intro = prepareIntro(document.querySelector(".dx-intro"));
  intro.setProgress(6, "Loading Card Catalog");

  // Start Tier 1 Hub + core SFX byte preloading IMMEDIATELY in parallel with bootstrap/WASM
  // so time spent reading the Intro letter is productively used.
  const tier1Task = preloadEssentialTier1((p) => {
    const scaled = 22 + Math.round(p.percent * 0.78);
    intro.setProgress(scaled, p.stage);
  });

  const res = await fetch("/api/bootstrap");
  const data = await res.json();
  intro.setProgress(24, "Initializing Duel Engine");
  state.cards = data.cards;
  state.packs = data.packs;
  state.profile = data.profile;
  state.profile.settings = { ...(state.profile.settings || {}), includeUnreleased: true };
  state.banlist = data.banlist || null;
  state.updateMeta = data.updateMeta || null;
  state.passcodeAliases = data.passcodeAliases || {};

  const lookup = buildCardLookup(state.cards);
  state.byId = lookup.byId;
  state.byName = lookup.byName;

  const [wasmBuf, ocgStrings] = await Promise.all([
    fetch("/js/vendor/ocgcore/ocgcore.sync.wasm").then((r) => {
      if (!r.ok) throw new Error(`Failed loading OCGCore WASM (${r.status})`);
      return r.arrayBuffer();
    }),
    fetch("/api/ocg/strings").then((r) => r.json()),
  ]);
  state.ocgRuntime = await loadOcgRuntime({
    wasmBinary: new Uint8Array(wasmBuf),
    ocgCards: null,
    ocgScripts: null,
    ocgStrings,
    byId: state.byId,
    byName: state.byName,
  });

  if (seedStarterTrunkIfNeeded()) {
    await saveProfile();
  }

  sfx.setVolume(state.profile.settings?.sfxVolume ?? state.profile.settings?.volume ?? 0.65);
  sfx.setMuted(state.profile.settings?.muted);
  bgm.setVolume(state.profile.settings?.musicVolume ?? 0.45);
  bgm.setEnabled(state.profile.settings?.duelBgm !== false);
  const unlockAudioOnce = () => {
    bgm.unlock();
    window.removeEventListener("pointerdown", unlockAudioOnce);
    window.removeEventListener("keydown", unlockAudioOnce);
  };
  window.addEventListener("pointerdown", unlockAudioOnce, { passive: true });
  window.addEventListener("keydown", unlockAudioOnce, { passive: true });
  window.addEventListener("keydown", (ev) => {
    if (ev.key === "F11") {
      ev.preventDefault();
      toggleFullscreen();
    }
  });

  const ensureStartupFullscreen = () => {
    try {
      const api = window.pywebview?.api;
      if (!api?.toggle_fullscreen) return;
      const alreadyAutoFs = sessionStorage.getItem("wct_auto_fs") === "1";
      sessionStorage.setItem("wct_auto_fs", "1");
      if (!alreadyAutoFs && !isWindowFullscreen()) {
        Promise.resolve(api.toggle_fullscreen()).finally(() => {
          setTimeout(() => void syncNativeFullscreenFrame(true), 120);
        });
      } else if (isWindowFullscreen()) {
        setTimeout(() => void syncNativeFullscreenFrame(true), 80);
      }
    } catch {
      // Ignore storage or bridge errors on non-desktop runtimes
    }
  };
  if (window.pywebview?.api?.toggle_fullscreen) {
    ensureStartupFullscreen();
  } else {
    window.addEventListener("pywebviewready", ensureStartupFullscreen, { once: true });
  }

  // Fail-open cap on Tier 1 visual/audio warm-up so boot never stalls excessively
  await Promise.race([tier1Task, new Promise((r) => setTimeout(r, 4500))]);
  await intro.ready();
  await navigate("hub");
  startBackgroundTier2();
  void syncCardsOnLaunch();
}

async function syncCardsOnLaunch() {
  try {
    const response = await fetch("/api/update/auto", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ includeUnreleased: true }),
    });
    if (!response.ok) return;
    let { job } = await response.json();
    if (!job?.automatic) return;
    while (job.running) {
      await new Promise(resolve => setTimeout(resolve, 1500));
      const status = await fetch("/api/update/job");
      if (!status.ok) return;
      job = await status.json();
      if (!job.automatic) return;
    }
    if (job.error || job.phase !== "done") return;
    if (state.updateMeta?.lastSyncAt === job.result?.lastSyncAt) return;
    await reloadBootstrap(true);
    if (state.screen === "hub" && (job.result?.addedCards || job.result?.upgradedCards)) {
      notify(job.message, "success");
    }
  } catch (err) {
    console.warn("Card sync unavailable. Using installed cards.", err);
  }
}

boot().catch((err) => {
  console.error(err);
  document.getElementById("screen-root").innerHTML = `<div class="loading-screen"><p style="color:#ef4444;">Failed to boot WCT 2006 DX: ${escapeHtml(err.message)}</p></div>`;
});
