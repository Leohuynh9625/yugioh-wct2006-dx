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
  inferBossNativeEra,
  resolveMatchRuleset,
  formatRulesetShort,
} from "../public/js/engine/boss_profiles.js";
import {
  loadOcgRuntime,
  OcgDuelEngine,
  OcgDuelMode,
  OcgLocation,
  OcgPosition,
  OcgResponseType,
  SelectIdleCMDAction,
} from "../public/js/engine/ocg_engine.js";
import { chooseOcgAiResponse } from "../public/js/engine/ocg_ai.js";
import { computeZoneCoords, ThreeArena } from "../public/js/ui/three_arena.js";

function readScriptsZip(zipPath) {
  const buf = fs.readFileSync(zipPath);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocdOffset = i; break; }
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

const getDeckCards = (deck) => [
  ...resolveNamesToCards(byName, deck.mainNames || []),
  ...resolveNamesToCards(byName, deck.fusionNames || []),
];
const getBoss = (id) => CPU_OPPONENTS.find((c) => c.id === id);
const getStarter = (id) => STARTER_DECKS.find((d) => d.id === id);

// 1. Native Era classification across all campaign Bosses
{
  const counts = { MR1: 0, MR2: 0, MR5: 0 };
  for (const cpu of CPU_OPPONENTS) {
    const era = inferBossNativeEra(cpu, getDeckCards(cpu));
    counts[era]++;
    if (cpu.id === "cpu_t3_crowler" || cpu.id === "cpu_t4_aster") {
      assert.equal(era, "MR5", `${cpu.id} uses a Link monster and must classify as MR5`);
    }
    if (["cpu_yusei_synchro", "cpu_yuma_xyz", "cpu_t5_jack"].includes(cpu.id)) {
      assert.equal(era, "MR2", `${cpu.id} must classify as MR2`);
    }
    if (["cpu_yuya_pendulum", "cpu_playmaker_link", "cpu_t5_kite", "cpu_t5_revolver"].includes(cpu.id) || cpu.tier === 6) {
      assert.equal(era, "MR5", `${cpu.id} must classify as MR5`);
    }
  }
  assert.equal(counts.MR1 + counts.MR2 + counts.MR5, CPU_OPPONENTS.length);
  console.log(`[PASS] 1. All ${CPU_OPPONENTS.length} Bosses classified cleanly (MR1=${counts.MR1}, MR2=${counts.MR2}, MR5=${counts.MR5})`);
}

// 2. Ruleset resolution & safety auto-upgrade matrix
{
  const classicP0 = getDeckCards(getStarter("starter_balanced"));
  const linkP0 = getDeckCards(getStarter("modern_link"));
  const pendP0 = getDeckCards(getStarter("modern_pendulum"));

  const kuriboh = getBoss("cpu_kuriboh");
  const yusei = getBoss("cpu_yusei_synchro");
  const playmaker = getBoss("cpu_playmaker_link");
  const yuya = getBoss("cpu_yuya_pendulum");
  const crowler = getBoss("cpu_t3_crowler");
  const aster = getBoss("cpu_t4_aster");
  const beChaos = getBoss("cpu_t6_blue_eyes_chaos");

  const r1 = resolveMatchRuleset({ requestedMode: "AUTO", mode: "cpu", playerCards: classicP0, oppCards: getDeckCards(kuriboh), cpuOpponent: kuriboh });
  assert.equal(r1.effectiveRuleset, "MR1");
  assert.equal(r1.upgraded, false);

  const r2 = resolveMatchRuleset({ requestedMode: "AUTO", mode: "cpu", playerCards: classicP0, oppCards: getDeckCards(yusei), cpuOpponent: yusei });
  assert.equal(r2.effectiveRuleset, "MR2");
  assert.equal(r2.upgraded, false);

  const r3 = resolveMatchRuleset({ requestedMode: "AUTO", mode: "cpu", playerCards: classicP0, oppCards: getDeckCards(playmaker), cpuOpponent: playmaker });
  assert.equal(r3.effectiveRuleset, "MR5");
  assert.equal(r3.upgraded, false);

  const r4 = resolveMatchRuleset({ requestedMode: "AUTO", mode: "cpu", playerCards: linkP0, oppCards: getDeckCards(kuriboh), cpuOpponent: kuriboh });
  assert.equal(r4.effectiveRuleset, "MR5");
  assert.equal(r4.upgraded, true);

  const r5 = resolveMatchRuleset({ requestedMode: "AUTO", mode: "cpu", playerCards: pendP0, oppCards: getDeckCards(kuriboh), cpuOpponent: kuriboh });
  assert.equal(r5.effectiveRuleset, "MR5");
  assert.equal(r5.upgraded, true);

  const r6 = resolveMatchRuleset({ requestedMode: "MR1", mode: "cpu", playerCards: classicP0, oppCards: getDeckCards(beChaos), cpuOpponent: beChaos });
  assert.equal(r6.effectiveRuleset, "MR1");
  assert.equal(r6.upgraded, false);

  for (const b of [playmaker, yuya, crowler, aster]) {
    const rb = resolveMatchRuleset({ requestedMode: "MR1", mode: "cpu", playerCards: classicP0, oppCards: getDeckCards(b), cpuOpponent: b });
    assert.equal(rb.effectiveRuleset, "MR5", `Forced MR1 vs ${b.id} must auto-upgrade to MR5`);
    assert.equal(rb.upgraded, true);
    const rb2 = resolveMatchRuleset({ requestedMode: "MR2", mode: "cpu", playerCards: classicP0, oppCards: getDeckCards(b), cpuOpponent: b });
    assert.equal(rb2.effectiveRuleset, "MR5", `Forced MR2 vs ${b.id} must auto-upgrade to MR5`);
    assert.equal(rb2.upgraded, true);
  }

  const r7 = resolveMatchRuleset({ requestedMode: "MR5", mode: "puzzle" });
  assert.equal(r7.effectiveRuleset, "MR1");
  assert.equal(r7.upgraded, false);
  assert.equal(formatRulesetShort("AUTO"), "AUTO ERA");
  console.log("[PASS] 2. Ruleset resolution & Link/Pendulum safety auto-upgrade matrix verified");
}

// 3. 3D Zone Coordinates & ThreeArena.prototype.setRuleset visibility/color/pickable contract
{
  const coords = computeZoneCoords();
  const emz = coords.filter((c) => c.isEmz);
  const pend = coords.filter((c) => c.isPendZone);
  assert.equal(emz.length, 2, "Expected exactly 2 EMZ zones");
  assert.deepEqual(emz.map((c) => c.zone).sort(), [5, 6]);
  assert.equal(pend.length, 4, "Expected exactly 4 Pendulum corner zones");

  const zoneMap = new Map();
  for (const info of coords) {
    const key = `${info.side}-${info.row}-${info.zone}`;
    const factionColor = info.side === 0 ? 0x00d8ff : 0xff3864;
    const zObj = {
      key,
      info,
      group: { visible: true },
      hitMesh: { userData: { zoneKey: key } },
      factionColor,
      baseColor: info.isEmz ? 0x38bdf8 : (info.isPendZone ? 0x10b981 : factionColor),
      hiddenByRuleset: false,
    };
    zoneMap.set(key, zObj);
    if (info.aliasKey) zoneMap.set(info.aliasKey, zObj);
  }
  const mockArena = {
    ruleset: "MR5",
    zoneMap,
    pickables: [],
    hoveredKey: "0-monsters-5",
    rimLight: { color: { setHex(c) { this.hex = c; } } },
    _refreshZoneAndTetherHighlights() {},
  };

  ThreeArena.prototype.setRuleset.call(mockArena, "MR1");
  assert.equal(mockArena.ruleset, "MR1");
  assert.equal(zoneMap.get("0-monsters-5").group.visible, false);
  assert.equal(zoneMap.get("0-monsters-6").group.visible, false);
  assert.equal(zoneMap.get("0-monsters-5").hiddenByRuleset, true);
  assert.equal(mockArena.hoveredKey, null, "Hidden EMZ hover must clear");
  assert.equal(zoneMap.get("0-backrow-0").baseColor, 0x00d8ff, "Pendulum tint cleared in MR1");
  assert.equal(mockArena.pickables.length, coords.length - 2, "Hidden EMZ excluded from pickables");
  assert.equal(mockArena.rimLight.color.hex, 0xf59e0b);

  ThreeArena.prototype.setRuleset.call(mockArena, "MR2");
  assert.equal(zoneMap.get("0-monsters-5").group.visible, false);
  assert.equal(mockArena.rimLight.color.hex, 0x818cf8);

  ThreeArena.prototype.setRuleset.call(mockArena, "MR5");
  assert.equal(zoneMap.get("0-monsters-5").group.visible, true);
  assert.equal(zoneMap.get("0-monsters-6").group.visible, true);
  assert.equal(zoneMap.get("0-backrow-0").baseColor, 0x10b981, "Pendulum tint restored in MR5");
  assert.equal(mockArena.pickables.length, coords.length);
  assert.equal(mockArena.rimLight.color.hex, 0x38bdf8);
  console.log("[PASS] 3. 3D Arena EMZ visibility, Pendulum tint, pickables & rim light morph cleanly");
}

// 4. OCGCore WASM live rulings: Turn-1 draw & Field Spell collision (MR1 vs MR5)
{
  const p0 = resolveNamesToCards(byName, getStarter("starter_balanced").mainNames);
  const e1 = new OcgDuelEngine(runtime, { humanSide: 0 });
  e1.startMatch(p0, [], p0, [], 0, [101, 202, 303, 404], "MR1");
  assert.equal(e1.players[0].hand.length, 6, "MR1 Turn 1 player must hold 6 cards");
  e1.destroy();

  const e2 = new OcgDuelEngine(runtime, { humanSide: 0 });
  e2.startMatch(p0, [], p0, [], 0, [101, 202, 303, 404], "MR2");
  assert.equal(e2.players[0].hand.length, 6, "MR2 Turn 1 player must hold 6 cards");
  e2.destroy();

  const e5 = new OcgDuelEngine(runtime, { humanSide: 0 });
  e5.startMatch(p0, [], p0, [], 0, [101, 202, 303, 404], "MR5");
  assert.equal(e5.players[0].hand.length, 5, "MR5 Turn 1 player must hold 5 cards");
  e5.destroy();

  // Field Spell collision: ONE_FACEUP_FIELD in MR1 destroys opp Field Spell; MR5 keeps both
  const testFieldCollision = (rs) => {
    const eng = new OcgDuelEngine(runtime, { humanSide: -1 });
    eng.ruleset = rs;
    const modeFlag = OcgDuelMode[`MODE_${rs}`];
    eng._initDuelHandle({ flags: modeFlag, team1Lp: 8000, team2Lp: 8000, team1Draw: 0, team2Draw: 0 });
    const umi = resolveCardByName(byName, "Umi");
    const yami = resolveCardByName(byName, "Yami");
    const kuriboh = resolveCardByName(byName, "Kuriboh");
    const add = (team, card, loc, seq, pos) => eng.lib.duelNewCard(eng.handle, { team, duelist: 0, code: runtime.resolveCode(card), controller: team, location: loc, sequence: seq, position: pos });
    for (let i = 0; i < 5; i++) { add(0, kuriboh, OcgLocation.DECK, 0, OcgPosition.FACEDOWN_DEFENSE); add(1, kuriboh, OcgLocation.DECK, 0, OcgPosition.FACEDOWN_DEFENSE); }
    add(0, umi, OcgLocation.HAND, 0, OcgPosition.FACEDOWN_DEFENSE);
    add(1, yami, OcgLocation.SZONE, 5, OcgPosition.FACEUP_ATTACK);
    eng.lib.startDuel(eng.handle);
    eng._pumpUntilStop();
    for (let i = 0; i < 6 && eng.winner === null; i++) {
      const p = eng.pendingPrompt;
      if (!p) break;
      const actIdx = p.activates?.findIndex((a) => runtime.toWctCard(a.code)?.name === "Umi");
      if (actIdx !== undefined && actIdx >= 0) {
        eng.submitResponse({ type: OcgResponseType.SELECT_IDLECMD, action: SelectIdleCMDAction.SELECT_ACTIVATE, index: actIdx });
      } else if (eng.players[0].fieldSpell?.card?.name === "Umi") {
        break;
      } else {
        const resp = chooseOcgAiResponse(eng, p);
        eng.submitResponse(resp);
      }
    }
    const res = {
      p0Field: eng.players[0].fieldSpell?.card?.name || null,
      p1Field: eng.players[1].fieldSpell?.card?.name || null,
    };
    eng.destroy();
    return res;
  };
  const f1 = testFieldCollision("MR1");
  const f5 = testFieldCollision("MR5");
  assert.deepEqual(testFieldCollision("MR2"), { p0Field: "Umi", p1Field: null });
  assert.equal(f1.p0Field, "Umi", `MR1 should activate Umi, got ${JSON.stringify(f1)}`);
  assert.equal(f1.p1Field, null, `MR1 ONE_FACEUP_FIELD should destroy Yami, got ${JSON.stringify(f1)}`);
  assert.equal(f5.p0Field, "Umi", `MR5 should activate Umi, got ${JSON.stringify(f5)}`);
  assert.equal(f5.p1Field, "Yami", `MR5 should keep both Umi & Yami face-up, got ${JSON.stringify(f5)}`);
  console.log("[PASS] 4. OCGCore live rulings verified (Turn-1 draw 6/6/5 & Field Spell MR1/MR2 replacement vs MR5 coexist)");
}

// 5. Full campaign Era-Sync Gauntlet (each Boss plays in its AUTO resolved ruleset)
{
  const p0Deck = getStarter("zombie_madness") || STARTER_DECKS[0];
  const p0Main = resolveNamesToCards(byName, p0Deck.mainNames);
  const p0Fus = resolveNamesToCards(byName, p0Deck.fusionNames || []);
  let failures = 0;

  for (const cpu of CPU_OPPONENTS) {
    const p1Main = resolveNamesToCards(byName, cpu.mainNames);
    const p1Fus = resolveNamesToCards(byName, cpu.fusionNames || []);
    const rule = resolveMatchRuleset({
      requestedMode: "AUTO",
      mode: "cpu",
      playerCards: [...p0Main, ...p0Fus],
      oppCards: [...p1Main, ...p1Fus],
      cpuOpponent: cpu,
    });
    const eng = new OcgDuelEngine(runtime, {
      humanSide: -1,
      chainMode: "AUTO",
      p0Name: "PlayerTest",
      p1Name: cpu.name,
      p1AiProfile: cpu,
    });
    eng.startMatch(p0Main, p0Fus, p1Main, p1Fus, 0, [101, 1720, 3138, 9808], rule.effectiveRuleset);
    let steps = 0;
    let err = null;
    while (eng.winner === null && steps < 900 && eng.turn <= 30) {
      steps++;
      const cur = eng.pendingPrompt;
      if (!cur) { err = `null prompt at T${eng.turn}`; break; }
      const resp = chooseOcgAiResponse(eng, cur) || eng._buildSafeCpuFallback?.(cur, 0);
      if (!resp) { err = `null resp for ${cur.type}`; break; }
      eng.submitResponse(resp);
    }
    if (err || eng.coreErrors.length > 0) {
      failures++;
      console.error(`FAIL ${cpu.id} (${rule.effectiveRuleset}):`, err || eng.coreErrors);
    }
    eng.destroy();
  }
  assert.equal(failures, 0, `${failures} bosses failed under AUTO Era-Sync gauntlet`);
  console.log(`[PASS] 5. Full ${CPU_OPPONENTS.length}/${CPU_OPPONENTS.length} Boss AUTO Era-Sync gauntlet passed with 0 coreErrors & 0 stuck prompts`);
}
