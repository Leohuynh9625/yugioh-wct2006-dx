/**
 * Full-Viewport 3D WebGL Duel Screen powered by ThreeArena + Master Duel HUD:
 * - True 3D stone arena, flickering braziers, physical 3D cards with 813x1185 scans
 * - Projected floating ATK/DEF plates over face-up monsters
 * - Angled Duel Disk LP meters + Master Duel Phase Orb + Arcing Full-Card Hand
 * - Click action blades + Drag-to-Play + Bezier Attack Targeting Arrows
 */

import { describeTransfer, flyTransfer } from "./card_transfer.js";
import { sfx, bgm } from "../audio.js";
import { damageShake, protectMonster, lpEnergy } from "./combat_feedback.js";
import { vfx } from "../vfx.js";
import {
  OcgAttribute,
  OcgDuelEngine,
  OcgLocation,
  OcgMessageType,
  OcgPosition,
  OcgRace,
  OcgResponseType,
  SelectIdleCMDAction,
  cardMatchesAnnounceOpcodes,
  parseFieldPlaceMask,
} from "../engine/ocg_engine.js";
import { chooseOcgAiResponse, describeAiResponse } from "../engine/ocg_ai.js";
import { resolveMatchRuleset, createSideTelemetry } from "../engine/boss_profiles.js";
import { analyzeDeck } from "../engine/ai_deck_plan.js";
import { analyzeArena } from "../engine/arena_strategy.js";
import { synthesizeBossSideDeck, computeAiSideSwap, decideAiTurnOrder, createBanLimitLookup } from "../engine/match_side_ai.js";
import { runCoinTossAndTurnChoiceOverlay, runSideDeckOverlay } from "./match_overlays.js";
import { openGameModal, openConfirmModal } from "./ui_kit.js";
import { AtemTagController, checkAtemAwakening, isAtemTagAllowed } from "../engine/atem_tag.js";
import { openDuelSettings } from "./duel_settings.js";
import { mountArenaTheme, resolveArenaTheme } from "./arena_theme.js";
import { ThreeArena, summonForce } from "./three_arena.js";
import { createHdCard, renderCardInspector, createInspectorHover, scrollInspectorDescription, artCropUrl, artFullUrl, escapeHtml, createGlitchAvatarHtml, SVG_ICONS } from "./card_render.js";
import { burstPortrait, chargePortrait, portraitBurstDuration } from "./portrait_burst.js";
import { createVictoryRenderer, victoryLabels, resultLabels } from "./victory.js";
import { resolveCardSkin, createInspectorFoilHost } from "./card_foil.js";
import { listCounters } from "../data/counters.js";

// Quick play uses the engine labels. Shorten only the visible hand controls.
const HAND_BUTTON_LABELS = new Map([
  ["SET S/T", "SET"],
  ["NORMAL SUMMON", "SUMMON"],
]);

const HIGH_IMPACT_CARDS = new Set([
  "Mirror Force",
  "Heavy Storm",
  "Raigeki",
  "Dark Hole",
  "Monster Reborn",
  "Power Bond",
  "Limiter Removal",
  "Torrential Tribute",
  "Magic Cylinder",
  "Ring of Destruction",
  "Solemn Judgment",
  "Burst Stream of Destruction",
  "Dark Magic Attack",
  "Snatch Steal",
  "Change of Heart",
  "Polymerization",
  "Miracle Fusion",
  "Megamorph",
]);

function mergeSideTelemetry(dst, src) {
  if (!dst || !src) return;
  for (const key of Object.keys(dst)) {
    dst[key] = (Number(dst[key]) || 0) + (Number(src[key]) || 0);
  }
}

export function startDuelScreen(root, ctx, config) {
  const { byId, byName, resolveList, profile, banlist, onExit } = ctx;
  const { mode, cpuOpponent, playerDeck } = config;
  const isSpectate = mode === "spectate";
  const format = config.isTournament || config.matchFormat === "bo3" ? "bo3" : "bo1";

  let outerDestroyed = false;
  let activeCleanup = null;

  const getBanLimit = createBanLimitLookup(banlist, profile.settings?.banlist || "TCG");

  const buildFreshSeries = () => {
    if (mode === "puzzle") {
      return {
        format: "bo1",
        targetWins: 1,
        gameNumber: 1,
        wins: [0, 0],
        lastLoser: null,
        matchRule: resolveMatchRuleset({ mode: "puzzle" }),
        origP0: { main: [], extra: [], side: [] },
        origP1: { main: [], extra: [], side: [] },
        curP0: { main: [], extra: [], side: [] },
        curP1: { main: [], extra: [], side: [] },
        cumTelemetry: [createSideTelemetry(), createSideTelemetry()],
      };
    }

    const p0Main = (playerDeck.mainIds || []).map((id) => byId.get(id)).filter(Boolean);
    const p0Fus = (playerDeck.fusionIds || []).map((id) => byId.get(id)).filter(Boolean);
    let p0Side = (playerDeck.sideIds || []).map((id) => byId.get(id)).filter(Boolean);
    if (isSpectate && format === "bo3" && p0Side.length === 0) {
      p0Side = synthesizeBossSideDeck(playerDeck, p0Main, p0Fus, byName, getBanLimit);
    }

    const p1Main = Array.isArray(cpuOpponent.mainIds)
      ? cpuOpponent.mainIds.map((id) => byId.get(id)).filter(Boolean)
      : resolveList(cpuOpponent.mainNames);
    const p1Fus = Array.isArray(cpuOpponent.fusionIds)
      ? cpuOpponent.fusionIds.map((id) => byId.get(id)).filter(Boolean)
      : resolveList(cpuOpponent.fusionNames || []);
    let p1Side = Array.isArray(cpuOpponent.sideIds)
      ? cpuOpponent.sideIds.map((id) => byId.get(id)).filter(Boolean)
      : Array.isArray(cpuOpponent.sideNames)
        ? resolveList(cpuOpponent.sideNames)
        : [];
    if (format === "bo3" && p1Side.length === 0) {
      p1Side = synthesizeBossSideDeck(cpuOpponent, p1Main, p1Fus, byName, getBanLimit);
    }

    const matchRule = resolveMatchRuleset({
      requestedMode: config.ruleset || profile.settings?.ruleset || "AUTO",
      mode,
      playerCards: [...p0Main, ...p0Fus, ...p0Side],
      oppCards: [...p1Main, ...p1Fus, ...p1Side],
      playerSpec: playerDeck,
      cpuOpponent,
    });

    return {
      format,
      targetWins: format === "bo3" ? 2 : 1,
      gameNumber: 1,
      wins: [0, 0],
      lastLoser: null,
      matchRule,
      origP0: { main: [...p0Main], extra: [...p0Fus], side: [...p0Side] },
      origP1: { main: [...p1Main], extra: [...p1Fus], side: [...p1Side] },
      curP0: { main: [...p0Main], extra: [...p0Fus], side: [...p0Side] },
      curP1: { main: [...p1Main], extra: [...p1Fus], side: [...p1Side] },
      cumTelemetry: [createSideTelemetry(), createSideTelemetry()],
    };
  };

  let series = buildFreshSeries();

  const p0DisplayName = isSpectate ? (playerDeck?.name || "YOU") : (profile.duelistName || "WCT Challenger");
  const p1DisplayName = mode === "puzzle" ? config.puzzle?.title : cpuOpponent?.name || "CPU";

  const computePlans = () => {
    const p0Plan = analyzeDeck(series.curP0.main, series.curP0.extra);
    const p1Plan = analyzeDeck(series.curP1.main, series.curP1.extra);
    if (isSpectate) {
      p0Plan.arena = analyzeArena(p0Plan, series.curP0.main, series.curP0.extra, config.arenaSamples?.[0]);
      p1Plan.arena = analyzeArena(p1Plan, series.curP1.main, series.curP1.extra, config.arenaSamples?.[1]);
    }
    return { p0Plan, p1Plan };
  };

  const launchNextGame = async () => {
    if (outerDestroyed) return;
    if (mode === "puzzle") {
      activeCleanup = mountSingleDuelGame(root, ctx, config, series, 0, callbacks);
      return;
    }

    const { p0Plan, p1Plan } = computePlans();
    const p0PreferSecond = decideAiTurnOrder(p0Plan) === "second";
    const p1PreferSecond = decideAiTurnOrder(p1Plan) === "second";

    const toss = runCoinTossAndTurnChoiceOverlay(root, {
      isSpectate,
      chooserSide: series.lastLoser,
      p0PreferSecond,
      p1PreferSecond,
      gameNumber: series.gameNumber,
      score: [...series.wins],
      matchFormat: series.format,
      tournamentRoundLabel: config.tournamentRoundLabel || "",
      rulesetBadge: series.matchRule.badgeLabel,
    });
    activeCleanup = () => toss.cancel();
    const tossRes = await toss.promise;
    if (outerDestroyed) return;
    if (tossRes?.cancelled) {
      onExit?.();
      return;
    }
    const startingPlayer = tossRes?.startingPlayer === 1 ? 1 : 0;
    activeCleanup = mountSingleDuelGame(root, ctx, config, series, startingPlayer, callbacks);
  };

  const callbacks = {
    onStartNextBo3Game: async () => {
      if (outerDestroyed) return;
      activeCleanup?.();
      activeCleanup = null;

      const { p0Plan, p1Plan } = computePlans();
      const cpuGoingFirstNext =
        series.lastLoser === 1
          ? decideAiTurnOrder(p1Plan) === "first"
          : false;
      const cpuSwap = computeAiSideSwap({
        mainCards: series.curP1.main,
        extraCards: series.curP1.extra,
        sideCards: series.curP1.side,
        oppTelemetry: series.cumTelemetry[0],
        goingFirstNext: cpuGoingFirstNext,
        deckPlan: p1Plan,
        aceCardName: cpuOpponent?.avatarCardName || "",
      });
      series.curP1 = {
        main: cpuSwap.mainCards,
        extra: cpuSwap.extraCards,
        side: cpuSwap.sideCards,
      };

      if (isSpectate) {
        const p0GoingFirstNext =
          series.lastLoser === 0
            ? decideAiTurnOrder(p0Plan) === "first"
            : false;
        const p0Swap = computeAiSideSwap({
          mainCards: series.curP0.main,
          extraCards: series.curP0.extra,
          sideCards: series.curP0.side,
          oppTelemetry: series.cumTelemetry[1],
          goingFirstNext: p0GoingFirstNext,
          deckPlan: p0Plan,
          aceCardName: playerDeck?.coverCardName || "",
        });
        series.curP0 = {
          main: p0Swap.mainCards,
          extra: p0Swap.extraCards,
          side: p0Swap.sideCards,
        };
        if (p0Swap.swapCount > 0 || cpuSwap.swapCount > 0) {
          ctx.notify?.(
            `Auto Siding: ${p0DisplayName} (${p0Swap.swapCount}) • ${p1DisplayName} (${cpuSwap.swapCount})`,
            "info",
          );
        }
        launchNextGame();
        return;
      }

      const siding = runSideDeckOverlay(root, ctx, {
        gameNumber: series.gameNumber,
        origCounts: {
          main: series.origP0.main.length,
          extra: series.origP0.extra.length,
          side: series.origP0.side.length,
        },
        currentDeck: series.curP0,
        deckSkinSource: playerDeck,
      });
      activeCleanup = () => siding.cancel();
      const sideRes = await siding.promise;
      if (outerDestroyed) return;
      if (sideRes?.cancelled) {
        if (config.isTournament && typeof config.onTournamentMatchEnd === "function") {
          await config.onTournamentMatchEnd({
            won: false,
            forfeited: true,
            score: [series.wins[0], Math.max(series.wins[1], 2)],
            atemTagged: false,
          });
        }
        onExit?.();
        return;
      }
      series.curP0 = {
        main: sideRes.main,
        extra: sideRes.extra,
        side: sideRes.side,
      };
      launchNextGame();
    },
    onRematchSeries: () => {
      if (outerDestroyed) return;
      activeCleanup?.();
      activeCleanup = null;
      series = buildFreshSeries();
      launchNextGame();
    },
  };

  launchNextGame();

  return function masterCleanup() {
    outerDestroyed = true;
    activeCleanup?.();
    activeCleanup = null;
  };
}

function mountSingleDuelGame(root, ctx, config, series, startingPlayer, seriesCallbacks) {
  const { byId, resolveCard, resolveList, profile, saveProfile, onExit } = ctx;
  const { mode, cpuOpponent, puzzle, playerDeck } = config;
  let theme = resolveArenaTheme(cpuOpponent, mode, profile.settings?.arenaMode);

  let destroyed = false;
  let aiTimer = null;
  let aiFrameRaf = null;
  let aiFrameYieldTimer = null;
  let statRaf = null;
  let arena = null;
  let duelFX = null;
  let lastTurnSlashed = 0;
  let lastBattleSlashedTurn = 0;

  let selectedHandIdx = null;
  let pendingOcgSelect = null; // { prompt, targetZones, onZonePick, onCancel }
  let aimingAttack = null; // { attackerZone, startPt, dragStarted }
  let draggingHand = null; // { handIndex, startX, startY, moved, el }
  let lastRenderedPrompt = null;
  let stepEventDelayMs = 0;
  let dismissCallout = null;
  let lethalHoldUntil = 0;
  let pendingStrike = null;
  let cinematicSeq = 0;
  let hoveredZoneInfo = null;
  let visualBusyUntil = 0;
  let phaseTypoBusyUntil = 0;
  let blockingCinematicUntil = 0;
  let promptSyncTimer = null;
  let uiUnlockTimer = null;
  let boardCommitTimer = null;
  let displayedBoard = null;
  const hiddenVisualSlots = new Set();
  let lastBeatKind = "";
  let lastBeatStartAt = 0;
  let lastBeatStackCount = 0;
  let lastPhaseTypoKey = "";
  let suppressInitEvents = true;
  const PHASE_TYPO_TITLES = {
    STANDBY: "Standby Phase",
    MAIN1: "Main Phase 1",
    BATTLE: "Battle Phase",
    MAIN2: "Main Phase 2",
    END: "End Phase",
  };
  const counterPulseUntil = new Map();
  let chanceBusyUntil = 0;
  const calloutTimers = new Set();
  const atemDemoTimers = new Set();
  let atemDemoActive = false;

  function scheduleAtemTimer(ms, fn) {
    const t = setTimeout(() => {
      atemDemoTimers.delete(t);
      if (!destroyed) fn();
    }, ms);
    atemDemoTimers.add(t);
    return t;
  }

  function clearAtemDemo() {
    atemDemoTimers.forEach((t) => clearTimeout(t));
    atemDemoTimers.clear();
    atemDemoActive = false;
    root.querySelectorAll(".is-atem-focus, .is-atem-press, .is-atem-picked").forEach((el) => {
      el.classList.remove("is-atem-focus", "is-atem-press", "is-atem-picked");
    });
    const tray = root.querySelector("#duel-prompt-tray");
    if (tray?.classList.contains("is-atem-demo")) {
      tray.inert = false;
      tray.classList.remove("is-atem-demo");
      closePromptTray();
    }
    vfx.clearArrow();
  }

  const isSpectate = mode === "spectate";
  let spectatePaused = false;
  let cinema = isSpectate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function p0Label(possessive = false) {
    if (atemTagged) return possessive ? "Pharaoh Atem's" : "PHARAOH ATEM";
    return possessive ? "Your" : "YOU";
  }

  const dispLp = [
    mode === "puzzle" ? (puzzle.playerLp ?? 8000) : 8000,
    mode === "puzzle" ? (puzzle.oppLp ?? 8000) : 8000,
  ];
  const lpAnimTimers = [null, null];

  const engine = new OcgDuelEngine(ctx.ocgRuntime, {
    humanSide: isSpectate ? -1 : 0,
    spectateSide0: isSpectate,
    arenaSamples: isSpectate ? config.arenaSamples : null,
    autoResolvePrompts: false,
    chainMode: profile.settings?.chainMode || "AUTO",
    aiDecider: null,
    p1AiProfile: isSpectate || mode === "puzzle" ? null : cpuOpponent,
    p0Name: isSpectate ? (playerDeck?.name || "YOU") : (profile.duelistName || "WCT Challenger"),
    p1Name: mode === "puzzle" ? puzzle.title : cpuOpponent.name,
    onEvent: handleEngineEvent,
  });

  const atemAllowed = !config.isTournament && isAtemTagAllowed(mode, cpuOpponent);
  let atemAwakened = atemAllowed;
  let atemAwakenReason = atemAllowed ? "READY" : "";
  let atemCrisisAnnounced = false;
  let atemTagged = false;
  let atemController = null;

  function isBlockingPrompt() {
    const p = engine.pendingPrompt;
    if (!p) return false;
    if (p.player !== 0) return true;
    return p.type !== OcgMessageType.SELECT_IDLECMD && p.type !== OcgMessageType.SELECT_BATTLECMD;
  }

  function remainingVisualMs() {
    return Math.max(0, visualBusyUntil - performance.now());
  }

  function isActionInputLocked() {
    const now = performance.now();
    return now < Math.max(visualBusyUntil, phaseTypoBusyUntil, blockingCinematicUntil) - 20;
  }

  function scheduleUiUnlockRefresh() {
    const lockUntil = Math.max(visualBusyUntil, phaseTypoBusyUntil, blockingCinematicUntil);
    const waitMs = Math.max(0, lockUntil - performance.now());
    if (waitMs <= 10) return;
    if (uiUnlockTimer) clearTimeout(uiUnlockTimer);
    uiUnlockTimer = setTimeout(() => {
      uiUnlockTimer = null;
      if (!destroyed && remainingVisualMs() <= 25) {
        renderAll({ immediate: true });
      }
    }, waitMs + 20);
  }

  function scheduleVisualBeat(beatDurationMs, fn, { gapMs = 45, holdMs = beatDurationMs, isPhase = false, blockInput = false, coalesceKind = "", coalesceStaggerMs = 110 } = {}) {
    if (destroyed) return 0;
    const now = performance.now();
    const reserveMs = Math.max(0, holdMs);
    let startDelay;
    if (coalesceKind && coalesceKind === lastBeatKind && lastBeatStartAt >= now - 20) {
      startDelay = Math.max(0, lastBeatStartAt - now) + Math.min(4, lastBeatStackCount) * coalesceStaggerMs;
      lastBeatStackCount++;
      visualBusyUntil = Math.max(visualBusyUntil, now + startDelay + reserveMs + gapMs);
    } else {
      startDelay = Math.max(0, visualBusyUntil - now);
      lastBeatKind = coalesceKind || "";
      lastBeatStartAt = now + startDelay;
      lastBeatStackCount = 1;
      visualBusyUntil = now + startDelay + reserveMs + gapMs;
    }
    const endOffset = startDelay + reserveMs;
    if (isPhase) {
      phaseTypoBusyUntil = Math.max(phaseTypoBusyUntil, now + endOffset);
    }
    if (blockInput || isPhase) {
      blockingCinematicUntil = Math.max(blockingCinematicUntil, now + endOffset);
      scheduleUiUnlockRefresh();
    }
    stepEventDelayMs = Math.max(stepEventDelayMs, endOffset);
    const tid = setTimeout(() => {
      calloutTimers.delete(tid);
      if (!destroyed) fn(startDelay);
    }, Math.max(0, startDelay));
    calloutTimers.add(tid);
    return endOffset;
  }

  function stepAfterPlayerAction() {
    clearSelections();
    renderAll();
    syncOcgPromptUi();
    maybeScheduleAi();
  }

  let matchRule = series.matchRule;
  if (mode === "puzzle") {
    engine.loadPuzzleState(puzzle, resolveCard, resolveList);
    dispLp[0] = engine.players[0].lp;
    dispLp[1] = engine.players[1].lp;
  } else {
    engine.startMatch(
      series.curP0.main,
      series.curP0.extra,
      series.curP1.main,
      series.curP1.extra,
      startingPlayer,
      null,
      matchRule.effectiveRuleset,
    );
  }
  const activeRuleset = matchRule.effectiveRuleset;
  suppressInitEvents = false;

  const oppPortraitId =
    mode === "puzzle"
      ? resolveCard(puzzle.oppMonsters?.[0]?.name || "Kuriboh")?.artId || 40640057
      : resolveCard(cpuOpponent.avatarCardName)?.artId || 40640057;

  const oppStandeeIsFallback = mode === "puzzle" || cpuOpponent?.portraitOnly || (!cpuOpponent?.avatarId && !cpuOpponent?.isGlitchBoss);

  function duelHud(side, portrait) {
    const who = side ? "opp" : "player";
    const name = escapeHtml(engine.players[side].name);
    return `
      <div class="duel-disk-hud ${who}-hud" ${side ? 'id="opp-portrait-drop"' : ""}>
        <svg class="hud-trim" viewBox="0 0 300 90" preserveAspectRatio="none" aria-hidden="true">
          <path d="M50 7H200L206 11H300M50 83H201L207 87H300" stroke="currentColor" opacity=".8"/>
          <path d="M98 7l4-4h97l6 4M98 83l4 4h98l4-2" stroke="currentColor" opacity=".55"/>
          <path fill="#d2ac68" d="M200 3l5-2h28l-6 7h-21zM237 1h5l-6 7h-5zM246 1h5l-6 7h-5zM255 1h5l-6 7h-5zM264 1h5l-6 7h-5zM273 1h27v7h-33zM201 85h99v5h-92z"/>
        </svg>
        <div class="hud-hex">
          ${portrait}
          <svg class="hud-brackets" viewBox="0 0 96 84" aria-hidden="true">
            <path d="M38 2H25L2 42L25 82H38 M58 2H71L94 42L71 82H58"/>
          </svg>
        </div>
        <div class="hud-meter-col">
          <div class="hud-duelist-row">
            <span class="hud-name" title="${name}">${name}</span>
            <span class="hud-counts" id="${who}-counts"></span>
          </div>
          <div class="hud-gauge">
            <div class="hud-lp-track">
              <div class="hud-lp-trail" id="lp-trail-${side}"></div>
              <div class="hud-lp-fill" id="lp-fill-${side}"></div>
            </div>
          </div>
          <div class="hud-lp-digits" id="lp-num-${side}">${dispLp[side]}</div>
        </div>
      </div>`;
  }

  function updateHudCounts(side, hand, deck) {
    const el = root.querySelector(side ? "#opp-counts" : "#player-counts");
    if (!el) return;
    const player = engine.players[side];
    const counts = [`H:${hand ?? player.hand.length}`, `GY:${player.graveyard.length}`];
    if (!side) counts.unshift(`D:${deck ?? player.deck.length}`);
    if (player.banished.length) counts.push(`BAN:${player.banished.length}`);
    if (el.dataset.counts === counts.join(" ")) return;
    el.dataset.counts = counts.join(" ");
    el.replaceChildren(...counts.map(value => {
      const chip = document.createElement("span");
      chip.textContent = value;
      return chip;
    }));
  }

  root.innerHTML = `
    <div class="duel-viewport" id="duel-viewport">
      <!-- Opponent Standee & Fanned Hand tucked physically behind the transparent 3D duel table -->
      <div class="opp-stage-layer" id="opp-stage-layer">
        <div class="opp-boss-standee${oppStandeeIsFallback ? " is-fallback" : ""}${cpuOpponent?.isGlitchBoss ? " is-glitch" : ""}" id="opp-boss-standee">
          ${
            mode !== "puzzle" && cpuOpponent?.isGlitchBoss
              ? createGlitchAvatarHtml("opp-boss-glitch")
              : mode !== "puzzle" && cpuOpponent?.avatarId
                ? `<img class="opp-boss-img" id="opp-boss-img" src="/assets/avatars/${cpuOpponent.portraitOnly ? "400" : "standee"}/${escapeHtml(cpuOpponent.avatarId)}.png" data-fallback-src="/assets/avatars/400/${escapeHtml(cpuOpponent.avatarId)}.png" alt="${escapeHtml(cpuOpponent.name)}" />`
                : `<img class="opp-boss-img" id="opp-boss-img" src="${artCropUrl({ artId: oppPortraitId })}" alt="CPU" />`
          }
        </div>
        <div class="opp-hand-arc" id="opp-hand-strip"></div>
      </div>

      <div id="three-canvas-host" class="three-canvas-host"></div>
      <div id="stat-plates-layer" class="stat-plates-layer"></div>
      <div id="deck-hover-badge" class="deck-hover-badge hidden"></div>

      <!-- Invisible Direct Attack target over the visible opponent standee above the far board rim -->
      <button type="button" class="opp-boss-hitbox" id="opp-boss-hitbox" tabindex="-1" aria-label="Direct attack opponent"></button>

      <!-- Top-Center Duel Banner (hidden by CSS) -->
      <div class="duel-phase-banner" id="duel-phase-banner">
        <span class="dpb-rule dpb-rule-${activeRuleset.toLowerCase()}" id="ruleset-badge" title="${escapeHtml(matchRule.upgraded ? `Auto-upgraded from ${matchRule.requestedMode}: ${matchRule.upgradeReason}` : `Active Format: ${matchRule.badgeLabel}`)}">${escapeHtml(matchRule.badgeLabel)}</span>
        <span class="dpb-sep">•</span>
        <span class="dpb-turn" id="turn-badge">TURN 1</span>
        <span class="dpb-sep">•</span>
        <span class="dpb-text" id="status-banner">DUEL START</span>
      </div>

      <!-- Left Collapsible Card Detail Drawer -->
      <aside class="duel-detail-panel" id="duel-detail-panel">
        <div class="inspector-scroll studio-inspector" id="duel-inspector"></div>
        <div class="detail-btn-row">
          <button id="btn-toggle-log" class="blade-btn blade-dark btn-xs">LOG</button>
          <button id="btn-view-gy" class="blade-btn blade-dark btn-xs">GY</button>
          <button id="btn-view-ban" class="blade-btn blade-dark btn-xs">BAN</button>
          <button id="btn-view-fusion" class="blade-btn blade-dark btn-xs">EX (${engine.players[0].fusionDeck.length})</button>
        </div>
      </aside>

      <!-- Top-Right Opponent Duel Disk LP Meter (Direct Attack Drop Target) -->
      ${duelHud(1,
          mode !== "puzzle" && cpuOpponent?.isGlitchBoss
            ? createGlitchAvatarHtml("hud-glitch-portrait")
            : mode !== "puzzle" && cpuOpponent?.avatarId
              ? `<img class="hud-portrait" src="/assets/avatars/104/${escapeHtml(cpuOpponent.avatarId)}.png" alt="${escapeHtml(cpuOpponent.name)}" />`
              : `<img class="hud-portrait" src="${artCropUrl({ artId: oppPortraitId })}" alt="CPU" />`)}

      <!-- Top-Right Utility Controls -->
      <div class="duel-top-utils">
        ${
          series.format === "bo3"
            ? `<span class="duel-match-pill" title="Best-of-3 Match Progress">${
                config.tournamentRoundLabel ? `${escapeHtml(config.tournamentRoundLabel)} • ` : ""
              }BO3 G${series.gameNumber} &bull; <strong>${series.wins[0]} – ${series.wins[1]}</strong></span>`
            : ""
        }
        <button id="btn-duel-settings" type="button" class="blade-btn blade-dark btn-xs" aria-haspopup="dialog">SETTINGS</button>
        ${isSpectate ? `<button id="btn-camera" class="blade-btn blade-dark btn-xs" aria-pressed="${cinema}" title="Follow summons and attacks or keep the full board in view">CAM: ${cinema ? "CINEMA" : "BOARD"}</button>
        <button id="btn-ai-pause" class="blade-btn blade-dark btn-xs" title="Pause / Resume AI Duel">PAUSE</button>` : ""}
        <button id="btn-ai-speed" class="blade-btn blade-dark btn-xs" title="Cycle CPU &amp; action animation speed">SPEED: ${escapeHtml((profile.settings?.aiSpeed || "normal").toUpperCase())}</button>
        ${isSpectate ? "" : `<button id="btn-chain-mode" class="blade-btn blade-dark btn-xs">CHAIN: ${engine.chainMode}</button>`}
        <button id="btn-surrender" class="blade-btn blade-danger btn-xs">EXIT</button>
      </div>

      ${
        mode === "puzzle"
          ? `<div class="puzzle-overlay-card">
               <div class="poc-title">${escapeHtml(puzzle.title)}</div>
               <p>${escapeHtml(puzzle.brief)}</p>
               <button id="btn-puzzle-hint" class="blade-btn blade-gold btn-xs">HINT</button>
             </div>`
          : ""
      }

      <!-- Phase track and turn controls -->
      <div class="phase-orb-cluster">
        <div class="phase-track">${["DRAW","STANDBY","MAIN1","BATTLE","MAIN2","END"].map((phase,i) =>
          `<span data-step="${phase}" title="${phase}">${["D","S","M1","B","M2","E"][i]}</span>`).join("")}</div>
        <div class="phase-orb" id="phase-orb">
          <span class="orb-label">PHASE</span>
          <strong id="orb-phase-name">MAIN 1</strong>
        </div>
        <button id="btn-next-phase" class="blade-btn blade-gold orb-action-btn">BATTLE PHASE</button>
        <button id="btn-end-turn" class="blade-btn blade-dark orb-action-btn">END TURN</button>
        <button id="btn-extra-summon" class="blade-btn blade-gold orb-action-btn hidden">EXTRA SUMMON</button>
        <span id="phase-turn" class="phase-turn">TURN 01</span>
      </div>

      ${
        atemAllowed
          ? `<div class="atem-tag-dock is-awakened" id="atem-tag-dock">
               <button type="button" class="atem-tag-btn" id="btn-atem-tag" aria-label="Tag in Pharaoh Atem">
                 <span class="atem-tag-avatar-ring hud-hex">
                   <img class="atem-tag-avatar" src="/assets/avatars/104/yami-yugi.png" alt="Pharaoh Atem" />
                   <span class="atem-tag-lock-badge" aria-hidden="true">LOCK</span>
                 </span>
                 <span class="atem-tag-pill">
                   <span class="atem-tag-label">TAG</span>
                   <span class="atem-tag-sub" id="atem-tag-sub">READY</span>
                 </span>
               </button>
               <div class="atem-tag-tooltip" id="atem-tag-tooltip">
                 Tag in Pharaoh Atem anytime (Exhibition Mode &bull; 0 DP)
               </div>
             </div>`
          : ""
      }

      <!-- Bottom-Right Player Duel Disk LP Meter -->
      ${duelHud(0, isSpectate
          ? playerDeck?.avatarId
            ? `<img class="hud-portrait" src="/assets/avatars/104/${escapeHtml(playerDeck.avatarId)}.png" alt="${escapeHtml(playerDeck.name)}" />`
            : createGlitchAvatarHtml("hud-glitch-portrait")
          : `<div class="hud-crest-avatar"><img class="hud-pepe" src="/assets/avatars/pepe-player.png" alt="Pepe"></div>`)}

      <!-- Bottom-Center Arcing Real-Card Hand -->
      <div class="duel-hand-arc" id="player-hand-strip"></div>

      <div id="floating-action-bar" class="floating-action-bar hidden"></div>
      <div id="duel-log-drawer" class="duel-log-drawer hidden">
        <span class="modal-tag">DUEL LOG</span>
        <div class="duel-log-lines"></div>
      </div>
      <div id="duel-prompt-tray" class="duel-prompt-tray hidden"></div>
      <aside id="duel-pile-drawer" class="duel-pile-drawer hidden"></aside>

      <!-- Non-blocking Master Duel / Hearthstone Action Animation Layers -->
      <div id="action-feed-layer" class="action-feed-layer"></div>
      <div id="flying-cards-layer" class="anim-overlay-layer"></div>
      <div id="cutin-layer" class="anim-overlay-layer"></div>
      <div id="phase-slash-layer" class="anim-overlay-layer"></div>
      <div id="md-cinematic-layer" class="anim-overlay-layer"></div>
      <div id="chance-layer" class="anim-overlay-layer chance-layer"></div>
      <div id="reveal-layer" class="reveal-layer"></div>
    </div>
  `;

  const inspEl = root.querySelector("#duel-inspector");
  const inspFoilHost = createInspectorFoilHost();
  const hover = mode === "cpu" ? createInspectorHover(root, inspEl) : null;
  function inspectOnHover(source, show) {
    if (hover) hover.enter(source, show);
    else show();
  }
  let wheelSource = null;
  function inspectCard(card, liveSlot = null, liveStats = null, side = 0, source = null) {
    hover?.cancel();
    wheelSource = source;
    const skinIndex = card ? resolveCardSkin(card, { profile: ctx.profile, deck: playerDeck, side }) : null;
    renderCardInspector(inspEl, card, liveSlot, liveStats, { skinIndex, foilHost: inspFoilHost });
  }
  inspectCard(null);

  function getSlotEquipInfo(side, row, zone) {
    if (row === "monsters") {
      const slot = engine.players[side]?.monsters[zone];
      if (!slot) return null;
      const equippedByNames = [];
      const linkedByNames = [];
      for (const sSide of [0, 1]) {
        for (const eq of engine.getFieldBackrow(sSide)) {
          if (!eq.faceDown && eq.equippedTo && eq.equippedTo.uid === slot.uid) {
            if (eq.equippedTo.kind === "LINK") linkedByNames.push(eq.card.name);
            else equippedByNames.push(eq.card.name);
          }
        }
      }
      if (!equippedByNames.length && !linkedByNames.length) return null;
      return {
        equippedByNames,
        equipCount: equippedByNames.length,
        linkedByNames,
        linkCount: linkedByNames.length,
      };
    }
    if (row === "backrow") {
      const slot = engine.players[side]?.backrow[zone];
      if (!slot || slot.faceDown || !slot.equippedTo) return null;
      const eq = slot.equippedTo;
      let mon = engine.players[eq.owner]?.monsters[eq.zone];
      let monSide = eq.owner;
      let monZone = eq.zone;
      if (!mon || mon.uid !== eq.uid) {
        for (const s of [0, 1]) {
          const idx = engine.players[s].monsters.findIndex((m) => m && m.uid === eq.uid);
          if (idx !== -1) {
            mon = engine.players[s].monsters[idx];
            monSide = s;
            monZone = idx;
            break;
          }
        }
      }
      if (!mon) return null;
      const who = monSide === 0 ? "Your" : "Opp";
      return {
        equippedToText: `${mon.card.name} (${who} Z${monZone + 1})`,
        linkKind: eq.kind || "EQUIP",
      };
    }
    return null;
  }

  // Initialize True WebGL 3D Duel Arena + Optional Duel FX Overlay
  const duelViewport = root.querySelector("#duel-viewport");
  let stopBackdrop = mountArenaTheme(duelViewport, theme);
  const arenaHost = root.querySelector("#three-canvas-host");
  function viewportToLocalPt(vx, vy) {
    if (!duelViewport) return { x: vx, y: vy };
    const vr = duelViewport.getBoundingClientRect();
    const sx = (duelViewport.clientWidth && vr.width) ? (duelViewport.clientWidth / vr.width) : 1;
    const sy = (duelViewport.clientHeight && vr.height) ? (duelViewport.clientHeight / vr.height) : 1;
    return { x: (vx - vr.left) * sx, y: (vy - vr.top) * sy };
  }

  function getUiScale() {
    if (duelViewport) {
      const vr = duelViewport.getBoundingClientRect();
      if (duelViewport.clientWidth && vr.width) return vr.width / duelViewport.clientWidth;
    }
    return parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ui-scale")) || 1;
  }

  function resolveOppAttackTargetZone(hitInfo) {
    if (!hitInfo || hitInfo.row !== "monsters") return null;
    if (hitInfo.side === 1 && engine.players[1].monsters[hitInfo.zone]) return hitInfo.zone;
    if (hitInfo.side === 0 && hitInfo.zone >= 5) {
      const oppEmz = hitInfo.zone === 5 ? 6 : 5;
      if (engine.players[1].monsters[oppEmz]) return oppEmz;
    }
    return null;
  }
  // The tray persists while each prompt replaces its own scroll container.
  root.querySelector("#duel-prompt-tray").addEventListener("wheel", ev => {
    if (ev.defaultPrevented || ev.ctrlKey || !ev.deltaY || Math.abs(ev.deltaX) >= Math.abs(ev.deltaY)) return;
    const body = ev.currentTarget.querySelector(".prompt-tray-body");
    if (!body?.clientWidth || body.scrollWidth <= body.clientWidth || !body.querySelector(".prompt-cards-strip")) return;
    const scale = ev.deltaMode === 1 ? 36 : ev.deltaMode === 2 ? body.clientWidth : 1;
    ev.preventDefault();
    body.scrollLeft += ev.deltaY * scale;
  }, { passive: false });

  // Only redirect the wheel from the card currently shown in the inspector.
  // Pile lists, prompt trays and the duel log keep their own scrolling.
  if (mode === "cpu") {
    const scrollHoveredCard = ev => {
      if (wheelSource?.contains(ev.target)) scrollInspectorDescription(inspEl, ev);
    };
    arenaHost.addEventListener("wheel", scrollHoveredCard, { passive: false });
    root.querySelector("#player-hand-strip").addEventListener("wheel", scrollHoveredCard, { passive: false });
  }
  function inspectZone(info) {
    if (info.row === "monsters") {
      const slot = engine.players[info.side].monsters[info.zone];
      if (slot && (!slot.faceDown || info.side === 0)) {
        inspectCard(slot.card, slot, {
          atk: engine.getStat(info.side, info.zone, "atk"),
          def: engine.getStat(info.side, info.zone, "def"),
          equipInfo: getSlotEquipInfo(info.side, "monsters", info.zone),
        }, info.side, arenaHost);
      }
    } else if (info.row === "backrow") {
      const slot = engine.players[info.side].backrow[info.zone];
      if (slot && (!slot.faceDown || info.side === 0)) {
        inspectCard(slot.card, slot, {
          equipInfo: getSlotEquipInfo(info.side, "backrow", info.zone),
        }, info.side, arenaHost);
      }
    } else if (info.row === "field") {
      const fs = engine.players[info.side].fieldSpell;
      if (fs && (!fs.faceDown || info.side === 0)) inspectCard(fs.card, fs, null, info.side, arenaHost);
    } else if (info.row === "gy") {
      const gy = engine.players[info.side].graveyard;
      if (gy.length) inspectCard(gy[gy.length - 1], null, null, info.side, arenaHost);
    } else if (info.row === "ban") {
      const ban = engine.players[info.side].banished || [];
      const top = ban[ban.length - 1];
      if (top && (!top._banishedFaceDown || info.side === 0)) {
        inspectCard(top, null, null, info.side, arenaHost);
      }
    }
  }

  arena = new ThreeArena(arenaHost, {
    arenaTheme: theme,
    paintBackdrop: stopBackdrop?.paint,
    ruleset: activeRuleset,
    showZoneOutlines: profile.settings?.showZoneOutlines !== false,
    onHoverZone: (info) => {
      hover?.cancel();
      hoveredZoneInfo = info || null;
      if (wheelSource === arenaHost) wheelSource = null;
      const deckBadge = root.querySelector("#deck-hover-badge");
      if (deckBadge && (!info || info.side !== 0 || info.row !== "deck")) {
        deckBadge.classList.add("hidden");
      }
      if (!info) return;
      inspectOnHover(arenaHost, () => inspectZone(info));
    },
    onZoneMouseDown: (info, ev) => {
      if (atemTagged || engine.turnPlayer !== 0 || pendingOcgSelect || isBlockingPrompt()) return;
      if (info.side === 0 && info.row === "monsters" && engine.canAttackWith(0, info.zone)) {
        const pt = arena.getZoneScreenCenter(0, "monsters", info.zone);
        aimingAttack = { attackerZone: info.zone, startPt: pt, dragStarted: true };
      }
    },
    onZoneClick: (info, ev) => {
      if (!info) {
        if (ev && canAimDirectAttack() && isOverOppBoss(ev.clientX, ev.clientY)) {
          tryDeclareAttack(aimingAttack.attackerZone, null);
          return;
        }
        if (isPromptTrayOpen() && tryCancelCurrentPrompt()) return;
        if (!pendingOcgSelect && !aimingAttack) hideActionBar();
        closePileDrawer();
        return;
      }

      // Pending OCGCore 3D field selection (target monster/ST/place/tribute)
      if (pendingOcgSelect?.onZonePick) {
        let handled = pendingOcgSelect.onZonePick(info);
        if (!handled && info.row === "monsters" && info.zone >= 5) {
          handled = pendingOcgSelect.onZonePick({ side: 1 - info.side, row: "monsters", zone: info.zone === 5 ? 6 : 5 });
        }
        if (handled) return;
      }

      if (info.row === "gy") {
        const sp = engine.getSpecialPileActions(0);
        openPileModal(
          info.side === 0 ? "Your Graveyard" : "Opponent Graveyard",
          engine.players[info.side].graveyard,
          info.side === 0 ? sp.grave : [],
          { side: info.side }
        );
        return;
      }
      if (info.row === "ban") {
        sfx.click();
        const sp = engine.getSpecialPileActions(0);
        openPileModal(
          info.side === 0 ? "Your Banished" : "Opponent Banished",
          engine.players[info.side].banished,
          info.side === 0 ? sp.banished : [],
          { hideFaceDown: info.side === 1, side: info.side }
        );
        return;
      }
      if (info.row === "extra" && info.side === 0) {
        const sp = engine.getSpecialPileActions(0);
        openPileModal("Fusion / Extra Deck", engine.players[0].fusionDeck, sp.extra);
        return;
      }

      if (isPromptTrayOpen() && tryCancelCurrentPrompt()) return;
      if (atemTagged || isBlockingPrompt()) return;

      // Click-to-Attack target
      if (aimingAttack) {
        const oppZone = resolveOppAttackTargetZone(info);
        if (oppZone !== null) {
          const isLegal = engine.getValidAttackTargets(0, aimingAttack.attackerZone).some((t) => t.zone === oppZone);
          if (isLegal) {
            tryDeclareAttack(aimingAttack.attackerZone, oppZone);
            return;
          }
        }
      }

      // Own Monster / Backrow / Field Spell interaction
      if (info.side === 0 && info.row === "monsters" && engine.players[0].monsters[info.zone] && engine.turnPlayer === 0) {
        const scr = arena.getZoneLocalCenter(0, "monsters", info.zone);
        showMonsterActions(info.zone, scr);
        return;
      }

      if (info.side === 0 && (info.row === "backrow" || info.row === "field")) {
        const z = info.row === "field" ? "FIELD" : info.zone;
        const scr = arena.getZoneLocalCenter(0, info.row, info.zone);
        showBackrowActions(z, scr);
      }
    },
  });

  const oppBossImg = root.querySelector("#opp-boss-img");
  if (oppBossImg?.dataset?.fallbackSrc) {
    oppBossImg.addEventListener("error", () => {
      const fb = oppBossImg.dataset.fallbackSrc;
      if (!fb || oppBossImg.dataset.fbUsed === "1") return;
      oppBossImg.dataset.fbUsed = "1";
      oppBossImg.src = fb;
      root.querySelector("#opp-boss-standee")?.classList.add("is-fallback");
    });
  }

  let oppCardMetrics = { w: 42, maxSpan: 233 };
  function layoutOpponentHand(strip) {
    if (!strip || !strip.childElementCount) return;
    const { w, maxSpan } = oppCardMetrics;
    const n = strip.childElementCount;
    const mid = (n - 1) / 2;
    const step = n > 1 ? Math.min(w * 0.70, (maxSpan - w) / (n - 1)) : 0;
    Array.from(strip.children).forEach((card, idx) => {
      const offset = idx - mid;
      const rot = (offset / Math.max(1, mid)) * Math.min(14, n * 2.2);
      const drop = Math.min(14, offset * offset * (n > 6 ? 1 : 2)) * w / 60;
      card.style.marginRight = idx < n - 1 ? (step - w).toFixed(2) + "px" : "";
      card.style.setProperty("--opp-fan-rot", rot.toFixed(1) + "deg");
      card.style.setProperty("--opp-fan-y", drop.toFixed(1) + "px");
    });
  }

  function syncOppStageAnchors() {
    if (destroyed || !arena?.getTableFarEdgeLocal) return;
    const vp = root.querySelector("#duel-viewport");
    if (!vp) return;
    const fe = arena.getTableFarEdgeLocal();
    if (!fe || !fe.viewportW || !fe.viewportH) return;
    const vpW = fe.viewportW;
    const bossH = Math.round(Math.min(vpW * 0.21, Math.max(150, fe.y * 1.24)));
    const bossTop = Math.max(4, Math.round(fe.y - bossH * 0.76));
    // Keep the Glitch hand proportional to the portal on large displays.
    const cardW = theme && cpuOpponent?.isGlitchBoss
      ? Math.round(bossH * 0.19)
      : Math.round(Math.max(30, Math.min(50, vpW * 0.033, bossH * 0.18)));
    const cardH = Math.round(cardW * 1.46);
    oppCardMetrics = { w: cardW, maxSpan: Math.max(cardW, Math.min(bossH, fe.spanW * 0.50)) };
    vp.style.setProperty("--opp-anchor-x", `${fe.x.toFixed(1)}px`);
    vp.style.setProperty("--opp-edge-y", `${fe.y.toFixed(1)}px`);
    vp.style.setProperty("--opp-boss-h", `${bossH}px`);
    vp.style.setProperty("--opp-boss-top", `${bossTop}px`);
    vp.style.setProperty("--opp-card-w", `${cardW}px`);
    vp.style.setProperty("--opp-card-h", `${cardH}px`);
    layoutOpponentHand(root.querySelector("#opp-hand-strip"));
  }

  function canAimDirectAttack() {
    return Boolean(
      aimingAttack &&
      engine.getValidAttackTargets(0, aimingAttack.attackerZone).some((t) => t.type === "DIRECT")
    );
  }

  function isOverOppBoss(clientX, clientY) {
    const hb = root.querySelector("#opp-boss-hitbox");
    if (!hb) return false;
    const r = hb.getBoundingClientRect();
    return clientX >= r.left - 14 && clientX <= r.right + 14 && clientY >= r.top - 10 && clientY <= r.bottom + 14;
  }

  let oppStageResizeObserver = null;
  syncOppStageAnchors();
  window.addEventListener("resize", syncOppStageAnchors);
  if (typeof ResizeObserver !== "undefined") {
    oppStageResizeObserver = new ResizeObserver(() => syncOppStageAnchors());
    oppStageResizeObserver.observe(arenaHost);
  }

  if (window.YugiohDuelFX && duelViewport) {
    try {
      duelFX = new window.YugiohDuelFX(duelViewport, {
        renderVictory: createVictoryRenderer(),
        sfx: !sfx.muted,
        getSfxOutput: () => sfx.getEffectsOutput(),
        slowMo: false,
        zIndex: 90,
      });
    } catch (err) {
      console.warn("YugiohDuelFX init skipped:", err);
      duelFX = null;
    }
  }

  // Utility Listeners
  root.querySelector("#btn-toggle-log").addEventListener("click", () => {
    root.querySelector("#duel-log-drawer").classList.toggle("hidden");
  });
  root.querySelector("#btn-view-gy").addEventListener("click", () => {
    const sp = engine.getSpecialPileActions(0);
    openPileModal("Your Graveyard", engine.players[0].graveyard, sp.grave);
  });
  root.querySelector("#btn-view-ban")?.addEventListener("click", () => {
    sfx.click();
    const sp = engine.getSpecialPileActions(0);
    openPileModal("Your Banished", engine.players[0].banished, sp.banished, { hideFaceDown: false });
  });
  root.querySelector("#btn-view-fusion").addEventListener("click", () => {
    const sp = engine.getSpecialPileActions(0);
    openPileModal("Extra Deck", engine.players[0].fusionDeck, sp.extra);
  });
  root.querySelector("#btn-extra-summon")?.addEventListener("click", () => {
    if (atemTagged || isBlockingPrompt() || isActionInputLocked() || engine.winner !== null) return;
    const sp = engine.getSpecialPileActions(0);
    openPileModal("Extra Deck Summon", engine.players[0].fusionDeck, sp.extra);
  });
  if (mode === "puzzle") {
    root.querySelector("#btn-puzzle-hint").addEventListener("click", () => {
      showBanner(puzzle.hint);
    });
  }

  root.querySelector("#btn-next-phase").addEventListener("click", () => {
    if (atemTagged || isBlockingPrompt() || isActionInputLocked() || engine.winner !== null) return;
    sfx.click();
    clearSelections();
    stepEventDelayMs = 0;
    engine.advancePhase();
    renderAll();
    syncOcgPromptUi();
    maybeScheduleAi();
  });

  root.querySelector("#btn-end-turn").addEventListener("click", () => {
    if (atemTagged || isBlockingPrompt() || isActionInputLocked() || engine.winner !== null) return;
    sfx.click();
    clearSelections();
    stepEventDelayMs = 0;
    engine.endTurn();
    renderAll();
    syncOcgPromptUi();
    maybeScheduleAi();
  });

  if (isSpectate) {
    arena.director.setEnabled(cinema);
    root.querySelector("#btn-camera").addEventListener("click", ({ currentTarget }) => {
      sfx.click();
      cinema = !cinema;
      currentTarget.textContent = cinema ? "CAM: CINEMA" : "CAM: BOARD";
      currentTarget.setAttribute("aria-pressed", String(cinema));
      arena.director.setEnabled(cinema && !spectatePaused);
    });
  }
  root.querySelector("#btn-ai-pause")?.addEventListener("click", (e) => {
    sfx.click();
    spectatePaused = !spectatePaused;
    arena.director.setEnabled(cinema && !spectatePaused);
    e.currentTarget.textContent = spectatePaused ? "RESUME" : "PAUSE";
    e.currentTarget.classList.toggle("is-paused", spectatePaused);
    if (spectatePaused) {
      if (aiTimer) { clearTimeout(aiTimer); aiTimer = null; }
      if (aiFrameRaf) { cancelAnimationFrame(aiFrameRaf); aiFrameRaf = null; }
      if (aiFrameYieldTimer) { clearTimeout(aiFrameYieldTimer); aiFrameYieldTimer = null; }
      showBanner("AUTO ARENA: PAUSED");
    } else {
      showBanner("AUTO ARENA: RESUMED");
      maybeScheduleAi();
    }
  });
  let settingsModal;
  bgm.setVolume(profile.settings?.musicVolume ?? 0.45);
  bgm.setEnabled(profile.settings?.duelBgm !== false);
  bgm.startDuel(matchRule.effectiveRuleset, config);
  root.querySelector("#btn-duel-settings").addEventListener("click", () => {
    sfx.click();
    settingsModal = openDuelSettings(
      profile,
      saveProfile,
      (modeChoice) => {
        theme = resolveArenaTheme(cpuOpponent, mode, modeChoice);
        stopBackdrop?.();
        delete duelViewport.dataset.arena;
        for (const key of ["--arena-backdrop", "--arena-portrait", "--arena-mask"]) {
          duelViewport.style.removeProperty(key);
        }
        stopBackdrop = mountArenaTheme(duelViewport, theme);
        arena.setArenaTheme(theme, stopBackdrop?.paint);
        syncOppStageAnchors();
      },
      (showZones) => {
        arena.setZoneOutlinesVisible(showZones);
      }
    );
  });

  root.querySelector("#btn-ai-speed")?.addEventListener("click", async (e) => {
    const order = ["slow", "normal", "fast"];
    const cur = profile.settings?.aiSpeed || "normal";
    const next = order[(order.indexOf(cur) + 1) % order.length];
    if (!profile.settings) profile.settings = {};
    profile.settings.aiSpeed = next;
    e.currentTarget.textContent = `SPEED: ${next.toUpperCase()}`;
    sfx.click();
    await saveProfile();
  });

  const chainBtn = root.querySelector("#btn-chain-mode");
  const syncChainBtn = (mode) => {
    if (!chainBtn) return;
    chainBtn.textContent = `CHAIN: ${mode}`;
    chainBtn.classList.toggle("chain-mode-on", mode === "ON");
    chainBtn.classList.toggle("chain-mode-off", mode === "OFF");
    chainBtn.title =
      mode === "ON"
        ? "ON: Prompt at EVERY legal timing window (Draw, Standby, Battle Step...)"
        : mode === "OFF"
          ? "OFF: Skip all optional chain prompts"
          : "AUTO: Prompt at key events & card timings (Chain, Summon, Attack, End Phase)";
  };
  syncChainBtn(engine.chainMode);
  chainBtn?.addEventListener("click", async () => {
    const order = ["AUTO", "ON", "OFF"];
    const next = order[(order.indexOf(engine.chainMode) + 1) % order.length];
    engine.chainMode = next;
    syncChainBtn(next);
    sfx.click();
    if (!profile.settings) profile.settings = {};
    profile.settings.chainMode = next;
    await saveProfile();
  });

  root.querySelector("#btn-surrender").addEventListener("click", () => {
    if (series.format === "bo3" && !isSpectate && engine.winner === null) {
      sfx.click();
      const matchPoint = series.wins[1] + 1 >= series.targetWins;
      openConfirmModal({
        tag: `BEST OF 3 • GAME ${series.gameNumber} (${series.wins[0]} – ${series.wins[1]})`,
        tagTone: "cyan",
        title: "CONCEDE GAME OR EXIT MATCH?",
        descHtml: matchPoint
          ? "Your opponent is one win away. Conceding this game ends the match."
          : `Concede Game ${series.gameNumber} to side deck for the next game, or leave the entire match.`,
        warningText: config.isTournament
          ? `${matchPoint ? "Conceding this game or forfeiting the match" : "Forfeiting the match"} will eliminate you from the tournament.`
          : "",
        size: "md",
        extraClass: "match-exit-card",
        backdropClass: "match-exit-stage",
        actions: [
          {
            id: "btn-concede-game",
            label: `CONCEDE GAME ${series.gameNumber}`,
            variant: "gold",
            onClick: (api) => {
              sfx.click();
              api.close({ restoreFocus: false });
              engine.winner = 1;
              handleGameOver(1, "Game Conceded");
            },
          },
          {
            id: "btn-forfeit-match",
            label: config.isTournament ? "FORFEIT MATCH" : "EXIT MATCH",
            variant: "danger",
            onClick: async (api) => {
              sfx.click();
              api.close({ restoreFocus: false });
              if (config.isTournament && typeof config.onTournamentMatchEnd === "function") {
                await config.onTournamentMatchEnd({
                  won: false,
                  forfeited: true,
                  score: [series.wins[0], Math.max(series.wins[1], 2)],
                  atemTagged,
                });
              }
              cleanup();
              onExit();
            },
          },
          { id: "btn-concede-cancel", label: "CANCEL", variant: "dark" },
        ],
      });
      return;
    }
    cleanup();
    onExit();
  });

  function showAtemSkillBanner({ title, subtitle, card = null } = {}) {
    if (destroyed) return;
    const layer = root.querySelector("#cutin-layer");
    if (!layer) return;
    const banner = document.createElement("div");
    banner.className = "atem-skill-banner";
    banner.innerHTML = `
      ${card ? `<img class="atem-skill-card" src="${artCropUrl(card)}" alt="${escapeHtml(card.name || "")}" />` : `<span class="atem-skill-crest">${SVG_ICONS.millennium}</span>`}
      <div class="atem-skill-text">
        <div class="atem-skill-title">${escapeHtml(title || "PHARAOH SKILL")}</div>
        <div class="atem-skill-sub">${escapeHtml(subtitle || "")}</div>
      </div>
    `;
    layer.appendChild(banner);
    const tid = setTimeout(() => {
      calloutTimers.delete(tid);
      banner.classList.add("is-leaving");
      const rm = setTimeout(() => {
        calloutTimers.delete(rm);
        banner.remove();
      }, 240);
      calloutTimers.add(rm);
    }, 1250);
    calloutTimers.add(tid);
  }

  function playPharaohTakeoverCutIn() {
    if (destroyed) return 0;
    const layer = root.querySelector("#md-cinematic-layer");
    if (!layer) return 0;
    const cutLayer = root.querySelector("#cutin-layer");
    if (cutLayer) cutLayer.innerHTML = "";
    const mySeq = ++cinematicSeq;
    const durMs = 2650;
    const now = performance.now();
    visualBusyUntil = Math.max(visualBusyUntil, now + durMs + 140);
    blockingCinematicUntil = Math.max(blockingCinematicUntil, now + durMs + 140);
    scheduleUiUnlockRefresh();

    layer.innerHTML = `
      <div class="atem-takeover-cutin">
        <div class="atem-cutin-scrim"></div>
        <div class="atem-cutin-scene">
          <img class="atem-cutin-bg" src="/assets/duel/atem-takeover.jpg" alt="Pharaoh Atem" />
          <div class="atem-cutin-vignette"></div>
          <div class="atem-cutin-nameplate">
            <div class="atem-cutin-kicker">PHARAOH ATEM // MILLENNIUM TAKEOVER</div>
            <div class="atem-cutin-divider" aria-hidden="true"></div>
            <div class="atem-cutin-title">IT IS MY TURN NOW.</div>
          </div>
        </div>
        <div class="atem-cutin-beam" aria-hidden="true"></div>
        <div class="atem-cutin-bloom" aria-hidden="true"></div>
      </div>
    `;
    const endTid = setTimeout(() => {
      calloutTimers.delete(endTid);
      if (!destroyed && cinematicSeq === mySeq && layer) layer.innerHTML = "";
    }, durMs + 40);
    calloutTimers.add(endTid);
    return durMs;
  }

  function updateAtemTagUi() {
    if (!atemAllowed || atemTagged) return;
    const dock = root.querySelector("#atem-tag-dock");
    const btn = root.querySelector("#btn-atem-tag");
    const sub = root.querySelector("#atem-tag-sub");
    if (!dock || !btn) return;

    if (engine.winner !== null) {
      btn.disabled = true;
      return;
    }

    if (!atemCrisisAnnounced) {
      const res = checkAtemAwakening(engine);
      if (res.awakened) {
        atemCrisisAnnounced = true;
        atemAwakenReason = res.reason;
        sfx.pharaohReady?.();
        showBanner(`MILLENNIUM PUZZLE GLOWS (${res.reason}) — PHARAOH ATEM READY TO TAG!`);
      }
    }

    if (atemAwakened) {
      dock.classList.remove("is-locked");
      dock.classList.add("is-awakened");
      btn.disabled = false;
      if (sub) sub.textContent = atemAwakenReason || "READY";
    } else {
      dock.classList.add("is-locked");
      dock.classList.remove("is-awakened");
      btn.disabled = true;
      if (sub) sub.textContent = "LOCKED";
    }
  }

  async function revealAtemPortrait() {
    const hud = root.querySelector(".player-hud");
    if (!hud) return;
    const crest = hud.querySelector(".hud-crest-avatar");
    const flash = crest && !matchMedia("(prefers-reduced-motion: reduce)").matches
      ? document.createElement("span") : null;
    if (flash) {
      flash.className = "hud-atem-flash";
      crest.append(flash);
      await flash.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 260, easing: "ease-in", fill: "forwards",
      }).finished.catch(() => {});
      if (destroyed || !hud.isConnected) return;
    }
    hud.classList.add("is-pharaoh-active");
    const portrait = crest?.querySelector("img");
    if (portrait) {
      portrait.className = "hud-portrait";
      portrait.src = "/assets/avatars/104/yami-yugi.png";
      portrait.alt = "Pharaoh Atem";
    }
    const name = hud.querySelector(".hud-name");
    name.title = name.textContent = "PHARAOH ATEM";
    if (flash) {
      await flash.animate([{ opacity: 1 }, { opacity: 0 }], {
        delay: 110, duration: 460, easing: "ease-out", fill: "both",
      }).finished.catch(() => {});
      flash.remove();
    }
  }

  function dismissAtemTag() {
    const dock = root.querySelector("#atem-tag-dock");
    if (!dock) return;
    dock.inert = true;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      dock.remove();
      return;
    }
    // Keep the exit visible above the takeover cut-in, without delaying it.
    dock.classList.remove("is-awakened");
    dock.style.zIndex = "67";
    const exit = dock.animate([
      { transform: "translateX(0)", opacity: 1 },
      { transform: "translateX(32%)", opacity: 1, offset: 0.34 },
      { transform: "translateX(110%)", opacity: 0 },
    ], { duration: 540, easing: "ease-in", fill: "forwards" });
    exit.onfinish = exit.oncancel = () => dock.remove();
  }

  function triggerAtemTag() {
    if (!atemAllowed || !atemAwakened || atemTagged || destroyed || engine.winner !== null) return;
    atemTagged = true;
    dismissAtemTag();
    clearSelections();
    closePromptTray();
    closePileDrawer();
    lastRenderedPrompt = null;

    if (!atemController) {
      atemController = new AtemTagController(engine, {
        onSkillBanner: (info) => showAtemSkillBanner(info),
      });
    }
    atemController.activate();

    if (aiTimer) { clearTimeout(aiTimer); aiTimer = null; }
    if (aiFrameRaf) { cancelAnimationFrame(aiFrameRaf); aiFrameRaf = null; }
    if (aiFrameYieldTimer) { clearTimeout(aiFrameYieldTimer); aiFrameYieldTimer = null; }

    sfx.pharaohAwaken?.();
    bgm.awakenAtem();
    const cutInMs = playPharaohTakeoverCutIn();
    // Hold duel completely until the full light-beam reveal & fade-out finishes.
    const resumeTimer = setTimeout(() => {
      calloutTimers.delete(resumeTimer);
      if (destroyed) return;
      revealAtemPortrait();
      showBanner("PHARAOH ATEM TAKES COMMAND! (EXHIBITION MODE — 0 DP)");
      renderAll({ immediate: true });
      syncOcgPromptUi();
      maybeScheduleAi();
    }, cutInMs + 100);
    calloutTimers.add(resumeTimer);
  }

  if (atemAllowed) {
    atemController = new AtemTagController(engine, {
      onSkillBanner: (info) => showAtemSkillBanner(info),
    });
    root.querySelector("#btn-atem-tag")?.addEventListener("click", (ev) => {
      ev.stopPropagation();
      triggerAtemTag();
    });
  }

  // Global mousemove / mouseup for Bezier targeting arrow & dragging hand cards onto 3D zones
  const onGlobalMove = (ev) => {
    if (aimingAttack && aimingAttack.startPt) {
      const canDirect = canAimDirectAttack();
      const overBoss = canDirect && isOverOppBoss(ev.clientX, ev.clientY);
      const overCorner = canDirect && Boolean(document.elementFromPoint(ev.clientX, ev.clientY)?.closest("#opp-portrait-drop"));
      root.querySelector("#opp-boss-standee")?.classList.toggle("is-hovered", overBoss);
      vfx.setArrow(
        aimingAttack.startPt.x,
        aimingAttack.startPt.y,
        ev.clientX,
        ev.clientY,
        overBoss || overCorner ? "#fde047" : "#ef4444"
      );
    } else if (draggingHand && draggingHand.el) {
      const rawDx = ev.clientX - draggingHand.startX;
      const rawDy = ev.clientY - draggingHand.startY;
      if (Math.hypot(rawDx, rawDy) > 14) draggingHand.moved = true;
      if (draggingHand.moved) {
        const uiScale = getUiScale();
        const dx = rawDx / uiScale;
        const dy = rawDy / uiScale;
        draggingHand.el.style.transform = `translate(${dx}px, ${dy}px) scale(1.08)`;
        draggingHand.el.style.zIndex = "80";
      }
    }
  };

  const onGlobalUp = (ev) => {
    if (draggingHand) {
      const dh = draggingHand;
      draggingHand = null;
      if (dh.el) {
        dh.el.style.transform = "";
        dh.el.style.zIndex = "";
      }
      if (dh.moved && !atemTagged && !isBlockingPrompt() && !isActionInputLocked() && engine.pendingPrompt?.player === 0) {
        const hitZone = arena.pickZoneAtClient(ev.clientX, ev.clientY);
        if (hitZone || ev.clientY < window.innerHeight - 175 * getUiScale()) {
          const wPos = arena.screenToBoardWorld(ev.clientX, ev.clientY, 1.45);
          if (wPos) arena.setPendingSpawnOrigin(wPos);
          quickPlayHandCard(dh.handIndex, hitZone);
          return;
        }
      }
    }
    if (aimingAttack && aimingAttack.dragStarted) {
      const canDirect = canAimDirectAttack();
      const oppDrop = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("#opp-portrait-drop");
      const hitBoss = canDirect && isOverOppBoss(ev.clientX, ev.clientY);
      const hitZone = arena.pickZoneAtClient(ev.clientX, ev.clientY);
      const oppZone = resolveOppAttackTargetZone(hitZone);
      root.querySelector("#opp-boss-standee")?.classList.remove("is-hovered");
      if (canDirect && (oppDrop || hitBoss)) {
        tryDeclareAttack(aimingAttack.attackerZone, null);
      } else if (
        oppZone !== null &&
        engine.getValidAttackTargets(0, aimingAttack.attackerZone).some((t) => t.zone === oppZone)
      ) {
        tryDeclareAttack(aimingAttack.attackerZone, oppZone);
      } else {
        vfx.clearArrow();
        aimingAttack = null;
        renderAll({ immediate: true });
      }
    }
  };

  const onGlobalKeyDown = (ev) => {
    if (ev.key === "Escape" && isPromptTrayOpen()) {
      tryCancelCurrentPrompt();
    }
  };
  const onCanvasContextMenu = (ev) => {
    if (isPromptTrayOpen() && tryCancelCurrentPrompt()) {
      ev.preventDefault();
    }
  };

  window.addEventListener("mousemove", onGlobalMove);
  window.addEventListener("mouseup", onGlobalUp);
  window.addEventListener("keydown", onGlobalKeyDown);
  arenaHost.addEventListener("contextmenu", onCanvasContextMenu);

  // Sync projected floating ATK / DEF badges over 3D monsters every frame
  const statPlatesLayer = root.querySelector("#stat-plates-layer");
  const syncStatPlates = () => {
    if (destroyed) return;
    statPlatesLayer.innerHTML = "";
    const snap = displayedBoard;
    const snapActiveAtk = snap ? snap.activeAttack : engine.activeAttack;
    const snapDisabled = snap ? snap.disabledZones : (engine.disabledZones || []);
    for (const side of [0, 1]) {
      const pSnap = snap ? snap.players[side] : null;
      for (let z = 0; z < 7; z++) {
        if (hiddenVisualSlots.has(`${side}-monsters-${z}`)) continue;
        if (arena?.isSlotSpawnPending(side, "monsters", z)) continue;
        const mEntry = pSnap ? pSnap.monsters[z] : null;
        const slot = pSnap ? mEntry?.slot : engine.players[side].monsters[z];
        if (!slot || slot.faceDown || !arena.isZoneMeshVisible(side, "monsters", z)) continue;
        const scr = arena.getZoneLocalCenter(side, "monsters", z);
        if (!scr) continue;

        const isLink = slot.card?.frameType === "link";
        const liveAtk = mEntry ? mEntry.liveAtk : engine.getStat(side, z, "atk");
        const liveDef = mEntry ? mEntry.liveDef : (isLink ? 0 : engine.getStat(side, z, "def"));
        const hasBaseAtk = slot.card.atk !== null && slot.card.atk !== undefined && slot.card.atk >= 0;
        const hasBaseDef = !isLink && slot.card.def !== null && slot.card.def !== undefined && slot.card.def >= 0;
        const atkCls = hasBaseAtk && liveAtk > slot.card.atk ? "stat-buff" : hasBaseAtk && liveAtk < slot.card.atk ? "stat-debuff" : "";
        const defCls = hasBaseDef && liveDef > slot.card.def ? "stat-buff" : hasBaseDef && liveDef < slot.card.def ? "stat-debuff" : "";
        const atkDisp = liveAtk === null || liveAtk === undefined || liveAtk < 0 ? "?" : liveAtk;
        const defDisp = liveDef === null || liveDef === undefined || liveDef < 0 ? "?" : liveDef;
        const canAtk = mEntry ? mEntry.canAtk : (side === 0 && engine.canAttackWith(0, z));
        const isAttacking = Boolean(snapActiveAtk && snapActiveAtk.attackerOwner === side && snapActiveAtk.attackerZone === z);
        const isDefTarget = Boolean(snapActiveAtk && snapActiveAtk.defenderOwner === side && snapActiveAtk.defenderZone === z);
        const canEffect = mEntry ? mEntry.canEffect : (side === 0 && !isBlockingPrompt() && engine.getMonsterActions(z, 0).some((a) => a.type === "EFFECT"));
        const eqInfo = mEntry ? mEntry.eqInfo : getSlotEquipInfo(side, "monsters", z);
        const eqBadge = eqInfo?.equipCount
          ? `<span class="plate-eq-tag" title="${escapeHtml(eqInfo.equippedByNames.join(", "))}">EQ${eqInfo.equipCount > 1 ? "×" + eqInfo.equipCount : ""}</span>`
          : "";
        const trapLinkBadge = eqInfo?.linkCount
          ? `<span class="plate-traplink-tag" title="${escapeHtml(eqInfo.linkedByNames.join(", "))}">LINK${eqInfo.linkCount > 1 ? "×" + eqInfo.linkCount : ""}</span>`
          : "";
        const xyzBadge = slot.overlayCards?.length
          ? `<span class="plate-xyz-tag" title="Xyz Materials">XYZ×${slot.overlayCards.length}</span>`
          : "";
        const fxBadge = canEffect
          ? `<span class="plate-fx-tag" title="Click monster to activate effect">FX</span>`
          : "";
        const atkBadge = isAttacking ? `<span class="plate-atk-tag">ATTACKING</span>` : "";
        const tgtBadge = isDefTarget ? `<span class="plate-tgt-tag">TARGET</span>` : "";

        const plate = document.createElement("div");
        plate.className = `world-stat-plate ${slot.pos === "DEF" && !isLink ? "is-def-plate" : ""} ${canAtk ? "can-atk-plate" : ""} ${isAttacking ? "is-attacking-plate" : ""} ${isDefTarget ? "is-target-plate" : ""} ${canEffect ? "can-effect-plate" : ""} ${(eqInfo?.equipCount || eqInfo?.linkCount) ? "has-equip-plate" : ""} ${isCounterPulsing(side, "monsters", z) ? "is-ctr-pulse" : ""}`;
        plate.style.left = `${scr.x}px`;
        plate.style.top = `${scr.y + (side === 0 ? 44 : 36)}px`;
        plate.innerHTML = `
          ${atkBadge}
          ${tgtBadge}
          ${canAtk ? `<span class="plate-sword">${SVG_ICONS.sword}</span>` : ""}
          ${fxBadge}
          ${xyzBadge}
          ${eqBadge}
          ${trapLinkBadge}
          ${buildCounterChipsHtml(slot)}
          ${buildCardHintHtml(slot)}
          <span class="${atkCls}">${atkDisp}</span>
          <span class="plate-sep">/</span>
          ${isLink ? `<span class="plate-link-tag">LINK-${slot.linkRating || slot.card.linkRating || 1}</span>` : `<span class="${defCls}">${defDisp}</span>`}
        `;
        statPlatesLayer.appendChild(plate);
      }
      // Pendulum Zone Scale Plates (backrow 0 & 4)
      for (const pz of [0, 4]) {
        if (hiddenVisualSlots.has(`${side}-backrow-${pz}`)) continue;
        const b = pSnap ? pSnap.backrow[pz] : engine.players[side].backrow[pz];
        if (!b || b.faceDown || !b.card?.isPendulum) continue;
        const scr = arena.getZoneLocalCenter(side, "backrow", pz);
        if (!scr) continue;
        const scVal = pz === 0 ? (b.lscale || b.card.lscale || 0) : (b.rscale || b.card.rscale || 0);
        const plate = document.createElement("div");
        plate.className = "world-stat-plate is-pend-scale";
        plate.style.left = `${scr.x}px`;
        plate.style.top = `${scr.y + (side === 0 ? 38 : 32)}px`;
        plate.innerHTML = pz === 0 ? `◄ ◆${scVal}` : `◆${scVal} ►`;
        statPlatesLayer.appendChild(plate);
      }
      // Counter / Card-Hint plates for face-up Spell/Trap + Field Spell cards (above the card)
      const brArr = pSnap ? pSnap.backrow : engine.players[side].backrow;
      const fsSlot = pSnap ? pSnap.fieldSpell : engine.players[side].fieldSpell;
      const stSlots = [
        ...brArr.map((b, bz) => ({ slot: b, row: "backrow", zone: bz })),
        { slot: fsSlot, row: "field", zone: "FIELD" },
      ];
      for (const { slot: st, row, zone } of stSlots) {
        if (!st || st.faceDown || hiddenVisualSlots.has(`${side}-${row}-${zone}`)) continue;
        const chips = buildCounterChipsHtml(st);
        const hintHtml = buildCardHintHtml(st);
        if (!chips && !hintHtml) continue;
        const scr = arena.getZoneLocalCenter(side, row, zone);
        if (!scr) continue;
        const plate = document.createElement("div");
        plate.className = `world-stat-plate is-counter-plate ${isCounterPulsing(side, row, zone) ? "is-ctr-pulse" : ""}`;
        plate.style.left = `${scr.x}px`;
        plate.style.top = `${scr.y - (side === 0 ? 34 : 28)}px`;
        plate.innerHTML = `${chips}${hintHtml}`;
        statPlatesLayer.appendChild(plate);
      }
      // Banished Pile Count Plate
      const banCount = pSnap ? pSnap.banCount : (engine.players[side].banished?.length || 0);
      if (banCount > 0) {
        const scr = arena.getZoneLocalCenter(side, "ban", "BAN");
        if (scr) {
          const plate = document.createElement("div");
          plate.className = "world-stat-plate is-ban-plate";
          plate.style.left = `${scr.x}px`;
          plate.style.top = `${scr.y + (side === 0 ? 28 : 24)}px`;
          plate.innerHTML = `BAN &times;${banCount}`;
          statPlatesLayer.appendChild(plate);
        }
      }
    }
    // Locked (disabled) zones
    for (const dz of snapDisabled) {
      const scr = arena.getZoneLocalCenter(dz.owner, dz.row, dz.zone);
      if (!scr) continue;
      const plate = document.createElement("div");
      plate.className = "world-stat-plate is-locked-plate";
      plate.style.left = `${scr.x}px`;
      plate.style.top = `${scr.y}px`;
      plate.textContent = "LOCKED";
      statPlatesLayer.appendChild(plate);
    }
    const deckBadge = root.querySelector("#deck-hover-badge");
    if (deckBadge) {
      if (hoveredZoneInfo && hoveredZoneInfo.side === 0 && hoveredZoneInfo.row === "deck") {
        const scr = arena.getZoneLocalCenter(0, "deck", "DECK");
        if (scr) {
          const cnt = engine.players[0].deck.length;
          deckBadge.innerHTML = `<span class="dhb-label">DRAW DECK</span><strong class="dhb-count">${cnt}</strong><span class="dhb-unit">${cnt === 1 ? "CARD" : "CARDS"}</span>`;
          deckBadge.style.left = `${scr.x}px`;
          deckBadge.style.top = `${scr.y - 54}px`;
          deckBadge.classList.remove("hidden");
        }
      } else {
        deckBadge.classList.add("hidden");
      }
    }
    statRaf = requestAnimationFrame(syncStatPlates);
  };
  statRaf = requestAnimationFrame(syncStatPlates);

  function cleanup() {
    destroyed = true;
    stopBackdrop?.();
    settingsModal?.close({ restoreFocus: false });
    bgm.fadeOutDuel(420);
    if (aiTimer) clearTimeout(aiTimer);
    if (aiFrameRaf) cancelAnimationFrame(aiFrameRaf);
    if (aiFrameYieldTimer) clearTimeout(aiFrameYieldTimer);
    if (promptSyncTimer) clearTimeout(promptSyncTimer);
    if (uiUnlockTimer) clearTimeout(uiUnlockTimer);
    if (boardCommitTimer) clearTimeout(boardCommitTimer);
    if (statRaf) cancelAnimationFrame(statRaf);
    calloutTimers.forEach((t) => clearTimeout(t));
    calloutTimers.clear();
    clearAtemDemo();
    lpAnimTimers.forEach((t) => t && cancelAnimationFrame(t));
    vfx.clearArrow();
    hover?.destroy();
    inspFoilHost.destroy();
    if (duelFX) {
      try { duelFX.destroy(); } catch (_) {}
      duelFX = null;
    }
    arena.destroy();
    engine.destroy();
    window.removeEventListener("mousemove", onGlobalMove);
    window.removeEventListener("mouseup", onGlobalUp);
    window.removeEventListener("keydown", onGlobalKeyDown);
    window.removeEventListener("resize", syncOppStageAnchors);
    if (oppStageResizeObserver) {
      oppStageResizeObserver.disconnect();
      oppStageResizeObserver = null;
    }
    arenaHost.removeEventListener("contextmenu", onCanvasContextMenu);
    document.getElementById("modal-root").innerHTML = "";
  }

  function clearSelections() {
    selectedHandIdx = null;
    pendingOcgSelect = null;
    aimingAttack = null;
    root.querySelector("#opp-boss-standee")?.classList.remove("is-target", "is-hovered");
    root.querySelector("#opp-boss-hitbox")?.classList.remove("is-attack-active");
    vfx.clearArrow();
    hideActionBar();
  }

  function showBattleGuard(ev) {
    const viewport = root.querySelector("#duel-viewport");
    const point = ev.zone != null && arena.getZoneScreenCenter(ev.side, "monsters", ev.zone);
    const rect = viewport.getBoundingClientRect();
    const scale = getUiScale();
    if (point && ev.kind === "protected") {
      protectMonster(viewport, (point.x - rect.left) / scale, (point.y - rect.top) / scale, 920 * chanceTiming());
    }
    const badge = document.createElement("div");
    badge.className = "battle-guard";
    badge.dataset.kind = ev.kind;
    const slot = ev.side + "-" + (ev.zone ?? "direct");
    viewport.querySelector(`.battle-guard[data-slot="${slot}"]`)?.remove();
    badge.dataset.slot = slot;
    const label = ev.kind === "negated" ? "ATTACK NEGATED" :
      ev.kind === "damageBlocked" ? "NO BATTLE DAMAGE" : "PROTECTED";
    const title = ev.kind === "protected" && ev.sourceName ? `PROTECTED BY ${ev.sourceName}` : label;
    const detail = ev.noDamage ? "No battle damage" : ev.kind !== "protected" ? ev.sourceName : "";
    badge.innerHTML = `
      <svg viewBox="0 0 32 36" width="28" height="32" aria-hidden="true">
        <path d="M16 2L30 7V16Q30 27 16 34Q2 27 2 16V7Z" stroke="currentColor" stroke-width="2" fill="currentColor" fill-opacity=".17"/>
        <path d="${ev.kind === "negated" ? "M11 12L21 22M21 12L11 22" : "M9 17L14 22L23 12"}" stroke="currentColor" stroke-width="3" fill="none"/>
      </svg>
      <div><strong>${escapeHtml(title)}</strong>${detail ? `<small>${escapeHtml(detail)}</small>` : ""}</div>`;
    viewport.append(badge);
    const half = badge.offsetWidth / 2 + 12;
    const x = point ? (point.x - rect.left) / scale : viewport.clientWidth / 2;
    const y = point ? (point.y - rect.top) / scale - viewport.clientHeight * 0.065 :
      viewport.clientHeight * (ev.side ? 0.28 : 0.76);
    badge.style.left = Math.max(half, Math.min(viewport.clientWidth - half, x)) + "px";
    badge.style.top = Math.max(62 + badge.offsetHeight, y) + "px";
    const duration = getSpeedMode() === "fast" ? 1450 : 1900;
    badge.style.animationDuration = duration + "ms";
    const timer = setTimeout(() => {
      badge.remove();
      calloutTimers.delete(timer);
    }, duration);
    calloutTimers.add(timer);
    showBanner([title, detail].filter(Boolean).join(" · "));
  }

  function showBanner(text) {
    const b = root.querySelector("#status-banner");
    if (b) b.textContent = text;
  }

  function animateLp(side, targetLp, recover = false) {
    if (lpAnimTimers[side]) cancelAnimationFrame(lpAnimTimers[side]);
    const startLp = dispLp[side];
    const pct = `${Math.max(0, Math.min(100, (targetLp / 8000) * 100))}%`;
    const trailEl = root.querySelector(`#lp-trail-${side}`);
    if (trailEl) {
      if (targetLp >= startLp) {
        trailEl.style.transition = "none";
        trailEl.style.width = pct;
        void trailEl.offsetWidth;
        trailEl.style.transition = "";
      } else {
        trailEl.style.width = pct;
      }
    }
    if (startLp === targetLp) return 0;
    const startT = performance.now();
    const spd = getSpeedMode();
    const dur = spd === "fast" ? 300 : spd === "slow" ? 600 : 440;
    lpEnergy(root.querySelector(`#lp-fill-${side}`), root.querySelector(`#lp-num-${side}`), targetLp > startLp, dur);
    let lastTick = -1;
    const step = (now) => {
      if (destroyed) return;
      const p = Math.max(0, Math.min(1, (now - startT) / dur));
      const cur = Math.round(startLp + (targetLp - startLp) * p);
      dispLp[side] = cur;
      const numEl = root.querySelector(`#lp-num-${side}`);
      const fillEl = root.querySelector(`#lp-fill-${side}`);
      if (numEl) numEl.textContent = cur;
      if (fillEl) fillEl.style.width = `${Math.max(0, Math.min(100, (cur / 8000) * 100))}%`;
      if (p < 1) {
        const tick = Math.floor((now - startT) / 60);
        if (tick > lastTick) {
          lastTick = tick;
          sfx.lpTick(recover);
        }
        lpAnimTimers[side] = requestAnimationFrame(step);
      }
    };
    lpAnimTimers[side] = requestAnimationFrame(step);
    return dur;
  }

  function triggerLpDamageHit(side, amount, nextLp) {
    if (destroyed) return;
    const isHeavy = amount >= 1500 || nextLp <= 0;
    const targets = side === 1
      ? [
          root.querySelector("#opp-portrait-drop"),
          root.querySelector("#opp-boss-standee"),
        ].filter(Boolean)
      : [root.querySelector(".player-hud")].filter(Boolean);
    if (!targets.length) return;
    for (const box of targets) {
      box.classList.remove("is-lp-hit", "is-lp-heavy");
      void box.offsetWidth;
      box.classList.add("is-lp-hit");
      if (isHeavy) box.classList.add("is-lp-heavy");
    }
    const tid = setTimeout(() => {
      calloutTimers.delete(tid);
      if (!destroyed) {
        for (const box of targets) box.classList.remove("is-lp-hit", "is-lp-heavy");
      }
    }, isHeavy ? 760 : 580);
    calloutTimers.add(tid);
  }

  function updatePhaseHudVisual(turnNum, turnPlayer, phaseName) {
    if (destroyed) return;
    const turnEl = root.querySelector("#turn-badge");
    if (turnEl) turnEl.textContent = `TURN ${turnNum} • ${turnPlayer === 0 ? "YOUR TURN" : "CPU TURN"}`;
    const phaseDisplay = { DRAW: "DRAW", STANDBY: "STANDBY", MAIN1: "MAIN 1", BATTLE: "BATTLE", MAIN2: "MAIN 2", END: "END" }[phaseName] || phaseName;
    const nameEl = root.querySelector("#orb-phase-name");
    if (nameEl) nameEl.textContent = phaseDisplay;
    root.querySelector("#phase-turn").textContent = "TURN " + String(turnNum).padStart(2, "0");
    for (const step of root.querySelectorAll(".phase-track [data-step]")) {
      step.classList.toggle("current", step.dataset.step === phaseName);
    }
    const orb = root.querySelector("#phase-orb");
    if (orb) orb.className = `phase-orb ${turnPlayer === 0 ? "is-player" : "is-cpu"} phase-${String(phaseName).toLowerCase()}`;
  }

  function captureHandPlayOrigin(handIdx) {
    if (!arena) return;
    const handCards = root.querySelectorAll("#player-hand-strip .ygo-scan-card");
    const el = handCards[handIdx];
    if (!el) return;
    const r = el.getBoundingClientRect();
    const wPos = arena.screenToBoardWorld(r.left + r.width / 2, r.top + r.height / 2, 1.45);
    if (wPos) arena.setPendingSpawnOrigin(wPos);
  }

  function drawTiming(count) {
    const speed = getSpeedMode();
    const perCardMs = speed === "fast" ? 150 : speed === "slow" ? 260 : 195;
    const flightMs = Math.round(perCardMs * 1.1);
    const landMs = Math.round(flightMs * .72);
    const totalMs = (Math.min(count, 7) - 1) * perCardMs + landMs + 250;
    return { perCardMs, flightMs, landMs, totalMs };
  }

  function animateDrawToHand(side, drawnCards = [], count = 1, onLand = null, playDraw = true) {
    if (destroyed) return;
    const n = Math.min(7, drawnCards.length || count || 1);
    if (n <= 0) {
      if (onLand) onLand();
      return;
    }
    const { perCardMs, flightMs, landMs } = drawTiming(n);
    const stripSelector = side === 0 ? "#player-hand-strip" : "#opp-hand-strip";
    const itemSelector = side === 0 ? ".ygo-scan-card" : ".opp-hand-back";
    const stripEl = root.querySelector(stripSelector);
    if (!stripEl) return;

    const targetTotal = engine.players[side].hand.length;
    const domBefore = stripEl.querySelectorAll(itemSelector).length;
    const baseCount = Math.max(0, Math.min(domBefore, targetTotal - n));

    for (let i = 0; i < n; i++) {
      const launch = setTimeout(() => {
        calloutTimers.delete(launch);
        if (destroyed) return;
        if (playDraw) sfx.draw();
        arena?.triggerDrawSlide(side, flightMs);
      }, i * perCardMs);
      calloutTimers.add(launch);
      const dealTid = setTimeout(() => {
        calloutTimers.delete(dealTid);
        if (destroyed) return;
        const oldEls = Array.from(stripEl.querySelectorAll(itemSelector));
        const oldLefts = oldEls.map((el) => el.getBoundingClientRect().left);
        const newCount = Math.min(targetTotal, baseCount + i + 1);

        renderHandStrips(false, side === 0
          ? { count0: newCount, render1: false }
          : { count1: newCount, render0: false });

        const newEls = Array.from(stripEl.querySelectorAll(itemSelector));
        const shiftCount = Math.min(oldLefts.length, Math.max(0, newEls.length - 1));
        const uiScale = getUiScale();
        const shifted = [];
        for (let k = 0; k < shiftCount; k++) {
          const el = newEls[k];
          const dx = (oldLefts[k] - el.getBoundingClientRect().left) / uiScale;
          if (Math.abs(dx) > 0.5) {
            el.style.transition = "none";
            if (side === 0) {
              const fanY = el.style.getPropertyValue("--fan-y") || "0px";
              const fanRot = el.style.getPropertyValue("--fan-rot") || "0deg";
              el.style.transform = `translate(${dx.toFixed(1)}px, ${fanY}) rotate(${fanRot})`;
            } else {
              const fanY = el.style.getPropertyValue("--opp-fan-y") || "0px";
              const fanRot = el.style.getPropertyValue("--opp-fan-rot") || "0deg";
              el.style.transform = `translate(${dx.toFixed(1)}px, ${fanY}) rotate(${fanRot})`;
            }
            shifted.push(el);
          }
        }
        if (shifted.length) {
          void stripEl.offsetWidth;
          for (const el of shifted) {
            el.style.transition = "transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)";
            el.style.transform = "";
          }
          const clrTid = setTimeout(() => {
            calloutTimers.delete(clrTid);
            if (!destroyed) {
              for (const el of shifted) el.style.transition = "";
            }
          }, 240);
          calloutTimers.add(clrTid);
        }

        const enteredEl = newEls[newCount - 1] || null;
        if (enteredEl) {
          enteredEl.classList.add("is-draw-enter");
          const endEnterTid = setTimeout(() => {
            calloutTimers.delete(endEnterTid);
            if (!destroyed && enteredEl.isConnected) enteredEl.classList.remove("is-draw-enter");
          }, 240);
          calloutTimers.add(endEnterTid);
        }

        const remainDeck = engine.players[0].deck.length + Math.max(0, targetTotal - newCount);
        updateHudCounts(side, newCount, remainDeck);

        if (i === n - 1 && onLand) {
          const doneTid = setTimeout(() => {
            calloutTimers.delete(doneTid);
            if (!destroyed) onLand();
          }, 220);
          calloutTimers.add(doneTid);
        }
      }, i * perCardMs + landMs);
      calloutTimers.add(dealTid);
    }
  }

  function animateHandShuffle(side, totalMs = 880) {
    if (destroyed) return;
    const strip = root.querySelector(side === 0 ? "#player-hand-strip" : "#opp-hand-strip");
    if (!strip) return;
    const itemSelector = side === 0 ? ".ygo-scan-card" : ".opp-hand-back";
    const cards = Array.from(strip.querySelectorAll(itemSelector));
    if (cards.length <= 1) return;

    const later = (ms, fn) => {
      const tid = setTimeout(() => {
        calloutTimers.delete(tid);
        if (!destroyed) fn();
      }, ms);
      calloutTimers.add(tid);
    };

    const uiScale = getUiScale();
    const stripRect = strip.getBoundingClientRect();
    const stripCenterX = stripRect.left + stripRect.width / 2;
    const tFlipHalf = Math.max(55, Math.round(totalMs * 0.1));
    const tGather = Math.max(120, Math.round(totalMs * 0.24));
    const tHold = Math.max(70, Math.round(totalMs * 0.14));
    const tFan = Math.max(140, Math.round(totalMs * 0.28));

    const playRiffle = () => sfx.handShuffle(tGather + tHold);
    strip.classList.add("is-shuffling");

    if (side === 1) {
      playRiffle();
      // Opponent hand is already face-down: gather into 1 stack -> brief riffle -> fan out
      const offsets = cards.map((el) => {
        const r = el.getBoundingClientRect();
        return (stripCenterX - (r.left + r.width / 2)) / uiScale;
      });
      void strip.offsetWidth;
      cards.forEach((el, idx) => {
        el.style.transition = `transform ${tGather}ms cubic-bezier(0.22, 1, 0.36, 1)`;
        el.style.transform = `translate(${offsets[idx].toFixed(1)}px, ${(6 + idx * 0.8).toFixed(1)}px) scale(1.04)`;
      });
      later(tGather + tHold, () => {
        cards.forEach((el) => {
          el.style.transition = `transform ${tFan}ms cubic-bezier(0.22, 1, 0.36, 1)`;
          el.style.transform = "";
        });
        later(tFan + 20, () => {
          cards.forEach((el) => {
            el.style.transition = "";
            el.style.transform = "";
          });
          strip.classList.remove("is-shuffling");
        });
      });
      return;
    }

    // Player hand (4-beat): Flip face-down -> Gather to 1 stack -> Flip face-up (shuffled order) -> Fan out
    const gatherOffsets = cards.map((el) => {
      const r = el.getBoundingClientRect();
      return (stripCenterX - (r.left + r.width / 2)) / uiScale;
    });

    // Beat 1: Flip face-down
    void strip.offsetWidth;
    cards.forEach((el) => {
      const fanY = el.style.getPropertyValue("--fan-y") || "0px";
      const fanRot = el.style.getPropertyValue("--fan-rot") || "0deg";
      el.style.transition = `transform ${tFlipHalf}ms ease-in`;
      el.style.transform = `translateY(${fanY}) rotate(${fanRot}) scaleX(0)`;
    });

    later(tFlipHalf, () => {
      cards.forEach((el) => {
        const back = document.createElement("img");
        back.className = "hand-shuffle-back";
        back.src = "/assets/card_back.png";
        back.alt = "";
        el.appendChild(back);
        const fanY = el.style.getPropertyValue("--fan-y") || "0px";
        const fanRot = el.style.getPropertyValue("--fan-rot") || "0deg";
        el.style.transition = `transform ${tFlipHalf}ms ease-out`;
        el.style.transform = `translateY(${fanY}) rotate(${fanRot}) scaleX(1)`;
      });
    });

    // Beat 2: Gather face-down cards into 1 center stack
    later(tFlipHalf * 2, () => {
      playRiffle();
      cards.forEach((el, idx) => {
        const stackRot = ((idx - (cards.length - 1) / 2) * 0.6).toFixed(1);
        el.style.transition = `transform ${tGather}ms cubic-bezier(0.22, 1, 0.36, 1)`;
        el.style.transform = `translate(${gatherOffsets[idx].toFixed(1)}px, ${(-14 - idx * 1.2).toFixed(1)}px) rotate(${stackRot}deg) scale(1.02)`;
      });
    });

    // Beat 3: Swap to post-shuffle order while stacked face-down, then flip back face-up
    const swapAt = tFlipHalf * 2 + tGather + Math.round(tHold * 0.5);
    later(swapAt, () => {
      renderHandStrips(false, { render1: false });
      const newCards = Array.from(strip.querySelectorAll(".ygo-scan-card"));
      const newCenterOffsets = newCards.map((el) => {
        const r = el.getBoundingClientRect();
        return (stripCenterX - (r.left + r.width / 2)) / uiScale;
      });
      newCards.forEach((el, idx) => {
        const back = document.createElement("img");
        back.className = "hand-shuffle-back";
        back.src = "/assets/card_back.png";
        back.alt = "";
        el.appendChild(back);
        el.style.transition = "none";
        el.style.transform = `translate(${newCenterOffsets[idx].toFixed(1)}px, -14px) rotate(0deg) scale(1.02)`;
      });
      void strip.offsetWidth;
      newCards.forEach((el, idx) => {
        el.style.transition = `transform ${tFlipHalf}ms ease-in`;
        el.style.transform = `translate(${newCenterOffsets[idx].toFixed(1)}px, -14px) scaleX(0) scale(1.02)`;
      });

      later(tFlipHalf, () => {
        newCards.forEach((el, idx) => {
          el.querySelectorAll(".hand-shuffle-back").forEach((b) => b.remove());
          el.style.transition = `transform ${tFlipHalf}ms ease-out`;
          el.style.transform = `translate(${newCenterOffsets[idx].toFixed(1)}px, -14px) scaleX(1) scale(1.02)`;
        });

        // Beat 4: Fan back out into resting hand
        later(tFlipHalf, () => {
          newCards.forEach((el) => {
            el.style.transition = `transform ${tFan}ms cubic-bezier(0.22, 1, 0.36, 1)`;
            el.style.transform = "";
          });
          later(tFan + 20, () => {
            newCards.forEach((el) => {
              el.style.transition = "";
              el.style.transform = "";
            });
            strip.classList.remove("is-shuffling");
          });
        });
      });
    });
  }

  function getSpeedMode() {
    return profile.settings?.aiSpeed || "normal";
  }

  /**
   * GBA WCT 2006-style phase typography: a dark band opens across the field, the title flashes in
   * white (horizontally stretched), snaps into bold italic red with a light outline, then washes out.
   * Banners queue one after another so Draw -> Standby -> Main 1 read clearly.
   */
  function triggerPhaseSlash(title, accentClass = "slash-player", kicker = "", { onShow = null } = {}) {
    if (destroyed) return 0;
    const layer = root.querySelector("#phase-slash-layer");
    if (!layer) return 0;
    const spd = getSpeedMode();
    const durMs = spd === "slow" ? 960 : spd === "fast" ? 420 : 660;
    const theme = accentClass === "slash-player" ? "is-player" : accentClass === "slash-battle" ? "is-battle" : "is-red";
    return scheduleVisualBeat(
      durMs,
      () => {
        if (onShow) onShow();
        sfx.phaseSlash(accentClass === "slash-battle");
        layer.querySelectorAll(".phase-typo").forEach((el) => el.remove());
        const el = document.createElement("div");
        el.className = `phase-typo ${theme}`;
        el.style.setProperty("--typo-ms", `${durMs}ms`);
        el.innerHTML = `
          <div class="phase-typo-band"></div>
          ${kicker ? `<div class="phase-typo-kicker">${escapeHtml(kicker)}</div>` : ""}
          <div class="phase-typo-text">
            <span class="pt-flash">${escapeHtml(title)}</span>
            <span class="pt-main pt-outline">${escapeHtml(title)}</span>
            <span class="pt-main pt-fill">${escapeHtml(title)}</span>
          </div>
        `;
        layer.appendChild(el);
        const rmTid = setTimeout(() => {
          calloutTimers.delete(rmTid);
          el.remove();
        }, durMs + 40);
        calloutTimers.add(rmTid);
      },
      { holdMs: durMs, gapMs: 25, isPhase: true, blockInput: true }
    );
  }

  function pushActionCallout({ tag, tagClass = "ac-summon", card = null, title = "", detail = "", faceDown = false, inspect = true, side = 0 }) {
    if (destroyed) return;
    if (inspect && !faceDown && card) inspectCard(card, null, null, side);
    const layer = root.querySelector("#action-feed-layer");
    if (!layer) return;
    if (dismissCallout !== null) {
      clearTimeout(dismissCallout);
      calloutTimers.delete(dismissCallout);
    }
    const spd = getSpeedMode();
    const holdMs = spd === "slow" ? 4800 : spd === "fast" ? 2000 : 3600;
    const el = document.createElement("div");
    el.className = `action-callout-card ${tagClass}`;
    const thumbSrc = faceDown || !card ? "/assets/card_back.png" : artFullUrl(card);
    const displayTitle = title || (faceDown ? "Face-Down Card" : (card?.name || "Action"));
    el.innerHTML = `
      <img class="ac-thumb" src="${thumbSrc}" alt="" />
      <div class="ac-meta">
        <span class="ac-badge">${escapeHtml(tag)}</span>
        <strong class="ac-title">${escapeHtml(displayTitle)}</strong>
        ${detail ? `<span class="ac-detail">${escapeHtml(detail)}</span>` : ""}
      </div>
    `;
    if (!faceDown && card) {
      el.title = card.desc || card.name;
      const onInspect = () => inspectCard(card, null, null, side);
      el.addEventListener("mouseenter", onInspect);
      el.addEventListener("click", onInspect);
    }
    // The log retains history. The overlay only shows the latest live event.
    layer.replaceChildren(el);
    dismissCallout = setTimeout(() => {
      calloutTimers.delete(dismissCallout);
      dismissCallout = null;
      el.classList.add("is-fading");
      const remove = setTimeout(() => {
        calloutTimers.delete(remove);
        el.remove();
      }, 260);
      calloutTimers.add(remove);
    }, holdMs);
    calloutTimers.add(dismissCallout);
  }

  // ------------------------------------------------------------------
  // Counters, card hints, chance (coin / dice / RPS) & reveal overlays
  // ------------------------------------------------------------------
  function markCounterPulse(side, row, zone) {
    counterPulseUntil.set(`${side}-${row}-${zone}`, performance.now() + 1100);
  }

  function isCounterPulsing(side, row, zone) {
    return (counterPulseUntil.get(`${side}-${row}-${zone}`) || 0) > performance.now();
  }

  function buildCounterChipsHtml(slot) {
    const list = listCounters(slot?.counterMap, engine.runtime.ocgStrings);
    if (!list.length) return "";
    return list
      .map(
        (c) =>
          `<span class="plate-ctr-chip" style="--ctr:${c.color}" title="${escapeHtml(c.name)} ×${c.count}"><i class="ctr-gem"></i>${c.count}</span>`
      )
      .join("");
  }

  function buildCardHintHtml(slot) {
    const h = slot?.cardHints;
    if (!h) return "";
    const parts = [];
    if (h.turn) parts.push(`<span class="plate-hint-tag" title="Turn count">T${h.turn}</span>`);
    if (h.declaredCard?.name) {
      const nm = h.declaredCard.name.length > 16 ? `${h.declaredCard.name.slice(0, 15)}…` : h.declaredCard.name;
      parts.push(`<span class="plate-hint-tag is-declare" title="Declared: ${escapeHtml(h.declaredCard.name)}">${escapeHtml(nm)}</span>`);
    }
    if (h.declaredRace?.length) parts.push(`<span class="plate-hint-tag is-declare" title="Declared Type">${escapeHtml(h.declaredRace.join("/"))}</span>`);
    if (h.declaredAttr?.length) parts.push(`<span class="plate-hint-tag is-declare" title="Declared Attribute">${escapeHtml(h.declaredAttr.join("/"))}</span>`);
    if (h.declaredNumber) parts.push(`<span class="plate-hint-tag is-declare" title="Declared Number">#${h.declaredNumber}</span>`);
    return parts.join("");
  }

  function chanceTiming() {
    const spd = getSpeedMode();
    return spd === "slow" ? 1.35 : spd === "fast" ? 0.65 : 1;
  }

  /** Runs one chance stage after any currently playing stage, returns ms until this stage finishes. */
  function queueChanceStage(buildHtml, stageMs, onShow = null) {
    const layer = root.querySelector("#chance-layer");
    if (!layer) return 0;
    const now = performance.now();
    const startDelay = Math.max(0, chanceBusyUntil - now);
    chanceBusyUntil = now + startDelay + stageMs;
    const showTid = setTimeout(() => {
      calloutTimers.delete(showTid);
      if (destroyed) return;
      if (onShow) onShow();
      const stage = document.createElement("div");
      stage.className = "chance-stage";
      stage.style.setProperty("--chance-ms", `${stageMs}ms`);
      stage.innerHTML = buildHtml();
      layer.appendChild(stage);
      const hideTid = setTimeout(() => {
        calloutTimers.delete(hideTid);
        stage.classList.add("is-leaving");
        const rmTid = setTimeout(() => {
          calloutTimers.delete(rmTid);
          stage.remove();
        }, 220);
        calloutTimers.add(rmTid);
      }, Math.max(200, stageMs - 220));
      calloutTimers.add(hideTid);
    }, startDelay);
    calloutTimers.add(showTid);
    return startDelay + stageMs;
  }

  function playCoinToss(ev) {
    const mul = chanceTiming();
    const per = Math.round(1700 * mul);
    const who = ev.player === 0 ? "YOUR" : "CPU";
    let total = 0;
    (ev.results || []).forEach((isHeads, idx) => {
      total = queueChanceStage(
        () => `
          <div class="chance-title">${who} COIN TOSS${ev.results.length > 1 ? ` ${idx + 1}/${ev.results.length}` : ""}</div>
          ${ev.sourceName ? `<div class="chance-sub">${escapeHtml(ev.sourceName)}</div>` : ""}
          <div class="coin3d-wrap">
            <div class="coin3d" style="--end:${isHeads ? "0deg" : "180deg"}; --flip-ms:${Math.round(per * 0.62)}ms">
              <div class="coin-face coin-heads"><img src="/assets/coin_heads.png" alt="HEADS" /></div>
              <div class="coin-face coin-tails"><img src="/assets/coin_tails.png" alt="TAILS" /></div>
            </div>
          </div>
          <div class="chance-result ${isHeads ? "is-good" : "is-bad"}" style="--reveal-delay:${Math.round(per * 0.6)}ms">${isHeads ? "HEADS" : "TAILS"}</div>
        `,
        per,
        () => sfx.cardFlip()
      );
    });
    return total;
  }

  const DIE_PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
  const DIE_ORIENT = { 1: [0, 0], 2: [-90, 0], 3: [0, -90], 4: [0, 90], 5: [90, 0], 6: [0, 180] };

  function dieFaceHtml(n, cls) {
    const pips = Array.from({ length: 9 }, (_, i) => `<i class="${DIE_PIPS[n].includes(i + 1) ? "pip" : "pip is-empty"}"></i>`).join("");
    return `<div class="die-face ${cls}">${pips}</div>`;
  }

  function playDiceRoll(ev) {
    const mul = chanceTiming();
    const per = Math.round(1800 * mul);
    const who = ev.player === 0 ? "YOUR" : "CPU";
    let total = 0;
    (ev.results || []).forEach((val, idx) => {
      const n = Math.max(1, Math.min(6, Number(val) || 1));
      const [rx, ry] = DIE_ORIENT[n];
      sfx.cardFlip();
      total = queueChanceStage(
        () => `
          <div class="chance-title">${who} DICE ROLL${ev.results.length > 1 ? ` ${idx + 1}/${ev.results.length}` : ""}</div>
          ${ev.sourceName ? `<div class="chance-sub">${escapeHtml(ev.sourceName)}</div>` : ""}
          <div class="die3d-wrap">
            <div class="die3d" style="--rx:${rx}deg; --ry:${ry}deg; --roll-ms:${Math.round(per * 0.62)}ms">
              ${dieFaceHtml(1, "df-front")}
              ${dieFaceHtml(6, "df-back")}
              ${dieFaceHtml(3, "df-right")}
              ${dieFaceHtml(4, "df-left")}
              ${dieFaceHtml(2, "df-top")}
              ${dieFaceHtml(5, "df-bottom")}
            </div>
          </div>
          <div class="chance-result is-good" style="--reveal-delay:${Math.round(per * 0.6)}ms">${n}</div>
        `,
        per
      );
    });
    return total;
  }

  const RPS_LABEL = { 1: "SCISSORS", 2: "ROCK", 3: "PAPER" };

  function playRpsResult(ev) {
    const [mine, theirs] = ev.results || [];
    const beats = (a, b) => (a === 2 && b === 1) || (a === 1 && b === 3) || (a === 3 && b === 2);
    const outcome = mine === theirs ? "TIE" : beats(mine, theirs) ? "YOU WIN" : "CPU WINS";
    const per = Math.round(1600 * chanceTiming());
    sfx.reveal();
    return queueChanceStage(
      () => `
        <div class="chance-title">ROCK • PAPER • SCISSORS</div>
        <div class="rps-row">
          <div class="rps-hand is-you"><small>YOU</small><strong>${RPS_LABEL[mine] || "?"}</strong></div>
          <div class="rps-vs">VS</div>
          <div class="rps-hand is-cpu"><small>CPU</small><strong>${RPS_LABEL[theirs] || "?"}</strong></div>
        </div>
        <div class="chance-result ${outcome === "YOU WIN" ? "is-good" : outcome === "TIE" ? "" : "is-bad"}" style="--reveal-delay:${Math.round(per * 0.35)}ms">${outcome}</div>
      `,
      per
    );
  }

  function showRevealTray(ev) {
    const layer = root.querySelector("#reveal-layer");
    if (!layer) return 0;
    const spd = getSpeedMode();
    const holdMs = spd === "slow" ? 3400 : spd === "fast" ? 1400 : 2400;
    const cards = (ev.cards || []).slice(0, 6);
    const viewer = ev.viewer === 0 ? p0Label(false) : (isSpectate ? "OPPS" : "CPU");
    const count = ev.cards.length;
    const single = count === 1;
    const title = ev.hidden
      ? `${viewer} LOOKED AT ${count} CARD${single ? "" : "S"}`
      : ev.isDeckTop ? "TOP OF DECK"
      : ev.viewer === 0 && !atemTagged && !isSpectate ? "REVEALED" : `REVEALED TO ${viewer}`;
    const source = !ev.hidden && ev.sourceName && !cards.some(c => c.card.name === ev.sourceName)
      ? ev.sourceName : "";
    const imageHtml = c => `<img src="${artFullUrl(c.card)}" alt="" />`;
    const tray = document.createElement("div");
    tray.className = `reveal-tray${single && !ev.hidden ? " reveal-single" : ""}`;
    const header = `<div class="reveal-tray-head">
      <span class="modal-tag">${escapeHtml(title)}</span>
      ${single && !ev.hidden ? `<strong>${escapeHtml(cards[0].card.name)}</strong>` : ""}
      ${source ? `<span class="reveal-src">via ${escapeHtml(source)}</span>` : ""}
    </div>`;
    if (ev.hidden) {
      tray.innerHTML = header;
    } else if (single) {
      tray.innerHTML = `<div class="reveal-card">${imageHtml(cards[0])}</div>${header}`;
    } else {
      tray.innerHTML = `${header}<div class="reveal-tray-cards">
        ${cards.map(c => `<div class="reveal-card">${imageHtml(c)}<span>${escapeHtml(c.card.name)}</span></div>`).join("")}
        ${count > cards.length ? `<div class="reveal-more">+${count - cards.length}</div>` : ""}
      </div>`;
    }
    layer.innerHTML = "";
    layer.appendChild(tray);
    if (!ev.hidden && cards[0]) inspectCard(cards[0].card, null, null, cards[0].controller ?? 0);
    tray.querySelectorAll(".reveal-card").forEach((el, i) => {
      if (!ev.hidden && cards[i]) el.addEventListener("mouseenter", () => inspectCard(cards[i].card, null, null, cards[i].controller ?? 0));
    });
    const tid = setTimeout(() => {
      calloutTimers.delete(tid);
      tray.classList.add("is-leaving");
      const rm = setTimeout(() => {
        calloutTimers.delete(rm);
        tray.remove();
      }, 260);
      calloutTimers.add(rm);
    }, holdMs);
    calloutTimers.add(tid);
    return holdMs;
  }

  function handleEngineEvent(ev) {
    if (destroyed || suppressInitEvents) return;
    atemController?.handleEngineEvent(ev);
    const mul = chanceTiming();
    switch (ev.type) {
      case "draw": {
        const n = Math.min(7, ev.cards?.length || ev.count || 1);
        const { totalMs } = drawTiming(n);
        scheduleVisualBeat(totalMs, () => {
          animateDrawToHand(ev.side, ev.cards || [], ev.count || 1, () => syncHandAndCountsAfterDraw(ev.side));
        }, { gapMs: 35 });
        break;
      }
      case "turn":
        if (ev.turn !== lastTurnSlashed) {
          lastTurnSlashed = ev.turn;
          const tNum = ev.turn;
          const tPl = ev.turnPlayer;
          triggerPhaseSlash(
            tPl === 0 ? "Your Turn" : "CPU Turn",
            tPl === 0 ? "slash-player" : "slash-cpu",
            `TURN ${tNum}`,
            { onShow: () => updatePhaseHudVisual(tNum, tPl, "DRAW") }
          );
        }
        break;
      case "summon": {
        const sType = ev.summonType || (ev.isSet ? "SET" : ev.isSpecial ? "SPECIAL" : "NORMAL");
        const isExtraType = ["FUSION", "SYNCHRO", "XYZ", "LINK"].includes(sType) || ev.slot?.card?.isExtra;
        const isSpecial = ["SPECIAL", "FUSION", "SYNCHRO", "XYZ", "LINK", "PENDULUM", "RITUAL"].includes(sType) || Boolean(ev.isSpecial);
        const sources = ev.tributeSources?.length ? ev.tributeSources
          : (ev.tributeZones || []).map(zone => ({ owner: ev.owner, zone }));
        const isTribute = sources.length > 0 || sType === "TRIBUTE";
        const tributeMs = Math.round(760 * mul);
        const dropMs = Math.round(310 * mul);
        const card = ev.card || ev.slot?.card || null;
        const isBoss = !ev.isSet && Boolean(card && ((card.level || 1) >= 7 || isExtraType || (card.atk || 0) >= 2400));

        const force = ev.isSet ? 0 : summonForce(card, isBoss, sources.length);
        // Level and ATK never turn a Normal Summon into a Special Summon.
        const featured = isSpecial && !ev.isSet && (isBoss || card?.level >= 5);
        const beatMs = isTribute ? tributeMs + dropMs + Math.ceil(260 + 240 * force)
          : Math.round((ev.isSet ? 420 : featured ? 1120 : 520) * mul);

        const badgeLabel = ev.isSet
          ? "MONSTER SET"
          : isSpecial ? sType + " SUMMON" : isTribute ? "TRIBUTE SUMMON" : "NORMAL SUMMON";
        const badgeCls = ev.isSet
          ? "ac-set"
          : ({
              FUSION: "ac-fusion",
              SYNCHRO: "ac-synchro",
              XYZ: "ac-xyz",
              LINK: "ac-link",
              PENDULUM: "ac-pendulum",
            }[sType] || (isSpecial ? "ac-special" : "ac-summon"));

        scheduleVisualBeat(beatMs, () => {
          const summonStartedAt = performance.now();
          syncHandAfterPlay(0);
          syncHandAfterPlay(1);
          if (isTribute) sfx.tributeSoul();
          else if (ev.isSet) sfx.setCard();
          else if (sType === "RITUAL" || (isSpecial && card?.frameType === "ritual")) sfx.ritualSummon();
          else if (isSpecial) sfx.specialSummon(isExtraType, sType === "SPECIAL" ? undefined : sType.toLowerCase());
          else sfx.summon(isBoss);

          if (!ev.isSet && card && (isBoss || (card.atk || 0) >= 2500 || (isExtraType && (card.atk || 0) >= 2200))) {
            bgm.escalateDuelTier(1);
          }

          if (isTribute && arena) {
            for (const { owner, zone } of sources) {
              hiddenVisualSlots.add(`${owner}-monsters-${zone}`);
              if (displayedBoard?.players?.[owner]?.monsters) displayedBoard.players[owner].monsters[zone] = null;
            }
            arena.triggerTributeSummon(sources, ev.owner, ev.zone, summonStartedAt, tributeMs);
          }
          if (ev.materialZones?.length && arena) {
            for (const mz of ev.materialZones) {
              hiddenVisualSlots.add(`${ev.owner}-monsters-${mz}`);
              arena.tributeCard(ev.owner, mz, Math.round(300 * mul), true);
            }
          }

          if (arena) {
            const delayMs = isTribute ? tributeMs : featured ? Math.round(beatMs * .32) : 0;
            if (isSpectate && !ev.isSet) {
              const point = arena.zoneMap.get(ev.owner + "-monsters-" + ev.zone)?.group.position;
              arena.director.summon(point, beatMs, delayMs, isBoss || isSpecial, summonStartedAt);
            }
            // Register spawn timing only. DuelEffects owns the field visuals.
            arena.triggerSummonEffect(ev.owner, "monsters", ev.zone, undefined, isBoss, sType, Boolean(ev.fromDeck), delayMs / 1000, true);
            const liveSlot = engine.players[ev.owner]?.monsters[ev.zone] || (card ? {
              uid: `tmp_${ev.owner}_${ev.zone}_${Date.now()}`,
              owner: ev.owner,
              zone: ev.zone,
              card,
              pos: ev.pos || (ev.isSet ? "DEF" : "ATK"),
              faceDown: Boolean(ev.isSet),
            } : null);
            hiddenVisualSlots.delete(`${ev.owner}-monsters-${ev.zone}`);
            if (liveSlot) {
              arena.syncSingleSlot(ev.owner, "monsters", ev.zone, liveSlot, true);
              const key = ev.owner + "-monsters-" + ev.zone;
              const onLand = () => sfx.summonLand(force);
              if (isTribute) {
                arena.scheduleSummonDrop(ev.owner, ev.zone, summonStartedAt + tributeMs, dropMs,
                  force, ev.isSet ? () => sfx.setCard() : onLand, true);
                if (!ev.isSet) arena.duelEffects.summonAttribute(key, card);
              } else if (ev.isSet) {
                arena.duelEffects.placeCard("Set", ev.owner, "monsters", ev.zone, beatMs);
              } else if (isSpecial) {
                if (featured) {
                  arena.scheduleSummonDrop(ev.owner, ev.zone, summonStartedAt + delayMs,
                    Math.round(beatMs * .62) - delayMs, force, onLand);
                }
                arena.duelEffects.specialSummon(key, sType, beatMs, summonStartedAt);
              } else {
                arena.duelEffects.summon(key, card, beatMs);
              }
              if (!isTribute && !ev.isSet && !featured) arena.watchSummonLanding(key, beatMs, onLand);
              if (displayedBoard?.players?.[ev.owner]?.monsters && engine.players[ev.owner]?.monsters[ev.zone]) {
                displayedBoard.players[ev.owner].monsters[ev.zone] = buildMonsterSnapEntry(ev.owner, ev.zone, liveSlot);
              }
            }
          }

          pushActionCallout({
            tag: badgeLabel,
            tagClass: badgeCls,
            card,
            faceDown: Boolean(ev.isSet && ev.owner === 1),
            detail: ev.sourceName ? `via ${ev.sourceName}` : (ev.owner === 0 ? "Your Field" : "CPU Field"),
          });
          showBanner(`${ev.isSet ? "Monster Set" : (card?.name + (isSpecial ? ` (${badgeLabel})!` : " Summoned!"))}`);
        }, { blockInput: isTribute || featured });
        break;
      }
      case "activate": {
        const isTrap = engine.isTrapCard(ev.card);
        const isSpell = !isTrap && engine.isSpellCard(ev.card);

        const actTag = isTrap ? "TRAP ACTIVATED" : (isSpell ? "SPELL ACTIVATED" : "EFFECT ACTIVATED");
        const featured = ev.owner === 1 || HIGH_IMPACT_CARDS.has(ev.card?.name);
        const beatMs = Math.round((featured ? 1050 : 780) * mul);
        scheduleVisualBeat(beatMs, () => {
          if (ev.owner === 0 || ev.owner === 1) syncHandAfterPlay(ev.owner);
          if (isTrap) sfx.activateTrap();
          else sfx.activateSpell();
          arena?.duelEffects.activate(ev, isTrap ? "trap" : isSpell ? "spell" : "monster", beatMs);

          pushActionCallout({
            tag: actTag,
            tagClass: isTrap ? "ac-trap" : (isSpell ? "ac-spell" : "ac-special"),
            card: ev.card,
            detail: `${ev.owner === 0 ? "You" : "CPU"}${ev.fromSet ? " (From Set)" : ""}`,
          });
          showBanner(`${ev.owner === 1 ? "CPU: " : ""}${ev.card?.name} Activated!`);
        }, { blockInput: featured });
        break;
      }
      case "set":
        scheduleVisualBeat(Math.round(520 * mul), () => {
          if (ev.owner === 0 || ev.owner === 1) syncHandAfterPlay(ev.owner);
          sfx.setCard();
          if (arena && ev.zone !== undefined) {
            const row = ev.zone === "FIELD" ? "field" : "backrow";
            const slot = row === "field" ? engine.players[ev.owner]?.fieldSpell : engine.players[ev.owner]?.backrow[ev.zone];
            if (slot) {
              arena.syncSingleSlot(ev.owner, row, ev.zone, slot, false);
              if (slot.faceDown) arena.duelEffects.placeCard("Set",ev.owner,row,ev.zone,Math.round(520 * mul));
            }
          }
          pushActionCallout({
            tag: "SET S/T",
            tagClass: "ac-set",
            card: ev.card,
            faceDown: ev.owner === 1,
            detail: ev.owner === 0 ? "Your Backrow" : "CPU Backrow",
            inspect: ev.owner === 0,
          });
          showBanner(`${ev.owner === 0 ? "You" : "CPU"} Set a Card`);
        });
        break;
      case "flip": {
        const card = ev.card || ev.slot?.card || null;
        scheduleVisualBeat(Math.round(520 * mul), () => {
          sfx.reveal();
          if (arena) {
            const prevSnapSlot = displayedBoard?.players?.[ev.owner]?.monsters?.[ev.zone]?.slot || null;
            const liveSlot = engine.players[ev.owner]?.monsters[ev.zone] || (card ? {
              uid: prevSnapSlot?.uid || `tmp_flip_${ev.owner}_${ev.zone}`,
              owner: ev.owner,
              zone: ev.zone,
              card,
              pos: ev.reason === "FLIP_SUMMON" ? "ATK" : "DEF",
              faceDown: false,
            } : null);
            hiddenVisualSlots.delete(`${ev.owner}-monsters-${ev.zone}`);
            if (liveSlot) {
              arena.syncSingleSlot(ev.owner, "monsters", ev.zone, liveSlot, true);
              arena.duelEffects.placeCard("Flip",ev.owner,"monsters",ev.zone,Math.round(520 * mul));
              if (displayedBoard?.players?.[ev.owner]?.monsters) {
                displayedBoard.players[ev.owner].monsters[ev.zone] = buildMonsterSnapEntry(ev.owner, ev.zone, liveSlot);
              }
            }
          }
          pushActionCallout({
            tag: ev.reason === "FLIP_SUMMON" ? "FLIP SUMMON" : "FLIPPED FACE-UP",
            tagClass: "ac-flip",
            card,
            detail: ev.reason === "BATTLE_FLIP" ? "Battle Reveal" : (ev.owner === 0 ? "Your Field" : "CPU Field"),
          });
          showBanner(`${card?.name || "Monster"} Flipped Face-Up!`);
        });
        break;
      }
      case "reveal": {
        scheduleVisualBeat(ev.silent ? Math.round(450 * mul) : Math.round(860 * mul), () => {
          sfx.reveal();
          if (arena && ev.zone !== undefined && ev.row) {
            arena.triggerFlipReveal3D(ev.owner, ev.row, ev.zone, ev.card, true, { durationMs: Math.round((ev.silent ? 450 : 860) * mul) });
          }
          if (ev.silent) return;
          pushActionCallout({
            tag: "REVEALED",
            tagClass: "ac-flip",
            card: ev.card,
            detail: ev.sourceName || "Card Effect",
          });
          showBanner(`${ev.card?.name || "Card"} Revealed!`);
        });
        break;
      }
      case "revealCards": {
        const holdMs = getSpeedMode() === "slow" ? 3400 : getSpeedMode() === "fast" ? 1400 : 2400;
        scheduleVisualBeat(holdMs, () => {
          sfx.reveal();
          showRevealTray(ev);
        }, { blockInput: true });
        break;
      }
      case "coinToss": {
        const per = Math.round(1700 * mul);
        const total = per * Math.max(1, (ev.results || []).length);
        scheduleVisualBeat(total, () => {
          chanceBusyUntil = Math.max(chanceBusyUntil, performance.now());
          playCoinToss(ev);
          const txt = ev.results.map((r) => (r ? "HEADS" : "TAILS")).join(" • ");
          showBanner(`Coin Toss: ${txt}${ev.sourceName ? ` (${ev.sourceName})` : ""}`);
        }, { blockInput: true });
        break;
      }
      case "diceRoll": {
        const per = Math.round(1650 * mul);
        const total = per * Math.max(1, (ev.results || []).length);
        scheduleVisualBeat(total, () => {
          chanceBusyUntil = Math.max(chanceBusyUntil, performance.now());
          playDiceRoll(ev);
          showBanner(`Dice Roll: ${ev.results.join(" • ")}${ev.sourceName ? ` (${ev.sourceName})` : ""}`);
        }, { blockInput: true });
        break;
      }
      case "rpsResult": {
        const per = Math.round(1450 * mul);
        scheduleVisualBeat(per, () => {
          chanceBusyUntil = Math.max(chanceBusyUntil, performance.now());
          playRpsResult(ev);
        }, { blockInput: true });
        break;
      }
      case "counterChange": {
        const isGain = ev.delta > 0;
        const info = ev.counterInfo || {};
        const beatMs = Math.round(540 * mul);
        scheduleVisualBeat(beatMs, () => {
          sfx.click();
          markCounterPulse(ev.owner, ev.row, ev.zone);
          arena?.duelEffects.cardGlow(`${ev.owner}-${ev.row}-${ev.zone}`, info.color || "#a855f7", beatMs, !isGain);
          pushActionCallout({
            tag: `${(info.name || "COUNTER").toUpperCase()} ${isGain ? "+" : "−"}${Math.abs(ev.delta)}`,
            tagClass: "ac-counter",
            card: ev.card,
            faceDown: !ev.card,
            detail: `${ev.owner === 0 ? "Your" : "CPU"} ${ev.card?.name || "card"}`,
            inspect: false,
          });
        });
        break;
      }
      case "shuffle": {
        const whereLabel = { DECK: "Deck", HAND: "Hand", EXTRA: "Extra Deck", SET: "Set cards" }[ev.where] || "Cards";
        const isHand = ev.where === "HAND";
        const isDeck = ev.where === "DECK" || ev.where === "EXTRA";
        const beatMs = Math.round((isHand ? 920 : isDeck ? 940 : 560) * mul);
        scheduleVisualBeat(beatMs, () => {
          if (isDeck) {
            const packets = arena?.triggerDeckShuffle3D(ev.player, ev.where === "EXTRA" ? "extra" : "deck", beatMs);
            if (packets) sfx.shuffle(beatMs, packets);
          } else if (isHand) {
            animateHandShuffle(ev.player, Math.round(880 * mul));
          } else {
            sfx.cardFlip();
          }
          showBanner(`${ev.player === 0 ? p0Label(true) : "CPU"} ${whereLabel} shuffled`);
        });
        break;
      }
      case "fieldDisabled": {
        const n = (ev.zones || []).length;
        showBanner(n ? `${n} zone${n > 1 ? "s" : ""} locked` : "Locked zones released");
        break;
      }
      case "becomeTarget": {
        scheduleVisualBeat(Math.round(620 * mul), () => {
          sfx.click();
          for (const t of ev.targets || []) arena?.duelEffects.connect(ev.source, t, Math.round(620 * mul));
          const first = ev.targets?.[0];
          const tSlot = first
            ? (first.row === "monsters"
              ? engine.players[first.owner]?.monsters[first.zone]
              : (first.row === "field" ? engine.players[first.owner]?.fieldSpell : engine.players[first.owner]?.backrow[first.zone]))
            : null;
          const tName = tSlot && (!tSlot.faceDown || first.owner === 0) ? tSlot.card?.name : "a face-down card";
          showBanner(`Target: ${tName || "card"}${ev.sourceName ? ` ← ${ev.sourceName}` : ""}`);
        });
        break;
      }
      case "randomSelected": {
        scheduleVisualBeat(Math.round(640 * mul), () => {
          pushActionCallout({
            tag: "RANDOM PICK",
            tagClass: "ac-chance",
            faceDown: true,
            title: `${ev.count} card${ev.count > 1 ? "s" : ""} picked at random`,
            detail: ev.sourceName || "",
            inspect: false,
          });
        });
        break;
      }
      case "declare": {
        const who = ev.player === 0 ? "YOU" : "CPU";
        const tag = ev.kind === "OPTION" ? `${who} CHOSE` : `${who} DECLARED`;
        const kindLabel = { CARD: "Card Name", TYPE: "Monster Type", ATTRIBUTE: "Attribute", NUMBER: "Number", OPTION: "Option" }[ev.kind] || "";
        const beatMs = Math.round((ev.card ? 1250 : 950) * mul);
        scheduleVisualBeat(beatMs, () => {
          sfx.reveal();
          if (ev.card) arena?.duelEffects.declareCard(ev.card, beatMs);
          pushActionCallout({
            tag,
            tagClass: "ac-declare",
            card: ev.card || null,
            faceDown: !ev.card,
            title: ev.text,
            detail: `${kindLabel}${ev.sourceName ? ` • ${ev.sourceName}` : ""}`,
            inspect: Boolean(ev.card),
          });
          showBanner(`${who === "CPU" ? "CPU" : "You"} declared: ${ev.text}`);
        }, { blockInput: Boolean(ev.card) });
        break;
      }
      case "flipDown": {
        scheduleVisualBeat(Math.round(680 * mul), () => {
          sfx.cardFlip();
          if (arena && ev.zone !== undefined) {
            const liveSlot = engine.players[ev.owner]?.monsters[ev.zone];
            if (liveSlot) {
              arena.syncSingleSlot(ev.owner, "monsters", ev.zone, liveSlot, true);
              if (displayedBoard?.players?.[ev.owner]?.monsters) {
                displayedBoard.players[ev.owner].monsters[ev.zone] = buildMonsterSnapEntry(ev.owner, ev.zone, liveSlot);
              }
            }
          }
          pushActionCallout({
            tag: "FLIPPED FACE-DOWN",
            tagClass: "ac-set",
            card: ev.card,
            detail: ev.sourceName || "",
          });
          showBanner(`${ev.card?.name || "Monster"} Flipped Face-Down!`);
        });
        break;
      }
      case "controlChange": {
        const oldCardUid = displayedBoard?.players?.[ev.fromOwner]?.monsters?.[ev.fromZone]?.slot?.uid ?? null;
        scheduleVisualBeat(Math.round(740 * mul), () => {
          sfx.controlSteal();
          if (arena) {
            const fromKey = `${ev.fromOwner}-monsters-${ev.fromZone}`;
            if (!engine.players[ev.fromOwner]?.monsters[ev.fromZone]) {
              hiddenVisualSlots.add(fromKey);
            }
            arena.removeCardMeshImmediate(ev.fromOwner, "monsters", ev.fromZone, oldCardUid);
            if (displayedBoard?.players?.[ev.fromOwner]?.monsters) {
              const fromEntry = displayedBoard.players[ev.fromOwner].monsters[ev.fromZone];
              if (fromEntry && (!oldCardUid || fromEntry.slot?.uid === oldCardUid)) {
                displayedBoard.players[ev.fromOwner].monsters[ev.fromZone] = null;
              }
            }
            arena.triggerControlMove3D(ev.fromOwner, ev.fromZone, ev.toOwner, ev.toZone);
            const liveSlot = engine.players[ev.toOwner]?.monsters[ev.toZone];
            hiddenVisualSlots.delete(`${ev.toOwner}-monsters-${ev.toZone}`);
            if (liveSlot) {
              arena.syncSingleSlot(ev.toOwner, "monsters", ev.toZone, liveSlot, true);
              if (displayedBoard?.players?.[ev.toOwner]?.monsters) {
                displayedBoard.players[ev.toOwner].monsters[ev.toZone] = buildMonsterSnapEntry(ev.toOwner, ev.toZone, liveSlot);
              }
            }
          }
          pushActionCallout({
            tag: "CONTROL TAKEN",
            tagClass: "ac-steal",
            card: ev.card,
            faceDown: Boolean(ev.faceDown && ev.toOwner === 1),
            detail: `${ev.toOwner === 0 ? "Moved to Your Field" : "Moved to CPU Field"}${ev.sourceName ? ` • ${ev.sourceName}` : ""}`,
          });
          showBanner(`${ev.toOwner === 0 ? "You" : "CPU"} took control of ${ev.faceDown && ev.toOwner === 1 ? "a face-down Monster" : (ev.card?.name || "Monster")}!`);
        }, { coalesceKind: "controlChange", coalesceStaggerMs: 0 });
        break;
      }
      case "attack": {
        const tgtName = ev.isDirect ? "Direct Attack!" : (engine.activeAttack?.defenderFaceDown ? "Face-down Monster" : (engine.activeAttack?.defenderCard?.name || "Monster"));
        const attackValue = engine.activeAttack?.attackerAtk ?? engine.getStat(ev.attackerOwner, ev.attackerZone, "atk");
        const atkBeatMs = Math.round((ev.isDirect ? 760 : 240) * mul);
        scheduleVisualBeat(atkBeatMs, () => {
          if (ev.isDirect) sfx.directDeclare();
          if (displayedBoard) {
            displayedBoard.activeAttack = {
              attackerOwner: ev.attackerOwner,
              attackerZone: ev.attackerZone,
              defenderOwner: ev.defenderOwner,
              defenderZone: ev.defenderZone,
            };
          }
          showBanner(`${ev.attackerCard?.name || "Monster"} (${attackValue ?? "?"} ATK) → ${tgtName}`);
          arena?.duelEffects.attackCharge(ev, atkBeatMs);
        }, { blockInput: ev.isDirect });
        break;
      }
      case "battleGuard": {
        const impact = lastBeatKind === "attackImpact" && ev.kind !== "negated";
        scheduleVisualBeat(impact ? 0 : Math.round((ev.kind === "negated" ? 580 : 260) * mul), () => {
          if (displayedBoard) displayedBoard.activeAttack = null;
          if (ev.kind === "negated") {
            pendingStrike = null;
            sfx.negate();
            arena?.duelEffects.negate(ev, Math.round(580 * mul));
          }
          showBattleGuard(ev);
        }, impact ? { coalesceKind: "attackImpact", coalesceStaggerMs: Math.round(260 * mul) } : {});
        break;
      }
      case "attackImpact": {
        // The core can confirm fatal damage after BATTLE in the same message batch.
        // Capture this strike so queued animations never borrow the next attack.
        const strike = pendingStrike = { lethal: false, speed: Math.max(.85, mul) };
        scheduleVisualBeat(Math.round(580 * strike.speed), () => {
          if (displayedBoard) displayedBoard.activeAttack = null;
          if (pendingStrike === strike) pendingStrike = null;
          if (ev.defenderZone === null) sfx.directRush();
          arena.triggerAttackLunge(ev.attackerOwner, ev.attackerZone, ev.defenderOwner, ev.defenderZone, {
            card: ev.attackerCard,
            atk: ev.attackerAtk,
            speedMul: strike.speed,
            lethal: strike.lethal,
            onDash: (dashMs) => {
              if (ev.defenderZone !== null) sfx.attackDash(dashMs);
            },
            onHit: returnMs => {
              if (strike.lethal) sfx.finalBlow(returnMs);
              else if (strike.directDamage) sfx.directHit(strike.directDamage >= 1500);
              else if (ev.defenderZone !== null) sfx.attackImpact((ev.attackerAtk ?? ev.attackerCard?.atk) >= 2500, ev.attackerCard?.attribute?.toLowerCase());
            },
          });
        }, { coalesceKind: "attackImpact" });
        break;
      }
      case "chainLink": {
        const links = ev.links?.length >= 2 ? ev.links : ev.link2Card ? [
          { chainSize: 1, card: ev.link1Card, owner: ev.link1Owner ?? 0, negated: Boolean(ev.isCounterNegate) },
          { chainSize: 2, card: ev.link2Card, owner: ev.link2Owner ?? 1, negated: false },
        ] : [];
        if (!arena || links.length < 2) break;
        const chainMs = Math.round((1210 + links.length * 480) * mul);
        scheduleVisualBeat(chainMs, () => {
          arena.showChain(links, chainMs, (index, building) => {
            if (building) sfx.chainClank();
            else if (index === links.length - 1) sfx.reveal();
          });
        }, { blockInput: true });
        break;
      }
      case "chainNegated": {
        const ms = Math.round(740 * mul);
        scheduleVisualBeat(ms, () => {
          sfx.negate();
          arena?.duelEffects.negate(ev, ms);
        });
        break;
      }
      case "equip": {
        scheduleVisualBeat(Math.round(680 * mul), () => {
          sfx.equipAttach();
          arena?.duelEffects.connect(
            {owner:ev.equipOwner,row:"backrow",zone:ev.equipZone},
            {owner:ev.targetOwner,row:"monsters",zone:ev.targetZone}, Math.round(680 * mul), true);
          pushActionCallout({
            tag: "EQUIPPED",
            tagClass: "ac-spell",
            card: ev.equipCard,
            detail: `Equipped to ${ev.targetCard?.name || "Monster"}`,
          });
        });
        break;
      }
      case "finalBlowImpact": {
        if (pendingStrike && lastBeatKind === "attackImpact") {
          pendingStrike.lethal = true;
          pendingStrike.speed = Math.max(1, mul);
        }
        break;
      }
      case "damage": {
        const spd = getSpeedMode();
        const lpDur = spd === "fast" ? 300 : spd === "slow" ? 600 : 440;
        const strike = !ev.isCost && lastBeatKind === "attackImpact"
          ? pendingStrike : null;
        pendingStrike = null;
        if (strike && ev.isDirectHit) strike.directDamage = ev.amount;
        const lethal = !ev.isCost && ev.lp <= 0;
        const beatOpts = strike
          ? { coalesceKind: "attackImpact", coalesceStaggerMs: Math.round((strike.lethal ? 430 : 270) * strike.speed) }
          : {};
        const burstMs = lethal ? portraitBurstDuration(spd) : 0;
        const burstDelay = burstMs > 530 ? Math.round(lpDur * 1.75) : lpDur;
        const damageMs = Math.max(burstDelay + (burstMs || 160), strike?.lethal ? Math.ceil(920 * strike.speed) : 0);
        scheduleVisualBeat(damageMs, () => {
          animateLp(ev.side, ev.lp);
          triggerLpDamageHit(ev.side, ev.amount, ev.lp);
          const box = root.querySelector(ev.side === 1 ? "#opp-portrait-drop" : ".player-hud");
          if (ev.isCost) vfx.floatingNumber(box, `-${ev.amount}`, "#ef4444", 1.15);
          if (!strike && !ev.isCost) {
            if (lethal) sfx.finalBlow();
            else if (ev.isDirectHit) sfx.directHit(ev.amount >= 1500);
            else sfx.attackImpact(ev.amount >= 1500);
          }
          if (ev.lp <= 2500) bgm.escalateDuelTier(2);
          if (lethal) {
            lethalHoldUntil = Math.max(lethalHoldUntil, performance.now() + damageMs);
            if (burstMs > 530) {
              chargePortrait(duelViewport, ev.side, burstDelay);
              sfx.portraitCharge(burstDelay);
            }
            const tid = setTimeout(() => {
              calloutTimers.delete(tid);
              if (destroyed) return;
              burstPortrait(duelViewport, ev.side, burstMs);
              sfx.portraitBurst();
              if (burstMs > 530) arena.shake(.45);
            }, burstDelay);
            calloutTimers.add(tid);
          }
          if (!ev.isCost) arena.shake(lethal ? .78 : damageShake(ev.amount));
        }, beatOpts);
        break;
      }
      case "lpUpdate": {
        // Absolute LP changes (e.g. halving or swapping) are neither damage nor recovery.
        scheduleVisualBeat(Math.round(520 * mul), () => animateLp(ev.side, ev.lp));
        break;
      }
      case "heal": {
        scheduleVisualBeat(Math.round(520 * mul), () => {
          animateLp(ev.side, ev.lp, true);
        });
        break;
      }
      case "tribute": {
        const releaseMs = Math.round(410 * mul);
        scheduleVisualBeat(releaseMs, () => {
          hiddenVisualSlots.add(ev.owner + "-monsters-" + ev.zone);
          arena?.tributeCard(ev.owner, ev.zone, releaseMs, ev.reason === "MATERIAL");
          if (displayedBoard?.players?.[ev.owner]?.monsters) {
            displayedBoard.players[ev.owner].monsters[ev.zone] = null;
          }
          sfx.tributeSoul();
        }, { coalesceKind: "tribute", coalesceStaggerMs: 0 });
        break;
      }
      case "destroy": {
        const hideOpp = Boolean(ev.wasFaceDown && ev.owner === 1);
        const visualCard = ev.card ? { ...ev.card, artId: hideOpp ? 0 : (ev.artId ?? ev.card.artId ?? ev.card.id ?? 0) } : null;
        const rName = ev.row === "field" ? "field" : ev.row === "monsters" ? "monsters" : "backrow";
        scheduleVisualBeat(Math.round(860 * mul), () => {
          hiddenVisualSlots.add(`${ev.owner}-${rName}-${ev.zone}`);
          arena?.triggerCardDestruction3D(ev.owner, rName, ev.zone, visualCard, false, 0,
            ev.pos === "DEF", mul, () => sfx.shatter(), () => sfx.preBreak());
          pushActionCallout({
            tag: "DESTROYED",
            tagClass: "ac-destroy",
            card: ev.card,
            faceDown: hideOpp,
            detail: ev.sourceName ? `by ${ev.sourceName}` : "Sent to Graveyard",
            inspect: !hideOpp,
          });
        }, { coalesceKind: "destroy" });
        break;
      }
      case "banish": {
        const hideOpp = Boolean((ev.wasFaceDown || ev.toFaceDown) && ev.owner === 1);
        const visualCard = ev.card ? { ...ev.card, artId: hideOpp ? 0 : (ev.artId ?? ev.card.artId ?? ev.card.id ?? 0) } : null;
        const rName = ev.row === "field" ? "field" : ev.row === "monsters" ? "monsters" : "backrow";
        scheduleVisualBeat(Math.round(920 * mul), () => {
          hiddenVisualSlots.add(`${ev.owner}-${rName}-${ev.zone}`);
          arena?.triggerCardDestruction3D(ev.owner, rName, ev.zone, visualCard, true, 0, ev.pos === "DEF", mul);
          sfx.banish();
          pushActionCallout({
            tag: "BANISHED",
            tagClass: "ac-banish",
            card: ev.card,
            faceDown: hideOpp,
            detail: ev.sourceName ? `by ${ev.sourceName}` : "Removed from Play",
            inspect: !hideOpp,
          });
        }, { coalesceKind: "banish" });
        break;
      }
      case "discard":
      case "cardTransfer": {
        const move = describeTransfer(ev);
        if (!move) break;
        const { from, to, tag, card } = move;
        const duration = Math.round((from.row === "hand" ? 550 : 460) * mul);
        scheduleVisualBeat(duration, () => {
          flyTransfer(arena, root, move, duration);
          if (from.field) hiddenVisualSlots.add([from.side, from.row, from.zone].join("-"));
          if (from.row === "hand") syncHandAfterPlay(from.side);
          if (to.row === "ban") sfx.banish();
          else if (ev.type === "discard" || (from.row === "hand" && to.row === "gy")) sfx.discard();
          else if (from.row === "deck" && to.row === "gy") sfx.mill();
          else sfx.cardFlip();
          pushActionCallout({
            tag, card, side: to.side, faceDown: !card, inspect: Boolean(card),
            tagClass: to.row === "ban" ? "ac-banish" : to.row === "gy" ? "ac-destroy" : "ac-spell",
            detail: (from.side === 0 ? "You" : "CPU") + " • " + from.label + " → " + to.label,
          });
        }, { coalesceKind: "transfer-" + from.side + from.row + to.row, coalesceStaggerMs: Math.round(105 * mul) });
        break;
      }
      case "phase": {
        const typoKey = `${ev.turn}-${ev.phase}`;
        const typoTitle = PHASE_TYPO_TITLES[ev.phase];
        const pTurn = ev.turn;
        const pPhase = ev.phase;
        const pPlayer = engine.turnPlayer;
        const bannerTxt = `${pPlayer === 0 ? "YOUR" : "CPU"} ${pPhase} PHASE`;
        if (typoTitle && typoKey !== lastPhaseTypoKey) {
          lastPhaseTypoKey = typoKey;
          if (pPhase === "BATTLE") lastBattleSlashedTurn = pTurn;
          triggerPhaseSlash(typoTitle, pPhase === "BATTLE" ? "slash-battle" : "slash-cpu", "", {
            onShow: () => {
              updatePhaseHudVisual(pTurn, pPlayer, pPhase);
              showBanner(bannerTxt);
            },
          });
        } else {
          scheduleVisualBeat(0, () => {
            updatePhaseHudVisual(pTurn, pPlayer, pPhase);
            showBanner(bannerTxt);
          }, { gapMs: 0 });
        }
        break;
      }
      case "position":
        scheduleVisualBeat(Math.round(450 * mul), () => {
          sfx.cardFlip();
          if (arena && ev.zone !== undefined) {
            const owner = ev.owner ?? ev.side ?? 0;
            const liveSlot = engine.players[owner]?.monsters[ev.zone];
            if (liveSlot) {
              arena.syncSingleSlot(owner, "monsters", ev.zone, liveSlot, true);
              if (displayedBoard?.players?.[owner]?.monsters) {
                displayedBoard.players[owner].monsters[ev.zone] = buildMonsterSnapEntry(owner, ev.zone, liveSlot);
              }
            }
          }
        });
        break;
      case "ocgPrompt":
        syncOcgPromptUi();
        break;
      case "deckSearch":
        scheduleVisualBeat(Math.round(720 * mul), () => {
          sfx.reveal();
          animateDrawToHand(ev.owner, [ev.card], 1, () => syncHandAndCountsAfterDraw(ev.owner), false);
          pushActionCallout({
            tag: "ADDED TO HAND",
            tagClass: "ac-spell",
            card: ev.card,
            faceDown: ev.owner === 1,
            detail: `from Deck • ${ev.sourceName}`,
            inspect: ev.owner === 0,
          });
        });
        break;
      case "gameOver":
        handleGameOver(ev.winner, ev.reason);
        break;
    }
  }

  function quickPlayHandCard(handIdx, droppedZone = null) {
    const actions = engine.getHandActions(handIdx, 0);
    if (!actions.length) return;
    let chosen = null;
    if (droppedZone && (droppedZone.row === "backrow" || droppedZone.row === "field")) {
      chosen =
        actions.find((a) => a.label === "ACTIVATE") ||
        actions.find((a) => a.label === "SET S/T") ||
        actions[0];
    } else {
      chosen =
        actions.find((a) => a.label === "SPECIAL SUMMON") ||
        actions.find((a) => a.label.includes("SUMMON")) ||
        actions.find((a) => a.label.startsWith("ACTIVATE")) ||
        actions[0];
    }
    if (!chosen) return;
    captureHandPlayOrigin(handIdx);
    chosen.run();
    stepAfterPlayerAction();
  }

  function tryDeclareAttack(attZone, defZone) {
    vfx.clearArrow();
    aimingAttack = null;
    stepEventDelayMs = 0;
    engine.declareAttack(0, attZone, defZone);
    renderAll();
    syncOcgPromptUi();
    maybeScheduleAi();
  }

  function hideActionBar() {
    const bar = root.querySelector("#floating-action-bar");
    if (bar) {
      bar.classList.add("hidden");
      bar.innerHTML = "";
    }
  }

  function showFloatingButtons(btns, leftPx, topPx) {
    const bar = root.querySelector("#floating-action-bar");
    if (!bar || !btns.length) {
      hideActionBar();
      return;
    }
    bar.innerHTML = "";
    for (const b of btns) {
      const btn = document.createElement("button");
      btn.className = b.cls;
      btn.textContent = b.label;
      btn.title = b.label;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        sfx.click();
        b.fn();
      });
      bar.appendChild(btn);
    }
    const maxW = duelViewport?.clientWidth || window.innerWidth;
    bar.style.left = `${Math.max(280, Math.min(maxW - 300, leftPx))}px`;
    bar.style.top = `${Math.max(60, topPx)}px`;
    bar.classList.remove("hidden");
    if (bar.querySelector(".monster-effect")) {
      // Grow extra rows upward, keeping the monster visible below the menu.
      bar.style.top = `${Math.max(60, topPx + 52 - bar.offsetHeight)}px`;
    }
  }

  function showHandActions(handIdx, anchorEl) {
    if (isBlockingPrompt()) return;
    const hCard = engine.players[0].hand[handIdx];
    if (hCard) inspectCard(hCard, null, null, 0);
    if (isActionInputLocked()) return;
    const actions = engine.getHandActions(handIdx, 0);
    if (!actions.length) {
      hideActionBar();
      return;
    }
    const btns = actions.map((a) => ({
      label: HAND_BUTTON_LABELS.get(a.label) ?? a.label,
      cls: `blade-btn ${a.style === "gold" ? "blade-gold" : "blade-dark"}`,
      fn: () => {
        if (isActionInputLocked()) return;
        captureHandPlayOrigin(handIdx);
        stepEventDelayMs = 0;
        a.run();
        stepAfterPlayerAction();
      },
    }));
    const r = anchorEl.getBoundingClientRect();
    const pt = viewportToLocalPt(r.left, r.top);
    showFloatingButtons(btns, pt.x, pt.y - 52);
  }

  function showBackrowActions(zone, scrPt) {
    if (isBlockingPrompt()) return;
    const bSlot = zone === "FIELD" ? engine.players[0].fieldSpell : engine.players[0].backrow[zone];
    if (bSlot?.card) inspectCard(bSlot.card, bSlot, { equipInfo: zone === "FIELD" ? null : getSlotEquipInfo(0, "backrow", zone) }, 0);
    if (isActionInputLocked()) return;
    const actions = engine.getBackrowActions(zone, 0);
    if (!actions.length) {
      hideActionBar();
      return;
    }
    const btns = actions.map((a) => ({
      label: a.label,
      cls: "blade-btn blade-gold",
      fn: () => {
        if (isActionInputLocked()) return;
        stepEventDelayMs = 0;
        a.run();
        stepAfterPlayerAction();
      },
    }));
    if (scrPt) showFloatingButtons(btns, scrPt.x - 60, scrPt.y - 68);
  }

  function showMonsterActions(zone, scrPt) {
    if (isBlockingPrompt()) return;
    const mSlot = engine.players[0].monsters[zone];
    if (mSlot?.card) {
      inspectCard(mSlot.card, mSlot, {
        atk: engine.getStat(0, zone, "atk"),
        def: engine.getStat(0, zone, "def"),
        equipInfo: getSlotEquipInfo(0, "monsters", zone),
      }, 0);
    }
    if (isActionInputLocked()) return;
    const actions = engine.getMonsterActions(zone, 0);
    const btns = [];

    for (const a of actions) {
      if (a.type === "ATTACK") {
        btns.push({
          label: "ATTACK",
          cls: "blade-btn blade-danger",
          fn: () => {
            if (isActionInputLocked()) return;
            hideActionBar();
            const targets = engine.getValidAttackTargets(0, zone);
            if (targets.length === 1 && targets[0].type === "DIRECT") {
              tryDeclareAttack(zone, null);
            } else {
              aimingAttack = { attackerZone: zone, startPt: arena.getZoneScreenCenter(0, "monsters", zone), dragStarted: false };
              showBanner("Click an enemy 3D monster or Opponent LP Meter to attack!");
              renderAll({ immediate: true });
            }
          },
        });
      } else {
        btns.push({
          label: a.label,
          cls: `blade-btn ${a.style === "gold" ? "blade-gold" : "blade-dark"}${a.type === "EFFECT" ? " monster-effect" : ""}`,
          fn: () => {
            if (isActionInputLocked()) return;
            stepEventDelayMs = 0;
            a.run();
            stepAfterPlayerAction();
          },
        });
      }
    }

    // Main Phase 1 shortcut: "BATTLE & ATTACK" when entering BP is legal
    const p = engine.pendingPrompt;
    const slot = engine.players[0].monsters[zone];
    if (
      engine.phase === "MAIN1" &&
      p?.type === OcgMessageType.SELECT_IDLECMD &&
      p.player === 0 &&
      p.to_bp &&
      slot &&
      !slot.faceDown &&
      slot.pos === "ATK"
    ) {
      btns.unshift({
        label: "BATTLE & ATTACK",
        cls: "blade-btn blade-danger",
        fn: () => {
          if (isActionInputLocked()) return;
          hideActionBar();
          stepEventDelayMs = 0;
          engine.advancePhase();
          renderAll();
          syncOcgPromptUi();
          const finishBpAttack = () => {
            if (destroyed || engine.winner !== null) return;
            if (isBlockingPrompt() || engine.phase !== "BATTLE" || !engine.canAttackWith(0, zone)) {
              maybeScheduleAi();
              return;
            }
            const targets = engine.getValidAttackTargets(0, zone);
            if (targets.length === 1 && targets[0].type === "DIRECT") {
              tryDeclareAttack(zone, null);
            } else {
              aimingAttack = { attackerZone: zone, startPt: arena.getZoneScreenCenter(0, "monsters", zone), dragStarted: false };
              showBanner("Click an enemy 3D monster or Opponent LP Meter to attack!");
              renderAll({ immediate: true });
            }
          };
          const bpWait = remainingVisualMs();
          if (bpWait > 25) {
            const tid = setTimeout(() => {
              calloutTimers.delete(tid);
              finishBpAttack();
            }, bpWait + 20);
            calloutTimers.add(tid);
          } else {
            finishBpAttack();
          }
        },
      });
    }

    if (!btns.length) {
      if (mSlot?.faceDown && engine.pendingPrompt?.type === OcgMessageType.SELECT_IDLECMD && engine.pendingPrompt.player === 0) {
        const hasRestrict = [0, 1].some((s) =>
          engine.players[s].monsters.some((m) => m && !m.faceDown && m.card?.name === "Thousand-Eyes Restrict")
        );
        showBanner(
          hasRestrict
            ? "Cannot Flip Summon: Thousand-Eyes Restrict blocks position changes!"
            : "Cannot Flip Summon right now (Set this turn or locked by a card effect)."
        );
      }
      hideActionBar();
      return;
    }
    if (scrPt) showFloatingButtons(btns, scrPt.x - 70, scrPt.y - 68);
  }

  function buildMonsterSnapEntry(side, z, slot) {
    if (!slot) return null;
    const isLink = slot.card?.frameType === "link";
    return {
      slot,
      liveAtk: engine.getStat(side, z, "atk"),
      liveDef: isLink ? 0 : engine.getStat(side, z, "def"),
      eqInfo: getSlotEquipInfo(side, "monsters", z),
      canAtk: side === 0 && engine.canAttackWith(0, z),
      canEffect: side === 0 && !isBlockingPrompt() && engine.getMonsterActions(z, 0).some((a) => a.type === "EFFECT"),
    };
  }

  function captureDisplayedBoard() {
    displayedBoard = {
      players: [0, 1].map((side) => ({
        monsters: engine.players[side].monsters.map((slot, z) => buildMonsterSnapEntry(side, z, slot)),
        backrow: [...engine.players[side].backrow],
        fieldSpell: engine.players[side].fieldSpell,
        banCount: engine.players[side].banished?.length || 0,
      })),
      disabledZones: [...(engine.disabledZones || [])],
      activeAttack: engine.activeAttack ? { ...engine.activeAttack } : null,
    };
  }

  function renderHandStrips(isMyCmd, { count0 = null, count1 = null, placeholderIdx0 = -1, placeholderIdx1 = -1, render0 = true, render1 = true } = {}) {
    if (destroyed) return;
    // Opponent hand tucked behind the far board edge
    if (render1) {
      const oppHandEl = root.querySelector("#opp-hand-strip");
      if (oppHandEl) {
        oppHandEl.innerHTML = "";
        const oppList = count1 === null ? engine.players[1].hand : engine.players[1].hand.slice(0, count1);
        oppList.forEach((_, idx) => {
          const b = document.createElement("img");
          b.className = `opp-hand-back${idx === placeholderIdx1 ? " is-draw-placeholder" : ""}`;
          b.src = "/assets/card_back.png";
          b.alt = "";
          oppHandEl.appendChild(b);
        });
        layoutOpponentHand(oppHandEl);
      }
    }

    // Player Real-Card Fanning Hand
    if (render0) {
      const handEl = root.querySelector("#player-hand-strip");
      if (!handEl) return;
      handEl.innerHTML = "";
      const playerList = count0 === null ? engine.players[0].hand : engine.players[0].hand.slice(0, count0);
      const handCount = playerList.length;
      handEl.style.setProperty("--fan-gaps", Math.max(1, handCount - 1));
      playerList.forEach((card, idx) => {
        const handActs = isMyCmd ? engine.getHandActions(idx, 0) : [];
        const playable = handActs.some((a) => !a.label.startsWith("SET"));

        const hd = createHdCard(card, {
          size: "hand",
          playable,
          tilt: true,
          skin: resolveCardSkin(card, { profile: ctx.profile, deck: playerDeck, side: 0 }),
          onInspect: (c) => inspectOnHover(hd, () => inspectCard(c, null, null, 0, hd)),
        });
        if (idx === placeholderIdx0) hd.classList.add("is-draw-placeholder");
        const offset = idx - (handCount - 1) / 2;
        hd.style.setProperty("--fan-rot", `${(offset * 2.1).toFixed(1)}deg`);
        hd.style.setProperty("--fan-y", `${Math.abs(offset) * 3}px`);
        if (selectedHandIdx === idx) hd.classList.add("is-selected");

        hd.addEventListener("mousedown", (ev) => {
          if (ev.button !== 0 || !isMyCmd) return;
          draggingHand = { handIndex: idx, startX: ev.clientX, startY: ev.clientY, moved: false, el: hd };
        });
        hd.addEventListener("click", (ev) => {
          ev.stopPropagation();
          if (!isMyCmd) return;
          selectedHandIdx = idx;
          showHandActions(idx, hd);
        });
        handEl.appendChild(hd);
      });
    }
  }

  function syncHandAfterPlay(side) {
    if (destroyed) return;
    if (side === 0) {
      const domCnt = root.querySelectorAll("#player-hand-strip .ygo-scan-card").length;
      if (domCnt > engine.players[0].hand.length) renderHandStrips(false);
    } else if (side === 1) {
      const domCnt = root.querySelectorAll("#opp-hand-strip .opp-hand-back").length;
      if (domCnt > engine.players[1].hand.length) renderHandStrips(false);
    }
  }

  function syncHandAndCountsAfterDraw(onlySide = null) {
    if (destroyed) return;
    renderHandStrips(false, {
      render0: onlySide === null || onlySide === 0,
      render1: onlySide === null || onlySide === 1,
    });
    if (onlySide === null || onlySide === 1) updateHudCounts(1);
    if (onlySide === null || onlySide === 0) updateHudCounts(0);
  }

  function commitBoardVisuals() {
    if (destroyed) return;
    if (boardCommitTimer) {
      clearTimeout(boardCommitTimer);
      boardCommitTimer = null;
    }
    hiddenVisualSlots.clear();

    updateHudCounts(1);
    updateHudCounts(0);
    updatePhaseHudVisual(engine.turn, engine.turnPlayer, engine.phase);

    const sp = engine.getSpecialPileActions(0);
    const gyBtn = root.querySelector("#btn-view-gy");
    const banBtn = root.querySelector("#btn-view-ban");
    const exBtn = root.querySelector("#btn-view-fusion");
    if (gyBtn) {
      gyBtn.textContent = sp.grave.length ? `GY (${sp.grave.length}!)` : "GY";
      gyBtn.className = `blade-btn ${sp.grave.length ? "blade-gold" : "blade-dark"} btn-xs`;
    }
    if (banBtn) {
      const myBan = engine.players[0].banished.length;
      banBtn.textContent = sp.banished.length ? `BAN (${myBan}!)` : (myBan ? `BAN (${myBan})` : "BAN");
      banBtn.className = `blade-btn ${sp.banished.length ? "blade-gold" : "blade-dark"} btn-xs`;
    }
    if (exBtn) {
      exBtn.textContent = sp.extra.length ? `EX (${engine.players[0].fusionDeck.length} • !)` : `EX (${engine.players[0].fusionDeck.length})`;
      exBtn.className = `blade-btn ${sp.extra.length ? "blade-gold" : "blade-dark"} btn-xs`;
    }
    const extraOrbBtn = root.querySelector("#btn-extra-summon");
    if (extraOrbBtn) {
      extraOrbBtn.classList.toggle("hidden", atemTagged || sp.extra.length === 0);
      if (sp.extra.length) extraOrbBtn.textContent = `EXTRA SUMMON (${sp.extra.length})`;
    }

    const nextBtn = root.querySelector("#btn-next-phase");
    const endBtn = root.querySelector("#btn-end-turn");
    const p = engine.pendingPrompt;
    const isMyCmd =
      !atemTagged &&
      engine.winner === null &&
      p &&
      p.player === 0 &&
      (p.type === OcgMessageType.SELECT_IDLECMD || p.type === OcgMessageType.SELECT_BATTLECMD);

    const isLocked = isActionInputLocked();
    nextBtn.classList.toggle("hidden", engine.phase === "MAIN2");
    nextBtn.disabled = atemTagged || isLocked || !isMyCmd || !engine.canAdvancePhase(0);
    endBtn.disabled = atemTagged || isLocked || !isMyCmd || !p?.to_ep;
    updateAtemTagUi();
    if (engine.phase === "MAIN1") {
      nextBtn.textContent = p?.to_bp ? "BATTLE PHASE" : (engine.turn === 1 ? "BATTLE LOCKED (T1)" : "MAIN 1");
    } else if (engine.phase === "BATTLE") {
      nextBtn.textContent = p?.to_m2 ? "MAIN PHASE 2" : "END PHASE";
    }

    // Sync 3D Board Highlights & Meshes
    const tributeZones =
      pendingOcgSelect?.prompt?.type === OcgMessageType.SELECT_TRIBUTE
        ? (pendingOcgSelect.targetZones || []).filter((t) => t.owner === 0 && t.row === "monsters").map((t) => t.zone)
        : [];
    const targetZones = pendingOcgSelect?.targetZones || [];
    const attackTargetZones = aimingAttack
      ? engine.getValidAttackTargets(0, aimingAttack.attackerZone).filter((t) => t.type === "MONSTER").map((t) => t.zone)
      : [];

    arena.syncState(engine, { tributeZones, targetZones, attackTargetZones });
    captureDisplayedBoard();

    renderHandStrips(isMyCmd);

    const logDrawer = root.querySelector(".duel-log-lines");
    logDrawer.innerHTML = engine.logs
      .slice(-24)
      .reverse()
      .map((l) => `<div class="log-line">${escapeHtml(l)}</div>`)
      .join("");

    const oppDrop = root.querySelector("#opp-portrait-drop");
    const oppBossStandee = root.querySelector("#opp-boss-standee");
    const oppBossHitbox = root.querySelector("#opp-boss-hitbox");
    const canDirect = canAimDirectAttack();
    oppDrop.classList.toggle("is-attack-target", Boolean(canDirect));
    if (oppBossStandee) {
      oppBossStandee.classList.toggle("is-target", Boolean(canDirect));
      if (!canDirect) oppBossStandee.classList.remove("is-hovered");
    }
    if (oppBossHitbox) {
      oppBossHitbox.classList.toggle("is-attack-active", Boolean(canDirect));
      oppBossHitbox.onclick = () => {
        if (canDirect) tryDeclareAttack(aimingAttack.attackerZone, null);
      };
      oppBossHitbox.onmouseenter = () => {
        if (canDirect) oppBossStandee?.classList.add("is-hovered");
      };
      oppBossHitbox.onmouseleave = () => {
        oppBossStandee?.classList.remove("is-hovered");
      };
    }
    oppDrop.onclick = () => {
      if (canDirect) tryDeclareAttack(aimingAttack.attackerZone, null);
    };
  }

  function renderAll({ immediate = false } = {}) {
    if (destroyed) return;
    const waitMs = remainingVisualMs();
    if (!immediate && waitMs > 25) {
      const nextBtn = root.querySelector("#btn-next-phase");
      const endBtn = root.querySelector("#btn-end-turn");
      if (nextBtn) nextBtn.disabled = true;
      if (endBtn) endBtn.disabled = true;
      hideActionBar();
      if (boardCommitTimer) clearTimeout(boardCommitTimer);
      boardCommitTimer = setTimeout(() => {
        boardCommitTimer = null;
        if (!destroyed) commitBoardVisuals();
      }, waitMs + 25);
      return;
    }
    commitBoardVisuals();
  }

  function isPromptTrayOpen() {
    const tray = root.querySelector("#duel-prompt-tray");
    return Boolean(tray && !tray.classList.contains("hidden") && !tray.classList.contains("is-collapsed"));
  }

  function tryCancelCurrentPrompt() {
    const p = engine.pendingPrompt;
    if (atemTagged || !p || p.player !== 0 || engine.winner !== null) return false;

    if (p.type === OcgMessageType.SELECT_CHAIN && !p.forced) {
      sfx.click();
      submitOcgPromptResponse({ type: OcgResponseType.SELECT_CHAIN, index: null });
      return true;
    }
    if (p.type === OcgMessageType.SELECT_EFFECTYN || p.type === OcgMessageType.SELECT_YESNO) {
      sfx.click();
      const respType = p.type === OcgMessageType.SELECT_EFFECTYN ? OcgResponseType.SELECT_EFFECTYN : OcgResponseType.SELECT_YESNO;
      submitOcgPromptResponse({ type: respType, yes: false });
      return true;
    }
    if (
      (p.type === OcgMessageType.SELECT_CARD || p.type === OcgMessageType.SELECT_TRIBUTE || p.type === OcgMessageType.SELECT_SUM) &&
      p.can_cancel
    ) {
      sfx.click();
      const respType = p.type === OcgMessageType.SELECT_TRIBUTE
        ? OcgResponseType.SELECT_TRIBUTE
        : (p.type === OcgMessageType.SELECT_SUM ? OcgResponseType.SELECT_SUM : OcgResponseType.SELECT_CARD);
      submitOcgPromptResponse({ type: respType, indicies: null });
      return true;
    }
    if (p.type === OcgMessageType.SELECT_UNSELECT_CARD && p.can_cancel) {
      sfx.click();
      submitOcgPromptResponse({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: null });
      return true;
    }

    if (engine.canRollbackHumanAction() && engine.rollbackHumanAction()) {
      sfx.click();
      lastRenderedPrompt = null;
      pendingOcgSelect = null;
      clearSelections();
      closePromptTray();
      const cutLayer = root.querySelector("#cutin-layer");
      if (cutLayer) cutLayer.innerHTML = "";
      const mdLayer = root.querySelector("#md-cinematic-layer");
      if (mdLayer) mdLayer.innerHTML = "";
      for (const s of [0, 1]) {
        if (lpAnimTimers[s]) {
          cancelAnimationFrame(lpAnimTimers[s]);
          lpAnimTimers[s] = null;
        }
        dispLp[s] = engine.players[s].lp;
        const pct = `${Math.max(0, Math.min(100, (dispLp[s] / 8000) * 100))}%`;
        const numEl = root.querySelector(`#lp-num-${s}`);
        const fillEl = root.querySelector(`#lp-fill-${s}`);
        const trailEl = root.querySelector(`#lp-trail-${s}`);
        if (numEl) numEl.textContent = dispLp[s];
        if (fillEl) fillEl.style.width = pct;
        if (trailEl) trailEl.style.width = pct;
      }
      if (boardCommitTimer) {
        clearTimeout(boardCommitTimer);
        boardCommitTimer = null;
      }
      visualBusyUntil = 0;
      phaseTypoBusyUntil = 0;
      blockingCinematicUntil = 0;
      hiddenVisualSlots.clear();
      lastBeatKind = "";
      showBanner("Action cancelled — choose another move.");
      renderAll({ immediate: true });
      syncOcgPromptUi();
      return true;
    }
    return false;
  }

  function closePromptTray() {
    const tray = root.querySelector("#duel-prompt-tray");
    if (tray) {
      tray.inert = false;
      tray.classList.add("hidden");
      tray.classList.remove("is-collapsed", "is-atem-demo");
      tray.innerHTML = "";
    }
  }

  function closePileDrawer() {
    const drawer = root.querySelector("#duel-pile-drawer");
    if (drawer) {
      drawer.classList.add("hidden");
      drawer.innerHTML = "";
    }
  }

  function submitOcgPromptResponse(resp) {
    if (promptSyncTimer) {
      clearTimeout(promptSyncTimer);
      promptSyncTimer = null;
    }
    lastRenderedPrompt = null;
    pendingOcgSelect = null;
    closePromptTray();
    stepEventDelayMs = 0;
    engine.submitResponse(resp);
    renderAll();
    syncOcgPromptUi();
    maybeScheduleAi();
  }

  function locPillText(item, humanSide = 0) {
    const who = item.controller === humanSide ? "YOU" : "OPP";
    const seq = Number(item.sequence ?? 0);
    switch (item.location) {
      case OcgLocation.HAND: return `${who} • HAND`;
      case OcgLocation.MZONE:
        if (seq === 5) return `${who} • EMZ L`;
        if (seq === 6) return `${who} • EMZ R`;
        return `${who} • MON Z${seq + 1}`;
      case OcgLocation.SZONE: return seq === 5 ? `${who} • FIELD` : `${who} • S/T Z${seq + 1}`;
      case OcgLocation.FZONE: return `${who} • FIELD`;
      case OcgLocation.GRAVE: return `${who} • GY`;
      case OcgLocation.REMOVED: return `${who} • BANISHED`;
      case OcgLocation.DECK: return `${who} • DECK`;
      case OcgLocation.EXTRA: return `${who} • EXTRA`;
      case OcgLocation.OVERLAY: return `${who} • XYZ MAT`;
      default: return who;
    }
  }

  function to3DTargetEntry(item) {
    if (!item) return null;
    if (item.location === OcgLocation.MZONE && item.sequence < 7) {
      return { owner: item.controller, row: "monsters", zone: item.sequence };
    }
    if (item.location === OcgLocation.SZONE) {
      if (item.sequence === 5) return { owner: item.controller, row: "field", zone: "FIELD" };
      if (item.sequence < 5) return { owner: item.controller, row: "backrow", zone: item.sequence };
    }
    if (item.location === OcgLocation.FZONE) {
      return { owner: item.controller, row: "field", zone: "FIELD" };
    }
    return null;
  }

  const hideTrayButton = `<button id="btn-tray-collapse" class="blade-btn blade-dark btn-xs" title="View field">
    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>
    </svg>HIDE TRAY</button>`;

  function wireTrayCollapse(tray, expandText) {
    const collapseBtn = tray.querySelector("#btn-tray-collapse");
    const expandBtn = tray.querySelector("#btn-tray-expand");
    if (!collapseBtn || !expandBtn) return;
    expandBtn.textContent = expandText;
    collapseBtn.addEventListener("click", () => {
      sfx.click();
      tray.classList.add("is-collapsed");
      expandBtn.classList.remove("hidden");
    });
    expandBtn.addEventListener("click", () => {
      sfx.click();
      tray.classList.remove("is-collapsed");
      expandBtn.classList.add("hidden");
    });
  }

  function syncOcgPromptUi(allowImmediate = false) {
    if (destroyed) return;
    if (atemDemoActive) return;
    const p = engine.pendingPrompt;
    if (!p || isSpectate || atemTagged || p.player !== 0 || p.type === OcgMessageType.SELECT_IDLECMD || p.type === OcgMessageType.SELECT_BATTLECMD) {
      if (promptSyncTimer) {
        clearTimeout(promptSyncTimer);
        promptSyncTimer = null;
      }
      lastRenderedPrompt = null;
      pendingOcgSelect = null;
      closePromptTray();
      return;
    }
    const waitMs = allowImmediate ? 0 : remainingVisualMs();
    if (waitMs > 25) {
      if (lastRenderedPrompt !== p) closePromptTray();
      if (promptSyncTimer) clearTimeout(promptSyncTimer);
      promptSyncTimer = setTimeout(() => {
        promptSyncTimer = null;
        if (!destroyed) syncOcgPromptUi(true);
      }, waitMs + 20);
      return;
    }
    if (lastRenderedPrompt === p) return;
    lastRenderedPrompt = p;

    const tray = root.querySelector("#duel-prompt-tray");
    if (!tray) return;
    closePileDrawer();
    tray.classList.remove("hidden", "is-collapsed");

    switch (p.type) {
      case OcgMessageType.SELECT_CHAIN:
        renderOcgChainPrompt(tray, p);
        break;
      case OcgMessageType.SELECT_CARD:
      case OcgMessageType.SELECT_TRIBUTE:
      case OcgMessageType.SELECT_SUM:
        renderOcgCardListPrompt(tray, p);
        break;
      case OcgMessageType.SELECT_UNSELECT_CARD:
        renderOcgUnselectPrompt(tray, p);
        break;
      case OcgMessageType.SELECT_EFFECTYN:
      case OcgMessageType.SELECT_YESNO:
        renderOcgYesNoPrompt(tray, p);
        break;
      case OcgMessageType.SELECT_OPTION:
        renderOcgOptionPrompt(tray, p);
        break;
      case OcgMessageType.SELECT_POSITION:
        renderOcgPositionPrompt(tray, p);
        break;
      case OcgMessageType.SELECT_PLACE:
      case OcgMessageType.SELECT_DISFIELD:
        renderOcgPlacePrompt(tray, p);
        break;
      case OcgMessageType.SELECT_COUNTER:
        renderOcgCounterPrompt(tray, p);
        break;
      case OcgMessageType.SORT_CARD:
      case OcgMessageType.SORT_CHAIN:
        renderOcgSortPrompt(tray, p);
        break;
      case OcgMessageType.ANNOUNCE_RACE:
      case OcgMessageType.ANNOUNCE_ATTRIB:
      case OcgMessageType.ANNOUNCE_NUMBER:
      case OcgMessageType.ANNOUNCE_CARD:
        renderOcgAnnouncePrompt(tray, p);
        break;
      case OcgMessageType.ROCK_PAPER_SCISSORS:
        renderOcgRpsPrompt(tray, p);
        break;
      default:
        tray.innerHTML = `
          <div class="prompt-tray-bar">
            <div class="prompt-title-group"><span class="modal-tag">DUEL PROMPT</span><span class="prompt-trigger-text">Prompt #${p.type}</span></div>
          </div>`;
        break;
    }
    renderAll();
  }

  function buildActiveAttackBannerHtml() {
    const atk = engine.activeAttack;
    if (!atk || !atk.attackerCard) return "";
    const atkOwnerLabel = atk.attackerOwner === 0 ? "YOU" : "CPU";
    const tgtText = atk.isDirect
      ? "DIRECT ATTACK!"
      : (atk.defenderFaceDown ? "Face-down Monster" : `${atk.defenderCard?.name || "Monster"} (${engine.getStat(atk.defenderOwner, atk.defenderZone, "atk")} ATK)`);
    return `
      <div class="prompt-attack-banner" id="prompt-attack-banner" title="Click to inspect attacking monster">
        <img class="pab-art" src="${artCropUrl(atk.attackerCard)}" alt="" />
        <span class="pab-tag">⚔ ATTACKING</span>
        <strong class="pab-attacker">${escapeHtml(atkOwnerLabel)} • ${escapeHtml(atk.attackerCard.name)} (${atk.attackerAtk < 0 ? "?" : atk.attackerAtk} ATK)</strong>
        <span class="pab-arrow">→</span>
        <span class="pab-target">${escapeHtml(tgtText)}</span>
      </div>
    `;
  }

  function wireActiveAttackBanner(tray) {
    const el = tray.querySelector("#prompt-attack-banner");
    if (!el || !engine.activeAttack?.attackerCard) return;
    const inspectAtk = () => {
      const a = engine.activeAttack;
      if (!a?.attackerCard) return;
      const slot = engine.players[a.attackerOwner]?.monsters[a.attackerZone];
      inspectCard(a.attackerCard, slot, {
        atk: a.attackerAtk,
        def: engine.getStat(a.attackerOwner, a.attackerZone, "def"),
        equipInfo: getSlotEquipInfo(a.attackerOwner, "monsters", a.attackerZone),
      }, a.attackerOwner);
    };
    el.addEventListener("mouseenter", inspectAtk);
    el.addEventListener("click", inspectAtk);
  }

  function buildActiveCardBannerHtml() {
    const c = engine.lastActivatedCard;
    if (!c) return "";
    const shortDesc = c.desc ? `${c.desc.slice(0, 145)}${c.desc.length > 145 ? "..." : ""}` : "";
    return `
      <div class="prompt-source-banner" id="prompt-source-banner" title="Hover or click to inspect full card">
        <img class="psb-art" src="${artCropUrl(c)}" alt="" />
        <div class="psb-meta">
          <strong class="psb-name">${escapeHtml(c.name)}</strong>
          ${shortDesc ? `<span class="psb-desc">${escapeHtml(shortDesc)}</span>` : ""}
        </div>
      </div>
    `;
  }

  function wireActiveCardBanner(tray) {
    const el = tray.querySelector("#prompt-source-banner");
    const c = engine.lastActivatedCard;
    if (!el || !c) return;
    const inspectSrc = () => inspectCard(c);
    el.addEventListener("mouseenter", inspectSrc);
    el.addEventListener("click", inspectSrc);
  }

  function renderOcgChainPrompt(tray, p) {
    const selects = p.selects || [];
    if (selects[0]) inspectCard(engine.runtime.toWctCard(selects[0].code), null, null, selects[0].controller ?? 0);
    tray.innerHTML = `
      ${buildActiveAttackBannerHtml()}
      <div class="prompt-tray-bar">
        <div class="prompt-title-group">
          <span class="modal-tag">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7 0l4-4a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-4 4a5 5 0 0 0 7 7l2-2"/></svg>
            CHAIN RESPONSE${selects.length > 1 ? ` (${selects.length})` : ""}
          </span>
          <span class="prompt-trigger-text">${p.forced ? "Mandatory Chain Effect!" : "Activate Trap, Quick-Play Spell, or Effect?"}</span>
        </div>
        <div class="prompt-bar-actions">
          ${hideTrayButton}
          ${p.forced ? "" : `<button id="btn-chain-pass" class="blade-btn blade-dark btn-xs">PASS</button>`}
        </div>
      </div>
      <div class="prompt-tray-body"><div class="prompt-cards-strip" id="chain-candidates"></div></div>
      <button id="btn-tray-expand" class="blade-btn blade-gold btn-xs tray-restore-pill hidden"></button>
    `;
    wireActiveAttackBanner(tray);
    wireTrayCollapse(tray, `SHOW CHAIN PROMPT (${selects.length})`);

    const list = tray.querySelector("#chain-candidates");
    selects.forEach((cand, idx) => {
      const card = engine.runtime.toWctCard(cand.code);
      const wrap = document.createElement("div");
      wrap.className = "prompt-card-slot";
      const srcPill = document.createElement("div");
      srcPill.className = `target-owner-pill ${cand.controller === 0 ? "is-own" : "is-opp"}`;
      srcPill.textContent = locPillText(cand, 0).replace("S/T Z", "S/T ZONE ");
      wrap.appendChild(srcPill);
      wrap.appendChild(createHdCard(card, {
        size: "grid",
        tilt: true,
        skin: resolveCardSkin(card, { profile: ctx.profile, deck: playerDeck, side: cand.controller ?? 0 }),
        onInspect: (c) => inspectCard(c, null, null, cand.controller ?? 0),
      }));
      const rawDesc = engine.runtime.resolveDesc(cand.description, card.name);
      const descText = rawDesc && rawDesc !== "Activate Effect" ? rawDesc : card.desc;
      if (descText) {
        const cap = document.createElement("div");
        cap.className = "prompt-effect-caption";
        const excerpt = document.createElement("span");
        excerpt.textContent = descText;
        cap.appendChild(excerpt);
        cap.title = descText;
        wrap.appendChild(cap);
      }
      const btn = document.createElement("button");
      btn.className = "blade-btn blade-gold btn-xs";
      btn.textContent = "ACTIVATE";
      wrap.addEventListener("click", event => {
        if (!event.target.closest(".ygo-scan-card, button, .target-owner-pill")) return;
        sfx.click();
        engine.lastActivatedCard = card;
        submitOcgPromptResponse({ type: OcgResponseType.SELECT_CHAIN, index: idx });
      });
      wrap.appendChild(btn);
      list.appendChild(wrap);
    });

    tray.querySelector("#btn-chain-pass")?.addEventListener("click", () => {
      sfx.click();
      submitOcgPromptResponse({ type: OcgResponseType.SELECT_CHAIN, index: null });
    });
  }

  function createPickSlot(c, selected, required = false) {
    const hidden = Boolean((c.position & OcgPosition.FACEDOWN) && c.controller === 1);
    const card = engine.runtime.toWctCard(c.code);
    const wrap = document.createElement("button");
    wrap.type = "button";
    wrap.className = "prompt-card-slot pick-slot";
    wrap.classList.toggle("selected", selected);
    wrap.setAttribute("aria-pressed", String(selected));
    wrap.disabled = required;
    const pill = document.createElement("span");
    pill.className = `target-owner-pill ${c.controller === 0 ? "is-own" : "is-opp"}`;
    pill.textContent = locPillText(c, 0);
    wrap.append(pill, createHdCard(card, {
      size: "grid", faceDown: hidden, tilt: !hidden,
      onInspect: cd => { if (!hidden) inspectCard(cd, null, null, c.controller ?? 0); },
    }));
    if (required) {
      const label = document.createElement("span");
      label.className = "pick-required";
      label.textContent = "REQUIRED";
      wrap.append(label);
    }
    return wrap;
  }

  function renderOcgCardListPrompt(tray, p) {
    const isTribute = p.type === OcgMessageType.SELECT_TRIBUTE;
    const isSum = p.type === OcgMessageType.SELECT_SUM;
    const must = isSum ? (p.selects_must || []) : [];
    const items = isSum ? [...must, ...(p.selects || [])] : (p.selects || []);
    const sumMinOpt = Math.max(0, p.min ?? 0);
    const sumMaxOpt = (p.max && p.max > 0) ? p.max : (p.selects || []).length;
    const min = isSum ? must.length + sumMinOpt : Math.max(0, p.min ?? 1);
    const max = isSum ? must.length + Math.max(sumMinOpt, sumMaxOpt) : Math.max(min, p.max ?? min);
    const canCancel = Boolean(p.can_cancel);
    const canBackOut = canCancel || engine.canRollbackHumanAction();
    const selected = new Set(must.map((_, i) => i));

    const firstVisible = items.find((c) => !((c.position & OcgPosition.FACEDOWN) !== 0 && c.controller === 1));
    if (firstVisible) inspectCard(engine.runtime.toWctCard(firstVisible.code), null, null, firstVisible.controller ?? 0);

    const tag = isTribute ? "TRIBUTE" : (isSum ? `SUM (${p.amount})` : `SELECT CARDS (${items.length})`);
    const rawHint = engine.lastHintMsg || (isTribute ? "Select Monster(s) to Tribute" : (isSum ? `Select materials totaling ${p.amount}` : "Select target / card(s)"));
    const actName = engine.lastActivatedCard?.name;
    const hint = engine.activeAttack && actName && !rawHint.includes(actName) ? `${actName} — ${rawHint}` : rawHint;

    tray.innerHTML = `
      ${buildActiveAttackBannerHtml()}
      ${!engine.activeAttack ? buildActiveCardBannerHtml() : ""}
      <div class="prompt-tray-bar">
        <div class="prompt-title-group">
          <span class="modal-tag">${escapeHtml(tag)}</span>
          <span class="prompt-trigger-text">${escapeHtml(hint)}</span>
        </div>
        <div class="prompt-bar-actions">
          ${hideTrayButton}
          <button id="btn-list-confirm" class="blade-btn blade-gold btn-xs" disabled>CONFIRM</button>
          ${canBackOut ? `<button id="btn-list-cancel" class="blade-btn blade-dark btn-xs">CANCEL</button>` : ""}
        </div>
      </div>
      <div class="prompt-tray-body"><div class="prompt-cards-strip" id="select-candidates"></div></div>
      <button id="btn-tray-expand" class="blade-btn blade-gold btn-xs tray-restore-pill hidden"></button>
    `;
    wireActiveAttackBanner(tray);
    wireActiveCardBanner(tray);
    wireTrayCollapse(tray, `SHOW SELECTION (${items.length})`);

    const evaluateSelectSum = (idxs) => {
      const optCount = idxs.length - must.length;
      const baseSum = idxs.reduce((acc, i) => acc + ((items[i]?.amount ?? 0) & 0xffff), 0);
      if (optCount < sumMinOpt || optCount > sumMaxOpt) {
        return { valid: false, displaySum: baseSum };
      }
      let states = new Map([[0, Infinity]]);
      for (const i of idxs) {
        const raw = items[i]?.amount ?? 0;
        const a1 = raw & 0xffff;
        const a2 = (raw >>> 16) & 0xffff;
        const vals = a2 > 0 && a2 !== a1 ? [a1, a2] : [a1];
        const isOpt = i >= must.length;
        const next = new Map();
        for (const [s, minVal] of states) {
          for (const v of vals) {
            const ns = s + v;
            const nMin = isOpt ? Math.min(minVal, v) : minVal;
            const prev = next.get(ns);
            if (prev === undefined || nMin > prev) next.set(ns, nMin);
          }
        }
        states = next;
      }
      if (p.select_max === 0) {
        const valid = states.has(p.amount);
        return { valid, displaySum: valid ? p.amount : baseSum };
      }
      let bestSum = null;
      for (const [s, minVal] of states) {
        if (s >= p.amount && (optCount === 0 || s - minVal < p.amount)) {
          if (bestSum === null || s < bestSum) bestSum = s;
        }
      }
      return {
        valid: bestSum !== null,
        displaySum: bestSum !== null ? bestSum : baseSum,
      };
    };

    const checkValid = () => {
      const idxs = [...selected];
      if (isTribute) {
        const sumRel = idxs.reduce((acc, i) => acc + Math.max(1, items[i]?.release_param || 1), 0);
        return sumRel >= (p.min ?? 1) && idxs.length <= (p.max ?? items.length);
      }
      if (isSum) {
        return evaluateSelectSum(idxs).valid;
      }
      return idxs.length >= min && idxs.length <= max;
    };

    const submitPicked = () => {
      const respType = isTribute ? OcgResponseType.SELECT_TRIBUTE : (isSum ? OcgResponseType.SELECT_SUM : OcgResponseType.SELECT_CARD);
      submitOcgPromptResponse({ type: respType, indicies: [...selected] });
    };

    const confirmBtn = tray.querySelector("#btn-list-confirm");
    const slotEls = [];
    const refreshSelectionUi = () => {
      slotEls.forEach((el, idx) => {
        if (!el) return;
        el.classList.toggle("selected", selected.has(idx));
        el.setAttribute("aria-pressed", String(selected.has(idx)));
      });
      if (isSum) {
        const { valid, displaySum } = evaluateSelectSum([...selected]);
        confirmBtn.disabled = !valid;
        confirmBtn.textContent = `CONFIRM (${displaySum}/${p.amount}${p.select_max ? "+" : ""})`;
      } else {
        const valid = checkValid();
        confirmBtn.disabled = !valid;
        confirmBtn.textContent = `CONFIRM (${selected.size}/${min === max ? max : `${min}..${max}`})`;
      }
    };

    const toggleIndex = (idx) => {
      if (isSum && idx < must.length) return;
      if (!isTribute && !isSum && min === 1 && max === 1 && !canCancel) {
        selected.clear();
        selected.add(idx);
        submitPicked();
        return;
      }
      if (selected.has(idx)) {
        selected.delete(idx);
      } else {
        if (!isTribute && !isSum && selected.size >= max) {
          const first = selected.values().next().value;
          selected.delete(first);
        }
        selected.add(idx);
      }
      refreshSelectionUi();
    };

    const list = tray.querySelector("#select-candidates");
    const targetZones = [];
    items.forEach((c, idx) => {
      const wrap = createPickSlot(c, selected.has(idx), isSum && idx < must.length);
      wrap.addEventListener("click", () => {
        sfx.click();
        toggleIndex(idx);
      });
      list.appendChild(wrap);
      slotEls[idx] = wrap;

      const z3d = to3DTargetEntry(c);
      if (z3d) targetZones.push({ ...z3d, _idx: idx });
    });

    pendingOcgSelect = {
      prompt: p,
      targetZones,
      previewPick: idx => {
        selected.add(idx);
        refreshSelectionUi();
      },
      onZonePick: (info) => {
        const hit = targetZones.find((t) => t.owner === info.side && t.row === info.row && t.zone === info.zone);
        if (!hit) return false;
        sfx.click();
        toggleIndex(hit._idx);
        return true;
      },
    };

    confirmBtn.addEventListener("click", () => {
      if (!checkValid()) return;
      sfx.click();
      submitPicked();
    });
    tray.querySelector("#btn-list-cancel")?.addEventListener("click", () => {
      tryCancelCurrentPrompt();
    });
    refreshSelectionUi();
  }

  function renderOcgUnselectPrompt(tray, p) {
    const sel = p.select_cards || [];
    const unsel = p.unselect_cards || [];
    const all = [...sel, ...unsel];
    const firstVisible = all.find((c) => !((c.position & OcgPosition.FACEDOWN) !== 0 && c.controller === 1));
    if (firstVisible) inspectCard(engine.runtime.toWctCard(firstVisible.code), null, null, firstVisible.controller ?? 0);

    const rawHint = engine.lastHintMsg || "Click card to select/unselect";
    tray.innerHTML = `
      ${buildActiveCardBannerHtml()}
      <div class="prompt-tray-bar">
        <div class="prompt-title-group">
          <span class="modal-tag">SELECT CARDS (${all.length})</span>
          <span class="prompt-trigger-text">${escapeHtml(rawHint)}</span>
        </div>
        <div class="prompt-bar-actions">
          ${hideTrayButton}
          ${p.can_finish ? `<button id="btn-unsel-finish" class="blade-btn blade-gold btn-xs">FINISH</button>` : ""}
          ${(p.can_cancel || engine.canRollbackHumanAction()) ? `<button id="btn-unsel-cancel" class="blade-btn blade-dark btn-xs">CANCEL</button>` : ""}
        </div>
      </div>
      <div class="prompt-tray-body"><div class="prompt-cards-strip" id="unsel-candidates"></div></div>
      <button id="btn-tray-expand" class="blade-btn blade-gold btn-xs tray-restore-pill hidden"></button>
    `;
    wireActiveCardBanner(tray);
    wireTrayCollapse(tray, `SHOW SELECTION (${all.length})`);

    const list = tray.querySelector("#unsel-candidates");
    const targetZones = [];
    all.forEach((c, idx) => {
      const isSelected = idx >= sel.length;
      const wrap = createPickSlot(c, isSelected);
      wrap.addEventListener("click", () => {
        sfx.click();
        submitOcgPromptResponse({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: idx });
      });
      list.appendChild(wrap);
      const z3d = to3DTargetEntry(c);
      if (z3d) targetZones.push({ ...z3d, _idx: idx });
    });

    pendingOcgSelect = {
      prompt: p,
      targetZones,
      onZonePick: (info) => {
        const hit = targetZones.find((t) => t.owner === info.side && t.row === info.row && t.zone === info.zone);
        if (!hit) return false;
        sfx.click();
        submitOcgPromptResponse({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: hit._idx });
        return true;
      },
    };

    tray.querySelector("#btn-unsel-finish")?.addEventListener("click", () => {
      sfx.click();
      submitOcgPromptResponse({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: null });
    });
    tray.querySelector("#btn-unsel-cancel")?.addEventListener("click", () => {
      tryCancelCurrentPrompt();
    });
  }

  function renderOcgYesNoPrompt(tray, p) {
    const isEffectYn = p.type === OcgMessageType.SELECT_EFFECTYN;
    const card = (isEffectYn && p.code ? engine.runtime.toWctCard(p.code) : null)
      || engine.runtime.resolveDescCard(p.description)
      || engine.lastActivatedCard;
    if (card) inspectCard(card);
    const descNum = Number(p.description ?? 0n);
    const msg = engine.runtime.resolveDesc(p.description, card?.name || "") || (isEffectYn ? `Activate ${card?.name || "this card"}'s effect?` : "Confirm?");
    const tag = descNum === 30 ? "BATTLE REPLAY" : (isEffectYn ? "TRIGGER EFFECT" : "CONFIRM");
    const respType = isEffectYn ? OcgResponseType.SELECT_EFFECTYN : OcgResponseType.SELECT_YESNO;

    tray.innerHTML = `
      ${buildActiveAttackBannerHtml()}
      <div class="prompt-tray-bar">
        <div class="prompt-title-group">
          <span class="modal-tag">${isEffectYn ? '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M14 2 4 14h7l-1 8 10-13h-7z"/></svg>' : ""}${tag}</span>
          ${card ? `<span class="prompt-trigger-text">${escapeHtml(card.name)}</span>` : ""}
        </div>
        <div class="prompt-bar-actions">
          ${hideTrayButton}
        </div>
      </div>
      <div class="prompt-tray-body">
        <div class="prompt-option-layout">
          ${card ? `<div class="prompt-card-slot" id="yn-card-slot"></div>` : ""}
          <div class="prompt-option-col">
            <div class="prompt-effect-summary">
              <div class="prompt-effect-name">${escapeHtml(msg)}</div>
              ${card?.desc ? `<div class="prompt-effect-text">${escapeHtml(card.desc)}</div>` : ""}
            </div>
            <div style="display:flex;gap:10px;align-items:center;">
              <button id="btn-ocg-yes" class="blade-btn blade-gold">${isEffectYn ? "YES • ACTIVATE" : "YES"}</button>
              <button id="btn-ocg-no" class="blade-btn blade-dark">NO</button>
            </div>
          </div>
        </div>
      </div>
      <button id="btn-tray-expand" class="blade-btn blade-gold btn-xs tray-restore-pill hidden"></button>
    `;
    const slotHost = tray.querySelector("#yn-card-slot");
    if (slotHost && card) {
      slotHost.appendChild(createHdCard(card, { size: "grid", tilt: true, onInspect: (c) => inspectCard(c) }));
    }
    wireActiveAttackBanner(tray);
    wireTrayCollapse(tray, `SHOW ${tag}`);
    tray.querySelector("#btn-ocg-yes").addEventListener("click", () => {
      sfx.click();
      if (card) engine.lastActivatedCard = card;
      submitOcgPromptResponse({ type: respType, yes: true });
    });
    tray.querySelector("#btn-ocg-no").addEventListener("click", () => {
      sfx.click();
      submitOcgPromptResponse({ type: respType, yes: false });
    });
  }

  function renderOcgOptionPrompt(tray, p) {
    let srcCard = null;
    for (const opt of p.options || []) {
      srcCard = engine.runtime.resolveDescCard(opt);
      if (srcCard) break;
    }
    if (!srcCard) srcCard = engine.lastActivatedCard;
    if (srcCard) inspectCard(srcCard);

    tray.innerHTML = `
      <div class="prompt-tray-bar">
        <div class="prompt-title-group">
          <span class="modal-tag">CHOOSE EFFECT</span>
          <span class="prompt-trigger-text">${escapeHtml(srcCard?.name || engine.lastHintMsg || "Select one effect option")}</span>
        </div>
        <div class="prompt-bar-actions">
          ${hideTrayButton}
          ${engine.canRollbackHumanAction() ? `<button id="btn-prompt-cancel" class="blade-btn blade-dark btn-xs">CANCEL</button>` : ""}
        </div>
      </div>
      <div class="prompt-tray-body">
        <div class="prompt-option-layout">
          ${srcCard ? `<div class="prompt-card-slot" id="opt-card-slot"></div>` : ""}
          <div class="prompt-option-col">
            ${srcCard?.desc ? `<div class="prompt-effect-summary"><div class="prompt-effect-text">${escapeHtml(srcCard.desc)}</div></div>` : ""}
            <div class="prompt-option-list" id="option-choices"></div>
          </div>
        </div>
      </div>
      <button id="btn-tray-expand" class="blade-btn blade-gold btn-xs tray-restore-pill hidden"></button>
    `;
    wireTrayCollapse(tray, "SHOW EFFECT OPTIONS");
    tray.querySelector("#btn-prompt-cancel")?.addEventListener("click", () => tryCancelCurrentPrompt());

    const slotHost = tray.querySelector("#opt-card-slot");
    if (slotHost && srcCard) {
      slotHost.appendChild(createHdCard(srcCard, { size: "grid", tilt: true, onInspect: (c) => inspectCard(c) }));
    }

    const list = tray.querySelector("#option-choices");
    (p.options || []).forEach((opt, idx) => {
      const optCard = engine.runtime.resolveDescCard(opt) || srcCard;
      const resolved = engine.runtime.resolveDesc(opt, optCard?.name || "");
      const label = (resolved && resolved !== "Activate Effect") ? resolved : `Effect ${idx + 1}${optCard?.name ? ` (${optCard.name})` : ""}`;
      const btn = document.createElement("button");
      btn.className = `${idx === 0 ? "blade-btn blade-gold" : "blade-btn blade-dark"} prompt-option-btn`;
      const normLbl = label.trim().toLowerCase();
      const coinIcon =
        normLbl === "heads" || normLbl === "head"
          ? `<img class="coin-opt-icon" src="/assets/coin_heads.png" alt="Heads" />`
          : normLbl === "tails" || normLbl === "tail"
            ? `<img class="coin-opt-icon" src="/assets/coin_tails.png" alt="Tails" />`
            : "";
      btn.innerHTML = `${coinIcon}<span class="opt-num">${idx + 1}.</span> <span class="opt-desc">${escapeHtml(label)}</span>`;
      btn.addEventListener("click", () => {
        sfx.click();
        submitOcgPromptResponse({ type: OcgResponseType.SELECT_OPTION, index: idx });
      });
      list.appendChild(btn);
    });
  }

  function renderOcgPositionPrompt(tray, p) {
    const card = engine.runtime.toWctCard(p.code);
    if (card) inspectCard(card);
    const choices = [
      { flag: OcgPosition.FACEUP_ATTACK, label: "FACE-UP ATTACK" },
      { flag: OcgPosition.FACEUP_DEFENSE, label: "FACE-UP DEFENSE" },
      { flag: OcgPosition.FACEDOWN_DEFENSE, label: "FACE-DOWN DEFENSE" },
      { flag: OcgPosition.FACEDOWN_ATTACK, label: "FACE-DOWN ATTACK" },
    ].filter((c) => (p.positions & c.flag) !== 0);

    tray.innerHTML = `
      <div class="prompt-tray-bar">
        <div class="prompt-title-group">
          <span class="modal-tag">BATTLE POSITION</span>
          <span class="prompt-trigger-text">Choose position for ${escapeHtml(card?.name || "Monster")}</span>
        </div>
        <div class="prompt-bar-actions">
          ${engine.canRollbackHumanAction() ? `<button id="btn-prompt-cancel" class="blade-btn blade-dark btn-xs">CANCEL</button>` : ""}
        </div>
      </div>
      <div class="prompt-tray-body">
        <div class="prompt-cards-strip" id="pos-choices" style="gap:12px;align-items:center;"></div>
      </div>
    `;
    tray.querySelector("#btn-prompt-cancel")?.addEventListener("click", () => tryCancelCurrentPrompt());
    const list = tray.querySelector("#pos-choices");
    choices.forEach((ch, idx) => {
      const btn = document.createElement("button");
      btn.className = idx === 0 ? "blade-btn blade-gold" : "blade-btn blade-dark";
      btn.textContent = ch.label;
      btn.addEventListener("click", () => {
        sfx.click();
        submitOcgPromptResponse({ type: OcgResponseType.SELECT_POSITION, position: ch.flag });
      });
      list.appendChild(btn);
    });
  }

  function renderOcgPlacePrompt(tray, p) {
    const isDis = p.type === OcgMessageType.SELECT_DISFIELD;
    const count = Math.max(1, p.count || 1);
    const places = parseFieldPlaceMask(p.field_mask, p.player);
    const picked = [];

    const toZ3d = (pl) => ({
      owner: pl.player,
      row: pl.location === OcgLocation.MZONE ? "monsters" : (pl.sequence === 5 ? "field" : "backrow"),
      zone: (pl.location !== OcgLocation.MZONE && pl.sequence === 5) ? "FIELD" : pl.sequence,
      _pl: pl,
    });
    const targetZones = places.map(toZ3d);

    tray.innerHTML = `
      <div class="prompt-tray-bar">
        <div class="prompt-title-group">
          <span class="modal-tag">${isDis ? "SELECT ZONE" : "PLACE CARD"}</span>
          <span class="prompt-trigger-text">Click highlighted 3D Zone or button below (${count} needed)</span>
        </div>
        <div class="prompt-bar-actions">
          ${hideTrayButton}
          ${engine.canRollbackHumanAction() ? `<button id="btn-prompt-cancel" class="blade-btn blade-dark btn-xs">CANCEL</button>` : ""}
        </div>
      </div>
      <div class="prompt-tray-body">
        <div class="prompt-cards-strip" id="place-choices" style="gap:8px;flex-wrap:wrap;"></div>
      </div>
      <button id="btn-tray-expand" class="blade-btn blade-gold btn-xs tray-restore-pill hidden"></button>
    `;
    wireTrayCollapse(tray, `SHOW ZONES (${places.length})`);
    tray.querySelector("#btn-prompt-cancel")?.addEventListener("click", () => tryCancelCurrentPrompt());

    const pickPlace = (pl) => {
      picked.push(pl);
      if (picked.length >= count) {
        submitOcgPromptResponse({
          type: isDis ? OcgResponseType.SELECT_DISFIELD : OcgResponseType.SELECT_PLACE,
          places: picked,
        });
      }
    };

    const list = tray.querySelector("#place-choices");
    places.forEach((pl) => {
      const btn = document.createElement("button");
      btn.className = "blade-btn blade-gold btn-xs";
      btn.textContent = locPillText({ controller: pl.player, location: pl.location, sequence: pl.sequence }, 0);
      btn.addEventListener("click", () => {
        sfx.click();
        btn.disabled = true;
        pickPlace(pl);
      });
      list.appendChild(btn);
    });

    pendingOcgSelect = {
      prompt: p,
      targetZones,
      onZonePick: (info) => {
        const hit = targetZones.find((t) => t.owner === info.side && t.row === info.row && t.zone === info.zone);
        if (!hit) return false;
        sfx.click();
        pickPlace(hit._pl);
        return true;
      },
    };
  }

  function renderOcgCounterPrompt(tray, p) {
    const alloc = (p.cards || []).map(() => 0);
    const total = p.count || 0;
    tray.innerHTML = `
      <div class="prompt-tray-bar">
        <div class="prompt-title-group">
          <span class="modal-tag">SELECT COUNTERS</span>
          <span class="prompt-trigger-text">Remove ${total} counter(s) total</span>
        </div>
        <div class="prompt-bar-actions">
          <button id="btn-ctr-confirm" class="blade-btn blade-gold btn-xs" disabled>CONFIRM (0/${total})</button>
          ${engine.canRollbackHumanAction() ? `<button id="btn-prompt-cancel" class="blade-btn blade-dark btn-xs">CANCEL</button>` : ""}
        </div>
      </div>
      <div class="prompt-tray-body"><div class="prompt-cards-strip" id="ctr-candidates"></div></div>
    `;
    tray.querySelector("#btn-prompt-cancel")?.addEventListener("click", () => tryCancelCurrentPrompt());
    const btn = tray.querySelector("#btn-ctr-confirm");
    const list = tray.querySelector("#ctr-candidates");
    const refresh = () => {
      const cur = alloc.reduce((a, b) => a + b, 0);
      btn.textContent = `CONFIRM (${cur}/${total})`;
      btn.disabled = cur !== total;
    };
    (p.cards || []).forEach((c, i) => {
      const card = engine.runtime.toWctCard(c.code);
      const wrap = document.createElement("div");
      wrap.className = "prompt-card-slot";
      wrap.appendChild(createHdCard(card, { size: "grid", tilt: true }));
      const row = document.createElement("div");
      row.style.cssText = "display:flex;gap:6px;align-items:center;justify-content:center;";
      const minus = document.createElement("button");
      minus.className = "blade-btn blade-dark btn-xs";
      minus.textContent = "-";
      const lbl = document.createElement("span");
      lbl.textContent = `0/${c.count}`;
      const plus = document.createElement("button");
      plus.className = "blade-btn blade-gold btn-xs";
      plus.textContent = "+";
      minus.onclick = () => { if (alloc[i] > 0) { alloc[i]--; lbl.textContent = `${alloc[i]}/${c.count}`; refresh(); } };
      plus.onclick = () => { const cur = alloc.reduce((a, b) => a + b, 0); if (alloc[i] < c.count && cur < total) { alloc[i]++; lbl.textContent = `${alloc[i]}/${c.count}`; refresh(); } };
      row.append(minus, lbl, plus);
      wrap.appendChild(row);
      list.appendChild(wrap);
    });
    btn.onclick = () => {
      sfx.click();
      submitOcgPromptResponse({ type: OcgResponseType.SELECT_COUNTER, counters: alloc });
    };
  }

  function renderOcgSortPrompt(tray, p) {
    const cards = p.cards || [];
    const order = cards.map((_, i) => i);
    let swapIdx = null;
    let changed = false;

    const renderList = () => {
      const list = tray.querySelector("#sort-list");
      if (!list) return;
      list.innerHTML = "";
      order.forEach((origIdx, pos) => {
        const c = cards[origIdx];
        const cardObj = engine.runtime.toWctCard(c.code);
        const wrap = document.createElement("div");
        wrap.className = `prompt-card-slot sort-card-slot${swapIdx === pos ? " selected" : ""}`;
        const badge = document.createElement("div");
        badge.className = "sort-order-badge";
        badge.textContent = `#${pos + 1}`;
        wrap.appendChild(badge);
        wrap.appendChild(createHdCard(cardObj, {
          size: "grid",
          tilt: true,
          onInspect: (insp) => inspectCard(insp, null, null, c.controller ?? 0),
        }));
        wrap.onclick = () => {
          sfx.click();
          inspectCard(cardObj, null, null, c.controller ?? 0);
          if (cards.length <= 1) return;
          if (swapIdx === null) {
            swapIdx = pos;
          } else if (swapIdx === pos) {
            swapIdx = null;
          } else {
            const tmp = order[swapIdx];
            order[swapIdx] = order[pos];
            order[pos] = tmp;
            swapIdx = null;
            changed = true;
          }
          renderList();
        };
        list.appendChild(wrap);
      });
    };

    tray.innerHTML = `
      <div class="prompt-tray-bar">
        <div class="prompt-title-group">
          <span class="modal-tag">${p.type === OcgMessageType.SORT_CHAIN ? "CHAIN ORDER" : "SORT CARDS"}</span>
          <span class="prompt-trigger-text">${cards.length > 1 ? "Click 2 cards to swap order, then confirm" : "Confirm card resolution / deck order"}</span>
        </div>
        <div class="prompt-bar-actions">
          <button id="btn-sort-ok" class="blade-btn blade-gold btn-xs">CONFIRM ORDER</button>
        </div>
      </div>
      <div class="prompt-tray-body"><div class="prompt-cards-strip" id="sort-list"></div></div>
    `;
    renderList();
    tray.querySelector("#btn-sort-ok").onclick = () => {
      sfx.click();
      submitOcgPromptResponse({
        type: OcgResponseType.SORT_CARD,
        order: changed ? order : (p.type === OcgMessageType.SORT_CHAIN ? null : order),
      });
    };
  }

  function renderOcgRpsPrompt(tray, p) {
    tray.innerHTML = `
      <div class="prompt-tray-bar">
        <div class="prompt-title-group">
          <span class="modal-tag">ROCK • PAPER • SCISSORS</span>
          <span class="prompt-trigger-text">${escapeHtml(engine.lastActivatedCard?.name ? `${engine.lastActivatedCard.name} — choose your hand` : "Choose your hand")}</span>
        </div>
        <div class="prompt-bar-actions"></div>
      </div>
      <div class="prompt-tray-body">
        <div class="prompt-cards-strip rps-choice-row" id="rps-choices"></div>
      </div>
    `;
    const list = tray.querySelector("#rps-choices");
    [
      { value: 2, label: "ROCK" },
      { value: 3, label: "PAPER" },
      { value: 1, label: "SCISSORS" },
    ].forEach((ch) => {
      const btn = document.createElement("button");
      btn.className = "blade-btn blade-gold rps-choice-btn";
      btn.textContent = ch.label;
      btn.addEventListener("click", () => {
        sfx.click();
        submitOcgPromptResponse({ type: OcgResponseType.ROCK_PAPER_SCISSORS, value: ch.value });
      });
      list.appendChild(btn);
    });
  }

  function renderOcgAnnouncePrompt(tray, p) {
    if (p.type === OcgMessageType.ANNOUNCE_CARD) {
      tray.innerHTML = `
        <div class="prompt-tray-bar">
          <div class="prompt-title-group">
            <span class="modal-tag">DECLARE CARD NAME</span>
            <input id="ann-card-q" class="game-input" placeholder="Search card name..." style="width:240px;padding:4px 8px;" />
          </div>
          <div class="prompt-bar-actions">
            ${engine.canRollbackHumanAction() ? `<button id="btn-prompt-cancel" class="blade-btn blade-dark btn-xs">CANCEL</button>` : ""}
          </div>
        </div>
        <div class="prompt-tray-body"><div class="prompt-cards-strip" id="ann-card-list" style="gap:8px;flex-wrap:wrap;"></div></div>
      `;
      tray.querySelector("#btn-prompt-cancel")?.addEventListener("click", () => tryCancelCurrentPrompt());
      const input = tray.querySelector("#ann-card-q");
      const list = tray.querySelector("#ann-card-list");
      const renderSearch = () => {
        const q = (input.value || "").toLowerCase().trim();
        list.innerHTML = "";
        const hasFilter = Array.isArray(p.opcodes) && p.opcodes.length > 0;
        const matches = ctx.cards.filter((c) => {
          if (q && !c.name.toLowerCase().includes(q)) return false;
          if (hasFilter) {
            const code = engine.runtime.resolveCode(c);
            const data = engine.runtime.getOcgCardData(code);
            if (!cardMatchesAnnounceOpcodes(data, p.opcodes)) return false;
          }
          return true;
        }).slice(0, 12);
        matches.forEach((c) => {
          const btn = document.createElement("button");
          btn.className = "blade-btn blade-dark btn-xs";
          btn.textContent = c.name;
          btn.onclick = () => {
            sfx.click();
            const code = engine.runtime.resolveCode(c);
            submitOcgPromptResponse({ type: OcgResponseType.ANNOUNCE_CARD, card: code });
          };
          list.appendChild(btn);
        });
      };
      input.oninput = renderSearch;
      renderSearch();
      return;
    }

    if (p.type === OcgMessageType.ANNOUNCE_NUMBER) {
      tray.innerHTML = `
        <div class="prompt-tray-bar">
          <div class="prompt-title-group"><span class="modal-tag">DECLARE NUMBER</span></div>
          <div class="prompt-bar-actions">
            ${engine.canRollbackHumanAction() ? `<button id="btn-prompt-cancel" class="blade-btn blade-dark btn-xs">CANCEL</button>` : ""}
          </div>
        </div>
        <div class="prompt-tray-body"><div class="prompt-cards-strip" id="ann-num-list" style="gap:10px;"></div></div>
      `;
      tray.querySelector("#btn-prompt-cancel")?.addEventListener("click", () => tryCancelCurrentPrompt());
      const list = tray.querySelector("#ann-num-list");
      (p.options || []).forEach((val, idx) => {
        const btn = document.createElement("button");
        btn.className = "blade-btn blade-gold";
        btn.textContent = String(val);
        btn.onclick = () => {
          sfx.click();
          submitOcgPromptResponse({ type: OcgResponseType.ANNOUNCE_NUMBER, value: idx });
        };
        list.appendChild(btn);
      });
      return;
    }

    const isRace = p.type === OcgMessageType.ANNOUNCE_RACE;
    const count = Math.max(1, p.count || 1);
    const chosen = new Set();
    const entries = isRace
      ? Object.entries(OcgRace).filter(([, v]) => typeof v === "bigint" && v > 0n && (BigInt(p.available) & v) !== 0n)
      : Object.entries(OcgAttribute).filter(([, v]) => typeof v === "number" && v > 0 && (Number(p.available) & v) !== 0);

    tray.innerHTML = `
      <div class="prompt-tray-bar">
        <div class="prompt-title-group">
          <span class="modal-tag">${isRace ? "DECLARE TYPE" : "DECLARE ATTRIBUTE"}</span>
          <span class="prompt-trigger-text">Select ${count}</span>
        </div>
        <div class="prompt-bar-actions">
          ${engine.canRollbackHumanAction() ? `<button id="btn-prompt-cancel" class="blade-btn blade-dark btn-xs">CANCEL</button>` : ""}
        </div>
      </div>
      <div class="prompt-tray-body"><div class="prompt-cards-strip" id="ann-flag-list" style="gap:8px;flex-wrap:wrap;"></div></div>
    `;
    tray.querySelector("#btn-prompt-cancel")?.addEventListener("click", () => tryCancelCurrentPrompt());
    const list = tray.querySelector("#ann-flag-list");
    entries.forEach(([name, flag]) => {
      const btn = document.createElement("button");
      btn.className = "blade-btn blade-dark btn-xs";
      btn.textContent = name.replace(/_/g, " ");
      btn.onclick = () => {
        sfx.click();
        chosen.add(flag);
        btn.className = "blade-btn blade-gold btn-xs";
        if (chosen.size >= count) {
          submitOcgPromptResponse(
            isRace
              ? { type: OcgResponseType.ANNOUNCE_RACE, races: [...chosen] }
              : { type: OcgResponseType.ANNOUNCE_ATTRIB, attributes: [...chosen] }
          );
        }
      };
      list.appendChild(btn);
    });
  }

  function openPileModal(title, cardList, specialActions = [], opts = {}) {
    const drawer = root.querySelector("#duel-pile-drawer");
    if (!drawer) return;

    const hideFaceDown = Boolean(opts.hideFaceDown);
    const pileSide = opts.side ?? 0;
    let filter = "ALL";
    const newest = [...cardList].reverse().find((c) => !(hideFaceDown && c._banishedFaceDown));
    if (newest) inspectCard(newest, null, null, pileSide);

    drawer.classList.remove("hidden");
    drawer.innerHTML = `
      <div class="pile-drawer-head">
        <div>
          <div class="modal-tag">CARD LIST</div>
          <h3>${escapeHtml(title)} (${cardList.length})</h3>
        </div>
        <button id="btn-close-pile" class="blade-btn blade-dark btn-xs">CLOSE</button>
      </div>
      <div class="game-tab-strip pile-filter-tabs">
        <button class="gtab gtab-sm active" data-pfilter="ALL">ALL</button>
        <button class="gtab gtab-sm" data-pfilter="MON">MON</button>
        <button class="gtab gtab-sm" data-pfilter="ST">S/T</button>
      </div>
      <div class="pile-drawer-grid" id="pile-cards"></div>
    `;

    const renderList = () => {
      const list = drawer.querySelector("#pile-cards");
      list.innerHTML = "";
      // Show newest on top (like Master Duel / WCT 2006)
      const items = [...cardList].reverse().filter((c) => {
        const isHidden = Boolean(hideFaceDown && c._banishedFaceDown);
        if (filter === "MON") return !isHidden && c.atk !== null && c.atk !== undefined;
        if (filter === "ST") return !isHidden && (c.atk === null || c.atk === undefined);
        return true;
      });
      if (!items.length) {
        list.innerHTML = `<p class="pile-empty-msg">No cards in this view.</p>`;
        return;
      }
      items.forEach((c) => {
        const isHidden = Boolean(hideFaceDown && c._banishedFaceDown);
        const hd = createHdCard(c, {
          size: "grid",
          faceDown: isHidden,
          tilt: !isHidden,
          skin: isHidden ? null : resolveCardSkin(c, { profile: ctx.profile, deck: playerDeck, side: pileSide }),
          badge: (!isHidden && c._banishedFaceDown) ? "FACE-DOWN" : "",
          onInspect: isHidden ? null : (card) => inspectCard(card, null, null, pileSide),
        });
        if (!isHidden) {
          hd.addEventListener("click", () => {
            sfx.click();
            inspectCard(c, null, null, pileSide);
          });
        }
        const act = isHidden ? null : specialActions.find((a) => a.card?.id === c.id || a.card?.name === c.name);
        if (act) {
          const wrap = document.createElement("div");
          wrap.style.cssText = "display:flex;flex-direction:column;gap:4px;align-items:center;";
          wrap.appendChild(hd);
          const actBtn = document.createElement("button");
          actBtn.className = "blade-btn blade-gold btn-xs";
          actBtn.textContent = act.label.length > 16 ? "ACTIVATE" : act.label;
          actBtn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            sfx.click();
            closePileDrawer();
            act.run();
            stepAfterPlayerAction();
          });
          wrap.appendChild(actBtn);
          list.appendChild(wrap);
        } else {
          list.appendChild(hd);
        }
      });
    };

    drawer.querySelectorAll("[data-pfilter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        sfx.click();
        drawer.querySelectorAll("[data-pfilter]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        filter = btn.dataset.pfilter;
        renderList();
      });
    });

    drawer.querySelector("#btn-close-pile").addEventListener("click", () => {
      sfx.click();
      closePileDrawer();
    });

    renderList();
  }

  async function handleGameOver(winnerSide, reason) {
    if (aiTimer) clearTimeout(aiTimer);
    const waitMs = Math.max(0, Math.max(lethalHoldUntil, visualBusyUntil) - performance.now());
    if (waitMs > 0) {
      await new Promise((r) => setTimeout(r, waitMs));
      if (destroyed) return;
    }
    const isDraw = winnerSide !== 0 && winnerSide !== 1;
    const won = winnerSide === 0;
    sfx.victory(won);

    // Accumulate public telemetry for Zero-Cheat AI counter-siding in Game 2/3
    if (engine.opponentMemory) {
      mergeSideTelemetry(series.cumTelemetry[0], engine.opponentMemory[0]);
      mergeSideTelemetry(series.cumTelemetry[1], engine.opponentMemory[1]);
    }

    const finishedGameNum = series.gameNumber;
    if (!isDraw) {
      series.wins[winnerSide] = (series.wins[winnerSide] || 0) + 1;
      series.lastLoser = 1 - winnerSide;
    } else if (series.wins[0] === 0 && series.wins[1] === 0) {
      series.lastLoser = null;
    }

    const isBo3 = series.format === "bo3";
    const isMatchOver =
      !isBo3 ||
      series.wins[0] >= series.targetWins ||
      series.wins[1] >= series.targetWins;

    // Between games in a Bo3 Match: show game banner -> Side Decking -> next game!
    if (!isMatchOver) {
      // Warm the player's card scans while the result is visible, without delaying the next game.
      if (!isSpectate) {
        const { main, extra, side } = series.curP0;
        for (const url of new Set([...main, ...extra, ...side].filter(Boolean).map(artFullUrl))) {
          const scan = new Image();
          scan.fetchPriority = "low";
          scan.src = url;
        }
      }
      const nextGameNum = isDraw ? finishedGameNum : finishedGameNum + 1;
      series.gameNumber = nextGameNum;
      bgm.duckForEnding();

      const gameSub = isSpectate
        ? `- GAME ${finishedGameNum}: ${isDraw ? "DRAW" : (won ? `${engine.players[0].name} WINS` : `${engine.players[1].name} WINS`)} · MATCH ${series.wins[0]} - ${series.wins[1]} -`
        : `- GAME ${finishedGameNum} ${isDraw ? "DRAW (REPLAY)" : (won ? "WON" : "LOST")} · MATCH SCORE ${series.wins[0]} - ${series.wins[1]} -`;

      if (duelFX && !destroyed) {
        const score = `MATCH SCORE ${series.wins[0]} - ${series.wins[1]}`;
        const detail = isSpectate ? gameSub : isDraw ? `REPLAY · ${score}` : score;
        const victory = won && !isDraw
          ? victoryLabels({ game: finishedGameNum, subtitle: detail })
          : resultLabels({ draw: isDraw, game: finishedGameNum, subtitle: detail });
        const options = { totalDp: 0, walletDp: profile.dp, subtitle: gameSub, victory };
        if (isDraw) duelFX.playDraw(options);
        else if (won) duelFX.playVictory(options);
        else duelFX.playDefeat(options);
        await new Promise((r) => setTimeout(r, won && !isDraw ? 1650 : isSpectate ? 1200 : 1500));
        if (destroyed) return;
      }

      const modalRoot = document.getElementById("modal-root");
      let actionsHost;
      const nextLabel = isSpectate
        ? `NEXT GAME ${nextGameNum} (${series.wins[0]}–${series.wins[1]})`
        : `SIDE DECK & GAME ${nextGameNum}`;
      let goModalApi = null;
      if (duelFX && duelViewport) {
        actionsHost = document.createElement("div");
        actionsHost.className = "go-inline-actions victory-actions";
        actionsHost.innerHTML = `
          <button id="btn-go-next-bo3" class="blade-btn blade-gold">${escapeHtml(nextLabel)}</button>
          <button id="btn-go-exit" class="blade-btn blade-dark">${config.isTournament ? "FORFEIT MATCH" : "EXIT MATCH"}</button>
        `;
        duelViewport.appendChild(actionsHost);
      } else {
        goModalApi = openGameModal({
          modalRoot,
          tag: `BEST OF 3 • GAME ${finishedGameNum}`,
          size: "md",
          extraClass: `gameover-modal ${won ? "is-win" : "is-loss"}`,
          bodyHtml: `
            <div class="go-banner">GAME ${finishedGameNum} ${isDraw ? "DRAW" : (won ? "WON" : "LOST")}</div>
            <p class="go-reason">${escapeHtml(reason || "")}</p>
            <div class="go-reward">MATCH SCORE: ${series.wins[0]} – ${series.wins[1]}</div>
          `,
          footerHtml: `
            <button id="btn-go-next-bo3" class="blade-btn blade-gold">${escapeHtml(nextLabel)}</button>
            <button id="btn-go-exit" class="blade-btn blade-dark">${config.isTournament ? "FORFEIT MATCH" : "EXIT MATCH"}</button>
          `,
        });
        actionsHost = goModalApi?.dialog || modalRoot;
      }

      let autoAdvanceTimer = null;
      const closeGameOverUi = () => {
        if (autoAdvanceTimer) clearTimeout(autoAdvanceTimer);
        duelFX?.stop();
        if (goModalApi) goModalApi.close({ restoreFocus: false });
        else if (actionsHost !== modalRoot) actionsHost.remove();
        modalRoot.innerHTML = "";
      };

      const proceedNext = () => {
        sfx.click();
        closeGameOverUi();
        seriesCallbacks?.onStartNextBo3Game?.();
      };

      actionsHost.querySelector("#btn-go-next-bo3").addEventListener("click", proceedNext);
      actionsHost.querySelector("#btn-go-exit").addEventListener("click", async () => {
        sfx.click();
        closeGameOverUi();
        if (config.isTournament && typeof config.onTournamentMatchEnd === "function") {
          await config.onTournamentMatchEnd({
            won: false,
            forfeited: true,
            score: [series.wins[0], Math.max(series.wins[1], 2)],
            atemTagged,
          });
        }
        cleanup();
        onExit();
      });

      if (isSpectate && !spectatePaused) {
        autoAdvanceTimer = setTimeout(() => {
          if (!destroyed && !spectatePaused) proceedNext();
        }, 1900);
      }
      return;
    }

    // Match Complete (Bo1 or final game of Bo3)
    const matchWon = isBo3 ? series.wins[0] > series.wins[1] : won;
    let rewardDp = 0;
    let rewardText = "";
    let tourneyOutcome = null;

    if (config.isTournament && typeof config.onTournamentMatchEnd === "function") {
      tourneyOutcome = await config.onTournamentMatchEnd({
        won: matchWon,
        score: [...series.wins],
        atemTagged,
      });
      rewardDp = tourneyOutcome?.rewardDp || 0;
      rewardText = tourneyOutcome?.becameChampion
        ? `WORLD CHAMPION! +${rewardDp.toLocaleString()} DP + TROPHY`
        : tourneyOutcome?.eliminated
          ? `ELIMINATED (${series.wins[0]}–${series.wins[1]}) • +${rewardDp.toLocaleString()} DP`
          : `ADVANCING TO NEXT ROUND (${series.wins[0]}–${series.wins[1]})!`;
    } else if (isSpectate) {
      rewardDp = 0;
      rewardText = isBo3
        ? `AUTO ARENA BO3 • FINAL ${series.wins[0]}–${series.wins[1]} (0 DP)`
        : "AUTO ARENA • EXHIBITION MATCH (0 DP)";
    } else if (matchWon && atemTagged) {
      rewardDp = 0;
      rewardText = "PHARAOH ATEM ASSIST • EXHIBITION WIN (0 DP)";
    } else if (matchWon) {
      profile.wins = (profile.wins || 0) + 1;
      profile.streak = (profile.streak || 0) + 1;
      if (mode === "puzzle") {
        if (!profile.solvedPuzzles.includes(puzzle.id)) {
          profile.solvedPuzzles.push(puzzle.id);
          rewardDp = puzzle.rewardDp;
          profile.dp += rewardDp;
          rewardText = `+${rewardDp} DP PUZZLE CLEAR`;
        } else {
          rewardDp = 150;
          profile.dp += rewardDp;
          rewardText = "+150 DP REPLAY";
        }
      } else {
        const bonus = isBo3 ? Math.round(cpuOpponent.rewardDp * 1.6) : cpuOpponent.rewardDp;
        rewardDp = bonus;
        profile.dp += bonus;
        if (!profile.defeatedCpuIds.includes(cpuOpponent.id)) profile.defeatedCpuIds.push(cpuOpponent.id);
        const tierWins = ctx.cpuOpponents.filter((c) => c.tier === cpuOpponent.tier && profile.defeatedCpuIds.includes(c.id)).length;
        if (tierWins >= 2 && profile.unlockedTier <= cpuOpponent.tier) {
          profile.unlockedTier = Math.min(4, cpuOpponent.tier + 1);
          rewardText = `+${bonus} DP • TIER ${profile.unlockedTier} UNLOCKED`;
        } else {
          rewardText = isBo3 ? `+${bonus} DP BO3 MATCH WIN (${series.wins[0]}–${series.wins[1]})` : `+${bonus} DP EARNED`;
        }
      }
    } else if (isDraw && !isBo3) {
      rewardDp = 100;
      profile.dp += rewardDp;
      rewardText = "+100 DP DRAW";
    } else {
      profile.losses = (profile.losses || 0) + 1;
      profile.streak = 0;
      rewardDp = isBo3 ? 100 : 50;
      profile.dp += rewardDp;
      rewardText = isBo3 ? `+${rewardDp} DP CONSOLATION (${series.wins[0]}–${series.wins[1]})` : "+50 DP CONSOLATION";
    }

    if (!config.isTournament && !isSpectate && !(matchWon && atemTagged)) {
      await saveProfile();
    }
    bgm.duckForEnding();

    if (duelFX && !destroyed) {
      const atemFailed = !isSpectate && !isDraw && !matchWon && atemTagged;
      const scoreTag = isBo3 ? ` · ${series.wins[0]}–${series.wins[1]}` : "";
      const subText = config.isTournament
        ? `- ${rewardText} -`
        : isSpectate
          ? `- ${isDraw && !isBo3 ? "DRAW" : (matchWon ? `${engine.players[0].name} WINS` : `${engine.players[1].name} WINS`)}${scoreTag} · ${String(reason || "EXHIBITION").toUpperCase()} -`
          : (matchWon && atemTagged)
            ? "- PHARAOH ATEM TAKEOVER · EXHIBITION WIN -"
            : atemFailed
              ? "- THE MILLENNIUM PUZZLE SHATTERS -"
              : `- ${String(reason || "DUEL FINISHED").toUpperCase()}${scoreTag} -`;
      const resultOptions = { totalDp: rewardDp, walletDp: profile.dp, subtitle: subText };
      if (isDraw && !isBo3) {
        duelFX.playDraw({ ...resultOptions, victory: resultLabels({ draw: true, spectate: isSpectate, atem: atemTagged, subtitle: subText }) });
      } else if (matchWon) {
        const champion = tourneyOutcome?.becameChampion;
        const special = /exodia|final countdown|destiny board|special|vennominaga/i.test(reason || "");
        const victory = victoryLabels({
          champion, special, tournament: config.isTournament, spectate: isSpectate,
          atem: atemTagged, puzzle: mode === "puzzle", bo3: isBo3, subtitle: subText,
        });
        const options = { ...resultOptions, victory };
        if (champion || special) duelFX.playSpecialWin(options);
        else duelFX.playVictory(options);
      } else {
        const victory = resultLabels({ atemFailed, tournament: config.isTournament, spectate: isSpectate,
          puzzle: mode === "puzzle", bo3: isBo3, subtitle: subText });
        const options = { ...resultOptions, victory };
        if (atemFailed) duelFX.playAtemFall(options);
        else duelFX.playDefeat(options);
      }
      await new Promise((r) => setTimeout(r, 1650));
      if (destroyed) return;
    }

    const modalRoot = document.getElementById("modal-root");
    let actionsHost;
    const primaryBtnHtml = config.isTournament
      ? `<button id="btn-go-exit" class="blade-btn blade-gold">RETURN TO BRACKET</button>`
      : `<button id="btn-go-rematch" class="blade-btn blade-gold">REMATCH${isBo3 ? " (BO3)" : ""}</button>
         <button id="btn-go-exit" class="blade-btn blade-dark">RETURN</button>`;

    let finalGoModalApi = null;
    if (duelFX && duelViewport) {
      actionsHost = document.createElement("div");
      actionsHost.className = "go-inline-actions victory-actions";
      actionsHost.innerHTML = primaryBtnHtml;
      duelViewport.appendChild(actionsHost);
    } else {
      const atemFailed = !isSpectate && !isDraw && !matchWon && atemTagged;
      finalGoModalApi = openGameModal({
        modalRoot,
        tag: config.isTournament ? "TOURNAMENT RESULT" : "DUEL RESULT",
        size: "md",
        extraClass: `gameover-modal ${matchWon ? "is-win" : "is-loss"}`,
        bodyHtml: `
          <div class="go-banner">${isDraw && !isBo3 ? "DRAW" : (matchWon ? (tourneyOutcome?.becameChampion ? "CHAMPION" : "VICTORY") : "DEFEAT")}</div>
          <p class="go-reason">${escapeHtml(atemFailed ? "Even Pharaoh Atem can't save you!" : reason)}</p>
          <div class="go-reward">${escapeHtml(rewardText)}</div>
        `,
        footerHtml: primaryBtnHtml,
      });
      actionsHost = finalGoModalApi?.dialog || modalRoot;
    }
    const closeGameOverUi = () => {
      duelFX?.stop();
      if (finalGoModalApi) finalGoModalApi.close({ restoreFocus: false });
      else if (actionsHost !== modalRoot) actionsHost.remove();
      modalRoot.innerHTML = "";
    };
    actionsHost.querySelector("#btn-go-rematch")?.addEventListener("click", () => {
      sfx.click();
      closeGameOverUi();
      seriesCallbacks?.onRematchSeries?.();
    });
    actionsHost.querySelector("#btn-go-exit")?.addEventListener("click", () => {
      sfx.click();
      closeGameOverUi();
      cleanup();
      onExit();
    });
  }

  function previewAtemAction(cur, resp, onCommit) {
    if (destroyed || !cur || !resp) {
      onCommit();
      return;
    }
    clearAtemDemo();
    atemDemoActive = true;
    const isSpectateOnly = isSpectate && !atemTagged;
    const speedMode = getSpeedMode();
    const beatMs = isSpectateOnly
      ? (speedMode === "slow" ? 460 : speedMode === "fast" ? 185 : 290)
      : (speedMode === "slow" ? 680 : speedMode === "fast" ? 310 : 480);
    const pickStepMs = speedMode === "slow" ? 340 : speedMode === "fast" ? 150 : 230;
    const confirmHoldMs = speedMode === "slow" ? 460 : speedMode === "fast" ? 210 : 320;

    const finish = () => {
      clearAtemDemo();
      onCommit();
    };

    const highlightHandCard = (seq, code) => {
      const els = [...root.querySelectorAll("#player-hand-strip .ygo-scan-card")];
      let targetEl = els[seq] || null;
      const info = code ? engine.runtime.toWctCard(code) : null;
      if (!targetEl && info?.name) {
        targetEl = els.find((el) => el.getAttribute("title") === info.name || el.dataset.name === info.name) || null;
      }
      if (targetEl) targetEl.classList.add("is-atem-focus");
      if (info) inspectCard(info, null, null, 0);
      else if (engine.players[0].hand[seq]) inspectCard(engine.players[0].hand[seq], null, null, 0);
      sfx.hover?.();
      return Boolean(targetEl);
    };

    const pulsePhaseButton = (selector) => {
      const btn = root.querySelector(selector);
      if (btn) btn.classList.add("is-atem-press");
      sfx.click();
    };

    // Wrap entire preview so no UI error can ever leave atemDemoActive stuck true
    try {
    // 1. Main Phase actions (hand lift, field ring, Extra Deck pulse, or phase button press)
    if (cur.type === OcgMessageType.SELECT_IDLECMD) {
      if (resp.action === SelectIdleCMDAction.TO_BP) {
        pulsePhaseButton("#btn-next-phase");
        scheduleAtemTimer(Math.round(beatMs * (isSpectateOnly ? 0.45 : 0.72)), finish);
        return;
      }
      if (resp.action === SelectIdleCMDAction.TO_EP) {
        pulsePhaseButton("#btn-end-turn");
        scheduleAtemTimer(Math.round(beatMs * (isSpectateOnly ? 0.45 : 0.72)), finish);
        return;
      }
      const list =
        resp.action === SelectIdleCMDAction.SELECT_SUMMON ? cur.summons :
        resp.action === SelectIdleCMDAction.SELECT_SPECIAL_SUMMON ? cur.special_summons :
        resp.action === SelectIdleCMDAction.SELECT_MONSTER_SET ? cur.monster_sets :
        resp.action === SelectIdleCMDAction.SELECT_SPELL_SET ? cur.spell_sets :
        resp.action === SelectIdleCMDAction.SELECT_ACTIVATE ? cur.activates :
        resp.action === SelectIdleCMDAction.SELECT_POS_CHANGE ? cur.pos_changes : null;
      const item = list?.[resp.index];
      if (item) {
        const info = engine.runtime.toWctCard(item.code);
        if (info) inspectCard(info, null, null, 0);
        if (item.location === OcgLocation.HAND) {
          highlightHandCard(item.sequence, item.code);
        } else if (item.location === OcgLocation.EXTRA) {
          pulsePhaseButton("#btn-extra-summon");
        } else if (item.location === OcgLocation.MZONE || item.location === OcgLocation.SZONE) {
          const row = item.location === OcgLocation.MZONE ? "monsters" : (item.sequence === 5 ? "field" : "backrow");
          arena?.triggerTargetLock3D(0, row, row === "field" ? "FIELD" : item.sequence);
          sfx.hover?.();
        }
        scheduleAtemTimer(beatMs, finish);
        return;
      }
      finish();
      return;
    }

    // 2. Battle Phase actions (attack arrow sweep, chain focus, or phase press)
    if (cur.type === OcgMessageType.SELECT_BATTLECMD) {
      if (resp.action === 2 /* TO_M2 */) {
        pulsePhaseButton("#btn-next-phase");
        scheduleAtemTimer(Math.round(beatMs * (isSpectateOnly ? 0.45 : 0.72)), finish);
        return;
      }
      if (resp.action === 3 /* TO_EP */) {
        pulsePhaseButton("#btn-end-turn");
        scheduleAtemTimer(Math.round(beatMs * (isSpectateOnly ? 0.45 : 0.72)), finish);
        return;
      }
      if (resp.action === 1 /* SELECT_BATTLE */) {
        const atk = cur.attacks?.[resp.index];
        if (atk) {
          const zone = atk.sequence;
          const slot = engine.players[0].monsters[zone];
          if (slot?.card) {
            inspectCard(slot.card, slot, {
              atk: engine.getStat(0, zone, "atk"),
              def: engine.getStat(0, zone, "def"),
            }, 0);
          }
          arena?.triggerTargetLock3D(0, "monsters", zone);
          const startPt = arena?.getZoneScreenCenter(0, "monsters", zone);
          const valid = engine.getValidAttackTargets(0, zone) || [];
          const myAtk = engine.getStat(0, zone, "atk") ?? 0;
          let targetPt = null;
          if (valid.some((t) => t.type === "DIRECT")) {
            const oppTarget = root.querySelector("#opp-boss-hitbox") || root.querySelector("#opp-hud") || root.querySelector(".opp-hud");
            if (oppTarget) {
              const r = oppTarget.getBoundingClientRect();
              targetPt = { x: r.left + r.width * 0.5, y: r.top + r.height * 0.45 };
            }
          } else {
            let bestZone = valid[0]?.zone;
            let bestScore = -9999;
            for (const t of valid) {
              if (t.type !== "MONSTER") continue;
              const oppM = engine.players[1].monsters[t.zone];
              const stat = !oppM || oppM.faceDown ? 1400 : (oppM.pos === "DEF" && oppM.card?.frameType !== "link" ? (engine.getStat(1, t.zone, "def") ?? 0) : (engine.getStat(1, t.zone, "atk") ?? 0));
              const sc = myAtk >= stat ? stat : (-5000 - stat);
              if (sc > bestScore) { bestScore = sc; bestZone = t.zone; }
            }
            if (bestZone !== undefined) {
              targetPt = arena?.getZoneScreenCenter(1, "monsters", bestZone);
              arena?.triggerTargetLock3D(1, "monsters", bestZone);
            }
          }
          if (startPt && targetPt) {
            vfx.setArrow(startPt.x, startPt.y, targetPt.x, targetPt.y, "#facc15");
          }
          sfx.hover?.();
          scheduleAtemTimer(beatMs + 100, finish);
          return;
        }
      }
      if (resp.action === 0 /* SELECT_CHAIN */) {
        const ch = cur.chains?.[resp.index];
        if (ch) {
          const info = engine.runtime.toWctCard(ch.code);
          if (info) inspectCard(info, null, null, 0);
          if (ch.location === OcgLocation.HAND) highlightHandCard(ch.sequence, ch.code);
          else if (ch.location === OcgLocation.MZONE || ch.location === OcgLocation.SZONE) {
            const row = ch.location === OcgLocation.MZONE ? "monsters" : (ch.sequence === 5 ? "field" : "backrow");
            arena?.triggerTargetLock3D(0, row, row === "field" ? "FIELD" : ch.sequence);
          }
          scheduleAtemTimer(beatMs, finish);
          return;
        }
      }
      finish();
      return;
    }

    // 3. Skip noisy tray flash when silently passing an optional Chain window
    if (cur.type === OcgMessageType.SELECT_CHAIN && resp.index === null) {
      finish();
      return;
    }

    if (cur.type === OcgMessageType.ANNOUNCE_CARD && resp.card) {
      const c = engine.runtime.toWctCard(resp.card);
      if (c) inspectCard(c, null, null, 0);
      showBanner(`${isSpectate ? "YOU" : "PHARAOH ATEM"}: Declaring ${c?.name || "Card"}`);
      scheduleAtemTimer(beatMs + (isSpectateOnly ? 60 : 160), finish);
      return;
    }

    // In Auto Arena spectate mode, skip modal prompt tray popups for the first side so duel pacing stays crisp and symmetric
    if (isSpectateOnly) {
      finish();
      return;
    }

    // 4. Spectator prompt tray: show Pharaoh Atem visually selecting cards/choices!
    const tray = root.querySelector("#duel-prompt-tray");
    if (!tray) {
      finish();
      return;
    }
    const showDemoTray = (renderFn) => {
      closePileDrawer();
      tray.classList.remove("hidden", "is-collapsed");
      tray.classList.add("is-atem-demo");
      renderFn(tray, cur);
      tray.inert = true;
      const titleGroup = tray.querySelector(".prompt-title-group");
      if (titleGroup && !titleGroup.querySelector(".atem-spectate-badge")) {
        const badge = document.createElement("span");
        badge.className = "atem-spectate-badge";
        badge.textContent = isSpectate ? "YOU" : "PHARAOH ATEM";
        titleGroup.prepend(badge);
      }
    };

      if (cur.type === OcgMessageType.SELECT_CHAIN) {
        showDemoTray(renderOcgChainPrompt);
        const cards = [...tray.querySelectorAll("#chain-candidates > *")];
        const chosenEl = cards[resp.index];
        if (chosenEl) chosenEl.classList.add("is-atem-picked");
        const ch = cur.selects?.[resp.index];
        if (ch?.code) inspectCard(engine.runtime.toWctCard(ch.code), null, null, ch.controller ?? 0);
        sfx.hover?.();
        scheduleAtemTimer(beatMs, finish);
        return;
      }
      if (cur.type === OcgMessageType.SELECT_CARD || cur.type === OcgMessageType.SELECT_TRIBUTE || cur.type === OcgMessageType.SELECT_SUM) {
        showDemoTray(renderOcgCardListPrompt);
        const allCards = [...tray.querySelectorAll("#select-candidates > *")];
        const picked = Array.isArray(resp.indicies) ? resp.indicies : [];
        if (picked.length === 0) {
          tray.querySelector("#btn-list-cancel")?.classList.add("is-atem-picked");
          scheduleAtemTimer(confirmHoldMs, finish);
          return;
        }
        picked.forEach((idx, step) => {
          scheduleAtemTimer(step * pickStepMs + 80, () => {
            const el = allCards[idx];
            if (el && pendingOcgSelect?.prompt === cur) pendingOcgSelect.previewPick?.(idx);
            if (el) el.classList.add("is-atem-picked");
            const pool = cur.type === OcgMessageType.SELECT_SUM ? [...(cur.selects_must || []), ...(cur.selects || [])] : (cur.selects || []);
            const c = pool[idx];
            if (c?.code) inspectCard(engine.runtime.toWctCard(c.code), null, null, c.controller ?? 0);
            sfx.hover?.();
          });
        });
        const totalPickMs = picked.length * pickStepMs + 140;
        scheduleAtemTimer(totalPickMs, () => {
          const conf = tray.querySelector("#btn-list-confirm");
          if (conf) {
            conf.disabled = false;
            conf.classList.add("is-atem-picked");
          }
          sfx.click();
        });
        scheduleAtemTimer(totalPickMs + confirmHoldMs, finish);
        return;
      }
      if (cur.type === OcgMessageType.SELECT_UNSELECT_CARD) {
        showDemoTray(renderOcgUnselectPrompt);
        if (resp.index === null) {
          (tray.querySelector("#btn-unsel-finish") || tray.querySelector("#btn-unsel-cancel"))?.classList.add("is-atem-picked");
          scheduleAtemTimer(confirmHoldMs, finish);
        } else {
          const el = tray.querySelectorAll("#unsel-candidates > *")[resp.index];
          if (el) el.classList.add("is-atem-picked");
          const c = cur.select_cards?.[resp.index];
          if (c?.code) inspectCard(engine.runtime.toWctCard(c.code), null, null, c.controller ?? 0);
          sfx.hover?.();
          scheduleAtemTimer(beatMs, finish);
        }
        return;
      }
      if (cur.type === OcgMessageType.SELECT_EFFECTYN || cur.type === OcgMessageType.SELECT_YESNO) {
        showDemoTray(renderOcgYesNoPrompt);
        const btn = tray.querySelector(resp.yes ? "#btn-ocg-yes" : "#btn-ocg-no");
        scheduleAtemTimer(Math.round(beatMs * 0.55), () => {
          if (btn) btn.classList.add("is-atem-picked");
          sfx.click();
        });
        scheduleAtemTimer(beatMs + 120, finish);
        return;
      }
      if (cur.type === OcgMessageType.SELECT_OPTION) {
        showDemoTray(renderOcgOptionPrompt);
        const btns = [...tray.querySelectorAll(".prompt-tray-body .blade-btn")];
        scheduleAtemTimer(Math.round(beatMs * 0.5), () => {
          btns[resp.index]?.classList.add("is-atem-picked");
          sfx.click();
        });
        scheduleAtemTimer(beatMs + 120, finish);
        return;
      }
      if (cur.type === OcgMessageType.SELECT_POSITION) {
        showDemoTray(renderOcgPositionPrompt);
        const btns = [...tray.querySelectorAll("#pos-choices > *")];
        const maskList = [OcgPosition.FACEUP_ATTACK, OcgPosition.FACEDOWN_DEFENSE, OcgPosition.FACEUP_DEFENSE, OcgPosition.FACEDOWN_ATTACK].filter((m) => (cur.positions & m) !== 0);
        const posIdx = Math.max(0, maskList.indexOf(resp.position));
        scheduleAtemTimer(Math.round(beatMs * 0.45), () => {
          btns[posIdx]?.classList.add("is-atem-picked");
          sfx.click();
        });
        scheduleAtemTimer(beatMs + 80, finish);
        return;
      }
      if (cur.type === OcgMessageType.ANNOUNCE_CARD && resp.card) {
        const c = engine.runtime.toWctCard(resp.card);
        if (c) inspectCard(c, null, null, 0);
        showBanner(`${isSpectate ? "YOU" : "PHARAOH ATEM"}: Declaring ${c?.name || "Card"}`);
        scheduleAtemTimer(beatMs + 160, finish);
        return;
      }
      finish();
    } catch (demoErr) {
      console.warn("Atem playback preview skipped:", demoErr);
      finish();
    }
  }

  function maybeScheduleAi() {
    if (destroyed || engine.winner !== null || atemDemoActive || spectatePaused) return;
    if (aiTimer) {
      clearTimeout(aiTimer);
      aiTimer = null;
    }
    if (aiFrameRaf) {
      cancelAnimationFrame(aiFrameRaf);
      aiFrameRaf = null;
    }
    if (aiFrameYieldTimer) {
      clearTimeout(aiFrameYieldTimer);
      aiFrameYieldTimer = null;
    }
    const p = engine.pendingPrompt;
    const aiControls = Boolean(p && (p.player === 1 || ((atemTagged || isSpectate) && p.player === 0)));
    if (!aiControls) return;
    const speedMode = getSpeedMode();
    const useSlowBottom = atemTagged && !isSpectate && p.player === 0;
    const isTopCmd =
      p.type === OcgMessageType.SELECT_IDLECMD || p.type === OcgMessageType.SELECT_BATTLECMD;
    const speedMul = speedMode === "fast" ? (useSlowBottom ? 0.85 : 0.65) : speedMode === "slow" ? 1.55 : 1.05;
    const baseDelay = speedMode === "fast" ? (useSlowBottom ? 420 : 340) : speedMode === "slow" ? 1600 : 880;
    const rawBase = Math.round(baseDelay * speedMul * (isTopCmd ? 1 : 0.36));
    const scaledStep = Math.round(stepEventDelayMs * (speedMode === "slow" ? 1.2 : 1.0));
    const remainVisual = remainingVisualMs();
    const delay = Math.max(rawBase, scaledStep, remainVisual > 0 ? remainVisual + 40 : 0);
    aiTimer = setTimeout(() => {
      aiTimer = null;
      if (destroyed || engine.winner !== null || spectatePaused) return;
      const cur = engine.pendingPrompt;
      if (!cur || !(cur.player === 1 || ((atemTagged || isSpectate) && cur.player === 0))) return;
      const runStep = () => {
        if (destroyed || engine.winner !== null || spectatePaused) return;
        const liveCur = engine.pendingPrompt;
        if (!liveCur || !(liveCur.player === 1 || ((atemTagged || isSpectate) && liveCur.player === 0))) return;
        stepEventDelayMs = 0;
        if (atemTagged && liveCur.player === 0) {
          atemController?.beforeAiStep(liveCur);
          if (engine.winner !== null) {
            renderAll();
            syncOcgPromptUi();
            return;
          }
        }
        let resp = null;
        try {
          resp = chooseOcgAiResponse(engine, liveCur);
          const desc = describeAiResponse(engine, liveCur, resp);
          if (desc) {
            const actorName = liveCur.player === 0 ? (isSpectate ? (engine.players[0].name || "YOU") : "PHARAOH ATEM") : (isSpectate ? (engine.players[1].name || "OPPS") : "CPU");
            showBanner(`${actorName}: ${desc}`);
          }
        } catch (err) {
          console.error("CPU AI step error:", err);
        }
        if (!resp) {
          resp = engine._buildSafeCpuFallback?.(liveCur, 0) || null;
        }
        const commitStep = () => {
          if (destroyed || engine.winner !== null) return;
          try {
            if (resp) engine.submitResponse(resp);
            if (atemTagged) atemController?.afterStep();
          } catch (stepErr) {
            console.error("AI submitStep error:", stepErr);
          }
          try {
            renderAll();
            syncOcgPromptUi();
          } catch (uiErr) {
            console.error("AI renderAll/sync error:", uiErr);
          }
          maybeScheduleAi();
        };
        if ((atemTagged || isSpectate) && liveCur.player === 0 && resp) {
          previewAtemAction(liveCur, resp, commitStep);
        } else {
          commitStep();
        }
      };

      if (cur.type === OcgMessageType.SELECT_IDLECMD && typeof requestAnimationFrame === "function") {
        aiFrameRaf = requestAnimationFrame(() => {
          aiFrameRaf = null;
          if (destroyed || engine.winner !== null || spectatePaused) return;
          aiFrameYieldTimer = setTimeout(() => {
            aiFrameYieldTimer = null;
            runStep();
          }, 0);
        });
      } else {
        runStep();
      }
    }, delay);
  }

  renderAll({ immediate: true });
  if (duelFX) {
    // Hold phase typography & actions until the DUEL START intro has finished
    const introUntil = performance.now() + 2050;
    visualBusyUntil = Math.max(visualBusyUntil, introUntil);
    phaseTypoBusyUntil = Math.max(phaseTypoBusyUntil, introUntil);
    blockingCinematicUntil = Math.max(blockingCinematicUntil, introUntil);
    scheduleUiUnlockRefresh();
    duelFX.playDuelStart({
      victory: {
        kind: "start",
        badge: mode === "puzzle" ? "DUEL PUZZLE" : isSpectate ? "EXHIBITION MATCH"
          : config.isTournament ? "TOURNAMENT" : series.format === "bo3" ? "BEST OF THREE" : "SINGLE DUEL",
      },
      subtitle: mode === "puzzle"
        ? `- ${puzzle.title.toUpperCase()} -`
        : `- ${engine.players[1].name.toUpperCase()}${series.format === "bo3" ? ` · GAME ${series.gameNumber} (${series.wins[0]}–${series.wins[1]})` : ""} · ${matchRule.badgeLabel} -`,
    });
  }
  if (mode !== "puzzle") {
    renderHandStrips(false, { count0: 0, count1: 0 });
    updateHudCounts(1, 0);
    updateHudCounts(0, 0, engine.players[0].deck.length + engine.players[0].hand.length);

    const nOpen = Math.max(engine.players[0].hand.length, engine.players[1].hand.length, 1);
    const openingMs = drawTiming(nOpen).totalMs;
    scheduleVisualBeat(openingMs, () => {
      animateDrawToHand(0, engine.players[0].hand, engine.players[0].hand.length, () => syncHandAndCountsAfterDraw(0));
      // Both hands are dealt together, with one sound per pair of cards.
      animateDrawToHand(1, [], engine.players[1].hand.length, () => syncHandAndCountsAfterDraw(1), false);
    }, { gapMs: 40 });

    lastTurnSlashed = engine.turn;
    const isP0Turn = engine.turnPlayer === 0;
    const turnTitle = isSpectate
      ? `${engine.players[engine.turnPlayer]?.name || (isP0Turn ? "YOU" : "OPPS")}'s Turn`
      : (isP0Turn ? "Your Turn" : "Opponent's Turn");
    triggerPhaseSlash(turnTitle, isP0Turn ? "slash-player" : "slash-cpu", `TURN ${engine.turn}`);
  }
  if (PHASE_TYPO_TITLES[engine.phase]) {
    lastPhaseTypoKey = `${engine.turn}-${engine.phase}`;
    triggerPhaseSlash(PHASE_TYPO_TITLES[engine.phase], "slash-cpu");
  }
  renderAll();
  syncOcgPromptUi();
  if (matchRule.upgraded) {
    showBanner(`ARENA AUTO-UPGRADED TO MR5 (${matchRule.upgradeReason})`);
    ctx.notify?.(
      `${matchRule.upgradeReason} — Arena upgraded from ${matchRule.requestedMode} to MR5 for this duel.`,
      "info"
    );
  }
  maybeScheduleAi();
  return cleanup;
}
