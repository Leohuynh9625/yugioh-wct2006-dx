import { identifyStrategy } from "./ai_archetypes.js";
/**
 * Official OCGCore (EDOPro / ygopro-core WebAssembly + ProjectIgnis Lua CardScripts)
 * duel rules engine adapter for Yu-Gi-Oh! Ultimate Masters: WCT 2006 HD.
 *
 * Exposes the exact board snapshot shape expected by ThreeArena & board_ui.js,
 * translates OCGCore binary duel messages into Master Duel VFX/SFX events,
 * and ensures 100% authentic Chain Stack, Quick-Play, Battle Replay, Damage Step,
 * Targeting, and multi-effect rulings across all 2,053 WCT 2006 cards.
 */

import createCore, {
  OcgAttribute,
  OcgDuelMode,
  OcgHintType,
  OcgLocation,
  OcgMessageType,
  OcgOpCode,
  OcgPhase,
  OcgPosition,
  OcgProcessResult,
  OcgQueryFlags,
  OcgRace,
  OcgResponseType,
  OcgType,
  SelectBattleCMDAction,
  SelectIdleCMDAction,
} from "../vendor/ocgcore/index.js";
import { analyzeArena } from "./arena_strategy.js";
import { createArenaAiConfig } from "./arena_ai.js";
import { analyzeDeck } from "./ai_deck_plan.js";
import {
  createSideTelemetry,
  cloneSideTelemetry,
  recordPublicAction,
  resolveBossAiConfig,
} from "./boss_profiles.js";
import { getCounterInfo } from "../data/counters.js";

export {
  OcgAttribute,
  OcgDuelMode,
  OcgHintType,
  OcgLocation,
  OcgMessageType,
  OcgOpCode,
  OcgPhase,
  OcgPosition,
  OcgProcessResult,
  OcgQueryFlags,
  OcgRace,
  OcgResponseType,
  OcgType,
  SelectBattleCMDAction,
  SelectIdleCMDAction,
};

let NEXT_DUEL_UID = 1;
function allocUid() {
  return `ocg_${NEXT_DUEL_UID++}`;
}

const FIELD_QUERY_FLAGS =
  OcgQueryFlags.CODE |
  OcgQueryFlags.POSITION |
  OcgQueryFlags.ALIAS |
  OcgQueryFlags.LEVEL |
  OcgQueryFlags.RANK |
  OcgQueryFlags.ATTRIBUTE |
  OcgQueryFlags.RACE |
  OcgQueryFlags.ATTACK |
  OcgQueryFlags.DEFENSE |
  OcgQueryFlags.BASE_ATTACK |
  OcgQueryFlags.BASE_DEFENSE |
  OcgQueryFlags.EQUIP_CARD |
  OcgQueryFlags.TARGET_CARD |
  OcgQueryFlags.OVERLAY_CARD |
  OcgQueryFlags.COUNTERS |
  OcgQueryFlags.OWNER |
  OcgQueryFlags.STATUS |
  OcgQueryFlags.IS_PUBLIC |
  OcgQueryFlags.LSCALE |
  OcgQueryFlags.RSCALE |
  OcgQueryFlags.LINK |
  OcgQueryFlags.IS_HIDDEN;

const PILE_QUERY_FLAGS =
  OcgQueryFlags.CODE |
  OcgQueryFlags.POSITION |
  OcgQueryFlags.OWNER;

const RACE_NAMES = [
  [1, "Warrior"],
  [2, "Spellcaster"],
  [4, "Fairy"],
  [8, "Fiend"],
  [16, "Zombie"],
  [32, "Machine"],
  [64, "Aqua"],
  [128, "Pyro"],
  [256, "Rock"],
  [512, "Winged Beast"],
  [1024, "Plant"],
  [2048, "Insect"],
  [4096, "Thunder"],
  [8192, "Dragon"],
  [16384, "Beast"],
  [32768, "Beast-Warrior"],
  [65536, "Dinosaur"],
  [131072, "Fish"],
  [262144, "Sea Serpent"],
  [524288, "Reptile"],
  [1048576, "Psychic"],
  [2097152, "Divine-Beast"],
  [4194304, "Creator-God"],
  [8388608, "Wyrm"],
  [16777216, "Cyberse"],
  [33554432, "Illusion"],
];

const ATTR_NAMES = [
  [1, "EARTH"],
  [2, "WATER"],
  [4, "FIRE"],
  [8, "WIND"],
  [16, "LIGHT"],
  [32, "DARK"],
  [64, "DIVINE"],
];

function sumCounters(counterMap) {
  if (!counterMap) return 0;
  return Object.values(counterMap).reduce((a, b) => a + (Number(b) || 0), 0);
}

function raceNamesFromBits(bits) {
  const v = BigInt(bits ?? 0);
  return RACE_NAMES.filter(([b]) => (v & BigInt(b)) !== 0n).map(([, n]) => n);
}

function attrNamesFromBits(bits) {
  const v = Number(bits ?? 0);
  return ATTR_NAMES.filter(([b]) => (v & b) !== 0).map(([, n]) => n);
}

/** FIELD_DISABLED mask: bit set = zone disabled. Per player p: bits p*16+0..6 = Monster Zones (5,6 = EMZ), p*16+8..12 = S/T, p*16+13 = Field. */
function parseDisabledFieldMask(mask) {
  const out = [];
  const m = Number(mask) >>> 0;
  for (const p of [0, 1]) {
    const base = p * 16;
    for (let i = 0; i < 7; i++) {
      if (m & (1 << (base + i))) out.push({ owner: p, row: "monsters", zone: i });
    }
    for (let i = 0; i < 5; i++) {
      if (m & (1 << (base + 8 + i))) out.push({ owner: p, row: "backrow", zone: i });
    }
    if (m & (1 << (base + 13))) out.push({ owner: p, row: "field", zone: "FIELD" });
  }
  return out;
}

const ANNOUNCE_ALIAS_ALLOWLIST = new Set([78734254, 13857930]);
const ANNOUNCE_STAPLE_CODES = [
  14558127, // Ash Blossom & Joyous Spring (Effect Monster)
  10045474, // Infinite Impermanence (Normal Trap)
  24224830, // Called by the Grave (Quick-Play Spell)
  97268402, // Effect Veiler (Effect Monster)
  55144522, // Pot of Greed (Normal Spell)
  12580477, // Raigeki (Normal Spell)
  18144506, // Harpie's Feather Duster (Normal Spell)
  41420027, // Solemn Judgment (Counter Trap)
  46986414, // Dark Magician (Normal Monster, fallback when allowed)
  89631139, // Blue-Eyes White Dragon (Normal Monster, fallback when allowed)
];

function opcodesAllowAliases(opcodes) {
  if (!Array.isArray(opcodes)) return false;
  return opcodes.some((op) => BigInt(op) === OcgOpCode.ALLOW_ALIASES);
}

/**
 * Evaluates OCGCore's ANNOUNCE_CARD opcode filter stack against card metadata.
 * Fixes upstream ocgcore JS wrapper bug where ISATTRIBUTE compared against card.code.
 */
export function cardMatchesAnnounceOpcodes(cardData, opcodes = []) {
  if (!cardData || !cardData.code) return false;
  const code = Number(cardData.code);
  const typeVal = Number(cardData.type || 0);
  const alias = Number(cardData.alias || 0);
  const attrVal = BigInt(cardData.attribute || 0);
  const raceVal = BigInt(cardData.race || 0);
  const setcodes = Array.isArray(cardData.setcodes) ? cardData.setcodes : [];
  const list = Array.isArray(opcodes) ? opcodes : [];

  let allowAliases = false;
  let allowTokens = false;
  let ok = true;

  if (list.length > 0) {
    const stack = [];
    for (const rawOp of list) {
      const op = typeof rawOp === "bigint" ? rawOp : BigInt(rawOp);
      switch (op) {
        case OcgOpCode.ADD:
          if (stack.length >= 2) { const b = stack.pop(); const a = stack.pop(); stack.push(BigInt.asIntN(64, a + b)); }
          break;
        case OcgOpCode.SUB:
          if (stack.length >= 2) { const b = stack.pop(); const a = stack.pop(); stack.push(BigInt.asIntN(64, a - b)); }
          break;
        case OcgOpCode.MUL:
          if (stack.length >= 2) { const b = stack.pop(); const a = stack.pop(); stack.push(BigInt.asIntN(64, a * b)); }
          break;
        case OcgOpCode.DIV:
          if (stack.length >= 2) { const b = stack.pop(); const a = stack.pop(); stack.push(b === 0n ? 0n : BigInt.asIntN(64, a / b)); }
          break;
        case OcgOpCode.AND:
          if (stack.length >= 2) { const b = stack.pop(); const a = stack.pop(); stack.push(a !== 0n && b !== 0n ? 1n : 0n); }
          break;
        case OcgOpCode.OR:
          if (stack.length >= 2) { const b = stack.pop(); const a = stack.pop(); stack.push(a !== 0n || b !== 0n ? 1n : 0n); }
          break;
        case OcgOpCode.NEG:
          if (stack.length >= 1) stack.push(BigInt.asIntN(64, -stack.pop()));
          break;
        case OcgOpCode.NOT:
          if (stack.length >= 1) stack.push(stack.pop() !== 0n ? 0n : 1n);
          break;
        case OcgOpCode.BAND:
          if (stack.length >= 2) { const b = stack.pop(); const a = stack.pop(); stack.push(BigInt.asIntN(64, a & b)); }
          break;
        case OcgOpCode.BOR:
          if (stack.length >= 2) { const b = stack.pop(); const a = stack.pop(); stack.push(BigInt.asIntN(64, a | b)); }
          break;
        case OcgOpCode.BNOT:
          if (stack.length >= 1) stack.push(BigInt.asIntN(64, ~stack.pop()));
          break;
        case OcgOpCode.BXOR:
          if (stack.length >= 2) { const b = stack.pop(); const a = stack.pop(); stack.push(BigInt.asIntN(64, a ^ b)); }
          break;
        case OcgOpCode.LSHIFT:
          if (stack.length >= 2) { const b = stack.pop(); const a = stack.pop(); stack.push(BigInt.asIntN(64, a << b)); }
          break;
        case OcgOpCode.RSHIFT:
          if (stack.length >= 2) { const b = stack.pop(); const a = stack.pop(); stack.push(BigInt.asIntN(64, a >> b)); }
          break;
        case OcgOpCode.ALLOW_ALIASES:
          allowAliases = true;
          break;
        case OcgOpCode.ALLOW_TOKENS:
          allowTokens = true;
          break;
        case OcgOpCode.ISCODE:
          if (stack.length >= 1) stack.push(BigInt(code) === stack.pop() ? 1n : 0n);
          break;
        case OcgOpCode.ISSETCARD:
          if (stack.length >= 1) {
            const target = Number(stack.pop());
            const setType = target & 0xfff;
            const setSub = target & 0xf000;
            let matched = 0n;
            for (const sc of setcodes) {
              if ((sc & 0xfff) === setType && ((sc & 0xf000) & setSub) === setSub) {
                matched = 1n;
                break;
              }
            }
            stack.push(matched);
          }
          break;
        case OcgOpCode.ISTYPE:
          if (stack.length >= 1) stack.push((BigInt(typeVal) & stack.pop()) !== 0n ? 1n : 0n);
          break;
        case OcgOpCode.ISRACE:
          if (stack.length >= 1) stack.push((raceVal & stack.pop()) !== 0n ? 1n : 0n);
          break;
        case OcgOpCode.ISATTRIBUTE:
          if (stack.length >= 1) stack.push((attrVal & stack.pop()) !== 0n ? 1n : 0n);
          break;
        case OcgOpCode.GETCODE:
          stack.push(BigInt(code));
          break;
        case OcgOpCode.GETTYPE:
          stack.push(BigInt(typeVal));
          break;
        case OcgOpCode.GETRACE:
          stack.push(raceVal);
          break;
        case OcgOpCode.GETATTRIBUTE:
          stack.push(attrVal);
          break;
        default:
          stack.push(op);
          break;
      }
    }
    ok = stack.length === 1 && stack[0] !== 0n;
  }

  if (!ok) return false;
  if (ANNOUNCE_ALIAS_ALLOWLIST.has(code)) return true;
  if (!allowAliases && alias !== 0) return false;
  if (allowTokens) return true;
  return (typeVal & (OcgType.MONSTER | OcgType.TOKEN)) !== (OcgType.MONSTER | OcgType.TOKEN);
}

/**
 * Picks a legal card code satisfying OCGCore's ANNOUNCE_CARD opcode filter.
 * Prioritizes preferredCodes, then safe non-Normal staples, then full cardsMap scan.
 */
export function pickValidAnnounceCard(runtime, opcodes = [], preferredCodes = [], skipCount = 0) {
  if (!runtime?.getOcgCardData) return 14558127;
  const allowAliases = opcodesAllowAliases(opcodes);
  const seen = new Set();
  let remainingSkip = Math.max(0, skipCount | 0);

  const tryCode = (rawCode) => {
    let code = Number(rawCode || 0);
    if (!code) return 0;
    let data = runtime.getOcgCardData(code);
    if (!data) return 0;
    if (!allowAliases && data.alias && !ANNOUNCE_ALIAS_ALLOWLIST.has(code)) {
      const baseData = runtime.getOcgCardData(data.alias);
      if (baseData) {
        code = Number(baseData.code);
        data = baseData;
      }
    }
    if (seen.has(code)) return 0;
    seen.add(code);
    if (!cardMatchesAnnounceOpcodes(data, opcodes)) return 0;
    if (remainingSkip > 0) {
      remainingSkip--;
      return 0;
    }
    return code;
  };

  for (const c of preferredCodes || []) {
    const ok = tryCode(c);
    if (ok) return ok;
  }
  for (const c of ANNOUNCE_STAPLE_CODES) {
    const ok = tryCode(c);
    if (ok) return ok;
  }
  const map = runtime.cardsMap || {};
  for (const key of Object.keys(map)) {
    const ok = tryCode(map[key]?.code ?? key);
    if (ok) return ok;
  }
  return 14558127;
}

export async function loadOcgRuntime({
  wasmBinary,
  ocgCards = null,
  ocgScripts = null,
  ocgStrings = {},
  byId = new Map(),
  byName = new Map(),
}) {
  const lib = await createCore({ sync: true, wasmBinary });

  const cardsMap = { ...(ocgCards?.cards || {}) };
  const romIdToOcgCode = { ...(ocgCards?.romIdToOcgCode || {}) };
  const scriptsMap = { ...(ocgScripts || {}) };
  const ocgCodeToWctCard = new Map();

  function indexWctMappings() {
    for (const card of byId.values()) {
      const ocgCode = romIdToOcgCode[String(card.id)] ?? (card.artId || card.id);
      if (ocgCode && !ocgCodeToWctCard.has(ocgCode)) {
        ocgCodeToWctCard.set(ocgCode, card);
      }
    }
  }
  indexWctMappings();

  function mergeBundle(bundle) {
    if (!bundle) return;
    if (bundle.ocgCards?.cards) {
      Object.assign(cardsMap, bundle.ocgCards.cards);
    }
    if (bundle.ocgCards?.romIdToOcgCode) {
      Object.assign(romIdToOcgCode, bundle.ocgCards.romIdToOcgCode);
      indexWctMappings();
    }
    if (bundle.ocgScripts) {
      Object.assign(scriptsMap, bundle.ocgScripts);
    }
  }

  function toWctCard(code, queried = null) {
    const cNum = Number(code || 0);
    if (cNum > 0 && ocgCodeToWctCard.has(cNum)) {
      return ocgCodeToWctCard.get(cNum);
    }
    const oCard = cardsMap[String(cNum)];
    const byN = oCard?.name ? byName.get(oCard.name.toLowerCase()) : null;
    // Different Token illustrations can share a name, but not a code.
    if (byN && !(oCard.type & OcgType.TOKEN)) {
      ocgCodeToWctCard.set(cNum, byN);
      return byN;
    }

    const typeVal = queried?.type ?? oCard?.type ?? 0;
    const raceVal = Number(queried?.race ?? oCard?.race ?? 0);
    const attrVal = queried?.attribute ?? oCard?.attribute ?? 0;
    const raceName = RACE_NAMES.find(([b]) => (raceVal & b) !== 0)?.[1] || "";
    const attrName = ATTR_NAMES.find(([b]) => (attrVal & b) !== 0)?.[1] || "";
    const isSpell = (typeVal & OcgType.SPELL) !== 0;
    const isTrap = (typeVal & OcgType.TRAP) !== 0;
    const isToken = (typeVal & OcgType.TOKEN) !== 0;
    const isLink = (typeVal & OcgType.LINK) !== 0;
    const isXyz = (typeVal & OcgType.XYZ) !== 0;
    const isSynchro = (typeVal & OcgType.SYNCHRO) !== 0;
    const isPendulum = (typeVal & OcgType.PENDULUM) !== 0;
    const isFusion = (typeVal & OcgType.FUSION) !== 0;
    const isRitual = (typeVal & OcgType.RITUAL) !== 0;
    const isNormal = (typeVal & OcgType.NORMAL) !== 0;
    const isTuner = (typeVal & OcgType.TUNER) !== 0;

    let frameType = "effect";
    if (isToken) frameType = "token";
    else if (isSpell) frameType = "spell";
    else if (isTrap) frameType = "trap";
    else if (isLink) frameType = "link";
    else if (isXyz) frameType = "xyz";
    else if (isSynchro) frameType = "synchro";
    else if (isFusion) frameType = "fusion";
    else if (isPendulum) frameType = "pendulum";
    else if (isRitual) frameType = "ritual";
    else if (isNormal) frameType = "normal";

    let stRace = raceName;
    if (isSpell) {
      if (typeVal & OcgType.QUICKPLAY) stRace = "Quick-Play";
      else if (typeVal & OcgType.CONTINUOUS) stRace = "Continuous";
      else if (typeVal & OcgType.EQUIP) stRace = "Equip";
      else if (typeVal & OcgType.FIELD) stRace = "Field";
      else if (typeVal & OcgType.RITUAL) stRace = "Ritual";
      else stRace = "Normal";
    } else if (isTrap) {
      if (typeVal & OcgType.CONTINUOUS) stRace = "Continuous";
      else if (typeVal & OcgType.COUNTER) stRace = "Counter";
      else stRace = "Normal";
    }

    const levelVal = queried?.rank ?? queried?.link?.rating ?? queried?.level ?? oCard?.level ?? 1;
    const synthesized = {
      id: cNum,
      artId: cNum,
      name: oCard?.name || `Card #${cNum}`,
      type: isToken ? "Token" : (isSpell ? "Spell Card" : isTrap ? "Trap Card" : (isLink ? "Link Monster" : isXyz ? "Xyz Monster" : isSynchro ? "Synchro Monster" : isFusion ? "Fusion Monster" : "Effect Monster")),
      frameType,
      desc: isToken ? "Special Summoned Monster Token." : "",
      atk: (isSpell || isTrap) ? null : (queried?.baseAttack ?? oCard?.attack ?? 0),
      def: (isSpell || isTrap || isLink) ? null : (queried?.baseDefense ?? oCard?.defense ?? 0),
      level: (isSpell || isTrap) ? null : levelVal,
      race: stRace,
      attribute: attrName || null,
      isToken,
      isExtra: isFusion || isSynchro || isXyz || isLink,
      isPendulum,
      isTuner,
      lscale: queried?.leftScale ?? oCard?.lscale ?? 0,
      rscale: queried?.rightScale ?? oCard?.rscale ?? 0,
      linkRating: isLink ? levelVal : 0,
      linkMarker: isLink ? (queried?.link?.marker ?? oCard?.linkMarker ?? 0) : 0,
    };
    if (cNum > 0) ocgCodeToWctCard.set(cNum, synthesized);
    return synthesized;
  }

  function resolveCode(cardOrCode) {
    if (typeof cardOrCode === "number") return cardOrCode;
    if (!cardOrCode) return 0;
    const mapped = romIdToOcgCode[String(cardOrCode.id)];
    if (mapped) return mapped;
    return Number(cardOrCode.artId || cardOrCode.id || 0);
  }

  function resolveDescCard(descRaw) {
    if (descRaw === null || descRaw === undefined) return null;
    const d = typeof descRaw === "bigint" ? descRaw : BigInt(descRaw);
    if (d < 0x100000n) return null;
    const cardCode = Number(d >> 20n);
    return cardCode > 0 ? toWctCard(cardCode) : null;
  }

  function resolveDesc(descRaw, cardName = "") {
    if (descRaw === null || descRaw === undefined) return "";
    const d = typeof descRaw === "bigint" ? descRaw : BigInt(descRaw);
    if (d === 0n) return "";
    const fmtSys = (txt) => {
      if (!txt) return "";
      const rep = cardName ? cardName : "this card";
      return txt.replace(/%ls/g, rep).trim();
    };
    if (d < 10000n) {
      return fmtSys(ocgStrings?.system?.[String(Number(d))]) || "Activate Effect";
    }
    if (d >= 0x100000n) {
      const cardCode = Number(d >> 20n);
      const strIdx = Number(d & 0xfffffn);
      const entry = cardsMap[String(cardCode)];
      const rawTxt = entry?.strings?.[strIdx];
      const txt = typeof rawTxt === "string" ? rawTxt.trim() : "";
      if (txt) return txt;
      if (entry?.alias) {
        const aliasTxt = cardsMap[String(entry.alias)]?.strings?.[strIdx];
        if (typeof aliasTxt === "string" && aliasTxt.trim()) return aliasTxt.trim();
      }
    } else {
      const cardCode = Number(d >> 4n);
      const strIdx = Number(d & 0xfn);
      const entry = cardsMap[String(cardCode)];
      const txt = entry?.strings?.[strIdx];
      if (typeof txt === "string" && txt.trim()) return txt.trim();
    }
    return fmtSys(ocgStrings?.system?.[String(Number(d))]) || "Activate Effect";
  }

  function resolveVictoryReason(reasonCode) {
    return ocgStrings?.victory?.[String(Number(reasonCode))] || "Duel Ended";
  }

  function getOcgCardData(code) {
    const c = cardsMap[String(code)];
    if (!c) return null;
    return {
      code: c.code,
      alias: c.alias || 0,
      setcodes: c.setcodes || [],
      type: c.type,
      level: c.level,
      attribute: c.attribute,
      race: BigInt(c.race || 0),
      attack: c.attack,
      defense: c.defense,
      lscale: c.lscale || 0,
      rscale: c.rscale || 0,
      link_marker: c.linkMarker || 0,
    };
  }

  function readScript(name) {
    if (scriptsMap[name] !== undefined) return scriptsMap[name];
    const base = name.split("/").pop().split("\\").pop();
    if (scriptsMap[base] !== undefined) return scriptsMap[base];
    return null;
  }

  return {
    lib,
    cardsMap,
    ocgScripts: scriptsMap,
    ocgStrings,
    mergeBundle,
    refreshCardIndex() {
      ocgCodeToWctCard.clear();
      indexWctMappings();
    },
    resolveCode,
    toWctCard,
    resolveDesc,
    resolveDescCard,
    resolveVictoryReason,
    getOcgCardData,
    readScript,
  };
}

function posToString(pos) {
  return (pos & (OcgPosition.FACEUP_ATTACK | OcgPosition.FACEDOWN_ATTACK)) !== 0 ? "ATK" : "DEF";
}

function posIsFaceDown(pos) {
  return (pos & OcgPosition.FACEDOWN) !== 0;
}

export function parseFieldPlaceMask(mask, selfPlayer = 0) {
  const out = [];
  const otherPlayer = 1 - selfPlayer;
  const parseSide = (m, player) => {
    for (let i = 0; i < 7; i++) {
      if ((m & (1 << i)) === 0) out.push({ player, location: OcgLocation.MZONE, sequence: i });
    }
    for (let i = 0; i < 5; i++) {
      if ((m & (1 << (8 + i))) === 0) out.push({ player, location: OcgLocation.SZONE, sequence: i });
    }
    if ((m & (1 << 13)) === 0) {
      out.push({ player, location: OcgLocation.SZONE, sequence: 5 });
    }
  };
  parseSide(mask & 0xffff, selfPlayer);
  parseSide((mask >>> 16) & 0xffff, otherPlayer);
  return out;
}

function makeSeededRng(seed) {
  let a = 0x6d2b79f5;
  for (const s of seed) {
    a = (a ^ (Number(s) >>> 0)) >>> 0;
    a = Math.imul(a ^ (a >>> 15), 0x85ebca6b) >>> 0;
  }
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleDeck(cards, seed = null) {
  const arr = [...(cards || [])];
  const nextRand = Array.isArray(seed) && seed.length
    ? makeSeededRng(seed)
    : (() => {
        if (globalThis.crypto?.getRandomValues) {
          const buf = new Uint32Array(1);
          return () => {
            globalThis.crypto.getRandomValues(buf);
            return buf[0] / 4294967296;
          };
        }
        return () => Math.random();
      })();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

// Keep only public field coordinates. A hand or graveyard effect has no field slot.
function fieldSource({controller:owner, location, sequence:zone}) {
  if (location === OcgLocation.MZONE) return {owner,row:"monsters",zone};
  if (location === OcgLocation.FZONE || (location === OcgLocation.SZONE && zone === 5))
    return {owner,row:"field",zone:"FIELD"};
  if (location === OcgLocation.SZONE) return {owner,row:"backrow",zone};
  return null;
}

function flipPlayerIndex(p) {
  return p === 0 ? 1 : p === 1 ? 0 : p;
}

function flipCardController(obj) {
  if (obj && typeof obj === "object" && typeof obj.controller === "number") {
    obj.controller = flipPlayerIndex(obj.controller);
  }
}

function remapCoreMessage(m) {
  if (!m || typeof m !== "object") return m;
  if (typeof m.player === "number") m.player = flipPlayerIndex(m.player);
  if (typeof m.controller === "number") m.controller = flipPlayerIndex(m.controller);
  if (typeof m.triggering_controller === "number") {
    m.triggering_controller = flipPlayerIndex(m.triggering_controller);
  }

  // SELECT_PLACE & SELECT_DISFIELD field_mask is already relative to m.player.
  // Only FIELD_DISABLED (56) carries a core-absolute 32-bit mask (low 16 = team 0, high 16 = team 1).
  if (m.type === OcgMessageType.FIELD_DISABLED && typeof m.field_mask === "number") {
    m.field_mask = (((m.field_mask & 0xffff) << 16) | ((m.field_mask >>> 16) & 0xffff)) >>> 0;
  }
  if (m.type === OcgMessageType.HAND_RES && Array.isArray(m.results) && m.results.length === 2) {
    m.results = [m.results[1], m.results[0]];
  }
  if (m.type === OcgMessageType.RELOAD_FIELD) {
    if (Array.isArray(m.players) && m.players.length === 2) {
      m.players = [m.players[1], m.players[0]];
    }
    if (Array.isArray(m.chain)) {
      for (const c of m.chain) {
        flipCardController(c);
        if (typeof c?.triggering_controller === "number") {
          c.triggering_controller = flipPlayerIndex(c.triggering_controller);
        }
      }
    }
  }

  for (const key of ["from", "to", "card1", "card2", "card", "target"]) {
    const sub = m[key];
    if (sub && typeof sub === "object") flipCardController(sub);
  }

  for (const listKey of [
    "chains",
    "attacks",
    "summons",
    "special_summons",
    "pos_changes",
    "monster_sets",
    "spell_sets",
    "activates",
    "selects",
    "selects_must",
    "select_cards",
    "unselect_cards",
    "cards",
  ]) {
    const arr = m[listKey];
    if (!Array.isArray(arr)) continue;
    for (const item of arr) {
      if (!item || typeof item !== "object") continue;
      flipCardController(item);
      if (item.from && typeof item.from === "object") flipCardController(item.from);
      if (item.to && typeof item.to === "object") flipCardController(item.to);
    }
  }
  return m;
}

function remapCoreQuery(q) {
  if (!q || typeof q !== "object") return q;
  if (typeof q.owner === "number") q.owner = flipPlayerIndex(q.owner);
  if (q.reasonCard) flipCardController(q.reasonCard);
  if (q.equipCard) flipCardController(q.equipCard);
  if (Array.isArray(q.targetCards)) {
    for (const tc of q.targetCards) flipCardController(tc);
  }
  return q;
}

export class OcgDuelEngine {
  constructor(runtime, options = {}) {
    if (!runtime?.lib) {
      throw new Error("OcgDuelEngine requires an initialized OcgRuntime from loadOcgRuntime()");
    }
    this.runtime = runtime;
    this.lib = runtime.lib;
    this.humanSide = options.humanSide ?? 0; // 0 = bottom human, -1 = AI vs AI
    this.arenaSamples = options.arenaSamples;
    this.arenaInterrupted = [new Set(), new Set()];
    this.turnInterrupted = [new Set(), new Set()];
    this.spectateSide0 = Boolean(options.spectateSide0);
    this.autoResolvePrompts = Boolean(options.autoResolvePrompts);
    this.chainMode = options.chainMode || "AUTO"; // AUTO | ON | OFF
    this.atemActive = false;
    this.onEvent = options.onEvent || (() => {});
    this.onCoreError = options.onCoreError || null;
    this.aiDecider = options.aiDecider || null;
    this._explicitAiSearchMs = options.aiSearchMs !== undefined ? options.aiSearchMs : null;
    this.aiSearchMs = options.aiSearchMs ?? 70;
    this.aiConfigs = this.spectateSide0 ? [createArenaAiConfig(), createArenaAiConfig()] : [
      resolveBossAiConfig(options.p0AiProfile || null, this.aiSearchMs),
      resolveBossAiConfig(options.p1AiProfile || null, this.aiSearchMs),
    ];
    this.opponentMemory = [createSideTelemetry(), createSideTelemetry()];
    this.aiPlans = [];
    this.aiSearchStats = null;

    this.handle = null;
    this.coreErrors = [];
    this.logs = [];
    this.turn = 1;
    this.turnPlayer = 0;
    this.phase = "MAIN1";
    this.winner = null;
    this.winReason = "";

    this.players = [
      this._emptyPlayer(options.p0Name || "You"),
      this._emptyPlayer(options.p1Name || "CPU"),
    ];

    this.pendingPrompt = null;
    this.preferredAttackTarget = null;
    this.lastHintMsg = "";
    this.lastSelectMsgCode = 0;
    this.lastActivatedCard = null;
    this.activeAttack = null;
    this._turnGuards = [];
    this._turnDamageZeroed = [];
    this._turnDamageHalved = [];
    this._turnEndSelfWipe = [];
    this._turnMaxxC = [];
    this._turnBonusAttacks = [new Map(), new Map()];
    this._lastSummonedZone = [null, null];
    this._turnSentToGyNames = [new Set(), new Set()];
    this.turnInterrupted = [new Set(), new Set()];
    this._searchSelectedFromDeck = false;
    this._activeChains = [];
    this._resolvingSize = null;
    this._chainResolveStarted = false;
    this._emittedChainLinks = null;
    this._tributeSources = [];
    this._pendingAttackState = null;
    this._uidByLocKey = new Map();
    this._stepCount = 0;
    this._replaying = false;
    this._activeSeed = null;
    this._duelInitSpec = null;
    this._responseHistory = [];
    this._humanActionCheckpoint = null;
    this._cardHintsByUid = new Map();
    this._lastPromptPlayer = null;
    this.disabledZones = [];
    this._sideFlip = 0;
  }

  toCoreSide(uiSide) {
    return this._sideFlip ? flipPlayerIndex(uiSide) : uiSide;
  }

  fromCoreSide(coreSide) {
    return this._sideFlip ? flipPlayerIndex(coreSide) : coreSide;
  }

  _emptyPlayer(name) {
    return {
      name,
      lp: 8000,
      deck: [],
      fusionDeck: [],
      hand: [],
      monsters: [null, null, null, null, null, null, null],
      backrow: [null, null, null, null, null],
      fieldSpell: null,
      graveyard: [],
      banished: [],
      extraFaceUp: [],
    };
  }

  destroy() {
    if (this.handle) {
      try {
        this.lib.destroyDuel(this.handle);
      } catch (_) {}
      this.handle = null;
    }
  }

  emit(type, data = {}) {
    if (this._replaying) return;
    this.onEvent({ type, ...data });
  }

  log(msg) {
    if (this._replaying || this._searchOnly) return;
    this.logs.push(`[T${this.turn} ${this.phase}] ${msg}`);
    if (this.logs.length > 250) this.logs.shift();
    this.emit("log", { message: msg });
  }

  playerName(side) {
    return this.players[side]?.name || `Player ${side + 1}`;
  }

  getAiConfig(side) {
    const baseCfg = this.aiConfigs?.[side] || resolveBossAiConfig(null, this.aiSearchMs);
    if (this._searchOnly || this._explicitAiSearchMs === 0) {
      return { ...baseCfg, searchMs: 0 };
    }
    if (side === 0 && this.atemActive) {
      return resolveBossAiConfig({ tier: 6, bossProfile: "Apex" });
    }
    if (this._explicitAiSearchMs !== null && !baseCfg.explicit) {
      return { ...baseCfg, searchMs: this._explicitAiSearchMs };
    }
    return baseCfg;
  }

  isHuman(side) {
    return this.humanSide === side && !this.autoResolvePrompts && !this.atemActive;
  }

  isMonsterCard(card) {
    if (!card) return false;
    return ["normal", "effect", "fusion", "ritual", "synchro", "xyz", "link", "pendulum", "token"].includes((card.frameType || "").toLowerCase());
  }

  isSpellCard(card) {
    return (card?.frameType || "").toLowerCase() === "spell";
  }

  isTrapCard(card) {
    return (card?.frameType || "").toLowerCase() === "trap";
  }

  getFieldMonsters(side) {
    return this.players[side].monsters.filter(Boolean);
  }

  getFieldBackrow(side) {
    return this.players[side].backrow.filter(Boolean);
  }

  getStat(side, zone, stat) {
    const slot = this.players[side]?.monsters[zone];
    if (!slot) return 0;
    if (stat === "atk") return slot.liveAtk ?? slot.card?.atk ?? 0;
    return slot.liveDef ?? slot.card?.def ?? 0;
  }

  hasActivePrompt() {
    return Boolean(this.pendingPrompt);
  }

  canAttackWith(side, zone) {
    if (this.winner !== null || !this.pendingPrompt) return false;
    if (this.pendingPrompt.type !== OcgMessageType.SELECT_BATTLECMD) return false;
    if (this.pendingPrompt.player !== side) return false;
    return this.pendingPrompt.attacks.some((a) => a.controller === side && a.sequence === zone);
  }

  getValidAttackTargets(attackerSide, attackerZone) {
    if (!this.canAttackWith(attackerSide, attackerZone)) return [];
    const entry = this.pendingPrompt.attacks.find((a) => a.controller === attackerSide && a.sequence === attackerZone);
    if (!entry) return [];
    const opp = 1 - attackerSide;
    const oppMons = this.getFieldMonsters(opp);
    const targets = oppMons.map((m) => ({ type: "MONSTER", owner: opp, zone: m.zone, slot: m }));
    if (entry.can_direct) {
      targets.push({ type: "DIRECT", owner: opp });
    }
    return targets;
  }

  _initDuelHandle({ flags, team1Lp = 8000, team2Lp = 8000, team1Draw = 5, team2Draw = 5, seed = null, sideFlip = 0 }) {
    this.destroy();
    this.coreErrors = [];
    this.logs = [];
    this.turn = 1;
    this._firstTurnSeen = false;
    this._sideFlip = sideFlip ? 1 : 0;
    this.turnPlayer = this._sideFlip ? 1 : 0;
    this.phase = "DRAW";
    this.winner = null;
    this.winReason = "";
    this.pendingPrompt = null;
    this.preferredAttackTarget = null;
    this.lastHintMsg = "";
    this.lastSelectMsgCode = 0;
    this.lastActivatedCard = null;
    this.activeAttack = null;
    this._turnGuards = [];
    this._turnDamageZeroed = [];
    this._turnDamageHalved = [];
    this._turnEndSelfWipe = [];
    this._turnMaxxC = [];
    this._turnBonusAttacks = [new Map(), new Map()];
    this._lastSummonedZone = [null, null];
    this._turnSentToGyNames = [new Set(), new Set()];
    this.turnInterrupted = [new Set(), new Set()];
    this._searchSelectedFromDeck = false;
    this._activeChains = [];
    this._resolvingSize = null;
    this._chainResolveStarted = false;
    this._emittedChainLinks = null;
    this._tributeSources = [];
    this._pendingAttackState = null;
    this._uidByLocKey.clear();
    this._cardHintsByUid = new Map();
    this._lastPromptPlayer = null;
    this.disabledZones = [];

    const s1 = BigInt(seed?.[0] ?? Math.floor(Math.random() * 0x7fffffff) + 1);
    const s2 = BigInt(seed?.[1] ?? Math.floor(Math.random() * 0x7fffffff) + 17);
    const s3 = BigInt(seed?.[2] ?? 0x13579bdf);
    const s4 = BigInt(seed?.[3] ?? 0x2468ace0);
    this._activeSeed = [s1, s2, s3, s4];
    if (!this._replaying) {
      this._responseHistory = [];
      this._humanActionCheckpoint = null;
    }

    const handle = this.lib.createDuel({
      flags,
      seed: [s1, s2, s3, s4],
      team1: { startingLP: team1Lp, startingDrawCount: team1Draw, drawCountPerTurn: 1 },
      team2: { startingLP: team2Lp, startingDrawCount: team2Draw, drawCountPerTurn: 1 },
      cardReader: (code) => this.runtime.getOcgCardData(code),
      scriptReader: (name) => this.runtime.readScript(name),
      errorHandler: (type, text) => {
        this.coreErrors.push({ type, text });
        if (this.onCoreError) this.onCoreError(type, text);
      },
    });
    if (!handle) {
      throw new Error("Failed to create OCGCore duel instance.");
    }
    this.handle = handle;
    this.players[0].lp = this._sideFlip ? team2Lp : team1Lp;
    this.players[1].lp = this._sideFlip ? team1Lp : team2Lp;

    this.lib.loadScript(handle, "constant.lua", this.runtime.readScript("constant.lua"));
    this.lib.loadScript(handle, "utility.lua", this.runtime.readScript("utility.lua"));
  }

  startMatch(p0Main, p0Fusion, p1Main, p1Fusion, startingPlayer = 0, seed = null, ruleset = "MR5") {
    this.arenaInterrupted = [new Set(), new Set()];
    this.aiPlans = [analyzeDeck(p0Main, p0Fusion), analyzeDeck(p1Main, p1Fusion)];
    this.aiPlans.forEach((plan, side) => {
      plan.tactics = identifyStrategy(plan.roles, this.aiConfigs[side]?.bossId);
    });
    if (this.spectateSide0) {
      this.aiConfigs = this.aiPlans.map((plan, side) => {
        const main = side ? p1Main : p0Main;
        const extra = side ? p1Fusion : p0Fusion;
        plan.arena = analyzeArena(plan, main, extra, this.arenaSamples?.[side]);
        plan.style = plan.arena.style;
        plan.preferSecond = plan.arena.preferSecond;
        return createArenaAiConfig(plan.style);
      });
    }
    this.opponentMemory = [createSideTelemetry(), createSideTelemetry()];
    this.aiSearchStats = null;
    this.ruleset = ruleset || "MR5";
    const flags =
      this.ruleset === "MR1"
        ? OcgDuelMode.MODE_MR1
        : (this.ruleset === "MR2" ? OcgDuelMode.MODE_MR2 : OcgDuelMode.MODE_MR5);
    const team1Lp = 8000;
    const team2Lp = 8000;
    const team1Draw = 5;
    const team2Draw = 5;
    const sideFlip = Number(startingPlayer) === 1 ? 1 : 0;
    this._initDuelHandle({ flags, team1Lp, team2Lp, team1Draw, team2Draw, seed, sideFlip });

    const placements = [];
    const addList = (uiSide, cards, loc) => {
      const coreTeam = this.toCoreSide(uiSide);
      for (const c of cards || []) {
        const code = this.runtime.resolveCode(c);
        if (!code) continue;
        const cardSpec = {
          team: coreTeam,
          duelist: 0,
          code,
          controller: coreTeam,
          location: loc,
          sequence: 2, // shuffle in deck / add to extra
          position: OcgPosition.FACEDOWN_DEFENSE,
        };
        placements.push(cardSpec);
        this.lib.duelNewCard(this.handle, cardSpec);
      }
    };

    const p0Shuffled = shuffleDeck(p0Main, seed);
    const p1Shuffled = shuffleDeck(p1Main, seed ? seed.map((x, i) => Number(x) ^ (0x9e3779b9 + i)) : null);
    addList(0, p0Shuffled, OcgLocation.DECK);
    addList(0, p0Fusion, OcgLocation.EXTRA);
    addList(1, p1Shuffled, OcgLocation.DECK);
    addList(1, p1Fusion, OcgLocation.EXTRA);

    this._duelInitSpec = {
      flags,
      team1Lp,
      team2Lp,
      team1Draw,
      team2Draw,
      seed: this._activeSeed,
      sideFlip,
      placements,
    };

    this.lib.startDuel(this.handle);
    this.log(`Duel Start! (${this.playerName(0)} vs ${this.playerName(1)})`);
    this._pumpUntilStop();
    this._syncBoardFromCore();
  }

  loadPuzzleState(puzzle, resolveNameFn, resolveListFn) {
    this.aiPlans = [];
    this.opponentMemory = [createSideTelemetry(), createSideTelemetry()];
    this.aiSearchStats = null;
    // Puzzles allow Battle Phase on Turn 1, keep exact Deck order, and skip Turn 1 Draw
    const flags = (OcgDuelMode.MODE_MR1 & ~OcgDuelMode.FIRST_TURN_DRAW) | OcgDuelMode.ATTACK_FIRST_TURN | OcgDuelMode.PSEUDO_SHUFFLE;
    const team1Lp = puzzle.playerLp ?? 8000;
    const team2Lp = puzzle.oppLp ?? 8000;
    this._initDuelHandle({
      flags,
      team1Lp,
      team2Lp,
      team1Draw: 0,
      team2Draw: 0,
    });
    this.players[0].name = "You";
    this.players[1].name = "Puzzle Boss";

    const placements = [];
    const place = (team, card, loc, seq, pos) => {
      const code = this.runtime.resolveCode(card);
      if (!code) return;
      const cardSpec = {
        team,
        duelist: 0,
        code,
        controller: team,
        location: loc,
        sequence: seq,
        position: pos,
      };
      placements.push(cardSpec);
      this.lib.duelNewCard(this.handle, cardSpec);
    };

    const p0Deck = resolveListFn(puzzle.playerDeckNames || []);
    for (let i = 0; i < p0Deck.length; i++) place(0, p0Deck[i], OcgLocation.DECK, 1, OcgPosition.FACEDOWN_DEFENSE);
    const p1Deck = resolveListFn(puzzle.oppDeckNames || []);
    for (let i = 0; i < p1Deck.length; i++) place(1, p1Deck[i], OcgLocation.DECK, 1, OcgPosition.FACEDOWN_DEFENSE);

    for (const c of resolveListFn(puzzle.playerFusionNames || [])) {
      place(0, c, OcgLocation.EXTRA, 0, OcgPosition.FACEDOWN_DEFENSE);
    }
    for (const c of resolveListFn(puzzle.playerGraveNames || [])) {
      place(0, c, OcgLocation.GRAVE, 0, OcgPosition.FACEUP_ATTACK);
    }
    for (const c of resolveListFn(puzzle.oppGraveNames || [])) {
      place(1, c, OcgLocation.GRAVE, 0, OcgPosition.FACEUP_ATTACK);
    }
    for (const c of resolveListFn(puzzle.playerHandNames || [])) {
      place(0, c, OcgLocation.HAND, 0, OcgPosition.FACEDOWN_DEFENSE);
    }
    (puzzle.playerMonsters || []).forEach((m, i) => {
      const c = resolveNameFn(m.name);
      if (!c) return;
      const pos = m.faceDown
        ? OcgPosition.FACEDOWN_DEFENSE
        : (m.pos === "DEF" ? OcgPosition.FACEUP_DEFENSE : OcgPosition.FACEUP_ATTACK);
      place(0, c, OcgLocation.MZONE, i, pos);
    });
    (puzzle.oppMonsters || []).forEach((m, i) => {
      const c = resolveNameFn(m.name);
      if (!c) return;
      const pos = m.faceDown
        ? OcgPosition.FACEDOWN_DEFENSE
        : (m.pos === "DEF" ? OcgPosition.FACEUP_DEFENSE : OcgPosition.FACEUP_ATTACK);
      place(1, c, OcgLocation.MZONE, i, pos);
    });
    (puzzle.playerBackrow || []).forEach((s, i) => {
      const c = resolveNameFn(s.name);
      if (!c) return;
      const pos = s.faceDown ? OcgPosition.FACEDOWN_DEFENSE : OcgPosition.FACEUP_ATTACK;
      place(0, c, OcgLocation.SZONE, i, pos);
    });
    (puzzle.oppBackrow || []).forEach((s, i) => {
      const c = resolveNameFn(s.name);
      if (!c) return;
      const pos = s.faceDown ? OcgPosition.FACEDOWN_DEFENSE : OcgPosition.FACEUP_ATTACK;
      place(1, c, OcgLocation.SZONE, i, pos);
    });

    this._duelInitSpec = {
      flags,
      team1Lp,
      team2Lp,
      team1Draw: 0,
      team2Draw: 0,
      seed: this._activeSeed,
      placements,
    };

    this.lib.startDuel(this.handle);
    this.log(`Puzzle Loaded: ${puzzle.title}`);
    this._pumpUntilStop();
    let safety = 0;
    while (
      safety++ < 16 &&
      (this.phase === "DRAW" || this.phase === "STANDBY") &&
      this.pendingPrompt?.type === OcgMessageType.SELECT_CHAIN &&
      !this.pendingPrompt.forced
    ) {
      this.pendingPrompt = null;
      this._sendResponseToCore({ type: OcgResponseType.SELECT_CHAIN, index: null });
      this._pumpUntilStop();
    }
    this._syncBoardFromCore();
  }

  _sendResponseToCore(resp) {
    let coreResp = resp;
    if (
      this._sideFlip &&
      resp &&
      (resp.type === OcgResponseType.SELECT_PLACE || resp.type === OcgResponseType.SELECT_DISFIELD) &&
      Array.isArray(resp.places)
    ) {
      coreResp = {
        ...resp,
        places: resp.places.map((p) => ({ ...p, player: flipPlayerIndex(p.player) })),
      };
    }
    if (!this._replaying) {
      this._responseHistory.push(coreResp);
    }
    this.lib.duelSetResponse(this.handle, coreResp);
  }

  _rebuildFromInitSpec(spec) {
    this._initDuelHandle(spec);
    for (const p of spec.placements) {
      this.lib.duelNewCard(this.handle, p);
    }
    this.lib.startDuel(this.handle);
  }

  // Replay auto-passes too, as in rollback. Never share a live handle or UI hooks.
  forkForSearch(deadline) {
    if (performance.now() >= deadline || !this._duelInitSpec ||
        this.pendingPrompt?.type !== OcgMessageType.SELECT_IDLECMD) return null;
    const fork = new OcgDuelEngine(this.runtime, { humanSide: -1, aiSearchMs: 0 });
    try {
      fork._searchOnly = true;
      fork._searchSide = this.pendingPrompt.player;
      fork._replaying = true;
      fork.ruleset = this.ruleset;
      fork._rebuildFromInitSpec(this._duelInitSpec);
      fork._pumpUntilStop();
      for (const response of this._responseHistory) {
        if (!fork.pendingPrompt || fork.coreErrors.length || performance.now() >= deadline) return null;
        fork.pendingPrompt = null;
        fork.lib.duelSetResponse(fork.handle, response);
        fork._pumpUntilStop();
      }
      const p = fork.pendingPrompt;
      if (performance.now() >= deadline || !p || fork.coreErrors.length || fork.turn !== this.turn || fork.phase !== this.phase ||
          p.player !== this.pendingPrompt?.player || p.type !== this.pendingPrompt.type) return null;
      for (const key of ["activates", "special_summons", "summons"]) {
        const expected = this.pendingPrompt[key];
        if (p[key].length !== expected.length || p[key].some((a, i) =>
          ["code", "sequence", "controller", "location", "description"].some(k => a[k] !== expected[i][k]))) return null;
      }
      fork._syncBoardFromCore();
      // Snapshot unrevealed opponent field coordinates before lookahead begins so simulation
      // can NEVER peek under opponent face-down monsters or face-down Spell/Traps.
      const oppSide = 1 - p.player;
      const hiddenOppZones = new Set();
      (fork.players[oppSide]?.monsters || []).forEach((m, z) => {
        if (m?.faceDown) hiddenOppZones.add(`M:${z}`);
      });
      (fork.players[oppSide]?.backrow || []).forEach((b, z) => {
        if (b?.faceDown) hiddenOppZones.add(`S:${z}`);
      });
      if (fork.players[oppSide]?.fieldSpell?.faceDown) hiddenOppZones.add("F:0");
      fork._hiddenOppZones = hiddenOppZones;
      fork.arenaInterrupted = this.arenaInterrupted?.map(names => new Set(names));
      fork.turnInterrupted = this.turnInterrupted?.map(names => new Set(names));
      fork._turnMaxxC = [...(this._turnMaxxC || [])];
      fork._turnBonusAttacks = (this._turnBonusAttacks || [new Map(), new Map()]).map((m) => new Map(m));
      fork._lastSummonedZone = [...(this._lastSummonedZone || [null, null])];
      fork.aiPlans[p.player] = this.aiPlans[p.player];
      fork.aiConfigs = [this.aiConfigs[0], this.aiConfigs[1]];
      fork.opponentMemory = this.opponentMemory.map(cloneSideTelemetry);
      fork._replaying = false;
      return fork;
    } finally {
      if (fork._replaying) fork.destroy();
    }
  }

  canRollbackHumanAction() {
    return Boolean(
      this._humanActionCheckpoint &&
      this._duelInitSpec &&
      this.winner === null &&
      this.pendingPrompt &&
      this.isHuman(this.pendingPrompt.player) &&
      this.pendingPrompt.type !== OcgMessageType.SELECT_IDLECMD &&
      this.pendingPrompt.type !== OcgMessageType.SELECT_BATTLECMD
    );
  }

  rollbackHumanAction() {
    if (!this.canRollbackHumanAction()) return false;
    const ckpt = this._humanActionCheckpoint;
    const targetLen = ckpt.historyLen;
    const savedLogs = this.logs.slice(0, ckpt.logsLen);
    const savedUids = new Map([...ckpt.uids.entries()].map(([k, v]) => [k, { ...v }]));
    const savedHistory = this._responseHistory.slice(0, targetLen);
    const spec = this._duelInitSpec;

    this._replaying = true;
    try {
      this._rebuildFromInitSpec(spec);
      this._pumpUntilStop();
      for (const resp of savedHistory) {
        this.pendingPrompt = null;
        this.lib.duelSetResponse(this.handle, resp);
        this._pumpUntilStop();
      }
    } finally {
      this._replaying = false;
    }

    this._responseHistory = savedHistory;
    this._humanActionCheckpoint = null;
    this.logs = savedLogs;
    this._uidByLocKey = savedUids;
    this._cardHintsByUid = new Map(ckpt.cardHints || []);
    this.disabledZones = [...(ckpt.disabledZones || [])];
    this.preferredAttackTarget = null;
    this._syncBoardFromCore();
    return true;
  }

  submitResponse(ocgResponse) {
    if (!this.handle || this.winner !== null) return false;
    if (!this._replaying && this.pendingPrompt && this.isHuman(this.pendingPrompt.player)) {
      const p = this.pendingPrompt;
      let shouldCheckpoint = false;
      if (p.type === OcgMessageType.SELECT_IDLECMD) {
        shouldCheckpoint = ocgResponse.action !== SelectIdleCMDAction.TO_BP && ocgResponse.action !== SelectIdleCMDAction.TO_EP;
      } else if (p.type === OcgMessageType.SELECT_BATTLECMD) {
        shouldCheckpoint = ocgResponse.action !== SelectBattleCMDAction.TO_M2 && ocgResponse.action !== SelectBattleCMDAction.TO_EP;
      } else if (p.type === OcgMessageType.SELECT_CHAIN) {
        shouldCheckpoint = !p.forced && ocgResponse.index !== null;
      } else if (p.type === OcgMessageType.SELECT_EFFECTYN) {
        shouldCheckpoint = ocgResponse.yes === true;
      }
      if (shouldCheckpoint) {
        this._humanActionCheckpoint = {
          historyLen: this._responseHistory.length,
          logsLen: this.logs.length,
          uids: new Map([...this._uidByLocKey.entries()].map(([k, v]) => [k, { ...v }])),
          cardHints: new Map(this._cardHintsByUid),
          disabledZones: [...(this.disabledZones || [])],
        };
      }
    }
    this._lastSubmittedPrompt = this.pendingPrompt;
    if (
      this._searchOnly &&
      !this._replaying &&
      this.pendingPrompt?.type === OcgMessageType.SELECT_CARD &&
      Array.isArray(ocgResponse?.indicies)
    ) {
      const sel = this.pendingPrompt.selects || [];
      this._searchSelectedFromDeck = ocgResponse.indicies.some(
        (idx) => sel[idx]?.location === OcgLocation.DECK && sel[idx]?.controller === this._searchSide
      );
    }
    this._cpuRetryCount = 0;
    this.pendingPrompt = null;
    this._sendResponseToCore(ocgResponse);
    this._pumpUntilStop();
    // Search has no UI hooks. The pump already synced at the prompt.
    if (!this._searchOnly) this._syncBoardFromCore();
    return true;
  }

  _shouldAutoPassPrompt(msg) {
    if (!msg) return null;
    // Empty optional chain window (OCGCore emits this on every priority pass so clients can toggle Chain Always)
    if (msg.type === OcgMessageType.SELECT_CHAIN && !msg.forced && (!msg.selects || msg.selects.length === 0)) {
      return { type: OcgResponseType.SELECT_CHAIN, index: null };
    }
    // Zero-cheat search isolation: inside forkForSearch(), never pause on or reveal opponent's
    // optional hidden handtraps, set quick-plays/traps, or optional hand/set triggers.
    if (this._searchOnly && !this._replaying && this._searchSide !== undefined && msg.player !== this._searchSide) {
      if (msg.type === OcgMessageType.SELECT_CHAIN && !msg.forced) {
        return { type: OcgResponseType.SELECT_CHAIN, index: null };
      }
      if (msg.type === OcgMessageType.SELECT_EFFECTYN) {
        return { type: OcgResponseType.SELECT_EFFECTYN, yes: false };
      }
      if (msg.type === OcgMessageType.SELECT_YESNO) {
        return { type: OcgResponseType.SELECT_YESNO, yes: false };
      }
    }
    // Chain Mode handling for human player on non-forced optional chains:
    // - OFF: skip all non-forced optional chain prompts
    // - AUTO (Master Duel / EDOPro standard): only prompt when spe_count > 0 (triggered by event,
    //   summon/attack response, or card's SetHintTiming) OR a chain is currently active (_activeChains.length > 0);
    //   auto-pass unhinted free-timing priority windows (Draw/Standby/open step)
    // - ON: prompt at every legal priority window
    if (msg.type === OcgMessageType.SELECT_CHAIN && !msg.forced && this.isHuman(msg.player)) {
      if (this.chainMode === "OFF") {
        return { type: OcgResponseType.SELECT_CHAIN, index: null };
      }
      if (this.chainMode === "AUTO") {
        const hasSpecialTiming = (msg.spe_count || 0) > 0;
        const inActiveChain = (this._activeChains?.length || 0) > 0;
        if (!hasSpecialTiming && !inActiveChain) {
          return { type: OcgResponseType.SELECT_CHAIN, index: null };
        }
      }
    }
    // Preferred attack target pass-through (player dragged/clicked a specific monster for this attack!)
    if (
      msg.type === OcgMessageType.SELECT_CARD &&
      this.preferredAttackTarget &&
      msg.player === this.preferredAttackTarget.attackerSide &&
      this.lastSelectMsgCode === 549
    ) {
      const tgt = this.preferredAttackTarget;
      this.preferredAttackTarget = null;
      const idx = msg.selects.findIndex(
        (s) => s.controller === tgt.owner && s.location === OcgLocation.MZONE && s.sequence === tgt.zone
      );
      if (idx !== -1) {
        return { type: OcgResponseType.SELECT_CARD, indicies: [idx] };
      }
    }
    // Auto-place simple 1-zone monster/ST placement if player is human and wants smooth Yu-Gi-Oh WCT 2006 placement,
    // OR let 1-slot open / human pick if DISFIELD or multi-slot? Notice: in WCT 2006 / EDOPro quick play, auto-picking first zone for standard 1-count SELECT_PLACE makes activating Spells/Summoning crisp without an extra empty-zone modal!
    // Wait: only auto-place on SELECT_PLACE when count === 1? Let's keep SELECT_PLACE interactive only if DISFIELD or if we auto-place nicely OR expose an option; wait — in original WCT 2006 HD player never had to pick a zone for Normal Summon / Set S/T, so auto-picking first open MZONE/SZONE/FZONE for `SELECT_PLACE` (`count === 1`) keeps the game snappy and prevents tedious extra clicks!
    if (msg.type === OcgMessageType.SELECT_PLACE && msg.count === 1 && !msg.forced) {
      const places = parseFieldPlaceMask(msg.field_mask, msg.player);
      if (places.length >= 1) {
        return { type: OcgResponseType.SELECT_PLACE, places: [places[0]] };
      }
    }
    // Mandatory single-choice prompts (no real decision, avoid unnecessary clicks)
    if (msg.type === OcgMessageType.SELECT_CHAIN && msg.forced && msg.selects?.length === 1) {
      return { type: OcgResponseType.SELECT_CHAIN, index: 0 };
    }
    if (msg.type === OcgMessageType.SELECT_POSITION && msg.positions > 0 && (msg.positions & (msg.positions - 1)) === 0) {
      return { type: OcgResponseType.SELECT_POSITION, position: msg.positions };
    }
    if (msg.type === OcgMessageType.SELECT_OPTION && msg.options?.length === 1) {
      return { type: OcgResponseType.SELECT_OPTION, index: 0 };
    }
    if ((msg.type === OcgMessageType.SORT_CHAIN || msg.type === OcgMessageType.SORT_CARD) && (msg.cards?.length || 0) <= 1) {
      return {
        type: OcgResponseType.SORT_CARD,
        order: null,
      };
    }
    if (
      msg.type === OcgMessageType.SELECT_CARD &&
      !msg.can_cancel &&
      !this.canRollbackHumanAction() &&
      msg.min > 0 &&
      msg.min === msg.max &&
      msg.selects?.length === msg.min
    ) {
      return { type: OcgResponseType.SELECT_CARD, indicies: msg.selects.map((_, i) => i) };
    }
    return null;
  }

  _buildSafeCpuFallback(prompt, attempt = 0) {
    if (!prompt) return null;
    switch (prompt.type) {
      case OcgMessageType.SELECT_IDLECMD:
        if (prompt.to_ep) return { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_EP, index: 0 };
        if (prompt.to_bp) return { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_BP, index: 0 };
        return { type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_EP, index: 0 };
      case OcgMessageType.SELECT_BATTLECMD:
        if (prompt.to_ep) return { type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.TO_EP, index: 0 };
        if (prompt.to_m2) return { type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.TO_M2, index: 0 };
        return { type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.TO_EP, index: 0 };
      case OcgMessageType.SELECT_CHAIN:
        return prompt.forced
          ? { type: OcgResponseType.SELECT_CHAIN, index: attempt % Math.max(1, prompt.selects?.length || 1) }
          : { type: OcgResponseType.SELECT_CHAIN, index: null };
      case OcgMessageType.SELECT_UNSELECT_CARD:
        if ((prompt.can_finish || prompt.can_cancel) && attempt === 0) {
          return { type: OcgResponseType.SELECT_UNSELECT_CARD, index: null };
        }
        if ((prompt.select_cards || []).length > 0) {
          return { type: OcgResponseType.SELECT_UNSELECT_CARD, index: attempt % prompt.select_cards.length };
        }
        return { type: OcgResponseType.SELECT_UNSELECT_CARD, index: null };
      case OcgMessageType.SELECT_CARD:
      case OcgMessageType.SELECT_TRIBUTE: {
        const respType = prompt.type === OcgMessageType.SELECT_TRIBUTE ? OcgResponseType.SELECT_TRIBUTE : OcgResponseType.SELECT_CARD;
        const selects = prompt.selects || [];
        if (prompt.can_cancel && attempt === 0) return { type: respType, indicies: null };
        if (selects.length === 0) return { type: respType, indicies: prompt.can_cancel ? null : [] };
        const min = Math.max(1, Math.min(selects.length, prompt.min ?? 1));
        const picked = [];
        for (let i = 0; i < min; i++) {
          picked.push((attempt + i) % selects.length);
        }
        return { type: respType, indicies: picked };
      }
      case OcgMessageType.SELECT_SUM: {
        const must = prompt.selects_must || [];
        const opts = prompt.selects || [];
        const mustIndicies = must.map((_, i) => i);
        const minOpt = Math.max(0, prompt.min ?? 0);
        const wantCount = Math.min(opts.length, Math.max(1, minOpt));
        const optIndicies = [];
        for (let i = 0; i < wantCount; i++) {
          optIndicies.push(must.length + ((attempt + i) % opts.length));
        }
        return { type: OcgResponseType.SELECT_SUM, indicies: [...mustIndicies, ...optIndicies] };
      }
      case OcgMessageType.SORT_CARD:
      case OcgMessageType.SORT_CHAIN:
        return { type: OcgResponseType.SORT_CARD, order: null };
      case OcgMessageType.SELECT_EFFECTYN:
        return { type: OcgResponseType.SELECT_EFFECTYN, yes: attempt % 2 === 1 };
      case OcgMessageType.SELECT_YESNO:
        return { type: OcgResponseType.SELECT_YESNO, yes: attempt % 2 === 1 };
      case OcgMessageType.SELECT_OPTION:
        return { type: OcgResponseType.SELECT_OPTION, index: attempt % Math.max(1, prompt.options?.length || 1) };
      case OcgMessageType.SELECT_POSITION: {
        const mask = prompt.positions || 0;
        let pos = OcgPosition.FACEUP_ATTACK;
        for (const cand of [OcgPosition.FACEUP_ATTACK, OcgPosition.FACEDOWN_DEFENSE, OcgPosition.FACEUP_DEFENSE, OcgPosition.FACEDOWN_ATTACK]) {
          if ((mask & cand) !== 0) {
            pos = cand;
            break;
          }
        }
        return { type: OcgResponseType.SELECT_POSITION, position: pos };
      }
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
        const picked = pickValidAnnounceCard(this.runtime, prompt.opcodes, [], attempt);
        return { type: OcgResponseType.ANNOUNCE_CARD, card: picked };
      }
      case OcgMessageType.ANNOUNCE_NUMBER:
        return {
          type: OcgResponseType.ANNOUNCE_NUMBER,
          value: attempt % Math.max(1, prompt.options?.length || 1),
        };
      case OcgMessageType.ROCK_PAPER_SCISSORS:
        return { type: OcgResponseType.ROCK_PAPER_SCISSORS, value: 1 };
      default:
        return null;
    }
  }

  _pumpUntilStop() {
    if (!this.handle || this.winner !== null) return;
    let safety = 0;
    while (safety < 4000) {
      safety++;
      const status = this.lib.duelProcess(this.handle);
      const msgs = this.lib.duelGetMessage(this.handle);
      if (this._sideFlip) {
        for (const m of msgs) remapCoreMessage(m);
      }
      let promptMsg = null;

      const fastReplay = this._searchOnly && this._replaying;
      for (const m of msgs) {
        const res = fastReplay ? this._handleSearchReplayMessage(m) : this._handleMessage(m);
        if (res) promptMsg = res;
      }

      if (status === OcgProcessResult.END || this.winner !== null) {
        this.pendingPrompt = null;
        if (!this._replaying) {
          this._humanActionCheckpoint = null;
          this._syncBoardFromCore();
        }
        return;
      }
      if (status === OcgProcessResult.CONTINUE && !promptMsg) {
        continue;
      }
      if (promptMsg) {
        if (promptMsg.player !== undefined) this._lastPromptPlayer = promptMsg.player;
        if (promptMsg.type === OcgMessageType.RETRY) {
          if (
            this._lastSubmittedPrompt &&
            !this.isHuman(this._lastSubmittedPrompt.player) &&
            (this._cpuRetryCount || 0) < 6
          ) {
            const fallback = this._buildSafeCpuFallback(this._lastSubmittedPrompt, this._cpuRetryCount++);
            if (fallback) {
              console.warn("CPU MSG_RETRY recovery:", this._lastSubmittedPrompt.type, "attempt", this._cpuRetryCount, fallback);
              this._sendResponseToCore(fallback);
              continue;
            }
          }
          this.coreErrors.push({ type: 99, text: "OCGCore returned MSG_RETRY (invalid response rejected)" });
          this.pendingPrompt =
            this._lastSubmittedPrompt && this.isHuman(this._lastSubmittedPrompt.player)
              ? this._lastSubmittedPrompt
              : null;
          if (!this._replaying) this._syncBoardFromCore();
          return;
        }
        if (this._replaying) {
          this._cpuRetryCount = 0;
        this.pendingPrompt = promptMsg;
          return;
        }
        const autoResp = this._shouldAutoPassPrompt(promptMsg);
        if (autoResp) {
          this._sendResponseToCore(autoResp);
          continue;
        }
        if (this.autoResolvePrompts && this.aiDecider && promptMsg.type !== OcgMessageType.SELECT_IDLECMD && promptMsg.type !== OcgMessageType.SELECT_BATTLECMD) {
          // Headless puzzle/test helper can let human choose idle/battle commands while AI handles sub-prompts only if autoResolvePrompts
          const resp = this.aiDecider(this, promptMsg);
          if (resp) {
            this._sendResponseToCore(resp);
            continue;
          }
        }
        if (
          promptMsg.type === OcgMessageType.SELECT_IDLECMD ||
          promptMsg.type === OcgMessageType.SELECT_BATTLECMD ||
          !this.isHuman(promptMsg.player)
        ) {
          this._humanActionCheckpoint = null;
        }
        this._cpuRetryCount = 0;
        this.pendingPrompt = promptMsg;
        this._syncBoardFromCore();
        this.emit("ocgPrompt", { prompt: promptMsg });
        return;
      }
      if (status === OcgProcessResult.WAITING) {
        // Fallback safety
        if (!this._replaying) this._syncBoardFromCore();
        return;
      }
    }
  }

  _uidKey(loc, player, seq) {
    return `${player}:${loc}:${seq}`;
  }

  _getOrAssignUid(player, loc, seq, code) {
    const key = this._uidKey(loc, player, seq);
    const existing = this._uidByLocKey.get(key);
    if (existing && existing.code === code) return existing.uid;
    const uid = allocUid();
    this._uidByLocKey.set(key, { uid, code });
    return uid;
  }

  _syncBoardFromCore() {
    if (!this.handle) return;
    const syncPlayerLoc = (side, loc, flags = PILE_QUERY_FLAGS) => {
      const list = this.lib.duelQueryLocation(this.handle, {
        flags,
        controller: this.toCoreSide(side),
        location: loc,
      });
      if (this._sideFlip && Array.isArray(list)) {
        for (const q of list) if (q) remapCoreQuery(q);
      }
      return list;
    };

    for (const side of [0, 1]) {
      const p = this.players[side];
      const deckQ = syncPlayerLoc(side, OcgLocation.DECK, PILE_QUERY_FLAGS);
      const extraQ = syncPlayerLoc(side, OcgLocation.EXTRA, PILE_QUERY_FLAGS);
      const handQ = syncPlayerLoc(side, OcgLocation.HAND, PILE_QUERY_FLAGS);
      const mzoneQ = syncPlayerLoc(side, OcgLocation.MZONE, FIELD_QUERY_FLAGS);
      const szoneQ = syncPlayerLoc(side, OcgLocation.SZONE, FIELD_QUERY_FLAGS);
      const graveQ = syncPlayerLoc(side, OcgLocation.GRAVE, PILE_QUERY_FLAGS);
      const remQ = syncPlayerLoc(side, OcgLocation.REMOVED, PILE_QUERY_FLAGS);

      p.deck = deckQ.filter(Boolean).map((q) => this.runtime.toWctCard(q.code, q));
      p.fusionDeck = extraQ.filter(Boolean).map((q) => this.runtime.toWctCard(q.code, q));
      p.extraFaceUp = extraQ
        .filter((q) => q && (q.position & OcgPosition.FACEUP) !== 0)
        .map((q) => this.runtime.toWctCard(q.code, q));
      p.hand = handQ.filter(Boolean).map((q) => this.runtime.toWctCard(q.code, q));
      p.graveyard = graveQ.filter(Boolean).map((q) => this.runtime.toWctCard(q.code, q));
      p.banished = remQ.filter(Boolean).map((q) => ({
        ...this.runtime.toWctCard(q.code, q),
        _banishedFaceDown: posIsFaceDown(q.position ?? OcgPosition.FACEUP_ATTACK),
      }));

      const isSearchOnly = Boolean(this._searchOnly);
      p.monsters = [null, null, null, null, null, null, null];
      for (let z = 0; z < 7; z++) {
        const q = mzoneQ[z];
        if (!q || !q.code) continue;
        const pos = q.position ?? OcgPosition.FACEUP_ATTACK;
        const card = this.runtime.toWctCard(q.code, q);
        const uid = isSearchOnly ? null : this._getOrAssignUid(side, OcgLocation.MZONE, z, q.code);
        const overlayCards = (q.overlayCards || []).map((oc) => this.runtime.toWctCard(oc));
        const disabled = Boolean((q.status ?? 0) & 0x4000001);
        p.monsters[z] = {
          uid,
          owner: side,
          zone: z,
          card,
          pos: posToString(pos),
          faceDown: posIsFaceDown(pos),
          disabled,
          liveAtk: q.attack ?? card.atk ?? 0,
          liveDef: card.frameType === "link" ? null : (q.defense ?? card.def ?? 0),
          baseAtk: q.baseAttack ?? card.atk ?? 0,
          baseDef: card.frameType === "link" ? null : (q.baseDefense ?? card.def ?? 0),
          rank: q.rank ?? card.level ?? 0,
          linkRating: q.link?.rating ?? card.linkRating ?? 0,
          linkMarker: q.link?.marker ?? card.linkMarker ?? 0,
          overlayCards,
          counters: sumCounters(q.counters),
          counterMap: isSearchOnly ? null : (q.counters ? { ...q.counters } : null),
          cardHints: isSearchOnly ? null : (this._cardHintsByUid.get(uid) || null),
          targetCards: q.targetCards || [],
        };
      }

      p.backrow = [null, null, null, null, null];
      p.fieldSpell = null;
      for (let z = 0; z < 5; z++) {
        const q = szoneQ[z];
        if (!q || !q.code) continue;
        const pos = q.position ?? OcgPosition.FACEDOWN_DEFENSE;
        const card = this.runtime.toWctCard(q.code, q);
        const uid = isSearchOnly ? null : this._getOrAssignUid(side, OcgLocation.SZONE, z, q.code);
        const disabled = Boolean((q.status ?? 0) & 0x4000001);
        let equippedTo = null;
        if (!isSearchOnly) {
          const linkTarget = q.equipCard || (q.targetCards && q.targetCards.find((t) => t.location === OcgLocation.MZONE)) || null;
          if (linkTarget && linkTarget.location === OcgLocation.MZONE && linkTarget.sequence < 7) {
            const isTrueEquip = Boolean(q.equipCard) || (card.type || "").toLowerCase().includes("equip");
            equippedTo = {
              owner: linkTarget.controller,
              zone: linkTarget.sequence,
              uid: null, // resolved right after both sides monsters are built
              kind: isTrueEquip ? "EQUIP" : "LINK",
            };
          }
        }
        p.backrow[z] = {
          uid,
          owner: side,
          zone: z,
          card,
          faceDown: posIsFaceDown(pos),
          disabled,
          equippedTo,
          lscale: q.leftScale ?? card.lscale ?? 0,
          rscale: q.rightScale ?? card.rscale ?? 0,
          counters: sumCounters(q.counters),
          counterMap: isSearchOnly ? null : (q.counters ? { ...q.counters } : null),
          cardHints: isSearchOnly ? null : (this._cardHintsByUid.get(uid) || null),
        };
      }

      // Field Spell sits at SZONE index 5 (or FZONE)
      const fq = szoneQ[5];
      if (fq && fq.code) {
        const pos = fq.position ?? OcgPosition.FACEUP_ATTACK;
        const card = this.runtime.toWctCard(fq.code, fq);
        const fUid = isSearchOnly ? null : this._getOrAssignUid(side, OcgLocation.FZONE, 0, fq.code);
        const disabled = Boolean((fq.status ?? 0) & 0x4000001);
        p.fieldSpell = {
          uid: fUid,
          owner: side,
          zone: "FIELD",
          card,
          faceDown: posIsFaceDown(pos),
          disabled,
          counters: sumCounters(fq.counters),
          counterMap: isSearchOnly ? null : (fq.counters ? { ...fq.counters } : null),
          cardHints: isSearchOnly ? null : (this._cardHintsByUid.get(fUid) || null),
        };
      }
    }

    if (!this._searchOnly) {
      // Bind equippedTo.uid onto actual live Monster slot UIDs
      for (const side of [0, 1]) {
        for (const eq of this.players[side].backrow) {
          if (eq?.equippedTo) {
            const mon = this.players[eq.equippedTo.owner]?.monsters[eq.equippedTo.zone];
            if (mon) eq.equippedTo.uid = mon.uid;
            else eq.equippedTo = null;
          }
        }
      }
    }
  }

  _battleGuard(kind, side, zone, sourceName, noDamage = false) {
    const label = { protected: "Protected", damageBlocked: "Battle damage prevented", negated: "Attack negated" }[kind];
    const subject = kind === "protected" ? `${this.playerName(side)} Z${zone + 1}` : this.playerName(side);
    this.log(`${subject} — ${label}${sourceName ? " by " + sourceName : ""}${noDamage ? " (no battle damage)" : ""}.`);
    const attack = kind === "negated" && this._pendingAttackState;
    this.emit("battleGuard", { kind, side, zone, sourceName, noDamage,
      source:attack ? {owner:attack.attackerOwner,row:"monsters",zone:attack.attackerZone} : null });
  }

  _recordBattleResult(m) {
    const attack = this._pendingAttackState;
    if (!attack) return;
    const a = m.card;
    const d = m.target?.location === OcgLocation.MZONE ? m.target : null;
    attack.directHitPending = !d && attack.defenderZone === null;
    const defense = d && posToString(d.position) === "DEF";
    // Use final battle values, not printed ATK or the stats at declaration.
    // Effects allowing attacks in DEF can use either stat, so avoid guessing.
    if (posToString(a.position) !== "ATK") return;
    const diff = a.attack - (d ? (defense ? d.defense : d.attack) : 0);
    const victim = diff < 0 ? a : d;
    const side = victim?.controller ?? attack.defenderOwner;
    if (diff !== 0 && (!defense || diff < 0)) {
      attack.expectedDamage = { side, zone: victim?.sequence ?? null };
    }
    const protectedCards = [];
    if (d && diff >= 0 && a.attack > 0 && (!defense || diff > 0) && !d.destroyed) protectedCards.push(d);
    if (d && !defense && diff <= 0 && d.attack > 0 && !a.destroyed) protectedCards.push(a);
    attack.protectedCards = protectedCards;
  }

  _finishBattleResult() {
    const attack = this._pendingAttackState;
    if (!attack?.protectedCards) return;
    const blocked = !attack.damageDealt && attack.expectedDamage;
    const hint = attack.guardHint && this.runtime.cardsMap[attack.guardHint]?.name;
    let combined = false;
    for (const c of attack.protectedCards) {
      const side = c.controller;
      const noDamage = blocked?.side === side;
      const source = this._turnGuards?.[side] || (attack.protectedCards.length === 1 ? hint : "");
      this._battleGuard("protected", side, c.sequence, source || "", noDamage);
      combined ||= noDamage;
    }
    if (blocked && !combined) {
      const source = this._turnGuards?.[blocked.side] || attack.damageGuards?.[blocked.side];
      this._battleGuard("damageBlocked", blocked.side, blocked.zone, source || "");
    }
    attack.protectedCards = null;
  }

  // Minimal replay message handler for search forks (this._searchOnly && this._replaying).
  // Maintains exact turn/phase/chain/lingering-flag/GY-sent/prompt state with zero string formatting,
  // zero UI logs/events, zero telemetry writes, and zero extra WASM queries.
  _handleSearchReplayMessage(m) {
    switch (m.type) {
      case OcgMessageType.NEW_TURN: {
        this.turn = !this._firstTurnSeen ? 1 : this.turn + 1;
        this._firstTurnSeen = true;
        this.turnPlayer = m.player;
        this.arenaInterrupted?.forEach((s) => s.clear());
        this.turnInterrupted?.forEach((s) => s.clear());
        this.lastActivatedCard = null;
        this._turnGuards = [];
        this._turnDamageZeroed = [];
        this._turnDamageHalved = [];
        this._turnEndSelfWipe = [];
        this._turnMaxxC = [];
        this._turnBonusAttacks = [new Map(), new Map()];
        this._lastSummonedZone = [null, null];
        this._turnSentToGyNames = [new Set(), new Set()];
        return null;
      }
      case OcgMessageType.NEW_PHASE: {
        const p = m.phase;
        if (p === OcgPhase.DRAW) this.phase = "DRAW";
        else if (p === OcgPhase.STANDBY) this.phase = "STANDBY";
        else if (p === OcgPhase.MAIN1) this.phase = "MAIN1";
        else if (p === OcgPhase.MAIN2) this.phase = "MAIN2";
        else if (p === OcgPhase.END) this.phase = "END";
        else if (
          p === OcgPhase.BATTLE_START ||
          p === OcgPhase.BATTLE_STEP ||
          p === OcgPhase.DAMAGE ||
          p === OcgPhase.DAMAGE_CAL ||
          p === OcgPhase.BATTLE
        ) {
          this.phase = "BATTLE";
        } else {
          this.phase = "MAIN1";
        }
        return null;
      }
      case OcgMessageType.SPSUMMONING: {
        (this._lastSummonedZone ??= [null, null])[m.controller] = m.sequence;
        return null;
      }
      case OcgMessageType.CHAINING: {
        const card = this.runtime.toWctCard(m.code);
        this.lastActivatedCard = card;
        this._activeChains.push({ chainSize: m.chain_size, card, owner: m.controller, negated: false });
        return null;
      }
      case OcgMessageType.CHAIN_NEGATED:
      case OcgMessageType.CHAIN_DISABLED: {
        for (const entry of this._activeChains) {
          if (entry.chainSize === m.chain_size) {
            entry.negated = true;
            if (entry.card?.name) {
              this.arenaInterrupted?.[entry.owner]?.add(entry.card.name);
              this.turnInterrupted?.[entry.owner]?.add(entry.card.name);
            }
          }
        }
        return null;
      }
      case OcgMessageType.CHAIN_SOLVED: {
        const link = this._activeChains.find((l) => l.chainSize === m.chain_size);
        if (!link || link.negated) return null;
        const name = link.card?.name;
        const lowDesc = String(link.card?.desc || "").toLowerCase();
        if (name === "Waboku" || name === "Hallowed Life Barrier" || name === "Threatening Roar" || /your opponent cannot declare an attack this turn/.test(lowDesc)) {
          (this._turnGuards ??= [])[link.owner] = name;
        }
        if (/your opponent takes no battle damage (?:this turn|for the rest of this turn)/.test(lowDesc) || name === "One Day of Peace") {
          (this._turnDamageZeroed ??= [])[link.owner] = true;
          if (name === "One Day of Peace") this._turnDamageZeroed[1 - link.owner] = true;
        }
        if (/any battle damage your opponent takes[^.]*is halved/.test(lowDesc)) {
          (this._turnDamageHalved ??= [])[link.owner] = true;
        }
        if (name === "Limiter Removal" || /during the end phase of this turn, destroy those monsters/.test(lowDesc)) {
          (this._turnEndSelfWipe ??= [])[link.owner] = true;
        }
        if (name === 'Maxx "C"') {
          (this._turnMaxxC ??= [])[link.owner] = true;
        }
        if (/that (?:link|synchro|xyz|fusion) monster can make a second attack/i.test(lowDesc)) {
          const z = this._lastSummonedZone?.[link.owner];
          if (z !== null && z !== undefined) {
            (this._turnBonusAttacks ??= [new Map(), new Map()])[link.owner]?.set(z, 2);
          }
        }
        return null;
      }
      case OcgMessageType.CHAIN_END: {
        this._activeChains = [];
        this.lastActivatedCard = null;
        return null;
      }
      case OcgMessageType.MOVE: {
        if (m.to?.location === OcgLocation.GRAVE) {
          const card = this.runtime.toWctCard(m.card);
          if (card?.name) {
            (this._turnSentToGyNames ??= [new Set(), new Set()])[m.to.controller]?.add(card.name);
          }
        }
        return null;
      }
      case OcgMessageType.SHUFFLE_DECK: {
        this._searchSelectedFromDeck = false;
        return null;
      }
      case OcgMessageType.FIELD_DISABLED: {
        this.disabledZones = parseDisabledFieldMask(m.field_mask);
        return null;
      }
      case OcgMessageType.HINT: {
        if (m.hint_type === OcgHintType.SELECTMSG) {
          this.lastSelectMsgCode = Number(m.hint);
        }
        return null;
      }
      case OcgMessageType.WIN: {
        if (this.winner === null) this.winner = m.player;
        return null;
      }
      case OcgMessageType.SELECT_IDLECMD:
      case OcgMessageType.SELECT_BATTLECMD:
      case OcgMessageType.RETRY:
      case OcgMessageType.SELECT_CHAIN:
      case OcgMessageType.SELECT_CARD:
      case OcgMessageType.SELECT_TRIBUTE:
      case OcgMessageType.SELECT_SUM:
      case OcgMessageType.SELECT_UNSELECT_CARD:
      case OcgMessageType.SELECT_EFFECTYN:
      case OcgMessageType.SELECT_YESNO:
      case OcgMessageType.SELECT_OPTION:
      case OcgMessageType.SELECT_POSITION:
      case OcgMessageType.SELECT_PLACE:
      case OcgMessageType.SELECT_DISFIELD:
      case OcgMessageType.SELECT_COUNTER:
      case OcgMessageType.SORT_CARD:
      case OcgMessageType.SORT_CHAIN:
      case OcgMessageType.ANNOUNCE_RACE:
      case OcgMessageType.ANNOUNCE_ATTRIB:
      case OcgMessageType.ANNOUNCE_CARD:
      case OcgMessageType.ANNOUNCE_NUMBER:
      case OcgMessageType.ROCK_PAPER_SCISSORS:
        return m;
      default:
        return null;
    }
  }

  _handleMessage(m) {
    switch (m.type) {
      case OcgMessageType.NEW_TURN: {
        this.turn = !this._firstTurnSeen ? 1 : this.turn + 1;
        this._firstTurnSeen = true;
        this.turnPlayer = m.player;
        this.arenaInterrupted?.forEach(names => names.clear());
        this.turnInterrupted?.forEach(names => names.clear());
        this.lastActivatedCard = null;
        this.activeAttack = null;
        this._turnGuards = [];
        this._turnDamageZeroed = [];
        this._turnDamageHalved = [];
        this._turnEndSelfWipe = [];
        this._turnMaxxC = [];
        this._turnBonusAttacks = [new Map(), new Map()];
        this._lastSummonedZone = [null, null];
        this._turnSentToGyNames = [new Set(), new Set()];
        this._pendingAttackState = null;
        this.emit("turn", { turn: this.turn, turnPlayer: this.turnPlayer });
        return null;
      }
      case OcgMessageType.NEW_PHASE: {
        this._tributeSources = [];
        this.activeAttack = null;
        const map = {
          [OcgPhase.DRAW]: "DRAW",
          [OcgPhase.STANDBY]: "STANDBY",
          [OcgPhase.MAIN1]: "MAIN1",
          [OcgPhase.BATTLE_START]: "BATTLE",
          [OcgPhase.BATTLE_STEP]: "BATTLE",
          [OcgPhase.DAMAGE]: "BATTLE",
          [OcgPhase.DAMAGE_CAL]: "BATTLE",
          [OcgPhase.BATTLE]: "BATTLE",
          [OcgPhase.MAIN2]: "MAIN2",
          [OcgPhase.END]: "END",
        };
        const nextPhase = map[m.phase] || "MAIN1";
        if (nextPhase !== "BATTLE") this._pendingAttackState = null;
        if (nextPhase !== this.phase || m.phase === OcgPhase.MAIN1 || m.phase === OcgPhase.BATTLE_START) {
          this.phase = nextPhase;
          this.emit("phase", { phase: this.phase, turn: this.turn, turnPlayer: this.turnPlayer });
        }
        return null;
      }
      case OcgMessageType.DRAW: {
        if (this._replaying) return null;
        const cards = (m.drawn || []).map((d) => this.runtime.toWctCard(d.code));
        if (this.turn > 0 && this._humanActionCheckpoint) {
          this._humanActionCheckpoint = null;
        }
        this.log(`${this.playerName(m.player)} drew ${cards.length} card(s).`);
        this.emit("draw", { side: m.player, count: cards.length, cards });
        return null;
      }
      case OcgMessageType.SUMMONING:
      case OcgMessageType.SPSUMMONING: {
        if (m.type === OcgMessageType.SPSUMMONING) {
          (this._lastSummonedZone ??= [null, null])[m.controller] = m.sequence;
        }
        if (this._replaying) return null;
        const isSpecial = m.type === OcgMessageType.SPSUMMONING;
        const card = this.runtime.toWctCard(m.code);
        const ft = (card.frameType || "").toLowerCase();
        const isFusion = ft === "fusion";
        const isSynchro = ft === "synchro";
        const isXyz = ft === "xyz";
        const isLink = ft === "link";
        const isPendulum = Boolean(card.isPendulum || ft === "pendulum");
        const tributeSources = isSpecial ? [] : this._tributeSources.splice(0);
        let summonType = isSpecial ? "SPECIAL" : tributeSources.length ? "TRIBUTE" : "NORMAL";
        if (isSpecial) {
          if (isLink) summonType = "LINK";
          else if (isXyz) summonType = "XYZ";
          else if (isSynchro) summonType = "SYNCHRO";
          else if (isFusion) summonType = "FUSION";
          else if (ft === "ritual") summonType = "RITUAL";
          else if (isPendulum) summonType = "PENDULUM";
        }
        const isSetSummon = posIsFaceDown(m.position);
        recordPublicAction(
          this.opponentMemory[m.controller],
          isSetSummon ? { kind: "SET_MONSTER" } : { kind: isSpecial ? "SPSUMMON" : "SUMMON", card }
        );
        if (m.controller === 1 && isSetSummon) {
          this.log(`${this.playerName(m.controller)} ${isSpecial ? "Special Summoned a face-down monster" : "Set a monster"}!`);
        } else {
          this.log(`${this.playerName(m.controller)} ${isSpecial ? `${summonType} Summoned` : "Normal Summoned"} ${card.name}!`);
        }
        this.emit("summon", {
          owner: m.controller,
          zone: m.sequence,
          card,
          isSet: isSetSummon,
          isSpecial,
          isFusion,
          summonType,
          tributeSources,
        });
        return null;
      }
      case OcgMessageType.FLIPSUMMONING: {
        if (this._replaying) return null;
        const card = this.runtime.toWctCard(m.code);
        recordPublicAction(this.opponentMemory[m.controller], { kind: "FLIP", card });
        this.log(`${this.playerName(m.controller)} Flip Summoned ${card.name}!`);
        this.emit("flip", { owner: m.controller, zone: m.sequence, card, reason: "FLIP_SUMMON" });
        return null;
      }
      case OcgMessageType.SET: {
        if (this._replaying) return null;
        const card = this.runtime.toWctCard(m.code);
        recordPublicAction(this.opponentMemory[m.controller], {
          kind: m.location === OcgLocation.MZONE ? "SET_MONSTER" : "SET_ST",
        });
        this.log(`${this.playerName(m.controller)} Set a card.`);
        if (m.location === OcgLocation.MZONE) {
          this.emit("summon", { owner: m.controller, zone: m.sequence, card, isSet: true, summonType: "SET", tributeSources: this._tributeSources.splice(0) });
        } else {
          const z = m.location === OcgLocation.FZONE || m.sequence === 5 ? "FIELD" : m.sequence;
          this.emit("set", { owner: m.controller, zone: z, card });
        }
        return null;
      }
      case OcgMessageType.POS_CHANGE: {
        if (this._searchOnly && !this._replaying && this._searchSide !== undefined && m.controller !== this._searchSide) {
          const wasDown = posIsFaceDown(m.prev_position);
          const isDown = posIsFaceDown(m.position);
          if (wasDown && !isDown && this._hiddenOppZones?.has(`M:${m.sequence}`)) {
            this.emit("hiddenInfoTouched", { kind: "flipOppFaceDown", sequence: m.sequence });
          }
        }
        if (this._replaying) return null;
        const card = this.runtime.toWctCard(m.code);
        const wasDown = posIsFaceDown(m.prev_position);
        const isDown = posIsFaceDown(m.position);
        if (m.location === OcgLocation.MZONE) {
          if (wasDown && !isDown) {
            recordPublicAction(this.opponentMemory[m.controller], { kind: "FLIP", card });
            this.log(`${card.name} flipped face-up!`);
            this.emit("flip", { owner: m.controller, zone: m.sequence, card, reason: "POS_FLIP" });
          } else if (!wasDown && isDown) {
            this.log(`${card.name} was flipped face-down!`);
            this.emit("flipDown", { owner: m.controller, zone: m.sequence, card });
          } else {
            this.log(`${card.name} changed battle position to ${posToString(m.position)}.`);
            this.emit("position", { owner: m.controller, zone: m.sequence, card });
          }
        }
        return null;
      }
      case OcgMessageType.SPSUMMONING: {
        (this._lastSummonedZone ??= [null, null])[m.controller] = m.sequence;
        return null;
      }
      case OcgMessageType.CHAINING: {
        const card = this.runtime.toWctCard(m.code);
        this.lastActivatedCard = card;
        const fromSet = posIsFaceDown(m.position) && m.location === OcgLocation.SZONE;
        if (this._searchOnly && !this._replaying && this._searchSide !== undefined && m.controller !== this._searchSide) {
          const fromHiddenZone =
            m.location === OcgLocation.HAND ||
            m.location === OcgLocation.DECK ||
            posIsFaceDown(m.position) ||
            (m.location === OcgLocation.MZONE && this._hiddenOppZones?.has(`M:${m.sequence}`)) ||
            (m.location === OcgLocation.SZONE && this._hiddenOppZones?.has(`S:${m.sequence}`));
          if (fromHiddenZone) {
            this.emit("hiddenInfoTouched", { kind: "oppHiddenTrigger", location: m.location });
          }
        }
        const zone = m.location === OcgLocation.FZONE || (m.location === OcgLocation.SZONE && m.sequence === 5) ? "FIELD" : m.sequence;
        recordPublicAction(this.opponentMemory[m.controller], {
          kind: "ACTIVATE",
          card,
          fromHand: m.location === OcgLocation.HAND,
          isOwnTurn: this.turnPlayer === m.controller,
          phase: this.phase,
        });
        this.log(`CL${m.chain_size}: ${this.playerName(m.controller)} activated ${card.name}!`);
        const source = fieldSource(m);
        this.emit("activate", { owner: m.controller, card, source, zone: m.location === OcgLocation.SZONE || m.location === OcgLocation.FZONE ? zone : undefined, fromSet });
        this._activeChains.push({ chainSize: m.chain_size, source, card, owner: m.controller, negated: false });
        return null;
      }
      case OcgMessageType.CHAIN_SOLVING: {
        this._resolvingSize = m.chain_size;
        if (!this._chainResolveStarted && this._activeChains.length >= 2) {
          this._chainResolveStarted = true;
          const links = this._activeChains.map((entry) => ({ ...entry }));
          this._emittedChainLinks = links;
          this.emit("chainLink", {
            links,
            link1Card: links[0]?.card || null,
            link1Owner: links[0]?.owner ?? 0,
            link2Card: links[1]?.card || null,
            link2Owner: links[1]?.owner ?? 1,
            isCounterNegate: Boolean(links[0]?.negated),
          });
        }
        return null;
      }
      case OcgMessageType.CHAIN_NEGATED:
      case OcgMessageType.CHAIN_DISABLED: {
        for (const entry of this._activeChains) {
          if (entry.chainSize === m.chain_size) {
            entry.negated = true;
            if (entry.card?.name) {
              this.arenaInterrupted?.[entry.owner]?.add(entry.card.name);
              this.turnInterrupted?.[entry.owner]?.add(entry.card.name);
            }
          }
        }
        if (this._emittedChainLinks) {
          for (const entry of this._emittedChainLinks) {
            if (entry.chainSize === m.chain_size) entry.negated = true;
          }
        }
        this.log(`Chain Link ${m.chain_size} ${m.type === OcgMessageType.CHAIN_DISABLED ? "effect" : "activation"} was negated!`);
        const link = this._activeChains.find(l => l.chainSize === m.chain_size);
        if (!link?.negateShown) {
          if (link) link.negateShown = true;
          this.emit("chainNegated", { chainSize:m.chain_size, source:link?.source,
            card:link?.card, owner:link?.owner });
        }
        return null;
      }
      case OcgMessageType.CHAIN_SOLVED: {
        const link = this._activeChains.find(l => l.chainSize === m.chain_size);
        if (!link || link.negated) return null;
        const name = link.card?.name;
        const lowDesc = String(link.card?.desc || "").toLowerCase();
        // Only attribute lingering turn effects to a resolved chain link.
        if (name === "Waboku" || name === "Hallowed Life Barrier") {
          (this._turnGuards ??= [])[link.owner] = name;
        }
        if (name === "Threatening Roar" || /your opponent cannot declare an attack this turn/.test(lowDesc)) {
          (this._turnGuards ??= [])[link.owner] = name;
        }
        if (/your opponent takes no battle damage (?:this turn|for the rest of this turn)/.test(lowDesc) || name === "One Day of Peace") {
          (this._turnDamageZeroed ??= [])[link.owner] = true;
          if (name === "One Day of Peace") this._turnDamageZeroed[1 - link.owner] = true;
        }
        if (/any battle damage your opponent takes[^.]*is halved/.test(lowDesc)) {
          (this._turnDamageHalved ??= [])[link.owner] = true;
        }
        if (name === "Limiter Removal" || /during the end phase of this turn, destroy those monsters/.test(lowDesc)) {
          (this._turnEndSelfWipe ??= [])[link.owner] = true;
        }
        if (name === 'Maxx "C"') {
          (this._turnMaxxC ??= [])[link.owner] = true;
        }
        if (/that (?:link|synchro|xyz|fusion) monster can make a second attack/i.test(lowDesc)) {
          const z = this._lastSummonedZone?.[link.owner];
          if (z !== null && z !== undefined) {
            (this._turnBonusAttacks ??= [new Map(), new Map()])[link.owner]?.set(z, 2);
          }
        }
        const attack = this._pendingAttackState;
        if (attack && this.activeAttack) {
          if (name === "Kuriboh" || name === "Defense Draw") {
            (attack.damageGuards ??= [])[link.owner] = name;
          }
          if (/negate (?:that|the|its|your opponent's) attack\b/i.test(link.card?.desc || "")) {
            attack.negator ??= name;
          }
        }
        return null;
      }
      case OcgMessageType.CHAIN_END: {
        this._resolvingSize = null;
        this._activeChains = [];
        this._chainResolveStarted = false;
        this._emittedChainLinks = null;
        this.lastActivatedCard = null;
        return null;
      }
      case OcgMessageType.EQUIP: {
        const eqCard = this._findCardAtLoc(m.card.controller, m.card.location, m.card.sequence);
        const tgtCard = this._findCardAtLoc(m.target.controller, m.target.location, m.target.sequence);
        if (m.card.location === OcgLocation.SZONE && m.target.location === OcgLocation.MZONE) {
          this.emit("equip", {
            equipOwner: m.card.controller,
            equipZone: m.card.sequence,
            equipCard: eqCard,
            targetOwner: m.target.controller,
            targetZone: m.target.sequence,
            targetCard: tgtCard,
          });
        }
        return null;
      }
      case OcgMessageType.MOVE: {
        const card = this.runtime.toWctCard(m.card);
        if (m.to.location === OcgLocation.GRAVE && card?.name) {
          (this._turnSentToGyNames ??= [new Set(), new Set()])[m.to.controller]?.add(card.name);
        }
        if (this._searchOnly && !this._replaying && this._searchSide !== undefined) {
          if (m.from.controller !== this._searchSide) {
            if (m.from.location === OcgLocation.MZONE) this._hiddenOppZones?.delete(`M:${m.from.sequence}`);
            if (m.from.location === OcgLocation.SZONE) this._hiddenOppZones?.delete(`S:${m.from.sequence}`);
            const fromOppHidden =
              m.from.location === OcgLocation.HAND ||
              m.from.location === OcgLocation.DECK ||
              posIsFaceDown(m.from.position);
            if (fromOppHidden && (m.to.location === OcgLocation.GRAVE || m.to.location === OcgLocation.REMOVED || m.to.location === OcgLocation.MZONE)) {
              this.emit("hiddenOppMoved", { to: m.to.location, controller: m.to.controller });
            }
          } else if (
            m.from.location === OcgLocation.DECK &&
            (m.to.location === OcgLocation.GRAVE || (m.to.location === OcgLocation.REMOVED && posIsFaceDown(m.to.position))) &&
            !this._searchSelectedFromDeck
          ) {
            // Untargeted top-deck mill / face-down banish (e.g. Card Trooper, Pot of Desires, post-shuffle Tuning mill):
            // depends on unknown deck order, so flag it like a random draw!
            this.emit("deckOrderMill", { side: m.from.controller, to: m.to.location });
          }
          this._searchSelectedFromDeck = false;
        }
        const fromKey = this._uidKey(m.from.location, m.from.controller, m.from.sequence);
        const toKey = this._uidKey(m.to.location, m.to.controller, m.to.sequence);
        const prevEntry = this._uidByLocKey.get(fromKey);
        if (prevEntry) {
          this._uidByLocKey.delete(fromKey);
          if (m.to.location === OcgLocation.MZONE || m.to.location === OcgLocation.SZONE) {
            this._uidByLocKey.set(toKey, { uid: prevEntry.uid, code: m.card });
          }
        }

        const REASON_DESTROY = 0x1;
        const REASON_RELEASE = 0x2;
        const REASON_MATERIAL = 0x8;
        const REASON_SUMMON = 0x10;
        const REASON_DISCARD = 0x4000;
        const fromOnField = (m.from.location & (OcgLocation.MZONE | OcgLocation.SZONE | OcgLocation.FZONE)) !== 0;

        // A Normal Summon can release monsters on either side. Its destination
        // arrives in SUMMONING / SET, sometimes after unrelated equip moves.
        if (m.from.location === OcgLocation.MZONE && (m.reason & REASON_RELEASE) && (m.reason & REASON_SUMMON)) {
          if (!this._replaying && !this._searchOnly) {
            this._tributeSources.push({ owner: m.from.controller, zone: m.from.sequence });
          }
          return null;
        }

        // Control change on Monster Zone
        if (
          m.from.location === OcgLocation.MZONE &&
          m.to.location === OcgLocation.MZONE &&
          m.from.controller !== m.to.controller
        ) {
          this.log(`${this.playerName(m.to.controller)} took control of ${card.name}!`);
          this.emit("controlChange", {
            card,
            fromOwner: m.from.controller,
            fromZone: m.from.sequence,
            toOwner: m.to.controller,
            toZone: m.to.sequence,
            pos: posToString(m.to.position),
            faceDown: posIsFaceDown(m.to.position),
          });
        } else if (m.from.location === OcgLocation.HAND && m.to.location === OcgLocation.GRAVE && (m.reason & REASON_DISCARD) !== 0) {
          this.log(`${this.playerName(m.from.controller)} discarded ${card.name}.`);
          this.emit("discard", { side: m.from.controller, from: m.from, to: m.to, card, sourceName: "Effect", random: false });
        } else if (m.from.location === OcgLocation.DECK && m.to.location === OcgLocation.HAND) {
          this.log(`${this.playerName(m.to.controller)} added ${m.to.controller === 0 ? card.name : "a card"} from Deck to Hand.`);
          this.emit("deckSearch", { owner: m.to.controller, card, mode: "TO_HAND", sourceName: "Effect" });
        } else if (fromOnField && m.to.location === OcgLocation.REMOVED) {
          const row = m.from.location === OcgLocation.MZONE ? "monsters" : (m.from.location === OcgLocation.FZONE || m.from.sequence === 5 ? "field" : "backrow");
          const z = row === "field" ? "FIELD" : m.from.sequence;
          const toFaceDown = posIsFaceDown(m.to.position);
          if (m.from.controller === 1 && (toFaceDown || posIsFaceDown(m.from.position))) {
            this.log("A face-down card was banished!");
          } else {
            this.log(`${card.name} was banished!`);
          }
          this.emit("banish", {
            owner: m.from.controller,
            row,
            zone: z,
            card,
            artId: card.artId ?? card.id ?? 0,
            wasFaceDown: posIsFaceDown(m.from.position),
            toFaceDown,
            pos: posToString(m.from.position),
          });
        } else if (fromOnField && (m.reason & REASON_DESTROY) !== 0 && m.to.location === OcgLocation.GRAVE) {
          const row = m.from.location === OcgLocation.MZONE ? "monsters" : (m.from.location === OcgLocation.FZONE || m.from.sequence === 5 ? "field" : "backrow");
          const z = row === "field" ? "FIELD" : m.from.sequence;
          this.log(`${card.name} was destroyed!`);
          this.emit("destroy", {
            owner: m.from.controller,
            row,
            zone: z,
            card,
            artId: card.artId ?? card.id ?? 0,
            wasFaceDown: posIsFaceDown(m.from.position),
            pos: posToString(m.from.position),
          });
        } else if (
          m.from.location === OcgLocation.MZONE &&
          m.to.location !== OcgLocation.MZONE &&
          m.to.location !== OcgLocation.DECK && m.to.location !== OcgLocation.EXTRA &&
          (m.reason & (REASON_RELEASE | REASON_MATERIAL)) !== 0
        ) {
          this.emit("tribute", {
            owner: m.from.controller,
            zone: m.from.sequence,
            card,
            reason: (m.reason & REASON_RELEASE) !== 0 ? "TRIBUTE" : "MATERIAL",
            wasFaceDown: posIsFaceDown(m.from.position),
            pos: posToString(m.from.position),
          });
        } else if (
          m.from.location && m.from.location !== m.to.location &&
          [OcgLocation.GRAVE, OcgLocation.REMOVED, OcgLocation.DECK, OcgLocation.EXTRA, OcgLocation.HAND].includes(m.to.location)
        ) {
          // Existing destruction, tribute, search and banish beats take precedence.
          this.emit("cardTransfer", { from: m.from, to: m.to, card });
        }
        return null;
      }
      case OcgMessageType.SWAP: {
        const c1 = this.runtime.toWctCard(m.card1.code);
        const c2 = this.runtime.toWctCard(m.card2.code);
        this.log(`Swapped ${c1.name} and ${c2.name}!`);
        if (m.card1.location === OcgLocation.MZONE && m.card2.location === OcgLocation.MZONE) {
          this.emit("controlChange", {
            card: c1,
            fromOwner: m.card1.controller,
            fromZone: m.card1.sequence,
            toOwner: m.card2.controller,
            toZone: m.card2.sequence,
            pos: posToString(m.card2.position),
            faceDown: posIsFaceDown(m.card2.position),
            sourceName: "Control Swap",
          });
          this.emit("controlChange", {
            card: c2,
            fromOwner: m.card2.controller,
            fromZone: m.card2.sequence,
            toOwner: m.card1.controller,
            toZone: m.card1.sequence,
            pos: posToString(m.card1.position),
            faceDown: posIsFaceDown(m.card1.position),
            sourceName: "Control Swap",
          });
        }
        return null;
      }
      case OcgMessageType.ATTACK: {
        const aCard = this._findCardAtLoc(m.card.controller, m.card.location, m.card.sequence);
        const dZone = m.target ? m.target.sequence : null;
        const dOwner = 1 - m.card.controller;
        const dSlot = dZone !== null ? this.players[dOwner]?.monsters[dZone] : null;
        const dCard = dZone !== null ? (dSlot?.card || this._findCardAtLoc(dOwner, OcgLocation.MZONE, dZone)) : null;
        const aAtk = this.getStat(m.card.controller, m.card.sequence, "atk");
        const oppLp = this.players[dOwner].lp;
        const isDirect = dZone === null;
        const isLethal = isDirect && aAtk >= oppLp;
        this._pendingAttackState = { attackerOwner: m.card.controller, attackerZone: m.card.sequence, defenderOwner: dOwner, defenderZone: dZone, card: aCard };
        this.activeAttack = {
          attackerOwner: m.card.controller,
          attackerZone: m.card.sequence,
          attackerCard: aCard,
          attackerAtk: aAtk,
          defenderOwner: dOwner,
          defenderZone: dZone,
          defenderCard: dCard,
          defenderFaceDown: Boolean(dSlot?.faceDown),
          isDirect,
        };
        this.log(`${aCard?.name || "Monster"} attacks ${isDirect ? `${this.playerName(dOwner)} directly` : `Monster Z${dZone + 1}`}!`);
        this.emit("attack", {
          attackerOwner: m.card.controller,
          attackerZone: m.card.sequence,
          defenderOwner: dOwner,
          defenderZone: dZone,
          isDirect,
          isLethal,
          attackerCard: aCard,
        });
        return null;
      }
      case OcgMessageType.BATTLE: {
        this._recordBattleResult(m);
        if (this.activeAttack) {
          this.emit("attackImpact", { ...this.activeAttack });
          // The target is no longer awaiting an attack response. Damage and
          // final-blow events still have their own _pendingAttackState.
          this.activeAttack = null;
        }
        return null;
      }
      case OcgMessageType.ATTACK_DISABLED: {
        const attack = this._pendingAttackState;
        if (attack) this._battleGuard("negated", attack.defenderOwner, attack.defenderZone, attack.negator || "");
        else this.log("The attack was negated / stopped!");
        this._pendingAttackState = null;
        this.activeAttack = null;
        return null;
      }
      case OcgMessageType.DAMAGE_STEP_END: {
        this._finishBattleResult();
        this._pendingAttackState = null;
        this.activeAttack = null;
        return null;
      }
      case OcgMessageType.DAMAGE: {
        if (this._pendingAttackState?.protectedCards && m.amount > 0) this._pendingAttackState.damageDealt = true;
        const prevLp = this.players[m.player].lp;
        const nextLp = Math.max(0, prevLp - m.amount);
        this.players[m.player].lp = nextLp;
        this.log(`${this.playerName(m.player)} took ${m.amount} damage! LP: ${nextLp}`);
        if (nextLp <= 0 && prevLp > 0 && this._pendingAttackState) {
          this.emit("finalBlowImpact", {
            attackerOwner: this._pendingAttackState.attackerOwner,
            targetSide: m.player,
            attackerCard: this._pendingAttackState.card,
            amount: m.amount,
          });
        }
        const attack = this._pendingAttackState;
        const isDirectHit = Boolean(attack?.directHitPending && attack.defenderOwner === m.player && m.amount > 0);
        if (attack) attack.directHitPending = false;
        this.emit("damage", { side: m.player, amount: m.amount, lp: nextLp, isDirectHit });
        return null;
      }
      case OcgMessageType.PAY_LPCOST: {
        const nextLp = Math.max(0, this.players[m.player].lp - m.amount);
        this.players[m.player].lp = nextLp;
        this.log(`${this.playerName(m.player)} paid ${m.amount} LP. LP: ${nextLp}`);
        this.emit("damage", { side: m.player, amount: m.amount, lp: nextLp, isCost: true });
        return null;
      }
      case OcgMessageType.RECOVER: {
        const nextLp = this.players[m.player].lp + m.amount;
        this.players[m.player].lp = nextLp;
        this.log(`${this.playerName(m.player)} gained ${m.amount} LP. LP: ${nextLp}`);
        this.emit("heal", { side: m.player, amount: m.amount, lp: nextLp });
        return null;
      }
      case OcgMessageType.LPUPDATE: {
        const previous = this.players[m.player].lp;
        this.players[m.player].lp = m.lp;
        if (previous !== m.lp) this.emit("lpUpdate", { side: m.player, lp: m.lp });
        return null;
      }
      case OcgMessageType.CONFIRM_CARDS:
      case OcgMessageType.CONFIRM_DECKTOP: {
        const list = (m.cards || []).filter((c) => c && c.code);
        if (!list.length) return null;
        const isDeckTop = m.type === OcgMessageType.CONFIRM_DECKTOP;
        // Only show card faces the player side is allowed to see (including Pharaoh Atem TAG & AI Arena side 0).
        const playerSideViewer = (side) => this.isHuman(side) || (this.atemActive && this.humanSide === side) || (this.spectateSide0 && side === 0);
        const humanMaySee = playerSideViewer(m.player) || list.every((c) => playerSideViewer(c.controller));
        const cards = list.map((c) => ({
          card: this.runtime.toWctCard(c.code),
          controller: c.controller,
          location: c.location,
          sequence: c.sequence,
        }));
        if (humanMaySee) {
          this.log(`Revealed ${cards.map((c) => c.card.name).join(", ")}.`);
        } else {
          this.log(`${this.playerName(m.player)} looked at ${cards.length} card(s).`);
        }
        this.emit("revealCards", {
          viewer: m.player,
          cards,
          hidden: !humanMaySee,
          isDeckTop,
          sourceName: this.lastActivatedCard?.name || "",
        });
        // Monster / Spell-Trap zone reveals still get the 3D flip pop
        if (humanMaySee) {
          for (const c of cards) {
            if (c.location === OcgLocation.MZONE || c.location === OcgLocation.SZONE) {
              const row = c.location === OcgLocation.MZONE ? "monsters" : (c.sequence === 5 ? "field" : "backrow");
              this.emit("reveal", { owner: c.controller, row, zone: row === "field" ? "FIELD" : c.sequence, card: c.card, sourceName: "Confirm", silent: true });
            }
          }
        }
        return null;
      }
      case OcgMessageType.TOSS_COIN: {
        const results = (m.results || []).map(Boolean);
        this.log(`${this.playerName(m.player)} tossed a coin: ${results.map((r) => (r ? "Heads" : "Tails")).join(", ")}.`);
        this.emit("coinToss", { player: m.player, results, sourceName: this.lastActivatedCard?.name || "" });
        return null;
      }
      case OcgMessageType.TOSS_DICE: {
        const results = (m.results || []).map((r) => Number(r));
        this.log(`${this.playerName(m.player)} rolled a die: ${results.join(", ")}.`);
        this.emit("diceRoll", { player: m.player, results, sourceName: this.lastActivatedCard?.name || "" });
        return null;
      }
      case OcgMessageType.HAND_RES: {
        const results = (m.results || []).map((r) => Number(r));
        this.emit("rpsResult", { results });
        return null;
      }
      case OcgMessageType.ADD_COUNTER:
      case OcgMessageType.REMOVE_COUNTER: {
        const isAdd = m.type === OcgMessageType.ADD_COUNTER;
        const card = this._findCardAtLoc(m.controller, m.location, m.sequence);
        const row = m.location === OcgLocation.MZONE
          ? "monsters"
          : (m.location === OcgLocation.FZONE || (m.location === OcgLocation.SZONE && m.sequence === 5) ? "field" : "backrow");
        const info = getCounterInfo(m.counter_type, this.runtime.ocgStrings);
        this.log(`${card?.name || "Card"} ${isAdd ? "gained" : "lost"} ${m.count} ${info.name}${m.count > 1 ? "s" : ""}.`);
        this.emit("counterChange", {
          owner: m.controller,
          row,
          zone: row === "field" ? "FIELD" : m.sequence,
          card,
          counterType: m.counter_type,
          counterInfo: info,
          count: m.count,
          delta: isAdd ? m.count : -m.count,
        });
        return null;
      }
      case OcgMessageType.SHUFFLE_DECK:
      case OcgMessageType.SHUFFLE_HAND:
      case OcgMessageType.SHUFFLE_EXTRA:
      case OcgMessageType.SHUFFLE_SET_CARD: {
        if (m.type === OcgMessageType.SHUFFLE_DECK) {
          this._searchSelectedFromDeck = false;
        }
        const where = m.type === OcgMessageType.SHUFFLE_DECK
          ? "DECK"
          : m.type === OcgMessageType.SHUFFLE_HAND
            ? "HAND"
            : m.type === OcgMessageType.SHUFFLE_EXTRA ? "EXTRA" : "SET";
        const player = m.player ?? (m.cards?.[0]?.from?.controller ?? 0);
        this.emit("shuffle", { player, where });
        return null;
      }
      case OcgMessageType.FIELD_DISABLED: {
        this.disabledZones = parseDisabledFieldMask(m.field_mask);
        this.emit("fieldDisabled", { zones: this.disabledZones });
        return null;
      }
      case OcgMessageType.BECOME_TARGET: {
        const targets = (m.cards || []).map(fieldSource).filter(Boolean);
        const link = this._activeChains.find(l => l.chainSize === this._resolvingSize)
          ?? this._activeChains.at(-1);
        if (targets.length) this.emit("becomeTarget", { targets, source:link?.source,
          sourceName:link?.card?.name || "" });
        return null;
      }
      case OcgMessageType.RANDOM_SELECTED: {
        this.emit("randomSelected", { player: m.player, count: (m.cards || []).length, sourceName: this.lastActivatedCard?.name || "" });
        return null;
      }
      case OcgMessageType.CARD_HINT: {
        const loc = m.location === OcgLocation.SZONE && m.sequence === 5 ? OcgLocation.FZONE : m.location;
        const seq = loc === OcgLocation.FZONE ? 0 : m.sequence;
        const entry = this._uidByLocKey.get(this._uidKey(loc, m.controller, seq));
        if (!entry) return null;
        const hints = { ...(this._cardHintsByUid.get(entry.uid) || {}) };
        const val = m.description;
        switch (m.card_hint) {
          case 1: hints.turn = Number(val); break;
          case 2: hints.declaredCard = Number(val) ? this.runtime.toWctCard(Number(val)) : null; break;
          case 3: hints.declaredRace = raceNamesFromBits(val); break;
          case 4: hints.declaredAttr = attrNamesFromBits(val); break;
          case 5: hints.declaredNumber = Number(val); break;
          default: break;
        }
        this._cardHintsByUid.set(entry.uid, hints);
        return null;
      }
      case OcgMessageType.HINT: {
        // Core sends HINT_CARD for destruction protection during calculation.
        // Event 43 closes calculation, before after-damage triggers and moves.
        const attack = this._pendingAttackState;
        if (attack && m.hint_type === OcgHintType.EVENT) {
          attack.calculating = Number(m.hint) === 42;
          if (Number(m.hint) === 43) this._finishBattleResult();
        }
        if (attack?.calculating && m.hint_type === OcgHintType.CARD) attack.guardHint = Number(m.hint);
        if (m.hint_type === OcgHintType.SELECTMSG) {
          this.lastSelectMsgCode = Number(m.hint);
          this.lastHintMsg = this.runtime.resolveDesc(m.hint, this.lastActivatedCard?.name || "");
        } else if (m.hint_type === OcgHintType.EVENT) {
          const msg = this.runtime.ocgStrings?.system?.[String(Number(m.hint))] || (m.hint >= 10000n ? this.runtime.resolveDesc(m.hint) : "");
          if (msg) this.log(msg);
        } else if (m.hint_type >= 4 && m.hint_type <= 9 && m.hint_type !== 5) {
          // HINT_OPSELECTED(4) / RACE(6) / ATTRIB(7) / CODE(8) / NUMBER(9): something was chosen or declared.
          // Only surface choices made by a non-human player (the human already knows what they picked).
          const decider = this._lastPromptPlayer;
          if (decider === null || decider === undefined || this.isHuman(decider)) return null;
          let kind = "";
          let text = "";
          let card = null;
          if (m.hint_type === 4) {
            kind = "OPTION";
            text = this.runtime.resolveDesc(m.hint, this.lastActivatedCard?.name || "") || "";
          } else if (m.hint_type === 6) {
            kind = "TYPE";
            text = raceNamesFromBits(m.hint).join(" / ");
          } else if (m.hint_type === 7) {
            kind = "ATTRIBUTE";
            text = attrNamesFromBits(m.hint).join(" / ");
          } else if (m.hint_type === 8) {
            kind = "CARD";
            card = Number(m.hint) ? this.runtime.toWctCard(Number(m.hint)) : null;
            text = card?.name || "";
          } else if (m.hint_type === 9) {
            kind = "NUMBER";
            text = String(Number(m.hint));
          }
          if (text) {
            this.log(`${this.playerName(decider)} declared ${text}.`);
            this.emit("declare", { player: decider, kind, text, card, sourceName: this.lastActivatedCard?.name || "" });
          }
        }
        return null;
      }
      case OcgMessageType.WIN: {
        if (this.winner === null) {
          this.winner = m.player;
          this.winReason = this.runtime.resolveVictoryReason(m.reason);
          this.log(`VICTORY: ${this.playerName(m.player)} wins — ${this.winReason}`);
          this.emit("gameOver", { winner: m.player, reason: this.winReason });
        }
        return null;
      }
      // Interactive Selection Prompts -> pause pumpUntilStop()
      case OcgMessageType.SELECT_IDLECMD:
      case OcgMessageType.SELECT_BATTLECMD:
        this.activeAttack = null;
        return m;
      case OcgMessageType.RETRY:
      case OcgMessageType.SELECT_CHAIN:
      case OcgMessageType.SELECT_CARD:
      case OcgMessageType.SELECT_TRIBUTE:
      case OcgMessageType.SELECT_SUM:
      case OcgMessageType.SELECT_UNSELECT_CARD:
      case OcgMessageType.SELECT_EFFECTYN:
      case OcgMessageType.SELECT_YESNO:
      case OcgMessageType.SELECT_OPTION:
      case OcgMessageType.SELECT_POSITION:
      case OcgMessageType.SELECT_PLACE:
      case OcgMessageType.SELECT_DISFIELD:
      case OcgMessageType.SELECT_COUNTER:
      case OcgMessageType.SORT_CARD:
      case OcgMessageType.SORT_CHAIN:
      case OcgMessageType.ANNOUNCE_RACE:
      case OcgMessageType.ANNOUNCE_ATTRIB:
      case OcgMessageType.ANNOUNCE_CARD:
      case OcgMessageType.ANNOUNCE_NUMBER:
      case OcgMessageType.ROCK_PAPER_SCISSORS:
        return m;
      default:
        return null;
    }
  }

  _findCardAtLoc(side, loc, seq) {
    if (loc === OcgLocation.MZONE && this.players[side]?.monsters[seq]?.card) {
      return this.players[side].monsters[seq].card;
    }
    if (loc === OcgLocation.SZONE) {
      if (seq === 5 && this.players[side]?.fieldSpell?.card) return this.players[side].fieldSpell.card;
      if (this.players[side]?.backrow[seq]?.card) return this.players[side].backrow[seq].card;
    }
    if (loc === OcgLocation.FZONE && this.players[side]?.fieldSpell?.card) {
      return this.players[side].fieldSpell.card;
    }
    if (loc === OcgLocation.HAND && this.players[side]?.hand[seq]) return this.players[side].hand[seq];
    if (loc === OcgLocation.GRAVE && this.players[side]?.graveyard[seq]) return this.players[side].graveyard[seq];
    if (this.handle) {
      try {
        const q = this.lib.duelQuery(this.handle, {
          flags: OcgQueryFlags.CODE,
          controller: this.toCoreSide(side),
          location: loc,
          sequence: seq,
        });
        if (q?.code) return this.runtime.toWctCard(q.code);
      } catch (_) {}
    }
    return null;
  }

  // =========================================================================
  // UI ACTION HELPERS (MAPPED DIRECTLY TO LIVE OCG_IDLECMD / OCG_BATTLECMD)
  // =========================================================================
  getHandActions(handIndex, side = 0) {
    const p = this.pendingPrompt;
    if (!p || p.player !== side) return [];
    const actions = [];

    if (p.type === OcgMessageType.SELECT_IDLECMD) {
      const spIdx = p.special_summons.findIndex((c) => c.controller === side && c.location === OcgLocation.HAND && c.sequence === handIndex);
      if (spIdx !== -1) {
        actions.push({
          label: "SPECIAL SUMMON",
          style: "gold",
          run: () => this.submitResponse({ type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_SPECIAL_SUMMON, index: spIdx }),
        });
      }
      const sumIdx = p.summons.findIndex((c) => c.controller === side && c.location === OcgLocation.HAND && c.sequence === handIndex);
      if (sumIdx !== -1) {
        actions.push({
          label: "NORMAL SUMMON",
          style: "gold",
          run: () => this.submitResponse({ type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_SUMMON, index: sumIdx }),
        });
      }
      const msetIdx = p.monster_sets.findIndex((c) => c.controller === side && c.location === OcgLocation.HAND && c.sequence === handIndex);
      if (msetIdx !== -1) {
        actions.push({
          label: "SET",
          style: "dark",
          run: () => this.submitResponse({ type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_MONSTER_SET, index: msetIdx }),
        });
      }
      p.activates.forEach((c, idx) => {
        if (c.controller === side && c.location === OcgLocation.HAND && c.sequence === handIndex) {
          const cardObj = this.runtime.toWctCard(c.code);
          const desc = this.runtime.resolveDesc(c.description, cardObj.name);
          actions.push({
            label: desc ? `ACTIVATE (${desc})` : "ACTIVATE",
            style: "gold",
            run: () => {
              this.lastActivatedCard = cardObj;
              return this.submitResponse({ type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_ACTIVATE, index: idx });
            },
          });
        }
      });
      const ssetIdx = p.spell_sets.findIndex((c) => c.controller === side && c.location === OcgLocation.HAND && c.sequence === handIndex);
      if (ssetIdx !== -1) {
        actions.push({
          label: "SET S/T",
          style: "dark",
          run: () => this.submitResponse({ type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_SPELL_SET, index: ssetIdx }),
        });
      }
    } else if (p.type === OcgMessageType.SELECT_BATTLECMD) {
      // Quick-Play Spells in Hand during Battle Phase!
      p.chains.forEach((c, idx) => {
        if (c.controller === side && c.location === OcgLocation.HAND && c.sequence === handIndex) {
          const cardObj = this.runtime.toWctCard(c.code);
          const desc = this.runtime.resolveDesc(c.description, cardObj.name);
          actions.push({
            label: desc ? `ACTIVATE (${desc})` : "ACTIVATE",
            style: "gold",
            run: () => {
              this.lastActivatedCard = cardObj;
              return this.submitResponse({ type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.SELECT_CHAIN, index: idx });
            },
          });
        }
      });
    }
    return actions;
  }

  getMonsterActions(zone, side = 0) {
    const p = this.pendingPrompt;
    if (!p || p.player !== side) return [];
    const actions = [];

    if (p.type === OcgMessageType.SELECT_BATTLECMD) {
      const atkIdx = p.attacks.findIndex((a) => a.controller === side && a.sequence === zone);
      if (atkIdx !== -1) {
        actions.push({
          type: "ATTACK",
          label: "ATTACK",
          style: "danger",
          index: atkIdx,
          run: (targetZone = null) => {
            if (targetZone !== null && targetZone !== undefined) {
              this.preferredAttackTarget = { attackerSide: side, owner: 1 - side, zone: targetZone };
            }
            return this.submitResponse({
              type: OcgResponseType.SELECT_BATTLECMD,
              action: SelectBattleCMDAction.SELECT_BATTLE,
              index: atkIdx,
            });
          },
        });
      }
      p.chains.forEach((c, idx) => {
        if (c.controller === side && c.location === OcgLocation.MZONE && c.sequence === zone) {
          const cardObj = this.runtime.toWctCard(c.code);
          const desc = this.runtime.resolveDesc(c.description, cardObj.name);
          actions.push({
            type: "EFFECT",
            label: desc || "EFFECT",
            style: "gold",
            run: () => {
              this.lastActivatedCard = cardObj;
              return this.submitResponse({ type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.SELECT_CHAIN, index: idx });
            },
          });
        }
      });
    } else if (p.type === OcgMessageType.SELECT_IDLECMD) {
      const posIdx = p.pos_changes.findIndex((c) => c.controller === side && c.location === OcgLocation.MZONE && c.sequence === zone);
      if (posIdx !== -1) {
        const slot = this.players[side].monsters[zone];
        const label = slot?.faceDown ? "FLIP SUMMON" : `TO ${slot?.pos === "ATK" ? "DEF" : "ATK"}`;
        actions.push({
          type: slot?.faceDown ? "FLIP" : "POS",
          label,
          style: slot?.faceDown ? "gold" : "dark",
          run: () => this.submitResponse({ type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_POS_CHANGE, index: posIdx }),
        });
      }
      p.activates.forEach((c, idx) => {
        if (c.controller === side && c.location === OcgLocation.MZONE && c.sequence === zone) {
          const cardObj = this.runtime.toWctCard(c.code);
          const desc = this.runtime.resolveDesc(c.description, cardObj.name);
          actions.push({
            type: "EFFECT",
            label: desc || "EFFECT",
            style: "gold",
            run: () => {
              this.lastActivatedCard = cardObj;
              return this.submitResponse({ type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_ACTIVATE, index: idx });
            },
          });
        }
      });
    }
    return actions;
  }

  getBackrowActions(zone, side = 0) {
    const p = this.pendingPrompt;
    if (!p || p.player !== side) return [];
    const actions = [];
    const isField = zone === "FIELD";

    const list = p.type === OcgMessageType.SELECT_IDLECMD
      ? p.activates
      : (p.type === OcgMessageType.SELECT_BATTLECMD ? p.chains : []);
    const actionEnum = p.type === OcgMessageType.SELECT_IDLECMD
      ? SelectIdleCMDAction.SELECT_ACTIVATE
      : SelectBattleCMDAction.SELECT_CHAIN;
    const respType = p.type === OcgMessageType.SELECT_IDLECMD
      ? OcgResponseType.SELECT_IDLECMD
      : OcgResponseType.SELECT_BATTLECMD;

    list.forEach((c, idx) => {
      if (c.controller !== side) return;
      const matchesField = isField && (c.location === OcgLocation.FZONE || (c.location === OcgLocation.SZONE && c.sequence === 5));
      const matchesZone = !isField && c.location === OcgLocation.SZONE && c.sequence === zone;
      if (matchesField || matchesZone) {
        const cardObj = this.runtime.toWctCard(c.code);
        const desc = this.runtime.resolveDesc(c.description, cardObj.name);
        actions.push({
          label: desc || "ACTIVATE",
          style: "gold",
          run: () => {
            this.lastActivatedCard = cardObj;
            return this.submitResponse({ type: respType, action: actionEnum, index: idx });
          },
        });
      }
    });

    if (p.type === OcgMessageType.SELECT_IDLECMD && !isField) {
      p.special_summons.forEach((c, idx) => {
        if (c.controller === side && c.location === OcgLocation.SZONE && c.sequence === zone) {
          actions.push({
            label: "PENDULUM SUMMON",
            style: "gold",
            run: () => this.submitResponse({ type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_SPECIAL_SUMMON, index: idx }),
          });
        }
      });
    }
    return actions;
  }

  getSpecialPileActions(side = 0) {
    const p = this.pendingPrompt;
    if (!p || p.player !== side) return { grave: [], extra: [], banished: [], pendulum: [] };
    const grave = [];
    const extra = [];
    const banished = [];
    const pendulum = [];

    if (p.type === OcgMessageType.SELECT_IDLECMD) {
      p.special_summons.forEach((c, idx) => {
        if (c.controller === side && c.location === OcgLocation.EXTRA) {
          const card = this.runtime.toWctCard(c.code);
          const ft = (card.frameType || "").toLowerCase();
          const label = ft === "synchro" ? "SYNCHRO SUMMON" : ft === "xyz" ? "XYZ SUMMON" : ft === "link" ? "LINK SUMMON" : ft === "fusion" ? "FUSION SUMMON" : "PENDULUM SUMMON";
          extra.push({
            card,
            label,
            run: () => this.submitResponse({ type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_SPECIAL_SUMMON, index: idx }),
          });
        } else if (c.controller === side && c.location === OcgLocation.SZONE) {
          pendulum.push({
            card: this.runtime.toWctCard(c.code),
            zone: c.sequence,
            label: "PENDULUM SUMMON",
            run: () => this.submitResponse({ type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_SPECIAL_SUMMON, index: idx }),
          });
        }
      });
      p.activates.forEach((c, idx) => {
        if (c.controller !== side) return;
        const cardObj = this.runtime.toWctCard(c.code);
        const item = {
          card: cardObj,
          label: this.runtime.resolveDesc(c.description, cardObj.name) || "ACTIVATE",
          run: () => {
            this.lastActivatedCard = cardObj;
            return this.submitResponse({ type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_ACTIVATE, index: idx });
          },
        };
        if (c.location === OcgLocation.GRAVE) grave.push(item);
        else if (c.location === OcgLocation.EXTRA) extra.push(item);
        else if (c.location === OcgLocation.REMOVED) banished.push(item);
      });
    }
    return { grave, extra, banished, pendulum };
  }

  canAdvancePhase(side = 0) {
    const p = this.pendingPrompt;
    if (!p || p.player !== side) return false;
    if (p.type === OcgMessageType.SELECT_IDLECMD) return Boolean(p.to_bp || p.to_ep);
    if (p.type === OcgMessageType.SELECT_BATTLECMD) return Boolean(p.to_m2 || p.to_ep);
    return false;
  }

  advancePhase() {
    const p = this.pendingPrompt;
    if (!p) return false;
    if (p.type === OcgMessageType.SELECT_IDLECMD) {
      if (this.phase === "MAIN1" && p.to_bp) {
        return this.submitResponse({ type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_BP, index: null });
      }
      if (p.to_ep) {
        return this.submitResponse({ type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_EP, index: null });
      }
    } else if (p.type === OcgMessageType.SELECT_BATTLECMD) {
      if (p.to_m2) {
        return this.submitResponse({ type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.TO_M2, index: null });
      }
      if (p.to_ep) {
        return this.submitResponse({ type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.TO_EP, index: null });
      }
    }
    return false;
  }

  endTurn() {
    const p = this.pendingPrompt;
    if (!p) return false;
    if (p.type === OcgMessageType.SELECT_IDLECMD && p.to_ep) {
      return this.submitResponse({ type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_EP, index: null });
    }
    if (p.type === OcgMessageType.SELECT_BATTLECMD && p.to_ep) {
      return this.submitResponse({ type: OcgResponseType.SELECT_BATTLECMD, action: SelectBattleCMDAction.TO_EP, index: null });
    }
    return false;
  }

  declareAttack(attackerSide, attackerZone, targetZone = null) {
    const p = this.pendingPrompt;
    if (!p || p.type !== OcgMessageType.SELECT_BATTLECMD || p.player !== attackerSide) return false;
    const atkIdx = p.attacks.findIndex((a) => a.controller === attackerSide && a.sequence === attackerZone);
    if (atkIdx === -1) return false;
    if (targetZone !== null && targetZone !== undefined) {
      this.preferredAttackTarget = { attackerSide, owner: 1 - attackerSide, zone: targetZone };
    } else {
      this.preferredAttackTarget = null;
    }
    return this.submitResponse({
      type: OcgResponseType.SELECT_BATTLECMD,
      action: SelectBattleCMDAction.SELECT_BATTLE,
      index: atkIdx,
    });
  }
}
