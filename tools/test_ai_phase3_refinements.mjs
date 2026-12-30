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
  noStandbyPhase = false,
  seed = [30301, 30302, 30303, 30304],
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
  if (noStandbyPhase) flags |= OcgDuelMode.NO_STANDBY_PHASE;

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

function runAiTurn(eng, maxSteps = 50) {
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
const playmakerProfile = CPU_OPPONENTS.find((c) => c.id === "cpu_playmaker_link");
const soulburnerProfile = CPU_OPPONENTS.find((c) => c.id === "cpu_t6_soulburner");
const zaneProfile = CPU_OPPONENTS.find((c) => c.id === "cpu_t6_cyber_infinity");
const rexProfile = CPU_OPPONENTS.find((c) => c.id === "cpu_t1_rex");
const zOneProfile = CPU_OPPONENTS.find((c) => c.id === "cpu_t6_z_one");
const initialCallbacks = getWasmCallbacks();

// ============================================================================
// TEST 1: Zeroed-Damage Empty-Board Battle Skip (Anna vs Ghost Gal Game 14 Turn 6)
// ============================================================================
{
  const eng = buildCustomBoardDuel({
    p0Profile: annaProfile,
    p0Lp: 8000,
    p1Lp: 1500,
    p0Monsters: [
      { name: "Night Express Knight", pos: "ATK" },
      { name: "Machina Fortress", pos: "ATK" },
      { name: "Machina Citadel", pos: "ATK" },
    ],
    p0Field: { name: "Revolving Switchyard", faceDown: false },
    p1Monsters: [],
    p1Backrow: [
      { name: "Altergeist Protocol", faceDown: false },
      { name: "Altergeist Manifestation", faceDown: true },
    ],
    p1Grave: ["Altergeist Marionetter"],
    canBattleTurn1: true,
  });
  // Simulate Revolving Switchyard having resolved earlier this turn (zero battle damage for P0)
  eng._turnDamageZeroed[0] = true;
  const resp = chooseOcgAiResponse(eng, eng.pendingPrompt);
  assert.equal(
    resp.action,
    SelectIdleCMDAction.TO_EP,
    `Test 1: Must NOT enter Battle Phase for 0-damage direct attacks into set traps, got ${JSON.stringify(resp)}`
  );
  eng.destroy();
  console.log("[PASS] 1. Skips 0-damage direct-attack Battle Phase under Revolving Switchyard lock");
}

// ============================================================================
// TEST 2: SEGOC Simultaneous Triggers & Chain-Blocking (Accesscode Talker + Update Jammer OTK)
// ============================================================================
{
  const eng = buildCustomBoardDuel({
    p0Profile: playmakerProfile,
    p0Lp: 8000,
    p1Lp: 8000,
    p0Monsters: [
      { name: "Update Jammer", pos: "ATK", zone: 0 },
      { name: "Transcode Talker", pos: "ATK", zone: 5 },
    ],
    p0Extra: ["Accesscode Talker"],
    p0Grave: ["Backup Secretary"],
    p1Monsters: [],
    p1Backrow: [{ name: "Infinite Impermanence", faceDown: true }],
    p1Field: { name: "Boot Sector Launch", faceDown: false },
    canBattleTurn1: true,
  });
  runAiTurn(eng, 45);
  assert.equal(
    eng.winner,
    0,
    `Test 2: Accesscode Talker + Update Jammer SEGOC must boost to 5300 ATK x 2 attacks, chain-block Imperm, and OTK 8000 LP! (p1 LP=${eng.players[1].lp})`
  );
  eng.destroy();
  console.log("[PASS] 2. SEGOC simultaneous triggers & Chain-Blocking execute 5300x2 Accesscode Talker Turn-2 OTK");
}

// ============================================================================
// TEST 3: Opponent-Field Monster Gifting Guards (Weasel, Jizukiru Kaiju, Gilasaurus)
// ============================================================================
{
  // 3a. Salamangreat Weasel GY trigger: must decline gifting a monster at low LP (775 LP) when best own monster is 2000 ATK
  const engWeasel = buildCustomBoardDuel({
    p0Profile: soulburnerProfile,
    p0Lp: 775,
    p1Lp: 3500,
    p0Monsters: [
      { name: "Salamangreat Weasel", pos: "ATK" },
      { name: "Salamangreat Foxy", pos: "ATK" },
    ],
    p0Grave: ["Salamangreat Heatleo"],
    p0Extra: ["Salamangreat Miragestallio"],
    p1Monsters: [{ name: "Kamion, the Timelord", pos: "ATK" }],
    canBattleTurn1: false,
  });
  runAiTurn(engWeasel, 25);
  assert.equal(
    engWeasel.players[1].monsters.some((m) => m?.card?.name === "Salamangreat Heatleo"),
    false,
    "3a: Weasel must NOT gift a 2300 ATK Heatleo to opponent when at 775 LP!"
  );
  engWeasel.destroy();

  // 3b. Jizukiru Kaiju: must NOT tribute opponent's harmless 1700 DEF monster when Cyber Dragon Infinity + Cyber Dragon dominate
  const engKaiju = buildCustomBoardDuel({
    p0Profile: zaneProfile,
    p0Lp: 8000,
    p1Lp: 8000,
    p0Monsters: [
      {
        name: "Cyber Dragon Nova",
        pos: "ATK",
        materials: ["Cyber Dragon", "Galaxy Soldier"],
      },
      { name: "Cyber Dragon", pos: "ATK" },
    ],
    p0Extra: ["Cyber Dragon Infinity"],
    p0Hand: ["Jizukiru, the Star Destroying Kaiju", "Cyber Dragon Nachster"],
    p1Monsters: [{ name: "Apprentice Illusion Magician", pos: "DEF" }],
    canBattleTurn1: true,
  });
  // Rank-up Nova -> Infinity using official OCGCore overlay procedure
  {
    const infIdx = engKaiju.pendingPrompt.special_summons.findIndex((s) => runtime.toWctCard(s.code)?.name === "Cyber Dragon Infinity");
    assert.ok(infIdx !== -1, "3b setup: Infinity must be rank-up summonable over Nova");
    engKaiju.submitResponse({ type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_SPECIAL_SUMMON, index: infIdx });
    let g = 0;
    while (g++ < 15 && engKaiju.pendingPrompt && engKaiju.pendingPrompt.type !== OcgMessageType.SELECT_IDLECMD) {
      const pr = engKaiju.pendingPrompt;
      if (pr.type === OcgMessageType.SELECT_POSITION) {
        engKaiju.submitResponse({ type: OcgResponseType.SELECT_POSITION, position: OcgPosition.FACEUP_ATTACK });
      } else if (pr.type === OcgMessageType.SELECT_UNSELECT_CARD) {
        engKaiju.submitResponse({ type: OcgResponseType.SELECT_UNSELECT_CARD, index: (pr.unselect_cards || []).length >= 1 ? null : 0 });
      } else if (pr.type === OcgMessageType.SELECT_CHAIN && !pr.forced) {
        engKaiju.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: null });
      } else {
        engKaiju.submitResponse(engKaiju._buildSafeCpuFallback(pr, 0));
      }
    }
    engKaiju._syncBoardFromCore();
  }
  const kaijuMove = chooseOcgAiResponse(engKaiju, engKaiju.pendingPrompt);
  const spUsed =
    kaijuMove.action === SelectIdleCMDAction.SELECT_SPECIAL_SUMMON
      ? runtime.toWctCard(engKaiju.pendingPrompt.special_summons[kaijuMove.index]?.code)?.name
      : null;
  assert.notEqual(spUsed, "Jizukiru, the Star Destroying Kaiju", "3b: Must NOT Kaiju a harmless 1700 DEF monster into a 3300 ATK Kaiju!");
  engKaiju.destroy();

  // 3c. Gilasaurus: must NOT Special Summon from hand when Ultimate Conductor Tyranno + Sabersaurus (5400 ATK vs 5000 LP) hold lethal and opp has 2800/2400 boss in GY
  const engGila = buildCustomBoardDuel({
    p0Profile: rexProfile,
    p0Lp: 1400,
    p1Lp: 5000,
    p0Monsters: [
      { name: "Ultimate Conductor Tyranno", pos: "ATK" },
      { name: "Sabersaurus", pos: "ATK" },
    ],
    p0Hand: ["Gilasaurus", "Super Conductor Tyranno"],
    p1Monsters: [],
    p1Backrow: [{ name: "Dark Contract with the Swamp King", faceDown: false }],
    p1Grave: ["D/D/D Flame High King Genghis"],
    canBattleTurn1: true,
  });
  runAiTurn(engGila, 25);
  assert.equal(engGila.winner, 0, `3c: Must NOT gift opponent Genghis via Gilasaurus — must swing 5400 >= 5000 lethal! (p1 LP=${engGila.players[1].lp})`);
  engGila.destroy();
  console.log("[PASS] 3. Opponent-field monster gifting guards (Salamangreat Weasel, Jizukiru Kaiju, Gilasaurus)");
}

// ============================================================================
// TEST 4: Non-Reincarnated Link-4, Main-Phase-2 Boss & 4000-ATK Material Preservation
// ============================================================================
{
  // 4a. Non-reincarnated Salamangreat Pyro Phoenix must NOT consume 4 monsters including Raging Phoenix
  const engPyro = buildCustomBoardDuel({
    p0Profile: soulburnerProfile,
    p0Lp: 4000,
    p1Lp: 1100,
    p0Monsters: [
      { name: "Salamangreat Balelynx", pos: "ATK" },
      { name: "Salamangreat Balelynx", pos: "ATK" },
      { name: "Salamangreat Foxy", pos: "DEF" },
      { name: "Salamangreat Raging Phoenix", pos: "ATK", zone: 5 },
    ],
    p0Extra: ["Salamangreat Pyro Phoenix"],
    p1Monsters: [{ name: "Sandaion, the Timelord", pos: "ATK" }],
    canBattleTurn1: true,
  });
  runAiTurn(engPyro, 25);
  assert.ok(
    engPyro.players[0].monsters.some((m) => m?.card?.name === "Salamangreat Raging Phoenix"),
    "4a: Must preserve Raging Phoenix instead of collapsing 4 monsters into non-reincarnated Pyro Phoenix!"
  );
  engPyro.destroy();

  // 4b. Sephylon (4000 ATK) must attack in Main 1 BEFORE overlaying into Super Dora (3200 ATK)
  const engSeph = buildCustomBoardDuel({
    p0Profile: zOneProfile,
    p0Lp: 5200,
    p1Lp: 4000,
    p0Monsters: [
      { name: "Sephylon, the Ultimate Timelord", pos: "ATK" },
      { name: "Gabrion, the Timelord", pos: "DEF" },
    ],
    p0Extra: ["Number 81: Superdreadnought Rail Cannon Super Dora"],
    p1Monsters: [{ name: "Salamangreat Miragestallio", pos: "ATK" }], // 2000 ATK
    canBattleTurn1: true,
  });
  const sephMove = chooseOcgAiResponse(engSeph, engSeph.pendingPrompt);
  const sephSp =
    sephMove.action === SelectIdleCMDAction.SELECT_SPECIAL_SUMMON
      ? runtime.toWctCard(engSeph.pendingPrompt.special_summons[sephMove.index]?.code)?.name
      : null;
  assert.notEqual(sephSp, "Number 81: Superdreadnought Rail Cannon Super Dora", "4b: Must attack with 4000 ATK Sephylon before overlaying into 3200 Super Dora!");
  engSeph.destroy();
  console.log("[PASS] 4. Preserves Raging Phoenix vs non-reincarnated Pyro Phoenix and 4000 ATK Sephylon before Battle Phase");
}

// ============================================================================
// TEST 5: Advance Draw Deferred From Main Phase 1 Until Main Phase 2
// ============================================================================
{
  const engAdv = buildCustomBoardDuel({
    p0Profile: zOneProfile,
    p0Lp: 8000,
    p1Lp: 8000,
    p0Monsters: [{ name: "Sandaion, the Timelord", pos: "ATK" }],
    p0Hand: ["Advance Draw"],
    p1Monsters: [{ name: "Salamangreat Balelynx", pos: "ATK" }],
    canBattleTurn1: true,
    noStandbyPhase: true,
  });
  const firstAction = chooseOcgAiResponse(engAdv, engAdv.pendingPrompt);
  assert.equal(
    firstAction.action,
    SelectIdleCMDAction.TO_BP,
    `Test 5: Must enter Battle Phase with Sandaion (2000 burn!) BEFORE tributing to Advance Draw in Main 2, got ${JSON.stringify(firstAction)}`
  );
  runAiTurn(engAdv, 25);
  assert.equal(engAdv.players[1].lp, 6000, "Test 5: Sandaion must deal 2000 battle-phase burn before Main Phase 2!");
  engAdv.destroy();
  console.log("[PASS] 5. Advance Draw defers tributing Sandaion until Main Phase 2 after 2000 burn");
}

// ============================================================================
// TEST 6: Turn-1 Stepping-Stone State & Public Maxx "C" Anti-Overextension
// ============================================================================
{
  // 6a. Three fragile Turn-1 stepping stones (<= 1200 ATK, 0 bosses/negates/protections/traps) classify as EQUAL (combo still building!)
  const engT1 = buildCustomBoardDuel({
    p0Monsters: [
      { name: "Striker Dragon", pos: "ATK" },
      { name: "Black Metal Dragon", pos: "DEF" },
      { name: "Dragunity Knight - Romulus", pos: "ATK", zone: 5 },
    ],
    p0Hand: ["Chaos Space", "White Dragon Wyverburster", "Rokket Recharger", "Dragon Ravine"],
    p1Hand: ["Kuriboh", "Kuriboh"],
    canBattleTurn1: false,
  });
  const t1Eval = evaluateStrategicBoard(engT1, 0);
  assert.equal(
    t1Eval.strategicState,
    "EQUAL",
    `6a: Unprotected Turn-1 <=1200 ATK stepping stones must classify as EQUAL (not premature WINNING), got ${t1Eval.strategicState}`
  );
  engT1.destroy();

  // 6b. Under publicly resolved opponent Maxx "C" with an established boss/negate on Turn 1, AI stops marginal extensions
  const engMaxx = buildCustomBoardDuel({
    p0Monsters: [{ name: "Baronne de Fleur", pos: "ATK" }],
    p0Hand: ["Cyber Dragon", "Kuriboh"], // Cyber Dragon can't SS here; use Monster Reborn!
    p0Grave: ["Alexandrite Dragon"],
    p1Monsters: [],
    canBattleTurn1: false,
  });
  engMaxx.players[0].hand = [findCard("Monster Reborn")];
  // Rebuild clean board with Monster Reborn in hand under active opponent Maxx "C"
  engMaxx.destroy();

  const engMaxx2 = buildCustomBoardDuel({
    p0Monsters: [{ name: "Baronne de Fleur", pos: "ATK" }],
    p0Hand: ["Monster Reborn"],
    p0Grave: ["Alexandrite Dragon"],
    p1Hand: ["Kuriboh", "Kuriboh", "Kuriboh"],
    canBattleTurn1: false,
    noStandbyPhase: true,
  });
  engMaxx2._turnMaxxC[1] = true;
  const maxxResp = chooseOcgAiResponse(engMaxx2, engMaxx2.pendingPrompt);
  assert.equal(
    maxxResp.action,
    SelectIdleCMDAction.TO_EP,
    `6b: With Baronne already live on Turn 1 under resolved opponent Maxx "C", AI must hold Monster Reborn instead of overextending, got ${JSON.stringify(maxxResp)}`
  );
  engMaxx2.destroy();
  console.log("[PASS] 6. Unprotected Turn-1 stepping stones stay EQUAL and active opponent Maxx \"C\" halts marginal Turn-1 overextension");
}

assert.equal(getWasmCallbacks(), initialCallbacks, "Zero WASM callback leaks after Phase 3 regression tests");
console.log("ALL 6 PHASE 3 TACTICAL REFINEMENT REGRESSION TESTS PASSED!");
