import { familyValue } from "./ai_family_plans.js";
import { isProtectedPiece, routeValue, holdEffect } from "./ai_archetypes.js";
/**
 * Tactical OCGCore AI Responder for Yu-Gi-Oh! WCT 2006 HD.
 * Handles every OcgMessageType prompt cleanly with zero MSG_RETRY failures,
 * loop protection, exact SELECT_SUM subset solving, Battle Replay awareness,
 * and smart Chain / Battle / Removal heuristics.
 */

import { arenaBonus } from "./arena_strategy.js";
import { planBonus, genericSynergyBonus } from "./ai_deck_plan.js";
import { searchMainPhase, scoreSearchPosition } from "./ai_search.js";
import { getTacticalModifiers } from "./boss_profiles.js";
import {
  OcgDuelMode,
  OcgLocation,
  OcgMessageType,
  OcgPosition,
  OcgResponseType,
  SelectBattleCMDAction,
  SelectIdleCMDAction,
  parseFieldPlaceMask,
  pickValidAnnounceCard,
} from "./ocg_engine.js";
import {
  getCardRoles,
  getGyDiscardAdjustment,
  evaluateChainThreatScore,
  shouldFireHandtrapNow,
  inspectMonsterComboReadiness,
} from "./ai_roles.js";
import {
  getComboActivationBonus,
  getComboNormalSummonBonus,
  getComboSpecialSummonAdvice,
  getComboSelectCardBonus,
  getComboChainBonus,
  getComboAttackBonus,
} from "./ai_combos.js";

// ============================================================================
// Toggleable AI Debug & Explainability System (Default: OFF — Zero UI impact)
// ============================================================================
let aiDebugEnabled = false;
let aiDebugLogger = (line) => console.log(line);
const lastDecisionTraceByEngine = new WeakMap();

export function setAiDebugMode(enabled, logger = null) {
  aiDebugEnabled = Boolean(enabled);
  if (typeof logger === "function") {
    aiDebugLogger = logger;
  } else if (logger === null) {
    aiDebugLogger = (line) => console.log(line);
  }
}

export function isAiDebugEnabled(engine = null) {
  if (engine?._searchOnly || engine?._replaying) return false;
  return Boolean(aiDebugEnabled || engine?.aiDebug || globalThis.WCT_AI_DEBUG);
}

export function getLastAiDecisionTrace(engine) {
  return engine ? (lastDecisionTraceByEngine.get(engine) || null) : null;
}

export function normalizeBoardScore(rawScore) {
  const n = Number(rawScore);
  if (!Number.isFinite(n)) return 50;
  if (n >= 28000) return 99;
  if (n <= -14000) return 5;
  const mapped = 50 + Math.round(48 * Math.tanh(n / 2800));
  return Math.max(1, Math.min(98, mapped));
}

function recordAiDecisionTrace(engine, trace) {
  if (!engine || engine._searchOnly || engine._replaying) return;
  const lines = [
    `[AI] Board state: ${trace.boardState}`,
    `[AI] Current board score: ${trace.boardScore}`,
    `[AI] Candidate combo score: ${trace.candidateScore}`,
    `[AI] Resource cost: ${trace.resourceCost}`,
    `[AI] Decision: ${trace.decision}`,
    `[AI] Reason: ${trace.reason}`,
  ];
  const full = { ...trace, lines };
  lastDecisionTraceByEngine.set(engine, full);
  if (isAiDebugEnabled(engine)) {
    for (const line of lines) aiDebugLogger(line);
  }
}

// ============================================================================
// Zero-Cheat Public Card Masking (Never inspect hidden opponent card identity)
// ============================================================================
const UNKNOWN_OPP_MONSTER = Object.freeze({
  id: 0,
  artId: 0,
  name: "",
  desc: "",
  atk: 1200,
  def: 1200,
  level: 4,
  frameType: "effect",
});

const UNKNOWN_OPP_ST = Object.freeze({
  id: 0,
  artId: 0,
  name: "",
  desc: "",
  atk: null,
  def: null,
  level: null,
  frameType: "trap",
});

export function isHiddenOpponentCard(viewerSide, item) {
  if (!item || typeof item.controller !== "number" || item.controller === viewerSide) return false;
  const loc = item.location;
  const pos = item.position ?? 0;
  if (loc === OcgLocation.HAND || loc === OcgLocation.DECK) return true;
  if (loc === OcgLocation.EXTRA && (pos & OcgPosition.FACEUP) === 0) return true;
  if (
    (loc === OcgLocation.MZONE ||
      loc === OcgLocation.SZONE ||
      loc === OcgLocation.FZONE ||
      loc === OcgLocation.REMOVED) &&
    (pos & OcgPosition.FACEDOWN) !== 0
  ) {
    return true;
  }
  return false;
}

function getPublicCardInfo(engine, viewerSide, item) {
  if (!item) return null;
  if (isHiddenOpponentCard(viewerSide, item)) {
    return item.location === OcgLocation.MZONE ? UNKNOWN_OPP_MONSTER : UNKNOWN_OPP_ST;
  }
  return getCardInfo(engine, item.code);
}

const OFFENSIVE_HINTS = new Set([502, 503, 505, 507, 520, 522, 523, 528, 530, 570, 575]);
const COST_MATERIAL_HINTS = new Set([500, 501, 511, 512, 513, 519, 531, 532, 533]);
const FRIENDLY_HINTS = new Set([506, 508, 509, 510, 518, 521, 534, 578]);

const SINGLE_OPP_MON_DISRUPTIONS = new Set([
  "Compulsory Evacuation Device",
  "Book of Moon",
  "Infinite Impermanence",
  "Effect Veiler",
  "Ring of Destruction",
  "Sakuretsu Armor",
  "Offerings to the Doomed",
  "Raigeki Break",
  "Phoenix Wing Wind Blast",
  "Snatch Steal",
  "Change of Heart",
  "Brain Control",
  "Enemy Controller",
  "Bottomless Trap Hole",
  "Trap Hole",
]);

const SINGLE_OPP_ST_REMOVALS = new Set([
  "Mystical Space Typhoon",
  "Dust Tornado",
  "Cosmic Cyclone",
  "Twin Twisters",
  "Stamping Destruction",
  "Galaxy Cyclone",
  "Twister",
]);

// Limit this to dedicated removal. Double Cyclone, for example, requires an own target.
function isBackrowRemoval(card) {
  return SINGLE_OPP_ST_REMOVALS.has(card?.name) ||
    card?.name === "Breaker the Magical Warrior" ||
    /^Target 1 Spell\/Trap (?:Card )?on the field; (?:destroy|banish) (?:that target|it)\.?$/i.test(card?.desc || "");
}

function missingSummonSupport(engine, player, card) {
  return card?.name === "Mystical Beast of Serket" &&
    !engine.players[player].backrow.some(s => s && !s.faceDown && s.card?.name === "Temple of the Kings");
}

function selfDestructsInDefense(card) {
  return /if this card is in face-up defense position, destroy (it|this card)/i.test(card?.desc || "");
}

const REVIVAL_SPELLS = new Set(["Monster Reborn", "Premature Burial", "Call of the Haunted"]);

function lacksRevivalTarget(engine, player, card) {
  if (!REVIVAL_SPELLS.has(card?.name)) return false;
  const sides = card.name === "Monster Reborn" ? [player, 1 - player] : [player];
  return !sides.some(p => engine.players[p].graveyard.some(c =>
    engine.isMonsterCard(c) && !missingSummonSupport(engine, player, c)));
}

// Evaluate true tactical protection/disruption value of a monster slot beyond raw ATK.
function getMonsterTacticalProfile(slot, isOwn = true) {
  if (!slot || slot.faceDown || (!isOwn && slot._maskedHidden)) {
    return { tacticalBonus: 0, protectionScore: 0, disruptionScore: 0, isTowerOrBoss: false, materialBonus: 0 };
  }
  const card = slot.card;
  const roles = getCardRoles(card);
  const materialBonus = roles.isMaterialBonus ? 520 : 0;
  // A monster whose effects are negated on the field (STATUS_DISABLED / STATUS_FORBIDDEN)
  // loses active protection/disruption/tower value and becomes cheap Link/Xyz/Tribute fodder.
  if (slot.disabled) {
    return { tacticalBonus: 0, protectionScore: 0, disruptionScore: 0, isTowerOrBoss: false, materialBonus };
  }
  const desc = String(card?.desc || "").toLowerCase();
  const overlays = slot.overlayCards?.length ?? 0;

  let protectionScore = 0;
  let disruptionScore = 0;

  if (roles.isOmniNegate) {
    const needsDetach = /detach \d+/i.test(desc);
    if (!needsDetach || overlays > 0) disruptionScore += 1350;
  }
  if (roles.isFloodgate) {
    disruptionScore += 1050;
  }
  if (roles.isAttackFloodgate) {
    protectionScore += 700;
  }
  if (roles.isQuickProtection) {
    const needsDetach = /detach \d+[^.]*(?:unaffected|cannot be destroyed)/i.test(desc);
    if (!needsDetach || overlays > 0) {
      protectionScore += (needsDetach ? 1250 : 850) + Math.min(2, overlays) * 220;
    }
  } else if (roles.isBattleSafe) {
    protectionScore += 420;
  }
  if (roles.isQuickDisruption && !roles.isOmniNegate) {
    const needsDetach = /detach \d+/i.test(desc);
    if (!needsDetach || overlays > 0) disruptionScore += 780;
  }
  // Public Xyz overlay units that grant a detach pop/negate (e.g. Heavy Freight Train Derricrane under Super Dora).
  if (overlays > 0 && Array.isArray(slot.overlayCards) && /quick effect|during either player's turn/i.test(desc)) {
    for (const oc of slot.overlayCards) {
      const or = getCardRoles(oc);
      if (or.isMaterialBonus && /destroy|banish|negate/i.test(oc?.desc || "")) {
        disruptionScore += 720;
      }
    }
  }

  const floaterBonus = roles.isFloater ? 240 : 0;
  const tacticalBonus = protectionScore + disruptionScore + floaterBonus;
  const isTowerOrBoss =
    roles.isOmniNegate ||
    roles.isFloodgate ||
    protectionScore >= 850 ||
    disruptionScore >= 1000 ||
    ELITE_EXTRA_BOSSES.has(card?.name);

  return { tacticalBonus, protectionScore, disruptionScore, isTowerOrBoss, materialBonus };
}

// Use the same price when planning a summon and when OCGCore asks for the actual tributes.
function tributeCost(card, atk, def, defending, slot = null) {
  const roles = getCardRoles(card);
  const body = defending ? Math.max(atk, def) : atk;
  const prof = slot ? getMonsterTacticalProfile(slot, true) : null;
  const protection =
    roles.isOmniNegate ? 3500 :
    (roles.isFloodgate || card?.name === "Jinzo") ? 2000 :
    (prof?.protectionScore >= 850) ? 2600 :
    (prof?.disruptionScore >= 700) ? 1600 : 0;
  return Math.max(0, body + protection + getGyDiscardAdjustment(card));
}

function worthSummoning(engine, player, board, card, setting) {
  if (missingSummonSupport(engine, player, card)) return false;
  if (!(card?.level >= 5)) return true;
  if (!setting && /^You can Normal Summon (?:or Set )?this card without Tributing/i.test(card.desc || "")) return true;
  // Mandatory Monarch effects can target their own summoner on an empty board.
  const forcedRemoval = /tribute summoned: target 1 (monster|card) on the field; (?:destroy|banish|place|return)/i.exec(card.desc || "");
  if (forcedRemoval && !board.oppCount &&
      (forcedRemoval[1].toLowerCase() === "monster" || !board.oppStCount)) return false;
  const required = card.level >= 7 ? 2 : 1;
  const costs = board.ownMonAtks.map(m => tributeCost(m.card, m.atk,
    engine.getStat(player, m.zone, "def") ?? m.card?.def ?? 0, m.faceDown || m.pos === "DEF",
    engine.players[player]?.monsters?.[m.zone]));
  costs.sort((a, b) => a - b);
  const loss = costs.slice(0, required).reduce((sum, value) => sum + value, 0);
  if (!loss) return true;
  // A Set cannot attack or apply a face-up effect, even if its printed ATK is high.
  if (setting) return loss < 1500 && Number(card.def || 0) > loss;
  const payoff = (forcedRemoval || (card.name === "Mobius the Frost Monarch" && board.oppStCount)) ? 800 : 0;
  return Number(card.atk || 0) + payoff > loss + (board.hasStrongLead && !board.oppCount ? 399 : 0);
}

function lacksBackrowTarget(engine, player, card, location) {
  if (!isBackrowRemoval(card)) return false;
  const opponent = engine.players[1 - player];
  return ![...opponent.backrow, opponent.fieldSpell].some(slot => {
    if (!slot) return false;
    if (card.name === "Galaxy Cyclone") return !!slot.faceDown === (location !== OcgLocation.GRAVE);
    if (card.name === "Twister") return !slot.faceDown;
    return true;
  });
}

const SELF_CHAIN_NEGATE_OR_DISRUPT = new Set([
  "Solemn Judgment",
  "Solemn Strike",
  "Solemn Warning",
  "Magic Jammer",
  "Seven Tools of the Bandit",
  "Ash Blossom & Joyous Spring",
  "Ghost Belle & Haunted Mansion",
  "Called by the Grave",
  "Infinite Impermanence",
  "Effect Veiler",
  "Baronne de Fleur",
  "Borreload Savage Dragon",
  "Apollousa, Bow of the Goddess",
  "Cyber Dragon Infinity",
  "Mystical Space Typhoon",
  "Dust Tornado",
  "Cosmic Cyclone",
  "Twin Twisters",
  "Compulsory Evacuation Device",
  "Book of Moon",
  "Raigeki Break",
  "Phoenix Wing Wind Blast",
  "Ring of Destruction",
]);

const FRIENDLY_TARGET_SPELLS = new Set([
  "Monster Reborn",
  "Call of the Haunted",
  "Premature Burial",
  "Book of Life",
  "Rush Recklessly",
  "Megamorph",
  "United We Stand",
  "Mage Power",
  "Axe of Despair",
  "Horn of the Unicorn",
  "Malevolent Nuzzler",
  "Limiter Removal",
]);

function isOffensiveCardDesc(card) {
  const d = (card?.desc || "").toLowerCase();
  return (
    d.includes("destroy") ||
    d.includes("banish") ||
    d.includes("return it to the hand") ||
    d.includes("return them to the hand") ||
    d.includes("to the hand") ||
    d.includes("face-down defense") ||
    d.includes("negate its effects") ||
    d.includes("negate the effects") ||
    d.includes("take control")
  );
}

function scoreCardKeepValue(engine, c, info) {
  const isFieldMon = c.location === OcgLocation.MZONE;
  const isHand = c.location === OcgLocation.HAND;
  const isGrave = c.location === OcgLocation.GRAVE;
  if (isGrave) return 100 + (info?.atk ?? 0) * 0.1;
  const slot = isFieldMon ? engine.players?.[c.controller]?.monsters?.[c.sequence] : null;
  const stat = isFieldMon ? (engine.getStat(c.controller, c.sequence, "atk") ?? (info?.atk || 0)) : (info?.atk || 0);
  const defStat = isFieldMon ? (engine.getStat(c.controller, c.sequence, "def") ?? (info?.def || 0)) : (info?.def || 0);
  const effBody = isFieldMon && slot?.pos === "DEF" ? Math.max(stat, defStat * 0.85) : stat;
  const monVal = engine.isMonsterCard(info) ? (effBody * 1.2 + (info?.level || 1) * 40) : 450;
  if (isHand && isProtectedPiece(engine.aiPlans?.[c.controller], info?.name)) return 30000;
  const gyAdj = (isHand || isFieldMon) ? getGyDiscardAdjustment(info) : 0;
  const prof = slot ? getMonsterTacticalProfile(slot, c.controller === engine.pendingPrompt?.player) : null;
  const bossKeep = prof ? (prof.protectionScore * 1.4 + prof.disruptionScore * 1.3 - prof.materialBonus) : 0;
  return monVal + (isFieldMon ? 1400 : (isHand ? 200 : 600)) + gyAdj + bossKeep;
}
const BENEFICIAL_CHAIN_NAMES = new Set([
  "Mirror Force",
  "Torrential Tribute",
  "Sakuretsu Armor",
  "Bottomless Trap Hole",
  "Ring of Destruction",
  "Call of the Haunted",
  "Dust Tornado",
  "Mystical Space Typhoon",
  "Book of Moon",
  "Enemy Controller",
  "Solemn Judgment",
  "Magic Cylinder",
  "Trap Hole",
  "Waboku",
  "Compulsory Evacuation Device",
  "Magic Jammer",
  "Seven Tools of the Bandit",
  "Ceasefire",
  "Rush Recklessly",
  "Trap Dustshoot",
  "Royal Decree",
  "Phoenix Wing Wind Blast",
  "Raigeki Break",
  "Palladium Oracle Mahad",
]);

const MASS_SELF_HAZARD_CARDS = new Set([
  "Dark Hole",
  "Heavy Storm",
  "Torrential Tribute",
]);

const ELITE_EXTRA_BOSSES = new Set([
  "Baronne de Fleur",
  "Borreload Savage Dragon",
  "Apollousa, Bow of the Goddess",
  "Cyber Dragon Infinity",
  "Accesscode Talker",
  "Divine Arsenal AA-ZEUS - Sky Thunder",
  "Chaos Angel",
  "Cosmic Quasar Dragon",
  "Shooting Quasar Dragon",
  "Cosmic Blazar Dragon",
  "Red Supernova Dragon",
  "Crystal Wing Synchro Dragon",
  "Blue-Eyes Chaos MAX Dragon",
  "Number 38: Hope Harbinger Dragon Titanic Galaxy",
  "Number 81: Superdreadnought Rail Cannon Super Dora",
  "Superdreadnought Rail Cannon Juggernaut Liebe",
  "Red-Eyes Dark Dragoon",
  "Destiny HERO - Destroyer Phoenix Enforcer",
  "Masked HERO Dark Law",
  "Firewall Dragon Darkfluid - Neo Tempest Terahertz",
]);

const PROTECTIVE_OR_DISRUPT_NAMES = new Set([
  "Baronne de Fleur",
  "Borreload Savage Dragon",
  "Apollousa, Bow of the Goddess",
  "Cyber Dragon Infinity",
  "Solemn Judgment",
  "Solemn Strike",
  "Solemn Warning",
  "Toon Terror",
  "Infinite Impermanence",
  "Effect Veiler",
  "Ash Blossom & Joyous Spring",
  "Ghost Ogre & Snow Rabbit",
  "Ghost Belle & Haunted Mansion",
  "Called by the Grave",
  "Mirror Force",
  "Torrential Tribute",
  "Bottomless Trap Hole",
  "Compulsory Evacuation Device",
  "Book of Moon",
  "Ring of Destruction",
  "Sakuretsu Armor",
  "Dominus Impulse",
]);

const HIGH_VALUE_GY_TARGETS = new Set([
  "Stardust Synchron",
  "Jet Synchron",
  "Doppelwarrior",
  "Malicious",
  "Destiny HERO - Malicious",
  "Grapha, Dragon Lord of Dark World",
  "Blue-Eyes White Dragon",
  "Dark Magician",
  "Red-Eyes Darkness Metal Dragon",
  "Eldlich the Golden Lord",
  "Sangan",
  "Witch of the Black Forest",
  "Treeborn Frog",
  "Plaguespreader Zombie",
  "Glow-Up Bulb",
]);

const FREE_ADVANTAGE_SPELLS = new Set([
  "Pot of Greed",
  "Graceful Charity",
  "Upstart Goblin",
  "Delinquent Duo",
  "Confiscation",
  "Pot of Prosperity",
  "Pot of Extravagance",
  "Pot of Desires",
  "Toon Table of Contents",
  "Toon Bookmark",
  "Terraforming",
  "Reinforcement of the Army",
  "Tuning",
  "Foolish Burial",
  "Harpie's Feather Duster",
]);

// Detect public face-up opponent floodgates / lingering guards blocking our attacks.
function inspectPublicCombatLocks(engine, selfSide) {
  const oppSide = 1 - selfSide;
  const oppP = engine.players?.[oppSide];
  const selfP = engine.players?.[selfSide];
  let hardBlockAll = false;
  let blockLevel4Plus = false;
  let blockAtk1500Plus = false;

  const oppGuard = engine._turnGuards?.[oppSide] || "";
  if (oppGuard === "Threatening Roar") hardBlockAll = true;

  const publicOppCards = [];
  for (const b of oppP?.backrow || []) {
    if (b && !b.faceDown && !b._maskedHidden && b.card) publicOppCards.push(b.card);
  }
  if (oppP?.fieldSpell && !oppP.fieldSpell.faceDown && !oppP.fieldSpell._maskedHidden && oppP.fieldSpell.card) {
    publicOppCards.push(oppP.fieldSpell.card);
  }
  if (selfP?.fieldSpell && !selfP.fieldSpell.faceDown && selfP.fieldSpell.card) {
    if (selfP.fieldSpell.card.name === "Mystic Mine") publicOppCards.push(selfP.fieldSpell.card);
  }
  for (const m of oppP?.monsters || []) {
    if (m && !m.faceDown && !m._maskedHidden && m.card) publicOppCards.push(m.card);
  }

  const ownMonCount = (selfP?.monsters || []).filter(Boolean).length;
  const oppMonCount = (oppP?.monsters || []).filter(Boolean).length;

  for (const c of publicOppCards) {
    const n = c.name || "";
    const d = String(c.desc || "").toLowerCase();
    if (n === "Swords of Revealing Light" || n === "Screen of Red") {
      hardBlockAll = true;
    } else if (n === "Mystic Mine" && ownMonCount > oppMonCount) {
      hardBlockAll = true;
    } else if (n === "Gravity Bind" || n === "Level Limit - Area B") {
      blockLevel4Plus = true;
    } else if (n === "Messenger of Peace") {
      blockAtk1500Plus = true;
    } else if (/monsters your opponent controls cannot declare an attack|your opponent's monsters cannot attack/i.test(d)) {
      hardBlockAll = true;
    }
  }

  return {
    hardBlockAll,
    blockLevel4Plus,
    blockAtk1500Plus,
    isAttackerBlocked(slot, atk) {
      if (hardBlockAll) return true;
      if (blockAtk1500Plus && atk >= 1500) return true;
      if (blockLevel4Plus) {
        const ft = (slot?.card?.frameType || "").toLowerCase();
        if (ft !== "xyz" && ft !== "link" && Number(slot?.card?.level || 0) >= 4) return true;
      }
      return false;
    },
  };
}

// Structured Zero-Cheat Opponent Threat Assessment (public state + public telemetry only).
export function assessOpponentThreats(engine, selfSide, boardBase = null) {
  const oppSide = 1 - selfSide;
  const oppP = engine.players?.[oppSide];
  const mem = engine.opponentMemory?.[oppSide];
  let primaryThreat = null;
  let primaryThreatScore = 0;
  let publicNegateCount = 0;
  let publicFloodgateCount = 0;
  let publicContinuousCount = 0;
  let publicStarterCount = 0;

  const consider = (name, score, kind) => {
    if (score > primaryThreatScore) {
      primaryThreatScore = score;
      primaryThreat = { name, score, kind };
    }
  };

  for (let z = 0; z < 7; z++) {
    const m = oppP?.monsters?.[z];
    if (!m || m.faceDown || m.disabled || m._maskedHidden) continue;
    const c = m.card;
    const r = getCardRoles(c);
    const atk = engine.getStat(oppSide, z, "atk") ?? (Number(c?.atk) || 0);
    const def = engine.getStat(oppSide, z, "def") ?? (Number(c?.def) || 0);
    const prof = getMonsterTacticalProfile(m, false);
    if (r.isOmniNegate) publicNegateCount++;
    if (r.isFloodgate || r.isAttackFloodgate) publicFloodgateCount++;
    if (r.isStarter || r.isExtender) publicStarterCount++;
    const sc = Math.max(atk, m.pos === "DEF" ? def : 0) + prof.tacticalBonus;
    if (prof.isTowerOrBoss || atk >= 2400) {
      consider(c?.name || "Opponent Boss", sc, r.isOmniNegate ? "NEGATE_BOSS" : r.isFloodgate ? "FLOODGATE_MONSTER" : "BOSS_MONSTER");
    }
  }

  for (const slot of [...(oppP?.backrow || []), oppP?.fieldSpell]) {
    if (!slot || slot.faceDown || slot.disabled || slot._maskedHidden || !slot.card) continue;
    const c = slot.card;
    const r = getCardRoles(c);
    const race = String(c.race || "").toLowerCase();
    if (race === "continuous" || race === "field") publicContinuousCount++;
    if (r.isOmniNegate) {
      publicNegateCount++;
      consider(c.name, 2600, "NEGATE_BACKROW");
    }
    if (r.isFloodgate || r.isAttackFloodgate) {
      publicFloodgateCount++;
      consider(c.name, 2500, "FLOODGATE");
    }
  }

  for (const g of oppP?.graveyard || []) {
    if (!g) continue;
    const r = getCardRoles(g);
    if (r.isStarter || r.isExtender) publicStarterCount++;
  }

  const unknownBackrow = boardBase?.oppHiddenStCount ?? (oppP?.backrow || []).filter((b) => b && (b.faceDown || b._maskedHidden)).length;
  const backrowDanger = unknownBackrow * 260 + (mem?.battleTrapsRevealed ? 380 : 0);
  const lethalDanger = Boolean(boardBase && boardBase.visibleAttack >= boardBase.ownLp && boardBase.ownCount === 0);
  const totalDanger = primaryThreatScore + publicNegateCount * 600 + publicFloodgateCount * 550 + backrowDanger + (lethalDanger ? 4000 : 0);

  const threatLevel =
    (lethalDanger || totalDanger >= 4200) ? "CRITICAL" :
    totalDanger >= 2600 ? "HIGH" :
    totalDanger >= 1200 ? "MODERATE" : "LOW";

  return {
    threatLevel,
    primaryThreat,
    publicNegateCount,
    publicFloodgateCount,
    publicContinuousCount,
    unknownBackrow,
    publicStarterCount,
    lethalDanger,
  };
}

function evaluateBoardState(engine, selfSide, drawn = 0, prompt = engine.pendingPrompt) {
  const oppSide = 1 - selfSide;
  const selfP = engine.players[selfSide];
  const oppP = engine.players[oppSide];
  const locks = inspectPublicCombatLocks(engine, selfSide);

  let ownAtkSum = 0;
  let maxOwnAtk = 0;
  let ownCount = 0;
  let ownFaceUpCount = 0;
  let ownAttackReadyAtk = 0;
  let ownTacticalBonus = 0;
  let ownLiveNegates = 0;
  let ownLiveProtections = 0;
  let ownBossCount = 0;
  const ownMonAtks = [];
  for (let z = 0; z < 7; z++) {
    const m = selfP.monsters[z];
    if (!m) continue;
    ownCount++;
    const atk = m.faceDown ? (Number(m.card?.atk) || 0) : (engine.getStat(selfSide, z, "atk") ?? (Number(m.card?.atk) || 0));
    const def = m.faceDown ? (Number(m.card?.def) || 0) : (engine.getStat(selfSide, z, "def") ?? (Number(m.card?.def) || 0));
    const prof = getMonsterTacticalProfile(m, true);
    ownMonAtks.push({
      zone: z,
      atk,
      def,
      faceDown: Boolean(m.faceDown),
      pos: m.pos,
      card: m.card,
      tacticalBonus: prof.tacticalBonus,
      isTowerOrBoss: prof.isTowerOrBoss,
      materialCost: atk + prof.protectionScore * 1.35 + prof.disruptionScore * 1.25 - prof.materialBonus,
    });
    if (!m.faceDown) {
      ownFaceUpCount++;
      ownAtkSum += Math.max(0, atk);
      maxOwnAtk = Math.max(maxOwnAtk, atk);
      ownTacticalBonus += prof.tacticalBonus;
      if (prof.isTowerOrBoss) ownBossCount++;
      if (prof.protectionScore >= 700) ownLiveProtections++;
      if (!m.disabled && getCardRoles(m.card).isOmniNegate && (!/detach \d+/i.test(m.card?.desc || "") || (m.overlayCards?.length || 0) > 0)) {
        ownLiveNegates++;
      }
      if ((m.pos === "ATK" || m.card?.frameType === "link") && !locks.isAttackerBlocked(m, atk) && !cannotAttack(m.card)) {
        ownAttackReadyAtk += Math.max(0, atk);
      }
    }
  }

  let visibleAttack = 0;
  let oppAtkSum = 0;
  let maxOppAtk = 0;
  let maxOppFaceUpAtk = 0;
  let oppCount = 0;
  let oppFaceUpCount = 0;
  let oppTacticalBonus = 0;
  let oppBossOrFloodgateCount = 0;
  for (let z = 0; z < 7; z++) {
    const m = oppP.monsters[z];
    if (!m) continue;
    oppCount++;
    if (m.faceDown || m._maskedHidden) {
      maxOppAtk = Math.max(maxOppAtk, 1400);
      oppAtkSum += 1000;
    } else {
      oppFaceUpCount++;
      const atk = engine.getStat(oppSide, z, "atk") ?? (Number(m.card?.atk) || 0);
      const isDef = m.pos === "DEF" && m.card?.frameType !== "link";
      const threatVal = isDef ? (engine.getStat(oppSide, z, "def") ?? 0) : atk;
      if (!isDef && !cannotAttack(m.card)) visibleAttack += Math.max(0, atk);
      oppAtkSum += Math.max(0, atk);
      maxOppFaceUpAtk = Math.max(maxOppFaceUpAtk, atk);
      maxOppAtk = Math.max(maxOppAtk, threatVal);
      const oppProf = getMonsterTacticalProfile(m, false);
      oppTacticalBonus += oppProf.tacticalBonus;
      if (oppProf.isTowerOrBoss) oppBossOrFloodgateCount++;
    }
  }

  const ownStCount = selfP.backrow.filter(Boolean).length + (selfP.fieldSpell ? 1 : 0);
  const ownSetTrapCount = selfP.backrow.filter((b) => b && b.faceDown).length;
  const oppStCount = oppP.backrow.filter(Boolean).length + (oppP.fieldSpell ? 1 : 0);
  const oppHiddenStCount = oppP.backrow.filter((b) => b && (b.faceDown || b._maskedHidden)).length;
  let oppThreatStCount = oppHiddenStCount;
  for (const slot of [...oppP.backrow, oppP.fieldSpell]) {
    if (!slot || slot.faceDown || slot.disabled || slot._maskedHidden) continue;
    const sc = slot.card;
    if (!sc) continue;
    if (sc.name === "Numeron Network") continue;
    const sr = getCardRoles(sc);
    if (sr.isOmniNegate || sr.isFloodgate || sr.isAttackFloodgate) oppBossOrFloodgateCount++;
    const sd = String(sc.desc || "").toLowerCase();
    if (
      sr.isOmniNegate ||
      sr.isFloodgate ||
      sr.isAttackFloodgate ||
      sr.isRemoval ||
      /negate|cannot attack|battle damage|destroy|banish|end the battle phase/i.test(sd)
    ) {
      oppThreatStCount++;
    }
  }
  const ownHandCount = (selfP.hand || []).length;
  const oppHandCount = (oppP.hand || []).length;
  const ownLp = selfP.lp || 0;
  const oppLp = oppP.lp || 0;

  let ownDisruptionCount = 0;
  for (const m of selfP.monsters) {
    if (!m || m.faceDown || m.disabled) continue;
    const mr = getCardRoles(m.card);
    if (PROTECTIVE_OR_DISRUPT_NAMES.has(m.card?.name) || mr.isOmniNegate || mr.isQuickDisruption || mr.isQuickProtection) {
      ownDisruptionCount++;
    }
  }
  for (const b of selfP.backrow) {
    if (!b || b.disabled) continue;
    const br = getCardRoles(b.card);
    if (PROTECTIVE_OR_DISRUPT_NAMES.has(b.card?.name) || br.isOmniNegate || br.isFloodgate) {
      ownDisruptionCount++;
      if (br.isOmniNegate) ownLiveNegates++;
    }
  }
  // Simulated draws have value by count only. Hand order may change on draw.
  let ownReserveScore = 0;
  let ownComboPotential = 0;
  for (const h of drawn ? [] : selfP.hand || []) {
    if (!h) continue;
    const hr = getCardRoles(h);
    if (PROTECTIVE_OR_DISRUPT_NAMES.has(h.name) || hr.isHandtrap) {
      ownDisruptionCount++;
      if (hr.isOmniNegate || hr.isHandtrap) ownLiveNegates++;
      ownReserveScore += 280;
    } else if (hr.isStarter || hr.isSearcher) {
      ownReserveScore += 260;
      ownComboPotential += 1;
    } else if (hr.isBoardBreaker || hr.isRemoval) {
      ownReserveScore += 210;
    } else if (hr.isExtender) {
      ownReserveScore += 140;
      ownComboPotential += 1;
    } else {
      ownReserveScore += 75;
    }
  }
  ownReserveScore = Math.min(820, ownReserveScore);

  // Graveyard recovery & End-Phase GY follow-up (e.g. Machina Fortress/Citadel, Jet Synchron, Ruffian Railcar sent this turn).
  let ownGyRecoveryScore = 0;
  const sentThisTurn = engine._turnSentToGyNames?.[selfSide];
  const seenOwnGy = new Set();
  for (const g of drawn ? [] : (selfP.graveyard || [])) {
    if (!g?.name || seenOwnGy.has(g.name)) continue;
    seenOwnGy.add(g.name);
    const gr = getCardRoles(g);
    const gd = String(g.desc || "").toLowerCase();
    if (/during the end phase, if this card is in the gy because it was sent there this turn/i.test(gd)) {
      if (sentThisTurn?.has(g.name)) ownGyRecoveryScore += 420;
    } else if (gr.isGyRecovery || HIGH_VALUE_GY_TARGETS.has(g.name)) {
      ownGyRecoveryScore += 180;
    }
  }
  ownGyRecoveryScore = Math.min(720, ownGyRecoveryScore);

  let oppGyThreatScore = 0;
  const seenOppGy = new Set();
  for (const g of oppP.graveyard || []) {
    if (!g?.name || seenOppGy.has(g.name)) continue;
    seenOppGy.add(g.name);
    if (getCardRoles(g).isGyRecovery || HIGH_VALUE_GY_TARGETS.has(g.name)) {
      oppGyThreatScore += 160;
    }
  }
  oppGyThreatScore = Math.min(640, oppGyThreatScore);

  // Combat availability & turn-wide damage locks
  const firstTurnAttackAllowed =
    Boolean(prompt?.to_bp) ||
    (BigInt(engine._duelInitSpec?.flags ?? 0) & BigInt(OcgDuelMode.ATTACK_FIRST_TURN || 0x20n)) !== 0n;
  const isTurnOne = (engine.turn ?? 2) === 1 && !firstTurnAttackAllowed;
  const bpDisallowedInIdle =
    engine.phase === "MAIN1" &&
    prompt &&
    prompt.type === OcgMessageType.SELECT_IDLECMD &&
    prompt.to_bp === false;
  const pastBattlePhase = engine.phase === "MAIN2" || engine.phase === "END";
  const readyUnblocked = ownMonAtks.filter(
    (m) => !m.faceDown && m.pos === "ATK" && m.atk > 0 && !cannotAttack(m.card) && !locks.isAttackerBlocked(m, m.atk)
  );
  const cannotBattleThisTurn =
    Boolean(isTurnOne || pastBattlePhase || bpDisallowedInIdle || locks.hardBlockAll || (ownFaceUpCount > 0 && readyUnblocked.length === 0 && (locks.blockLevel4Plus || locks.blockAtk1500Plus)));
  if (cannotBattleThisTurn) {
    ownAttackReadyAtk = 0;
  }
  const battleDamageZeroed = Boolean(engine._turnDamageZeroed?.[selfSide]);
  const battleDamageHalved = Boolean(engine._turnDamageHalved?.[selfSide]);
  const selfWipeActive = Boolean(engine._turnEndSelfWipe?.[selfSide]);

  let projectedDamage = 0;
  if (!cannotBattleThisTurn && !battleDamageZeroed && (!oppCount || (engine.phase === "MAIN1" && prompt?.to_bp) || engine.phase === "BATTLE")) {
    const rawProj = oppCount
      ? (planBattles(engine, selfSide, readyUnblocked.map(m => ({ sequence: m.zone })))?.total || 0)
      : readyUnblocked.reduce((n, m) => {
          const dp = directPower(m.card, m.atk);
          if (dp <= 0) return n;
          const slot = selfP.monsters[m.zone];
          const bonusAtks = engine._turnBonusAttacks?.[selfSide]?.get(m.zone) || 1;
          const ma = slot?.disabled ? { maxAttacks: bonusAtks, monstersOnlyExtra: false } : getMonsterAttackProfile(m.card, slot?.overlayCards?.length || 0, bonusAtks);
          const directSwings = ma.monstersOnlyExtra ? 1 : ma.maxAttacks;
          return n + dp * directSwings;
        }, 0);
    projectedDamage = battleDamageHalved ? Math.floor(rawProj / 2) : rawProj;
  }

  const hasLethalOnBoard =
    !cannotBattleThisTurn &&
    !battleDamageZeroed &&
    oppCount === oppFaceUpCount &&
    oppThreatStCount === 0 &&
    projectedDamage >= oppLp &&
    projectedDamage > 0;

  const ownEffectivePresence = ownAtkSum + ownTacticalBonus;
  const oppEffectivePresence = oppAtkSum + oppTacticalBonus;
  const hasBoardLead =
    ownFaceUpCount > 0 &&
    (oppCount === 0 ||
      (maxOwnAtk > maxOppAtk && ownEffectivePresence >= oppEffectivePresence) ||
      (ownBossCount > 0 && ownEffectivePresence >= oppEffectivePresence + 600));
  const hasExposedWeakAtk =
    maxOppFaceUpAtk > 0 &&
    ownMonAtks.some((m) => !m.faceDown && m.pos === "ATK" && m.atk + 300 < maxOppFaceUpAtk);
  const unprotectedTurnOneSetup = isTurnOne && oppCount === 0 && ownBossCount === 0 && ownLiveNegates === 0 && ownLiveProtections === 0 && ownSetTrapCount === 0;
  const hasStrongLead =
    hasLethalOnBoard ||
    (!unprotectedTurnOneSetup && oppCount === 0 && ownAtkSum >= Math.max(2000, oppLp * 0.45) && ownFaceUpCount >= 2) ||
    (oppCount > 0 && ownAtkSum >= oppAtkSum + 1500 && maxOwnAtk >= maxOppAtk + 400) ||
    (!hasExposedWeakAtk && ownBossCount >= 1 && (ownFaceUpCount >= 2 || oppCount === 0) && ownEffectivePresence >= oppEffectivePresence + 2200 && maxOwnAtk >= maxOppAtk);

  const cardAdvantage = (ownCount + ownStCount + ownHandCount) - (oppCount + oppStCount + oppHandCount);
  const netComposite =
    (ownEffectivePresence - oppEffectivePresence) * 0.6 +
    cardAdvantage * 420 +
    (ownLp - oppLp) * 0.25 +
    (ownGyRecoveryScore - oppGyThreatScore);

  const lethalDangerAgainstUs = ownCount === 0 && visibleAttack >= ownLp && ownLp > 0;
  let strategicState = "EQUAL";
  if (hasLethalOnBoard || (hasStrongLead && !lethalDangerAgainstUs && netComposite >= 1200) || (!unprotectedTurnOneSetup && netComposite >= 2000)) {
    strategicState = "WINNING";
  } else if (lethalDangerAgainstUs || netComposite <= -1500 || (oppCount > 0 && maxOppAtk >= maxOwnAtk + 700 && ownDisruptionCount === 0)) {
    strategicState = "LOSING";
  }

  const base = {
    ownAtkSum,
    maxOwnAtk,
    ownCount,
    ownFaceUpCount,
    ownAttackReadyAtk,
    ownTacticalBonus,
    ownLiveNegates,
    ownLiveProtections,
    ownBossCount,
    ownReserveScore,
    ownGyRecoveryScore,
    ownComboPotential,
    projectedDamage,
    ownMonAtks,
    oppAtkSum,
    oppTacticalBonus,
    oppBossOrFloodgateCount,
    oppGyThreatScore,
    visibleAttack,
    maxOppAtk,
    maxOppFaceUpAtk,
    oppCount,
    oppFaceUpCount,
    ownStCount,
    ownSetTrapCount,
    oppStCount,
    oppHiddenStCount,
    oppThreatStCount,
    ownHandCount,
    oppHandCount,
    cardAdvantage,
    ownLp,
    oppLp,
    ownDisruptionCount,
    cannotBattleThisTurn,
    battleDamageZeroed,
    battleDamageHalved,
    selfWipeActive,
    hasLethalOnBoard,
    hasBoardLead,
    hasStrongLead,
    strategicState,
    netComposite: Math.round(netComposite),
  };
  base.threats = engine._searchOnly ? null : assessOpponentThreats(engine, selfSide, base);
  return base;
}

export function evaluateStrategicBoard(engine, selfSide) {
  const b = evaluateBoardState(engine, selfSide, 0, engine?.pendingPrompt);
  if (!b.threats) b.threats = assessOpponentThreats(engine, selfSide, b);
  return b;
}

// Extract only the PSCT clauses relevant to the specific activated effect & location
// so multi-effect cards (e.g. Ruffian Railcar MZONE burn vs End-Phase GY search) never conflate effects.
export function inspectActivatedEffect(engine, card, act, isTriggerOrChain = false) {
  const fullDesc = String(card?.desc || "");
  const hintText = act?.description ? String(engine.runtime?.resolveDesc?.(act.description, card?.name) || "") : "";
  const loc = act?.location ?? 0;

  // Split card text into logical effect paragraphs / bullets / sentences grouped by activation colons
  const paragraphs = fullDesc
    .split(/\r?\n|●/)
    .map((s) => s.trim())
    .filter(Boolean);

  // Further split single-line multi-effect PSCT descriptions at sentence boundaries introducing a new independent effect
  const effectBlocks = [];
  for (const p of paragraphs) {
    const parts = p.split(/(?<=\.)\s+(?=(?:During |If this card is |If a |When this card is |When a |Once per turn|You can (?!only use)))/);
    for (const part of parts) {
      if (part && !/^you can only use/i.test(part)) effectBlocks.push(part);
    }
  }

  const isGyOnlyBlock = (s) =>
    /(?:if|while) this card is in (?:the|your) (?:gy|graveyard)|banish this card from your (?:gy|graveyard)|sent to the (?:gy|graveyard)[^:]*:|detached from an xyz monster and sent to the (?:gy|graveyard)/i.test(s);
  const isFieldOnlyBlock = (s) =>
    /^once per turn:\s*you can|^once per turn \(quick effect\):|while this card is face-up on the field/i.test(s) && !isGyOnlyBlock(s);
  const isSpellSpeed1IgnitionBlock = (s) =>
    /^(?:once per turn:\s*)?you can (?!only use)/i.test(s) &&
    !/\(quick effect\)|during either player's turn/i.test(s);

  let matchedBlocks = effectBlocks;
  if (effectBlocks.length > 1) {
    if (loc === OcgLocation.GRAVE) {
      const gyBlocks = effectBlocks.filter(isGyOnlyBlock);
      if (gyBlocks.length) matchedBlocks = gyBlocks;
    } else if (loc === OcgLocation.MZONE || loc === OcgLocation.SZONE || loc === OcgLocation.FZONE) {
      const nonGy = effectBlocks.filter((b) => !isGyOnlyBlock(b));
      if (nonGy.length) matchedBlocks = nonGy;
    } else if (loc === OcgLocation.HAND) {
      const nonGyField = effectBlocks.filter((b) => !isGyOnlyBlock(b) && !isFieldOnlyBlock(b));
      if (nonGyField.length) matchedBlocks = nonGyField;
    }
  }
  // In SELECT_CHAIN / SELECT_EFFECTYN windows on monsters, pure Spell Speed 1 Ignition clauses
  // (e.g. Accesscode Talker's banish-to-destroy ignition effect) cannot be the triggered chain link!
  if (isTriggerOrChain && matchedBlocks.length > 1 && (card?.frameType || "") !== "spell" && (card?.frameType || "") !== "trap") {
    const triggerOrQuick = matchedBlocks.filter((b) => !isSpellSpeed1IgnitionBlock(b) && !/^your opponent cannot activate/i.test(b));
    if (triggerOrQuick.length) matchedBlocks = triggerOrQuick;
  }

  const lowHint = hintText.toLowerCase();
  if (lowHint && matchedBlocks.length > 1) {
    // Narrow further if OCGCore provided a specific 20-bit effect description hint (e.g. "Inflict damage", "Search", "Destroy", "Gain ATK")
    const byKeyword = matchedBlocks.filter((b) => {
      const lb = b.toLowerCase();
      if (lowHint.includes("atk") || lowHint.includes("gain")) return lb.includes("atk") || lb.includes("gain");
      if (lowHint.includes("damage") || lowHint.includes("inflict")) return lb.includes("damage") || lb.includes("inflict");
      if (lowHint.includes("add") || lowHint.includes("search")) return lb.includes("add ");
      if (lowHint.includes("special summon")) return lb.includes("special summon");
      if (lowHint.includes("destroy")) return lb.includes("destroy");
      if (lowHint.includes("level")) return lb.includes("level");
      return false;
    });
    if (byKeyword.length) matchedBlocks = byKeyword;
  }

  const activeText = (matchedBlocks.join(" ") || fullDesc).toLowerCase();
  const combinedText = `${lowHint} ${activeText}`.trim();

  const delayedSelfWipe =
    card?.name === "Limiter Removal" ||
    /during the end phase[^.]*destroy (?:those monsters|all monsters you control)/i.test(combinedText);
  const skipsBattlePhase =
    /cannot conduct your battle phase|cannot declare an? attack(?:s)? (?:this|for the rest of this) turn(?!,\s*except)/i.test(combinedText);
  const locksDirectAttack = /cannot attack directly/i.test(combinedText);
  const zeroesBattleDamage = /your opponent takes no battle damage (?:this turn|for the rest of this turn)/i.test(combinedText);
  const plusOneHere = isPlusOneAdvantageDesc(activeText);
  const costlyHere = isDangerousCostDesc(activeText) || delayedSelfWipe || skipsBattlePhase;

  const resourceCostLabel =
    (delayedSelfWipe || /pay half|discard 2|destroy all|send \d+ [^.;]*you control/.test(activeText)) ? "HIGH" :
    (skipsBattlePhase || costlyHere || zeroesBattleDamage) ? "MEDIUM" :
    (loc === OcgLocation.HAND && (card?.frameType === "spell" || card?.frameType === "trap")) ? "LOW" : "NONE";

  return {
    activeText,
    hintText,
    delayedSelfWipe,
    skipsBattlePhase,
    locksDirectAttack,
    zeroesBattleDamage,
    plusOneHere,
    costlyHere,
    resourceCostLabel,
  };
}

function isDangerousCostDesc(lowDesc) {
  const wholeHazard =
    lowDesc.includes("destroy all") ||
    lowDesc.includes("pay half") ||
    lowDesc.includes("cannot conduct your battle phase") ||
    lowDesc.includes("cannot attack directly") ||
    lowDesc.includes("end the battle phase") ||
    /during the end phase[^.]*destroy (?:those monsters|all monsters you control)/i.test(lowDesc);
  if (wholeHazard) return true;
  const costClauses = lowDesc.match(/[^.;:]*;/g) || [];
  return costClauses.some((clause) =>
    /\b(discard|tribute|pay \d{3,}|send \d+ [^.;]*you control|destroy \d+ [^.;]*you control|banish \d+ [^.;]*from your (?:hand|field))\b/.test(clause)
  );
}

function scoreFieldRemovalIgnition(engine, card, act, player, st) {
  const lowDesc = (card?.desc || "").toLowerCase();
  if (!lowDesc) return null;
  if (
    act.location !== OcgLocation.MZONE &&
    act.location !== OcgLocation.SZONE &&
    act.location !== OcgLocation.HAND
  ) {
    return null;
  }
  const oppMonsList = engine.players[1 - player]?.monsters || [];
  const oppFaceUpAtk = oppMonsList.filter(
    (m) => m && !m.faceDown && (m.pos === "ATK" || m.card?.frameType === "link")
  ).length;
  if (/attach it to this card as material|attach 1 [^.;]*to this card/i.test(lowDesc)) {
    return oppFaceUpAtk > 0 ? 880 : -500;
  }
  if (/take control of 1 [^.;]*opponent|equip 1 [^.;]*opponent controls/i.test(lowDesc)) {
    return st.oppCount > 0 && st.ownCount < 5 ? 880 : -500;
  }
  const remMatch = lowDesc.match(
    /\b(destroy|banish|send|return|shuffle)\s+(?:1|up to \d+)\b([^.;]*)/i
  );
  if (!remMatch || isSelfDestructiveRemovalDesc(lowDesc)) return null;
  const tail = remMatch[2] || "";
  if (tail.includes("you control") && !tail.includes("opponent") && !tail.includes("on the field")) {
    return null;
  }
  if (!tail.includes("opponent") && !tail.includes("on the field")) return null;
  const mentionsSpellTrap = tail.includes("spell") || tail.includes("trap");
  const mentionsMonster = tail.includes("monster");
  const mentionsCard = tail.includes("card");
  if (mentionsSpellTrap && !mentionsMonster && !mentionsCard) {
    return st.oppStCount > 0 ? 860 : -500;
  }
  if (mentionsMonster && !mentionsSpellTrap && !mentionsCard) {
    return st.oppCount > 0 ? 880 : -500;
  }
  return st.oppCount + st.oppStCount > 0 ? 860 : -500;
}

function isPlusOneAdvantageDesc(lowDesc) {
  return (
    lowDesc.includes("draw 1") ||
    lowDesc.includes("draw 2") ||
    lowDesc.includes("add 1 ") ||
    lowDesc.includes("add up to") ||
    lowDesc.includes("special summon 1") ||
    lowDesc.includes("special summon from")
  );
}

function isLevelTweakDesc(lowDesc) {
  return (
    lowDesc.includes("increase or decrease its level") ||
    lowDesc.includes("increase its level") ||
    lowDesc.includes("decrease its level") ||
    lowDesc.includes("becomes level")
  );
}

function isSelfDestructiveRemovalDesc(lowDesc) {
  return (
    lowDesc.includes("place it on the bottom of the deck") ||
    lowDesc.includes("shuffle it into the deck") ||
    lowDesc.includes("banish 1 card in either gy") ||
    lowDesc.includes("banish both until the end")
  );
}

function isLikelyThreatChain(engine, player) {
  const active = engine._activeChains || [];
  const top = active.length ? active[active.length - 1] : null;
  if (!top || top.owner === player) return false;
  const info = top.card;
  const low = (info?.desc || "").toLowerCase();
  if (!low) return true;
  return (
    low.includes("destroy") ||
    low.includes("banish") ||
    low.includes("negate") ||
    low.includes("return") ||
    low.includes("take control") ||
    low.includes("special summon") ||
    low.includes("add 1") ||
    low.includes("draw") ||
    low.includes("send") ||
    low.includes("tribute")
  );
}

function hasValuableOppGyTarget(engine, player) {
  const gy = engine.players[1 - player].graveyard || [];
  return gy.some((c) => c && (HIGH_VALUE_GY_TARGETS.has(c.name) || (Number(c.atk || 0) >= 2200)));
}

function hasUsefulSynchroOrXyzPlay(engine, player, board) {
  const extra = engine.players[player]?.fusionDeck || [];
  if (extra.length === 0) return false;
  return board.ownCount >= 2;
}

const aiStateByEngine = new WeakMap();

function getTurnTracker(engine) {
  let st = aiStateByEngine.get(engine);
  if (!st || st.turn !== engine.turn || st.turnPlayer !== engine.turnPlayer || st.phase !== engine.phase) {
    st = {
      turn: engine.turn,
      turnPlayer: engine.turnPlayer,
      phase: engine.phase,
      idleActions: 0,
      battleActions: 0,
      chainActions: 0,
      posChangedKeys: new Set(),
      activatedCodes: new Map(),
    };
    aiStateByEngine.set(engine, st);
  }
  return st;
}

function getCardInfo(engine, code) {
  return engine.runtime.toWctCard(code);
}

function getMaxOppAtk(engine, selfSide) {
  const opp = engine.players[1 - selfSide];
  let best = 0;
  for (let z = 0; z < 7; z++) {
    const m = opp.monsters[z];
    if (!m) continue;
    if (m.faceDown) {
      best = Math.max(best, 1400);
    } else {
      const isDef = m.pos === "DEF" && m.card?.frameType !== "link";
      const a = isDef ? (engine.getStat(1 - selfSide, z, "def") || 0) : (engine.getStat(1 - selfSide, z, "atk") || 0);
      best = Math.max(best, a);
    }
  }
  return best;
}

function getBestFieldThreat(engine, selfSide) {
  const opp = engine.players[1 - selfSide];
  let maxAtk = 0;
  for (let z = 0; z < 7; z++) {
    const m = opp.monsters[z];
    if (!m || m.faceDown) continue;
    maxAtk = Math.max(maxAtk, engine.getStat(1 - selfSide, z, "atk") || 0);
  }
  return maxAtk;
}

function countOppMonsters(engine, selfSide) {
  return engine.players[1 - selfSide].monsters.filter(Boolean).length;
}

function countOwnMonsters(engine, selfSide) {
  return engine.players[selfSide].monsters.filter(Boolean).length;
}

function countOppBackrow(engine, selfSide) {
  const p = engine.players[1 - selfSide];
  return p.backrow.filter(Boolean).length + (p.fieldSpell ? 1 : 0);
}

function countOwnBackrow(engine, selfSide) {
  const p = engine.players[selfSide];
  return p.backrow.filter(Boolean).length + (p.fieldSpell ? 1 : 0);
}

function isNumeronGate(card) {
  return /^Number [1-4]: Numeron Gate /.test(card?.name);
}

// A protected Gate can take damage to double the attack of the remaining Gates.
function canBoostGates(engine, player, atk, card, attacks) {
  if (!isNumeronGate(card) || atk <= 0) return false;
  const own = engine.players[player];
  if (own.fieldSpell?.faceDown || own.fieldSpell?.card?.name !== "Numeron Network") return false;
  if (attacks.filter(a => isNumeronGate(getCardInfo(engine, a.code))).length < 2) return false;
  const blockers = engine.players[1 - player].monsters;
  return blockers.some(Boolean) && blockers.every((m, z) => {
    if (!m) return true;
    if (m.faceDown) return own.lp > 3000;
    const stat = engine.getStat(1 - player, z, m.pos === "ATK" ? "atk" : "def");
    return stat != null && stat - atk < own.lp;
  });
}

// Use the same public information for declaring an attack and for the
// subsequent target prompt. A bonus can rank profitable attacks, never buy one.
function battleTargetScore(engine, player, atk, card, zone) {
  const opp = engine.players[1 - player];
  const target = opp.monsters[zone];
  if (!target) return -Infinity;
  const timelord = /, the Timelord$/i.test(card?.name || "") && /if this card battled/i.test(card.desc);
  if (target.faceDown) {
    if (timelord) return 1200;
    return atk >= 1400 && engine.players[player].lp > Math.max(0, 2400 - atk) ? 1000 : -3000;
  }
  const enemy = target.card;
  const def = target.pos === "DEF" && enemy?.frameType !== "link";
  const stat = def ? "def" : "atk";
  const power = engine.getStat(1 - player, zone, stat) ?? enemy?.[stat];
  if (power == null) return -Infinity;
  const desc = enemy?.desc || "";
  const protectedTarget = /cannot be destroyed by (?:either )?battle/i.test(desc);
  const reflects = /your opponent takes (?:any|all) battle damage you would have taken/i.test(desc);
  if (reflects || /^Yubel(?:$| - )/.test(enemy?.name) || enemy?.name === "Maiden with Eyes of Blue") return -10000;
  // Nightmare Pain turns a protected Yubel's losing battle into reflected damage.
  if (!def && power > atk && /Yubel/.test(card?.name) && /cannot be destroyed by battle/i.test(card?.desc) &&
      engine.players[player].backrow.some(m => m && !m.faceDown && m.card?.name === "Nightmare Pain")) {
    return power - atk >= opp.lp ? 50000 + power - atk : 6500 + power - atk;
  }
  if (timelord) return 1500;
  const diff = atk - power;
  const damage = (!def || /piercing battle damage/i.test(card?.desc)) &&
    !/you take no battle damage/i.test(desc) ? Math.max(0, diff) : 0;
  if (damage > 0 && damage >= opp.lp) return 50000 + damage;
  if (protectedTarget) return damage > 0 ? 1800 + damage / 10 : -4000;
  const roles = getCardRoles(enemy);
  const priority = roles.isOmniNegate || roles.isFloodgate;
  const floats = /(?:destroyed by battle|sent from the field to the GY)[^.]*(?:special summon|add |draw )/i.test(desc);
  if (diff > 0) {
    return 7000 + Math.min(power, 4000) / 2 + (priority ? 1500 : 0) - (floats ? 2300 : 0);
  }
  if (!def && diff === 0 && atk > 0) {
    if (isNumeronGate(card) || /cannot be destroyed by battle/i.test(card?.desc)) return 3500;
    if (priority && !floats && !getCardRoles(card).isOmniNegate) return 800;
  }
  return -5000 + diff;
}

function giftsMonsterToOpponent(lowText) {
  return /special summon (?:it|that monster|that target|1 [^.;]+) to your opponent's field/i.test(String(lowText || ""));
}

function shouldAcceptOpponentFieldGift(engine, player, card, effText, board) {
  // If we control a live burn/pop payoff triggered by monsters Special Summoned to opponent's field
  // (e.g. Salamangreat Pyro Phoenix), gifting a Link body is an intentional combo!
  const ownMons = engine.players?.[player]?.monsters || [];
  const hasSummonToOppPayoff = ownMons.some(
    (m) => m && !m.faceDown && !m.disabled && /special summoned to your opponent's field[^.]*:\s*you can [^.]*(?:inflict|destroy)/i.test(m.card?.desc || "")
  );
  if (hasSummonToOppPayoff) return true;
  // Otherwise (e.g. Salamangreat Weasel GY draw-1 trigger), only gift a monster when it is our Main Phase 1
  // with an open, non-zeroed Battle Phase, healthy LP, and a weak GY target we can immediately run over!
  if (engine.turnPlayer !== player || engine.phase !== "MAIN1" || board.cannotBattleThisTurn || board.battleDamageZeroed) {
    return false;
  }
  if ((board.ownLp || 0) <= 2500 || (board.maxOwnAtk || 0) < 2200) return false;
  const selfName = card?.name || "";
  return (engine.players?.[player]?.graveyard || []).some(
    (g) => g && engine.isMonsterCard(g) && g.name !== selfName && Number(g.atk || 0) <= board.maxOwnAtk - 600
  );
}

function hasZeroDamageBattlePurpose(engine, player, card) {
  const d = String(card?.desc || "").toLowerCase();
  if (/if this card battled|at the end of the battle phase, if this card battled/.test(d)) return true;
  if ((card?.frameType || "").toLowerCase() === "xyz") {
    return (engine.players?.[player]?.fusionDeck || []).some((f) => f?.name === "Divine Arsenal AA-ZEUS - Sky Thunder");
  }
  return false;
}

function cannotAttack(card) {
  return /(?:^|[.\n]\s*)(?:this card )?cannot (?:declare an )?attack[.,]/i.test(card?.desc);
}

function directPower(card, atk) {
  return /cannot attack (?:your opponent )?directly/i.test(card?.desc) ? 0 : atk;
}

function getMonsterAttackProfile(card, overlays = 0, bonusAttacks = 1) {
  const d = String(card?.desc || "").toLowerCase();
  const baseBonus = Math.max(1, Number(bonusAttacks || 1));
  if (!d) return { maxAttacks: baseBonus, monstersOnlyExtra: false, allMonsters: false };
  if (/can attack all monsters your opponent controls, once each/.test(d)) {
    return { maxAttacks: baseBonus, monstersOnlyExtra: false, allMonsters: true };
  }
  if (/number of attacks[^.]*materials attached[^.]*\+\s*1|attack monsters[^.]*materials attached[^.]*\+\s*1|make attacks on monsters[^.]*number of materials attached[^.]*\+\s*1/.test(d)) {
    return { maxAttacks: Math.max(baseBonus, Math.min(4, Math.max(1, Number(overlays || 0) + 1))), monstersOnlyExtra: true, allMonsters: false };
  }
  if (/(?:this card )?can make up to 3 attacks? during each battle phase|(?:this card )?can attack thrice/.test(d) && !/that (?:link|fusion|synchro|xyz) monster can make/.test(d)) {
    return { maxAttacks: Math.max(baseBonus, 3), monstersOnlyExtra: /on monsters/.test(d), allMonsters: false };
  }
  if (/(?:this card )?can make (?:a second|up to 2) attacks? during each battle phase|(?:this card )?can attack twice during each battle phase/.test(d) && !/that (?:link|fusion|synchro|xyz) monster can make/.test(d)) {
    return { maxAttacks: Math.max(baseBonus, 2), monstersOnlyExtra: /on monsters/.test(d), allMonsters: false };
  }
  return { maxAttacks: baseBonus, monstersOnlyExtra: false, allMonsters: false };
}

// Extract direct flat effect burn to opponent (excluding self-damage / maintenance burn).
function extractDirectBurnAmount(lowText) {
  if (!lowText || !lowText.includes("damage")) return 0;
  if (/you take \d+|both players take \d+|take \d+ damage during/.test(lowText)) {
    const oppExplicit = lowText.match(/inflict (\d{3,4}) damage to your opponent/);
    return oppExplicit ? Number(oppExplicit[1]) : 0;
  }
  const m = lowText.match(/inflict (\d{3,4}) damage(?: to your opponent)?/);
  if (!m) return 0;
  const amt = Number(m[1]);
  if (amt <= 0 || /equal to|each|for every|times/.test(lowText.slice(Math.max(0, m.index - 10), m.index + m[0].length + 20))) {
    return amt;
  }
  return amt;
}

// Assign winning battle attacks, expanding multi-attackers into virtual slots (capped at 8 -> <=256 states).
// Recompute after each action, never inspect set cards.
function planBattles(engine, player, attacks) {
  const opp = engine.players[1 - player];
  const defenders = opp.monsters;
  const count = defenders.filter(Boolean).length;
  if (!count || !attacks.length) return null;
  const units = [];
  for (const { sequence } of attacks) {
    const m = engine.players[player].monsters[sequence];
    if (!m || m.faceDown) continue;
    const card = m.card;
    const atk = engine.getStat(player, sequence, "atk") ?? card?.atk ?? 0;
    if (atk <= 0 || cannotAttack(card)) continue;
    const bonusAtks = engine._turnBonusAttacks?.[player]?.get(sequence) || 1;
    const ma = m.disabled ? { maxAttacks: bonusAtks, monstersOnlyExtra: false, allMonsters: false } : getMonsterAttackProfile(card, m.overlayCards?.length || 0, bonusAtks);
    const swings = ma.allMonsters ? Math.max(1, count) : ma.maxAttacks;
    const baseDirect = directPower(card, atk);
    for (let k = 0; k < swings && units.length < 8; k++) {
      const canDirectSlot = !(ma.allMonsters && k > 0) && !(ma.monstersOnlyExtra && k > 0);
      units.push({ sequence, card, atk, direct: canDirectSlot ? baseDirect : 0 });
    }
  }
  if (!units.length) return null;
  const lines = new Map([[0, { damage: 0, hits: 0, first: null }]]);
  defenders.forEach((m, zone) => {
    if (!m || m.faceDown) return;
    const def = m.pos === "DEF" && m.card?.frameType !== "link";
    const stat = def ? "def" : "atk";
    const power = engine.getStat(1 - player, zone, stat) ?? m.card?.[stat];
    if (power == null || /cannot be destroyed by (?:either )?battle/i.test(m.card?.desc)) return;
    const prior = [...lines];
    units.forEach((unit, i) => {
      const { atk, card } = unit;
      if (atk <= power || battleTargetScore(engine, player, atk, card, zone) <= 0) return;
      const damage = (def && !/piercing battle damage/i.test(card?.desc)) ||
        /you take no battle damage/i.test(m.card?.desc) ? 0 : atk - power;
      for (const [mask, prev] of prior) {
        const bit = 1 << i;
        if (mask & bit) continue;
        const total = prev.damage + damage;
        if ((lines.get(mask | bit)?.damage ?? -1) >= total) continue;
        // Deliver damage first when it already wins without clearing the rest.
        const first = !prev.first || damage > prev.first.damage ? { unit, zone, damage } : prev.first;
        lines.set(mask | bit, { damage: total, hits: prev.hits + 1, first });
      }
    });
  });
  let best = null;
  for (const [mask, line] of lines) {
    if (!line.first) continue;
    const clear = line.hits === count;
    let total = line.damage;
    if (clear) units.forEach((unit, i) => { if (!(mask & (1 << i))) total += unit.direct; });
    if (!clear && total < opp.lp) continue; // use threat scoring on unresolved boards
    const immediate = line.first.damage >= opp.lp;
    const rank = (immediate ? 2 : total >= opp.lp ? 1 : 0);
    if (!best || rank > best.rank || (rank === best.rank && total > best.total)) {
      best = { ...line.first, total, rank };
    }
  }
  return best;
}

function bestBattleScore(engine, player, atk, card) {
  const monsters = engine.players[1 - player].monsters;
  if (!monsters.some(Boolean)) return atk > 0 ? 5000 + atk : -Infinity;
  return Math.max(...Array.from(monsters, (m, z) => m ? battleTargetScore(engine, player, atk, card, z) : -Infinity));
}

function evaluateBattleAttacks(engine, atk, card, player) {
  return bestBattleScore(engine, player, atk, card) > 0;
}

// The core reports MSG_ATTACK only after the initial target is selected.
function currentAttacker(engine, player) {
  const pending = getTurnTracker(engine).pendingAttacker;
  const attack = engine.activeAttack?.attackerOwner === player ? engine.activeAttack : pending;
  if (!attack || attack.attackerOwner !== player) return null;
  const z = attack.attackerZone;
  return {
    card: engine.players[player].monsters[z]?.card ?? attack.attackerCard,
    atk: engine.getStat(player, z, "atk") ?? attack.attackerAtk,
    zone: z,
    target: attack === pending ? pending.target : null,
    commit: pending?.attackerZone === z && pending.commit,
  };
}

function scoreMonsterCard(card) {
  if (!card) return 0;
  const atk = Number(card.atk || 0);
  const def = Number(card.def || 0);
  return atk * 1.1 + def * 0.25 + (card.desc ? 150 : 0);
}

function getOppFaceUpCount(engine, player) {
  const opp = engine.players[1 - player];
  if (!opp) return 0;
  let n = 0;
  for (let z = 0; z < 7; z++) {
    if (opp.monsters[z] && !opp.monsters[z].faceDown) n++;
  }
  for (const b of opp.backrow || []) {
    if (b && !b.faceDown) n++;
  }
  if (opp.fieldSpell && !opp.fieldSpell.faceDown) n++;
  return n;
}

function hasAnyGyMonster(engine, includeOpp = true, selfSide = 0) {
  const sides = includeOpp ? [0, 1] : [selfSide];
  for (const p of sides) {
    if ((engine.players[p]?.graveyard || []).some((c) => engine.isMonsterCard(c))) return true;
  }
  return false;
}

function hasEcclesiaOnFieldOrGy(engine, player) {
  const p = engine.players[player];
  if (!p) return false;
  const isEcc = (card) => {
    if (!card) return false;
    if (/ecclesia/i.test(card.name || "")) return true;
    const sc = card.setcodes || [];
    return Array.isArray(sc) && sc.includes(463);
  };
  for (const m of p.monsters || []) {
    if (m && !m.faceDown && isEcc(m.card)) return true;
  }
  for (const g of p.graveyard || []) {
    if (g && engine.isMonsterCard(g) && isEcc(g)) return true;
  }
  return false;
}

function scoreOptionDesc(lowDesc, srcName, board, engine, player) {
  const oppFaceUp = getOppFaceUpCount(engine, player);
  const oppTotal = board.oppCount + board.oppStCount;
  const activeChains = engine._activeChains || [];
  const topChain = activeChains.length ? activeChains[activeChains.length - 1] : null;
  const oppJustActivated = Boolean(topChain && topChain.owner !== player);

  // Enemy Controller: prefer Mode 0 (battle position change) unless tributing a weak body for a strong opponent monster
  if (srcName === "Enemy Controller") {
    if (lowDesc.includes("take control")) {
      const hasDisposable = board.ownMonAtks.some((m) => m.atk <= 1000);
      return hasDisposable && board.oppCount > 0 && board.maxOppFaceUpAtk >= 2000 ? 520 : -500;
    }
    if (lowDesc.includes("battle position")) return 400;
  }

  let score = 0;

  // Mass field/monster wipes
  if (/destroy all\b/.test(lowDesc) || /banish all\b/.test(lowDesc)) {
    if (board.oppCount === 0 && board.oppStCount === 0) return -1100;
    if (board.ownCount >= board.oppCount && lowDesc.includes("on the field")) return -850;
    return 600 + (board.oppCount - board.ownCount) * 120;
  }

  // Targeted field removals ("Destroy 1 face-up card on the field", "Destroy 1 card on the field", etc.)
  const targetsFaceUpOnField =
    /(destroy|banish|return|send|target and destroy)\s+1\b.*face-up\s+(card|monster|spell|trap)s?\s+on the field/i.test(lowDesc);
  const targetsAnyOnField =
    /(destroy|banish|return|send|target and destroy)\s+1\b.*\b(card|monster|spell|trap)s?\s+on the field/i.test(lowDesc);
  const targetsOpp = /opponent|opp\b/.test(lowDesc);

  if (targetsOpp && /(destroy|banish|return|send|negate)/.test(lowDesc)) {
    if (lowDesc.includes("spell") || lowDesc.includes("trap")) {
      score += board.oppStCount > 0 ? 540 : -900;
    } else {
      score += board.oppCount > 0 ? 540 : -900;
    }
  } else if (targetsFaceUpOnField) {
    score += oppFaceUp > 0 ? 540 : -1200;
  } else if (targetsAnyOnField) {
    score += oppTotal > 0 ? 520 : -1200;
  } else if (/(destroy|banish)\s+1\b/.test(lowDesc) && !/special summon|add 1|draw/.test(lowDesc)) {
    if (oppTotal === 0) score -= 700;
    else if (board.hasStrongLead && board.oppCount === 0) score -= 250;
  }

  // Special Summon / Revive
  if (lowDesc.includes("special summon")) {
    const gyBased = /from either gy|from your gy|from the gy|from either graveyard|from your graveyard/.test(lowDesc);
    if (board.ownCount >= 5) score -= 700;
    else if (gyBased && !hasAnyGyMonster(engine, lowDesc.includes("either"), player)) score -= 900;
    else if (lowDesc.includes("from your hand") && board.ownHandCount === 0) score -= 500;
    else score += 620;
  }

  // Card advantage / Negate / Utility
  if (lowDesc.includes("negate")) {
    score += oppJustActivated ? 580 : (board.oppCount > 0 ? 320 : -150);
  }
  if (/return to the deck and draw|draw \d+ card|draw cards/.test(lowDesc)) {
    score += 560;
  }
  if (/add 1\b|search/.test(lowDesc)) {
    score += 550;
  }
  if (lowDesc.includes("take control")) {
    score += board.oppCount > 0 ? 580 : -800;
  }
  if (/\bset 1\b/.test(lowDesc)) {
    score += board.ownStCount < 4 ? 420 : -100;
  }
  if (lowDesc.includes("battle position")) {
    score += board.oppCount > 0 ? 260 : -100;
  }
  if (lowDesc.includes("inflict") && lowDesc.includes("damage")) {
    const oppLp = engine.players[1 - player]?.lp ?? 8000;
    const burnAmt = extractDirectBurnAmount(lowDesc);
    if (burnAmt > 0 && burnAmt >= oppLp) score += 9000;
    else score += oppLp <= 1200 ? 1500 : 300;
  }
  if (lowDesc.includes("gain") && (lowDesc.includes("lp") || lowDesc.includes("life point"))) {
    score += 220;
  }
  if (lowDesc.includes("counter")) {
    score += 200;
  }

  return score;
}

function pickSelectOption(engine, prompt) {
  const opts = prompt.options || [];
  if (opts.length <= 1) return { type: OcgResponseType.SELECT_OPTION, index: 0 };
  const board = evaluateBoardState(engine, prompt.player);
  let bestIdx = 0;
  let bestScore = -Infinity;

  opts.forEach((opt, idx) => {
    const srcCard = engine.runtime?.resolveDescCard?.(opt) || engine.lastActivatedCard;
    const srcName = srcCard?.name || "";
    const rawDesc = engine.runtime?.resolveDesc?.(opt, srcName) || "";
    const lowDesc = rawDesc.toLowerCase();
    // OCGCore offers the standard Tribute Summon first, even for Labyrinth Heavy Tank.
    const sc = /normal summon.*without tribut/.test(lowDesc) ? 10000
      : scoreOptionDesc(lowDesc, srcName, board, engine, prompt.player);
    if (sc > bestScore) {
      bestScore = sc;
      bestIdx = idx;
    }
  });

  return { type: OcgResponseType.SELECT_OPTION, index: bestIdx };
}

function exceedsSafeLpPayment(card, board) {
  const lowDesc = String(card?.desc || "").toLowerCase();
  if (!lowDesc || !board || !board.ownLp) return false;
  const costClauses = lowDesc.match(/[^.;:]*;/g) || [];
  let costLp = 0;
  for (const clause of costClauses) {
    const flat = clause.match(/pay (\d{3,5}) (?:lp|life points)/i);
    if (flat) costLp = Math.max(costLp, Number(flat[1]));
    if (/pay half your (?:lp|life points)/i.test(clause)) {
      costLp = Math.max(costLp, Math.floor(board.ownLp / 2));
    }
  }
  if (!costLp) return false;
  const remainingLp = board.ownLp - costLp;
  if (remainingLp <= 0) return true;
  if (
    board.ownCount === 0 &&
    board.visibleAttack > 0 &&
    board.ownLp > board.visibleAttack &&
    remainingLp <= board.visibleAttack
  ) {
    const roles = getCardRoles(card);
    const monsterAnswer =
      !isBackrowRemoval(card) &&
      (roles.isBoardBreaker ||
        roles.isRemoval ||
        roles.isOmniNegate ||
        /special summon/i.test(lowDesc));
    if (!monsterAnswer) return true;
    // Even with a Special Summon/removal, if paying half LP leaves us dead to a non-cleared board or with zero blockers
    // (e.g. Dark Magic Curtain locks other summons & drops LP into visible lethal), refuse unless it clears or out-ATKs.
    if (
      /cannot summon other monsters|cannot special summon other/i.test(lowDesc) &&
      board.maxOppFaceUpAtk >= 2500 &&
      remainingLp <= board.visibleAttack
    ) {
      return true;
    }
  }
  return false;
}

function scoreActivationValue(engine, act, player, tracker, board = null) {
  const card = getCardInfo(engine, act.code);
  const name = card?.name || "";
  const lowDesc = (card?.desc || "").toLowerCase();
  const seenCount = tracker.activatedCodes.get(`${act.code}:${act.location}:${act.sequence}`) || 0;
  if (seenCount >= 2) return -999;

  const st = board || evaluateBoardState(engine, player);
  const mods = getTacticalModifiers(engine, player);
  const oppMons = st.oppCount;
  const ownMons = st.ownCount;
  const oppSt = st.oppStCount;
  const ownSt = st.ownStCount;
  const eff = inspectActivatedEffect(engine, card, act);
  const effLow = eff.activeText;
  if (holdEffect(engine.aiPlans?.[player], card, engine.players[player], st, act.location === OcgLocation.HAND, true)) return -999;
  if (exceedsSafeLpPayment(card, st)) return -900;

  // Cost-tribute draw spells (e.g. Advance Draw: "Tribute 1 face-up Level 8 or higher monster you control; draw 2 cards"):
  // In Main Phase 1 with Battle Phase open, attack with our high-ATK / battle-burn monster FIRST and defer tributing it to Main Phase 2!
  if (/^tribute 1 face-up [^;]*monster you control;\s*draw \d+/i.test(effLow) && engine.phase === "MAIN1" && !st.cannotBattleThisTurn) {
    const reqLv = Number(effLow.match(/level (\d+) or higher/i)?.[1] || 0);
    const matchingOwn = (engine.players[player]?.monsters || []).filter(
      (m) => m && !m.faceDown && (reqLv === 0 || Number(m.card?.level || 0) >= reqLv)
    );
    const hasExpendable = matchingOwn.some((m, z) => {
      const a = engine.getStat(player, m.zone ?? z, "atk") ?? Number(m.card?.atk || 0);
      return a < 2200 && !/if this card battled[^.]*inflict/i.test(m.card?.desc || "");
    });
    if (matchingOwn.length > 0 && !hasExpendable) {
      return -350;
    }
  }

  // Hard blueprint & self-wipe vetoes MUST take precedence over generic Quick-Play / role shortcuts!
  const directBurn = extractDirectBurnAmount(effLow);
  if (directBurn > 0 && directBurn >= st.oppLp && !eff.delayedSelfWipe && !exceedsSafeLpPayment(card, st)) {
    return 2800 + directBurn;
  }
  const comboActBonus = getComboActivationBonus(engine, card, act, player, st);
  if (comboActBonus <= -500 && !st.hasLethalOnBoard) return comboActBonus;

  // Delayed End-Phase self-wipe (e.g. Limiter Removal): NEVER activate in Main Phase!
  if (eff.delayedSelfWipe && engine.phase !== "BATTLE") {
    return -2000;
  }

  // Effects that skip our Battle Phase (e.g. Ruffian Railcar 500-burn on MZONE, Soul Exchange without follow-up):
  // Never fire when we have live attackers that can deal >500 damage or clear an opponent monster, unless it kills right now!
  if (eff.skipsBattlePhase) {
    const burnMatch = effLow.match(/inflict (\d{3,4}) damage/);
    const burnAmt = burnMatch ? Number(burnMatch[1]) : 0;
    if (burnAmt > 0 && burnAmt >= st.oppLp) return 2500;
    if (!st.cannotBattleThisTurn) {
      const canProfitablyBattle =
        (st.projectedDamage || 0) > Math.max(500, burnAmt) ||
        (st.oppCount > 0 && st.maxOwnAtk > st.maxOppAtk && st.ownAttackReadyAtk > 0);
      if (canProfitablyBattle) return -850;
    }
    // Even if battle is already blocked (Turn 1 or Swords of Revealing Light), don't pay real card costs for tiny burn.
    if (eff.costlyHere && !burnAmt && !eff.plusOneHere) return -550;
    if (burnAmt > 0 && burnAmt <= 800 && st.cannotBattleThisTurn && !isDangerousCostDesc(effLow.replace("cannot conduct your battle phase", ""))) {
      return 420;
    }
  }

  // Effects that zero out battle damage for the turn (e.g. Revolving Switchyard trigger, Dark Ruler No More):
  // Never zero battle damage when we already have lethal on board!
  if (eff.zeroesBattleDamage && st.hasLethalOnBoard) {
    return -1500;
  }

  if (
    st.hasBoardLead &&
    (/(?:destroy|send) all (?:monsters|cards) on the field/i.test(effLow) ||
      /destroy all cards you control/i.test(effLow))
  ) {
    return -900;
  }

  // When we already have guaranteed lethal on board with no threatening backrow, just attack and win!
  if (st.hasLethalOnBoard && st.oppThreatStCount === 0) {
    if (name === "Pot of Greed" || name === "Upstart Goblin" || FREE_ADVANTAGE_SPELLS.has(name)) {
      return name === "Upstart Goblin" ? -500 : 300;
    }
    if (eff.costlyHere || eff.locksDirectAttack || act.location === OcgLocation.MZONE || act.location === OcgLocation.GRAVE) {
      return -800;
    }
  }

  if (name === "Temple of the Kings" && engine.players[player].hand.some(c => c.name === "Mystical Beast of Serket") &&
      (act.location === OcgLocation.HAND || engine.players[player].backrow[act.sequence]?.faceDown)) return 880;
  const comebackRemovalBoost =
    st.strategicState === "LOSING" || (st.oppBossOrFloodgateCount || 0) > 0
      ? Math.round((mods.losingRiskBonus || 0) * 0.55)
      : 0;
  if (name === "Dark Hole") {
    if (st.hasBoardLead && oppMons <= 1) return -600;
    return oppMons > ownMons + (ownMons === 0 ? 0 : 1) ? 920 + mods.boardBreakerBonus + comebackRemovalBoost : -500;
  }
  if (name === "Heavy Storm") {
    if (st.hasStrongLead && ownSt >= 2) return -600;
    return oppSt > ownSt || (oppSt >= 1 && ownSt === 0) ? 880 + mods.backrowClearBonus + comebackRemovalBoost : -500;
  }
  if (name === "Lightning Storm") {
    if (!((oppMons > 0 || oppSt > 0) && st.ownFaceUpCount === 0 && ownSt === 0)) return -500;
    return 940 + (oppSt >= 1 ? mods.backrowClearBonus : 0) + (oppMons >= 1 ? mods.boardBreakerBonus : 0) + comebackRemovalBoost;
  }
  if (lacksRevivalTarget(engine, player, card) || lacksBackrowTarget(engine, player, card, act.location)) return -500;
  if (isBackrowRemoval(card)) {
    return oppSt >= 1 ? 820 + mods.backrowClearBonus + comebackRemovalBoost : -500;
  }
  if (name === "Called by the Grave") {
    const oppHasMonGy = engine.players[1 - player].graveyard.some((c) => engine.isMonsterCard(c));
    return oppHasMonGy && hasValuableOppGyTarget(engine, player) ? 560 : -500;
  }
  if (name === 'Maxx "C"') {
    return engine.turnPlayer === player ? -500 : 880;
  }
  if (SINGLE_OPP_MON_DISRUPTIONS.has(name) && name !== "Book of Moon" && name !== "Enemy Controller") {
    if (
      (name === "Infinite Impermanence" || name === "Effect Veiler" || name === "Forbidden Chalice") &&
      engine.turnPlayer === player &&
      !(engine._activeChains?.length)
    ) {
      const hasThreatMon = (engine.players[1 - player]?.monsters || []).some((m, z) => {
        if (!m || m.faceDown || m.disabled) return false;
        const r = getCardRoles(m.card);
        const d = String(m.card?.desc || "").toLowerCase();
        const mStat = Math.max(engine.getStat(1 - player, z, "atk") || 0, engine.getStat(1 - player, z, "def") || 0);
        return (
          r.isOmniNegate ||
          r.isFloodgate ||
          /quick effect|cannot be destroyed|cannot be targeted|cannot target|once per turn[^.]*negate/.test(d) ||
          (mStat >= 2500 && Boolean(m.card?.desc))
        );
      });
      if (!hasThreatMon) return -350;
    }
    return oppMons >= 1 ? 860 + comebackRemovalBoost : -500;
  }
  if (name === "Raigeki" || name === "Lightning Vortex" || name === "Fissure" || name === "Smashing Ground") {
    if (name === "Lightning Vortex" && st.ownHandCount <= 1) return -400;
    if (name === "Lightning Vortex" && st.hasStrongLead && oppMons <= 1) return -500;
    return oppMons >= 1 ? 900 + mods.boardBreakerBonus + comebackRemovalBoost : -500;
  }
  if (name === "Snatch Steal" || name === "Change of Heart" || name === "Brain Control") {
    return oppMons >= 1 && ownMons < 5 ? 940 : -500;
  }
  // Control-swap spells (Creature Swap, Mystic Box, Shien's Spy, Switcheroroo):
  // NEVER hand over a stronger monster when we can just beat over theirs by battle!
  if (
    name === "Creature Swap" ||
    name === "Mystic Box" ||
    name === "Shien's Spy" ||
    name === "Switcheroroo" ||
    lowDesc.includes("switch control") ||
    lowDesc.includes("give control of 1")
  ) {
    if (oppMons === 0 || ownMons === 0) return -650;
    // Their choice may be a set monster of unknown value.
    if (name === "Creature Swap" && engine.players[1 - player].monsters.some(m => m?.faceDown)) return -650;
    const minOwnAtk = Math.min(...st.ownMonAtks.map((m) => m.atk));
    const maxOwnAtk = st.maxOwnAtk;
    const minOppAtk = Math.min(
      ...engine.players[1 - player].monsters
        .map((m, z) => (!m ? Infinity : (m.faceDown ? 1400 : (engine.getStat(1 - player, z, "atk") ?? 0))))
    );
    // If our weakest monster isn't clearly weaker than opponent's weakest/targetable monster, DO NOT swap!
    if (minOwnAtk + 200 >= minOppAtk) return -650;
    // If we can already cleanly beat their board AND don't have a tiny disposable body (<= 800), don't risk swapping!
    if (maxOwnAtk > st.maxOppFaceUpAtk && minOwnAtk > 800) return -650;
    // For Shien's Spy (only gives, doesn't take back!) — only use with 0 ATK / Acid Golem / harmful monsters
    if (name === "Shien's Spy") return minOwnAtk <= 0 ? 300 : -800;
    return 860;
  }
  if (REVIVAL_SPELLS.has(name)) {
    if (st.hasLethalOnBoard && oppSt === 0) return -400;
    if (st.hasStrongLead && ownMons >= 3) return -250; // Keep revive as Plan B if board gets wiped!
    return ownMons < 5 ? 870 : -500;
  }
  if (name === "Nobleman of Crossout") {
    const hasOppFd = engine.players[1 - player].monsters.some((m) => m && m.faceDown);
    return hasOppFd ? 860 : -500;
  }
  if (name === "Book of Moon" || name === "Enemy Controller") {
    return -200; // Save Quick-Plays for Battle / Chain unless no other play
  }
  if (FREE_ADVANTAGE_SPELLS.has(name)) {
    if (name === "Pot of Desires" && st.hasStrongLead) return -250; // Don't risk banishing combo pieces when already winning
    if (name === "Pot of Prosperity" && st.hasStrongLead && oppMons === 0) return -200;
    return 980;
  }
  if (name === "Harpie's Feather Duster") {
    return oppSt >= 1 ? 960 + mods.backrowClearBonus : -500;
  }
  if (name === "S:P Little Knight" || name === "Evil Box") {
    if (st.oppCount === 0 && !hasValuableOppGyTarget(engine, player)) return -600;
    if (st.hasStrongLead && name === "Evil Box" && !hasValuableOppGyTarget(engine, player)) return -500;
  }
  if (name === "Comic Cat") {
    // Only tribute-swap when opponent has a monster to tribute! Don't sacrifice our own winning board!
    if (oppMons === 0) {
      return st.hasStrongLead ? -600 : (ownMons > 0 && st.ownMonAtks.some((m) => m.atk <= 500) ? 580 : -500);
    }
    return 890;
  }
  if ((card?.race || "").toLowerCase() === "equip") {
    const hasOwnUp = engine.players[player].monsters.some((m) => m && !m.faceDown);
    if (!hasOwnUp) return -400;
    if (st.hasLethalOnBoard && oppSt === 0) return -300;
    return 640 + Math.round(mods.aggroSummonBonus * 0.8);
  }
  if (name === "The Fallen & The Virtuous") {
    const oppFaceUp = getOppFaceUpCount(engine, player);
    const canRevive = ownMons < 5 && hasEcclesiaOnFieldOrGy(engine, player) && hasAnyGyMonster(engine);
    if (canRevive) return st.hasStrongLead && ownMons >= 3 ? -250 : 780;
    if (oppFaceUp > 0) return engine.turnPlayer === player ? 720 : 860;
    return -650;
  }
  if ((card?.frameType || "").toLowerCase() === "spell" && (card?.race || "").toLowerCase() === "quick-play") {
    const isModalFieldDestroy =
      effLow.includes("destroy 1 face-up card on the field") ||
      effLow.includes("destroy 1 card on the field");
    if (isModalFieldDestroy && oppMons === 0 && oppSt === 0) {
      const canSafeRevive =
        /from either gy|from your gy|from the gy/.test(effLow) &&
        ownMons < 5 &&
        hasAnyGyMonster(engine);
      if (!canSafeRevive) return -650;
    }
    if (effLow.includes("fusion summon") || effLow.includes("ritual summon") || effLow.includes("special summon")) {
      if (st.hasLethalOnBoard) return -400;
      if (st.hasStrongLead && ownMons >= 3) return -300;
      if (
        !effLow.includes("fusion summon") &&
        !effLow.includes("ritual summon") &&
        !effLow.includes("from your hand") &&
        !effLow.includes("from your deck") &&
        !effLow.includes("from your extra deck") &&
        /from either gy|from your gy|from the gy/.test(effLow) &&
        !hasAnyGyMonster(engine)
      ) {
        return -550;
      }
      return seenCount === 0 ? 840 : -200;
    }
    // Pure combat stat-modifier Quick-Plays (Rush Recklessly, Shrink, Forbidden Lance, Limiter Removal) stay held for Battle/Chain!
    if (/\b(?:gains?|double|halve|lose|becomes?)\b[^.]*\batk\b/.test(effLow) && !eff.plusOneHere && !effLow.includes("destroy") && !effLow.includes("negate")) {
      return -350;
    }
    if (comboActBonus !== 0) {
      return comboActBonus < 0 ? comboActBonus : Math.min(990, 480 + comboActBonus * 0.55);
    }
    return oppMons > 0 && seenCount === 0 && isOffensiveCardDesc({ desc: effLow }) ? 360 : -220;
  }
  // Level modification (e.g. Stardust Illumination GY effect): only fire if we actually have Synchro/Xyz follow-up!
  if (isLevelTweakDesc(effLow) && !hasUsefulSynchroOrXyzPlay(engine, player, st)) {
    return -500;
  }
  // Pointless GY bounce/spin with no dangerous opponent GY target
  if (isSelfDestructiveRemovalDesc(effLow) && oppMons === 0 && !hasValuableOppGyTarget(engine, player)) {
    return -500;
  }
  const removalIgnitionScore = scoreFieldRemovalIgnition(engine, { ...card, desc: effLow }, act, player, st);
  if (removalIgnitionScore !== null) {
    if (removalIgnitionScore < 0) return removalIgnitionScore;
    if (eff.costlyHere && (st.hasStrongLead || st.ownHandCount <= 1)) return -400;
    return removalIgnitionScore;
  }
  if (comboActBonus <= -350 && !st.hasLethalOnBoard) return comboActBonus;

  // Generic fallback: evaluate net resource trade using location-specific effect text + role tagger + combo blueprint!
  if (seenCount > 0) return -200;
  const roles = getCardRoles(card);
  const isFieldOrGyAct = act.location === OcgLocation.MZONE || act.location === OcgLocation.GRAVE;
  const plusOne = eff.plusOneHere || (!isFieldOrGyAct && (roles.isDraw || roles.isSearcher));
  const costly = eff.costlyHere || (!isFieldOrGyAct && roles.isCostHeavy);
  const isPureNegateTrap = (effLow.includes("negate") || roles.isOmniNegate) && (card?.frameType || "").toLowerCase() === "trap";
  if (isPureNegateTrap && !engine._activeChains?.length) return -400;

  if (comboActBonus > 0) return Math.min(990, 480 + comboActBonus * 0.55);

  if (costly) {
    // When we already dominate the board, keep our resources & fallback plan instead of gambling/burning cards!
    if (st.hasStrongLead && (oppMons === 0 || !plusOne)) return -450;
    if (effLow.includes("tribute") && oppMons === 0 && !plusOne) return -450;
    if (effLow.includes("discard") && st.ownHandCount <= 1 && !plusOne) return -450;
    if (plusOne && oppMons > 0) return 600;
    if (effLow.includes("destroy") && oppMons === 0 && oppSt === 0) return -450;
    return oppMons > 0 || oppSt > 0 ? 440 : -350;
  }
  if (plusOne) {
    if (st.hasStrongLead && ownMons >= 3 && effLow.includes("special summon")) {
      // Save field extenders when already dominating so we have Plan B after a board wipe!
      return 300;
    }
    return 720;
  }
  if (st.hasStrongLead && oppMons === 0) return -200;
  return act.location === OcgLocation.HAND ? 380 : 280;
}

function canNormalSummonComboOutOfTrouble(engine, c, player, prompt, board) {
  if (!c) return false;
  const lowDesc = String(c.desc || "").toLowerCase();
  const roles = getCardRoles(c);
  const extraDeck = engine.players[player]?.fusionDeck || [];
  const hasExtraDeck = extraDeck.length > 0;
  const hasLink1 = extraDeck.some((f) => Number(f?.linkRating || 0) === 1);
  if (roles.isHandtrap && board.ownCount === 0 && !hasLink1) return false;

  const hasNormalSummonTrigger =
    /normal summon|when this card is summoned|if this card is summoned|if this card is normal or special summoned/.test(lowDesc);
  const hasActiveIgnition =
    /once per turn:|you can (?:discard|send|tribute|pay|target|detach|banish)[^.]*;/i.test(lowDesc);
  const hasBattleOrGyOnlyTrigger =
    !hasNormalSummonTrigger &&
    !hasActiveIgnition &&
    /destroyed by battle|after damage calculation|before damage calculation|at the start of the damage step|when this card is attacked|if this card is destroyed|sent from the field to the (?:gy|graveyard)|if this card is in your (?:gy|graveyard)/.test(lowDesc);

  if (hasBattleOrGyOnlyTrigger) {
    return hasExtraDeck && (board.ownCount >= 1 || hasLink1);
  }
  if (
    /special summon 1 .* from your (?:hand or )?deck/i.test(lowDesc) &&
    /negate its effects|effects are negated/i.test(lowDesc) &&
    !hasExtraDeck
  ) {
    return false;
  }
  if (
    /target 1 .* monster in your (?:gy|graveyard); special summon/i.test(lowDesc) &&
    !(engine.players[player]?.graveyard || []).some((g) => engine.isMonsterCard(g)) &&
    board.ownCount === 0
  ) {
    return false;
  }
  if (c.name === "Summoner Monk" && !(engine.players[player]?.hand || []).some((h) => engine.isSpellCard(h))) {
    return false;
  }
  if (c.name === "Doomcaliber Knight" && board.maxOppFaceUpAtk > Number(c.atk || 0)) {
    return false;
  }

  const hasLiveExtraClimb =
    hasExtraDeck &&
    (board.ownCount >= 1 ||
      (prompt.special_summons?.length || 0) > 0 ||
      hasLink1 ||
      (engine.players[player]?.hand || []).some(
        (h) => h && h.id !== c.id && /special summon this card|if you control/i.test(h.desc || "")
      ));
  if (engine.phase === "MAIN2") {
    return Boolean(roles.isOmniNegate || hasLiveExtraClimb);
  }
  const hasActiveBoardImpact =
    roles.isOmniNegate ||
    roles.isBoardBreaker ||
    (!hasBattleOrGyOnlyTrigger &&
      (hasNormalSummonTrigger ||
        getComboNormalSummonBonus(engine, c, player) > 0 ||
        roles.isRemoval ||
        roles.isStarter ||
        roles.isSearcher ||
        roles.isSpecialFromDeck));
  return Boolean(hasLiveExtraClimb || hasActiveBoardImpact);
}

function hasLiveBattleProtection(engine, player, excludeCard = null) {
  const p = engine.players?.[player];
  if (!p) return false;
  if ((p.hand || []).some((h) => h && h !== excludeCard && getCardRoles(h).isBattleHandtrap)) {
    return true;
  }
  return (p.backrow || []).some(
    (b) =>
      b &&
      /waboku|threatening roar|mirror force|negate attack|magic cylinder|sakuretsu armor|draining shield|dimensional prison/i.test(
        b.card?.name || "",
      ),
  );
}

function isImminentDanger(engine, player, board, excludeCard = null) {
  if (!board || board.ownCount > 0) return false;
  if (hasLiveBattleProtection(engine, player, excludeCard)) return false;
  return (
    (board.visibleAttack > 0 && board.visibleAttack >= board.ownLp) ||
    (board.visibleAttack >= 1800 && board.ownLp - board.visibleAttack <= 2200) ||
    board.visibleAttack >= 3000
  );
}

function scoreDefensiveSetCandidate(engine, player, sItem, board, plan, prompt, canCommitFn) {
  if (!canCommitFn(sItem, true)) return -1;
  const mc = getCardInfo(engine, sItem.code);
  if (!mc) return -1;
  const roles = getCardRoles(mc);
  const def = Number(mc.def || 0);
  const atk = Number(mc.atk || 0);
  const hand = engine.players?.[player]?.hand || [];
  const copies = hand.filter((h) => h?.name === mc.name).length;

  // Never set a monster whose hand ignition effect is ready to activate right now.
  if ((prompt.activates || []).some((a) => a.location === OcgLocation.HAND && a.code === sItem.code)) {
    return -1;
  }

  const danger = isImminentDanger(engine, player, board, mc);

  // Battle handtraps (Battle Fader, Swift Scarecrow, Kuriboh, Gorz) defend from hand!
  if (roles.isBattleHandtrap) {
    if (copies >= 2 && danger) return 40 + def * 0.1;
    return -1;
  }

  // Disruption handtraps (Ash, Veiler, Maxx "C", Ghost Belle, Lancea) stay in hand except in lethal desperation.
  if (roles.isHandtrap) {
    if (danger && (board.visibleAttack >= board.ownLp || (board.maxOppFaceUpAtk > 0 && def >= board.maxOppFaceUpAtk))) {
      return 25 + (copies >= 2 ? 90 : 0) + def * 0.12;
    }
    return -1;
  }

  // Purpose-built defensive / value set monsters: Flip, Battle-Indestructible, Floaters.
  if (roles.isFlip || roles.isBattleSafe || roles.isFloater) {
    return 1200 + def * 0.5 + (roles.isBattleSafe ? 750 : 0) + (roles.isFlip ? 650 : 0) + (roles.isFloater ? 500 : 0);
  }

  const hasLink1 = Boolean(plan?.extraProfile?.hasLink1 || (engine.players?.[player]?.fusionDeck || []).some((f) => Number(f?.linkRating || 0) === 1));
  const cond = inspectMonsterComboReadiness(mc, engine.players?.[player], board, hasLink1);
  const isPreciousCombo =
    roles.isHandOnlyEngine ||
    cond.worthHoldingForCombo ||
    roles.isStarter ||
    (plan?.scores?.get(mc.name) || 0) >= 80 ||
    plan?.tactics?.lead === mc.name;

  if (isPreciousCombo && copies === 1) {
    // If its DEF survives opponent's biggest visible attacker, setting it both blocks and keeps it alive for next turn!
    if (board.maxOppFaceUpAtk > 0 && def >= board.maxOppFaceUpAtk) {
      return 650 + def * 0.35;
    }
    // Only chump-block with a 1-of combo starter when facing imminent lethal / critical LP danger.
    if (danger) {
      return 180 + def * 0.15;
    }
    // Otherwise hold it safely in hand for next turn's multi-card combo chain.
    return -1;
  }

  return 500 + def * 0.45 + (copies >= 2 ? 250 : 0) + (def >= 1900 && def > atk ? 250 : 0) - Math.max(0, atk - 1600) * 0.2;
}

function pickBestDefensiveSet(engine, player, board, plan, prompt, canCommitFn) {
  let bestIdx = -1;
  let bestScore = -1;
  (prompt.monster_sets || []).forEach((s, idx) => {
    const sc = scoreDefensiveSetCandidate(engine, player, s, board, plan, prompt, canCommitFn);
    if (sc > bestScore) {
      bestScore = sc;
      bestIdx = idx;
    }
  });
  return { index: bestIdx, score: bestScore };
}

function pickIdleCmd(engine, prompt, collectOnly = false) {
  const player = prompt.player;
  const tracker = getTurnTracker(engine);
  const board = evaluateBoardState(engine, player, 0, prompt);

  if (collectOnly && (tracker.idleActions >= 16 || (board.hasLethalOnBoard && prompt.to_bp))) return [];
  const endPhaseFallback = () => {
    const hasBpCard = (engine.players[player]?.hand || []).some(
      (h) => h?.name === "Evenly Matched" || h?.name === "Sangen Kaimen",
    );
    if (prompt.to_bp && hasBpCard && tracker.idleActions < 22) {
      return { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_BP, index: null };
    }
    if (prompt.to_ep) {
      return { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_EP, index: null };
    }
    if (prompt.to_bp && tracker.idleActions < 22) {
      return { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_BP, index: null };
    }
    if (prompt.summons.length > 0) {
      return { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_SUMMON, index: 0 };
    }
    return { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_EP, index: null };
  };

  if (tracker.idleActions >= 16) {
    const hasPositiveAtk = engine.players[player].monsters.some(
      (m, z) => m && !m.faceDown && m.pos === "ATK" && evaluateBattleAttacks(engine, engine.getStat(player, z, "atk") || 0, m.card, player)
    );
    if (prompt.to_bp && hasPositiveAtk) {
      return { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_BP, index: null };
    }
    if (prompt.to_ep) {
      return { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_EP, index: null };
    }
    return endPhaseFallback();
  }

  // Take visible lethal before committing another card to the board.
  const mods = getTacticalModifiers(engine, player);
  const emitIdleTrace = (resp, candidateRaw, resourceCost, decisionLabel, reasonText) => {
    if (collectOnly || !engine || engine._searchOnly || engine._replaying) return resp;
    const baseRaw = engine._lastSearchTrace?.baselineRaw ?? scoreSearchPosition(engine, player, evaluateBoardState, 0, mods, 0);
    const candRaw = candidateRaw ?? engine._lastSearchTrace?.candidateRaw ?? baseRaw;
    recordAiDecisionTrace(engine, {
      turn: engine.turn,
      phase: engine.phase,
      player,
      profileId: mods.cfg?.profileId || "Standard",
      tier: mods.cfg?.tier ?? 4,
      boardState: board.strategicState || "EQUAL",
      threatLevel: board.threats?.threatLevel || "LOW",
      primaryThreat: board.threats?.primaryThreat?.name || null,
      baselineRaw: Math.round(baseRaw),
      candidateRaw: Math.round(candRaw),
      boardScore: normalizeBoardScore(baseRaw),
      candidateScore: normalizeBoardScore(candRaw),
      resourceCost: resourceCost || "NONE",
      decision: decisionLabel,
      reason: reasonText,
    });
    return resp;
  };

  // Immediate guaranteed effect-damage lethal (e.g. Gustav Max 2000 burn, Poison of the Old Man 800 burn)
  // takes priority even if Battle Phase is blocked (Turn 1 / Swords of Revealing Light).
  if ((prompt.activates || []).length > 0 && board.oppLp > 0) {
    let lethalBurnIdx = -1;
    let lethalBurnAmt = 0;
    prompt.activates.forEach((a, idx) => {
      const c = getCardInfo(engine, a.code);
      const eff = inspectActivatedEffect(engine, c, a);
      if (eff.delayedSelfWipe || exceedsSafeLpPayment(c, board)) return;
      const amt = extractDirectBurnAmount(eff.activeText);
      if (amt >= board.oppLp && amt > lethalBurnAmt) {
        lethalBurnAmt = amt;
        lethalBurnIdx = idx;
      }
    });
    if (lethalBurnIdx !== -1 && (board.threats?.publicNegateCount || 0) === 0) {
      const act = prompt.activates[lethalBurnIdx];
      const actCard = getCardInfo(engine, act.code);
      const key = `${act.code}:${act.location}:${act.sequence}`;
      if ((tracker.activatedCodes.get(key) || 0) < 1) {
        if (!collectOnly) {
          tracker.activatedCodes.set(key, 1);
          tracker.idleActions++;
        }
        const resp = { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_ACTIVATE, index: lethalBurnIdx };
        if (collectOnly) return [{ response: resp, score: 12000 + lethalBurnAmt, key }];
        return emitIdleTrace(
          resp,
          1000000,
          "LOW",
          `ACTIVATE ${actCard?.name || "BURN"} (LETHAL)`,
          `Guaranteed effect damage lethal (${lethalBurnAmt} >= ${board.oppLp} LP)`
        );
      }
    }
  }

  const battleOpen =
    prompt.to_bp &&
    engine.phase === "MAIN1" &&
    !board.cannotBattleThisTurn &&
    !board.battleDamageZeroed &&
    board.oppThreatStCount === 0 &&
    board.oppCount === board.oppFaceUpCount;
  if (battleOpen && board.projectedDamage > 0 && board.projectedDamage >= board.oppLp) {
    return emitIdleTrace(
      { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_BP, index: null },
      30000,
      "NONE",
      "ENTER BATTLE PHASE",
      "Reliable lethal on board without threatening opponent backrow"
    );
  }

  const plan = engine.aiPlans?.[player];
  const interrupted = engine.turnInterrupted?.[player]?.size
    ? engine.turnInterrupted[player]
    : engine.arenaInterrupted?.[player];
  const strategy = (card, action) =>
    arenaBonus(plan, card, action, board, engine.players[player], engine.turn, engine.phase, interrupted, tracker.previousArenaCard) +
    routeValue(plan, card, action, engine.players[player], board) +
    familyValue(plan, card, action, engine.players[player], board) +
    genericSynergyBonus(plan, card, action, board, engine.players[player]) -
    // Prefer a different legal line after any negation across ALL decks, without banning retries.
    (action === "activate" && interrupted?.has(card?.name) ? 1700 : 0);
  // Preserve OCGCore indices even when all five Exodia pieces must stay in hand.
  const canCommit = (item, setting = false) => {
    const card = getCardInfo(engine, item.code);
    return !isProtectedPiece(plan, card?.name) && worthSummoning(engine, player, board, card, setting);
  };
  const bestDefSet = pickBestDefensiveSet(engine, player, board, plan, prompt, canCommit);
  const canSetMonster = bestDefSet.index >= 0;
  const fallbackSummon = prompt.summons.findIndex((item) => {
    if (!canCommit(item)) return false;
    const c = getCardInfo(engine, item.code);
    const r = getCardRoles(c);
    if (r.isHandtrap || r.isBattleHandtrap || r.isHandOnlyEngine) return false;
    return true;
  });
  let holdCombo = false;
  let rejectedHighRiskCandidate = null;
  const recordRejectedCandidate = (card, costLabel, penaltyRaw, reason) => {
    if (!rejectedHighRiskCandidate || penaltyRaw < rejectedHighRiskCandidate.penaltyRaw) {
      rejectedHighRiskCandidate = { cardName: card?.name || "Card", costLabel, penaltyRaw, reason };
    }
  };
  const moves = [];
  const addMove = (action, index, score, key = null, meta = null) => {
    const move = { response: { type: OcgResponseType.SELECT_IDLECMD, action, index }, score, key, meta };
    if (plan?.arena) {
      const list = action === SelectIdleCMDAction.SELECT_ACTIVATE ? prompt.activates :
        action === SelectIdleCMDAction.SELECT_SPECIAL_SUMMON ? prompt.special_summons :
        action === SelectIdleCMDAction.SELECT_SUMMON ? prompt.summons : null;
      if (list?.[index]) move.arenaCard = getCardInfo(engine, list[index].code)?.name;
    }
    moves.push(move);
  };
  // 1. Special Summons (Extra Deck, Pendulum Zones, or Hand/GY)
  if (prompt.special_summons.length > 0) {
    const maxOwnAtk = board.maxOwnAtk;
    const threat = board.maxOppAtk;
    const extraDeck = engine.players[player]?.fusionDeck || [];
    prompt.special_summons.forEach((s, idx) => {
      const sKey = `sp:${s.code}:${s.location}`;
      const cnt = tracker.activatedCodes.get(sKey) || 0;
      if (cnt >= 2) return;
      const card = getCardInfo(engine, s.code);
      if (missingSummonSupport(engine, player, card)) return;
      const name = card?.name || "";
      const lowDesc = (card?.desc || "").toLowerCase();
      const candAtk = Number(card?.atk || 0);
      let sc = scoreMonsterCard(card);
      // Galaxy-Eyes from hand trades two 2000+ bodies for one. Avoid cycling
      // copies or giving up a winning board. Its temporary banish can still
      // answer a blocker the current attackers cannot beat.
      if (s.location === OcgLocation.HAND && name === "Galaxy-Eyes Photon Dragon") {
        const tributes = board.ownMonAtks.filter(m => !m.faceDown && m.atk >= 2000);
        if (tributes.length >= 2 && (cnt > 0 || tributes.some(m => m.card?.name === name) ||
            (!board.oppCount || board.maxOwnAtk > board.maxOppAtk) &&
            tributes.filter(m => m.pos === "ATK").length >= 2)) return;
      }
      if (s.location === OcgLocation.SZONE) {
        if (board.hasStrongLead && board.ownCount >= 3) return; // Keep Pendulum resources as Plan B
        sc += 900;
      }
      if (s.location === OcgLocation.EXTRA) {
        const comboAdvice = getComboSpecialSummonAdvice(engine, card, s, player, board);
        if (comboAdvice.bonus <= -1500) {
          recordRejectedCandidate(card, "HIGH", comboAdvice.bonus, `Preserve superior Xyz/Boss material instead of summoning ${name}`);
          return;
        }
        const roles = getCardRoles(card);
        const candProf = getMonsterTacticalProfile({ card, faceDown: false, overlayCards: [1, 2] }, true);
        const isEliteBoss =
          ELITE_EXTRA_BOSSES.has(name) ||
          roles.isOmniNegate ||
          roles.isQuickProtection ||
          roles.isMultiAttack ||
          comboAdvice.allowOverride;
        if (board.hasLethalOnBoard && !ELITE_EXTRA_BOSSES.has(name) && !comboAdvice.allowOverride) return;
        // S:P Little Knight / direct-attack lockers should NOT be made on an empty board in Main 1!
        if ((name === "S:P Little Knight" || roles.isDirectAtkLock) && board.oppCount === 0 && engine.phase === "MAIN1" && board.ownAtkSum > 0) {
          return;
        }

        // Rank own monsters by true tactical sacrifice cost (ATK + protection + quick disruption - detach/material bonus)
        const byMatCost = [...board.ownMonAtks].sort((a, b) => (a.materialCost ?? a.atk) - (b.materialCost ?? b.atk));
        const isXyzRankUpOverlay =
          card?.frameType === "xyz" &&
          /you can also xyz summon (?:this card|"[^"]+") by using/i.test(lowDesc) &&
          board.ownMonAtks.some((m) => !m.faceDown && m.card?.frameType === "xyz");
        const reincarnateMatch = lowDesc.match(/if this card is link summoned using "([^"]+)" as material/i);
        const reincarnateMatName = reincarnateMatch ? reincarnateMatch[1].toLowerCase() : "";
        const ownHasReincarnateBase = Boolean(
          reincarnateMatName && board.ownMonAtks.some((m) => !m.faceDown && (m.card?.name || "").toLowerCase() === reincarnateMatName)
        );
        const hasSanctuaryField =
          engine.players[player]?.fieldSpell &&
          !engine.players[player].fieldSpell.faceDown &&
          !engine.players[player].fieldSpell.disabled &&
          engine.players[player].fieldSpell.card?.name === "Salamangreat Sanctuary";
        const isSanctuary1CardReincarnate = Boolean(reincarnateMatch && ownHasReincarnateBase && hasSanctuaryField);

        // Reincarnation Link-4 & Main-Phase-2 Boss preservation guards:
        if (isSanctuary1CardReincarnate && /destroy all cards your opponent controls/i.test(lowDesc) && board.oppCount + board.oppStCount === 0) {
          return;
        }
        const req = isXyzRankUpOverlay || isSanctuary1CardReincarnate
          ? 1
          : Math.min(byMatCost.length, Math.max(1, card?.linkRating || ((card?.frameType === "synchro" || card?.frameType === "xyz") ? 2 : 1)));
        if (reincarnateMatch && !isSanctuary1CardReincarnate) {
          // Never spend 3-4 monsters (including an existing copy of the same boss!) without Sanctuary just to re-summon the same monster!
          if (req >= 3 && ownHasReincarnateBase) return;
          // Non-reincarnated Link-4 whose board wipe requires reincarnation (e.g. Salamangreat Pyro Phoenix without Pyro Phoenix on field):
          // never sacrifice >=3 monsters or an active >=2500 Boss for a vanilla 2800 body!
          if (!ownHasReincarnateBase && req >= 3 && /destroy all cards your opponent controls/i.test(lowDesc)) {
            const oppHasLinkGy = (engine.players[1 - player]?.graveyard || []).some((g) => (g?.frameType || "").toLowerCase() === "link");
            if (!oppHasLinkGy && (board.hasBoardLead || maxOwnAtk >= candAtk || maxOwnAtk >= 2500)) return;
          }
        }
        // In Main Phase 2 on an empty opponent monster board, never link away an active >=2800 ATK Boss (e.g. Borreload Dragon 3000)
        // into a smaller Extra Deck monster unless it adds our first live omni-negate!
        if (engine.phase === "MAIN2" && board.oppCount === 0 && maxOwnAtk >= 2800 && candAtk < maxOwnAtk && !(roles.isOmniNegate && board.ownLiveNegates === 0)) {
          return;
        }
        const usedMats = isXyzRankUpOverlay
          ? [...board.ownMonAtks].filter((m) => !m.faceDown && m.card?.frameType === "xyz").sort((a, b) => (a.materialCost ?? a.atk) - (b.materialCost ?? b.atk)).slice(0, 1)
          : isSanctuary1CardReincarnate
            ? [...board.ownMonAtks].filter((m) => !m.faceDown && (m.card?.name || "").toLowerCase() === reincarnateMatName).slice(0, 1)
            : byMatCost.slice(0, req);
        const lostAtk = usedMats.reduce((sum, m) => sum + m.atk, 0);
        const lostTactical = usedMats.reduce((sum, m) => sum + (m.tacticalBonus || 0), 0);
        const remainingMons = board.ownMonAtks.filter((m) => !usedMats.includes(m));
        const remainingMax = remainingMons.length ? Math.max(...remainingMons.map((m) => m.atk)) : 0;
        const maxAfter = Math.max(candAtk, remainingMax);
        const totalAfter = board.ownAtkSum - lostAtk + candAtk;

        // Generic Extra Deck stepping stone recognition (verified by multi-step lookahead in searchMainPhase):
        // 1. On-summon or ignition extender/searcher (e.g. Splash Mage, Alembertian, Halq/Speeder)
        // 2. Xyz monster with a discovered rank-up target in Extra Deck (e.g. Cyber Dragon Nova -> Infinity)
        // 3. Synchro Tuner when a higher-level Synchro boss exists in Extra Deck
        const hasUpgradeTarget = Boolean(
          plan?.links?.some((l) => l.from === name && l.kind === "upgrade" && extraDeck.some((e) => e?.name === l.to))
        );
        const isSynchroTunerStep =
          card?.frameType === "synchro" &&
          Boolean(card?.isTuner) &&
          extraDeck.some((e) => e?.frameType === "synchro" && Number(e?.level || 0) > Number(card?.level || 0));
        const hasIgnitionReviveOrExtend =
          /you can target 1 [^.;]* in your (?:gy|graveyard);\s*special summon/i.test(lowDesc) &&
          (engine.players[player]?.graveyard || []).some((g) => engine.isMonsterCard(g));
        const isComboSteppingStone =
          name !== "S:P Little Knight" &&
          !roles.isDirectAtkLock &&
          !board.hasStrongLead &&
          (hasUpgradeTarget ||
            isSynchroTunerStep ||
            (maxOwnAtk < 2400 &&
              (roles.isStarter ||
                roles.isExtender ||
                roles.isSearcher ||
                roles.isSpecialFromDeck ||
                hasIgnitionReviveOrExtend ||
                (/(?:when|if) this card is (?:link|synchro|xyz|fusion) summoned/i.test(lowDesc) &&
                  /\b(?:add 1|special summon|set 1|draw \d|send 1)\b/i.test(lowDesc)))));

        // Hard anti-downgrade gate: NEVER sacrifice live negates, floodgates, or quick-protection towers (e.g. Super Dora!)
        // into an Extra Deck monster of lower tactical protection/interaction value!
        const nonBossOwnCount = board.ownMonAtks.filter((m) => !m.faceDown && !m.isTowerOrBoss).length;
        const consumesLiveBoss = usedMats.some((m) => !m.faceDown && m.isTowerOrBoss);
        const candTacticalTotal = candAtk + candProf.tacticalBonus;
        const lostTacticalTotal = lostAtk + lostTactical;
        const wouldDowngradeBoss =
          consumesLiveBoss &&
          !comboAdvice.allowOverride &&
          nonBossOwnCount < req &&
          candProf.tacticalBonus + 250 < lostTactical &&
          !(board.oppCount > 0 && !board.cannotBattleThisTurn && candAtk > board.maxOppAtk && maxOwnAtk <= board.maxOppAtk);
        if (wouldDowngradeBoss) {
          recordRejectedCandidate(card, "HIGH", -2200, `Avoid sacrificing high-value Boss Monster for lower tactical value (${name})`);
          return;
        }

        if (!isEliteBoss) {
          // Link monsters cannot enter Defense Position: avoid making a weak Link when behind with no payoff/follow-up
          if (
            card?.frameType === "link" &&
            board.maxOppFaceUpAtk >= candAtk + 400 &&
            !roles.isOmniNegate &&
            !comboAdvice.allowOverride
          ) {
            const hasActiveLinkPayoff =
              (roles.isRemoval && !/end phase/i.test(lowDesc)) ||
              (isComboSteppingStone && (board.ownHandCount >= 1 || board.ownCount > req || hasIgnitionReviveOrExtend));
            if (!hasActiveLinkPayoff) return;
          }
          // Link-1 / low-ATK Link-2 on a winning board
          if (board.hasStrongLead && candAtk <= maxOwnAtk + 200) {
            recordRejectedCandidate(card, "MEDIUM", -1400, `Preserve winning board instead of downgrading into ${name}`);
            return;
          }
          // Net ATK + tactical drop while we already match/beat opponent's board (fixes Dharc 1850 / S:P 1600 over Chaos Angel 3500 / Super Dora!)
          if (!isComboSteppingStone && maxOwnAtk >= threat && (totalAfter < board.ownAtkSum - 100 || maxAfter < maxOwnAtk - 100 || candTacticalTotal < lostTacticalTotal - 200)) {
            recordRejectedCandidate(card, "HIGH", -1600, `Material value exceeds ${name} tactical value`);
            return;
          }
          // Even when behind, don't downgrade a monster into a weaker Link-1/2 with no removal/negate payoff
          if (!isComboSteppingStone && candAtk < lostAtk - 200 && !(lowDesc.includes("negate") || lowDesc.includes("destroy") || lowDesc.includes("banish"))) return;
          // Never consume a high-ATK or high-tactical boss monster (>= 2500) to make a smaller non-elite Extra Deck monster
          if (!isComboSteppingStone && maxOwnAtk >= 2500 && byMatCost.length <= req + 1 && candAtk < maxOwnAtk && !lowDesc.includes("negate")) {
            recordRejectedCandidate(card, "HIGH", -1800, `Refuse sacrificing >=2500 ATK Boss for non-elite ${name}`);
            return;
          }
          // For monsters requiring DARK material (e.g. Dharc), check realistic material loss too!
          if (lowDesc.includes("including a dark") && name.includes("Dharc")) {
            const darkOppGy = engine.players[1 - player].graveyard.some((g) => (g?.attribute || "").toUpperCase() === "DARK");
            if (!darkOppGy && candAtk <= maxOwnAtk) return;
          }
          // Check strict ATK-sum improvement on empty board unless this Extra Deck monster is a genuine combo stepping stone
          if (!isComboSteppingStone && board.oppCount === 0 && totalAfter <= board.ownAtkSum && candProf.tacticalBonus <= lostTactical) return;
          sc += isComboSteppingStone ? 420 : 250;
        } else {
          // Elite boss / combo stepping stone upgrade: protect strong boards and prevent reckless Turn 2+ over-linking
          const hasPayoff =
            roles.isOmniNegate ||
            roles.isQuickProtection ||
            roles.isQuickDisruption ||
            roles.isRemoval ||
            lowDesc.includes("negate") ||
            lowDesc.includes("destroy") ||
            lowDesc.includes("banish");
          const addsNewProtection = (roles.isOmniNegate || roles.isQuickProtection) && lostTactical < 800;
          if (!comboAdvice.allowOverride && board.hasStrongLead && board.ownCount >= 2 && board.oppCount === 0 && totalAfter < board.ownAtkSum - 800 && !addsNewProtection) return;
          if (!comboAdvice.allowOverride && req >= 2 && (engine.turn ?? 1) > 1 && maxOwnAtk >= threat && totalAfter < board.ownAtkSum - 1400 && !addsNewProtection) return;
          if (!comboAdvice.allowOverride && req >= 2 && board.oppCount > 0 && candAtk < board.maxOppFaceUpAtk && !hasPayoff) return;
          if (!comboAdvice.allowOverride && req >= 2 && board.oppCount === 0 && totalAfter < board.ownAtkSum - 1200 && !addsNewProtection) return;
          sc += 650 + comboAdvice.bonus + Math.round(candProf.tacticalBonus * 0.25);
        }
      } else if (s.location === OcgLocation.HAND || s.location === OcgLocation.GRAVE) {
        // Gilasaurus-style opponent free GY revival guard: never hand opponent a free GY blocker when we lead or hold lethal!
        if (s.location === OcgLocation.HAND && /your opponent can special summon 1 monster from (?:their|either player's) (?:gy|graveyard)/i.test(lowDesc)) {
          const oppGyMons = (engine.players[1 - player]?.graveyard || []).filter((g) => g && engine.isMonsterCard(g));
          if (oppGyMons.length > 0) {
            const maxOppGyBody = Math.max(...oppGyMons.map((g) => Math.max(Number(g.atk || 0), Number(g.def || 0))));
            const openLethalNow = !board.cannotBattleThisTurn && !board.battleDamageZeroed && board.oppCount === 0 && board.ownAttackReadyAtk >= board.oppLp;
            if (openLethalNow || board.hasBoardLead || board.strategicState === "WINNING" || maxOppGyBody >= 1800) {
              return;
            }
          }
        }
        // Kaiju hand gate: don't tribute a weak harmless opponent monster into a 3300 Kaiju when we already beat it by battle!
        if (s.location === OcgLocation.HAND && lowDesc.includes("to your opponent's field") && lowDesc.includes("tribut")) {
          const oppMonsList = engine.players[1 - player]?.monsters || [];
          const oppAlreadyHasKaiju = oppMonsList.some((m) => m && !m.faceDown && /kaiju/i.test(m.card?.name || ""));
          if (!oppAlreadyHasKaiju) {
            const oppHasBossThreat = oppMonsList.some((m) => {
              if (!m || m.faceDown || m.disabled) return false;
              const mr = getCardRoles(m.card);
              const md = String(m.card?.desc || "").toLowerCase();
              return mr.isOmniNegate || mr.isFloodgate || md.includes("cannot be destroyed by battle") || md.includes("unaffected");
            });
            const oppNeedsKaijuOut =
              oppHasBossThreat ||
              oppMonsList.some((m) => m && (m.faceDown || /cannot be destroyed by (?:either )?battle/i.test(m.card?.desc || ""))) ||
              board.maxOppAtk >= Math.max(1800, board.maxOwnAtk);
            if (!oppNeedsKaijuOut) {
              return;
            }
            const hasImmediateOut =
              board.maxOwnAtk > candAtk ||
              (engine.players[player]?.monsters || []).some((m) => m && !m.faceDown && m.card?.name === "Cyber Dragon Infinity") ||
              ((engine.players[player]?.fusionDeck || []).some((f) => /chimeratech (?:megafleet|fortress)/i.test(f?.name || "")) &&
                (engine.players[player]?.monsters || []).some((m) => m && !m.faceDown && /cyber dragon/i.test(m.card?.name || "")));
            if (!oppHasBossThreat && board.maxOppAtk < candAtk - 300 && !hasImmediateOut) {
              return;
            }
          }
        }
        // Save extra extenders in hand if we already dominate with >= 3 monsters (Plan B against board wipes!)
        if (board.hasStrongLead && board.ownCount >= 3 && candAtk < board.maxOwnAtk && !ELITE_EXTRA_BOSSES.has(name)) {
          return;
        }
      }
      if (sc > 200) {
        const spRoles = getCardRoles(card);
        const aggroSp = (candAtk >= 2400 || spRoles.isMultiAttack || spRoles.isPiercing) ? mods.aggroSummonBonus : 0;
        addMove(
          SelectIdleCMDAction.SELECT_SPECIAL_SUMMON,
          idx,
          sc + aggroSp + strategy(card, "special") + Math.round(planBonus(plan, card, "special", board, engine.players[player], interrupted) * mods.comboPlanScale),
          sKey
        );
      }
    });
  }

  // 2. Spells / Effects (route all viable >=320 activations through searchMainPhase so lookahead can veto bad extensions!)
  if (prompt.activates.length > 0) {
    prompt.activates.forEach((a, idx) => {
      const card = getCardInfo(engine, a.code);
      const eff = inspectActivatedEffect(engine, card, a);
      const sc = scoreActivationValue(engine, a, player, tracker, board);
      if (sc >= 320) {
        addMove(
          SelectIdleCMDAction.SELECT_ACTIVATE,
          idx,
          sc + strategy(card, "activate") + Math.round(planBonus(plan, card, "activate", board, engine.players[player], interrupted) * mods.comboPlanScale),
          `${a.code}:${a.location}:${a.sequence}`,
          { cardName: card?.name || "Effect", resourceCost: eff.resourceCostLabel }
        );
      } else if (sc <= -500) {
        recordRejectedCandidate(
          card,
          eff.resourceCostLabel,
          sc,
          eff.delayedSelfWipe
            ? `Refuse delayed End-Phase self-wipe (${card?.name}) outside lethal Battle Phase`
            : eff.skipsBattlePhase
              ? `Refuse skipping Battle Phase (${card?.name}) while board holds superior combat pressure`
              : `Skip negative-value optional effect (${card?.name})`
        );
      }
    });
  }

  // Plan B anti-overextension: if we already have >= 3 monsters and a strong lead on an empty board,
  // hold spare Normal Summons / weak monsters in hand as recovery instead of walking into a board wipe!
  const cautiousVsWipes = mods.oppBackrowThreat >= 0.45 || mods.oppAggroThreat >= 0.45;
  const holdHandAsFallback =
    mods.overextendGuard &&
    ((board.hasStrongLead && board.oppCount === 0 && board.ownFaceUpCount >= 2 && board.ownHandCount <= 2) ||
      (cautiousVsWipes && board.hasBoardLead && board.ownFaceUpCount >= 3 && board.ownHandCount <= 2));

  // 3. Normal Summon strongest ATK monster (or combo starter / Tuner when Extra Deck / on-summon effect is present)
  const threat = board.maxOppAtk;
  const hasExtraDeck = (engine.players[player]?.fusionDeck?.length || 0) > 0;
  const hasLink1Extra = (engine.players[player]?.fusionDeck || []).some((f) => Number(f?.linkRating || 0) === 1);
  if (!holdHandAsFallback) {
    prompt.summons.forEach((s, idx) => {
      if (!canCommit(s)) return;
      const c = getCardInfo(engine, s.code);
      const atk = Number(c?.atk || 0);
      const def = Number(c?.def || 0);
      const level = Number(c?.level || 0);
      const lowDesc = (c?.desc || "").toLowerCase();
      const roles = getCardRoles(c);
      if (roles.isFlip) return;

      const copiesInHand = (engine.players[player]?.hand || []).filter((h) => h?.name === c?.name).length;

      // Never Normal Summon battle handtraps (Kuriboh / Battle Fader / Swift Scarecrow / Gorz) unless exact lethal!
      if (roles.isBattleHandtrap) {
        const exactLethalPush =
          atk > 0 &&
          board.oppCount === 0 &&
          board.oppThreatStCount === 0 &&
          (board.projectedDamage || 0) + atk >= board.oppLp;
        if (!exactLethalPush) return;
      }

      // Never Normal Summon hand-only engine monsters (King of the Swamp / Junk Converter / Illusion of Chaos)
      // when their hand effect is live or when we don't have a real Extra Deck comeback climb!
      if (roles.isHandOnlyEngine) {
        const hasHandAct = (prompt.activates || []).some((a) => a.location === OcgLocation.HAND && a.code === s.code);
        if (hasHandAct) return;
        const canClimbComeback = !board.hasBoardLead && board.ownCount >= 1 && hasExtraDeck;
        if (!canClimbComeback) return;
      }

      // Disruption handtraps (Ash, Veiler, Maxx "C", Ghost Ogre, Ghost Belle, Droll, Lancea, Skull Meister):
      // NEVER treat them as generic Lv<=4 combo starters!
      let handtrapOpportunityPenalty = 0;
      if (roles.isHandtrap) {
        if (atk >= 1600) {
          const usefulBeater =
            !board.hasStrongLead &&
            (copiesInHand >= 2 || board.oppLp <= 3400 || (board.oppCount > 0 && atk > board.maxOppAtk));
          if (!usefulBeater) return;
          handtrapOpportunityPenalty = 220;
        } else {
          const synchroComeback =
            !board.hasBoardLead &&
            Boolean(c?.isTuner) &&
            board.ownCount >= 1 &&
            Boolean(plan?.extraProfile?.hasSynchro);
          if (!synchroComeback) return;
          handtrapOpportunityPenalty = 420;
        }
      }

      const hasNormalSummonTrigger =
        lowDesc.includes("normal summon") ||
        lowDesc.includes("when this card is summoned") ||
        lowDesc.includes("if this card is summoned");
      const cond = inspectMonsterComboReadiness(c, engine.players[player], board, hasLink1Extra);
      const comboNormal = getComboNormalSummonBonus(engine, c, player);
      if (comboNormal < -200) return;

      const isCoreStarter =
        !roles.isHandtrap &&
        !roles.isBattleHandtrap &&
        !roles.isHandOnlyEngine &&
        (roles.isStarter || hasNormalSummonTrigger || comboNormal > 0 || (plan?.scores?.get(c?.name) || 0) >= 80);

      // Advantage preservation ("có lợi thế khi chưa cần dùng tới combo"):
      // When already dominating with 2+ face-up monsters, hold 1-card core starters in hand as Wave-2 insurance!
      if (mods.overextendGuard && board.hasStrongLead && board.ownFaceUpCount >= 2 && isCoreStarter) {
        return;
      }

      const oppAtkThreat = board.maxOppFaceUpAtk || 0;
      // Hold unready conditional combo starters / dead lone Tuners instead of throwing them naked onto the board!
      if (cond.worthHoldingForCombo && atk < Math.max(1500, oppAtkThreat)) {
        return;
      }

      const isComboStarter =
        !roles.isHandtrap &&
        !roles.isBattleHandtrap &&
        !roles.isHandOnlyEngine &&
        !cond.worthHoldingForCombo &&
        (hasNormalSummonTrigger || (hasExtraDeck && (Boolean(c?.isTuner) || (level <= 4 && (board.ownCount >= 1 || hasLink1Extra || prompt.special_summons.length > 0)))));

      // When facing a bigger face-up threat, Set passive/battle floaters & dead starters face-down instead of bleeding LP!
      if (oppAtkThreat > 0 && atk < oppAtkThreat && canSetMonster) {
        if (!canNormalSummonComboOutOfTrouble(engine, c, player, prompt, board)) return;
      }
      if (atk >= 1100 || (atk >= def && atk >= threat && atk > 0) || isComboStarter || (roles.isStarter && !cond.worthHoldingForCombo) || comboNormal > 0 || handtrapOpportunityPenalty > 0) {
        const aggroNm = (atk >= 2400 || roles.isMultiAttack || roles.isPiercing) ? mods.aggroSummonBonus : 0;
        const summonScore =
          Math.max(atk, (isComboStarter || (roles.isStarter && !cond.worthHoldingForCombo)) ? 1450 : atk) +
          (hasNormalSummonTrigger && !cond.worthHoldingForCombo ? 420 : 0) +
          (hasExtraDeck && c?.isTuner && !roles.isHandtrap && !cond.worthHoldingForCombo ? 260 : 0) +
          comboNormal +
          aggroNm -
          handtrapOpportunityPenalty;
        addMove(
          SelectIdleCMDAction.SELECT_SUMMON,
          idx,
          summonScore + strategy(c, "summon") + Math.round(planBonus(plan, c, "summon", board, engine.players[player], interrupted) * mods.comboPlanScale)
        );
      }
    });
  }
  // When trailing on board, include best defensive Set in search so lookahead can fold fizzling starters into Defense!
  if (!holdHandAsFallback && board.maxOppFaceUpAtk > board.maxOwnAtk && canSetMonster && board.ownCount < 5) {
    const mc = getCardInfo(engine, prompt.monster_sets[bestDefSet.index].code);
    const mr = getCardRoles(mc);
    const bestDef = Number(mc?.def || 0);
    addMove(
      SelectIdleCMDAction.SELECT_MONSTER_SET,
      bestDefSet.index,
      1050 +
        Math.round(Math.min(2400, bestDef) * 0.45) +
        (mr.isFlip ? 450 : 0) +
        (mr.isBattleSafe ? 380 : 0) +
        (mr.isFloater ? 260 : 0) +
        (board.ownLp <= 3000 ? 350 : 0),
      "mset"
    );
  }
  if (moves.length || collectOnly) {
    // Allow high-impact activations (board wipes, free draws, searchers, boss ignition removals) alongside Special Summons.
    const moveTier = (m) => {
      if (m.response.action === SelectIdleCMDAction.SELECT_ACTIVATE && m.score >= 820) return 0;
      if (m.response.action === SelectIdleCMDAction.SELECT_SPECIAL_SUMMON) return 0;
      if (m.response.action === SelectIdleCMDAction.SELECT_ACTIVATE) return 1;
      if (m.response.action === SelectIdleCMDAction.SELECT_SUMMON) return 2;
      return 3;
    };
    moves.sort((a, b) => moveTier(a) - moveTier(b) || b.score - a.score);
    if (collectOnly) return moves;
    const move = searchMainPhase(engine, prompt, moves, tracker, {
      next: fork => pickIdleCmd(fork, fork.pendingPrompt, true),
      decide: chooseOcgAiResponse,
      evaluate: evaluateBoardState,
      init: fork => aiStateByEngine.set(fork, {
        ...tracker, activatedCodes: new Map(tracker.activatedCodes), posChangedKeys: new Set(tracker.posChangedKeys),
      }),
      track: (duel, choice) => {
        const state = getTurnTracker(duel);
        if (choice.arenaCard) state.previousArenaCard = choice.arenaCard;
        if (choice.key) state.activatedCodes.set(choice.key, (state.activatedCodes.get(choice.key) || 0) + 1);
        state.idleActions++;
      },
    });
    if (move) {
      if (move.arenaCard) tracker.previousArenaCard = move.arenaCard;
      if (move.key) tracker.activatedCodes.set(move.key, (tracker.activatedCodes.get(move.key) || 0) + 1);
      tracker.idleActions++;
      const stTrace = engine._lastSearchTrace;
      const moveDesc = describeAiResponse(engine, prompt, move.response) || "CONTINUE COMBO";
      return emitIdleTrace(
        move.response,
        stTrace?.candidateRaw ?? null,
        move.meta?.resourceCost || (move.response.action === SelectIdleCMDAction.SELECT_SPECIAL_SUMMON ? "MEDIUM" : "LOW"),
        moveDesc.toUpperCase(),
        board.strategicState === "LOSING"
          ? "Execute comeback play to contest opponent board advantage"
          : board.strategicState === "WINNING"
            ? "Safe board consolidation with positive net evaluation"
            : "Advance card/field advantage and board interaction"
      );
    }
    // All explored combo lines lose material or advantage. Preserve board/hand; only set defense if exposed.
    holdCombo = true;
  }

  // 4. Monster Set (purpose-built Flip/Wall/Floater, expendable blocker, or desperation wall — never waste handtraps/unready starters!)
  const skipPostHoldMonsterCommit = holdCombo && (board.hasBoardLead || board.ownCount >= 1);
  if (!holdHandAsFallback && !skipPostHoldMonsterCommit && canSetMonster && board.ownCount < 5) {
    const shouldSet =
      !board.hasBoardLead ||
      board.ownCount === 0 ||
      (!board.hasStrongLead && bestDefSet.score >= 1800);
    if (shouldSet) {
      tracker.idleActions++;
      return { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_MONSTER_SET, index: bestDefSet.index };
    }
  }

  // 5. Fallback Normal Summon if field is empty — never summon handtraps/hand-engines or feed weak ATK into bigger threats!
  if (!holdCombo && board.ownCount === 0 && fallbackSummon >= 0) {
    const oppAtkThreat = board.maxOppFaceUpAtk || 0;
    const hasThreatMatchOrCombo = prompt.summons.some((s) => {
      if (!canCommit(s)) return false;
      const c = getCardInfo(engine, s.code);
      const r = getCardRoles(c);
      if (r.isHandtrap || r.isBattleHandtrap || r.isHandOnlyEngine) return false;
      return Number(c?.atk || 0) >= oppAtkThreat || canNormalSummonComboOutOfTrouble(engine, c, player, prompt, board);
    });
    if (oppAtkThreat > 0 && !hasThreatMatchOrCombo) {
      if (canSetMonster) {
        tracker.idleActions++;
        return { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_MONSTER_SET, index: bestDefSet.index };
      }
      // No safe attacker and no valid defender to Set (e.g. only handtraps/battle-handtraps/unready combo piece at healthy LP): hold in hand!
    } else {
      const fbCard = getCardInfo(engine, prompt.summons[fallbackSummon].code);
      const fbCond = inspectMonsterComboReadiness(fbCard, engine.players[player], board, hasLink1Extra);
      if (!(fbCond.worthHoldingForCombo && Number(fbCard?.atk || 0) < Math.max(1500, oppAtkThreat))) {
        tracker.idleActions++;
        return { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_SUMMON, index: fallbackSummon };
      }
    }
  }

  // 6. Position Changes (Flip Summon or ATK/DEF posture optimization once per monster)
  if (prompt.pos_changes.length > 0) {
    const oppAtkThreat = board.maxOppFaceUpAtk || 0;
    const oppHasPiercing = (engine.players[1 - player]?.monsters || []).some(
      (m) => m && !m.faceDown && getCardRoles(m.card).isPiercing
    );
    for (let i = 0; i < prompt.pos_changes.length; i++) {
      const pc = prompt.pos_changes[i];
      const key = `${pc.controller}:${pc.location}:${pc.sequence}`;
      if (tracker.posChangedKeys.has(key)) continue;
      const slot = engine.players[player].monsters[pc.sequence];
      if (slot?.faceDown && missingSummonSupport(engine, player, slot.card)) continue;
      if (slot?.pos === "ATK" && selfDestructsInDefense(slot.card)) continue;
      const atk = engine.getStat(player, pc.sequence, "atk") ?? (getCardInfo(engine, pc.code)?.atk || 0);
      const def = engine.getStat(player, pc.sequence, "def") ?? (getCardInfo(engine, pc.code)?.def || 0);
      if (slot?.faceDown) {
        if (atk >= threat || (slot.card?.desc || "").toLowerCase().includes("flip:")) {
          tracker.posChangedKeys.add(key);
          tracker.idleActions++;
          return { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_POS_CHANGE, index: i };
        }
      } else if (engine.phase === "MAIN1" && slot?.pos === "DEF" && atk > def && (atk >= threat || board.oppCount === 0)) {
        tracker.posChangedKeys.add(key);
        tracker.idleActions++;
        return { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_POS_CHANGE, index: i };
      } else if (slot?.pos === "ATK" && slot.card?.frameType !== "link" && oppAtkThreat > atk) {
        const slotSafe = /cannot be destroyed by battle|no battle damage/.test(String(slot.card?.desc || "").toLowerCase());
        const canStillSwing =
          engine.phase === "MAIN1" &&
          evaluateBattleAttacks(engine, atk, slot.card, player);
        if (!slotSafe && (!oppHasPiercing || def > atk) && (engine.phase === "MAIN2" || !canStillSwing)) {
          tracker.posChangedKeys.add(key);
          tracker.idleActions++;
          return { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_POS_CHANGE, index: i };
        }
      }
    }
  }

  // 7. Lower-priority continuous/misc effects (ONLY when search was disabled [Tier 1 / 0ms] and NOT in WINNING overextend guard)
  const searchBudgetMs = engine.getAiConfig ? engine.getAiConfig(player).searchMs : (engine.aiSearchMs ?? 0);
  if (!holdCombo && !searchBudgetMs && !(mods.overextendGuard && board.strategicState === "WINNING") && prompt.activates.length > 0) {
    for (let i = 0; i < prompt.activates.length; i++) {
      const a = prompt.activates[i];
      const sc = scoreActivationValue(engine, a, player, tracker, board);
      if (sc >= 340) {
        const key = `${a.code}:${a.location}:${a.sequence}`;
        tracker.activatedCodes.set(key, (tracker.activatedCodes.get(key) || 0) + 1);
        tracker.idleActions++;
        return emitIdleTrace(
          { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_ACTIVATE, index: i },
          null,
          "LOW",
          "ACTIVATE EFFECT",
          "Positive heuristic utility activation"
        );
      }
    }
  }

  // 8. Set Traps & spare Quick-Plays (Plan B: cap at 3 set backrow when already ahead so mass backrow wipes don't wreck us!)
  const maxBackrowCap =
    mods.trapSetBonus >= 60 && mods.oppBackrowThreat < 0.5
      ? 4
      : board.hasStrongLead && board.ownSetTrapCount >= 2
        ? 3
        : 4;
  if (prompt.spell_sets.length > 0 && board.ownStCount < maxBackrowCap) {
    let trapOrQpIdx = -1, bestSet = -Infinity;
    prompt.spell_sets.forEach((s, idx) => {
      const c = getCardInfo(engine, s.code);
      const ft = (c?.frameType || "").toLowerCase();
      const rc = (c?.race || "").toLowerCase();
      const emptyHand = (plan?.families?.has("infernity") || plan?.tactics?.id === "kalin_kessler") && ft === "spell" &&
        engine.players[player].hand.every(card => ["spell", "trap"].includes(card.frameType));
      const settableQp = rc === "quick-play" && !getCardRoles(c).isSelfWipeDelayed;
      const value = familyValue(plan, c, "set", engine.players[player], board);
      if ((ft === "trap" || settableQp || emptyHand || value > 0) && value > bestSet) {
        bestSet = value;
        trapOrQpIdx = idx;
      }
    });
    if (trapOrQpIdx !== -1) {
      tracker.idleActions++;
      return emitIdleTrace(
        { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_SPELL_SET, index: trapOrQpIdx },
        null,
        "LOW",
        "SET BACKROW",
        "Deploy defensive Spell/Trap interaction within backrow wipe cap"
      );
    }
  }

  // 9. Go to Battle Phase if we have at least 1 monster that can beat or attack directly
  if (prompt.to_bp && !board.cannotBattleThisTurn) {
    const attackers = engine.players[player].monsters
      .filter(m => m && !m.faceDown && m.pos === "ATK")
      .map(m => ({ code: m.card?.id }));
    const zeroedEmptyBoard = Boolean(board.battleDamageZeroed && board.oppCount === 0);
    const shouldBattle = engine.players[player].monsters.some((m, z) => {
      if (!m || m.faceDown || m.pos !== "ATK") return false;
      if (zeroedEmptyBoard) return hasZeroDamageBattlePurpose(engine, player, m.card);
      const atk = engine.getStat(player, z, "atk") || 0;
      return evaluateBattleAttacks(engine, atk, m.card, player) ||
        canBoostGates(engine, player, atk, m.card, attackers) ||
        (atk > 0 && /can attack (?:your opponent )?directly/i.test(m.card?.desc));
    });
    if (shouldBattle) {
      const stopTrace = holdCombo && engine._lastSearchTrace?.stopped;
      return emitIdleTrace(
        { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_BP, index: null },
        stopTrace ? engine._lastSearchTrace.candidateRaw : (rejectedHighRiskCandidate ? (scoreSearchPosition(engine, player, evaluateBoardState, 0, mods, 0) + rejectedHighRiskCandidate.penaltyRaw * 1.5) : null),
        stopTrace ? "HIGH" : (rejectedHighRiskCandidate?.costLabel || "NONE"),
        (stopTrace || rejectedHighRiskCandidate) ? "STOP COMBO" : "ENTER BATTLE PHASE",
        stopTrace
          ? (engine._lastSearchTrace.stopReason || "Preserve existing board advantage")
          : (rejectedHighRiskCandidate?.reason || "Advance to Battle Phase with profitable attacks")
      );
    }
  }

  const finalIdle = endPhaseFallback();
  const stopTrace = holdCombo && engine._lastSearchTrace?.stopped;
  const baseForStop = scoreSearchPosition(engine, player, evaluateBoardState, 0, mods, 0);
  const candForStop = stopTrace
    ? engine._lastSearchTrace.candidateRaw
    : (rejectedHighRiskCandidate ? baseForStop + rejectedHighRiskCandidate.penaltyRaw * 1.5 : baseForStop);
  return emitIdleTrace(
    finalIdle,
    candForStop,
    stopTrace ? "HIGH" : (rejectedHighRiskCandidate?.costLabel || "NONE"),
    (stopTrace || rejectedHighRiskCandidate) ? "STOP COMBO" : (finalIdle.action === SelectIdleCMDAction.TO_BP ? "ENTER BATTLE PHASE" : "END TURN"),
    stopTrace
      ? (engine._lastSearchTrace.stopReason || "Preserve existing board advantage")
      : (rejectedHighRiskCandidate?.reason || "Preserve existing board advantage and hand resources")
  );
}

function pickBattleCmd(engine, prompt) {
  const player = prompt.player;
  const tracker = getTurnTracker(engine);
  const board = evaluateBoardState(engine, player);

  if (tracker.battleActions < 10 && prompt.chains.length > 0) {
    const chIdx = prompt.chains.findIndex((c) => {
      const key = `${c.code}:${c.location}:${c.sequence}`;
      if ((tracker.activatedCodes.get(key) || 0) >= 1) return false;
      const card = getCardInfo(engine, c.code);
      const name = card?.name || "";
      const lowDesc = (card?.desc || "").toLowerCase();
      if (MASS_SELF_HAZARD_CARDS.has(name)) return false;
      if (name === "S:P Little Knight" || name === "Evil Box") return false;
      if (SINGLE_OPP_MON_DISRUPTIONS.has(name) && board.oppCount === 0) return false;
      if (lacksRevivalTarget(engine, player, card) || lacksBackrowTarget(engine, player, card, c.location)) return false;
      if (name === "The Fallen & The Virtuous" && getOppFaceUpCount(engine, player) === 0 && !(board.ownCount < 5 && hasEcclesiaOnFieldOrGy(engine, player) && hasAnyGyMonster(engine))) return false;
      if (holdEffect(engine.aiPlans?.[player], card, engine.players[player], board, c.location === OcgLocation.HAND, false)) return false;
      // Only activate genuinely battle-helpful / advantage / combo chains during Battle Phase (never random self-disrupt!)
      const cb = getComboChainBonus(engine, c, card, player, board);
      if (cb <= -500) return false;
      if (cb >= 500) return true;
      const eff = inspectActivatedEffect(engine, card, c);
      if (eff.delayedSelfWipe && (board.cannotBattleThisTurn || board.battleDamageZeroed || (board.hasStrongLead && board.ownAttackReadyAtk * 2 < board.oppLp))) return false;
      if (BENEFICIAL_CHAIN_NAMES.has(name)) return true;
      if (lowDesc.includes("atk") && (lowDesc.includes("gain") || lowDesc.includes("double") || lowDesc.includes("becomes"))) return true;
      if (lowDesc.includes("special summon this card") && c.location === OcgLocation.HAND) return true;
      if (board.oppCount > 0 && isOffensiveCardDesc(card) && !isSelfDestructiveRemovalDesc(lowDesc)) return true;
      return false;
    });
    if (chIdx !== -1) {
      const c = prompt.chains[chIdx];
      const key = `${c.code}:${c.location}:${c.sequence}`;
      tracker.activatedCodes.set(key, 1);
      tracker.battleActions++;
      return { type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.SELECT_CHAIN, index: chIdx };
    }
  }

  if (prompt.attacks.length > 0 && tracker.battleActions < 16) {
    let bestAttackIdx = -1;
    let bestScore = -Infinity;
    let pending = null;
    const opp = engine.players[1 - player];
    const blocked = opp.monsters.some(Boolean);
    const line = planBattles(engine, player, prompt.attacks.filter(a => !tracker.cancelledAttacks?.has(a.sequence)));
    prompt.attacks.forEach((a, idx) => {
      if (tracker.cancelledAttacks?.has(a.sequence)) return;
      const card = getCardInfo(engine, a.code);
      const atk = engine.getStat(player, a.sequence, "atk") ?? (card?.atk || 0);
      const targetScore = blocked ? bestBattleScore(engine, player, atk, card) : -Infinity;
      const direct =
        a.can_direct && atk > 0
          ? (board.battleDamageZeroed
              ? (hasZeroDamageBattlePurpose(engine, player, card) ? 1500 : -Infinity)
              : (atk >= opp.lp ? 60000 : 4000) + atk)
          : -Infinity;
      const boost = targetScore <= 0 && canBoostGates(engine, player, atk, card, prompt.attacks);
      const value = Math.max(targetScore, direct, boost ? 500 : 0);
      if (value <= 0) return;
      // Guard heavy multi-card attack-declaration costs (e.g. Super Express Bullet Train:
      // "Cannot declare an attack unless you send 2 other cards you control to the GY").
      // Refuse sacrificing valuable board cards unless the attack wins the duel or costs expendables only.
      const atkCostMatch = String(card?.desc || "").match(/cannot declare an attack unless you (?:send|tribute|destroy) (\d+) other cards? you control/i);
      if (atkCostMatch) {
        const reqOther = Number(atkCostMatch[1] || 0);
        const isLethalAttack = (a.can_direct && atk >= opp.lp) || (line?.unit.sequence === a.sequence && line.total >= opp.lp);
        if (!isLethalAttack && reqOther >= 2) {
          const ownP = engine.players[player];
          const otherCosts = [];
          (ownP.monsters || []).forEach((m, z) => {
            if (m && z !== a.sequence) otherCosts.push(scoreCardKeepValue(engine, { controller: player, location: OcgLocation.MZONE, sequence: z }, m.card));
          });
          (ownP.backrow || []).forEach((b, z) => {
            if (b) otherCosts.push(scoreCardKeepValue(engine, { controller: player, location: OcgLocation.SZONE, sequence: z }, b.card));
          });
          if (ownP.fieldSpell) {
            otherCosts.push(scoreCardKeepValue(engine, { controller: player, location: OcgLocation.FZONE, sequence: 0 }, ownP.fieldSpell.card));
          }
          otherCosts.sort((x, y) => x - y);
          const minSacCost = otherCosts.slice(0, reqOther).reduce((acc, v) => acc + v, 0);
          if (otherCosts.length < reqOther || minSacCost >= 1500) return;
        }
      }
      // Save a larger attacker for a direct hit if either could clear the same blocker.
      const planned = line?.unit.sequence === a.sequence;
      const score = (planned ? (line.total >= opp.lp ? 90000 : 18000) : 0) +
        value + getComboAttackBonus(engine, a, card, player) - (blocked ? atk / 10 : 0);
      if (score > bestScore) {
        bestScore = score;
        bestAttackIdx = idx;
        pending = { attackerOwner: player, attackerZone: a.sequence, attackerCard: card, attackerAtk: atk, target: planned && direct < 60000 ? line.zone : null, commit: boost || (!prompt.to_m2 && !prompt.to_ep) };
      }
    });

    if (bestAttackIdx !== -1) {
      tracker.pendingAttacker = pending;
      tracker.battleActions++;
      return { type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.SELECT_BATTLE, index: bestAttackIdx };
    }
  }

  if (prompt.to_m2) {
    return { type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.TO_M2, index: null };
  }
  if (prompt.to_ep) {
    return { type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.TO_EP, index: null };
  }
  if (prompt.attacks.length > 0) {
    // Forced attack (e.g. Nightmare Pain). Cancelling would repeat the same prompt forever.
    const a = prompt.attacks[0];
    tracker.pendingAttacker = { attackerOwner: player, attackerZone: a.sequence, attackerCard: getCardInfo(engine, a.code),
      attackerAtk: engine.getStat(player, a.sequence, "atk"), commit: true };
    return { type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.SELECT_BATTLE, index: 0 };
  }
  return { type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.TO_M2, index: null };
}

function pickChainCmd(engine, prompt) {
  const player = prompt.player;
  const list = prompt.selects || [];
  if (!list.length) return { type: OcgResponseType.SELECT_CHAIN, index: null };

  const tracker = getTurnTracker(engine);
  if (tracker.chainActions >= 8 && !prompt.forced) {
    return { type: OcgResponseType.SELECT_CHAIN, index: null };
  }

  const board = evaluateBoardState(engine, player);
  const mods = getTacticalModifiers(engine, player);
  const oppMons = board.oppCount;
  const ownMons = board.ownCount;
  const oppSt = board.oppStCount;
  const activeChains = engine._activeChains || [];
  const topChain = activeChains.length ? activeChains[activeChains.length - 1] : null;
  const chainingOntoSelf = Boolean(topChain && topChain.owner === player);
  const oppJustActivated = Boolean(topChain && topChain.owner !== player);
  const oppIsThreatening = isLikelyThreatChain(engine, player);

  let bestIdx = -1;
  let bestScore = -1;

  const hasResponseLockCandidate =
    activeChains.length === 0 &&
    list.length >= 2 &&
    list.some((item) => /opponent cannot activate cards or effects in response/i.test(getCardInfo(engine, item.code)?.desc || ""));

  list.forEach((c, idx) => {
    const key = `chain:${c.code}:${c.location}:${c.sequence}`;
    if ((tracker.activatedCodes.get(key) || 0) >= 2 && !prompt.forced) return;

    const card = getCardInfo(engine, c.code);
    const name = card?.name || "";
    const lowDesc = (card?.desc || "").toLowerCase();
    const roles = getCardRoles(card);
    const comboChain = getComboChainBonus(engine, c, card, player, board);
    const eff = inspectActivatedEffect(engine, card, c, true);
    const effLow = eff.activeText;

    if (!prompt.forced) {
      if (comboChain <= -500) return;
      if (holdEffect(engine.aiPlans?.[player], card, engine.players[player], board, c.location === OcgLocation.HAND, false)) return;
      if (eff.delayedSelfWipe && engine.phase !== "BATTLE") return;
      if (board.hasLethalOnBoard && engine.turnPlayer === player && (eff.zeroesBattleDamage || eff.skipsBattlePhase || eff.locksDirectAttack)) return;
      if (giftsMonsterToOpponent(effLow) && !shouldAcceptOpponentFieldGift(engine, player, card, effLow, board)) return;
      if (chainingOntoSelf && (SELF_CHAIN_NEGATE_OR_DISRUPT.has(name) || roles.isOmniNegate || lowDesc.includes("negate the activation") || lowDesc.includes("negate that effect"))) {
        return;
      }
      if (name === "Torrential Tribute" && (ownMons > oppMons || (board.hasStrongLead && oppMons <= 1))) return;
      if (lacksRevivalTarget(engine, player, card) || lacksBackrowTarget(engine, player, card, c.location)) return;
      if (SINGLE_OPP_MON_DISRUPTIONS.has(name) && oppMons === 0) return;
      if (name === "The Fallen & The Virtuous" && getOppFaceUpCount(engine, player) === 0 && !(board.ownCount < 5 && hasEcclesiaOnFieldOrGy(engine, player) && hasAnyGyMonster(engine))) return;
      if (name === "Called by the Grave") {
        const oppHasMonGy = engine.players[1 - player].graveyard.some((g) => engine.isMonsterCard(g));
        if (!oppHasMonGy || chainingOntoSelf) return;
      }
      if (name === 'Maxx "C"' && engine.turnPlayer === player) return;
      if (name === "Ring of Destruction" && engine.players[player].lp <= 1200 && engine.players[1 - player].lp > engine.players[player].lp) return;
      // Choke-point Handtrap discipline: save Ash Blossom / Imperm / Veiler for real starters/draws/board-breakers!
      if (oppJustActivated && roles.isHandtrap && topChain?.card) {
        if (!shouldFireHandtrapNow(card, topChain.card, engine, player, mods.handtrapThresholdDelta)) return;
      }
      // Omni-negate conservation: preserve our sole negate against low-value bait when opponent still holds follow-up cards!
      const soleNegateMin = (mods.overextendGuard && board.ownLiveNegates <= 1 && (engine.players[1 - player]?.hand?.length || 0) >= 2)
        ? Math.max(mods.holdOmniNegateMinThreat || 0, 40)
        : (mods.holdOmniNegateMinThreat || 0);
      if (
        oppJustActivated &&
        (roles.isOmniNegate || lowDesc.includes("negate the activation")) &&
        soleNegateMin > 0 &&
        board.ownLp > 2500 &&
        (engine.players[1 - player]?.hand?.length || 0) > 1 &&
        evaluateChainThreatScore(topChain?.card) < soleNegateMin
      ) {
        return;
      }
      // S:P Little Knight self-banish: only fire to save our board from a real threat or remove an opponent monster!
      if (name === "S:P Little Knight") {
        if (oppMons === 0) return;
        if (board.hasStrongLead && !oppIsThreatening) return;
      }
      // Comic Cat Quick Effect: never sacrifice our own monster when opponent has nothing on field and we're ahead
      if (name === "Comic Cat" && oppMons === 0 && board.hasStrongLead) return;
      // Evil Box GY spin: skip unless opponent has something actually worth spinning
      if (name === "Evil Box" && !hasValuableOppGyTarget(engine, player)) return;
      // Pointless level tweak without Synchro/Xyz setup
      if (isLevelTweakDesc(lowDesc) && !hasUsefulSynchroOrXyzPlay(engine, player, board)) return;
    }

    let sc = 100 + comboChain + mods.eagerChainBonus;
    const chainBurnAmt = extractDirectBurnAmount(eff.activeText);
    if (chainBurnAmt > 0 && chainBurnAmt >= board.oppLp && !eff.delayedSelfWipe && !exceedsSafeLpPayment(card, board)) {
      sc += 2500 + chainBurnAmt;
    }
    if (!chainingOntoSelf && engine.turnPlayer !== player) {
      sc += familyValue(engine.aiPlans?.[player], card, "activate", engine.players[player], board);
    }
    if (BENEFICIAL_CHAIN_NAMES.has(name)) sc += 500;
    if (c.location === OcgLocation.HAND && (lowDesc.includes("special summon this card") || lowDesc.includes("special summon it from your hand"))) {
      sc += 550;
    }
    if ((lowDesc.includes("negate") || roles.isOmniNegate) && oppJustActivated) {
      const threatVal = evaluateChainThreatScore(topChain?.card);
      sc += 280 + threatVal * 2.4;
    }
    if (isPlusOneAdvantageDesc(effLow) && !eff.costlyHere) sc += 260;
    // Score active triggered/quick effect text accurately (supports SEGOC simultaneous triggers such as
    // Accesscode Talker +3000 ATK + Update Jammer double-attack, while avoiding blind Quick-Effect spam).
    if (c.location === OcgLocation.MZONE || c.location === OcgLocation.GRAVE || c.location === OcgLocation.REMOVED) {
      const isTriggerClause = /\b(?:if|when) (?:this card|a |an |another )/i.test(effLow) && !/\(quick effect\)/i.test(effLow);
      const hasPositiveTriggerPayoff =
        !eff.costlyHere &&
        !giftsMonsterToOpponent(effLow) &&
        (/gains? atk|atk equal to|second attack|attack twice|make up to \d+ attacks|draw \d+|add 1|special summon/i.test(effLow) ||
          (oppMons + oppSt > 0 && /(?:destroy|banish|send|return) (?:all|\d+) [^.;]*opponent controls/i.test(effLow)) ||
          /inflict (?:\d+|damage) [^.;]*to your opponent/i.test(effLow));
      if (isTriggerClause && hasPositiveTriggerPayoff) {
        sc += 420;
        // SEGOC Chain-Blocking: place non-response-locked triggers as CL1 so response-locked bosses
        // (e.g. Accesscode Talker) resolve as the highest Chain Link!
        if (hasResponseLockCandidate && !/opponent cannot activate cards or effects in response/i.test(lowDesc)) {
          sc += 85;
        }
      } else if (oppIsThreatening && isOffensiveCardDesc({ desc: effLow })) {
        sc += 280;
      } else if (effLow.includes("draw") || effLow.includes("add 1")) {
        sc += 220;
      } else if (eff.costlyHere) {
        sc -= 120;
      }
    }
    if (engine.turnPlayer !== player && oppJustActivated && oppIsThreatening) sc += 180;
    if (sc > bestScore) {
      bestScore = sc;
      bestIdx = idx;
    }
  });

  if (bestIdx === -1) {
    if (prompt.forced) return { type: OcgResponseType.SELECT_CHAIN, index: 0 };
    return { type: OcgResponseType.SELECT_CHAIN, index: null };
  }

  // Require a meaningful score (not default 100) before burning optional chains!
  if (!prompt.forced && bestScore < 340) {
    return { type: OcgResponseType.SELECT_CHAIN, index: null };
  }

  const chosen = list[bestIdx];
  const key = `chain:${chosen.code}:${chosen.location}:${chosen.sequence}`;
  tracker.activatedCodes.set(key, (tracker.activatedCodes.get(key) || 0) + 1);
  tracker.chainActions++;
  return { type: OcgResponseType.SELECT_CHAIN, index: bestIdx };
}

function pickSelectCard(engine, prompt) {
  const player = prompt.player;
  const selects = prompt.selects || [];
  const min = Math.max(0, prompt.min ?? 1);
  const max = Math.max(min, prompt.max ?? min);

  if (selects.length === 0) {
    return { type: OcgResponseType.SELECT_CARD, indicies: prompt.can_cancel ? null : [] };
  }

  const hint = engine.lastSelectMsgCode;
  if (hint === 549 && min === 1 && max === 1 && selects.every(c => c.controller !== player && c.location === OcgLocation.MZONE)) {
    const attacker = currentAttacker(engine, player);
    if (attacker) {
      const scores = selects.map(c => battleTargetScore(engine, player, attacker.atk, attacker.card, c.sequence));
      const planned = selects.findIndex(c => c.sequence === attacker.target);
      const best = Math.max(...scores);
      if (scores[planned] > 0 && (best < 50000 || scores[planned] >= 50000)) {
        return { type: OcgResponseType.SELECT_CARD, indicies: [planned] };
      }
      if (best <= 0 && !attacker.commit && prompt.can_cancel) {
        const tracker = getTurnTracker(engine);
        (tracker.cancelledAttacks ??= new Set()).add(attacker.zone);
        return { type: OcgResponseType.SELECT_CARD, indicies: null };
      }
      return { type: OcgResponseType.SELECT_CARD, indicies: [scores.indexOf(best)] };
    }
  }
  const lastCard = engine.lastActivatedCard || null;
  const lastName = lastCard?.name || "";
  // Use actual legal targets even if the hint is absent or ambiguous.
  // Twin Twisters' hand discard is a separate prompt.
  const removingBackrow = isBackrowRemoval(lastCard) && selects.every(s => s.location === OcgLocation.SZONE);
  if (removingBackrow) {
    const enemies = selects.filter(s => s.controller !== player).length;
    if (min === 0 && !enemies) return { type: OcgResponseType.SELECT_CARD, indicies: [] };
    if (prompt.can_cancel && enemies < min) return { type: OcgResponseType.SELECT_CARD, indicies: null };
  }
  const lastIsFriendlyEquip =
    (lastCard?.frameType || "").toLowerCase() === "spell" &&
    (lastCard?.race || "").toLowerCase() === "equip" &&
    lastName !== "Snatch Steal";
  const lastIsFriendly = lastIsFriendlyEquip || FRIENDLY_TARGET_SPELLS.has(lastName);
  const allInGraveOrBan = selects.every((s) => s.location === OcgLocation.GRAVE || s.location === OcgLocation.REMOVED);
  const isRevive = (hint === 509 || hint === 526 || REVIVAL_SPELLS.has(lastName)) && allInGraveOrBan;
  const allOwnCostLoc = selects.every(
    (s) => s.controller === player && (s.location === OcgLocation.HAND || s.location === OcgLocation.MZONE || s.location === OcgLocation.SZONE)
  );
  const lastLowDesc = (lastCard?.desc || "").toLowerCase();
  const isSwapGive =
    lastName === "Creature Swap" ||
    lastName === "Mystic Box" ||
    lastName === "Shien's Spy" ||
    lastName === "Switcheroroo" ||
    lastLowDesc.includes("switch control") ||
    lastLowDesc.includes("give control of 1");
  const isCostMaterial = !removingBackrow && (
    COST_MATERIAL_HINTS.has(hint) ||
    (allOwnCostLoc && !lastIsFriendly && !isRevive && (hint === 504 || isSwapGive || isDangerousCostDesc(lastLowDesc))));
  const isOwnLinkGainTarget =
    hint === 551 &&
    selects.every((s) => s.controller === player && s.location === OcgLocation.GRAVE) &&
    /gains? atk equal to that monster's link rating/i.test(lastLowDesc);
  const isOffensive =
    !isRevive &&
    !isCostMaterial &&
    !lastIsFriendly &&
    !isOwnLinkGainTarget &&
    (removingBackrow || OFFENSIVE_HINTS.has(hint) ||
      ((hint === 551 || hint === 514 || hint === 504 || hint === 560 || hint === 577 || hint === 500) &&
        (selects.some((s) => s.controller !== player) ||
          SINGLE_OPP_MON_DISRUPTIONS.has(lastName) ||
          SINGLE_OPP_ST_REMOVALS.has(lastName) ||
          isOffensiveCardDesc(lastCard))));


  const plan = engine.aiPlans?.[player];
  const interrupted = engine.turnInterrupted?.[player]?.size
    ? engine.turnInterrupted[player]
    : engine.arenaInterrupted?.[player];
  const state = (plan?.families?.size || isOffensive || hint === 506) ? evaluateBoardState(engine, player) : null;
  const primaryThreatName = state?.threats?.primaryThreat?.name || null;
  const scored = selects.map((c, idx) => {
    const info = getPublicCardInfo(engine, player, c);
    const isOpp = c.controller !== player;
    const isHiddenOpp = isHiddenOpponentCard(player, c);
    const isDef = (c.position & OcgPosition.DEFENSE) !== 0;
    const stat = isHiddenOpp
      ? (c.location === OcgLocation.MZONE ? 1200 : 0)
      : (c.location === OcgLocation.MZONE
          ? (engine.getStat(c.controller, c.sequence, isDef ? "def" : "atk") ?? (isDef ? (info?.def ?? 0) : (info?.atk ?? 0)))
          : (isDef ? (info?.def ?? 0) : (info?.atk ?? 0)));
    let score = 0;

    if (isCostMaterial) {
      score = -scoreCardKeepValue(engine, c, info);
      if (!isOpp && c.location === OcgLocation.HAND && (hint === 501 || hint === 504)) {
        score += routeValue(engine.aiPlans?.[player], info, "cost", engine.players[player]);
        score += genericSynergyBonus(engine.aiPlans?.[player], info, "cost", state, engine.players[player]);
      }
    } else if (isOffensive) {
      const roles = getCardRoles(info);
      const oppSlot = isOpp && !isHiddenOpp
        ? (c.location === OcgLocation.MZONE
            ? engine.players?.[c.controller]?.monsters?.[c.sequence]
            : (c.location === OcgLocation.FZONE || c.sequence === 5
                ? engine.players?.[c.controller]?.fieldSpell
                : engine.players?.[c.controller]?.backrow?.[c.sequence]))
        : null;
      const isDisabledOpp = Boolean(oppSlot?.disabled);
      const equipValue = !isHiddenOpp && !isDisabledOpp && removingBackrow && ["Snatch Steal", "Premature Burial", "Call of the Haunted", "Amplifier", "Temple of the Kings"].includes(info?.name) ? 1800 : 0;
      const targetThreat = isDisabledOpp
        ? 0
        : (equipValue +
            (roles.isOmniNegate ? 450 : 0) +
            (roles.isFloodgate || roles.isAttackFloodgate ? 420 : 0) +
            (roles.isQuickProtection ? 360 : 0) +
            (roles.isStarter ? 180 : 0) +
            (primaryThreatName && info?.name === primaryThreatName ? 480 : 0));
      score = (isOpp ? 10000 : -10000) + (isOpp ? (stat + targetThreat) : -stat - equipValue) + (c.location === OcgLocation.MZONE ? 400 : 200);
    } else if (isOwnLinkGainTarget) {
      // Maximize ATK gain from Link Rating (e.g. Accesscode Talker choosing Link-3 Transcode over Link-2 Update Jammer!)
      score = Number(info?.linkRating || 0) * 1000 + Number(info?.atk || 0);
    } else if (isRevive) {
      const roles = getCardRoles(info);
      const summonToOppForWeasel =
        giftsMonsterToOpponent(lastLowDesc) &&
        !/inflict damage to your opponent equal to that monster/i.test(lastLowDesc);
      if (summonToOppForWeasel) {
        // Gifting a monster from GY to opponent's field: pick the weakest expendable body, NEVER a high-ATK boss!
        score = 5000 - scoreMonsterCard(info) - (roles.isOmniNegate || roles.isFloodgate || ELITE_EXTRA_BOSSES.has(info?.name) ? 3500 : 0);
      } else {
        score = scoreMonsterCard(info) + (isOpp ? 80 : 0) + (roles.isOmniNegate ? 400 : 0);
      }
    } else {
      // Friendly (summon, add to hand, equip, set) -> pick strongest combo piece / starter / boss
      const roles = getCardRoles(info);
      const roleBonus = (roles.isStarter ? 320 : 0) + (roles.isOmniNegate ? 350 : 0) + (roles.isDraw ? 260 : 0);
      score = (!isOpp ? 4000 : 500) + scoreMonsterCard(info) + roleBonus + (c.location === OcgLocation.EXTRA ? 1200 : 0);
    }
    if (!isOffensive) {
      score += getComboSelectCardBonus(engine, c, info, player, lastCard);
      if (c.location === OcgLocation.DECK && !isOpp && !isCostMaterial) {
        if (hint === 506) {
          score += arenaBonus(engine.aiPlans?.[player], info, "search");
          score += routeValue(engine.aiPlans?.[player], info, "search", engine.players[player]);
          score += planBonus(engine.aiPlans?.[player], info, "search", state, engine.players[player], interrupted);
          score += genericSynergyBonus(engine.aiPlans?.[player], info, "search", state, engine.players[player]);
          if (interrupted?.has(info?.name) && /only (?:use|activate) [^.]*(?:once (?:per|that) turn|effect per turn)|only activate 1 [^.]*per turn/i.test(info?.desc || "")) {
            score -= 1500;
          }
        }
        if ((engine.players[player]?.hand || []).some((h) => h?.name === info?.name)) {
          score -= 1600;
        }
        const tracker = getTurnTracker(engine);
        const alreadyUsedThisTurn = [...tracker.activatedCodes.keys()].some((k) => k.startsWith(`${c.code}:`));
        if (alreadyUsedThisTurn && /only use .* once per turn/i.test(info?.desc || "")) {
          score -= 900;
        }
      }
    }
    if (state && !isOpp && !isOffensive) {
      let action;
      if (hint === 504 && c.location === OcgLocation.DECK) action = "mill";
      else if (hint === 506) action = "search";
      else if (isRevive) action = "revive";
      else if (hint === 509 || c.location === OcgLocation.EXTRA && !isCostMaterial) action = "special";
      else if ((hint === 500 || hint === 511) && [OcgLocation.HAND,OcgLocation.MZONE].includes(c.location)) action = "material";
      else if (isCostMaterial && c.location === OcgLocation.HAND && [501,504].includes(hint)) action = "cost";
      if (action) score += familyValue(plan, info, action, engine.players[player], state);
    }
    if (isRevive && missingSummonSupport(engine, player, info)) score -= 50000;
    return { idx, score, seq: c.sequence ?? idx };
  });

  scored.sort((a, b) => b.score - a.score || a.seq - b.seq || a.idx - b.idx);

  if (prompt.can_cancel && isOffensive && min > 0) {
    const topIsOpp = selects[scored[0].idx].controller !== player;
    if (!topIsOpp && scored.length > 0 && selects.every((s) => s.controller === player)) {
      return { type: OcgResponseType.SELECT_CARD, indicies: null };
    }
  }

  const count = Math.min(selects.length, Math.max(min, Math.min(max, min || 1)));
  return {
    type: OcgResponseType.SELECT_CARD,
    indicies: scored.slice(0, count).map((s) => s.idx),
  };
}

function pickSelectTribute(engine, prompt) {
  const player = prompt.player;
  const selects = prompt.selects || [];
  const min = Math.max(1, prompt.min ?? 1);
  const max = Math.max(min, prompt.max ?? selects.length);

  const items = selects.map((c, idx) => {
    const info = getPublicCardInfo(engine, player, c);
    const val = Math.max(1, c.release_param || 1);
    const isOpp = c.controller !== player;
    const isHiddenOpp = isHiddenOpponentCard(player, c);
    const roles = getCardRoles(info);
    let sacrificeCost;
    if (isOpp) {
      const stat = isHiddenOpp ? 1200 : Math.max(info?.atk ?? 0, info?.def ?? 0);
      sacrificeCost = -20000 - stat * 2 - (roles.isOmniNegate ? 4000 : 0) - (roles.isFloodgate ? 3000 : 0);
    } else {
      const liveAtk = c.location === OcgLocation.MZONE
        ? (engine.getStat(player, c.sequence, "atk") ?? (info?.atk ?? 0))
        : (info?.atk ?? 0);
      const slot = c.location === OcgLocation.MZONE && engine.players[player].monsters[c.sequence];
      sacrificeCost = tributeCost(info, liveAtk, slot ? engine.getStat(player, c.sequence, "def") ?? info?.def ?? 0 : 0,
        slot?.faceDown || slot?.pos === "DEF", slot || null);
    }
    if (!isOpp) sacrificeCost -= familyValue(engine.aiPlans?.[player], info, "material", engine.players[player]);
    return { idx, val, sacrificeCost, seq: c.sequence ?? idx };
  });
  items.sort((a, b) => a.sacrificeCost - b.sacrificeCost || a.seq - b.seq || a.idx - b.idx);

  // Backtrack exact minimal-cost subset with sum >= min and len in [minCount? wait: release_param sum >= min, len <= max]
  let bestChosen = null;
  let bestCost = Infinity;

  function dfs(pos, sum, chosen, cost) {
    if (sum >= min) {
      if (cost < bestCost) {
        bestCost = cost;
        bestChosen = [...chosen];
      }
      return;
    }
    if (pos >= items.length || chosen.length >= max) return;
    // Try including items[pos]
    chosen.push(items[pos].idx);
    dfs(pos + 1, sum + items[pos].val, chosen, cost + items[pos].sacrificeCost);
    chosen.pop();
    // Try skipping
    dfs(pos + 1, sum, chosen, cost);
  }
  dfs(0, 0, [], 0);

  if (!bestChosen) {
    // Fallback take greedy lowest-cost items up to max
    bestChosen = items.slice(0, Math.min(max, selects.length)).map((x) => x.idx);
  }
  return { type: OcgResponseType.SELECT_TRIBUTE, indicies: bestChosen };
}

function decodeSumAmounts(rawAmount) {
  const a1 = rawAmount & 0xffff;
  const a2 = (rawAmount >>> 16) & 0xffff;
  if (a2 > 0 && a2 !== a1) return [a1, a2];
  return [a1];
}

function pickSelectSum(engine, prompt) {
  const must = prompt.selects_must || [];
  const opts = prompt.selects || [];
  const target = prompt.amount;
  const exactOnly = prompt.select_max === 0;
  const minOpt = Math.max(0, prompt.min ?? 0);
  const maxOpt = Math.max(minOpt, (prompt.max && prompt.max > 0) ? prompt.max : opts.length);

  const mustIndicies = must.map((_, i) => i);
  const mustSumVariants = (idx, acc) => {
    if (idx >= must.length) return [acc];
    const vals = decodeSumAmounts(must[idx].amount);
    const res = [];
    for (const v of vals) {
      res.push(...mustSumVariants(idx + 1, acc + v));
    }
    return res;
  };
  const baseSums = mustSumVariants(0, 0);

  // Rank optional Ritual tributes without changing the core's indices, level
  // variants, mandatory cards, or exact/at-least constraints.
  const player = prompt.player;
  const plan = engine.aiPlans?.[player];
  const order = opts.map((_, i) => i);
  if (plan?.families?.has("cyberAngel") && opts.some(c => c.location === OcgLocation.HAND)) {
    const board = evaluateBoardState(engine, player);
    const values = opts.map(c => c.controller === player && [OcgLocation.HAND,OcgLocation.MZONE].includes(c.location)
      ? familyValue(plan, getCardInfo(engine, c.code), "material", engine.players[player], board) : 0);
    order.sort((a,b) => values[b] - values[a]);
  }
  const optVals = order.map(i => decodeSumAmounts(opts[i].amount));
  let solution = null;
  let steps = 0;

  for (const baseSum of baseSums) {
    const dfs = (pos, curSum, minPickedVal, picked) => {
      if (solution || steps++ > 8000) return;
      const meetsCount = picked.length >= minOpt && picked.length <= maxOpt;
      const meetsSum = exactOnly
        ? curSum === target
        : (curSum >= target && (picked.length === 0 || curSum - minPickedVal < target));
      if (meetsCount && meetsSum) {
        solution = [...mustIndicies, ...picked.map((i) => must.length + order[i])];
        return;
      }
      if (pos >= opts.length || picked.length >= maxOpt) return;
      if (exactOnly && curSum > target) return;
      if (!exactOnly && curSum >= target) return;

      for (const v of optVals[pos]) {
        picked.push(pos);
        dfs(pos + 1, curSum + v, Math.min(minPickedVal, v), picked);
        picked.pop();
        if (solution) return;
      }
      dfs(pos + 1, curSum, minPickedVal, picked);
    };
    dfs(0, baseSum, Infinity, []);
    if (solution) break;
  }

  if (!solution) {
    const fallback = opts.slice(0, Math.min(opts.length, Math.max(1, minOpt))).map((_, i) => must.length + i);
    solution = [...mustIndicies, ...fallback];
  }
  return { type: OcgResponseType.SELECT_SUM, indicies: solution };
}

function pickSelectPosition(engine, prompt) {
  const info = getCardInfo(engine, prompt.code);
  const mask = prompt.positions;
  if (selfDestructsInDefense(info) && (mask & OcgPosition.FACEUP_ATTACK)) {
    return { type: OcgResponseType.SELECT_POSITION, position: OcgPosition.FACEUP_ATTACK };
  }
  const atk = Number(info?.atk ?? 0);
  const def = Number(info?.def ?? 0);
  const lowDesc = String(info?.desc || "").toLowerCase();
  const lastActDesc = String(engine.lastActivatedCard?.desc || "").toLowerCase();
  // When placing a monster onto the opponent's field (e.g. Salamangreat Weasel), put it in the weakest/safest posture!
  if (giftsMonsterToOpponent(lastActDesc)) {
    const myBestAtk = Math.max(0, ...(engine.players?.[prompt.player]?.monsters || []).map((m, z) => (m && !m.faceDown ? (engine.getStat(prompt.player, z, "atk") || 0) : 0)));
    const wantPunchBagAtk =
      engine.turnPlayer === prompt.player &&
      engine.phase === "MAIN1" &&
      !engine._turnDamageZeroed?.[prompt.player] &&
      atk <= def &&
      myBestAtk >= atk + 800;
    const giftOrder = wantPunchBagAtk
      ? [OcgPosition.FACEUP_ATTACK, OcgPosition.FACEUP_DEFENSE, OcgPosition.FACEDOWN_DEFENSE]
      : [OcgPosition.FACEUP_DEFENSE, OcgPosition.FACEDOWN_DEFENSE, OcgPosition.FACEUP_ATTACK];
    for (const pos of giftOrder) {
      if ((mask & pos) !== 0) return { type: OcgResponseType.SELECT_POSITION, position: pos };
    }
  }
  const threat = getBestFieldThreat(engine, prompt.player);
  const isOwnTurn = engine.turnPlayer === prompt.player;
  const isTurnOne = (engine.turn ?? 1) === 1;
  const oppCount = countOppMonsters(engine, prompt.player);
  const wantsAtkEffect =
    /while in attack position|if this card is in attack position|attack position monster you control/.test(lowDesc) ||
    isNumeronGate(info);
  const battleSafe =
    lowDesc.includes("cannot be destroyed by battle") ||
    lowDesc.includes("take no battle damage") ||
    lowDesc.includes("takes no battle damage");

  const mods = getTacticalModifiers(engine, prompt.player);
  let preferAtk = false;
  if (!isOwnTurn) {
    preferAtk =
      (wantsAtkEffect && (threat === 0 || atk >= threat || battleSafe)) ||
      (atk >= Math.max(2400, threat + 100) && atk > def);
  } else if (isTurnOne) {
    preferAtk = wantsAtkEffect || (atk >= 2200 && atk >= def);
  } else if (engine.phase === "MAIN2" || engine.phase === "END") {
    preferAtk = !(threat > 0 && atk < threat && !battleSafe) && atk >= Math.max(2200, threat) && atk >= def;
  } else {
    const losingTrade = threat > 0 && atk < threat && !battleSafe && !wantsAtkEffect;
    preferAtk =
      !losingTrade &&
      atk > 0 &&
      (oppCount === 0 ||
        atk >= threat ||
        battleSafe ||
        evaluateBattleAttacks(engine, atk, info, prompt.player));
  }
  // Boss Personality posture differentiation (Sentinel defensive walling vs Juggernaut aggression).
  if (!wantsAtkEffect && (isTurnOne || !isOwnTurn || engine.phase === "MAIN2" || engine.phase === "END")) {
    if ((mods.defensivePostureBonus || 0) >= 55 && (mods.cfg?.aggression ?? 0.55) <= 0.50 && def >= 2200 && def >= atk - 200) {
      preferAtk = false;
    } else if ((mods.cfg?.aggression ?? 0.55) >= 0.85 && atk >= 2200 && atk >= threat && atk >= def - 200) {
      preferAtk = true;
    }
  }

  // Prefer FACEUP_DEFENSE (keeps combo materials & continuous effects live!) over FACEDOWN_DEFENSE for non-Flip monsters.
  const isFlip = lowDesc.includes("flip:");
  const preferFaceUpDef = !isFlip && (Boolean(info?.desc) || Boolean(info?.isTuner));
  const order = preferAtk
    ? [OcgPosition.FACEUP_ATTACK, OcgPosition.FACEDOWN_DEFENSE, OcgPosition.FACEUP_DEFENSE, OcgPosition.FACEDOWN_ATTACK]
    : preferFaceUpDef
      ? [OcgPosition.FACEUP_DEFENSE, OcgPosition.FACEDOWN_DEFENSE, OcgPosition.FACEUP_ATTACK, OcgPosition.FACEDOWN_ATTACK]
      : [OcgPosition.FACEDOWN_DEFENSE, OcgPosition.FACEUP_DEFENSE, OcgPosition.FACEUP_ATTACK, OcgPosition.FACEDOWN_ATTACK];

  for (const pos of order) {
    if ((mask & pos) !== 0) {
      return { type: OcgResponseType.SELECT_POSITION, position: pos };
    }
  }
  return { type: OcgResponseType.SELECT_POSITION, position: OcgPosition.FACEUP_ATTACK };
}

export function chooseOcgAiResponse(engine, prompt) {
  if (!prompt) return null;

  switch (prompt.type) {
    case OcgMessageType.SELECT_IDLECMD:
      return pickIdleCmd(engine, prompt);
    case OcgMessageType.SELECT_BATTLECMD:
      return pickBattleCmd(engine, prompt);
    case OcgMessageType.SELECT_CHAIN:
      return pickChainCmd(engine, prompt);
    case OcgMessageType.SELECT_CARD:
      return pickSelectCard(engine, prompt);
    case OcgMessageType.SELECT_TRIBUTE:
      return pickSelectTribute(engine, prompt);
    case OcgMessageType.SELECT_SUM:
      return pickSelectSum(engine, prompt);
    case OcgMessageType.SELECT_UNSELECT_CARD: {
      // Calling (also copied by Network) allows finishing after just one Gate.
      const source = engine._activeChains?.at(-1)?.card?.name;
      const chosen = prompt.unselect_cards || [];
      const tracker = getTurnTracker(engine);
      if ((source === "Numeron Network" || source === "Numeron Calling") && chosen.length < prompt.max) {
        const gate = prompt.select_cards?.findIndex(c =>
          c.location === 0x40 && !chosen.some(old => old.code === c.code) &&
          isNumeronGate(getCardInfo(engine, c.code))
        );
        if (gate >= 0) return { type: OcgResponseType.SELECT_UNSELECT_CARD, index: gate };
      }
      // Lua aux.SelectUnselectGroup sets min=0, max=K, can_finish=true, can_cancel=true even before
      // K cards are chosen; sending null early cancels the group. During BATTLE attack-cost prompts
      // (e.g. Super Express Bullet Train), avoid looping if we cancel and refuse heavy non-lethal costs.
      const isCancelableGroup = Boolean(prompt.can_finish && prompt.can_cancel && (prompt.min || 0) === 0 && (prompt.max || 0) > 1);
      if (engine.phase === "BATTLE" && prompt.can_cancel && tracker.pendingAttacker && (prompt.select_cards || []).every((c) => c.controller === prompt.player)) {
        const oppLp = engine.players?.[1 - prompt.player]?.lp ?? 8000;
        const atkVal = tracker.pendingAttacker.attackerAtk || 0;
        const isLethal = atkVal >= oppLp && engine.players?.[1 - prompt.player]?.monsters?.every((m) => !m);
        if (!isLethal && chosen.length === 0) {
          const costs = (prompt.select_cards || [])
            .map((sc) => scoreCardKeepValue(engine, sc, getPublicCardInfo(engine, prompt.player, sc)))
            .sort((a, b) => a - b);
          const need = Math.max(1, prompt.max || 1);
          const totalSac = costs.slice(0, need).reduce((acc, v) => acc + v, 0);
          if (costs.length < need || totalSac >= 1400) {
            (tracker.cancelledAttacks ??= new Set()).add(tracker.pendingAttacker.attackerZone);
            return { type: OcgResponseType.SELECT_UNSELECT_CARD, index: null };
          }
        }
      }
      const readyToFinish =
        prompt.can_finish &&
        chosen.length > 0 &&
        (!isCancelableGroup || chosen.length >= (prompt.max || 1));
      if (readyToFinish) {
        return { type: OcgResponseType.SELECT_UNSELECT_CARD, index: null };
      }
      if ((prompt.select_cards || []).length > 0) {
        let bestIdx = 0;
        let lowestKeep = Infinity;
        prompt.select_cards.forEach((sc, idx) => {
          const info = getPublicCardInfo(engine, prompt.player, sc);
          const material = engine.lastSelectMsgCode === 511 && sc.controller === prompt.player &&
            [OcgLocation.HAND,OcgLocation.MZONE].includes(sc.location);
          const kv = sc.controller !== prompt.player ? -5000 : scoreCardKeepValue(engine, sc, info)
            - (material ? familyValue(engine.aiPlans?.[prompt.player], info, "material", engine.players[prompt.player]) : 0);
          if (kv < lowestKeep) {
            lowestKeep = kv;
            bestIdx = idx;
          }
        });
        return { type: OcgResponseType.SELECT_UNSELECT_CARD, index: bestIdx };
      }
      if (engine.phase === "BATTLE" && tracker.pendingAttacker) {
        (tracker.cancelledAttacks ??= new Set()).add(tracker.pendingAttacker.attackerZone);
      }
      return { type: OcgResponseType.SELECT_UNSELECT_CARD, index: null };
    }
    case OcgMessageType.SELECT_EFFECTYN: {
      const card = getCardInfo(engine, prompt.code);
      const name = card?.name || "";
      const lowDesc = (card?.desc || "").toLowerCase();
      const board = evaluateBoardState(engine, prompt.player);
      const eff = inspectActivatedEffect(engine, card, prompt, true);
      const activeChains = engine._activeChains || [];
      const topChain = activeChains.length ? activeChains[activeChains.length - 1] : null;
      if (holdEffect(engine.aiPlans?.[prompt.player], card, engine.players[prompt.player], board, prompt.location === OcgLocation.HAND, false) ||
          (name === "Torrential Tribute" && board.ownCount >= board.oppCount)) {
        return { type: OcgResponseType.SELECT_EFFECTYN, yes: false };
      }
      if (giftsMonsterToOpponent(eff.activeText) && !shouldAcceptOpponentFieldGift(engine, prompt.player, card, eff.activeText, board)) {
        return { type: OcgResponseType.SELECT_EFFECTYN, yes: false };
      }
      if (exceedsSafeLpPayment(card, board)) {
        return { type: OcgResponseType.SELECT_EFFECTYN, yes: false };
      }
      if (topChain && topChain.owner === prompt.player && SELF_CHAIN_NEGATE_OR_DISRUPT.has(name)) {
        return { type: OcgResponseType.SELECT_EFFECTYN, yes: false };
      }
      if (lacksRevivalTarget(engine, prompt.player, card) || lacksBackrowTarget(engine, prompt.player, card, prompt.location)) {
        return { type: OcgResponseType.SELECT_EFFECTYN, yes: false };
      }
      if (SINGLE_OPP_MON_DISRUPTIONS.has(name) && board.oppCount === 0) {
        return { type: OcgResponseType.SELECT_EFFECTYN, yes: false };
      }
      // Never accept optional triggers that zero battle damage (e.g. Revolving Switchyard), skip Battle Phase,
      // or lock direct attacks when we already hold lethal on board!
      if (board.hasLethalOnBoard && engine.turnPlayer === prompt.player && (eff.zeroesBattleDamage || eff.skipsBattlePhase || eff.locksDirectAttack)) {
        return { type: OcgResponseType.SELECT_EFFECTYN, yes: false };
      }
      // Never accept optional triggers whose only targets are "on the field" destruction/banish when opponent controls 0 cards!
      if (
        board.oppCount === 0 &&
        board.oppStCount === 0 &&
        board.ownCount + board.ownStCount > 0 &&
        !eff.plusOneHere &&
        /\b(?:target 1|destroy 1|banish 1|return 1) [^.;]*on the field/i.test(eff.activeText) &&
        !/opponent controls/i.test(eff.activeText)
      ) {
        return { type: OcgResponseType.SELECT_EFFECTYN, yes: false };
      }
      // S:P Little Knight on-summon banish locks ALL direct attacks for the rest of the turn!
      if (name === "S:P Little Knight" && (board.hasLethalOnBoard || (board.oppCount === 0 && board.oppStCount === 0 && board.ownAtkSum > 0))) {
        return { type: OcgResponseType.SELECT_EFFECTYN, yes: false };
      }
      // Optional direct-attack lock or battle-phase end when we want to push damage
      if ((eff.locksDirectAttack || eff.skipsBattlePhase || lowDesc.includes("end the battle phase")) && board.oppCount === 0 && board.ownAtkSum > 0 && !board.cannotBattleThisTurn) {
        return { type: OcgResponseType.SELECT_EFFECTYN, yes: false };
      }
      // Optional level tweaks with no Synchro/Xyz follow-up
      if (isLevelTweakDesc(eff.activeText) && !hasUsefulSynchroOrXyzPlay(engine, prompt.player, board)) {
        return { type: OcgResponseType.SELECT_EFFECTYN, yes: false };
      }
      // Optional mass-self-hazard or heavy cost triggers when we already lead solidly with empty opponent board
      if (board.hasStrongLead && board.oppCount === 0 && (MASS_SELF_HAZARD_CARDS.has(name) || eff.delayedSelfWipe || (eff.costlyHere && !eff.plusOneHere))) {
        return { type: OcgResponseType.SELECT_EFFECTYN, yes: false };
      }
      return { type: OcgResponseType.SELECT_EFFECTYN, yes: true };
    }
    case OcgMessageType.SELECT_YESNO: {
      const d = Number(prompt.description ?? 0n);
      const board = evaluateBoardState(engine, prompt.player);
      if (d === 31) { // Attack opponent directly?
        const attacker = currentAttacker(engine, prompt.player);
        return { type: OcgResponseType.SELECT_YESNO, yes: attacker?.target == null || attacker.atk >= board.oppLp };
      }
      // 30 = Battle Replay! Continue attack?
      if (d === 30) {
        const attacker = currentAttacker(engine, prompt.player);
        const yes = !!attacker && evaluateBattleAttacks(engine, attacker.atk, attacker.card, prompt.player);
        return { type: OcgResponseType.SELECT_YESNO, yes };
      }
      const descText = prompt.description ? String(engine.runtime?.resolveDesc?.(prompt.description, engine.lastActivatedCard?.name || "") || "").toLowerCase() : "";
      const lastCard = engine.lastActivatedCard;
      const lastLow = `${descText} ${(lastCard?.desc || "").toLowerCase()}`;
      if (lastCard?.name === "S:P Little Knight" && (board.hasLethalOnBoard || (board.oppCount === 0 && board.oppStCount === 0))) {
        return { type: OcgResponseType.SELECT_YESNO, yes: false };
      }
      if (
        board.oppCount === 0 &&
        board.oppStCount === 0 &&
        /\b(?:destroy|banish|send|return) 1 [^.;]*on the field/i.test(descText) &&
        !/opponent/i.test(descText)
      ) {
        return { type: OcgResponseType.SELECT_YESNO, yes: false };
      }
      if (board.hasLethalOnBoard && /takes no battle damage|cannot conduct your battle phase|cannot attack directly/.test(lastLow)) {
        return { type: OcgResponseType.SELECT_YESNO, yes: false };
      }
      if (board.hasStrongLead && board.oppCount === 0 && (lastLow.includes("cannot attack directly") || isLevelTweakDesc(lastLow))) {
        return { type: OcgResponseType.SELECT_YESNO, yes: false };
      }
      return { type: OcgResponseType.SELECT_YESNO, yes: true };
    }
    case OcgMessageType.SELECT_OPTION:
      return pickSelectOption(engine, prompt);
    case OcgMessageType.SELECT_POSITION:
      return pickSelectPosition(engine, prompt);
    case OcgMessageType.SELECT_PLACE:
    case OcgMessageType.SELECT_DISFIELD: {
      const places = parseFieldPlaceMask(prompt.field_mask, prompt.player);
      const count = Math.max(1, prompt.count || 1);
      return {
        type: prompt.type === OcgMessageType.SELECT_DISFIELD ? OcgResponseType.SELECT_DISFIELD : OcgResponseType.SELECT_PLACE,
        places: places.slice(0, count),
      };
    }
    case OcgMessageType.SELECT_COUNTER: {
      let remaining = prompt.count || 0;
      const counters = (prompt.cards || []).map((c) => {
        const take = Math.min(remaining, c.count || 0);
        remaining -= take;
        return take;
      });
      return { type: OcgResponseType.SELECT_COUNTER, counters };
    }
    case OcgMessageType.SORT_CARD: {
      return { type: OcgResponseType.SORT_CARD, order: null };
    }
    case OcgMessageType.SORT_CHAIN: {
      return { type: OcgResponseType.SORT_CARD, order: null };
    }
    case OcgMessageType.ANNOUNCE_RACE: {
      const avail = BigInt(prompt.available || 0n);
      const picked = [];
      for (let bit = 0n; bit < 32n && picked.length < (prompt.count || 1); bit++) {
        const flag = 1n << bit;
        if ((avail & flag) !== 0n) picked.push(flag);
      }
      if (picked.length === 0) picked.push(1n);
      return { type: OcgResponseType.ANNOUNCE_RACE, races: picked };
    }
    case OcgMessageType.ANNOUNCE_ATTRIB: {
      const avail = Number(prompt.available || 0);
      const picked = [];
      for (let bit = 0; bit < 8 && picked.length < (prompt.count || 1); bit++) {
        const flag = 1 << bit;
        if ((avail & flag) !== 0) picked.push(flag);
      }
      if (picked.length === 0) picked.push(1);
      return { type: OcgResponseType.ANNOUNCE_ATTRIB, attributes: picked };
    }
    case OcgMessageType.ANNOUNCE_CARD: {
      const oppSide = 1 - prompt.player;
      const opp = engine.players?.[oppSide];
      const resolve = (c) => engine.runtime?.resolveCode?.(c) || 0;
      const preferred = [];
      if (opp) {
        // Prefer real opponent threats visible on field / GY / banished
        for (const m of opp.monsters || []) {
          if (m?.card && !m.faceDown) preferred.push(resolve(m.card));
        }
        if (opp.fieldSpell?.card && !opp.fieldSpell.faceDown) {
          preferred.push(resolve(opp.fieldSpell.card));
        }
        for (const b of opp.backrow || []) {
          if (b?.card && !b.faceDown) preferred.push(resolve(b.card));
        }
        for (const g of opp.graveyard || []) preferred.push(resolve(g));
        for (const bn of opp.banished || []) {
          if (!bn?._banishedFaceDown) preferred.push(resolve(bn));
        }
      }
      const chosen = pickValidAnnounceCard(engine.runtime, prompt.opcodes, preferred, 0);
      return { type: OcgResponseType.ANNOUNCE_CARD, card: chosen };
    }
    case OcgMessageType.ANNOUNCE_NUMBER: {
      return { type: OcgResponseType.ANNOUNCE_NUMBER, value: 0 };
    }
    case OcgMessageType.ROCK_PAPER_SCISSORS: {
      return { type: OcgResponseType.ROCK_PAPER_SCISSORS, value: ((Math.floor(Math.random() * 3) + 1)) };
    }
    default:
      return null;
  }
}

export function describeAiResponse(engine, prompt, response) {
  if (!prompt || !response) return "";
  if (prompt.type === OcgMessageType.SELECT_IDLECMD) {
    if (response.action === SelectIdleCMDAction.SELECT_SUMMON) {
      const c = getCardInfo(engine, prompt.summons[response.index]?.code);
      return `Normal Summoning ${c?.name || "Monster"}`;
    }
    if (response.action === SelectIdleCMDAction.SELECT_SPECIAL_SUMMON) {
      const c = getCardInfo(engine, prompt.special_summons[response.index]?.code);
      return `Special Summoning ${c?.name || "Monster"}`;
    }
    if (response.action === SelectIdleCMDAction.SELECT_MONSTER_SET) return "Setting a Monster";
    if (response.action === SelectIdleCMDAction.SELECT_SPELL_SET) return "Setting a Spell/Trap";
    if (response.action === SelectIdleCMDAction.SELECT_ACTIVATE) {
      const c = getCardInfo(engine, prompt.activates[response.index]?.code);
      return `Activating ${c?.name || "Effect"}`;
    }
    if (response.action === SelectIdleCMDAction.SELECT_POS_CHANGE) {
      const c = getCardInfo(engine, prompt.pos_changes[response.index]?.code);
      return `Changing ${c?.name || "Monster"} position`;
    }
    if (response.action === SelectIdleCMDAction.TO_BP) return "Entering Battle Phase";
    if (response.action === SelectIdleCMDAction.TO_EP) return "Ending Turn";
  } else if (prompt.type === OcgMessageType.SELECT_BATTLECMD) {
    if (response.action === SelectBattleCMDAction.SELECT_BATTLE) {
      const c = getCardInfo(engine, prompt.attacks[response.index]?.code);
      return `Attacking with ${c?.name || "Monster"}`;
    }
    if (response.action === SelectBattleCMDAction.SELECT_CHAIN) {
      const c = getCardInfo(engine, prompt.chains[response.index]?.code);
      return `Activating ${c?.name || "Card"}`;
    }
    if (response.action === SelectBattleCMDAction.TO_M2) return "Moving to Main Phase 2";
    if (response.action === SelectBattleCMDAction.TO_EP) return "Ending Turn";
  } else if (prompt.type === OcgMessageType.SELECT_CHAIN && response.index !== null) {
    const c = getCardInfo(engine, prompt.selects?.[response.index]?.code);
    return `Chaining ${c?.name || "Card"}`;
  } else if (prompt.type === OcgMessageType.ANNOUNCE_CARD && response.card) {
    const c = getCardInfo(engine, response.card);
    return `Declaring ${c?.name || "Card"}`;
  }
  return "";
}
