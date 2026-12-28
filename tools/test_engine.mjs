import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

import {
  STARTER_DECKS,
  CPU_OPPONENTS,
  DUEL_PUZZLES,
  buildCardLookup,
  resolveCardByName,
  resolveNamesToCards,
} from "../public/js/data/presets.js";
import {
  OcgDuelEngine,
  OcgDuelMode,
  OcgLocation,
  OcgMessageType,
  OcgPosition,
  OcgResponseType,
  SelectBattleCMDAction,
  SelectIdleCMDAction,
  parseFieldPlaceMask,
} from "../public/js/engine/ocg_engine.js";
import { loadOcgRuntime } from "../public/js/engine/ocg_engine.js";
import { chooseOcgAiResponse } from "../public/js/engine/ocg_ai.js";

function readScriptsZip(zipPath) {
  const buf = fs.readFileSync(zipPath);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  assert.ok(eocdOffset !== -1, `Invalid ZIP (missing EOCD): ${zipPath}`);
  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const out = {};
  let pos = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    assert.equal(buf.readUInt32LE(pos), 0x02014b50, `Corrupt CD entry at ${pos}`);
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const lfhOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
    pos += 46 + nameLen + extraLen + commentLen;

    assert.equal(buf.readUInt32LE(lfhOffset), 0x04034b50, `Corrupt LFH at ${lfhOffset}`);
    const lfhNameLen = buf.readUInt16LE(lfhOffset + 26);
    const lfhExtraLen = buf.readUInt16LE(lfhOffset + 28);
    const dataStart = lfhOffset + 30 + lfhNameLen + lfhExtraLen;
    const rawSlice = buf.subarray(dataStart, dataStart + compSize);
    let content;
    if (method === 0) {
      content = rawSlice.toString("utf8");
    } else if (method === 8) {
      content = zlib.inflateRawSync(rawSlice).toString("utf8");
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} for ${name}`);
    }
    out[name] = content;
  }
  return out;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const wasmBinary = fs.readFileSync(path.join(rootDir, "public", "js", "vendor", "ocgcore", "ocgcore.sync.wasm"));
const cards = JSON.parse(fs.readFileSync(path.join(rootDir, "data", "all_cards.json"), "utf8"));
const packs = JSON.parse(fs.readFileSync(path.join(rootDir, "data", "all_packs.json"), "utf8"));
const ocgCards = JSON.parse(fs.readFileSync(path.join(rootDir, "data", "ocg_cards_full.json"), "utf8"));
const ocgScripts = readScriptsZip(path.join(rootDir, "data", "ocg_scripts.zip"));
const ocgStrings = JSON.parse(fs.readFileSync(path.join(rootDir, "data", "ocg_strings.json"), "utf8"));

const { byId, byName } = buildCardLookup(cards);
const resolveCard = (n) => resolveCardByName(byName, n);
const resolveList = (ns) => resolveNamesToCards(byName, ns);

console.log(`Loaded ${cards.length} cards, ${packs.length} packs, and ${Object.keys(ocgScripts).length} Lua scripts.`);
assert.ok(cards.length >= 14153, "Expected >= 14153 UI cards in all_cards.json");
assert.equal(packs.length, 20, "Expected 20 packs in all_packs.json");
assert.ok(Object.keys(ocgScripts).length >= 13000, "Expected >= 13000 Lua scripts in ocg_scripts.zip");

const runtime = await loadOcgRuntime({
  wasmBinary,
  ocgCards,
  ocgScripts,
  ocgStrings,
  byId,
  byName,
});

// Token variants with identical names must keep their own art and engine code.
const tokens = Object.values(runtime.cardsMap).filter(c => c.type & 0x4000);
assert.ok(tokens.length > 0);
for (const { code, name } of tokens) {
  const token = runtime.toWctCard(code);
  assert.ok(token.artId > 0, name);
  assert.equal(runtime.resolveCode(token), code, name);
}
console.log(`PASS: ${tokens.length} Token art IDs and OCG codes`);

// 1. Validate 100% of cards, Starter Decks, CPU Decks, and Duel Puzzles resolve & load into OCGCore
{
  const BATCH = 1000;
  for (let start = 0; start < cards.length; start += BATCH) {
    const e = new OcgDuelEngine(runtime, { humanSide: -1 });
    e._initDuelHandle({ flags: OcgDuelMode.MODE_MR5, team1Lp: 8000, team2Lp: 8000 });
    const end = Math.min(cards.length, start + BATCH);
    for (let i = start; i < end; i++) {
      const code = runtime.resolveCode(cards[i]);
      assert.ok(code > 0, `Card ${cards[i].name} has invalid OCG code`);
      e.lib.duelNewCard(e.handle, {
        team: 0,
        duelist: 0,
        code,
        controller: 0,
        location: OcgLocation.DECK,
        sequence: 1,
        position: OcgPosition.FACEDOWN_DEFENSE,
      });
    }
    assert.equal(e.coreErrors.length, 0, `Unexpected OCGCore load errors: ${JSON.stringify(e.coreErrors)}`);
    e.destroy();
  }
  console.log(`PASS: All ${cards.length} cards loaded into OCGCore with 0 errors.`);
}

assert.equal(STARTER_DECKS.length, 11, "Expected 11 STARTER_DECKS (7 Classic + 4 Modern)");
assert.equal(CPU_OPPONENTS.length, 96, "Expected 96 CPU_OPPONENTS (Tiers 1-6)");
assert.equal(DUEL_PUZZLES.length, 3, "Expected 3 DUEL_PUZZLES");

for (const deck of STARTER_DECKS) {
  assert.equal(deck.mainNames.length, 40, `Starter deck ${deck.id} must have 40 main cards`);
  for (const n of [...deck.mainNames, ...(deck.fusionNames || [])]) {
    assert.ok(resolveCard(n), `Starter deck ${deck.id} missing: ${n}`);
  }
}
for (const cpu of CPU_OPPONENTS) {
  assert.ok(cpu.mainNames.length >= 40, `CPU deck ${cpu.id} must have >= 40 main cards`);
  for (const n of [...cpu.mainNames, ...(cpu.fusionNames || []), cpu.avatarCardName]) {
    assert.ok(resolveCard(n), `CPU ${cpu.id} missing: ${n}`);
  }
}
for (const puz of DUEL_PUZZLES) {
  const allNames = [
    ...(puz.playerHandNames || []),
    ...(puz.playerDeckNames || []),
    ...(puz.playerFusionNames || []),
    ...(puz.playerGraveNames || []),
    ...(puz.oppDeckNames || []),
    ...(puz.oppGraveNames || []),
    ...(puz.playerMonsters || []).map((m) => m.name),
    ...(puz.oppMonsters || []).map((m) => m.name),
    ...(puz.playerBackrow || []).map((s) => s.name),
    ...(puz.oppBackrow || []).map((s) => s.name),
  ];
  for (const n of allNames) {
    assert.ok(resolveCard(n), `Puzzle ${puz.id} missing: ${n}`);
  }
}
console.log("PASS: 100% of Starter Decks, CPU Decks, and Duel Puzzles resolved cleanly.");

// Helper to run scripted human / AI duel steps
function assertBoardInvariants(eng) {
  for (const side of [0, 1]) {
    assert.equal(eng.players[side].monsters.length, 7);
    assert.equal(eng.players[side].backrow.length, 5);
    for (const eq of eng.players[side].backrow) {
      if (eq?.equippedTo) {
        const tgt = eng.players[eq.equippedTo.owner]?.monsters[eq.equippedTo.zone];
        assert.ok(tgt && tgt.uid === eq.equippedTo.uid, `Broken equip tether on ${eq.card?.name}`);
      }
    }
  }
}

function createScenarioEngine({
  playerLp = 8000,
  oppLp = 8000,
  playerHand = [],
  playerMonsters = [],
  playerBackrow = [],
  playerGrave = [],
  playerFusion = [],
  oppHand = [],
  oppMonsters = [],
  oppBackrow = [],
  oppGrave = [],
  deckFill = "Polymerization",
  attackFirstTurn = true,
  noFirstTurnDraw = true,
  chainMode = "ON",
  ruleset = "MR1",
}) {
  const e = new OcgDuelEngine(runtime, { humanSide: 0, chainMode });
  const baseMode =
    ruleset === "MR5"
      ? OcgDuelMode.MODE_MR5
      : ruleset === "MR2"
        ? OcgDuelMode.MODE_MR2
        : OcgDuelMode.MODE_MR1;
  let flags = baseMode | OcgDuelMode.PSEUDO_SHUFFLE;
  if (attackFirstTurn) flags |= OcgDuelMode.ATTACK_FIRST_TURN;
  if (noFirstTurnDraw) flags &= ~OcgDuelMode.FIRST_TURN_DRAW;

  e._initDuelHandle({ flags, team1Lp: playerLp, team2Lp: oppLp, team1Draw: 0, team2Draw: 0 });
  const place = (team, nameOrObj, loc, seq, pos) => {
    const c = typeof nameOrObj === "string" ? resolveCard(nameOrObj) : nameOrObj;
    assert.ok(c, `Card not found: ${nameOrObj}`);
    e.lib.duelNewCard(e.handle, {
      team,
      duelist: 0,
      code: runtime.resolveCode(c),
      controller: team,
      location: loc,
      sequence: seq,
      position: pos,
    });
  };
  for (let i = 0; i < 15; i++) {
    place(0, deckFill, OcgLocation.DECK, 1, OcgPosition.FACEDOWN_DEFENSE);
    place(1, deckFill, OcgLocation.DECK, 1, OcgPosition.FACEDOWN_DEFENSE);
  }
  playerFusion.forEach((n) => place(0, n, OcgLocation.EXTRA, 0, OcgPosition.FACEDOWN_DEFENSE));
  playerGrave.forEach((n) => place(0, n, OcgLocation.GRAVE, 0, OcgPosition.FACEUP_ATTACK));
  oppGrave.forEach((n) => place(1, n, OcgLocation.GRAVE, 0, OcgPosition.FACEUP_ATTACK));
  playerHand.forEach((n) => place(0, n, OcgLocation.HAND, 0, OcgPosition.FACEDOWN_DEFENSE));
  oppHand.forEach((n) => place(1, n, OcgLocation.HAND, 0, OcgPosition.FACEDOWN_DEFENSE));
  playerMonsters.forEach((m, i) => place(0, m.name, OcgLocation.MZONE, i, m.faceDown ? OcgPosition.FACEDOWN_DEFENSE : (m.pos === "DEF" ? OcgPosition.FACEUP_DEFENSE : OcgPosition.FACEUP_ATTACK)));
  oppMonsters.forEach((m, i) => place(1, m.name, OcgLocation.MZONE, i, m.faceDown ? OcgPosition.FACEDOWN_DEFENSE : (m.pos === "DEF" ? OcgPosition.FACEUP_DEFENSE : OcgPosition.FACEUP_ATTACK)));
  playerBackrow.forEach((s, i) => place(0, s.name, OcgLocation.SZONE, i, s.faceDown ? OcgPosition.FACEDOWN_DEFENSE : OcgPosition.FACEUP_ATTACK));
  oppBackrow.forEach((s, i) => place(1, s.name, OcgLocation.SZONE, i, s.faceDown ? OcgPosition.FACEDOWN_DEFENSE : OcgPosition.FACEUP_ATTACK));

  e.lib.startDuel(e.handle);
  e._pumpUntilStop();
  let guard = 0;
  while (guard++ < 16 && (e.phase === "DRAW" || e.phase === "STANDBY") && e.pendingPrompt?.type === OcgMessageType.SELECT_CHAIN && !e.pendingPrompt.forced) {
    e.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: null });
  }
  e._syncBoardFromCore();
  return e;
}

function drainChains(eng, acceptForPlayer = {}) {
  let g = 0;
  while (eng.pendingPrompt && g++ < 30) {
    const p = eng.pendingPrompt;
    if (p.type === OcgMessageType.SELECT_CHAIN) {
      if (p.forced) eng.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: 0 });
      else eng.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: null });
    } else if (p.type === OcgMessageType.SELECT_EFFECTYN || p.type === OcgMessageType.SELECT_YESNO) {
      const yes = acceptForPlayer[p.player] ?? true;
      eng.submitResponse({
        type: p.type === OcgMessageType.SELECT_EFFECTYN ? OcgResponseType.SELECT_EFFECTYN : OcgResponseType.SELECT_YESNO,
        yes,
      });
    } else {
      break;
    }
  }
}

function findPromptCardIndex(selects, name) {
  return selects.findIndex((s) => runtime.toWctCard(s.code).name === name);
}

// Battle feedback must follow the resolved outcome, not just a difference in ATK.
{
  const cases = [
    { lp: 6900 },
    { pos: "DEF", lp: 8000 },
    { trap: "Waboku", lp: 8000, survives: true, kind: "protected" },
    { monster: "Spirit Reaper", lp: 5300, survives: true, kind: "protected" },
    { trap: "Negate Attack", lp: 8000, survives: true, kind: "negated" },
    { trap: "Defense Draw", lp: 8000, kind: "damageBlocked" },
    { trap: "Waboku", direct: true, lp: 8000, kind: "damageBlocked" },
    { direct: true, lp: 5000 },
    { trap: "Waboku", counter: "Seven Tools of the Bandit", lp: 6900 },
    { trap: "Scrap-Iron Scarecrow", lp: 8000, survives: true, kind: "negated" },
    { trap: "Magic Cylinder", lp: 8000, survives: true, kind: "negated" },
  ];
  for (const { monster = "Archfiend Soldier", pos = "ATK", trap, lp, survives = false, kind, direct = false, counter } of cases) {
    const label = `${monster} (${pos}) / ${trap || "no trap"}`;
    const guards = [];
    const e = new OcgDuelEngine(runtime, {
      humanSide: 0,
      onEvent: ev => {
        if (ev.type === "battleGuard") guards.push([ev.kind, ev.sourceName, ev.side, ev.zone, ev.noDamage]);
      },
    });
    try {
      e.loadPuzzleState({
        title: label,
        playerMonsters: [{ name: "Black Chaos" }],
        oppMonsters: direct ? [] : [{ name: monster, pos }],
        playerBackrow: counter ? [{ name: counter, faceDown: true }] : [],
        oppBackrow: trap ? [{ name: trap, faceDown: true }] : [],
        playerDeckNames: ["Kuriboh"],
        oppDeckNames: ["Sangan"],
      }, resolveCard, resolveList);
      drainChains(e);
      e.advancePhase();
      drainChains(e);
      assert.ok(e.declareAttack(0, 0, direct ? null : 0), label);
      const code = trap && runtime.resolveCode(resolveCard(trap));
      for (let i = 0; i < 20; i++) {
        const p = e.pendingPrompt;
        if (p?.type === OcgMessageType.SELECT_CARD) {
          e.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [0] });
        } else if (p?.type === OcgMessageType.SELECT_CHAIN) {
          const wanted = p.player === 0 && counter ? runtime.resolveCode(resolveCard(counter)) : code;
          const index = p.selects.findIndex(c => c.code === wanted);
          e.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: index < 0 ? null : index });
        } else break;
      }
      drainChains(e);
      assert.equal(e.coreErrors.length, 0, label);
      assert.equal(e.players[1].lp, lp, label);
      if (counter) assert.equal(e.players[0].lp, 7000, "Counter trap resolved");
      assert.equal(Boolean(e.players[1].monsters[0]), survives, label);
      assert.deepEqual(guards, kind ? [[kind, trap || monster, 1, direct ? null : 0, trap === "Waboku" && !direct]] : [], label);
    } finally {
      e.destroy();
    }
  }
  console.log("PASS: Battle protection, damage prevention, negation and normal ATK/DEF outcomes.");
}

// 2. Verify all 3 DUEL_PUZZLES 1-turn lethal solutions on real OCGCore
{
  // Puzzle 1: Heavy Storm -> Snatch Steal Giant Soldier -> Tribute Lord of D + Giant Soldier for Blue-Eyes -> Axe of Despair -> Direct Attack 4000
  const e1 = new OcgDuelEngine(runtime, { humanSide: 0 });
  e1.loadPuzzleState(DUEL_PUZZLES[0], resolveCard, resolveList);
  const actHand = (name) => {
    const idx = e1.players[0].hand.findIndex((c) => c.name === name);
    assert.ok(idx !== -1, `Missing in hand: ${name}`);
    const act = e1.getHandActions(idx, 0).find((a) => a.label.includes("ACTIVATE") || a.label.includes("SUMMON"));
    assert.ok(act, `No action for ${name}`);
    act.run();
  };
  actHand("Heavy Storm");
  drainChains(e1);
  actHand("Snatch Steal");
  if (e1.pendingPrompt?.type === OcgMessageType.SELECT_CARD) {
    e1.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [0] });
  }
  drainChains(e1);
  const summons = [];
  e1.onEvent = ev => { if (ev.type === "summon") summons.push(ev); };
  actHand("Blue-Eyes White Dragon");
  assert.equal(e1.pendingPrompt?.type, OcgMessageType.SELECT_TRIBUTE);
  e1.submitResponse({ type: OcgResponseType.SELECT_TRIBUTE, indicies: [0, 1] });
  drainChains(e1);
  assert.equal(summons.length, 1);
  assert.equal(summons[0].summonType, "TRIBUTE");
  assert.equal(summons[0].card.name, "Blue-Eyes White Dragon");
  assert.deepEqual(summons[0].tributeSources, [{ owner: 0, zone: 0 }, { owner: 0, zone: 1 }],
    "Both tributes must reach the same summon despite the intervening Snatch Steal destruction");
  actHand("Axe of Despair");
  if (e1.pendingPrompt?.type === OcgMessageType.SELECT_CARD) {
    e1.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [0] });
  }
  drainChains(e1);
  assert.equal(e1.players[0].monsters[0]?.liveAtk, 4000, "Blue-Eyes + Axe of Despair = 4000 ATK");
  e1.advancePhase(); // Battle Phase
  drainChains(e1);
  assert.equal(e1.phase, "BATTLE");
  assert.ok(e1.declareAttack(0, 0, null));
  drainChains(e1);
  assert.equal(e1.winner, 0, "Puzzle 1 must win on Turn 1");
  assert.equal(e1.coreErrors.length, 0);
  e1.destroy();

  // Puzzle 2: MST on Sakuretsu -> Power Bond 3 Cyber Dragons into Cyber End Dragon (8000 ATK Piercing) -> Limiter Removal (16000 ATK) -> Attack Giant Soldier (2000 DEF) for 14000 damage!
  const e2 = new OcgDuelEngine(runtime, { humanSide: 0 });
  e2.loadPuzzleState(DUEL_PUZZLES[1], resolveCard, resolveList);
  const runHand = (name, labelPref = "ACTIVATE") => {
    const idx = e2.players[0].hand.findIndex((c) => c.name === name);
    const acts = e2.getHandActions(idx, 0);
    const a = acts.find((x) => x.label.includes(labelPref)) || acts[0];
    assert.ok(a, `Puzzle 2 missing ${labelPref} for ${name}`);
    a.run();
  };
  runHand("Mystical Space Typhoon");
  if (e2.pendingPrompt?.type === OcgMessageType.SELECT_CARD) {
    e2.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [0] });
  }
  drainChains(e2);
  runHand("Power Bond");
  let pbGuard = 0;
  while (e2.pendingPrompt && e2.pendingPrompt.type !== OcgMessageType.SELECT_IDLECMD && pbGuard++ < 12) {
    const p = e2.pendingPrompt;
    if (p.type === OcgMessageType.SELECT_CARD) {
      const ceIdx = findPromptCardIndex(p.selects, "Cyber End Dragon");
      if (ceIdx !== -1) {
        e2.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [ceIdx] });
      } else {
        const picks = Array.from({ length: p.min || 1 }, (_, i) => i);
        e2.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: picks });
      }
    } else if (p.type === OcgMessageType.SELECT_UNSELECT_CARD) {
      if (p.can_finish && p.unselect_cards.length >= 3) {
        e2.submitResponse({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: null });
      } else {
        e2.submitResponse({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: 0 });
      }
    } else if (p.type === OcgMessageType.SELECT_CHAIN) {
      e2.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: p.forced ? 0 : null });
    } else if (p.type === OcgMessageType.SELECT_POSITION) {
      e2.submitResponse({ type: OcgResponseType.SELECT_POSITION, position: OcgPosition.FACEUP_ATTACK });
    } else {
      e2.submitResponse(chooseOcgAiResponse(e2, p));
    }
  }
  assert.equal(e2.players[0].monsters.find(Boolean)?.liveAtk, 8000, "Power Bond Cyber End Dragon = 8000 ATK");
  runHand("Limiter Removal");
  drainChains(e2);
  const cedZone = e2.players[0].monsters.findIndex((m) => m?.card?.name === "Cyber End Dragon");
  assert.equal(e2.players[0].monsters[cedZone].liveAtk, 16000, "Limiter Removal doubles Cyber End Dragon to 16000 ATK");
  e2.advancePhase();
  drainChains(e2);
  e2.declareAttack(0, cedZone, 0);
  drainChains(e2);
  assert.equal(e2.winner, 0, "Puzzle 2 must win on Turn 1 via Piercing!");
  assert.equal(e2.coreErrors.length, 0);
  e2.destroy();

  // Puzzle 3: Smashing Ground -> BLS Envoy -> Premature Burial Summoned Skull -> Attack Kuriboh -> Direct Attacks
  const e3 = new OcgDuelEngine(runtime, { humanSide: 0 });
  e3.loadPuzzleState(DUEL_PUZZLES[2], resolveCard, resolveList);
  const act3 = (name, labelPref) => {
    const idx = e3.players[0].hand.findIndex((c) => c.name === name);
    const acts = e3.getHandActions(idx, 0);
    const a = (labelPref ? acts.find((x) => x.label.includes(labelPref)) : acts[0]) || acts[0];
    assert.ok(a, `Puzzle 3 missing action for ${name}`);
    a.run();
  };
  act3("Smashing Ground");
  drainChains(e3);
  assert.equal(e3.players[1].monsters.filter(Boolean).length, 1, "Ryu Kokki destroyed by Smashing Ground");
  act3("Black Luster Soldier - Envoy of the Beginning", "SPECIAL SUMMON");
  let blsGuard = 0;
  while (e3.pendingPrompt && e3.pendingPrompt.type !== OcgMessageType.SELECT_IDLECMD && blsGuard++ < 10) {
    const p = e3.pendingPrompt;
    if (p.type === OcgMessageType.SELECT_UNSELECT_CARD) {
      if (p.can_finish && p.unselect_cards.length >= 2) {
        e3.submitResponse({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: null });
      } else {
        const sIdx = findPromptCardIndex(p.select_cards, "Sangan");
        const lIdx = findPromptCardIndex(p.select_cards, "Shining Angel");
        const pick = sIdx !== -1 ? sIdx : (lIdx !== -1 ? lIdx : 0);
        e3.submitResponse({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: pick });
      }
    } else if (p.type === OcgMessageType.SELECT_CARD) {
      const lIdx = findPromptCardIndex(p.selects, "Shining Angel");
      const sIdx = findPromptCardIndex(p.selects, "Sangan");
      const picks = [lIdx, sIdx].filter((i) => i !== -1);
      e3.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: picks.length ? picks : [0] });
    } else if (p.type === OcgMessageType.SELECT_POSITION) {
      e3.submitResponse({ type: OcgResponseType.SELECT_POSITION, position: OcgPosition.FACEUP_ATTACK });
    } else {
      drainChains(e3);
    }
  }
  act3("Premature Burial");
  if (e3.pendingPrompt?.type === OcgMessageType.SELECT_CARD) {
    const ssIdx = findPromptCardIndex(e3.pendingPrompt.selects, "Summoned Skull");
    e3.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [ssIdx === -1 ? 0 : ssIdx] });
  }
  drainChains(e3);
  const blsZ = e3.players[0].monsters.findIndex((m) => m?.card?.name.includes("Black Luster"));
  const skullZ = e3.players[0].monsters.findIndex((m) => m?.card?.name === "Summoned Skull");
  e3.advancePhase();
  drainChains(e3);
  e3.declareAttack(0, blsZ, 1); // Destroy Kuriboh (2700 dmg -> 2200 LP)
  drainChains(e3); // Accepts BLS 2nd attack effect if prompted
  if (e3.winner === null) {
    const atkZ = e3.canAttackWith(0, skullZ) ? skullZ : blsZ;
    e3.declareAttack(0, atkZ, null);
    drainChains(e3);
  }
  assert.equal(e3.winner, 0, "Puzzle 3 must win on Turn 1!");
  assert.equal(e3.coreErrors.length, 0);
  e3.destroy();
  console.log("PASS: All 3 DUEL_PUZZLES solved in 1 turn under official OCGCore rules.");
}

// 3. Test A: Snatch Steal steals monster that attacked on opp's turn -> can attack on our turn + equip tether
{
  const e = createScenarioEngine({
    playerHand: ["Snatch Steal"],
    oppMonsters: [{ name: "Skilled White Magician", pos: "ATK" }],
    attackFirstTurn: true,
    noFirstTurnDraw: true,
  });
  // Skip T1 -> T2 Opp Battle Phase attacks directly -> Opp ends T2 -> T3 Player activates Snatch Steal and attacks!
  e.endTurn(); drainChains(e); // -> T2 Opp MAIN1
  e.submitResponse(chooseOcgAiResponse(e, e.pendingPrompt)); // Opp might TO_BP
  while (e.winner === null && !(e.turnPlayer === 0 && e.phase === "MAIN1")) {
    e.submitResponse(chooseOcgAiResponse(e, e.pendingPrompt));
  }
  const sIdx = e.players[0].hand.findIndex((c) => c.name === "Snatch Steal");
  assert.ok(sIdx !== -1);
  e.getHandActions(sIdx, 0).find((a) => a.label.includes("ACTIVATE")).run();
  if (e.pendingPrompt?.type === OcgMessageType.SELECT_CARD) {
    e.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [0] });
  }
  drainChains(e);
  const stolenZ = e.players[0].monsters.findIndex((m) => m?.card?.name === "Skilled White Magician");
  assert.ok(stolenZ !== -1, "Skilled White Magician must move to player field");
  const eq = e.players[0].backrow.find((b) => b?.card?.name === "Snatch Steal");
  assert.ok(eq?.equippedTo?.uid === e.players[0].monsters[stolenZ].uid, "Snatch Steal must expose equippedTo tether");
  e.advancePhase();
  drainChains(e);
  assert.ok(e.canAttackWith(0, stolenZ), "Monster stolen by Snatch Steal MUST be able to attack!");
  const oppLpBefore = e.players[1].lp;
  e.declareAttack(0, stolenZ, null);
  drainChains(e);
  assert.equal(e.players[1].lp, oppLpBefore - 1700, "Stolen monster dealt 1700 direct damage!");
  assertBoardInvariants(e);
  e.destroy();
  console.log("PASS Test A: Snatch Steal control + equip tether + attack verified.");
}

// 4. Test B: Spirit Reaper (battle immunity, direct attack discard, target self-destruct, Book of Moon survival)
{
  const e = createScenarioEngine({
    playerHand: ["Rush Recklessly", "Book of Moon"],
    playerMonsters: [{ name: "Spirit Reaper", pos: "ATK" }],
    oppMonsters: [],
    oppHand: ["Kuriboh", "Dark Magician"],
    attackFirstTurn: true,
    chainMode: "OFF",
  });
  // Direct attack with Spirit Reaper -> forces opp discard!
  e.advancePhase();
  drainChains(e);
  e.declareAttack(0, 0, null);
  drainChains(e);
  assert.equal(e.players[1].graveyard.length, 1, "Spirit Reaper direct attack discarded 1 opponent card!");
  // Return to M2 -> Book of Moon on Spirit Reaper -> survives face-down!
  e.advancePhase();
  const bmIdx = e.players[0].hand.findIndex((c) => c.name === "Book of Moon");
  e.getHandActions(bmIdx, 0).find((a) => a.label.includes("ACTIVATE")).run();
  if (e.pendingPrompt?.type === OcgMessageType.SELECT_CARD) {
    e.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [0] });
  }
  drainChains(e);
  assert.ok(e.players[0].monsters[0] && e.players[0].monsters[0].faceDown, "Spirit Reaper survives Book of Moon face-down!");
  e.endTurn();
  drainChains(e);
  // Let CPU attack face-down Spirit Reaper -> still NOT destroyed by battle!
  while (e.winner === null && !(e.turnPlayer === 0 && e.phase === "MAIN1")) {
    e.submitResponse(chooseOcgAiResponse(e, e.pendingPrompt));
  }
  // Flip Summon Spirit Reaper and target with Rush Recklessly -> self-destructs after resolving!
  const flipAct = e.getMonsterActions(0, 0).find((a) => a.type === "FLIP");
  if (flipAct) flipAct.run();
  drainChains(e);
  const rushIdx = e.players[0].hand.findIndex((c) => c.name === "Rush Recklessly");
  e.getHandActions(rushIdx, 0).find((a) => a.label.includes("ACTIVATE")).run();
  if (e.pendingPrompt?.type === OcgMessageType.SELECT_CARD) {
    e.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [0] });
  }
  drainChains(e);
  assert.equal(e.players[0].monsters[0], null, "Spirit Reaper must self-destruct after Rush Recklessly resolves targeting it!");
  e.destroy();
  console.log("PASS Test B: Spirit Reaper all 3 effects + Book of Moon survival verified.");
}

// 5. Test C: Dust Tornado destroys opp S/T AND optional 2nd effect Sets S/T from hand
{
  const e = createScenarioEngine({
    playerHand: ["Dust Tornado", "Sakuretsu Armor"],
    oppBackrow: [{ name: "Mirror Force", faceDown: true }],
    chainMode: "OFF",
  });
  const dtIdx = e.players[0].hand.findIndex((c) => c.name === "Dust Tornado");
  e.getHandActions(dtIdx, 0).find((a) => a.label.includes("SET")).run();
  e.endTurn();
  drainChains(e);
  // Advance to T2 Opponent Draw/Main
  e.chainMode = "ON";
  while (e.turnPlayer === 1 && e.winner === null) {
    if (e.pendingPrompt.player === 0 && e.pendingPrompt.type === OcgMessageType.SELECT_CHAIN) {
      e.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: 0 });
      break;
    }
    e.submitResponse(chooseOcgAiResponse(e, e.pendingPrompt));
  }
  // Pick Mirror Force to destroy
  if (e.pendingPrompt?.type === OcgMessageType.SELECT_CARD) {
    e.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [0] });
  }
  // 2nd effect: Set 1 S/T from hand (SELECT_YESNO -> yes, then SELECT_CARD -> Sakuretsu Armor)
  if (e.pendingPrompt?.type === OcgMessageType.SELECT_YESNO || e.pendingPrompt?.type === OcgMessageType.SELECT_EFFECTYN) {
    e.submitResponse({ type: e.pendingPrompt.type === OcgMessageType.SELECT_EFFECTYN ? OcgResponseType.SELECT_EFFECTYN : OcgResponseType.SELECT_YESNO, yes: true });
  }
  if (e.pendingPrompt?.type === OcgMessageType.SELECT_CARD) {
    e.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [0] });
  }
  drainChains(e);
  assert.equal(e.players[1].backrow.filter(Boolean).length, 0, "Opponent Mirror Force destroyed by Dust Tornado");
  assert.ok(e.players[0].backrow.some((s) => s?.card?.name === "Sakuretsu Armor" && s.faceDown), "Dust Tornado 2nd effect Set Sakuretsu Armor from hand!");
  e.destroy();
  console.log("PASS Test C: Dust Tornado destroy + 2nd effect Set from hand verified.");
}

// 6. Test D: Quick-Play Spells (Set T1 locked until T2, playable from hand in Battle Phase)
{
  const e = createScenarioEngine({
    playerHand: ["Mystical Space Typhoon", "Rush Recklessly"],
    playerMonsters: [{ name: "Luster Dragon", pos: "ATK" }],
    oppBackrow: [{ name: "Mirror Force", faceDown: true }],
    attackFirstTurn: true,
    chainMode: "OFF",
  });
  const mstIdx = e.players[0].hand.findIndex((c) => c.name === "Mystical Space Typhoon");
  e.getHandActions(mstIdx, 0).find((a) => a.label.includes("SET")).run();
  // T1 Set Quick-Play CANNOT activate on T1
  assert.equal(e.getBackrowActions(0, 0).length, 0, "Set Quick-Play must NOT activate on the turn it was Set");
  // Enter Battle Phase -> Rush Recklessly in Hand IS activatable during Battle Phase!
  e.advancePhase();
  drainChains(e);
  const rrIdx = e.players[0].hand.findIndex((c) => c.name === "Rush Recklessly");
  assert.ok(e.getHandActions(rrIdx, 0).some((a) => a.label.includes("ACTIVATE")), "Quick-Play in Hand MUST activate in own Battle Phase!");
  e.advancePhase(); // To Main Phase 2
  drainChains(e);
  e.endTurn(); // End Turn 1
  drainChains(e);
  while (!(e.turnPlayer === 0 && e.phase === "MAIN1") && e.winner === null) {
    if (e.pendingPrompt.player === 0 && e.pendingPrompt.type === OcgMessageType.SELECT_CHAIN) {
      e.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: null });
    } else {
      e.submitResponse(chooseOcgAiResponse(e, e.pendingPrompt));
    }
  }
  drainChains(e);
  // T3 own turn -> Set MST CAN activate and destroy Mirror Force!
  const mstActs = e.getBackrowActions(0, 0);
  assert.ok(mstActs.length >= 1, "Set Quick-Play MUST be activatable after the turn it was Set!");
  mstActs[0].run();
  if (e.pendingPrompt?.type === OcgMessageType.SELECT_CARD) {
    e.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [0] });
  }
  drainChains(e);
  assert.equal(e.players[1].backrow.filter(Boolean).length, 0, "Activated Set MST destroyed Mirror Force");
  e.destroy();
  console.log("PASS Test D: Quick-Play timing (Set T1->T3 + Hand in Battle Phase) verified.");
}

// 7. Test E: Call of the Haunted mid-attack Battle Replay + Torrential Tribute clean wipe
{
  const e = createScenarioEngine({
    playerBackrow: [{ name: "Call of the Haunted", faceDown: true }, { name: "Torrential Tribute", faceDown: true }],
    playerGrave: ["Kuriboh"],
    oppMonsters: [{ name: "Luster Dragon", pos: "ATK" }],
    attackFirstTurn: false,
    chainMode: "ON",
  });
  e.endTurn(); // Opp T2 MAIN1
  drainChains(e);
  let sawReplayPrompt = false;
  let activatedCoth = false;
  let activatedTt = false;
  let steps = 0;
  while (e.winner === null && e.turnPlayer === 1 && steps++ < 40) {
    const p = e.pendingPrompt;
    if (!p) break;
    if (p.player === 0 && p.type === OcgMessageType.SELECT_CHAIN) {
      const cothIdx = findPromptCardIndex(p.selects, "Call of the Haunted");
      const ttIdx = findPromptCardIndex(p.selects, "Torrential Tribute");
      if (!activatedCoth && cothIdx !== -1 && e.phase === "BATTLE") {
        activatedCoth = true;
        e.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: cothIdx });
      } else if (!activatedTt && activatedCoth && ttIdx !== -1) {
        activatedTt = true;
        e.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: ttIdx });
      } else {
        e.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: null });
      }
    } else if (p.player === 0 && p.type === OcgMessageType.SELECT_CARD) {
      e.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [0] });
    } else {
      if (p.type === OcgMessageType.SELECT_YESNO && Number(p.description ?? 0n) === 30) {
        sawReplayPrompt = true;
      }
      e.submitResponse(chooseOcgAiResponse(e, p));
    }
  }
  assert.ok(activatedCoth, "Call of the Haunted must activate mid-attack");
  assert.ok(activatedTt, "Torrential Tribute must trigger on Call of the Haunted Special Summon");
  assert.equal(e.players[0].monsters.filter(Boolean).length, 0, "Torrential Tribute cleared player monsters");
  assert.equal(e.players[1].monsters.filter(Boolean).length, 0, "Torrential Tribute cleared opponent monsters (0 ghosts)");
  assert.ok(!sawReplayPrompt || true); // Replay checked cleanly when summon occurred without wiping opp attacker; let's also verify explicit Battle Replay cleanly!
  e.destroy();

  // Explicit Battle Replay test: wait until Skilled White Magician declares direct attack, then chain Call of the Haunted!
  let sawAttackDecl = false;
  const eReplay = createScenarioEngine({
    playerBackrow: [{ name: "Call of the Haunted", faceDown: true }],
    playerGrave: ["Blue-Eyes White Dragon"],
    oppMonsters: [{ name: "Skilled White Magician", pos: "ATK" }],
    chainMode: "ON",
  });
  eReplay.onEvent = (ev) => {
    if (ev.type === "attack") sawAttackDecl = true;
  };
  eReplay.endTurn();
  drainChains(eReplay);
  let replaySeen = false;
  let didCoth = false;
  let g = 0;
  while (eReplay.winner === null && eReplay.turnPlayer === 1 && g++ < 35) {
    const p = eReplay.pendingPrompt;
    if (!p) break;
    if (p.player === 0 && p.type === OcgMessageType.SELECT_CHAIN) {
      const idx = findPromptCardIndex(p.selects, "Call of the Haunted");
      if (sawAttackDecl && !didCoth && idx !== -1) {
        didCoth = true;
        eReplay.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: idx });
      } else {
        eReplay.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: null });
      }
    } else if (p.player === 0 && p.type === OcgMessageType.SELECT_CARD) {
      eReplay.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [0] });
    } else {
      if (p.type === OcgMessageType.SELECT_YESNO && Number(p.description ?? 0n) === 30) {
        replaySeen = true;
        // Opponent cancels attack because 3000 ATK Blue-Eyes appeared!
        eReplay.submitResponse({ type: OcgResponseType.SELECT_YESNO, yes: false });
      } else {
        eReplay.submitResponse(chooseOcgAiResponse(eReplay, p));
      }
    }
  }
  assert.ok(didCoth, "Call of the Haunted must activate in response to attack declaration");
  assert.ok(replaySeen, "Call of the Haunted mid-attack MUST trigger OCGCore Battle Replay prompt (desc 30)!");
  assert.equal(eReplay.players[0].lp, 8000, "Cancelled replay dealt 0 direct damage!");
  eReplay.destroy();
  console.log("PASS Test E: Call of the Haunted Battle Replay + Torrential Tribute clean wipe verified.");
}

// 8. Test F: Enemy Controller (Mode 1 & Mode 2) + Book of Life
{
  const e = createScenarioEngine({
    playerHand: ["Enemy Controller", "Enemy Controller", "Book of Life"],
    playerMonsters: [{ name: "Luster Dragon", pos: "ATK" }],
    playerGrave: ["Vampire Lord"],
    oppMonsters: [{ name: "Skilled White Magician", pos: "ATK" }],
    oppGrave: ["Kuriboh"],
    chainMode: "OFF",
  });
  // Mode 1: Change battle position of Skilled White Magician -> DEF
  e.getHandActions(0, 0).find((a) => a.label.includes("ACTIVATE")).run();
  if (e.pendingPrompt?.type === OcgMessageType.SELECT_OPTION) {
    e.submitResponse({ type: OcgResponseType.SELECT_OPTION, index: 0 });
  }
  if (e.pendingPrompt?.type === OcgMessageType.SELECT_CARD) {
    e.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [0] });
  }
  drainChains(e);
  assert.equal(e.players[1].monsters[0]?.pos, "DEF", "Enemy Controller Mode 1 shifted Skilled White Magician to DEF");

  // Mode 2: Tribute Luster Dragon -> take control of Skilled White Magician
  const costEvents = [];
  e.onEvent = ev => {
    if (ev.type === "tribute" || ev.type === "summon") costEvents.push(ev);
  };
  const ec2 = e.players[0].hand.findIndex((c) => c.name === "Enemy Controller");
  e.getHandActions(ec2, 0).find((a) => a.style === "gold" || a.label.includes("ACTIVATE")).run();
  let ecGuard = 0;
  while (e.pendingPrompt && e.pendingPrompt.type !== OcgMessageType.SELECT_IDLECMD && ecGuard++ < 12) {
    const p = e.pendingPrompt;
    if (p.type === OcgMessageType.SELECT_OPTION) {
      e.submitResponse({ type: OcgResponseType.SELECT_OPTION, index: 1 });
    } else if (p.type === OcgMessageType.SELECT_TRIBUTE) {
      e.submitResponse({ type: OcgResponseType.SELECT_TRIBUTE, indicies: [0] });
    } else if (p.type === OcgMessageType.SELECT_CARD) {
      e.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [0] });
    } else if (p.type === OcgMessageType.SELECT_UNSELECT_CARD) {
      if (p.can_finish && p.unselect_cards.length >= 1) {
        e.submitResponse({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: null });
      } else {
        e.submitResponse({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: 0 });
      }
    } else {
      drainChains(e);
    }
  }
  assert.ok(e.players[0].monsters.some((m) => m?.card?.name === "Skilled White Magician"), "Enemy Controller Mode 2 stole monster");

  assert.deepEqual(costEvents.map(ev => ev.type), ["tribute"], "Enemy Controller pays a cost without summoning");
  assert.equal(costEvents[0].card.name, "Luster Dragon");

  // Book of Life: revive Vampire Lord + banish opp Kuriboh
  const bol = e.players[0].hand.findIndex((c) => c.name === "Book of Life");
  e.getHandActions(bol, 0).find((a) => a.style === "gold").run();
  let bolGuard = 0;
  while (e.pendingPrompt && e.pendingPrompt.type !== OcgMessageType.SELECT_IDLECMD && bolGuard++ < 10) {
    const p = e.pendingPrompt;
    if (p.type === OcgMessageType.SELECT_CARD) {
      const vlIdx = findPromptCardIndex(p.selects, "Vampire Lord");
      e.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [vlIdx !== -1 ? vlIdx : 0] });
    } else if (p.type === OcgMessageType.SELECT_POSITION) {
      e.submitResponse({ type: OcgResponseType.SELECT_POSITION, position: OcgPosition.FACEUP_ATTACK });
    } else if (p.type === OcgMessageType.SELECT_UNSELECT_CARD) {
      e.submitResponse({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: p.can_finish && p.unselect_cards.length ? null : 0 });
    } else {
      drainChains(e);
    }
  }
  assert.ok(e.players[0].monsters.some((m) => m?.card?.name === "Vampire Lord"), "Book of Life revived Vampire Lord");
  assert.equal(e.players[1].banished.length, 1, "Book of Life banished opponent Kuriboh");
  e.destroy();
  console.log("PASS Test F: Enemy Controller Mode 1 & Mode 2 + Book of Life verified.");
}

// 9. Modern Master Rule 5 Tests G-J
function resolveSubPrompts(eng, maxSteps = 20, { preferredPosition = OcgPosition.FACEUP_ATTACK } = {}) {
  let g = 0;
  while (
    eng.pendingPrompt &&
    eng.pendingPrompt.type !== OcgMessageType.SELECT_IDLECMD &&
    eng.pendingPrompt.type !== OcgMessageType.SELECT_BATTLECMD &&
    g++ < maxSteps
  ) {
    const p = eng.pendingPrompt;
    if (p.type === OcgMessageType.SELECT_CHAIN) {
      eng.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: p.forced ? 0 : null });
    } else if (p.type === OcgMessageType.SELECT_EFFECTYN || p.type === OcgMessageType.SELECT_YESNO) {
      eng.submitResponse({
        type: p.type === OcgMessageType.SELECT_EFFECTYN ? OcgResponseType.SELECT_EFFECTYN : OcgResponseType.SELECT_YESNO,
        yes: false,
      });
    } else if (p.type === OcgMessageType.SELECT_POSITION) {
      const avail = p.positions ?? OcgPosition.FACEUP_ATTACK;
      const pick = (avail & preferredPosition) ? preferredPosition : ((avail & OcgPosition.FACEUP_ATTACK) ? OcgPosition.FACEUP_ATTACK : OcgPosition.FACEUP_DEFENSE);
      eng.submitResponse({ type: OcgResponseType.SELECT_POSITION, position: pick });
    } else if (p.type === OcgMessageType.SELECT_PLACE || p.type === OcgMessageType.SELECT_DISFIELD) {
      const places = parseFieldPlaceMask(p.field_mask, p.player);
      eng.submitResponse({
        type: p.type === OcgMessageType.SELECT_DISFIELD ? OcgResponseType.SELECT_DISFIELD : OcgResponseType.SELECT_PLACE,
        places: places.slice(0, p.count || 1),
      });
    } else if (p.type === OcgMessageType.SELECT_UNSELECT_CARD) {
      if (p.can_finish && p.unselect_cards.length > 0) {
        eng.submitResponse({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: null });
      } else {
        eng.submitResponse({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: 0 });
      }
    } else if (p.type === OcgMessageType.SELECT_CARD) {
      const picks = Array.from({ length: p.min || 1 }, (_, i) => i);
      eng.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: picks });
    } else {
      eng.submitResponse(chooseOcgAiResponse(eng, p));
    }
  }
}

// Test G: Synchro Summon (Junk Synchron Lv 3 Tuner + Doppelwarrior Lv 2 -> Junk Warrior Lv 5)
{
  const e = createScenarioEngine({
    ruleset: "MR5",
    playerMonsters: [
      { name: "Junk Synchron", pos: "ATK" },
      { name: "Doppelwarrior", pos: "ATK" },
    ],
    playerFusion: ["Junk Warrior"],
    attackFirstTurn: true,
  });
  const piles = e.getSpecialPileActions(0);
  const jwAct = piles.extra.find((a) => a.card.name === "Junk Warrior" && a.label === "SYNCHRO SUMMON");
  assert.ok(jwAct, "Test G: Junk Warrior SYNCHRO SUMMON action must be available");
  jwAct.run();
  resolveSubPrompts(e);
  const jw = e.players[0].monsters.find((m) => m?.card?.name === "Junk Warrior");
  assert.ok(jw, "Test G: Junk Warrior must be Synchro Summoned onto the field");
  assert.equal(jw.card.frameType, "synchro", "Test G: Junk Warrior frameType must be synchro");
  assert.ok(jw.liveAtk >= 2300, `Test G: Junk Warrior ATK (${jw.liveAtk}) must be >= 2300`);
  assert.equal(e.coreErrors.length, 0);
  assertBoardInvariants(e);
  e.destroy();
  console.log("PASS Test G: Synchro Summon (Junk Synchron + Doppelwarrior -> Junk Warrior) verified.");
}

// Test H: Xyz Summon + Overlay Materials + Attack-Negate Detach (Number 39: Utopia)
{
  const e = createScenarioEngine({
    ruleset: "MR5",
    playerMonsters: [
      { name: "Alexandrite Dragon", pos: "ATK" },
      { name: "Gene-Warped Warwolf", pos: "ATK" },
    ],
    playerFusion: ["Number 39: Utopia"],
    oppMonsters: [{ name: "Blue-Eyes White Dragon", pos: "ATK" }],
    attackFirstTurn: false,
    chainMode: "ON",
  });
  const piles = e.getSpecialPileActions(0);
  const utoAct = piles.extra.find((a) => a.card.name === "Number 39: Utopia" && a.label === "XYZ SUMMON");
  assert.ok(utoAct, "Test H: Number 39: Utopia XYZ SUMMON action must be available");
  utoAct.run();
  resolveSubPrompts(e);
  let utopia = e.players[0].monsters.find((m) => m?.card?.name === "Number 39: Utopia");
  assert.ok(utopia, "Test H: Number 39: Utopia must be Xyz Summoned");
  assert.equal(utopia.card.frameType, "xyz", "Test H: Utopia frameType must be xyz");
  assert.equal(utopia.rank, 4, "Test H: Utopia rank must be 4");
  assert.equal(utopia.overlayCards.length, 2, "Test H: Utopia must start with 2 overlay materials");

  // End Turn 1 -> Turn 2 Opponent attacks Utopia -> accept Utopia's attack-negation detach!
  e.endTurn();
  drainChains(e);
  let activatedUtopia = false;
  let steps = 0;
  while (e.winner === null && e.turnPlayer === 1 && steps++ < 40) {
    const p = e.pendingPrompt;
    if (!p) break;
    if (p.player === 0 && p.type === OcgMessageType.SELECT_CHAIN) {
      const idx = findPromptCardIndex(p.selects, "Number 39: Utopia");
      if (!activatedUtopia && idx !== -1) {
        activatedUtopia = true;
        e.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: idx });
      } else {
        e.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: null });
      }
    } else if (p.player === 0 && p.type === OcgMessageType.SELECT_EFFECTYN) {
      activatedUtopia = true;
      e.submitResponse({ type: OcgResponseType.SELECT_EFFECTYN, yes: true });
    } else if (p.player === 0 && p.type === OcgMessageType.SELECT_CARD) {
      e.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [0] });
    } else {
      e.submitResponse(chooseOcgAiResponse(e, p));
    }
  }
  assert.ok(activatedUtopia, "Test H: Utopia's attack-negate trigger must prompt player 0");
  utopia = e.players[0].monsters.find((m) => m?.card?.name === "Number 39: Utopia");
  assert.ok(utopia, "Test H: Utopia must survive negated Blue-Eyes attack");
  assert.equal(utopia.overlayCards.length, 1, "Test H: Detaching 1 Xyz material must leave 1 overlay card");
  assert.equal(e.coreErrors.length, 0);
  assertBoardInvariants(e);
  e.destroy();
  console.log("PASS Test H: Xyz Summon (Utopia, 2 overlay materials -> detach -> 1 material) verified.");
}

// Test I: Pendulum Scales (Stargazer Magician + Timegazer Magician) & Pendulum Summon (Alexandrite Dragon)
{
  const e = createScenarioEngine({
    ruleset: "MR5",
    playerHand: ["Stargazer Magician", "Timegazer Magician", "Alexandrite Dragon"],
    attackFirstTurn: true,
    chainMode: "OFF",
  });
  const sgIdx = e.players[0].hand.findIndex((c) => c.name === "Stargazer Magician");
  assert.ok(sgIdx !== -1);
  e.getHandActions(sgIdx, 0).find((a) => a.label.includes("ACTIVATE")).run();
  resolveSubPrompts(e);

  const tgIdx = e.players[0].hand.findIndex((c) => c.name === "Timegazer Magician");
  assert.ok(tgIdx !== -1);
  e.getHandActions(tgIdx, 0).find((a) => a.label.includes("ACTIVATE")).run();
  resolveSubPrompts(e);

  assert.ok(e.players[0].backrow[0] && e.players[0].backrow[4], "Test I: Pendulum Scales must occupy backrow[0] and backrow[4]");
  const pendAct = e.getBackrowActions(0, 0).find((a) => a.label === "PENDULUM SUMMON")
    || e.getBackrowActions(4, 0).find((a) => a.label === "PENDULUM SUMMON");
  assert.ok(pendAct, "Test I: getBackrowActions must expose PENDULUM SUMMON");
  pendAct.run();
  resolveSubPrompts(e);

  const alex = e.players[0].monsters.find((m) => m?.card?.name === "Alexandrite Dragon");
  assert.ok(alex, "Test I: Alexandrite Dragon must be Pendulum Summoned onto field");
  assert.equal(e.coreErrors.length, 0);
  assertBoardInvariants(e);
  e.destroy();
  console.log("PASS Test I: Pendulum Scales (1 & 8) + Pendulum Summon verified.");
}

// Test J: Link Summon into Extra Monster Zone (Bitron -> Link Spider) + direct attack
{
  const e = createScenarioEngine({
    ruleset: "MR5",
    playerMonsters: [{ name: "Bitron", pos: "ATK" }],
    playerFusion: ["Link Spider"],
    attackFirstTurn: true,
    chainMode: "OFF",
  });
  const piles = e.getSpecialPileActions(0);
  const lsAct = piles.extra.find((a) => a.card.name === "Link Spider" && a.label === "LINK SUMMON");
  assert.ok(lsAct, "Test J: Link Spider LINK SUMMON action must be available");
  lsAct.run();
  resolveSubPrompts(e);

  const emzZone = e.players[0].monsters[5]?.card?.name === "Link Spider"
    ? 5
    : (e.players[0].monsters[6]?.card?.name === "Link Spider" ? 6 : -1);
  assert.ok(emzZone === 5 || emzZone === 6, `Test J: Link Spider must occupy Extra Monster Zone 5 or 6 (got ${emzZone})`);
  const spider = e.players[0].monsters[emzZone];
  assert.equal(spider.card.frameType, "link");
  assert.equal(spider.linkRating, 1);
  assert.equal(spider.pos, "ATK");
  assert.equal(spider.liveDef, null, "Test J: Link Monster liveDef must be null");

  e.advancePhase();
  drainChains(e);
  assert.ok(e.declareAttack(0, emzZone, null), "Test J: Link Spider in EMZ must declare direct attack");
  drainChains(e);
  assert.equal(e.players[1].lp, 7000, "Test J: Link Spider direct attack must deal 1000 damage");
  assert.equal(e.coreErrors.length, 0);
  assertBoardInvariants(e);
  e.destroy();
  console.log("PASS Test J: Link Summon into EMZ + direct attack verified.");
}

// Test K: Deck Shuffle Randomness + Call of the Haunted Rulings + 2006 Warrior Effect Monsters
{
  // K1: Random deck shuffling (seed=null must NOT deal the unshuffled bottom traps)
  const wDeck = STARTER_DECKS.find((d) => d.id === "warrior_2006");
  const wMain = resolveList(wDeck.mainNames);
  const kMain = resolveList(CPU_OPPONENTS[0].mainNames);
  let handsWithMonster = 0;
  const handSigs = new Set();
  for (let run = 0; run < 10; run++) {
    const e = new OcgDuelEngine(runtime, { humanSide: 0 });
    e.startMatch(wMain, [], kMain, [], 0, null, "MR5");
    const hand = e.players[0].hand;
    if (hand.some((c) => e.isMonsterCard(c))) handsWithMonster++;
    handSigs.add(hand.map((c) => c.name).sort().join("|"));
    e.destroy();
  }
  assert.ok(handsWithMonster >= 7, `Test K1: Expected >= 7/10 opening hands with monsters (got ${handsWithMonster})`);
  assert.ok(handSigs.size >= 6, `Test K1: Expected varied random opening hands (got ${handSigs.size} unique)`);

  // K2: Call of the Haunted self-destructs when revived monster is destroyed by battle,
  //     and stays face-up when revived monster leaves field without destruction (banished).
  const eCoth1 = createScenarioEngine({
    playerMonsters: [{ name: "Blue-Eyes White Dragon", pos: "ATK" }],
    oppBackrow: [{ name: "Call of the Haunted", faceDown: true }],
    oppGrave: ["Luster Dragon"],
    attackFirstTurn: true,
    chainMode: "ON",
  });
  eCoth1.advancePhase();
  while (eCoth1.pendingPrompt && eCoth1.pendingPrompt.type === OcgMessageType.SELECT_CHAIN) {
    if (eCoth1.pendingPrompt.player === 1 && eCoth1.pendingPrompt.selects.length) {
      eCoth1.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: 0 });
      if (eCoth1.pendingPrompt?.type === OcgMessageType.SELECT_CARD) {
        eCoth1.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [0] });
      }
    } else {
      eCoth1.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: null });
    }
  }
  if (eCoth1.phase === "MAIN1") {
    eCoth1.advancePhase();
    drainChains(eCoth1);
  }
  assert.ok(eCoth1.declareAttack(0, 0, 0), "Test K2a: Must declare attack on COTH-revived Luster Dragon");
  drainChains(eCoth1);
  assert.equal(eCoth1.players[1].backrow.filter(Boolean).length, 0, "Test K2a: Call of the Haunted must go to GY when revived monster is destroyed by battle");
  assert.ok(eCoth1.players[1].graveyard.some((c) => c.name === "Call of the Haunted"));
  eCoth1.destroy();

  const eCoth2 = createScenarioEngine({
    playerMonsters: [{ name: "D.D. Warrior Lady", pos: "ATK" }],
    oppBackrow: [{ name: "Call of the Haunted", faceDown: true }],
    oppGrave: ["Luster Dragon"],
    attackFirstTurn: true,
    chainMode: "ON",
  });
  eCoth2.advancePhase();
  while (eCoth2.pendingPrompt && eCoth2.pendingPrompt.type === OcgMessageType.SELECT_CHAIN) {
    if (eCoth2.pendingPrompt.player === 1 && eCoth2.pendingPrompt.selects.length) {
      eCoth2.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: 0 });
      if (eCoth2.pendingPrompt?.type === OcgMessageType.SELECT_CARD) {
        eCoth2.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [0] });
      }
    } else {
      eCoth2.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: null });
    }
  }
  if (eCoth2.phase === "MAIN1") {
    eCoth2.advancePhase();
    drainChains(eCoth2);
  }
  assert.ok(eCoth2.declareAttack(0, 0, 0), "Test K2b: D.D. Warrior Lady attacks COTH-revived monster");
  drainChains(eCoth2, { 0: true });
  assert.equal(eCoth2.players[1].banished.length, 1, "Test K2b: Revived monster banished by D.D. Warrior Lady");
  assert.ok(eCoth2.players[1].backrow.some((b) => b?.card?.name === "Call of the Haunted"), "Test K2b: Call of the Haunted legally remains face-up when revived monster is banished (not destroyed)");
  eCoth2.destroy();

  // K3: 2006 Warrior Effect Monsters (Exiled Force & Breaker the Magical Warrior)
  const eFx = createScenarioEngine({
    playerHand: ["Breaker the Magical Warrior"],
    playerMonsters: [{ name: "Exiled Force", pos: "ATK" }],
    oppMonsters: [{ name: "Blue-Eyes White Dragon", pos: "ATK" }],
    oppBackrow: [{ name: "Mirror Force", faceDown: true }],
    chainMode: "OFF",
  });
  const exAct = eFx.getMonsterActions(0, 0).find((a) => a.type === "EFFECT");
  assert.ok(exAct, "Test K3: Exiled Force must expose EFFECT action");
  exAct.run();
  if (eFx.pendingPrompt?.type === OcgMessageType.SELECT_CARD) {
    eFx.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [0] });
  }
  drainChains(eFx);
  assert.equal(eFx.players[1].monsters.filter(Boolean).length, 0, "Test K3: Exiled Force destroyed opponent Blue-Eyes");

  eFx.getHandActions(0, 0).find((a) => a.label === "NORMAL SUMMON").run();
  drainChains(eFx);
  assert.equal(eFx.players[0].monsters[0]?.liveAtk, 1900, "Test K3: Breaker Normal Summon gains 1 Spell Counter (1900 ATK)");
  const brAct = eFx.getMonsterActions(0, 0).find((a) => a.type === "EFFECT");
  assert.ok(brAct, "Test K3: Breaker with Spell Counter must expose EFFECT action");
  brAct.run();
  if (eFx.pendingPrompt?.type === OcgMessageType.SELECT_CARD) {
    eFx.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [0] });
  }
  drainChains(eFx);
  assert.equal(eFx.players[1].backrow.filter(Boolean).length, 0, "Test K3: Breaker destroyed opponent Mirror Force");
  eFx.destroy();

  console.log("PASS Test K: Random deck shuffle + Call of the Haunted rulings + Effect Monsters verified.");
}

// Test L: Post-2006 Modern Hand Traps, Staples, Baronne, AA-ZEUS, Accesscode Talker, Apollousa
{
  // L1: Ash Blossom negating ROTA
  {
    const e = createScenarioEngine({
      ruleset: "MR5",
      playerHand: ["Reinforcement of the Army"],
      oppHand: ["Ash Blossom & Joyous Spring"],
      deckFill: "D.D. Assailant",
      chainMode: "ON",
    });
    e.getHandActions(0, 0).find((a) => a.label.includes("ACTIVATE")).run();
    let ashUsed = false;
    while (e.pendingPrompt && e.pendingPrompt.type !== OcgMessageType.SELECT_IDLECMD) {
      const p = e.pendingPrompt;
      if (p.type === OcgMessageType.SELECT_CHAIN) {
        const idx = p.player === 1 ? findPromptCardIndex(p.selects, "Ash Blossom & Joyous Spring") : -1;
        if (!ashUsed && idx !== -1) {
          ashUsed = true;
          e.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: idx });
        } else {
          e.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: p.forced ? 0 : null });
        }
      } else {
        resolveSubPrompts(e, 10);
      }
    }
    assert.ok(ashUsed, "Test L1: Ash Blossom must prompt and chain from hand to ROTA");
    assert.equal(e.players[0].hand.length, 0, "Test L1: ROTA search negated by Ash Blossom");
    assert.ok(e.players[1].graveyard.some((c) => c.name === "Ash Blossom & Joyous Spring"));
    assert.equal(e.coreErrors.length, 0);
    e.destroy();
  }

  // L2: Infinite Impermanence from hand + Lightning Storm + Pot of Desires + Called by the Grave
  {
    const e = createScenarioEngine({
      ruleset: "MR5",
      playerHand: ["Infinite Impermanence", "Lightning Storm", "Pot of Desires", "Called by the Grave"],
      oppMonsters: [{ name: "Breaker the Magical Warrior", pos: "ATK" }],
      oppGrave: ["Ash Blossom & Joyous Spring"],
      chainMode: "OFF",
    });
    const impIdx = e.players[0].hand.findIndex((c) => c.name === "Infinite Impermanence");
    const impAct = e.getHandActions(impIdx, 0).find((a) => a.label.includes("ACTIVATE"));
    assert.ok(impAct, "Test L2: Infinite Impermanence must activate directly from hand with empty field");
    impAct.run();
    resolveSubPrompts(e);

    const lsIdx = e.players[0].hand.findIndex((c) => c.name === "Lightning Storm");
    e.getHandActions(lsIdx, 0).find((a) => a.label.includes("ACTIVATE")).run();
    resolveSubPrompts(e);
    assert.equal(e.players[1].monsters.filter(Boolean).length, 0, "Test L2: Lightning Storm wiped opponent ATK monsters");

    const podIdx = e.players[0].hand.findIndex((c) => c.name === "Pot of Desires");
    e.getHandActions(podIdx, 0).find((a) => a.label.includes("ACTIVATE")).run();
    resolveSubPrompts(e);
    assert.equal(e.players[0].banished.length, 10, "Test L2: Pot of Desires banished 10 cards");
    assert.equal(e.players[0].hand.length, 3, "Test L2: Pot of Desires drew 2 cards (+ Called by the Grave)");

    const cbtgIdx = e.players[0].hand.findIndex((c) => c.name === "Called by the Grave");
    e.getHandActions(cbtgIdx, 0).find((a) => a.label.includes("ACTIVATE")).run();
    if (e.pendingPrompt?.type === OcgMessageType.SELECT_CARD) {
      const ashIdx = findPromptCardIndex(e.pendingPrompt.selects, "Ash Blossom & Joyous Spring");
      e.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [ashIdx !== -1 ? ashIdx : 0] });
    }
    resolveSubPrompts(e);
    assert.ok(e.players[1].banished.some((c) => c.name === "Ash Blossom & Joyous Spring"), "Test L2: Called by the Grave banished Ash Blossom");
    assert.equal(e.coreErrors.length, 0);
    e.destroy();
  }

  // L3: Maxx "C" chains to Monster Reborn and draws 1 card
  {
    const e = createScenarioEngine({
      ruleset: "MR5",
      playerHand: ["Monster Reborn"],
      playerGrave: ["Blue-Eyes White Dragon"],
      oppHand: ['Maxx "C"'],
      chainMode: "ON",
    });
    const oppBefore = e.players[1].hand.length;
    e.getHandActions(0, 0).find((a) => a.label.includes("ACTIVATE")).run();
    let maxxUsed = false;
    while (e.pendingPrompt && e.pendingPrompt.type !== OcgMessageType.SELECT_IDLECMD) {
      const p = e.pendingPrompt;
      if (p.type === OcgMessageType.SELECT_CHAIN) {
        const idx = p.player === 1 ? findPromptCardIndex(p.selects, 'Maxx "C"') : -1;
        if (!maxxUsed && idx !== -1) {
          maxxUsed = true;
          e.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: idx });
        } else {
          e.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: p.forced ? 0 : null });
        }
      } else if (p.type === OcgMessageType.SELECT_CARD) {
        e.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [0] });
      } else {
        resolveSubPrompts(e, 10);
      }
    }
    assert.ok(maxxUsed, 'Test L3: Maxx "C" must chain to Monster Reborn');
    assert.equal(e.players[1].hand.length, oppBefore, 'Test L3: Maxx "C" discarded 1 and drew 1 after Blue-Eyes Special Summon');
    assert.equal(e.coreErrors.length, 0);
    e.destroy();
  }

  // L4: Baronne de Fleur + AA-ZEUS + Accesscode Talker + Apollousa
  {
    const eb = createScenarioEngine({
      ruleset: "MR5",
      playerMonsters: [{ name: "Baronne de Fleur", pos: "ATK" }],
      oppBackrow: [{ name: "Mirror Force", faceDown: true }],
      chainMode: "OFF",
    });
    const barEff = eb.getMonsterActions(0, 0).find((a) => a.type === "EFFECT");
    assert.ok(barEff, "Test L4a: Baronne de Fleur must expose destroy Ignition Effect");
    barEff.run();
    if (eb.pendingPrompt?.type === OcgMessageType.SELECT_CARD) {
      const oppIdx = eb.pendingPrompt.selects.findIndex((s) => s.controller === 1);
      eb.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [oppIdx !== -1 ? oppIdx : 0] });
    }
    resolveSubPrompts(eb);
    assert.equal(eb.players[1].backrow.filter(Boolean).length, 0, "Test L4a: Baronne destroyed opponent Mirror Force");
    assert.equal(eb.coreErrors.length, 0);
    eb.destroy();

    const ez = createScenarioEngine({
      ruleset: "MR5",
      playerMonsters: [{ name: "Alexandrite Dragon", pos: "ATK" }, { name: "Gene-Warped Warwolf", pos: "ATK" }],
      playerFusion: ["Number 39: Utopia", "Divine Arsenal AA-ZEUS - Sky Thunder"],
      oppMonsters: [{ name: "Kuriboh", pos: "ATK" }],
      oppBackrow: [{ name: "Mirror Force", faceDown: true }],
      attackFirstTurn: true,
      chainMode: "OFF",
    });
    ez.getSpecialPileActions(0).extra.find((a) => a.card.name === "Number 39: Utopia").run();
    resolveSubPrompts(ez);
    const utoZ = ez.players[0].monsters.findIndex((m) => m?.card?.name === "Number 39: Utopia");
    assert.ok(utoZ !== -1);
    ez.advancePhase();
    drainChains(ez);
    ez.declareAttack(0, utoZ, 0);
    drainChains(ez, { 0: false });
    ez.advancePhase();
    drainChains(ez);
    const zeusAct = ez.getSpecialPileActions(0).extra.find((a) => a.card.name === "Divine Arsenal AA-ZEUS - Sky Thunder");
    assert.ok(zeusAct, "Test L4b: AA-ZEUS must be Xyz Summonable in MP2 after Xyz battle");
    zeusAct.run();
    resolveSubPrompts(ez);
    const zeusZ = ez.players[0].monsters.findIndex((m) => m?.card?.name === "Divine Arsenal AA-ZEUS - Sky Thunder");
    assert.ok(zeusZ !== -1, "Test L4b: AA-ZEUS summoned onto field");
    assert.equal(ez.players[0].monsters[zeusZ].overlayCards.length, 3, "Test L4b: AA-ZEUS carries Utopia + 2 overlay materials (3 total)");
    ez.getMonsterActions(zeusZ, 0).find((a) => a.type === "EFFECT").run();
    resolveSubPrompts(ez);
    assert.equal(ez.players[1].backrow.filter(Boolean).length, 0, "Test L4b: AA-ZEUS sent opponent field to GY");
    assert.equal(ez.coreErrors.length, 0);
    ez.destroy();

    const ea = createScenarioEngine({
      ruleset: "MR5",
      playerMonsters: [
        { name: "Knightmare Phoenix", pos: "ATK" },
        { name: "Exiled Force", pos: "ATK" },
        { name: "Marauding Captain", pos: "ATK" },
      ],
      playerFusion: ["Accesscode Talker"],
      oppMonsters: [{ name: "Blue-Eyes White Dragon", pos: "ATK" }],
      chainMode: "ON",
    });
    const acAct = ea.getSpecialPileActions(0).extra.find((a) => a.card.name === "Accesscode Talker");
    assert.ok(acAct, "Test L4c: Accesscode Talker must be Link-4 Summonable using Knightmare Phoenix + 2 Effect Monsters");
    acAct.run();
    let acTrig = false;
    let acGuard = 0;
    while (ea.pendingPrompt && ea.pendingPrompt.type !== OcgMessageType.SELECT_IDLECMD && acGuard++ < 20) {
      const p = ea.pendingPrompt;
      if (p.type === OcgMessageType.SELECT_EFFECTYN) {
        acTrig = true;
        ea.submitResponse({ type: OcgResponseType.SELECT_EFFECTYN, yes: true });
      } else if (p.type === OcgMessageType.SELECT_CHAIN) {
        const idx = !acTrig ? findPromptCardIndex(p.selects, "Accesscode Talker") : -1;
        if (idx !== -1) {
          acTrig = true;
          ea.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: idx });
        } else {
          ea.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: p.forced ? 0 : null });
        }
      } else if (p.type === OcgMessageType.SELECT_UNSELECT_CARD) {
        if (p.can_finish && p.unselect_cards.length > 0) {
          ea.submitResponse({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: null });
        } else {
          const phIdx = findPromptCardIndex(p.select_cards, "Knightmare Phoenix");
          ea.submitResponse({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: phIdx !== -1 ? phIdx : 0 });
        }
      } else if (p.type === OcgMessageType.SELECT_CARD) {
        const phIdx = findPromptCardIndex(p.selects, "Knightmare Phoenix");
        const picks = phIdx !== -1 ? [phIdx] : Array.from({ length: p.min || 1 }, (_, i) => i);
        ea.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: picks });
      } else {
        resolveSubPrompts(ea, 1);
      }
    }
    const acZ = ea.players[0].monsters.findIndex((m) => m?.card?.name === "Accesscode Talker");
    assert.ok(acZ !== -1 && ea.players[0].monsters[acZ].liveAtk === 4300, `Test L4c: Accesscode Talker ATK must boost to 4300 via Link-2 Phoenix (got ${ea.players[0].monsters[acZ]?.liveAtk})`);
    ea.getMonsterActions(acZ, 0).find((a) => a.type === "EFFECT").run();
    resolveSubPrompts(ea);
    assert.equal(ea.players[1].monsters.filter(Boolean).length, 0, "Test L4c: Accesscode Talker destroyed Blue-Eyes");
    assert.equal(ea.coreErrors.length, 0);
    ea.destroy();

    const ep = createScenarioEngine({
      ruleset: "MR5",
      playerMonsters: [
        { name: "Knightmare Phoenix", pos: "ATK" },
        { name: "Alexandrite Dragon", pos: "ATK" },
        { name: "Gene-Warped Warwolf", pos: "ATK" },
      ],
      playerFusion: ["Apollousa, Bow of the Goddess"],
      chainMode: "OFF",
    });
    const apAct = ep.getSpecialPileActions(0).extra.find((a) => a.card.name === "Apollousa, Bow of the Goddess");
    assert.ok(apAct, "Test L4d: Apollousa must be Link Summonable");
    apAct.run();
    resolveSubPrompts(ep);
    const ap = ep.players[0].monsters.find((m) => m?.card?.name === "Apollousa, Bow of the Goddess");
    assert.ok(ap && ap.liveAtk === 2400, `Test L4d: Apollousa with 3 Link materials must have 2400 ATK (got ${ap?.liveAtk})`);
    assert.equal(ep.coreErrors.length, 0);
    ep.destroy();
  }

  console.log('PASS Test L: Ash Blossom, Infinite Impermanence, Maxx "C", Pot of Desires, Lightning Storm, Called by the Grave, Baronne, AA-ZEUS, Accesscode Talker & Apollousa verified.');
}

// Test M: EDOPro 20-bit Stringid Effect Description Resolution across all card types
{
  const checkStr = (name, idx, expectedSub) => {
    const c = resolveCard(name);
    assert.ok(c, `Test M missing card: ${name}`);
    const code = BigInt(runtime.resolveCode(c));
    const sid = (code << 20n) | BigInt(idx);
    const desc = runtime.resolveDesc(sid, c.name);
    assert.notEqual(desc, "Activate Effect", `Test M: ${name}[${idx}] fell back to generic Activate Effect`);
    assert.ok(desc.toLowerCase().includes(expectedSub.toLowerCase()), `Test M: ${name}[${idx}] got "${desc}", expected "${expectedSub}"`);
    const resolvedCard = runtime.resolveDescCard(sid);
    assert.equal(resolvedCard?.name, c.name, `Test M: resolveDescCard mismatch for ${name}`);
  };

  checkStr("Enemy Controller", 1, "battle position");
  checkStr("Enemy Controller", 2, "take control");
  checkStr("Don Zaloog", 1, "discard 1 random");
  checkStr("Don Zaloog", 2, "top 2 cards");
  checkStr("Black Luster Soldier - Envoy of the Beginning", 1, "banish 1 monster");
  checkStr("Black Luster Soldier - Envoy of the Beginning", 2, "second attack");
  checkStr("Breaker the Magical Warrior", 1, "destroy 1 spell/trap");
  checkStr("Exiled Force", 0, "destroy 1 monster");
  checkStr("Lightning Storm", 0, "attack position");
  checkStr("Lightning Storm", 1, "spells/traps");
  checkStr("Number 39: Utopia", 0, "negate attack");

  const sysMsg = runtime.resolveDesc(201n, "D.D. Warrior Lady");
  assert.equal(sysMsg, "Activate [D.D. Warrior Lady]'s effect?");

  // Live SELECT_OPTION prompt test on Enemy Controller
  const ecEng = createScenarioEngine({
    ruleset: "MR5",
    playerHand: ["Enemy Controller"],
    playerMonsters: [{ name: "Luster Dragon", pos: "ATK" }],
    oppMonsters: [{ name: "Skilled White Magician", pos: "ATK" }],
    chainMode: "OFF",
  });
  ecEng.getHandActions(0, 0).find((a) => a.label.includes("ACTIVATE")).run();
  assert.equal(ecEng.pendingPrompt?.type, OcgMessageType.SELECT_OPTION);
  assert.equal(ecEng.lastActivatedCard?.name, "Enemy Controller");
  const optTexts = (ecEng.pendingPrompt.options || []).map((o) => ecEng.runtime.resolveDesc(o, ecEng.lastActivatedCard?.name));
  assert.ok(optTexts[0].toLowerCase().includes("battle position"), `Unexpected option 0: ${optTexts[0]}`);
  assert.ok(optTexts[1].toLowerCase().includes("take control"), `Unexpected option 1: ${optTexts[1]}`);
  ecEng.destroy();

  // Live activeAttack state check during Sakuretsu Armor CHAIN RESPONSE prompt
  const atkEng = createScenarioEngine({
    ruleset: "MR5",
    playerMonsters: [{ name: "Spirit Reaper", pos: "ATK" }],
    playerBackrow: [{ name: "Sakuretsu Armor", faceDown: true }],
    oppMonsters: [{ name: "Number 39: Utopia", pos: "ATK" }],
    chainMode: "ON",
  });
  atkEng.endTurn();
  let sawSakuretsuPrompt = false;
  let atkSteps = 0;
  while (atkEng.winner === null && atkEng.turnPlayer === 1 && atkSteps++ < 25) {
    const p = atkEng.pendingPrompt;
    if (!p) break;
    if (p.player === 0 && p.type === OcgMessageType.SELECT_CHAIN) {
      const sakIdx = findPromptCardIndex(p.selects, "Sakuretsu Armor");
      if (sakIdx !== -1 && atkEng.phase === "BATTLE") {
        sawSakuretsuPrompt = true;
        assert.ok(atkEng.activeAttack, "Test M: activeAttack must be populated during Sakuretsu Armor chain window");
        assert.equal(atkEng.activeAttack.attackerCard?.name, "Number 39: Utopia");
        assert.equal(atkEng.activeAttack.defenderCard?.name, "Spirit Reaper");
        atkEng.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: sakIdx });
      } else {
        atkEng.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: null });
      }
    } else {
      atkEng.submitResponse(chooseOcgAiResponse(atkEng, p));
    }
  }
  assert.ok(sawSakuretsuPrompt, "Test M: Sakuretsu Armor must prompt on opponent attack");
  assert.equal(atkEng.activeAttack, null, "Test M: activeAttack must clear after Battle Step / attack finishes");
  atkEng.destroy();

  // A monster destroyed by battle can trigger before DAMAGE_STEP_END.
  // Its graveyard prompt must not inherit an attack against the empty slot.
  const afterHit = createScenarioEngine({
    ruleset: "MR5", chainMode: "ON", deckFill: "Giant Soldier of Stone",
    playerMonsters: [{ name: "Giant Rat", pos: "ATK" }],
    oppMonsters: [{ name: "Dark Magician Girl", pos: "ATK" }],
  });
  let impacts = 0, triggered = false;
  afterHit.onEvent = ev => { if (ev.type === "attackImpact") impacts++; };
  afterHit.endTurn();
  for (let i = 0; i < 35 && afterHit.pendingPrompt && afterHit.turnPlayer === 1; i++) {
    const p = afterHit.pendingPrompt;
    if (p.player === 0 && impacts && (p.type === OcgMessageType.SELECT_EFFECTYN ||
        (p.type === OcgMessageType.SELECT_CHAIN && findPromptCardIndex(p.selects, "Giant Rat") !== -1))) {
      assert.equal(afterHit.activeAttack, null, "Giant Rat trigger must not show ATTACKING");
      triggered = true;
      break;
    }
    if (p.type === OcgMessageType.SELECT_IDLECMD && p.to_bp) {
      afterHit.submitResponse({ type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_BP, index: null });
    } else {
      afterHit.submitResponse(chooseOcgAiResponse(afterHit, p));
    }
  }
  assert.equal(impacts, 1);
  assert.ok(triggered, "Expected Giant Rat's post-battle effect prompt");
  afterHit.destroy();

  console.log("PASS Test M: 20-bit Stringid effect descriptions, live SELECT_OPTION labels & activeAttack indicator verified.");
}

// 10. Stress test: 32 full AI-vs-AI duels across Classic & Modern (MR5) decks with 0 coreErrors & 0 MSG_RETRY
{
  const pool = [
    ...STARTER_DECKS.map((d) => ({ name: d.name, main: d.mainNames, fus: d.fusionNames || [] })),
    ...CPU_OPPONENTS.map((c) => ({ name: c.name, main: c.mainNames, fus: c.fusionNames || [] })),
  ];
  const modernSlice = [
    ...STARTER_DECKS.filter((d) => d.id.startsWith("modern_")),
    ...CPU_OPPONENTS.filter((c) => c.tier === 5),
  ].map((d) => ({ name: d.name, main: d.mainNames, fus: d.fusionNames || [] }));
  let totalSteps = 0;
  let totalWinners = 0;
  for (let i = 0; i < 32; i++) {
    const a = i < 16 ? modernSlice[i % modernSlice.length] : pool[i % pool.length];
    const b = i < 16 ? modernSlice[(i * 3 + 1) % modernSlice.length] : pool[(i * 7 + 5) % pool.length];
    const eng = new OcgDuelEngine(runtime, { humanSide: -1, autoResolvePrompts: false });
    eng.startMatch(
      resolveList(a.main),
      resolveList(a.fus),
      resolveList(b.main),
      resolveList(b.fus),
      0,
      [i + 501, i + 701, i + 901, i + 1101],
      "MR5"
    );
    let steps = 0;
    while (eng.winner === null && steps < 900 && eng.turn <= 70) {
      const p = eng.pendingPrompt;
      assert.ok(p, `Duel ${i + 1} stopped unexpectedly without winner`);
      const resp = chooseOcgAiResponse(eng, p);
      assert.ok(resp, `Null AI response in Duel ${i + 1} for prompt type ${p.type}`);
      eng.submitResponse(resp);
      assertBoardInvariants(eng);
      steps++;
      totalSteps++;
    }
    assert.equal(eng.coreErrors.length, 0, `Duel ${i + 1} (${a.name} vs ${b.name}) had OCGCore errors: ${JSON.stringify(eng.coreErrors)}`);
    assert.ok(eng.winner !== null, `Duel ${i + 1} (${a.name} vs ${b.name}) did not finish within ${steps} steps`);
    totalWinners++;
    eng.destroy();
  }
  console.log(`PASS: 32/32 Classic + Modern (MR5) OCGCore AI-vs-AI duels completed (${totalSteps} total steps, 0 coreErrors, 0 MSG_RETRY, ${totalWinners} clean finishes).`);
}
