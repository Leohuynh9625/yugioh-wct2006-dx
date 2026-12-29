/**
 * Production Boss Personality, 6-Tier AI Scaling & Zero-Cheat Public Telemetry
 * for Yu-Gi-Oh! WCT 2006 HD (OCGCore WASM AI).
 *
 * Uses getCardRoles() from ./ai_roles.js (scans all 14,498 cards via PSCT).
 * Never inspects face-down cards, deck contents, or hidden hands.
 */

import { getCardRoles } from "./ai_roles.js";

function clamp(val, min, max) {
  const n = Number(val);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function clamp01(val) {
  return clamp(val, 0, 1);
}

export const BOSS_PROFILES = Object.freeze({
  Standard: Object.freeze({
    id: "Standard",
    label: "Balanced Duelist",
    aggression: 0.55,
    control: 0.55,
    combo: 0.65,
    caution: 0.55,
  }),
  Juggernaut: Object.freeze({
    id: "Juggernaut",
    label: "Juggernaut Breaker",
    aggression: 0.92,
    control: 0.35,
    combo: 0.60,
    caution: 0.32,
  }),
  Sentinel: Object.freeze({
    id: "Sentinel",
    label: "Sentinel Tactician",
    aggression: 0.35,
    control: 0.92,
    combo: 0.55,
    caution: 0.88,
  }),
  Virtuoso: Object.freeze({
    id: "Virtuoso",
    label: "Combo Virtuoso",
    aggression: 0.65,
    control: 0.60,
    combo: 0.94,
    caution: 0.60,
  }),
  Apex: Object.freeze({
    id: "Apex",
    label: "Apex Legend",
    aggression: 0.82,
    control: 0.90,
    combo: 0.96,
    caution: 0.86,
  }),
});

export const TIER_AI_SCALING = Object.freeze({
  1: Object.freeze({ tier: 1, searchMs: 0,   maxDepth: 1, searchWidth: 2, handtrapDiscipline: 0.35, overextendGuard: false, adaptationScale: 0.25 }),
  2: Object.freeze({ tier: 2, searchMs: 20,  maxDepth: 2, searchWidth: 2, handtrapDiscipline: 0.60, overextendGuard: false, adaptationScale: 0.45 }),
  3: Object.freeze({ tier: 3, searchMs: 45,  maxDepth: 3, searchWidth: 3, handtrapDiscipline: 0.85, overextendGuard: true,  adaptationScale: 0.70 }),
  4: Object.freeze({ tier: 4, searchMs: 70,  maxDepth: 4, searchWidth: 3, handtrapDiscipline: 1.00, overextendGuard: true,  adaptationScale: 0.90 }),
  5: Object.freeze({ tier: 5, searchMs: 90,  maxDepth: 4, searchWidth: 3, handtrapDiscipline: 1.05, overextendGuard: true,  adaptationScale: 1.00 }),
  6: Object.freeze({ tier: 6, searchMs: 110, maxDepth: 4, searchWidth: 4, handtrapDiscipline: 1.15, overextendGuard: true,  adaptationScale: 1.15 }),
});

/**
 * Resolves a Boss AI config with guaranteed finite numeric properties.
 * When `spec` is null/undefined, returns baseline Tier 4 Standard with `explicit: false`
 * so existing isolated unit tests remain unchanged.
 */
export function resolveBossAiConfig(spec = null, fallbackSearchMs = 70) {
  const safeFallbackMs = Number.isFinite(Number(fallbackSearchMs))
    ? Math.max(0, Number(fallbackSearchMs))
    : 70;

  if (!spec) {
    const p = BOSS_PROFILES.Standard;
    const t = TIER_AI_SCALING[4];
    return {
      profileId: p.id,
      ...p,
      ...t,
      searchMs: safeFallbackMs,
      explicit: false,
    };
  }

  const rawTier = Number(spec.tier ?? spec.aiLevel ?? 4);
  const tier = Math.round(clamp(rawTier || 4, 1, 6));
  const tierCfg = TIER_AI_SCALING[tier] || TIER_AI_SCALING[4];
  const profileKey = spec.bossProfile;
  const profile =
    (profileKey && BOSS_PROFILES[profileKey]) ||
    (tier >= 6 || spec.isGlitchBoss ? BOSS_PROFILES.Apex : BOSS_PROFILES.Standard);

  const explicitSearchMs =
    spec.searchMs !== undefined && spec.searchMs !== null && Number.isFinite(Number(spec.searchMs))
      ? Math.round(clamp(Number(spec.searchMs), 0, 250))
      : tierCfg.searchMs;

  return {
    bossId: spec.id,
    profileId: profile.id,
    ...profile,
    ...tierCfg,
    searchMs: explicitSearchMs,
    explicit: true,
  };
}

export function createSideTelemetry() {
  return {
    summons: 0,
    specialSummons: 0,
    setMonsters: 0,
    setBackrows: 0,
    trapsActivated: 0,
    battleTrapsRevealed: 0,
    handtrapsRevealed: 0,
    boardWipesRevealed: 0,
    controlPlays: 0,
    removalPlays: 0,
    comboPlays: 0,
    aggroPlays: 0,
  };
}

export function cloneSideTelemetry(t) {
  if (!t) return createSideTelemetry();
  return {
    summons: Number(t.summons) || 0,
    specialSummons: Number(t.specialSummons) || 0,
    setMonsters: Number(t.setMonsters) || 0,
    setBackrows: Number(t.setBackrows) || 0,
    trapsActivated: Number(t.trapsActivated) || 0,
    battleTrapsRevealed: Number(t.battleTrapsRevealed) || 0,
    handtrapsRevealed: Number(t.handtrapsRevealed) || 0,
    boardWipesRevealed: Number(t.boardWipesRevealed) || 0,
    controlPlays: Number(t.controlPlays) || 0,
    removalPlays: Number(t.removalPlays) || 0,
    comboPlays: Number(t.comboPlays) || 0,
    aggroPlays: Number(t.aggroPlays) || 0,
  };
}

function hasAnyTelemetry(t) {
  if (!t) return false;
  return (
    t.summons > 0 ||
    t.specialSummons > 0 ||
    t.setMonsters > 0 ||
    t.setBackrows > 0 ||
    t.trapsActivated > 0 ||
    t.battleTrapsRevealed > 0 ||
    t.handtrapsRevealed > 0 ||
    t.boardWipesRevealed > 0 ||
    t.controlPlays > 0 ||
    t.removalPlays > 0 ||
    t.comboPlays > 0 ||
    t.aggroPlays > 0
  );
}

/**
 * Records a strictly public action for one side.
 * SET_MONSTER / SET_ST intentionally ignore `ev.card` to guarantee zero cheating.
 */
export function recordPublicAction(telemetry, ev) {
  if (!telemetry || !ev || !ev.kind) return;

  if (ev.kind === "SET_MONSTER") {
    telemetry.setMonsters++;
    return;
  }
  if (ev.kind === "SET_ST") {
    telemetry.setBackrows++;
    return;
  }

  const card = ev.card;
  if (!card) return;
  const roles = getCardRoles(card);

  if (ev.kind === "SUMMON" || ev.kind === "SPSUMMON" || ev.kind === "FLIP") {
    telemetry.summons++;
    if (ev.kind === "SPSUMMON") telemetry.specialSummons++;
    if (Number(card.atk || 0) >= 2400 || roles.isMultiAttack || roles.isPiercing) {
      telemetry.aggroPlays++;
    }
    if (roles.isOmniNegate || roles.isFloodgate) {
      telemetry.controlPlays++;
    }
    if (roles.isStarter || roles.isExtender || roles.isSearcher) {
      telemetry.comboPlays++;
    }
    return;
  }

  if (ev.kind === "ACTIVATE") {
    const ft = (card.frameType || "").toLowerCase();
    if (ev.fromHand && (!ev.isOwnTurn || roles.isHandtrap)) {
      telemetry.handtrapsRevealed++;
    }
    if (ft === "trap") {
      telemetry.trapsActivated++;
      if (ev.phase === "BATTLE") telemetry.battleTrapsRevealed++;
    }
    if (roles.isBoardBreaker) {
      telemetry.boardWipesRevealed++;
    }
    if (roles.isOmniNegate || roles.isFloodgate) {
      telemetry.controlPlays++;
    }
    if (roles.isRemoval) {
      telemetry.removalPlays++;
    }
    if (roles.isStarter || roles.isExtender || roles.isSearcher) {
      telemetry.comboPlays++;
    }
  }
}

/**
 * Computes bounded, finite tactical modifiers combining the Boss's personality,
 * tier scaling, and public telemetry observed about the opponent in this duel.
 */
export function getTacticalModifiers(engine, side) {
  const cfg = engine?.getAiConfig
    ? engine.getAiConfig(side)
    : resolveBossAiConfig(null, engine?.aiSearchMs ?? 70);
  const opp = engine?.opponentMemory?.[1 - side] || null;

  if (!cfg.explicit && !hasAnyTelemetry(opp)) {
    return {
      backrowClearBonus: 0,
      boardBreakerBonus: 0,
      comboPlanScale: 1,
      trapSetBonus: 0,
      defensivePostureBonus: 0,
      aggroSummonBonus: 0,
      handtrapThresholdDelta: 0,
      holdOmniNegateMinThreat: 0,
      eagerChainBonus: 0,
      overextendGuard: true,
      cautiousVsWipes: false,
      searchAtkWeight: 0.55,
      searchDisruptionWeight: 700,
      searchProtectionWeight: 480,
      searchReserveWeight: 260,
      searchGyRecoveryWeight: 180,
      searchBackrowCautionPenalty: 0,
      winningHoldMargin: 120,
      equalHoldMargin: 360,
      losingRiskBonus: 260,
      oppBackrowThreat: 0,
      oppComboThreat: 0,
      oppAggroThreat: 0,
      oppControlThreat: 0,
      cfg,
    };
  }

  const mem = opp || createSideTelemetry();

  const oppBackrowThreat = clamp01(
    (mem.battleTrapsRevealed * 0.45 +
      (mem.trapsActivated >= 2 ? 0.25 : mem.trapsActivated * 0.12) +
      Math.min(3, mem.setBackrows) * 0.08) *
      (0.6 + cfg.caution * 0.6) *
      cfg.adaptationScale
  );
  const oppComboThreat = clamp01(
    (mem.comboPlays * 0.16 + mem.specialSummons * 0.10) * cfg.adaptationScale
  );
  const oppAggroThreat = clamp01(
    (mem.aggroPlays * 0.22 + mem.boardWipesRevealed * 0.30) * cfg.adaptationScale
  );
  const oppControlThreat = clamp01(
    (mem.controlPlays * 0.20 + mem.trapsActivated * 0.15 + mem.handtrapsRevealed * 0.20) *
      cfg.adaptationScale
  );

  const backrowClearBonus = Math.round(
    (cfg.aggression - 0.5) * 60 + oppBackrowThreat * 200 + oppControlThreat * 80
  );
  const boardBreakerBonus = Math.round(
    (cfg.aggression - 0.5) * 130 + oppAggroThreat * 110 + oppControlThreat * 60
  );
  const comboPlanScale = Number((0.85 + cfg.combo * 0.35).toFixed(3));
  const aggroSummonBonus = cfg.aggression >= 0.85 ? 85 : 0;
  const trapSetBonus = Math.round((cfg.control - 0.5) * 160 + oppAggroThreat * 120);
  const defensivePostureBonus = Math.round((cfg.caution - 0.5) * 160 + oppAggroThreat * 140);

  const baseHtDelta = cfg.handtrapBaseDelta ?? (
    cfg.tier === 1
      ? -20
      : cfg.tier === 2
        ? -10
        : cfg.tier === 3
          ? -4
          : cfg.tier >= 6
            ? 4
            : 0);
  const adaptHtDelta =
    (oppComboThreat >= 0.5 ? (cfg.comboThreatDelta ?? (cfg.tier >= 4 ? 5 : 0)) : 0) +
    ((engine?.turn || 1) >= 3 && mem.comboPlays === 0 && mem.specialSummons === 0 ? -10 : 0);
  const handtrapThresholdDelta = baseHtDelta + adaptHtDelta;

  const holdOmniNegateMinThreat = cfg.holdOmniNegateMinThreat ?? (cfg.tier >= 5 ? 35 : 0);
  const eagerChainBonus = cfg.tier === 1 ? 80 : cfg.tier === 2 ? 35 : 0;
  const overextendGuard = Boolean(cfg.overextendGuard);
  const cautiousVsWipes = mem.boardWipesRevealed > 0 || mem.battleTrapsRevealed > 0;

  const searchAtkWeight = Number((0.55 * (0.85 + cfg.aggression * 0.35)).toFixed(3));
  const searchDisruptionWeight = Math.round(
    700 * (0.80 + cfg.control * 0.45 + oppComboThreat * 0.20)
  );
  const searchProtectionWeight = Math.round(
    480 * (0.75 + cfg.caution * 0.45 + oppAggroThreat * 0.25)
  );
  const searchReserveWeight = Math.round(
    260 * (0.70 + cfg.caution * 0.55 + (mem.boardWipesRevealed > 0 ? 0.35 : 0))
  );
  const searchGyRecoveryWeight = Math.round(
    180 * (0.75 + cfg.combo * 0.45)
  );
  const searchBackrowCautionPenalty = Math.round(oppBackrowThreat * 420);

  // Personality-driven combo stopping & comeback appetite:
  // - Sentinel stops earlier when winning to preserve resources/traps.
  // - Virtuoso explores deeper synergy lines when equal/behind, but still protects winning towers.
  // - Juggernaut pushes hard for lethal/pressure when battle is open.
  // - Apex adapts dynamically to WINNING / EQUAL / LOSING in scorePosition & pickIdleCmd.
  const profileId = cfg.profileId || "Standard";
  const winningHoldMargin =
    profileId === "Sentinel" ? 40 :
    profileId === "Apex" ? 65 :
    profileId === "Standard" ? 110 :
    profileId === "Juggernaut" ? 140 :
    160; // Virtuoso allows clean synergy extensions that genuinely upgrade the end-board
  const equalHoldMargin =
    profileId === "Sentinel" ? 240 :
    profileId === "Virtuoso" ? 440 :
    350;
  const losingRiskBonus =
    profileId === "Apex" ? 380 :
    profileId === "Juggernaut" ? 340 :
    profileId === "Virtuoso" ? 330 :
    profileId === "Sentinel" ? 210 :
    260;

  return {
    backrowClearBonus,
    boardBreakerBonus,
    comboPlanScale,
    trapSetBonus,
    defensivePostureBonus,
    aggroSummonBonus,
    handtrapThresholdDelta,
    holdOmniNegateMinThreat,
    eagerChainBonus,
    overextendGuard,
    cautiousVsWipes,
    searchAtkWeight,
    searchDisruptionWeight,
    searchProtectionWeight,
    searchReserveWeight,
    searchGyRecoveryWeight,
    searchBackrowCautionPenalty,
    winningHoldMargin,
    equalHoldMargin,
    losingRiskBonus,
    oppBackrowThreat,
    oppComboThreat,
    oppAggroThreat,
    oppControlThreat,
    cfg,
  };
}

export function cardRequiresMr5(card) {
  if (!card) return false;
  const ft = (card.frameType || "").toLowerCase();
  const tp = (card.type || "").toLowerCase();
  return (
    ft === "link" ||
    tp.includes("link") ||
    Boolean(card.isPendulum) ||
    ft.includes("pendulum") ||
    tp.includes("pendulum")
  );
}

export function deckRequiresMr5(cards = []) {
  return Array.isArray(cards) && cards.some((c) => cardRequiresMr5(c));
}

export function deckHasSynchroOrXyz(cards = []) {
  return (
    Array.isArray(cards) &&
    cards.some((c) => {
      const ft = (c?.frameType || "").toLowerCase();
      return ft === "synchro" || ft === "xyz";
    })
  );
}

export function inferBossNativeEra(spec = null, deckCards = []) {
  if (deckRequiresMr5(deckCards)) return "MR5";
  const tier = Number(spec?.tier || 0);
  if (tier >= 6 || spec?.isGlitchBoss) return "MR5";
  if (tier === 5) return "MR2";
  if (tier >= 1 && tier <= 4) return "MR1";
  return deckHasSynchroOrXyz(deckCards) ? "MR2" : "MR1";
}

export function formatRulesetShort(ruleset) {
  switch (ruleset) {
    case "AUTO":
      return "AUTO ERA";
    case "MR1":
      return "MR1 • 2006";
    case "MR2":
      return "MR2 • 5D'S/XYZ";
    case "MR5":
      return "MR5 • MODERN";
    default:
      return "AUTO ERA";
  }
}

export function resolveMatchRuleset({
  requestedMode = "AUTO",
  mode = "cpu",
  playerCards = [],
  oppCards = [],
  playerSpec = null,
  cpuOpponent = null,
} = {}) {
  if (mode === "puzzle") {
    return {
      effectiveRuleset: "MR1",
      requestedMode: "MR1",
      upgraded: false,
      upgradeReason: "",
      playerNeedsMr5: false,
      oppNeedsMr5: false,
      badgeLabel: "MR1 • PUZZLE",
    };
  }

  const pref = ["AUTO", "MR5", "MR2", "MR1"].includes(requestedMode) ? requestedMode : "AUTO";
  const playerNeedsMr5 = deckRequiresMr5(playerCards);
  const oppNeedsMr5 = deckRequiresMr5(oppCards);
  const rank = { MR1: 1, MR2: 2, MR5: 3 };
  const byRank = { 1: "MR1", 2: "MR2", 3: "MR5" };

  let effectiveRuleset = "MR5";
  let upgraded = false;
  let upgradeReason = "";

  if (pref === "MR5") {
    effectiveRuleset = "MR5";
  } else if (pref === "AUTO") {
    if (mode === "spectate") {
      const era0 = inferBossNativeEra(playerSpec, playerCards);
      const era1 = inferBossNativeEra(cpuOpponent, oppCards);
      effectiveRuleset = byRank[Math.max(rank[era0] || 1, rank[era1] || 1)] || "MR5";
    } else {
      const bossEra = inferBossNativeEra(cpuOpponent, oppCards);
      if (playerNeedsMr5 && bossEra !== "MR5") {
        effectiveRuleset = "MR5";
        upgraded = true;
        upgradeReason = "YOUR DECK USES LINK / PENDULUM";
      } else {
        effectiveRuleset = bossEra;
      }
    }
  } else {
    // Forced MR1 or MR2 with safety auto-upgrade if either deck requires EMZ or Pendulum Zones
    if (playerNeedsMr5 || oppNeedsMr5) {
      effectiveRuleset = "MR5";
      upgraded = true;
      upgradeReason =
        playerNeedsMr5 && oppNeedsMr5
          ? "BOTH DECKS USE LINK / PENDULUM"
          : oppNeedsMr5
            ? `${cpuOpponent?.name || "BOSS"} USES LINK / PENDULUM`
            : "YOUR DECK USES LINK / PENDULUM";
    } else {
      effectiveRuleset = pref;
    }
  }

  return {
    effectiveRuleset,
    requestedMode: pref,
    upgraded,
    upgradeReason,
    playerNeedsMr5,
    oppNeedsMr5,
    badgeLabel: formatRulesetShort(effectiveRuleset),
  };
}
