/**
 * Match Series Side Deck Synthesis, Zero-Cheat AI Counter-Siding,
 * and Turn-Order Decision Engine for Yu-Gi-Oh! WCT 2006 DX (Bo3 & Tournament).
 */

import { inferBossNativeEra } from "./boss_profiles.js";
import { getCardRoles } from "./ai_roles.js";
import { isProtectedPiece } from "./ai_archetypes.js";
import { resolveCardByName } from "../data/presets.js";
import { deckCode } from "../data/card_codes.js";

const ERA_SIDE_POOLS = Object.freeze({
  MR1: [
    "Mystical Space Typhoon",
    "Dust Tornado",
    "Heavy Storm",
    "Breaker the Magical Warrior",
    "Mobius the Frost Monarch",
    "Jinzo",
    "Royal Decree",
    "Smashing Ground",
    "Fissure",
    "Nobleman of Crossout",
    "Book of Moon",
    "Sakuretsu Armor",
    "Mirror Force",
    "Bottomless Trap Hole",
    "Waboku",
    "Enemy Controller",
    "D.D. Warrior Lady",
    "Banisher of the Radiance",
    "Kycoo the Ghost Destroyer",
    "Ceasefire",
    "Torrential Tribute",
    "Compulsory Evacuation Device",
  ],
  MR2: [
    "Mystical Space Typhoon",
    "Cosmic Cyclone",
    "Twin Twisters",
    "Royal Decree",
    "Effect Veiler",
    "D.D. Crow",
    'Maxx "C"',
    "Book of Moon",
    "Forbidden Chalice",
    "Bottomless Trap Hole",
    "Compulsory Evacuation Device",
    "Dimensional Prison",
    "Torrential Tribute",
    "Dark Hole",
    "Raigeki",
    "Cyber Dragon",
    "Enemy Controller",
    "Dust Tornado",
    "Mirror Force",
    "Jinzo",
  ],
  MR5: [
    "Ash Blossom & Joyous Spring",
    "Effect Veiler",
    "Infinite Impermanence",
    'Maxx "C"',
    "Nibiru, the Primal Being",
    "Droll & Lock Bird",
    "Ghost Belle & Haunted Mansion",
    "D.D. Crow",
    "Called by the Grave",
    "Cosmic Cyclone",
    "Twin Twisters",
    "Harpie's Feather Duster",
    "Lightning Storm",
    "Dark Ruler No More",
    "Forbidden Droplet",
    "Raigeki",
    "Book of Moon",
    "Ghost Ogre & Snow Rabbit",
    "Red Reboot",
    "Artifact Lancea",
  ],
});

const BACKROW_HATE_NAMES = new Set([
  "Mystical Space Typhoon",
  "Dust Tornado",
  "Heavy Storm",
  "Harpie's Feather Duster",
  "Cosmic Cyclone",
  "Twin Twisters",
  "Lightning Storm",
  "Breaker the Magical Warrior",
  "Mobius the Frost Monarch",
  "Jinzo",
  "Royal Decree",
  "Red Reboot",
  "Night Beam",
  "Galaxy Cyclone",
]);

const GOING_SECOND_TECH_NAMES = new Set([
  "Lightning Storm",
  "Dark Ruler No More",
  "Forbidden Droplet",
  "Raigeki",
  "Dark Hole",
  "Evenly Matched",
  "Cyber Dragon",
  "Nibiru, the Primal Being",
  "Harpie's Feather Duster",
  "Heavy Storm",
]);

const DEFENSIVE_TRAP_NAMES = new Set([
  "Mirror Force",
  "Sakuretsu Armor",
  "Dimensional Prison",
  "Bottomless Trap Hole",
  "Compulsory Evacuation Device",
  "Torrential Tribute",
  "Waboku",
  "Threatening Roar",
  "Book of Moon",
  "Enemy Controller",
  "Solemn Judgment",
  "Solemn Strike",
  "Solemn Warning",
  "Infinite Impermanence",
]);

function hashSeed(str) {
  let h = 2166136261 >>> 0;
  const s = String(str || "boss");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

function makeRng(seed) {
  let x = (seed >>> 0) || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 1000000) / 1000000;
  };
}

export function createBanLimitLookup(banlist, banMode = "TCG") {
  if (!banMode || banMode === "OFF") return () => 3;
  const limits = banlist?.lists?.[banMode]?.limits;
  if (!limits) return () => 3;
  return (card) => {
    if (!card) return 3;
    const official = limits[String(deckCode(card))];
    if (official !== undefined) return official;
    const byCid = limits[String(card.id)];
    if (byCid !== undefined) return byCid;
    if (card.artId && limits[String(card.artId)] !== undefined) {
      return limits[String(card.artId)];
    }
    return 3;
  };
}

export function isExtraDeckCard(card) {
  const ft = (card?.frameType || "").toLowerCase();
  return Boolean(card?.isExtra) || ["fusion", "synchro", "xyz", "link"].includes(ft);
}

/**
 * Deterministically synthesizes a legal 15-card era-authentic Side Deck for any CPU Boss.
 * Respects <= 3 total copies across Main+Extra+Side and optional active banlist limits.
 */
export function synthesizeBossSideDeck(cpuSpec, mainCards = [], extraCards = [], byName, getBanLimit = null) {
  const era = inferBossNativeEra(cpuSpec, [...mainCards, ...extraCards]);
  const poolNames = ERA_SIDE_POOLS[era] || ERA_SIDE_POOLS.MR5;

  const existingCounts = new Map();
  for (const c of [...mainCards, ...extraCards]) {
    if (!c?.id) continue;
    existingCounts.set(c.id, (existingCounts.get(c.id) || 0) + 1);
  }

  const resolvedPool = [];
  const seenIds = new Set();
  for (const name of poolNames) {
    const card = resolveCardByName(byName, name);
    if (!card || seenIds.has(card.id)) continue;
    seenIds.add(card.id);
    const banMax = typeof getBanLimit === "function" ? Number(getBanLimit(card)) : 3;
    const cap = Math.max(0, Math.min(3, Number.isFinite(banMax) ? banMax : 3));
    const cur = existingCounts.get(card.id) || 0;
    if (cur < cap) {
      resolvedPool.push({ card, cap });
    }
  }

  // Deterministic slight shuffle keeping era staples varied across bosses
  const rng = makeRng(hashSeed(cpuSpec?.id || cpuSpec?.name || era));
  const shuffled = resolvedPool.slice();
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  // Pass 1: 1 copy of each diverse tech; Pass 2: up to 2nd copy of top techs until 15 cards
  const side = [];
  const sideCounts = new Map();
  for (let pass = 1; pass <= 2 && side.length < 15; pass++) {
    for (const { card, cap } of shuffled) {
      if (side.length >= 15) break;
      const inMain = existingCounts.get(card.id) || 0;
      const inSide = sideCounts.get(card.id) || 0;
      if (inSide >= pass) continue;
      if (inMain + inSide >= cap) continue;
      side.push(card);
      sideCounts.set(card.id, inSide + 1);
    }
  }

  // Pass 3 fallback if heavy banlist trimmed pool: allow 3rd legal copy
  if (side.length < 15) {
    for (const { card, cap } of shuffled) {
      while (side.length < 15) {
        const inMain = existingCounts.get(card.id) || 0;
        const inSide = sideCounts.get(card.id) || 0;
        if (inMain + inSide >= cap) break;
        side.push(card);
        sideCounts.set(card.id, inSide + 1);
      }
      if (side.length >= 15) break;
    }
  }

  return side;
}

function scoreSideCardUtility(card, oppTelemetry, goingFirstNext) {
  const mem = oppTelemetry || {};
  const name = card?.name || "";
  const roles = getCardRoles(card);
  const ft = (card?.frameType || "").toLowerCase();

  const heavyBackrow = (mem.setBackrows || 0) >= 2 || (mem.trapsActivated || 0) >= 1 || (mem.battleTrapsRevealed || 0) >= 1;
  const heavyCombo = (mem.specialSummons || 0) >= 3 || (mem.comboPlays || 0) >= 3;
  const heavyAggro = (mem.aggroPlays || 0) >= 2 || ((mem.summons || 0) >= 2 && (mem.setBackrows || 0) === 0);
  const zeroBackrow = (mem.setBackrows || 0) === 0 && (mem.trapsActivated || 0) === 0;

  let score = 200;

  if (BACKROW_HATE_NAMES.has(name)) {
    if (heavyBackrow) score += 880;
    else if (zeroBackrow) score -= 420;
    else score += 120;
  }

  if (roles.isHandtrap) {
    if (heavyCombo) score += 860;
    else score += 180;
    if (!goingFirstNext) score += 220;
  }

  if (roles.isBoardBreaker || GOING_SECOND_TECH_NAMES.has(name)) {
    if (!goingFirstNext) {
      score += heavyCombo || heavyAggro || heavyBackrow ? 680 : 320;
    } else {
      score -= 450;
    }
  }

  if (DEFENSIVE_TRAP_NAMES.has(name) || (ft === "trap" && (roles.isRemoval || roles.isOmniNegate || roles.isFloodgate))) {
    if (heavyAggro) score += 620;
    if (goingFirstNext) score += 240;
    else if (!roles.isHandtrap) score -= 180;
  }

  if (roles.isFloodgate) {
    if (goingFirstNext) score += 320;
    if (heavyCombo) score += 360;
  }

  if (name === "Called by the Grave" || name === "D.D. Crow" || name === "Ghost Belle & Haunted Mansion") {
    if ((mem.handtrapsRevealed || 0) >= 1 || heavyCombo) score += 480;
  }

  return score;
}

function scoreMainKeepUtility(card, oppTelemetry, goingFirstNext, deckPlan, aceCardName) {
  const name = card?.name || "";
  if (aceCardName && name === aceCardName) return 9999;
  if (isProtectedPiece(deckPlan, name)) return 9999;

  const roles = getCardRoles(card);
  const planScore = deckPlan?.scores?.get(name) || 0;
  const isRouteCore =
    planScore >= 80 ||
    deckPlan?.tactics?.lead === name ||
    deckPlan?.tactics?.partner === name ||
    Boolean(deckPlan?.extraProfile?.namedFusionMaterials?.has(name));

  if (isRouteCore) return 2600 + planScore;
  if (roles.isStarter || roles.isExtender || roles.isDraw) return 1900;
  if (card?.frameType === "ritual" || (card?.frameType === "spell" && (card?.race === "Ritual" || /fusion summon/i.test(card?.desc || "")))) {
    return 2400;
  }

  // Tech / standalone cards can be swapped out when mismatched to opponent's observed strategy.
  let keep = scoreSideCardUtility(card, oppTelemetry, goingFirstNext);
  if (roles.isSearcher) keep += 450;
  if (roles.isOmniNegate) keep += 380;
  if (card?.frameType !== "spell" && card?.frameType !== "trap" && Number(card?.atk || 0) >= 2400) {
    keep += 320;
  }
  return keep;
}

/**
 * Performs Zero-Cheat 1-for-1 AI Counter-Siding between Bo3 games.
 * Strictly preserves exact Main Deck, Extra Deck, and Side Deck lengths.
 */
export function computeAiSideSwap({
  mainCards = [],
  extraCards = [],
  sideCards = [],
  oppTelemetry = null,
  goingFirstNext = true,
  deckPlan = null,
  aceCardName = "",
  maxSwaps = 5,
} = {}) {
  const nextMain = [...mainCards];
  const nextExtra = [...extraCards];
  const nextSide = [...sideCards];
  if (!nextSide.length) {
    return { mainCards: nextMain, extraCards: nextExtra, sideCards: nextSide, swapCount: 0 };
  }

  const scoredSide = nextSide
    .map((card, idx) => ({
      card,
      idx,
      isExtra: isExtraDeckCard(card),
      inScore: scoreSideCardUtility(card, oppTelemetry, goingFirstNext),
    }))
    .sort((a, b) => b.inScore - a.inScore);

  const usedSideIndices = new Set();
  const usedMainIndices = new Set();
  const usedExtraIndices = new Set();
  let swapCount = 0;

  for (const cand of scoredSide) {
    if (swapCount >= maxSwaps) break;
    if (cand.inScore < 420) continue;

    const targetList = cand.isExtra ? nextExtra : nextMain;
    const usedSet = cand.isExtra ? usedExtraIndices : usedMainIndices;
    if (!targetList.length) continue;

    let worstIdx = -1;
    let worstKeep = Infinity;
    for (let i = 0; i < targetList.length; i++) {
      if (usedSet.has(i)) continue;
      const cur = targetList[i];
      if (cur?.id === cand.card?.id) continue;
      const keep = scoreMainKeepUtility(cur, oppTelemetry, goingFirstNext, deckPlan, aceCardName);
      if (keep < worstKeep) {
        worstKeep = keep;
        worstIdx = i;
      }
    }

    if (worstIdx >= 0 && cand.inScore > worstKeep + 180) {
      const outCard = targetList[worstIdx];
      targetList[worstIdx] = cand.card;
      nextSide[cand.idx] = outCard;
      usedSideIndices.add(cand.idx);
      usedSet.add(worstIdx);
      swapCount++;
    }
  }

  return {
    mainCards: nextMain,
    extraCards: nextExtra,
    sideCards: nextSide,
    swapCount,
  };
}

/**
 * Decides whether an AI deck prefers to go "first" or "second" after winning the Coin Toss
 * or losing the previous game in a Bo3 match.
 */
export function decideAiTurnOrder(deckPlan) {
  const preferSecond = Boolean(
    deckPlan?.arena?.preferSecond ??
      deckPlan?.preferSecond ??
      (deckPlan?.style === "otk"),
  );
  return preferSecond ? "second" : "first";
}
