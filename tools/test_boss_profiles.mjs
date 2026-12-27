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
  BOSS_PROFILES,
  resolveBossAiConfig,
  createSideTelemetry,
  recordPublicAction,
  getTacticalModifiers,
} from "../public/js/engine/boss_profiles.js";
import { shouldFireHandtrapNow } from "../public/js/engine/ai_roles.js";
import { loadOcgRuntime, OcgDuelEngine } from "../public/js/engine/ocg_engine.js";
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
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const lfhOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
    pos += 46 + nameLen + extraLen + commentLen;
    const lfhNameLen = buf.readUInt16LE(lfhOffset + 26);
    const lfhExtraLen = buf.readUInt16LE(lfhOffset + 28);
    const rawSlice = buf.subarray(lfhOffset + 30 + lfhNameLen + lfhExtraLen, lfhOffset + 30 + lfhNameLen + lfhExtraLen + compSize);
    out[name] = method === 0 ? rawSlice.toString("utf8") : zlib.inflateRawSync(rawSlice).toString("utf8");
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

const findCard = (n) => resolveCardByName(byName, n) || runtime.toWctCard(Object.values(ocgCards.cards).find((c) => c.name === n)?.code);

// 1. Validate all campaign bosses have valid bossProfile & finite resolved numeric configs
{
  assert.equal(CPU_OPPONENTS.length, 96);
  assert.equal(new Set(CPU_OPPONENTS.map(cpu => cpu.id)).size, CPU_OPPONENTS.length);
  for (let tier = 1; tier <= 6; tier++) {
    assert.equal(CPU_OPPONENTS.filter(cpu => cpu.tier === tier).length, 16, "Tier " + tier);
  }
  for (const cpu of CPU_OPPONENTS) {
    assert.ok(cpu.bossProfile && BOSS_PROFILES[cpu.bossProfile], `${cpu.id} has invalid bossProfile: ${cpu.bossProfile}`);
    assert.equal(cpu.aiLevel, cpu.tier, `${cpu.id} aiLevel (${cpu.aiLevel}) should match tier (${cpu.tier})`);
    const cfg = resolveBossAiConfig(cpu);
    assert.equal(cfg.explicit, true);
    assert.equal(cfg.profileId, cpu.bossProfile);
    for (const [k, v] of Object.entries(cfg)) {
      if (typeof v === "number") {
        assert.ok(Number.isFinite(v), `${cpu.id} config.${k} is not finite: ${v}`);
      }
    }
  }
  console.log("[PASS] 1. All 96 Bosses have valid bossProfile, matching aiLevel, and finite AI config");
}

// 2. Tier 1 vs Tier 6 scaling & handtrap discipline
{
  const kuriboh = CPU_OPPONENTS.find((c) => c.id === "cpu_kuriboh");
  const master = CPU_OPPONENTS.find((c) => c.id === "cpu_t6_master_of_chaos");
  const c1 = resolveBossAiConfig(kuriboh);
  const c6 = resolveBossAiConfig(master);

  assert.equal(c1.searchMs, 0);
  assert.equal(c1.maxDepth, 1);
  assert.equal(c1.overextendGuard, false);

  assert.equal(c6.searchMs, 110);
  assert.equal(c6.searchWidth, 4);
  assert.equal(c6.maxDepth, 4);
  assert.equal(c6.overextendGuard, true);

  const ash = findCard("Ash Blossom & Joyous Spring");
  const bait = findCard("Sangan"); // threat score ~ 25..55? Use Kuriboh for clean check
  const kuribohCard = findCard("Kuriboh");
  const circular = findCard("Mathmech Circular");
  const sangan = findCard("Sangan"); // check score >= 35
  const eng1 = new OcgDuelEngine(runtime, { humanSide: -1, p1AiProfile: kuriboh });
  const eng6 = new OcgDuelEngine(runtime, { humanSide: -1, p1AiProfile: master });
  eng1.players[1].lp = 8000;
  eng1.players[0].hand = [kuribohCard, bait, circular, ash];
  eng1.turnPlayer = 0;
  eng6.players[1].lp = 8000;
  eng6.players[0].hand = [kuribohCard, bait, circular, ash];
  eng6.turnPlayer = 0;

  const m1 = getTacticalModifiers(eng1, 1);
  const m6 = getTacticalModifiers(eng6, 1);
  assert.equal(shouldFireHandtrapNow(ash, sangan, eng1, 1, m1.handtrapThresholdDelta), true, "Tier 1 should fire Ash eagerly on bait");
  assert.equal(shouldFireHandtrapNow(ash, kuribohCard, eng6, 1, m6.handtrapThresholdDelta), false, "Tier 6 must hold Ash on Kuriboh");
  assert.equal(shouldFireHandtrapNow(ash, circular, eng6, 1, m6.handtrapThresholdDelta), true, "Tier 6 must fire Ash on Mathmech Circular");
  eng1.destroy();
  eng6.destroy();
  console.log("[PASS] 2. Tier 1 vs Tier 6 scaling & handtrap discipline verified");
}

// 3. Zero-cheat Live Opponent Telemetry & Mirror Force adaptation
{
  const master = CPU_OPPONENTS.find((c) => c.id === "cpu_t6_master_of_chaos");
  const eng = new OcgDuelEngine(runtime, { humanSide: -1, p1AiProfile: master });
  const mirrorForce = findCard("Mirror Force");

  const baseMods = getTacticalModifiers(eng, 1);

  // Setting a face-down trap MUST NOT leak its identity or increment trapsActivated/controlPlays
  recordPublicAction(eng.opponentMemory[0], { kind: "SET_ST", card: mirrorForce });
  assert.equal(eng.opponentMemory[0].setBackrows, 1);
  assert.equal(eng.opponentMemory[0].trapsActivated, 0);
  assert.equal(eng.opponentMemory[0].battleTrapsRevealed, 0);
  assert.equal(eng.opponentMemory[0].controlPlays, 0);

  // Revealing Mirror Force in BATTLE DOES update public telemetry and boost backrow caution/clear bonus
  recordPublicAction(eng.opponentMemory[0], { kind: "ACTIVATE", card: mirrorForce, fromHand: false, isOwnTurn: false, phase: "BATTLE" });
  assert.equal(eng.opponentMemory[0].trapsActivated, 1);
  assert.equal(eng.opponentMemory[0].battleTrapsRevealed, 1);

  const adaptMods = getTacticalModifiers(eng, 1);
  assert.ok(adaptMods.oppBackrowThreat > baseMods.oppBackrowThreat, "oppBackrowThreat must rise after Mirror Force");
  assert.ok(adaptMods.backrowClearBonus > baseMods.backrowClearBonus, "backrowClearBonus must rise after Mirror Force");
  assert.ok(adaptMods.searchBackrowCautionPenalty > baseMods.searchBackrowCautionPenalty, "searchBackrowCautionPenalty must rise after Mirror Force");
  eng.destroy();
  console.log("[PASS] 3. Zero-cheat telemetry ignores face-down card identity and adapts after Mirror Force reveal");
}

// 4. forkForSearch clones opponentMemory & aiConfigs cleanly without mutating parent
{
  const zane = CPU_OPPONENTS.find((c) => c.id === "cpu_t6_cyber_infinity");
  const kuriboh = CPU_OPPONENTS.find((c) => c.id === "cpu_kuriboh");
  const eng = new OcgDuelEngine(runtime, { humanSide: -1, p0AiProfile: kuriboh, p1AiProfile: zane });
  const p0Main = resolveNamesToCards(byName, kuriboh.mainNames);
  const p0Fus = resolveNamesToCards(byName, kuriboh.fusionNames || []);
  const p1Main = resolveNamesToCards(byName, zane.mainNames);
  const p1Fus = resolveNamesToCards(byName, zane.fusionNames || []);
  eng.startMatch(p0Main, p0Fus, p1Main, p1Fus, 0, [7, 13, 29, 53], "MR5");
  eng.opponentMemory[1].battleTrapsRevealed = 2;

  const fork = eng.forkForSearch(performance.now() + 5000);
  assert.ok(fork, "forkForSearch should return a valid fork on Turn 1 Main Phase");
  assert.equal(fork.aiConfigs[1].profileId, zane.bossProfile);
  assert.equal(fork.opponentMemory[1].battleTrapsRevealed, 2);
  assert.notEqual(fork.opponentMemory[1], eng.opponentMemory[1], "fork must clone telemetry objects");
  fork.opponentMemory[1].battleTrapsRevealed = 99;
  assert.equal(eng.opponentMemory[1].battleTrapsRevealed, 2, "parent telemetry must remain untouched");
  fork.destroy();
  eng.destroy();
  console.log("[PASS] 4. forkForSearch clones aiConfigs and opponentMemory without mutating parent");
}

// 5. Full headless duel: Tier 6 Cyber Infinity (Juggernaut) vs Tier 1 Kuriboh (Sentinel)
{
  const zane = CPU_OPPONENTS.find((c) => c.id === "cpu_t6_cyber_infinity");
  const kuriboh = CPU_OPPONENTS.find((c) => c.id === "cpu_kuriboh");
  const eng = new OcgDuelEngine(runtime, {
    humanSide: -1,
    chainMode: "AUTO",
    p0Name: kuriboh.name,
    p1Name: zane.name,
    p0AiProfile: kuriboh,
    p1AiProfile: zane,
  });
  eng.startMatch(
    resolveNamesToCards(byName, kuriboh.mainNames),
    resolveNamesToCards(byName, kuriboh.fusionNames || []),
    resolveNamesToCards(byName, zane.mainNames),
    resolveNamesToCards(byName, zane.fusionNames || []),
    0,
    [101, 202, 303, 404],
    "MR5"
  );
  let steps = 0;
  while (eng.winner === null && steps < 1200 && eng.turn <= 30) {
    steps++;
    const cur = eng.pendingPrompt;
    assert.ok(cur, `pendingPrompt became null at turn=${eng.turn} phase=${eng.phase}`);
    const resp = chooseOcgAiResponse(eng, cur) || eng._buildSafeCpuFallback?.(cur, 0);
    assert.ok(resp, `Null response for prompt type=${cur.type}`);
    eng.submitResponse(resp);
  }
  assert.equal(eng.coreErrors.length, 0, `Core errors: ${JSON.stringify(eng.coreErrors)}`);
  assert.ok(eng.opponentMemory[0].summons + eng.opponentMemory[0].setMonsters + eng.opponentMemory[0].setBackrows > 0, "Telemetry must record P0 actions");
  assert.ok(eng.opponentMemory[1].summons + eng.opponentMemory[1].setMonsters + eng.opponentMemory[1].setBackrows > 0, "Telemetry must record P1 actions");
  eng.destroy();
  console.log(`[PASS] 5. Full headless T6 vs T1 duel completed cleanly (${steps} steps, turn=${eng.turn}, winner=${eng.winner})`);
}
