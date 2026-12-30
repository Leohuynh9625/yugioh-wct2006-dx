import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

import {
  CPU_OPPONENTS,
  buildCardLookup,
  resolveCardByName,
} from "../public/js/data/presets.js";
import {
  loadOcgRuntime,
  OcgDuelEngine,
  OcgDuelMode,
  OcgLocation,
  OcgMessageType,
  OcgPosition,
  OcgResponseType,
  SelectBattleCMDAction,
  SelectIdleCMDAction,
} from "../public/js/engine/ocg_engine.js";
import { OcgCoreInternal } from "../public/js/vendor/ocgcore/index.js";
import {
  chooseOcgAiResponse,
  evaluateStrategicBoard,
} from "../public/js/engine/ocg_ai.js";
import { scoreSearchPosition } from "../public/js/engine/ai_search.js";
import {
  resolveBossAiConfig,
  getTacticalModifiers,
} from "../public/js/engine/boss_profiles.js";
import { analyzeDeck, planBonus } from "../public/js/engine/ai_deck_plan.js";

function readScriptsZip(zipPath) {
  const buf = fs.readFileSync(zipPath);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  assert.ok(eocdOffset !== -1, `Invalid ZIP: ${zipPath}`);
  const total = buf.readUInt16LE(eocdOffset + 10);
  let pos = buf.readUInt32LE(eocdOffset + 16);
  const out = {};
  for (let i = 0; i < total; i++) {
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const lfhOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
    pos += 46 + nameLen + extraLen + commentLen;
    const ds = lfhOffset + 30 + buf.readUInt16LE(lfhOffset + 26) + buf.readUInt16LE(lfhOffset + 28);
    const sl = buf.subarray(ds, ds + compSize);
    out[name] = method === 0 ? sl.toString("utf8") : zlib.inflateRawSync(sl).toString("utf8");
  }
  return out;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const wasmBinary = new Uint8Array(fs.readFileSync(path.join(rootDir, "public/js/vendor/ocgcore/ocgcore.sync.wasm")));
const cards = JSON.parse(fs.readFileSync(path.join(rootDir, "data/all_cards.json"), "utf8"));
const ocgCards = JSON.parse(fs.readFileSync(path.join(rootDir, "data/ocg_cards_full.json"), "utf8"));
const ocgScripts = readScriptsZip(path.join(rootDir, "data/ocg_scripts.zip"));
const ocgStrings = JSON.parse(fs.readFileSync(path.join(rootDir, "data/ocg_strings.json"), "utf8"));

const { byId, byName } = buildCardLookup(cards);
const runtime = await loadOcgRuntime({ wasmBinary, ocgCards, ocgScripts, ocgStrings, byId, byName });

function findCard(name) {
  const c = resolveCardByName(byName, name);
  if (c) return c;
  const hit = Object.values(ocgCards.cards).find((x) => x.name === name);
  assert.ok(hit, `Card not found in database: ${name}`);
  return runtime.toWctCard(hit.code);
}
const findList = (names) => (names || []).map(findCard);

function getWasmCallbacks() {
  return runtime.lib[OcgCoreInternal].callbacks.size;
}

function buildCustomBoardDuel({
  p0Profile = { name: "Apex-T6", tier: 6, bossProfile: "Apex" },
  p1Profile = { name: "Standard-T4", tier: 4, bossProfile: "Standard" },
  p0Lp = 8000,
  p1Lp = 8000,
  p0Deck = Array(15).fill("Kuriboh"),
  p1Deck = Array(15).fill("Kuriboh"),
  p0Extra = [],
  p1Extra = [],
  p0Hand = [],
  p1Hand = [],
  p0Grave = [],
  p1Grave = [],
  p0Monsters = [],
  p1Monsters = [],
  p0Backrow = [],
  p1Backrow = [],
  p0Field = null,
  p1Field = null,
  canBattleTurn1 = true,
  seed = [20261, 20262, 20263, 20264],
  aiSearchMs = undefined,
} = {}) {
  const opts = {
    humanSide: -1,
    p0Name: p0Profile?.name || "AI-0",
    p1Name: p1Profile?.name || "AI-1",
    p0AiProfile: p0Profile,
    p1AiProfile: p1Profile,
  };
  if (aiSearchMs !== undefined) opts.aiSearchMs = aiSearchMs;
  const eng = new OcgDuelEngine(runtime, opts);

  const p0PlanPool = findList([
    ...p0Deck, ...p0Hand, ...p0Grave,
    ...p0Monsters.map((m) => m.name),
    ...(p0Field ? [p0Field.name] : []),
    ...p0Backrow.map((b) => b.name),
  ]);
  const p0ExtraCards = findList(p0Extra);
  const p1PlanPool = findList([
    ...p1Deck, ...p1Hand, ...p1Grave,
    ...p1Monsters.map((m) => m.name),
    ...(p1Field ? [p1Field.name] : []),
    ...p1Backrow.map((b) => b.name),
  ]);
  const p1ExtraCards = findList(p1Extra);
  eng.aiPlans = [analyzeDeck(p0PlanPool, p0ExtraCards), analyzeDeck(p1PlanPool, p1ExtraCards)];

  let flags = (OcgDuelMode.MODE_MR5 & ~OcgDuelMode.FIRST_TURN_DRAW) | OcgDuelMode.PSEUDO_SHUFFLE;
  if (canBattleTurn1) flags |= OcgDuelMode.ATTACK_FIRST_TURN;

  eng._initDuelHandle({
    flags,
    team1Lp: p0Lp,
    team2Lp: p1Lp,
    team1Draw: 0,
    team2Draw: 0,
    seed,
  });

  const placements = [];
  const place = (team, cardName, loc, seq, pos) => {
    const c = findCard(cardName);
    const code = runtime.resolveCode(c);
    assert.ok(code > 0, `Invalid code for ${cardName}`);
    const spec = { team, duelist: 0, code, controller: team, location: loc, sequence: seq, position: pos };
    placements.push(spec);
    eng.lib.duelNewCard(eng.handle, spec);
  };

  p0Deck.forEach((n) => place(0, n, OcgLocation.DECK, 1, OcgPosition.FACEDOWN_DEFENSE));
  p1Deck.forEach((n) => place(1, n, OcgLocation.DECK, 1, OcgPosition.FACEDOWN_DEFENSE));
  p0Extra.forEach((n) => place(0, n, OcgLocation.EXTRA, 0, OcgPosition.FACEDOWN_DEFENSE));
  p1Extra.forEach((n) => place(1, n, OcgLocation.EXTRA, 0, OcgPosition.FACEDOWN_DEFENSE));
  p0Grave.forEach((n) => place(0, n, OcgLocation.GRAVE, 0, OcgPosition.FACEUP_ATTACK));
  p1Grave.forEach((n) => place(1, n, OcgLocation.GRAVE, 0, OcgPosition.FACEUP_ATTACK));
  p0Hand.forEach((n) => place(0, n, OcgLocation.HAND, 0, OcgPosition.FACEDOWN_DEFENSE));
  p1Hand.forEach((n) => place(1, n, OcgLocation.HAND, 0, OcgPosition.FACEDOWN_DEFENSE));

  const preXyzSummons = [];
  const placeMonsters = (team, list) => {
    let nextFreeSeq = 0;
    const usedSeqs = new Set(list.filter((m) => m.zone !== undefined).map((m) => m.zone));
    const allocSeq = () => {
      while (usedSeqs.has(nextFreeSeq)) nextFreeSeq++;
      usedSeqs.add(nextFreeSeq);
      return nextFreeSeq;
    };
    list.forEach((m) => {
      if (Array.isArray(m.materials) && m.materials.length >= 2 && team === 0) {
        place(team, m.name, OcgLocation.EXTRA, 0, OcgPosition.FACEDOWN_DEFENSE);
        for (const matName of m.materials) {
          const matSeq = allocSeq();
          place(team, matName, OcgLocation.MZONE, matSeq, OcgPosition.FACEUP_ATTACK);
        }
        preXyzSummons.push({ name: m.name, pos: m.pos || "ATK", expectedMats: m.materials.length });
        return;
      }
      const seq = m.zone ?? allocSeq();
      usedSeqs.add(seq);
      const pos = m.faceDown
        ? OcgPosition.FACEDOWN_DEFENSE
        : (m.pos === "DEF" ? OcgPosition.FACEUP_DEFENSE : OcgPosition.FACEUP_ATTACK);
      place(team, m.name, OcgLocation.MZONE, seq, pos);
    });
  };
  placeMonsters(0, p0Monsters);
  placeMonsters(1, p1Monsters);

  const placeBackrow = (team, list, fieldSpec) => {
    list.forEach((b, i) => {
      const seq = b.zone ?? i;
      const pos = b.faceDown ? OcgPosition.FACEDOWN_DEFENSE : OcgPosition.FACEUP_ATTACK;
      place(team, b.name, OcgLocation.SZONE, seq, pos);
    });
    if (fieldSpec) {
      const pos = fieldSpec.faceDown ? OcgPosition.FACEDOWN_DEFENSE : OcgPosition.FACEUP_ATTACK;
      place(team, fieldSpec.name, OcgLocation.FZONE, 0, pos);
    }
  };
  placeBackrow(0, p0Backrow, p0Field);
  placeBackrow(1, p1Backrow, p1Field);

  eng._duelInitSpec = {
    flags,
    team1Lp: p0Lp,
    team2Lp: p1Lp,
    team1Draw: 0,
    team2Draw: 0,
    seed: eng._activeSeed,
    sideFlip: 0,
    placements,
  };
  eng.ruleset = "MR5";
  eng.lib.startDuel(eng.handle);
  eng._pumpUntilStop();
  let guard = 0;
  while (
    guard++ < 20 &&
    eng.pendingPrompt &&
    eng.pendingPrompt.type !== OcgMessageType.SELECT_IDLECMD &&
    eng.winner === null
  ) {
    const pr = eng.pendingPrompt;
    if (pr.type === OcgMessageType.SELECT_CHAIN && !pr.forced) {
      eng.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: null });
    } else {
      eng.submitResponse(eng._buildSafeCpuFallback(pr, 0));
    }
  }
  eng._syncBoardFromCore();

  // Execute any setup Xyz Summons so overlay units are authentically attached by OCGCore.
  for (const xyz of preXyzSummons) {
    const spList = eng.pendingPrompt?.special_summons || [];
    const spIdx = spList.findIndex((s) => runtime.toWctCard(s.code)?.name === xyz.name);
    assert.ok(spIdx !== -1, `Setup failed: cannot Xyz Summon ${xyz.name}`);
    eng.submitResponse({ type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_SPECIAL_SUMMON, index: spIdx });
    let sGuard = 0;
    while (sGuard++ < 15 && eng.pendingPrompt && eng.pendingPrompt.type !== OcgMessageType.SELECT_IDLECMD) {
      const pr = eng.pendingPrompt;
      if (pr.type === OcgMessageType.SELECT_POSITION) {
        const pos = xyz.pos === "DEF" ? OcgPosition.FACEUP_DEFENSE : OcgPosition.FACEUP_ATTACK;
        eng.submitResponse({ type: OcgResponseType.SELECT_POSITION, position: (pr.positions & pos) ? pos : OcgPosition.FACEUP_ATTACK });
      } else if (pr.type === OcgMessageType.SELECT_CARD) {
        const count = Math.max(1, pr.min || xyz.expectedMats);
        eng.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: Array.from({ length: count }, (_, i) => i) });
      } else if (pr.type === OcgMessageType.SELECT_UNSELECT_CARD) {
        const chosenLen = (pr.unselect_cards || []).length;
        if (pr.can_finish && chosenLen >= xyz.expectedMats) {
          eng.submitResponse({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: null });
        } else {
          eng.submitResponse({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: 0 });
        }
      } else if (pr.type === OcgMessageType.SELECT_CHAIN && !pr.forced) {
        eng.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: null });
      } else {
        eng.submitResponse(eng._buildSafeCpuFallback(pr, 0));
      }
    }
    eng._syncBoardFromCore();
  }

  return eng;
}

function runAiTurn(eng, maxSteps = 45) {
  const startTurn = eng.turn;
  const actions = [];
  for (let i = 0; i < maxSteps && eng.winner === null && eng.turn === startTurn; i++) {
    const p = eng.pendingPrompt;
    if (!p) break;
    const r = chooseOcgAiResponse(eng, p);
    assert.ok(r, `AI returned null response for prompt type ${p.type}`);
    actions.push({ phase: eng.phase, type: p.type, player: p.player, resp: r });
    eng.submitResponse(r);
  }
  return actions;
}

const annaProfile = CPU_OPPONENTS.find((c) => c.id === "cpu_t5_anna_kaboom");
const zaneProfile = CPU_OPPONENTS.find((c) => c.id === "cpu_t6_cyber_infinity");
const initialWasmCallbacks = getWasmCallbacks();

// ============================================================================
// GROUP 1: BOARD PRESERVATION
// ============================================================================
{
  // 1a. Do not sacrifice strong Boss board into weaker Extra Deck monster or disadvantageous board wipe
  const eng = buildCustomBoardDuel({
    p0Monsters: [
      { name: "Baronne de Fleur", pos: "ATK" },
      { name: "Chaos Angel", pos: "ATK" },
    ],
    p0Hand: ["Dark Hole"],
    p0Extra: ["Knightmare Phoenix", "S:P Little Knight"],
    p1Monsters: [{ name: "Kuriboh", pos: "ATK" }],
    canBattleTurn1: false,
  });
  const board = evaluateStrategicBoard(eng, 0);
  assert.equal(board.strategicState, "WINNING");
  const resp = chooseOcgAiResponse(eng, eng.pendingPrompt);
  assert.equal(resp.action, SelectIdleCMDAction.TO_EP, `1a: Expected TO_EP preserving Baronne+Chaos Angel, got ${JSON.stringify(resp)}`);
  eng.destroy();

  // 1b. STATUS_DISABLED awareness: Skill Drain negates Baronne de Fleur on field -> disabled === true,
  // ownLiveNegates drops to 0, and tacticalBonus drops to 0 so AI knows its negate is offline!
  const engLive = buildCustomBoardDuel({
    p0Monsters: [{ name: "Baronne de Fleur", pos: "ATK" }],
    p1Monsters: [{ name: "Blue-Eyes White Dragon", pos: "ATK" }],
    canBattleTurn1: false,
  });
  const liveEval = evaluateStrategicBoard(engLive, 0);
  assert.equal(engLive.players[0].monsters[0].disabled, false, "1b: Un-negated Baronne must have disabled === false");
  assert.ok(liveEval.ownLiveNegates >= 1, "1b: Active Baronne must contribute live negate");
  assert.ok(liveEval.ownTacticalBonus >= 1300, "1b: Active Baronne must carry high tacticalBonus");
  engLive.destroy();

  const engNeg = buildCustomBoardDuel({
    p0Monsters: [{ name: "Baronne de Fleur", pos: "ATK" }],
    p1Monsters: [{ name: "Blue-Eyes White Dragon", pos: "ATK" }],
    p1Backrow: [{ name: "Skill Drain", faceDown: false }],
    canBattleTurn1: false,
  });
  const negEval = evaluateStrategicBoard(engNeg, 0);
  assert.equal(engNeg.players[0].monsters[0].disabled, true, "1b: Skill Drain must set STATUS_DISABLED (disabled === true) on Baronne");
  assert.equal(negEval.ownLiveNegates, 0, "1b: Negated Baronne must NOT be counted as a live negate");
  assert.equal(negEval.ownTacticalBonus, 0, "1b: Negated Baronne must have 0 active tacticalBonus");
  engNeg.destroy();

  // 1c. Refuse disadvantageous Dark Hole when ahead on board
  const engWipe = buildCustomBoardDuel({
    p0Monsters: [
      { name: "Blue-Eyes White Dragon", pos: "ATK" },
      { name: "Alexandrite Dragon", pos: "ATK" },
    ],
    p0Hand: ["Dark Hole"],
    p1Monsters: [{ name: "Kuriboh", pos: "ATK" }],
    canBattleTurn1: true,
  });
  const wipeResp = chooseOcgAiResponse(engWipe, engWipe.pendingPrompt);
  assert.notEqual(wipeResp.action, SelectIdleCMDAction.SELECT_ACTIVATE, "1c: Must NOT activate Dark Hole when dominating board 2v1");
  engWipe.destroy();
  console.log("[PASS] Group 1: Board Preservation (boss protection, STATUS_DISABLED awareness, board wipe veto)");
}

// ============================================================================
// GROUP 2: LETHAL DETECTION (Direct, Multi-Attack, Effect Burn, Combo)
// ============================================================================
{
  // 2a. Direct attack lethal
  const engDir = buildCustomBoardDuel({
    p0Lp: 8000,
    p1Lp: 2800,
    p0Monsters: [{ name: "Blue-Eyes White Dragon", pos: "ATK" }],
    p0Hand: ["Monster Reborn"],
    p0Grave: ["Gemini Elf"],
    canBattleTurn1: true,
  });
  runAiTurn(engDir, 20);
  assert.equal(engDir.winner, 0, "2a: Direct attack lethal must win immediately");
  engDir.destroy();

  // 2b. Multi-attack lethal (Cyber Twin Dragon 2800 x 2 = 5600 >= 5000 LP!)
  const engMulti = buildCustomBoardDuel({
    p0Profile: zaneProfile,
    p0Lp: 8000,
    p1Lp: 5000,
    p0Monsters: [{ name: "Cyber Twin Dragon", pos: "ATK" }],
    p0Hand: ["Dark Hole", "Cyber Dragon"],
    p1Monsters: [],
    canBattleTurn1: true,
  });
  const multiBoard = evaluateStrategicBoard(engMulti, 0);
  assert.ok(multiBoard.projectedDamage >= 5600, `2b: Cyber Twin Dragon must project >=5600 damage, got ${multiBoard.projectedDamage}`);
  assert.equal(multiBoard.hasLethalOnBoard, true, "2b: Multi-attack 5600 vs 5000 LP must trigger hasLethalOnBoard");
  const firstMove = chooseOcgAiResponse(engMulti, engMulti.pendingPrompt);
  assert.equal(firstMove.action, SelectIdleCMDAction.TO_BP, `2b: Must enter Battle Phase immediately for multi-attack lethal, got ${JSON.stringify(firstMove)}`);
  runAiTurn(engMulti, 20);
  assert.equal(engMulti.winner, 0, "2b: Cyber Twin Dragon double direct attack must win the duel");
  engMulti.destroy();

  // 2c. Effect-damage burn lethal when Battle Phase is blocked (Poison of the Old Man 800 burn vs 700 LP under Swords of Revealing Light)
  const engBurn = buildCustomBoardDuel({
    p0Lp: 8000,
    p1Lp: 700,
    p0Hand: ["Poison of the Old Man", "Gemini Elf"],
    p0Monsters: [{ name: "Blue-Eyes White Dragon", pos: "ATK" }],
    p1Backrow: [{ name: "Swords of Revealing Light", faceDown: false }],
    canBattleTurn1: true,
  });
  runAiTurn(engBurn, 20);
  assert.equal(engBurn.winner, 0, "2c: Must activate Poison of the Old Man burn option to win through Swords of Revealing Light");
  engBurn.destroy();

  // 2c-ii. Xyz ignition burn lethal (Gustav Max 2000 burn vs 1800 LP under Swords of Revealing Light)
  const engGustav = buildCustomBoardDuel({
    p0Profile: annaProfile,
    p0Lp: 8000,
    p1Lp: 1800,
    p0Monsters: [
      {
        name: "Superdreadnought Rail Cannon Gustav Max",
        pos: "ATK",
        materials: ["Night Express Knight", "Heavy Freight Train Derricrane"],
      },
    ],
    p1Backrow: [{ name: "Swords of Revealing Light", faceDown: false }],
    canBattleTurn1: false,
  });
  runAiTurn(engGustav, 20);
  assert.equal(engGustav.winner, 0, "2c-ii: Gustav Max 2000 burn must close out 1800 LP even without Battle Phase");
  engGustav.destroy();

  // 2d. Combo lethal (Monster Reborn revives Blue-Eyes 3000 + Gemini Elf 1900 = 4900 >= 4500 LP)
  const engComboLethal = buildCustomBoardDuel({
    p0Lp: 8000,
    p1Lp: 4500,
    p0Monsters: [{ name: "Gemini Elf", pos: "ATK" }],
    p0Hand: ["Monster Reborn"],
    p0Grave: ["Blue-Eyes White Dragon"],
    p1Monsters: [],
    canBattleTurn1: true,
  });
  runAiTurn(engComboLethal, 25);
  assert.equal(engComboLethal.winner, 0, "2d: Must activate Monster Reborn combo to reach 4900 >= 4500 lethal and win");
  engComboLethal.destroy();
  console.log("[PASS] Group 2: Lethal Detection (direct, multi-attack Cyber Twin, burn Poison/Gustav Max, combo lethal)");
}

// ============================================================================
// GROUP 3: RESOURCE MANAGEMENT
// ============================================================================
{
  // 3a. Handtrap choke-point discipline: hold Ash vs Upstart Goblin, fire Ash vs Pot of Greed
  const testAshVs = (spellName) => {
    const eng = buildCustomBoardDuel({
      p0Profile: { name: "Standard-T4", tier: 4, bossProfile: "Standard" },
      p1Profile: { name: "Sentinel-T6", tier: 6, bossProfile: "Sentinel" },
      p0Hand: [spellName, "Kuriboh", "Kuriboh"],
      p1Hand: ["Ash Blossom & Joyous Spring", "Kuriboh"],
      canBattleTurn1: false,
    });
    const actIdx = eng.pendingPrompt.activates.findIndex((a) => runtime.toWctCard(a.code)?.name === spellName);
    assert.ok(actIdx !== -1, `3a: ${spellName} must be activatable`);
    eng.submitResponse({ type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_ACTIVATE, index: actIdx });
    assert.equal(eng.pendingPrompt.type, OcgMessageType.SELECT_CHAIN, "3a: P1 must receive SELECT_CHAIN prompt for Ash");
    assert.equal(eng.pendingPrompt.player, 1);
    const resp = chooseOcgAiResponse(eng, eng.pendingPrompt);
    eng.destroy();
    return resp;
  };
  const vsUpstart = testAshVs("Upstart Goblin");
  assert.equal(vsUpstart.index, null, `3a: Must HOLD Ash Blossom against low-impact Upstart Goblin, got ${JSON.stringify(vsUpstart)}`);
  const vsPot = testAshVs("Pot of Greed");
  assert.notEqual(vsPot.index, null, "3a: Must FIRE Ash Blossom against high-impact Pot of Greed");

  // 3b & 3d. Anti-overextension & reserve preservation when WINNING
  const engRes = buildCustomBoardDuel({
    p0Profile: { name: "Sentinel-T6", tier: 6, bossProfile: "Sentinel" },
    p0Monsters: [
      { name: "Baronne de Fleur", pos: "ATK" },
      { name: "Blue-Eyes White Dragon", pos: "ATK" },
      { name: "Alexandrite Dragon", pos: "ATK" },
    ],
    p0Hand: ["Monster Reborn", "Mathmech Circular"],
    p0Grave: ["Gemini Elf"],
    p1Monsters: [],
    canBattleTurn1: false,
  });
  const resResp = chooseOcgAiResponse(engRes, engRes.pendingPrompt);
  assert.equal(resResp.action, SelectIdleCMDAction.TO_EP, `3b/3d: Must hold Monster Reborn + Circular as next-turn reserve when WINNING 3v0, got ${JSON.stringify(resResp)}`);
  engRes.destroy();

  // 3c. Optimal discard selection (Lightning Vortex discards Mathmech Sigma over Ash Blossom / Blue-Eyes)
  const engDisc = buildCustomBoardDuel({
    p0Hand: ["Lightning Vortex", "Mathmech Sigma", "Ash Blossom & Joyous Spring", "Blue-Eyes White Dragon"],
    p1Monsters: [
      { name: "Blue-Eyes White Dragon", pos: "ATK" },
      { name: "Dark Magician", pos: "ATK" },
    ],
    canBattleTurn1: true,
  });
  const lvIdx = engDisc.pendingPrompt.activates.findIndex((a) => runtime.toWctCard(a.code)?.name === "Lightning Vortex");
  assert.ok(lvIdx !== -1, "3c: Lightning Vortex must be activatable");
  engDisc.submitResponse({ type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_ACTIVATE, index: lvIdx });
  assert.equal(engDisc.pendingPrompt.type, OcgMessageType.SELECT_CARD, "3c: Must prompt for discard cost");
  const discResp = chooseOcgAiResponse(engDisc, engDisc.pendingPrompt);
  const discardedCard = runtime.toWctCard(engDisc.pendingPrompt.selects[discResp.indicies[0]].code);
  assert.equal(discardedCard.name, "Mathmech Sigma", `3c: Must discard GY-beneficial Mathmech Sigma, discarded ${discardedCard.name}`);
  engDisc.destroy();
  console.log("[PASS] Group 3: Resource Management (Ash choke-point, WINNING reserve hold, optimal GY discard)");
}

// ============================================================================
// GROUP 4: COMEBACK INTELLIGENCE & BENCHMARK LOOP REGRESSION
// ============================================================================
{
  // 4a. Risky comeback combo when LOSING (Galaxy Soldier -> Nova -> Infinity -> absorb Blue-Eyes)
  const engComeback = buildCustomBoardDuel({
    p0Profile: zaneProfile,
    p0Lp: 2200,
    p1Lp: 8000,
    p0Deck: ["Cyber Dragon Core", "Cyber Dragon Herz", "Cyber Dragon", "Cyber Dragon", "Kuriboh", "Kuriboh"],
    p0Hand: ["Cyber Dragon", "Galaxy Soldier", "Cyber Dragon Herz", "Kuriboh"],
    p0Extra: ["Cyber Dragon Nova", "Cyber Dragon Infinity"],
    p1Monsters: [{ name: "Blue-Eyes White Dragon", pos: "ATK" }],
    canBattleTurn1: true,
  });
  assert.equal(evaluateStrategicBoard(engComeback, 0).strategicState, "LOSING");
  runAiTurn(engComeback, 35);
  assert.equal(engComeback.players[1].monsters.some((m) => m?.card?.name === "Blue-Eyes White Dragon"), false, "4a: Comeback must clear Blue-Eyes");
  assert.equal(engComeback.players[0].monsters.some((m) => m?.card?.name === "Cyber Dragon Infinity"), true, "4a: Must build Cyber Dragon Infinity");
  engComeback.destroy();

  // 4b. Threat prioritization: target ACTIVE Baronne de Fleur over equal-ATK/higher-ATK vanilla or STATUS_DISABLED monster
  const engThreat = buildCustomBoardDuel({
    p0Hand: ["Compulsory Evacuation Device"],
    p0Backrow: [{ name: "Compulsory Evacuation Device", faceDown: true }],
    p1Monsters: [
      { name: "Blue-Eyes White Dragon", pos: "ATK" }, // 3000 ATK vanilla
      { name: "Baronne de Fleur", pos: "ATK" },       // 3000 ATK omni-negate primaryThreat!
    ],
    canBattleTurn1: false,
  });
  // Test direct offensive SELECT_CARD targeting with Compulsory Evacuation Device
  engThreat.lastActivatedCard = findCard("Compulsory Evacuation Device");
  engThreat.lastSelectMsgCode = 551; // target
  const fakeTargetPrompt = {
    type: OcgMessageType.SELECT_CARD,
    player: 0,
    can_cancel: false,
    min: 1,
    max: 1,
    selects: [
      { code: runtime.resolveCode(findCard("Blue-Eyes White Dragon")), controller: 1, location: OcgLocation.MZONE, sequence: 0, position: OcgPosition.FACEUP_ATTACK },
      { code: runtime.resolveCode(findCard("Baronne de Fleur")), controller: 1, location: OcgLocation.MZONE, sequence: 1, position: OcgPosition.FACEUP_ATTACK },
    ],
  };
  const activePick = chooseOcgAiResponse(engThreat, fakeTargetPrompt);
  assert.equal(activePick.indicies[0], 1, "4b: Must prioritize active Baronne de Fleur (primaryThreat) over equal-ATK Blue-Eyes");
  // Now simulate Baronne being STATUS_DISABLED while Blue-Eyes is slightly higher or equal: disabled Baronne loses threat bonus!
  engThreat.players[1].monsters[1].disabled = true;
  engThreat.players[1].monsters[0].liveAtk = 3100;
  const disabledPick = chooseOcgAiResponse(engThreat, fakeTargetPrompt);
  assert.equal(disabledPick.indicies[0], 0, "4b: Once Baronne is STATUS_DISABLED, AI must target the bigger live beater instead");
  engThreat.destroy();

  // 4c. Activate board breaker (Raigeki) when behind against multiple opponent bosses
  const engBreak = buildCustomBoardDuel({
    p0Lp: 3000,
    p0Hand: ["Raigeki", "Alexandrite Dragon"],
    p1Monsters: [
      { name: "Blue-Eyes White Dragon", pos: "ATK" },
      { name: "Dark Magician", pos: "ATK" },
    ],
    canBattleTurn1: true,
  });
  const breakResp = chooseOcgAiResponse(engBreak, engBreak.pendingPrompt);
  assert.equal(breakResp.action, SelectIdleCMDAction.SELECT_ACTIVATE, "4c: Must activate Raigeki board breaker when behind 0v2");
  engBreak.destroy();

  // 4d. Super Express Bullet Train SELECT_UNSELECT_CARD attack-cost loop regression (from 120-duel Phase 1 baseline!)
  const engBullet = buildCustomBoardDuel({
    p0Profile: annaProfile,
    p0Lp: 8000,
    p1Lp: 8000,
    p0Monsters: [
      { name: "Super Express Bullet Train", pos: "ATK" },
      { name: "Machina Fortress", pos: "ATK" },
    ],
    p0Field: { name: "Revolving Switchyard", faceDown: false },
    p1Monsters: [{ name: "Altergeist Meluseek", pos: "DEF" }],
    canBattleTurn1: true,
  });
  const bulletActions = runAiTurn(engBullet, 30);
  const unselectCount = bulletActions.filter((a) => a.type === OcgMessageType.SELECT_UNSELECT_CARD).length;
  assert.ok(unselectCount <= 2, `4d: Bullet Train must NOT loop SELECT_UNSELECT_CARD (saw ${unselectCount} prompts)`);
  assert.ok(
    engBullet.players[0].monsters.some((m) => m?.card?.name === "Machina Fortress"),
    "4d: Bullet Train must NOT sacrifice Machina Fortress + Switchyard for a non-lethal attack!"
  );
  engBullet.destroy();
  console.log("[PASS] Group 4: Comeback Intelligence (Nova->Infinity, active vs disabled threat, Raigeki, Bullet Train anti-loop)");
}

// ============================================================================
// GROUP 5: COMBO INTELLIGENCE
// ============================================================================
{
  // 5a. Stop combo when continuation hurts (Super Dora + Derricrane refuses Juggernaut Liebe without lethal)
  const engStop = buildCustomBoardDuel({
    p0Profile: annaProfile,
    p0Lp: 8000,
    p1Lp: 8000,
    p0Monsters: [
      {
        name: "Number 81: Superdreadnought Rail Cannon Super Dora",
        pos: "ATK",
        materials: ["Heavy Freight Train Derricrane", "Night Express Knight"],
      },
    ],
    p0Extra: ["Superdreadnought Rail Cannon Juggernaut Liebe"],
    p1Monsters: [{ name: "Blue-Eyes White Dragon", pos: "ATK" }],
    p1Backrow: [{ name: "Swords of Revealing Light", faceDown: false }],
    canBattleTurn1: true,
  });
  const stopResp = chooseOcgAiResponse(engStop, engStop.pendingPrompt);
  assert.equal(stopResp.action, SelectIdleCMDAction.TO_EP, `5a: Must STOP combo and keep Super Dora+Derricrane, got ${JSON.stringify(stopResp)}`);
  engStop.destroy();

  // 5b. Continue combo through intermediate dip (Nova 2100 -> Infinity omni-negate)
  const engDip = buildCustomBoardDuel({
    p0Profile: zaneProfile,
    p0Monsters: [
      { name: "Cyber Dragon", pos: "ATK" },
      { name: "Galaxy Soldier", pos: "ATK" },
    ],
    p0Extra: ["Cyber Dragon Nova", "Cyber Dragon Infinity"],
    p1Monsters: [],
    canBattleTurn1: false,
  });
  runAiTurn(engDip, 25);
  assert.ok(
    engDip.players[0].monsters.some((m) => m?.card?.name === "Cyber Dragon Infinity"),
    "5b: Must push through intermediate Nova (2100) dip to end on Cyber Dragon Infinity"
  );
  engDip.destroy();

  // 5c. Post-negation alternative route pivot (CHAIN_NEGATED -> turnInterrupted steers Deck search & activation away from negated HOPT)
  const engPivot = buildCustomBoardDuel({
    p0Profile: { name: "Virtuoso-T6", tier: 6, bossProfile: "Virtuoso" },
    p0Deck: ["Elemental HERO Stratos", "Elemental HERO Shadow Mist", "Elemental HERO Solid Soldier", "Kuriboh"],
    p0Hand: ["Reinforcement of the Army"],
    p1Hand: [],
    canBattleTurn1: false,
  });
  // Simulate Stratos's HOPT / search having been negated this turn in turnInterrupted
  engPivot.turnInterrupted[0].add("Elemental HERO Shadow Mist");
  const shadowMist = findCard("Elemental HERO Shadow Mist");
  const stratos = findCard("Elemental HERO Stratos");
  const bState = evaluateStrategicBoard(engPivot, 0);
  const pbNegated = planBonus(engPivot.aiPlans[0], shadowMist, "search", bState, engPivot.players[0], engPivot.turnInterrupted[0]);
  const pbAlt = planBonus(engPivot.aiPlans[0], stratos, "search", bState, engPivot.players[0], engPivot.turnInterrupted[0]);
  assert.ok(pbNegated < 0, `5c: Negated HOPT card must receive negative planBonus (${pbNegated})`);
  assert.ok(pbAlt > pbNegated, `5c: Un-interrupted alternative starter (${pbAlt}) must outscore negated HOPT (${pbNegated})`);

  // Verify live SELECT_CARD search (hint === 506) skips negated HOPT and picks alternative route!
  engPivot.lastSelectMsgCode = 506;
  engPivot.lastActivatedCard = findCard("Reinforcement of the Army");
  const searchPrompt = {
    type: OcgMessageType.SELECT_CARD,
    player: 0,
    can_cancel: false,
    min: 1,
    max: 1,
    selects: [
      { code: runtime.resolveCode(shadowMist), controller: 0, location: OcgLocation.DECK, sequence: 0, position: OcgPosition.FACEDOWN_DEFENSE },
      { code: runtime.resolveCode(stratos), controller: 0, location: OcgLocation.DECK, sequence: 1, position: OcgPosition.FACEDOWN_DEFENSE },
    ],
  };
  const searchPick = chooseOcgAiResponse(engPivot, searchPrompt);
  assert.equal(searchPick.indicies[0], 1, "5c: Deck search after negation must pivot away from negated HOPT Shadow Mist to Stratos");
  engPivot.destroy();
  console.log("[PASS] Group 5: Combo Intelligence (stop on downgrade, push through Nova->Infinity dip, post-negate pivot)");
}

// ============================================================================
// GROUP 6: FAIRNESS, ZERO-CHEAT & RNG / WASM ISOLATION
// ============================================================================
{
  const runHiddenVariant = ({ oppHand, oppSet, p0DeckOrder, p1DeckOrder }) => {
    const eng = buildCustomBoardDuel({
      p0Profile: { name: "Apex-T6", tier: 6, bossProfile: "Apex" },
      p0Deck: p0DeckOrder,
      p1Deck: p1DeckOrder,
      p0Hand: ["Alexandrite Dragon", "Pot of Greed", "Mystical Space Typhoon"],
      p1Hand: oppHand,
      p0Monsters: [{ name: "Gemini Elf", pos: "ATK" }],
      p1Monsters: [{ name: oppSet.mon, faceDown: true }],
      p1Backrow: [{ name: oppSet.st, faceDown: true }],
      canBattleTurn1: true,
      seed: [777, 888, 999, 1001],
    });
    const histBefore = eng._responseHistory.length;
    const resp = chooseOcgAiResponse(eng, eng.pendingPrompt);
    assert.equal(eng._responseHistory.length, histBefore, "6c: Lookahead must not mutate parent _responseHistory");
    eng.destroy();
    return resp;
  };

  const deckA = ["Kuriboh", "Dark Magician", "Blue-Eyes White Dragon", "Gemini Elf", "Battle Ox", "La Jinn the Mystical Genie of the Lamp"];
  const deckB = [...deckA].reverse();

  const r1 = runHiddenVariant({
    oppHand: ["Ash Blossom & Joyous Spring", "Infinite Impermanence", "Dark Hole"],
    oppSet: { mon: "Marshmallon", st: "Mirror Force" },
    p0DeckOrder: deckA,
    p1DeckOrder: deckA,
  });
  const r2 = runHiddenVariant({
    oppHand: ["Kuriboh", "Kuriboh", "Kuriboh"],
    oppSet: { mon: "Kuriboh", st: "Upstart Goblin" },
    p0DeckOrder: deckB,
    p1DeckOrder: deckB,
  });
  assert.deepEqual(r1, r2, `6a/6b: AI decision MUST be invariant to hidden opp hand/face-downs and deck order (${JSON.stringify(r1)} vs ${JSON.stringify(r2)})`);

  // 6c. RNG integrity: running lookahead must NOT alter subsequent OCGCore draw/RNG results compared to zero-search duel
  const checkDrawAfterSearch = (searchMs) => {
    const eng = buildCustomBoardDuel({
      p0Profile: { name: "Apex-T6", tier: 6, bossProfile: "Apex" },
      p0Deck: ["Dark Magician", "Blue-Eyes White Dragon", "Gemini Elf", "Alexandrite Dragon", "Kuriboh", "Battle Ox"],
      p0Hand: ["Pot of Greed", "Alexandrite Dragon"],
      p1Monsters: [],
      canBattleTurn1: false,
      seed: [4242, 5353, 6464, 7575],
      aiSearchMs: searchMs,
    });
    const potIdx = eng.pendingPrompt.activates.findIndex((a) => runtime.toWctCard(a.code)?.name === "Pot of Greed");
    // Invoke AI decision (which runs forkForSearch when searchMs > 0), then submit Pot of Greed to inspect exact drawn cards
    chooseOcgAiResponse(eng, eng.pendingPrompt);
    eng.submitResponse({ type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_ACTIVATE, index: potIdx });
    const handNames = eng.players[0].hand.map((c) => c.name);
    eng.destroy();
    return handNames;
  };
  assert.deepEqual(checkDrawAfterSearch(0), checkDrawAfterSearch(110), "6c: Lookahead forks must NOT perturb parent OCGCore RNG / draw sequence");
  assert.equal(getWasmCallbacks(), initialWasmCallbacks, "6c: Zero WASM callback leaks after all custom duels and search forks");
  console.log("[PASS] Group 6: Fairness & Zero-Cheat (hidden info isolation, deck-order invariance, RNG & WASM callback integrity)");
}

// ============================================================================
// GROUP 7: ANNA KABOOM EP03 VIDEO REPRODUCTION (Exact + Synthetic)
// ============================================================================
{
  // 7a. Exact EP03 Turn 16 scenario: Super Dora (Derricrane + NEK) + Ruffian Railcar + Switchyard + Limiter Removal vs Swords of Revealing Light
  const engEp03 = buildCustomBoardDuel({
    p0Profile: annaProfile,
    p0Lp: 8000,
    p1Lp: 5600,
    p0Deck: ["Night Express Knight", "Heavy Freight Train Derricrane", "Super Express Bullet Train", "Kuriboh"],
    p0Monsters: [
      {
        name: "Number 81: Superdreadnought Rail Cannon Super Dora",
        pos: "ATK",
        materials: ["Heavy Freight Train Derricrane", "Night Express Knight"],
      },
      { name: "Ruffian Railcar", pos: "ATK" },
    ],
    p0Field: { name: "Revolving Switchyard", faceDown: false },
    p0Hand: ["Limiter Removal"],
    p0Extra: ["Superdreadnought Rail Cannon Juggernaut Liebe", "Superdreadnought Rail Cannon Gustav Max"],
    p1Monsters: [],
    p1Backrow: [{ name: "Swords of Revealing Light", faceDown: false }],
    canBattleTurn1: true,
  });
  runAiTurn(engEp03, 20);
  assert.ok(
    engEp03.players[0].monsters.some((m) => m?.card?.name === "Number 81: Superdreadnought Rail Cannon Super Dora"),
    "7a (EP03 Exact): Anna Kaboom must preserve Super Dora instead of recklessly upgrading or wiping board"
  );
  assert.ok(
    engEp03.players[0].hand.some((c) => c.name === "Limiter Removal"),
    "7a (EP03 Exact): Must hold Limiter Removal in hand under Swords of Revealing Light"
  );
  engEp03.destroy();

  // 7b. [SYNTHETIC] Unblocked variant of Anna Kaboom EP03 board: without Swords vs 3500 LP open board -> lethal TO_BP!
  const engSynth = buildCustomBoardDuel({
    p0Profile: annaProfile,
    p0Lp: 8000,
    p1Lp: 3500,
    p0Monsters: [
      {
        name: "Number 81: Superdreadnought Rail Cannon Super Dora",
        pos: "ATK",
        materials: ["Heavy Freight Train Derricrane", "Night Express Knight"],
      },
      { name: "Ruffian Railcar", pos: "ATK" },
    ],
    p0Field: { name: "Revolving Switchyard", faceDown: false },
    p0Hand: ["Limiter Removal"],
    p0Extra: ["Superdreadnought Rail Cannon Juggernaut Liebe"],
    p1Monsters: [],
    p1Backrow: [],
    canBattleTurn1: true,
  });
  const synthMove = chooseOcgAiResponse(engSynth, engSynth.pendingPrompt);
  assert.equal(synthMove.action, SelectIdleCMDAction.TO_BP, `7b [SYNTHETIC]: Unblocked Anna lethal must enter Battle Phase, got ${JSON.stringify(synthMove)}`);
  runAiTurn(engSynth, 20);
  assert.equal(engSynth.winner, 0, "7b [SYNTHETIC]: Must finish 3500 LP opponent immediately");
  engSynth.destroy();
  console.log("[PASS] Group 7: Anna Kaboom EP03 (Exact Turn 16 hold + [SYNTHETIC] unblocked lethal TO_BP)");
}

// ============================================================================
// GROUP 8: AI PERSONALITY DIVERGENCE & TIER 1-6 SCALING
// ============================================================================
{
  // 8a-i. Same-board SELECT_POSITION divergence: Sentinel chooses FACEUP_DEFENSE while Juggernaut chooses FACEUP_ATTACK
  // on a balanced 2400 ATK / 2400 DEF monster on Turn 1!
  const runPositionFor = (profileName) => {
    const eng = buildCustomBoardDuel({
      p0Profile: { name: `${profileName}-T6`, tier: 6, bossProfile: profileName },
      p0Hand: ["Kuriboh"],
      p1Monsters: [],
      canBattleTurn1: false,
    });
    // Use Dark Eradicator Warlock / Red-Eyes Darkness Dragon (2400/2000) or Neo-Spacian / Guardian Sphinx?
    // Find a card with ATK >= 2200 and DEF >= 2200 and def >= atk - 200 (e.g. "Elemental HERO Clayman" no, "Dark Magician Girl" no,
    // "Millennium Shield" 0/3000 no, "Stardust Dragon" 2500/2000 no, "Super Vehicroid - Stealth Union" no,
    // "Number 81: Superdreadnought Rail Cannon Super Dora" 3200/4000? Yes! 3200 ATK / 4000 DEF -> on Turn 1 def(4000) >= 2200 && def >= atk-200;
    // Wait: Juggernaut requires atk >= def - 200 -> pick a 2400/2400 or 2500/2500 monster!)
    const balanced = cards.find((c) => c.atk >= 2300 && c.def >= 2300 && Math.abs(c.atk - c.def) <= 200 && !c.isToken && !/must be/i.test(c.desc || "") && !/cannot be destroyed by battle/i.test(c.desc || ""));
    assert.ok(balanced, "8a: Expected a balanced >=2300/2300 monster in card database");
    const posPrompt = {
      type: OcgMessageType.SELECT_POSITION,
      player: 0,
      code: runtime.resolveCode(balanced),
      positions: OcgPosition.FACEUP_ATTACK | OcgPosition.FACEUP_DEFENSE,
    };
    const resp = chooseOcgAiResponse(eng, posPrompt);
    eng.destroy();
    return { pos: resp.position, cardName: balanced.name, atk: balanced.atk, def: balanced.def };
  };
  const juggPos = runPositionFor("Juggernaut");
  const sentPos = runPositionFor("Sentinel");
  assert.equal(juggPos.pos, OcgPosition.FACEUP_ATTACK, `8a: Juggernaut must summon ${juggPos.cardName} (${juggPos.atk}/${juggPos.def}) in FACEUP_ATTACK`);
  assert.equal(sentPos.pos, OcgPosition.FACEUP_DEFENSE, `8a: Sentinel must summon ${sentPos.cardName} (${sentPos.atk}/${sentPos.def}) in FACEUP_DEFENSE`);

  // 8a-ii. All 5 personalities produce distinct strategic evaluation profiles & Apex adapts across WINNING vs LOSING
  const personalities = ["Standard", "Juggernaut", "Sentinel", "Virtuoso", "Apex"];
  const engBoard = buildCustomBoardDuel({
    p0Monsters: [
      {
        name: "Number 81: Superdreadnought Rail Cannon Super Dora",
        pos: "ATK",
        materials: ["Heavy Freight Train Derricrane", "Night Express Knight"],
      },
    ],
    p0Hand: ["Ash Blossom & Joyous Spring", "Kuriboh"],
    p1Monsters: [{ name: "Blue-Eyes White Dragon", pos: "ATK" }],
    canBattleTurn1: true,
  });
  const scoreByProfile = {};
  for (const prof of personalities) {
    engBoard.aiConfigs[0] = resolveBossAiConfig({ tier: 6, bossProfile: prof });
    const mods = getTacticalModifiers(engBoard, 0);
    scoreByProfile[prof] = Math.round(scoreSearchPosition(engBoard, 0, (f, s) => evaluateStrategicBoard(f, s), 0, mods, 0));
  }
  const uniqueScores = new Set(Object.values(scoreByProfile));
  assert.ok(uniqueScores.size >= 4, `8a: Personalities must evaluate the same contested board distinctly, got ${JSON.stringify(scoreByProfile)}`);
  assert.ok(
    scoreByProfile.Sentinel > scoreByProfile.Juggernaut,
    `8a: Sentinel (${scoreByProfile.Sentinel}) must value Super Dora tower + Ash reserve higher than Juggernaut (${scoreByProfile.Juggernaut})`
  );
  engBoard.destroy();

  // 8b. Tier 1-6 config progression & Tier 1 vs Tier 6 decision quality gap (no cheating!)
  const tierConfigs = [1, 2, 3, 4, 5, 6].map((tier) => resolveBossAiConfig({ tier, bossProfile: "Standard" }));
  for (let i = 1; i < tierConfigs.length; i++) {
    assert.ok(tierConfigs[i].searchMs >= tierConfigs[i - 1].searchMs, `8b: searchMs must be monotonic T${i}->T${i + 1}`);
    assert.ok(tierConfigs[i].maxDepth >= tierConfigs[i - 1].maxDepth, `8b: maxDepth must be monotonic T${i}->T${i + 1}`);
  }
  assert.equal(tierConfigs[0].searchMs, 0, "8b: Tier 1 must have 0ms search budget");
  assert.ok(tierConfigs[5].searchMs >= 95, `8b: Tier 6 must have >=95ms search budget, got ${tierConfigs[5].searchMs}`);
  assert.equal(tierConfigs[0].overextendGuard, false, "8b: Tier 1 must not enable elite overextendGuard");
  assert.equal(tierConfigs[5].overextendGuard, true, "8b: Tier 6 must enable overextendGuard");

  // Concrete Tier 1 vs Tier 6 overextension gap on identical WINNING board:
  // Tier 6 (overextendGuard + lookahead) holds spare starter in hand; Tier 1 (0ms, no overextendGuard) commits it!
  const testTierOverextend = (tier) => {
    const eng = buildCustomBoardDuel({
      p0Profile: { name: `Standard-T${tier}`, tier, bossProfile: "Standard" },
      p0Monsters: [
        { name: "Baronne de Fleur", pos: "ATK" },
        { name: "Chaos Angel", pos: "ATK" },
      ],
      p0Hand: ["Elemental HERO Stratos"],
      p0Deck: ["Elemental HERO Shadow Mist", "Kuriboh", "Kuriboh", "Kuriboh"],
      p1Monsters: [],
      canBattleTurn1: false,
    });
    const resp = chooseOcgAiResponse(eng, eng.pendingPrompt);
    eng.destroy();
    return resp;
  };
  const t1Resp = testTierOverextend(1);
  const t6Resp = testTierOverextend(6);
  assert.equal(t1Resp.action, SelectIdleCMDAction.SELECT_SUMMON, "8b: Tier 1 commits spare starter even when dominating");
  assert.equal(t6Resp.action, SelectIdleCMDAction.TO_EP, "8b: Tier 6 holds spare starter on Turn 1 WINNING board");
  console.log(`[PASS] Group 8: Personalities (${JSON.stringify(scoreByProfile)}) & Tier 1-6 scaling verified`);
}

assert.equal(getWasmCallbacks(), initialWasmCallbacks, "Final WASM callback count must return to baseline (0 leaks)");
console.log("ALL PHASE 2 STRATEGIC DECISION TESTS PASSED!");
