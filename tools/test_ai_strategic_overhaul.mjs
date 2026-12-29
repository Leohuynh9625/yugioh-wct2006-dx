import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

import {
  CPU_OPPONENTS,
  buildCardLookup,
  resolveCardByName,
  resolveNamesToCards,
} from "../public/js/data/presets.js";
import {
  loadOcgRuntime,
  OcgDuelEngine,
  OcgDuelMode,
  OcgLocation,
  OcgMessageType,
  OcgPosition,
  OcgResponseType,
  SelectIdleCMDAction,
} from "../public/js/engine/ocg_engine.js";
import {
  chooseOcgAiResponse,
  evaluateStrategicBoard,
  inspectActivatedEffect,
  setAiDebugMode,
  isAiDebugEnabled,
  getLastAiDecisionTrace,
} from "../public/js/engine/ocg_ai.js";
import { getTacticalModifiers } from "../public/js/engine/boss_profiles.js";
import { analyzeDeck } from "../public/js/engine/ai_deck_plan.js";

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

/**
 * Builds an authentic MR5 duel snapshot (supporting Extra Deck, Field Spells, Xyz overlay units,
 * opponent hand cards, Turn 2+ Battle Phase, and forkForSearch lookahead!) for deterministic testing.
 */
function buildCustomBoardDuel({
  p0Profile = null,
  p1Profile = null,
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

  const p0PlanPool = findList([...p0Deck, ...p0Hand, ...p0Grave, ...p0Monsters.map((m) => m.name), ...(p0Field ? [p0Field.name] : []), ...p0Backrow.map((b) => b.name)]);
  const p0ExtraCards = findList(p0Extra);
  const p1PlanPool = findList([...p1Deck, ...p1Hand, ...p1Grave, ...p1Monsters.map((m) => m.name), ...(p1Field ? [p1Field.name] : []), ...p1Backrow.map((b) => b.name)]);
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
    seed: [11, 22, 33, 44],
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
        // Place genuine Level-10 Xyz materials on MZONE + Xyz boss in EXTRA, then perform official OCGCore Xyz Summon!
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

  eng.lib.startDuel(eng.handle);
  eng._pumpUntilStop();
  let safety = 0;
  while (
    safety++ < 16 &&
    (eng.phase === "DRAW" || eng.phase === "STANDBY") &&
    eng.pendingPrompt?.type === OcgMessageType.SELECT_CHAIN &&
    !eng.pendingPrompt.forced
  ) {
    eng.pendingPrompt = null;
    eng._sendResponseToCore({ type: OcgResponseType.SELECT_CHAIN, index: null });
    eng._pumpUntilStop();
  }
  eng._syncBoardFromCore();

  // Execute any requested pre-test Xyz Summons so Xyz bosses hold genuine OCGCore overlay materials!
  for (const xyzReq of preXyzSummons) {
    const act = eng.getSpecialPileActions(0).extra.find((a) => a.card.name === xyzReq.name);
    assert.ok(act, `Pre-test Xyz Summon unavailable for ${xyzReq.name}`);
    act.run();
    let subGuard = 0;
    while (subGuard++ < 16 && eng.pendingPrompt && eng.pendingPrompt.type !== OcgMessageType.SELECT_IDLECMD) {
      const p = eng.pendingPrompt;
      if (p.type === OcgMessageType.SELECT_POSITION) {
        const wantPos = xyzReq.pos === "DEF" ? OcgPosition.FACEUP_DEFENSE : OcgPosition.FACEUP_ATTACK;
        eng.submitResponse({ type: OcgResponseType.SELECT_POSITION, position: (p.positions & wantPos) ? wantPos : OcgPosition.FACEUP_ATTACK });
      } else if (p.type === OcgMessageType.SELECT_CHAIN && !p.forced) {
        eng.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: null });
      } else if (p.type === OcgMessageType.SELECT_EFFECTYN) {
        eng.submitResponse({ type: OcgResponseType.SELECT_EFFECTYN, yes: false });
      } else {
        eng.submitResponse(chooseOcgAiResponse(eng, p));
      }
    }
    const summoned = eng.players[0].monsters.find((m) => m && m.card?.name === xyzReq.name);
    assert.ok(summoned && summoned.overlayCards.length === xyzReq.expectedMats, `Expected ${xyzReq.name} with ${xyzReq.expectedMats} overlay materials`);
  }
  return eng;
}

function runAiUntilTurnEndOrWin(eng, activeSide = 0, maxSteps = 40) {
  let steps = 0;
  const startTurn = eng.turn;
  while (eng.winner === null && steps < maxSteps && eng.turn === startTurn) {
    const p = eng.pendingPrompt;
    if (!p) break;
    const resp = chooseOcgAiResponse(eng, p);
    assert.ok(resp, `Null AI response for prompt type=${p.type}`);
    eng.submitResponse(resp);
    steps++;
  }
  assert.equal(eng.coreErrors.length, 0, `Unexpected OCGCore errors: ${JSON.stringify(eng.coreErrors)}`);
  return steps;
}

const annaProfile = CPU_OPPONENTS.find((c) => c.id === "cpu_t5_anna_kaboom");
const zaneProfile = CPU_OPPONENTS.find((c) => c.id === "cpu_t6_cyber_infinity");
const playmakerProfile = CPU_OPPONENTS.find((c) => c.id === "cpu_playmaker_link");
const masterProfile = CPU_OPPONENTS.find((c) => c.id === "cpu_t6_master_of_chaos");
const sentinelProfile = CPU_OPPONENTS.find((c) => c.id === "cpu_t6_ghost_gal");

// ============================================================================
// TEST 0: Default Debug Mode OFF + Toggleable Explainability Log Verification
// ============================================================================
{
  assert.equal(isAiDebugEnabled(), false, "AI debug mode MUST be disabled by default");
}

// ============================================================================
// TEST 1: Winning State, But Candidate Combo / Extension Weakens Board -> STOP COMBO
// ============================================================================
{
  const logs = [];
  setAiDebugMode(true, (line) => logs.push(line));
  const eng = buildCustomBoardDuel({
    p0Profile: masterProfile,
    p0Lp: 8000,
    p1Lp: 6000,
    p0Hand: ["Mathmech Circular"],
    p0Extra: ["S:P Little Knight", "Dharc the Dark Charmer, Gloomy", "Knightmare Phoenix"],
    p0Monsters: [
      { name: "Baronne de Fleur", pos: "ATK" },
      { name: "Chaos Angel", pos: "ATK" },
    ],
    p1Monsters: [],
    p0Backrow: [{ name: "Limiter Removal", faceDown: false }], // irrelevant or test optional bad spell
    canBattleTurn1: false, // locked out of battle this turn -> pure Main Phase stop test
  });
  // Replace backrow with a live optional risky card: Dark Magic Curtain / Limiter Removal set from previous turn
  eng.destroy();

  const engWin = buildCustomBoardDuel({
    p0Profile: masterProfile,
    p0Lp: 6000,
    p1Lp: 5000,
    p0Hand: ["Dark Hole", "Mathmech Circular"],
    p0Extra: ["S:P Little Knight", "Dharc the Dark Charmer, Gloomy", "Knightmare Cerberus"],
    p0Monsters: [
      { name: "Baronne de Fleur", pos: "ATK" },
      { name: "Chaos Angel", pos: "ATK" },
    ],
    p1Monsters: [{ name: "Kuriboh", pos: "DEF" }],
    canBattleTurn1: false,
  });

  const boardBefore = evaluateStrategicBoard(engWin, 0);
  assert.equal(boardBefore.strategicState, "WINNING", "Baronne + Chaos Angel vs lone Kuriboh must classify as WINNING");

  const resp = chooseOcgAiResponse(engWin, engWin.pendingPrompt);
  // Must NOT link away Baronne + Chaos Angel into Knightmare/Dharc/S:P, NOT activate Dark Hole, and hold Circular in hand!
  assert.equal(resp.action, SelectIdleCMDAction.TO_EP, `Expected STOP COMBO -> TO_EP when battle unavailable, got ${JSON.stringify(resp)}`);
  assert.ok(engWin.players[0].hand.some((c) => c.name === "Mathmech Circular"), "Must hold spare 1-card starter in hand while WINNING");
  assert.ok(logs.some((l) => l.startsWith("[AI] Board state: WINNING")), `Missing WINNING debug log: ${logs.join("\n")}`);
  assert.ok(logs.some((l) => l.startsWith("[AI] Current board score:")), "Missing Current board score debug log");
  assert.ok(logs.some((l) => l.startsWith("[AI] Candidate combo score:")), "Missing Candidate combo score debug log");
  assert.ok(logs.some((l) => l.startsWith("[AI] Decision:")), "Missing Decision debug log");
  assert.ok(logs.some((l) => l.startsWith("[AI] Reason:")), "Missing Reason debug log");
  setAiDebugMode(false);
  engWin.destroy();
  console.log("[PASS] 1. WINNING state stops board-weakening combos, preserves Wave-2 starter, and emits accurate [AI] debug logs");
}

// ============================================================================
// TEST 2: Losing State Requiring Multi-Step Combo Comeback
// ============================================================================
{
  const engLose = buildCustomBoardDuel({
    p0Profile: zaneProfile,
    p0Lp: 2200,
    p1Lp: 8000,
    p0Deck: [
      "Cyber Dragon Core", "Cyber Dragon Herz", "Cyber Dragon", "Cyber Dragon",
      "Cyber Repair Plant", "Machine Duplication", "Kuriboh", "Kuriboh",
    ],
    p0Hand: ["Cyber Dragon", "Galaxy Soldier", "Cyber Dragon Herz", "Kuriboh"],
    p0Extra: ["Cyber Dragon Nova", "Cyber Dragon Infinity", "Chimeratech Megafleet Dragon"],
    p0Monsters: [],
    p1Monsters: [{ name: "Blue-Eyes White Dragon", pos: "ATK" }],
    canBattleTurn1: true,
  });

  const boardInit = evaluateStrategicBoard(engLose, 0);
  assert.equal(boardInit.strategicState, "LOSING", "Empty board at 2200 LP facing 3000 ATK Blue-Eyes must classify as LOSING");

  runAiUntilTurnEndOrWin(engLose, 0, 35);
  // AI must combo out of trouble (Special Summon Cyber Dragon + Galaxy Soldier -> Nova -> Cyber Dragon Infinity -> absorb Blue-Eyes & attack!)
  const p1HasBewd = engLose.players[1].monsters.some((m) => m && m.card?.name === "Blue-Eyes White Dragon");
  const p0HasInfinity = engLose.players[0].monsters.some((m) => m && m.card?.name === "Cyber Dragon Infinity");
  assert.equal(p1HasBewd, false, "Comeback combo must remove/absorb opponent's 3000 ATK Blue-Eyes White Dragon!");
  assert.equal(p0HasInfinity, true, "AI must complete Nova -> Cyber Dragon Infinity comeback climb!");
  engLose.destroy();
  console.log("[PASS] 2. LOSING state executes multi-step comeback combo (Galaxy Soldier -> Nova -> Infinity -> absorbs Blue-Eyes)");
}

// ============================================================================
// TEST 3: Reliable Lethal On Board vs Tempting Combo / Zero-Damage Trigger
// ============================================================================
{
  const engLethal = buildCustomBoardDuel({
    p0Profile: annaProfile,
    p0Lp: 8000,
    p1Lp: 2800,
    p0Deck: ["Ruffian Railcar", "Night Express Knight", "Heavy Freight Train Derricrane", "Flying Pegasus Railroad Stampede"],
    p0Hand: ["Heavy Freight Train Derricrane", "Machina Redeployment", "Urgent Schedule"],
    p0Extra: [
      "Number 81: Superdreadnought Rail Cannon Super Dora",
      "Superdreadnought Rail Cannon Gustav Max",
      "Heavy Armored Train Ironwolf",
    ],
    p0Monsters: [{ name: "Night Express Knight", pos: "ATK" }], // 3000 ATK? Wait: normal summoned without tribute makes it 0, placed directly on field = 3000 ATK!
    p0Field: { name: "Revolving Switchyard", faceDown: false },
    p1Monsters: [],
    p1Backrow: [],
    canBattleTurn1: true,
  });

  const bLethal = evaluateStrategicBoard(engLethal, 0);
  assert.equal(bLethal.hasLethalOnBoard, true, "3000 ATK vs open field and 2800 LP must detect hasLethalOnBoard");

  // Must enter Battle Phase IMMEDIATELY instead of activating Revolving Switchyard / Machina Redeployment!
  const firstDecision = chooseOcgAiResponse(engLethal, engLethal.pendingPrompt);
  assert.equal(
    firstDecision.action,
    SelectIdleCMDAction.TO_BP,
    `AI with clean lethal on board must go straight to Battle Phase (TO_BP), got ${JSON.stringify(firstDecision)}`
  );

  // Also test Revolving Switchyard optional trigger (SELECT_EFFECTYN) if a Lv10 EARTH Machine was just summoned with lethal already on board:
  const switchyardCard = findCard("Revolving Switchyard");
  const yn = chooseOcgAiResponse(engLethal, {
    type: OcgMessageType.SELECT_EFFECTYN,
    player: 0,
    code: runtime.resolveCode(switchyardCard),
    location: OcgLocation.FZONE,
    sequence: 0,
  });
  assert.equal(yn.yes, false, "AI MUST decline Revolving Switchyard zero-battle-damage trigger when lethal is already on board!");

  runAiUntilTurnEndOrWin(engLethal, 0, 15);
  assert.equal(engLethal.winner, 0, "AI must finish the opponent for lethal this turn!");
  engLethal.destroy();
  console.log("[PASS] 3. AI takes immediate lethal (TO_BP) and refuses damage-zeroing combo triggers (Revolving Switchyard)");
}

// ============================================================================
// TEST 4: Harmful Optional Effects vs Mandatory Effects
// ============================================================================
{
  // 4a. Per-effect PSCT inspector distinguishes Ruffian Railcar MZONE burn (skips Battle Phase, NOT +1 searcher) from GY search
  const railcar = findCard("Ruffian Railcar");
  const mzoneInspect = inspectActivatedEffect(runtime ? { runtime } : {}, railcar, { location: OcgLocation.MZONE, description: 0n });
  const gyInspect = inspectActivatedEffect(runtime ? { runtime } : {}, railcar, { location: OcgLocation.GRAVE, description: 0n });
  assert.equal(mzoneInspect.skipsBattlePhase, true, "Ruffian Railcar MZONE effect must flag skipsBattlePhase");
  assert.equal(mzoneInspect.plusOneHere, false, "Ruffian Railcar MZONE effect must NOT inherit GY 'add 1' plusOneHere!");
  assert.equal(gyInspect.plusOneHere, true, "Ruffian Railcar GRAVE effect MUST be recognized as plusOneHere ('add 1')");

  // 4b. Live board: Ruffian Railcar (1800) + Machina Fortress (2500) vs empty field (8000 LP):
  // AI MUST NOT activate Ruffian Railcar's 500 burn (which would forfeit 4300 battle damage!), and instead attacks for 4300!
  const engOpt = buildCustomBoardDuel({
    p0Profile: annaProfile,
    p0Lp: 8000,
    p1Lp: 8000,
    p0Monsters: [
      { name: "Ruffian Railcar", pos: "ATK" },
      { name: "Machina Fortress", pos: "ATK" },
    ],
    p1Monsters: [],
    canBattleTurn1: true,
  });
  runAiUntilTurnEndOrWin(engOpt, 0, 20);
  assert.equal(engOpt.players[1].lp, 8000 - 4300, `Expected 4300 battle damage instead of 500 burn Battle-Phase skip! Opp LP=${engOpt.players[1].lp}`);
  engOpt.destroy();

  // 4c. Mandatory SELECT_CHAIN (forced: true) MUST always return a valid numeric index (never null)
  const engForced = buildCustomBoardDuel({
    p0Profile: annaProfile,
    p0Monsters: [{ name: "Ruffian Railcar", pos: "ATK" }],
    canBattleTurn1: false,
  });
  const forcedResp = chooseOcgAiResponse(engForced, {
    type: OcgMessageType.SELECT_CHAIN,
    player: 0,
    forced: true,
    selects: [{ code: runtime.resolveCode(railcar), controller: 0, location: OcgLocation.GRAVE, sequence: 0 }],
  });
  assert.equal(forcedResp.index, 0, "Mandatory trigger (forced: true) must always resolve with valid index 0");
  engForced.destroy();
  console.log("[PASS] 4. Harmful optional effects declined (Ruffian Railcar MZONE Battle-Phase lock) while mandatory effects resolve");
}

// ============================================================================
// TEST 5: Refuse Unnecessary Boss Monster Sacrifice (Super Dora + Derricrane Tower Protection)
// ============================================================================
{
  const engBossKeep = buildCustomBoardDuel({
    p0Profile: annaProfile,
    p0Lp: 6000,
    p1Lp: 8000,
    p0Extra: [
      "Superdreadnought Rail Cannon Juggernaut Liebe",
      "Double Headed Anger Knuckle",
      "Knightmare Phoenix",
      "S:P Little Knight",
    ],
    p0Monsters: [
      {
        name: "Number 81: Superdreadnought Rail Cannon Super Dora",
        pos: "ATK",
        materials: ["Heavy Freight Train Derricrane", "Night Express Knight"],
      },
      { name: "Ruffian Railcar", pos: "ATK" },
    ],
    p1Monsters: [],
    canBattleTurn1: false, // Turn 1 / no-battle window: Super Dora + Derricrane quick-pop MUST NOT be linked or overlaid away!
  });

  runAiUntilTurnEndOrWin(engBossKeep, 0, 15);
  const stillHasDora = engBossKeep.players[0].monsters.some(
    (m) => m && !m.faceDown && m.card?.name === "Number 81: Superdreadnought Rail Cannon Super Dora"
  );
  assert.equal(
    stillHasDora,
    true,
    "AI must preserve Super Dora (with Derricrane overlay) instead of linking into Anger Knuckle/Phoenix or non-battle Liebe!"
  );
  engBossKeep.destroy();
  console.log("[PASS] 5. Boss Monster preservation keeps Super Dora (with Derricrane quick-pop) over inferior Link/Rank-Up sacrifices");
}

// ============================================================================
// TEST 6: Combo With Unfavorable Intermediate Step (ATK Dip) Leading To Strong Final Board
// ============================================================================
{
  // Two Cyber Dragons on field = 2100 + 2100 = 4200 total ATK.
  // Step 1 (Intermediate Dip): Xyz Summon Cyber Dragon Nova -> drops total field ATK from 4200 down to 2100!
  // Step 2 (Final Payoff): Rank-Up Xyz Summon Cyber Dragon Infinity -> 2700 ATK + live Omni-Negate!
  const engDip = buildCustomBoardDuel({
    p0Profile: zaneProfile,
    p0Lp: 8000,
    p1Lp: 8000,
    p0Extra: ["Cyber Dragon Nova", "Cyber Dragon Infinity"],
    p0Monsters: [
      { name: "Cyber Dragon", pos: "ATK" },
      { name: "Cyber Dragon", pos: "ATK" },
    ],
    p1Monsters: [],
    canBattleTurn1: false, // Turn 1 setup
  });

  runAiUntilTurnEndOrWin(engDip, 0, 20);
  const hasInfinity = engDip.players[0].monsters.some((m) => m && !m.faceDown && m.card?.name === "Cyber Dragon Infinity");
  assert.equal(hasInfinity, true, "AI must traverse intermediate ATK dip (4200 -> 2100 Nova) to reach 2700 Omni-Negate Infinity!");
  engDip.destroy();
  console.log("[PASS] 6. Multi-step lookahead traverses unfavorable intermediate step (4200 -> 2100 Nova) to reach Cyber Dragon Infinity");
}

// ============================================================================
// TEST 7: Resource Conservation & Sole Omni-Negate Discipline When Holding Strong Board
// ============================================================================
{
  const engRes = buildCustomBoardDuel({
    p0Profile: sentinelProfile,
    p0Lp: 8000,
    p1Lp: 8000,
    p0Hand: ["Tenpai Dragon Paidra", "Infinite Impermanence"],
    p1Hand: ["Kuriboh", "Mathmech Circular", "Raigeki"],
    p0Monsters: [
      { name: "Baronne de Fleur", pos: "ATK" },
      { name: "Chaos Angel", pos: "ATK" },
    ],
    p0Backrow: [
      { name: "Mirror Force", faceDown: true },
      { name: "Solemn Strike", faceDown: true },
    ],
    p1Monsters: [],
    canBattleTurn1: false,
  });

  // 7a. Sole live omni-negate (Baronne) MUST hold against low-value opponent bait (Kuriboh) when opponent has 3 cards in hand!
  engRes.turnPlayer = 1;
  const baronneCode = runtime.resolveCode(findCard("Baronne de Fleur"));
  engRes._activeChains = [{ chainSize: 1, card: findCard("Kuriboh"), owner: 1, negated: false }];
  const baitResp = chooseOcgAiResponse(engRes, {
    type: OcgMessageType.SELECT_CHAIN,
    player: 0,
    forced: false,
    selects: [{ code: baronneCode, controller: 0, location: OcgLocation.MZONE, sequence: 0 }],
  });
  assert.equal(baitResp.index, null, "Sole omni-negate (Baronne) must NOT waste negate on low-threat Kuriboh bait");

  // 7b. Same Baronne MUST fire immediately when opponent activates a high-value starter/board-breaker (Mathmech Circular / Raigeki)!
  engRes._activeChains = [{ chainSize: 1, card: findCard("Mathmech Circular"), owner: 1, negated: false }];
  const threatResp = chooseOcgAiResponse(engRes, {
    type: OcgMessageType.SELECT_CHAIN,
    player: 0,
    forced: false,
    selects: [{ code: baronneCode, controller: 0, location: OcgLocation.MZONE, sequence: 0 }],
  });
  assert.equal(threatResp.index, 0, "Sole omni-negate (Baronne) MUST negate high-value choke-point Mathmech Circular");
  engRes.destroy();
  console.log("[PASS] 7. Resource management conserves sole omni-negate against bait and fires on real choke-points");
}

// ============================================================================
// TEST 8: Strict Zero-Cheat Invariance (Hidden Hand, Set Cards, Banished FD, Deck Order + forkForSearch)
// ============================================================================
{
  const ownDeckOrderA = [
    "Heavy Freight Train Derricrane",
    "Ruffian Railcar",
    "Night Express Knight",
    "Super Express Bullet Train",
    "Machina Fortress",
    "Machina Citadel",
    "Urgent Schedule",
    "Limiter Removal",
  ];
  const ownDeckOrderB = [...ownDeckOrderA].reverse();

  const makeWorld = ({ p1Hand, p1SetMonsters, p1SetBackrow, p1Deck, ownDeck }) =>
    buildCustomBoardDuel({
      p0Profile: annaProfile,
      p0Lp: 6500,
      p1Lp: 6500,
      p0Deck: ownDeck,
      p1Deck,
      p0Hand: ["Flying Pegasus Railroad Stampede", "Mystical Space Typhoon", "Revolving Switchyard"],
      p1Hand,
      p0Extra: [
        "Number 81: Superdreadnought Rail Cannon Super Dora",
        "Superdreadnought Rail Cannon Gustav Max",
        "Heavy Armored Train Ironwolf",
      ],
      p0Grave: ["Heavy Freight Train Derricrane"],
      p0Monsters: [{ name: "Night Express Knight", pos: "ATK" }],
      p1Monsters: p1SetMonsters.map((name, zone) => ({ name, zone, faceDown: true, pos: "DEF" })),
      p1Backrow: p1SetBackrow.map((name, zone) => ({ name, zone, faceDown: true })),
      canBattleTurn1: true,
    });

  // World A: Deadly hidden handtraps, lethal traps, flip-destroyer, and normal own deck order
  const worldA = makeWorld({
    p1Hand: ["Ash Blossom & Joyous Spring", "Effect Veiler", "Nibiru, the Primal Being"],
    p1SetMonsters: ["Man-Eater Bug", "Kuriboh"],
    p1SetBackrow: ["Jar of Greed", "Mirror Force"],
    p1Deck: ["Raigeki", "Harpie's Feather Duster", "Dark Hole", "Lightning Storm"],
    ownDeck: ownDeckOrderA,
  });

  // World B: Harmless vanilla bricks in hand, reversed set card positions, and reversed own deck order!
  const worldB = makeWorld({
    p1Hand: ["Kuriboh", "Petit Angel", "Mystical Elf"],
    p1SetMonsters: ["Blue-Eyes White Dragon", "Labyrinth Wall"],
    p1SetBackrow: ["Solemn Judgment", "Upstart Goblin"],
    p1Deck: ["Kuriboh", "Kuriboh", "Kuriboh", "Kuriboh"],
    ownDeck: ownDeckOrderB,
  });

  // 8a. Main Phase 1 decision WITH live forkForSearch lookahead enabled (90ms Tier 5 budget!)
  const idleA = chooseOcgAiResponse(worldA, worldA.pendingPrompt);
  const idleB = chooseOcgAiResponse(worldB, worldB.pendingPrompt);
  assert.ok((worldA.aiSearchStats?.searches || 0) >= 1, "Expected forkForSearch to run in World A");
  assert.ok((worldB.aiSearchStats?.searches || 0) >= 1, "Expected forkForSearch to run in World B");
  assert.deepEqual(
    idleA,
    idleB,
    `ZERO-CHEAT VIOLATION in SELECT_IDLECMD + forkForSearch: World A chose ${JSON.stringify(idleA)} vs World B ${JSON.stringify(idleB)}`
  );

  // 8b. Targeting opponent's face-down backrow with Mystical Space Typhoon must NOT peek at Mirror Force vs Jar of Greed
  worldA.lastActivatedCard = findCard("Mystical Space Typhoon");
  worldB.lastActivatedCard = findCard("Mystical Space Typhoon");
  worldA.lastSelectMsgCode = 502;
  worldB.lastSelectMsgCode = 502;
  const stTargetA = chooseOcgAiResponse(worldA, {
    type: OcgMessageType.SELECT_CARD,
    player: 0,
    min: 1,
    max: 1,
    can_cancel: false,
    selects: [
      { code: runtime.resolveCode(findCard("Jar of Greed")), controller: 1, location: OcgLocation.SZONE, sequence: 0, position: OcgPosition.FACEDOWN_DEFENSE },
      { code: runtime.resolveCode(findCard("Mirror Force")), controller: 1, location: OcgLocation.SZONE, sequence: 1, position: OcgPosition.FACEDOWN_DEFENSE },
    ],
  });
  const stTargetB = chooseOcgAiResponse(worldB, {
    type: OcgMessageType.SELECT_CARD,
    player: 0,
    min: 1,
    max: 1,
    can_cancel: false,
    selects: [
      { code: runtime.resolveCode(findCard("Mirror Force")), controller: 1, location: OcgLocation.SZONE, sequence: 0, position: OcgPosition.FACEDOWN_DEFENSE },
      { code: runtime.resolveCode(findCard("Jar of Greed")), controller: 1, location: OcgLocation.SZONE, sequence: 1, position: OcgPosition.FACEDOWN_DEFENSE },
    ],
  });
  assert.deepEqual(
    stTargetA,
    stTargetB,
    `ZERO-CHEAT VIOLATION in SELECT_CARD on face-down backrow: ${JSON.stringify(stTargetA)} vs ${JSON.stringify(stTargetB)}`
  );

  // 8c. Targeting opponent's face-down monsters must NOT peek at Blue-Eyes (2500 DEF) vs Kuriboh (200 DEF)
  worldA.lastActivatedCard = findCard("Raigeki Break");
  worldB.lastActivatedCard = findCard("Raigeki Break");
  const monTargetA = chooseOcgAiResponse(worldA, {
    type: OcgMessageType.SELECT_CARD,
    player: 0,
    min: 1,
    max: 1,
    can_cancel: false,
    selects: [
      { code: runtime.resolveCode(findCard("Kuriboh")), controller: 1, location: OcgLocation.MZONE, sequence: 0, position: OcgPosition.FACEDOWN_DEFENSE },
      { code: runtime.resolveCode(findCard("Blue-Eyes White Dragon")), controller: 1, location: OcgLocation.MZONE, sequence: 1, position: OcgPosition.FACEDOWN_DEFENSE },
    ],
  });
  const monTargetB = chooseOcgAiResponse(worldB, {
    type: OcgMessageType.SELECT_CARD,
    player: 0,
    min: 1,
    max: 1,
    can_cancel: false,
    selects: [
      { code: runtime.resolveCode(findCard("Blue-Eyes White Dragon")), controller: 1, location: OcgLocation.MZONE, sequence: 0, position: OcgPosition.FACEDOWN_DEFENSE },
      { code: runtime.resolveCode(findCard("Kuriboh")), controller: 1, location: OcgLocation.MZONE, sequence: 1, position: OcgPosition.FACEDOWN_DEFENSE },
    ],
  });
  assert.deepEqual(
    monTargetA,
    monTargetB,
    `ZERO-CHEAT VIOLATION in SELECT_CARD on face-down monsters: ${JSON.stringify(monTargetA)} vs ${JSON.stringify(monTargetB)}`
  );

  // 8d. Face-down banished opponent cards must NOT influence ANNOUNCE_CARD
  worldA.players[1].banished = [{ ...findCard("Infinite Impermanence"), _banishedFaceDown: true }];
  worldB.players[1].banished = [{ ...findCard("Solemn Judgment"), _banishedFaceDown: true }];
  const annA = chooseOcgAiResponse(worldA, { type: OcgMessageType.ANNOUNCE_CARD, player: 0, opcodes: [] });
  const annB = chooseOcgAiResponse(worldB, { type: OcgMessageType.ANNOUNCE_CARD, player: 0, opcodes: [] });
  assert.deepEqual(annA, annB, "ZERO-CHEAT VIOLATION in ANNOUNCE_CARD from face-down banished cards");

  worldA.destroy();
  worldB.destroy();
  console.log("[PASS] 8. Zero-Cheat invariance verified across hidden hand, set backrow, set monsters, face-down banish, deck order & forkForSearch");
}

// ============================================================================
// TEST 9: No Infinite Loop, Stall, Or Repetitive Action Cycling + Personality Differentiation
// ============================================================================
{
  // 9a. Personality differentiation check across all 5 profiles
  const profiles = ["Standard", "Juggernaut", "Sentinel", "Virtuoso", "Apex"].map((bossProfile) => ({
    id: `test_${bossProfile.toLowerCase()}`,
    tier: 5,
    bossProfile,
  }));
  const modSnapshots = new Map();
  for (const spec of profiles) {
    const e = new OcgDuelEngine(runtime, { humanSide: -1, p0AiProfile: spec });
    modSnapshots.set(spec.bossProfile, getTacticalModifiers(e, 0));
    e.destroy();
  }
  assert.ok(modSnapshots.get("Juggernaut").searchAtkWeight > modSnapshots.get("Sentinel").searchAtkWeight);
  assert.ok(modSnapshots.get("Sentinel").searchReserveWeight > modSnapshots.get("Juggernaut").searchReserveWeight);
  assert.ok(modSnapshots.get("Sentinel").winningHoldMargin < modSnapshots.get("Virtuoso").winningHoldMargin);
  assert.ok(modSnapshots.get("Virtuoso").comboPlanScale > modSnapshots.get("Sentinel").comboPlanScale);
  assert.ok(modSnapshots.get("Apex").losingRiskBonus > modSnapshots.get("Sentinel").losingRiskBonus);

  // 9b. Locked board under Swords of Revealing Light + reusable continuous effects terminates cleanly in < 25 prompts
  const engLoop = buildCustomBoardDuel({
    p0Profile: playmakerProfile,
    p1Profile: annaProfile,
    p0Hand: ["Book of Moon", "Enemy Controller"],
    p0Monsters: [{ name: "Decode Talker", pos: "ATK" }, { name: "Splash Mage", pos: "ATK" }],
    p1Monsters: [{ name: "Machina Fortress", pos: "DEF" }],
    p1Backrow: [{ name: "Swords of Revealing Light", faceDown: false }],
    canBattleTurn1: true,
  });
  const stepsTaken = runAiUntilTurnEndOrWin(engLoop, 0, 35);
  assert.ok(stepsTaken < 25, `Expected clean turn termination without looping, took ${stepsTaken} steps`);
  assert.notEqual(engLoop.turn, 1, "Turn 1 must advance cleanly to Turn 2 without stalling");
  engLoop.destroy();
  console.log("[PASS] 9. Anti-loop / anti-stall turn termination (<25 steps) and 5-Personality differentiation verified");
}

// ============================================================================
// TEST 10: Exact Anna Kaboom Playtest Reproduction (Video 16:30–17:20, Turn 16)
// ============================================================================
{
  // 10a. Exact Turn 16 Board from Playtest Video (Swords of Revealing Light T2 active on Player's field):
  // Anna controls:
  //   - Ruffian Railcar (1800/1000 ATK)
  //   - Number 81: Superdreadnought Rail Cannon Super Dora (3200/4000 ATK, 2 materials: Derricrane + Flying Pegasus)
  //   - Machina Fortress (2500/1600 ATK)
  //   - Revolving Switchyard (Field Spell)
  //   - Limiter Removal (Set in backrow from earlier turn -> legal to activate!)
  // Player controls:
  //   - Spear Dragon (1900/0 ATK)
  //   - Swords of Revealing Light (face-up)
  const annaLogs = [];
  setAiDebugMode(true, (line) => annaLogs.push(line));
  const engAnna = buildCustomBoardDuel({
    p0Profile: annaProfile,
    p0Lp: 4500,
    p1Lp: 2700,
    p0Deck: [
      "Super Express Bullet Train",
      "Night Express Knight",
      "Heavy Freight Train Derricrane",
      "Machina Citadel",
      "Urgent Schedule",
    ],
    p1Deck: ["Kuriboh", "Book of Moon", "Dark Magician"],
    p0Hand: ["Super Express Bullet Train", "Heavy Freight Train Derricrane"],
    p1Hand: [],
    p0Extra: annaProfile.fusionNames,
    p0Monsters: [
      { name: "Ruffian Railcar", pos: "ATK" },
      {
        name: "Number 81: Superdreadnought Rail Cannon Super Dora",
        pos: "ATK",
        materials: ["Heavy Freight Train Derricrane", "Night Express Knight"],
      },
      { name: "Machina Fortress", pos: "ATK" },
    ],
    p0Backrow: [{ name: "Limiter Removal", faceDown: true }],
    p0Field: { name: "Revolving Switchyard", faceDown: false },
    p1Monsters: [{ name: "Spear Dragon", pos: "ATK" }],
    p1Backrow: [{ name: "Swords of Revealing Light", faceDown: false }],
    canBattleTurn1: true,
  });

  const annaBoard = evaluateStrategicBoard(engAnna, 0);
  assert.equal(annaBoard.strategicState, "WINNING", "Anna's Super Dora + Machina Fortress + Ruffian Railcar board must be WINNING");
  assert.equal(annaBoard.cannotBattleThisTurn, true, "Swords of Revealing Light must mark cannotBattleThisTurn = true");

  runAiUntilTurnEndOrWin(engAnna, 0, 30);
  setAiDebugMode(false);

  const annaFieldNames = engAnna.players[0].monsters.filter(Boolean).map((m) => m.card?.name);
  const annaGyNames = engAnna.players[0].graveyard.map((c) => c.name);

  assert.equal(
    annaGyNames.includes("Limiter Removal"),
    false,
    `Anna Kaboom MUST NOT activate Limiter Removal under Swords of Revealing Light! GY=${annaGyNames.join(", ")}`
  );
  assert.ok(
    annaFieldNames.includes("Number 81: Superdreadnought Rail Cannon Super Dora"),
    `Super Dora MUST survive intact on Anna's field! Remaining field=${annaFieldNames.join(", ")}`
  );
  assert.ok(
    annaFieldNames.includes("Machina Fortress"),
    `Machina Fortress MUST survive intact on Anna's field! Remaining field=${annaFieldNames.join(", ")}`
  );
  assert.ok(
    annaLogs.some((l) => l.includes("[AI] Board state: WINNING")),
    `Expected WINNING debug trace for Anna Kaboom, got:\n${annaLogs.join("\n")}`
  );
  const lastTrace = getLastAiDecisionTrace(engAnna);
  assert.ok(lastTrace && lastTrace.boardState === "WINNING", "Expected recorded trace with WINNING boardState");
  engAnna.destroy();

  // 10b. Without Swords of Revealing Light on opponent's field:
  // Anna MUST NOT skip her Battle Phase with Ruffian Railcar's 500 burn, and instead attacks over Spear Dragon for LETHAL!
  const engAnnaOpen = buildCustomBoardDuel({
    p0Profile: annaProfile,
    p0Lp: 4500,
    p1Lp: 2700,
    p0Deck: ["Super Express Bullet Train", "Night Express Knight"],
    p0Hand: ["Super Express Bullet Train"],
    p0Extra: annaProfile.fusionNames,
    p0Monsters: [
      { name: "Ruffian Railcar", pos: "ATK" },
      {
        name: "Number 81: Superdreadnought Rail Cannon Super Dora",
        pos: "ATK",
        materials: ["Heavy Freight Train Derricrane", "Night Express Knight"],
      },
      { name: "Machina Fortress", pos: "ATK" },
    ],
    p0Backrow: [{ name: "Limiter Removal", faceDown: true }],
    p0Field: { name: "Revolving Switchyard", faceDown: false },
    p1Monsters: [{ name: "Spear Dragon", pos: "ATK" }],
    p1Backrow: [],
    canBattleTurn1: true,
  });

  runAiUntilTurnEndOrWin(engAnnaOpen, 0, 25);
  assert.equal(engAnnaOpen.winner, 0, "Without Swords of Revealing Light, Anna Kaboom must take immediate lethal instead of skipping Battle Phase!");
  engAnnaOpen.destroy();

  console.log("[PASS] 10. Anna Kaboom Turn 16 playtest regression PASSED (preserves Super Dora + Machina Fortress under Swords; takes lethal when unblocked)");
}

console.log("\nALL 10 STRATEGIC AI OVERHAUL REGRESSION TESTS PASSED!");
