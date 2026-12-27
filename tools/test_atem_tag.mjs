import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

import {
  STARTER_DECKS,
  CPU_OPPONENTS,
  buildCardLookup,
  resolveCardByName,
  resolveNamesToCards,
} from "../public/js/data/presets.js";
import {
  loadOcgRuntime,
  OcgDuelEngine,
  OcgMessageType,
  OcgResponseType,
  SelectIdleCMDAction,
} from "../public/js/engine/ocg_engine.js";
import { chooseOcgAiResponse } from "../public/js/engine/ocg_ai.js";
import {
  ATEM_MIRACLE_CODES,
  AtemTagController,
  checkAtemAwakening,
  isAtemTagAllowed,
} from "../public/js/engine/atem_tag.js";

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
  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const out = {};
  let pos = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const lfhOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
    pos += 46 + nameLen + extraLen + commentLen;
    const dataStart = lfhOffset + 30 + buf.readUInt16LE(lfhOffset + 26) + buf.readUInt16LE(lfhOffset + 28);
    const rawSlice = buf.subarray(dataStart, dataStart + compSize);
    out[name] = method === 0 ? rawSlice.toString("utf8") : zlib.inflateRawSync(rawSlice).toString("utf8");
  }
  return out;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const wasmBinary = fs.readFileSync(path.join(rootDir, "public", "js", "vendor", "ocgcore", "ocgcore.sync.wasm"));
const cards = JSON.parse(fs.readFileSync(path.join(rootDir, "data", "all_cards.json"), "utf8"));
const ocgCards = JSON.parse(fs.readFileSync(path.join(rootDir, "data", "ocg_cards_full.json"), "utf8"));
const ocgScripts = readScriptsZip(path.join(rootDir, "data", "ocg_scripts.zip"));
const ocgStrings = JSON.parse(fs.readFileSync(path.join(rootDir, "data", "ocg_strings.json"), "utf8"));

const { byId, byName } = buildCardLookup(cards);
const runtime = await loadOcgRuntime({
  wasmBinary: new Uint8Array(wasmBinary),
  ocgCards,
  ocgScripts,
  ocgStrings,
  byId,
  byName,
});

// 1. Scope rules
const glitchBoss = CPU_OPPONENTS.find((c) => c.isGlitchBoss);
const yamiBoss = CPU_OPPONENTS.find((c) => c.avatarId === "yami-yugi");
const allowedBosses = CPU_OPPONENTS.filter((c) => isAtemTagAllowed("duel", c));
assert.equal(isAtemTagAllowed("puzzle", CPU_OPPONENTS[0]), false, "Must be hidden in Duel Puzzles");
assert.equal(isAtemTagAllowed("duel", glitchBoss), false, "Must be hidden vs Glitch Boss");
assert.equal(isAtemTagAllowed("duel", yamiBoss), false, "Must be hidden vs Yami Yugi Tier VI");
assert.equal(allowedBosses.length, CPU_OPPONENTS.length - 2, "Should be allowed on all other bosses");
console.log(`[PASS] 1. Scope checks (${allowedBosses.length} bosses allowed; Puzzle/Glitch/Yami Yugi excluded)`);

// Verify every miracle code exists in OCGCore data
for (const code of ATEM_MIRACLE_CODES) {
  assert.ok(runtime.getOcgCardData(code), `Missing OCG card data for miracle code ${code}`);
}

// 2. Crisis Awakening checks
{
  const fakeEngine = {
    winner: null,
    players: [
      { lp: 8000, deck: new Array(35).fill({}) },
      { lp: 8000, monsters: [{ faceDown: false, card: { atk: 1800 } }] },
    ],
    getStat: (s, z) => fakeEngine.players[s].monsters[z].card.atk,
  };
  assert.equal(checkAtemAwakening(fakeEngine).awakened, false, "Safe board should stay locked");

  fakeEngine.players[0].lp = 4000;
  assert.equal(checkAtemAwakening(fakeEngine).awakened, true, "LP <= 4000 should awaken");

  fakeEngine.players[0].lp = 8000;
  fakeEngine.players[1].monsters = [{ faceDown: false, card: { atk: 2500 } }];
  assert.equal(checkAtemAwakening(fakeEngine).awakened, true, "Opp ATK >= 2500 should awaken");

  fakeEngine.players[1].monsters = [{ faceDown: false, card: { atk: 2000 } }];
  fakeEngine.players[0].lp = 1900;
  assert.equal(checkAtemAwakening(fakeEngine).awakened, true, "Lethal board ATK >= P0 LP should awaken");

  fakeEngine.players[0].lp = 4500;
  fakeEngine.players[1].monsters = [
    { faceDown: false, pos: "DEF", card: { atk: 2000 } },
    { faceDown: false, pos: "DEF", card: { atk: 2000 } },
    { faceDown: false, pos: "DEF", card: { atk: 2000 } },
  ];
  assert.equal(checkAtemAwakening(fakeEngine).awakened, false, "DEF non-Link monsters must not trigger LETHAL THREAT");

  fakeEngine.players[1].monsters = [
    { faceDown: false, pos: "ATK", card: { atk: 2000 } },
    { faceDown: false, pos: "ATK", card: { atk: 2000 } },
    { faceDown: false, pos: "ATK", card: { atk: 2000 } },
  ];
  const lethalRes = checkAtemAwakening(fakeEngine);
  assert.equal(lethalRes.awakened, true, "ATK monsters totaling >= P0 LP should awaken");
  assert.equal(lethalRes.reason, "LETHAL THREAT", "Reason should be LETHAL THREAT");

  fakeEngine.players[0].lp = 8000;
  fakeEngine.players[1].monsters = [];
  fakeEngine.players[0].deck = [{}, {}, {}];
  assert.equal(checkAtemAwakening(fakeEngine).awakened, true, "Deck <= 3 should awaken");
}
console.log("[PASS] 2. Crisis Awakening conditions verified");

function runAtemDuelToFinish(engine, atem, maxSteps = 500) {
  for (let i = 0; i < maxSteps && engine.winner === null; i++) {
    const p = engine.pendingPrompt;
    if (!p) break;
    if (p.player === 0) atem.beforeAiStep(p);
    if (engine.winner !== null) break;
    let resp = null;
    try {
      resp = chooseOcgAiResponse(engine, p);
    } catch (_) {}
    if (!resp) resp = engine._buildSafeCpuFallback?.(p, 0);
    if (!resp) break;
    engine.submitResponse(resp);
    atem.afterStep();
  }
}

// 3. Worst-Case MP2 Guaranteed-Death Survival & 100% Win
{
  const banners = [];
  let atem = null;
  const eng = new OcgDuelEngine(runtime, {
    humanSide: 0,
    p0Name: "Yugi",
    p1Name: "Kaiba",
    onEvent: (ev) => atem?.handleEngineEvent(ev),
  });
  const puzzle = {
    title: "Worst Case Lethal",
    playerLp: 500,
    oppLp: 8000,
    playerDeckNames: Array(15).fill("Kuriboh"),
    oppDeckNames: Array(15).fill("Blue-Eyes White Dragon"),
    playerHandNames: [],
    playerMonsters: [],
    oppMonsters: [
      { name: "Blue-Eyes White Dragon", pos: "ATK" },
      { name: "Blue-Eyes White Dragon", pos: "ATK" },
    ],
    playerBackrow: [],
    oppBackrow: [],
  };
  eng.loadPuzzleState(puzzle, (n) => resolveCardByName(byName, n), (ns) => resolveNamesToCards(byName, ns));
  assert.equal(checkAtemAwakening(eng).awakened, true, "500 LP vs 2x BEWD must awaken");

  atem = new AtemTagController(eng, { onSkillBanner: (b) => banners.push(b) });
  assert.equal(atem.activate(), true, "Lua hook should install cleanly");
  assert.equal(eng.isHuman(0), false, "Atem takeover switches P0 to AI");

  runAtemDuelToFinish(eng, atem, 400);
  assert.equal(eng.winner, 0, `Expected Atem win, got winner=${eng.winner} (${eng.winReason})`);
  assert.equal(eng.winReason, "Life Points reached 0", `Expected honest LP win, got ${eng.winReason}`);
  assert.ok(eng.players[0].lp >= 100, `P0 LP must remain >= 100, got ${eng.players[0].lp}`);
  assert.equal(eng.coreErrors.length, 0, `Unexpected coreErrors: ${JSON.stringify(eng.coreErrors)}`);
  console.log(`[PASS] 3. Worst-Case Lethal Survival -> Winner: P0 (${eng.winReason}), Final LP: ${eng.players[0].lp}, Banners: ${banners.map((b) => b.title).join(" -> ")}`);
}

// 4. Anti Deck-Out (0 cards in Deck) 100% Win
{
  let atem = null;
  const eng = new OcgDuelEngine(runtime, {
    humanSide: 0,
    p0Name: "Yugi",
    p1Name: "Deck Out Boss",
    onEvent: (ev) => atem?.handleEngineEvent(ev),
  });
  const puzzle = {
    title: "Deck Out Crisis",
    playerLp: 1000,
    oppLp: 8000,
    playerDeckNames: [],
    oppDeckNames: Array(15).fill("Blue-Eyes White Dragon"),
    playerHandNames: ["Kuriboh"],
    playerMonsters: [],
    oppMonsters: [{ name: "Blue-Eyes White Dragon", pos: "ATK" }],
    playerBackrow: [],
    oppBackrow: [],
  };
  eng.loadPuzzleState(puzzle, (n) => resolveCardByName(byName, n), (ns) => resolveNamesToCards(byName, ns));
  atem = new AtemTagController(eng);
  atem.activate();
  runAtemDuelToFinish(eng, atem, 400);
  assert.equal(eng.winner, 0, `Anti deck-out must win, got winner=${eng.winner} (${eng.winReason})`);
  assert.equal(eng.winReason, "Life Points reached 0", `Expected honest LP win on 0-deck, got ${eng.winReason}`);
  assert.equal(eng.coreErrors.length, 0, `Unexpected coreErrors: ${JSON.stringify(eng.coreErrors)}`);
  console.log(`[PASS] 4. Anti Deck-Out (0 Deck) -> Winner: P0 (${eng.winReason}), Final LP: ${eng.players[0].lp}`);
}

// 5. Tough Boss Gauntlet (Starter Deck vs 5 Bosses across Tiers 1-6)
{
  const p0Starter = STARTER_DECKS[0];
  const p0Main = resolveNamesToCards(byName, p0Starter.mainNames);
  const p0Fus = resolveNamesToCards(byName, p0Starter.fusionNames || []);

  const gauntletIds = [
    "cpu_t1_rex",
    "cpu_t2_pegasus",
    "cpu_t3_jaden",
    "cpu_t5_revolver",
    "cpu_t6_blue_eyes_chaos",
  ];
  for (const bid of gauntletIds) {
    const boss = CPU_OPPONENTS.find((c) => c.id === bid);
    assert.ok(boss, `Boss ${bid} not found`);
    assert.equal(isAtemTagAllowed("duel", boss), true);

    let atem = null;
    const eng = new OcgDuelEngine(runtime, {
      humanSide: 0,
      p0Name: "Yugi",
      p1Name: boss.name,
      onEvent: (ev) => atem?.handleEngineEvent(ev),
    });
    const p1Main = resolveNamesToCards(byName, boss.mainNames);
    const p1Fus = resolveNamesToCards(byName, boss.fusionNames || []);
    eng.startMatch(p0Main, p0Fus, p1Main, p1Fus, 0, [111, 222, 333, 444]);

    // Simulate human passing Turn 1 to end phase, letting boss play Turn 2, then TAG Atem in!
    for (let s = 0; s < 40 && eng.winner === null && eng.turn < 3; s++) {
      const p = eng.pendingPrompt;
      if (!p) break;
      if (p.player === 0 && p.type === OcgMessageType.SELECT_IDLECMD) {
        eng.submitResponse({ type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_EP, index: 0 });
      } else {
        let resp = chooseOcgAiResponse(eng, p);
        if (!resp) resp = eng._buildSafeCpuFallback?.(p, 0);
        eng.submitResponse(resp);
      }
      if (eng.turn === 2 && eng.turnPlayer === 1 && eng.phase === "BATTLE") break;
    }

    if (eng.winner === null) {
      atem = new AtemTagController(eng);
      atem.activate();
      runAtemDuelToFinish(eng, atem, 500);
    }
    if (eng.winner === 0) {
      assert.ok(
        eng.winReason === "Life Points reached 0" || eng.winReason === "No cards left to draw (Deck Out)",
        `Boss ${boss.id}: expected honest LP or Deck Out win, got ${eng.winReason}`
      );
      console.log(`[PASS] 5. Gauntlet vs ${boss.name} (${boss.id}) -> P0 Won via ${eng.winReason} in ${eng.turn} turns (P0 LP: ${eng.players[0].lp}, Grit: ${atem?.fatalSaves ?? 0}/${atem?.maxFatalRounds ?? 3})`);
    } else {
      assert.equal(eng.winner, 1, `Boss ${boss.id}: unexpected winner=${eng.winner} (${eng.winReason})`);
      assert.equal(atem?.broken, true, `Boss ${boss.id}: P0 lost while Atem aura was NOT broken!`);
      assert.equal(eng.players[0].lp, 0, `Boss ${boss.id}: expected P0 LP=0 on shattered defeat, got ${eng.players[0].lp}`);
      console.log(`[PASS] 5. Gauntlet vs ${boss.name} (${boss.id}) -> Shattered Defeat ("Even Pharaoh Atem can't save you!") in ${eng.turn} turns (Grit: ${atem.fatalSaves}/${atem.maxFatalRounds})`);
    }
    assert.equal(eng.coreErrors.length, 0, `Boss ${boss.id} coreErrors: ${JSON.stringify(eng.coreErrors)}`);
  }
}

// 6. Palladium Oracle Mahad auto-Special Summons itself when drawn!
{
  const eng = new OcgDuelEngine(runtime, { humanSide: -1, p0Name: "Atem", p1Name: "Boss" });
  eng.loadPuzzleState({
    title: "Mahad Draw Trigger",
    playerLp: 8000,
    oppLp: 8000,
    playerDeckNames: ["Palladium Oracle Mahad", "Palladium Oracle Mahad"],
    oppDeckNames: ["Kuriboh", "Kuriboh", "Kuriboh"],
    playerHandNames: ["Pot of Greed"],
    playerMonsters: [],
    oppMonsters: [],
    playerBackrow: [],
    oppBackrow: [],
  }, (n) => resolveCardByName(byName, n), (ns) => resolveNamesToCards(byName, ns));
  for (let i = 0; i < 10 && eng.winner === null && eng.turn === 1; i++) {
    const p = eng.pendingPrompt;
    if (!p) break;
    eng.submitResponse(chooseOcgAiResponse(eng, p));
    if (eng.players[0].monsters.some((m) => m?.card?.name === "Palladium Oracle Mahad")) break;
  }
  assert.ok(
    eng.players[0].monsters.some((m) => m?.card?.name === "Palladium Oracle Mahad"),
    "Atem AI must activate Palladium Oracle Mahad's free Special Summon when drawn!"
  );
  eng.destroy();
  console.log("[PASS] 6. Palladium Oracle Mahad auto-Special Summons itself on draw");
}

// 7. Finite Grit Exhaustion -> Puzzle Shatters -> Genuine Defeat (Even Pharaoh Atem can't save you!)
{
  const banners = [];
  let atem = null;
  const eng = new OcgDuelEngine(runtime, {
    humanSide: 0,
    p0Name: "Yugi",
    p1Name: "Fatal Boss",
    onEvent: (ev) => atem?.handleEngineEvent(ev),
  });
  eng.loadPuzzleState({
    title: "Finite Grit Shatter",
    playerLp: 500,
    oppLp: 8000,
    playerDeckNames: Array(15).fill("Kuriboh"),
    oppDeckNames: Array(15).fill("Blue-Eyes White Dragon"),
    playerHandNames: [],
    playerMonsters: [],
    oppMonsters: [
      { name: "Blue-Eyes White Dragon", pos: "ATK" },
      { name: "Blue-Eyes White Dragon", pos: "ATK" },
      { name: "Blue-Eyes White Dragon", pos: "ATK" },
    ],
    playerBackrow: [],
    oppBackrow: [],
  }, (n) => resolveCardByName(byName, n), (ns) => resolveNamesToCards(byName, ns));
  atem = new AtemTagController(eng, {
    maxFatalRounds: 2,
    onSkillBanner: (b) => banners.push(b.title),
  });
  atem.activate();
  // Disable miracle draws & shields so P0 genuinely takes repeated fatal hits across turns
  atem.usedDefenseCodes.add(19665973);
  atem.usedDefenseCodes.add(18964575);
  atem.refreshPendingDraw = () => {};
  atem.maybeQueueDefenseHandtrap = () => false;

  for (let i = 0; i < 120 && eng.winner === null; i++) {
    const p = eng.pendingPrompt;
    if (!p) break;
    if (p.player === 0 && p.type === OcgMessageType.SELECT_IDLECMD) {
      eng.submitResponse({ type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.TO_EP, index: 0 });
    } else if (p.player === 0 && p.type === OcgMessageType.SELECT_CHAIN) {
      eng.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: -1 });
    } else {
      const resp = chooseOcgAiResponse(eng, p) || eng._buildSafeCpuFallback?.(p, p.player);
      if (!resp) break;
      eng.submitResponse(resp);
    }
    atem.afterStep();
  }
  assert.equal(eng.winner, 1, `Expected genuine defeat after finite Grit exhausted, got winner=${eng.winner} (${eng.winReason})`);
  assert.equal(eng.players[0].lp, 0, `Expected P0 LP=0 on fatal break, got ${eng.players[0].lp}`);
  assert.equal(atem.broken, true, "Atem controller must mark aura broken on fatal loss");
  assert.equal(atem.fatalSaves, 2, `Expected exactly 2 distinct fatal saves before breaking, got ${atem.fatalSaves}`);
  assert.ok(banners.some((t) => /SHATTERS/i.test(t)), `Expected shatter banner, got: ${banners.join(" | ")}`);
  assert.equal(eng.coreErrors.length, 0, `Unexpected coreErrors: ${JSON.stringify(eng.coreErrors)}`);
  eng.destroy();
  console.log(`[PASS] 7. Finite Grit Shatter (2/2 saves -> 3rd fatal turn kills P0 honestly at 0 LP) Banners: ${banners.join(" -> ")}`);
}

// 8. Red-Eyes Fusion -> Red-Eyes Dark Dragoon actually hits the board on comeback
{
  let atem = null;
  const eng = new OcgDuelEngine(runtime, {
    humanSide: 0,
    p0Name: "Yugi",
    p1Name: "Kaiba",
    onEvent: (ev) => atem?.handleEngineEvent(ev),
  });
  eng.loadPuzzleState({
    title: "Dragoon Bond Check",
    playerLp: 500,
    oppLp: 8000,
    playerDeckNames: Array(15).fill("Kuriboh"),
    oppDeckNames: Array(15).fill("Blue-Eyes White Dragon"),
    playerHandNames: [],
    playerMonsters: [],
    oppMonsters: [
      { name: "Blue-Eyes White Dragon", pos: "ATK" },
      { name: "Blue-Eyes White Dragon", pos: "ATK" },
    ],
    playerBackrow: [],
    oppBackrow: [],
  }, (n) => resolveCardByName(byName, n), (ns) => resolveNamesToCards(byName, ns));
  atem = new AtemTagController(eng);
  atem.activate();
  let dragoonSummoned = false;
  for (let i = 0; i < 400 && eng.winner === null; i++) {
    const p = eng.pendingPrompt;
    if (!p) break;
    if (p.player === 0) atem.beforeAiStep(p);
    if (eng.winner !== null) break;
    const resp = chooseOcgAiResponse(eng, p) || eng._buildSafeCpuFallback?.(p, 0);
    if (!resp) break;
    eng.submitResponse(resp);
    atem.afterStep();
    if (eng.players[0].monsters.some((m) => m?.card?.name === "Red-Eyes Dark Dragoon")) dragoonSummoned = true;
  }
  assert.equal(dragoonSummoned, true, "Yugi Tag must successfully Fusion Summon Red-Eyes Dark Dragoon via Red-Eyes Fusion!");
  assert.equal(eng.winner, 0, `Expected P0 win with Dragoon Bond, got winner=${eng.winner}`);
  eng.destroy();
  console.log("[PASS] 8. Red-Eyes Fusion -> Red-Eyes Dark Dragoon Fusion Summon verified in OCGCore");
}

console.log("ALL PHARAOH ATEM TAG TESTS PASSED!");
