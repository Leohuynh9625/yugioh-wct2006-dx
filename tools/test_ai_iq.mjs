import { simulateOpenings } from "../public/js/engine/arena_sim.js";
import { analyzeArena } from "../public/js/engine/arena_strategy.js";
import { analyzeDeck as analyzeArenaDeck } from "../public/js/engine/ai_deck_plan.js";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

import { buildCardLookup, resolveCardByName } from "../public/js/data/presets.js";
import { buildDeckResolver, parseDeckInput } from "../public/js/data/deck_import.js";
import { loadOcgRuntime, OcgDuelEngine, OcgMessageType, OcgResponseType } from "../public/js/engine/ocg_engine.js";
import { searchMainPhase } from "../public/js/engine/ai_search.js";
import { SelectIdleCMDAction as Idle } from "../public/js/engine/ocg_engine.js";
import { analyzeDeck, planBonus } from "../public/js/engine/ai_deck_plan.js";
import { chooseOcgAiResponse } from "../public/js/engine/ocg_ai.js";
import { getCardRoles, getGyDiscardAdjustment, evaluateChainThreatScore, shouldFireHandtrapNow } from "../public/js/engine/ai_roles.js";

function readScriptsZip(zipPath) {
  const buf = fs.readFileSync(zipPath);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocdOffset = i; break; }
  }
  const total = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const out = {};
  let pos = cdOffset;
  for (let i = 0; i < total; i++) {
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
const wasmBinary = new Uint8Array(fs.readFileSync(path.join(rootDir, "public/js/vendor/ocgcore/ocgcore.sync.wasm")));
const cards = JSON.parse(fs.readFileSync(path.join(rootDir, "data/all_cards.json"), "utf8"));
const ocgCards = JSON.parse(fs.readFileSync(path.join(rootDir, "data/ocg_cards_full.json"), "utf8"));
const ocgScripts = readScriptsZip(path.join(rootDir, "data/ocg_scripts.zip"));
const ocgStrings = JSON.parse(fs.readFileSync(path.join(rootDir, "data/ocg_strings.json"), "utf8"));
const { byId, byName } = buildCardLookup(cards);
const runtime = await loadOcgRuntime({ wasmBinary, ocgCards, ocgScripts, ocgStrings, byId, byName });
const resolver = buildDeckResolver(cards);

const findCard = (n) => resolveCardByName(byName, n) || runtime.toWctCard(Object.values(ocgCards.cards).find((c) => c.name === n)?.code);

// 1. Role Tagger checks
{
  const sigma = findCard("Mathmech Sigma");
  const circular = findCard("Mathmech Circular");
  const ash = findCard("Ash Blossom & Joyous Spring");
  const baronne = findCard("Baronne de Fleur");
  const accesscode = findCard("Accesscode Talker");
  const trident = findCard("Trident Dragion");
  assert.equal(getCardRoles(sigma).isGyBenefit, true, "Sigma must be tagged isGyBenefit");
  assert.equal(getCardRoles(circular).isStarter, true, "Circular must be tagged isStarter");
  assert.equal(getCardRoles(ash).isHandtrap, true, "Ash must be tagged isHandtrap");
  assert.equal(getCardRoles(baronne).isOmniNegate, true, "Baronne must be tagged isOmniNegate");
  assert.equal(getCardRoles(trident).isMultiAttack, true, "Trident Dragion must be tagged isMultiAttack");
  assert.ok(getGyDiscardAdjustment(sigma) < getGyDiscardAdjustment(ash), "Sigma must be discarded before Ash Blossom");
  console.log("[PASS] 1. Auto Card Role Tagger tags GY_BENEFIT / STARTER / HANDTRAP / OMNI_NEGATE / MULTI_ATTACK");
}

// 2. Handtrap choke-point discipline
{
  const ash = findCard("Ash Blossom & Joyous Spring");
  const circular = findCard("Mathmech Circular");
  const paidra = findCard("Tenpai Dragon Paidra");
  const kuriboh = findCard("Kuriboh");
  const eng = new OcgDuelEngine(runtime, { humanSide: -1 });
  eng.players[0].lp = 8000;
  eng.players[1].hand = [kuriboh, circular, paidra, ash, ash];
  eng.turnPlayer = 1;
  assert.ok(evaluateChainThreatScore(circular) >= 90, "Circular must be high choke-point threat");
  assert.equal(shouldFireHandtrapNow(ash, kuriboh, eng, 0), false, "Ash must NOT fire on low-threat Kuriboh");
  assert.equal(shouldFireHandtrapNow(ash, circular, eng, 0), true, "Ash MUST fire on Mathmech Circular");
  assert.equal(shouldFireHandtrapNow(ash, paidra, eng, 0), true, "Ash MUST fire on Tenpai Dragon Paidra");
  eng.destroy();
  console.log("[PASS] 2. Handtrap choke-point discipline holds Ash for real starters");
}

// 3. Discard cost picks GY_BENEFIT card (Mathmech Sigma) over Blue-Eyes & Ash
{
  const sigma = findCard("Mathmech Sigma");
  const bewd = findCard("Blue-Eyes White Dragon");
  const ash = findCard("Ash Blossom & Joyous Spring");
  const eng = new OcgDuelEngine(runtime, { humanSide: -1 });
  eng.lastSelectMsgCode = 501; // HINTMSG_DISCARD
  const resp = chooseOcgAiResponse(eng, {
    type: OcgMessageType.SELECT_CARD,
    player: 0,
    can_cancel: false,
    min: 1,
    max: 1,
    selects: [
      { code: runtime.resolveCode(bewd), controller: 0, location: 0x02, sequence: 0, position: 0 },
      { code: runtime.resolveCode(ash), controller: 0, location: 0x02, sequence: 1, position: 0 },
      { code: runtime.resolveCode(sigma), controller: 0, location: 0x02, sequence: 2, position: 0 },
    ],
  });
  assert.deepEqual(resp?.indicies, [2], `Expected AI to discard Mathmech Sigma (idx 2), got ${JSON.stringify(resp)}`);
  eng.destroy();
  console.log("[PASS] 3. Discard cost prefers GY_BENEFIT (Mathmech Sigma) over Ash Blossom / Blue-Eyes");
}

// 4. Combo Blueprint SELECT_CARD picks Numeron Calling for Numeron Network & Sigma for Circular
{
  const eng = new OcgDuelEngine(runtime, { humanSide: -1 });
  eng.lastSelectMsgCode = 504; // SEND to GY
  eng.lastActivatedCard = findCard("Numeron Network");
  const netResp = chooseOcgAiResponse(eng, {
    type: OcgMessageType.SELECT_CARD,
    player: 0,
    can_cancel: false,
    min: 1,
    max: 1,
    selects: [
      { code: runtime.resolveCode(findCard("Raigeki")), controller: 0, location: 0x01, sequence: 0, position: 0 },
      { code: runtime.resolveCode(findCard("Numeron Calling")), controller: 0, location: 0x01, sequence: 1, position: 0 },
    ],
  });
  assert.deepEqual(netResp?.indicies, [1], "Numeron Network MUST send Numeron Calling");

  eng.lastActivatedCard = findCard("Mathmech Circular");
  const circResp = chooseOcgAiResponse(eng, {
    type: OcgMessageType.SELECT_CARD,
    player: 0,
    can_cancel: false,
    min: 1,
    max: 1,
    selects: [
      { code: runtime.resolveCode(findCard("Mathmech Addition")), controller: 0, location: 0x01, sequence: 0, position: 0 },
      { code: runtime.resolveCode(findCard("Mathmech Sigma")), controller: 0, location: 0x01, sequence: 1, position: 0 },
    ],
  });
  assert.deepEqual(circResp?.indicies, [1], "Mathmech Circular MUST send Mathmech Sigma");
  eng.destroy();
  console.log("[PASS] 4. Combo blueprints pick Numeron Calling & Mathmech Sigma accurately");
}

// 5. Batch AI Arena benchmark across the 3 OTK decks
{
  const loadDeck = (rel) => {
    const p = parseDeckInput(fs.readFileSync(path.join(rootDir, rel), "utf8"), resolver, ocgCards.cards);
    return { main: p.mainIds.map((id) => byId.get(id)).filter(Boolean), extra: p.fusionIds.map((id) => byId.get(id)).filter(Boolean) };
  };
  const decks = {
    Numeron: loadDeck("decks/Numeron_OTK.ydk"),
    Mathmech: loadDeck("decks/Mathmech_OTK.ydk"),
    Tenpai: loadDeck("decks/Tenpai_Dragon_OTK.ydk"),
  };
  // Small card fixtures isolate the win condition without any deck names or preset IDs.
  const classify = names => {
    const list = names.map(findCard);
    assert.ok(list.every(Boolean));
    return analyzeArena(analyzeArenaDeck(list, []), list, []).style;
  };
  const pieces = ["Exodia the Forbidden One", ...["Left Arm","Right Arm","Left Leg","Right Leg"].map(part=>part+" of the Forbidden One")];
  assert.equal(classify(pieces), "exodia");
  assert.notEqual(classify(pieces.slice(1)), "exodia");
  assert.equal(classify(["Needle Worm","Warm Worm"]), "mill");
  assert.equal(classify(["Chain Strike","Tremendous Fire","Just Desserts"]), "burn");
  const samples = {};
  for (const [name,{main,extra}] of Object.entries(decks)) {
    const report = analyzeArena(analyzeArenaDeck(main,extra),main,extra);
    samples[name] = simulateOpenings(runtime,main,extra,"MR5");
    console.log(name, report.style, report.scores, samples[name].sides.map(s=>s.count));
    assert.ok(samples[name].transitions.length);
    assert.ok(samples[name].transitions.every(t=>t.good<=t.count && t.count<=6));
    assert.ok(samples[name].sides.every(s=>s.count>0 && s.count<=6));
    assert.ok(report.scores.otk>=60);
    if (name==="Mathmech") assert.equal(report.style,"combo");
    else assert.equal(report.style,"otk");
  }
  // Deliberately pass conflicting Campaign metadata. Both Arena sides must ignore it.
  const mirror = new OcgDuelEngine(runtime, {
    humanSide: -1, spectateSide0: true,
    p0AiProfile: { tier: 1, bossProfile: "Standard", avatarId: "seto-kaiba", searchMs: 0 },
    p1AiProfile: { tier: 6, bossProfile: "Apex", isGlitchBoss: true, searchMs: 200 },
  });
  const { main, extra } = decks.Numeron;
  mirror.startMatch(main, extra, main, extra, 0, [11, 22, 33, 44], "MR5");
  assert.deepEqual(mirror.getAiConfig(0), mirror.getAiConfig(1));
  assert.equal(mirror.getAiConfig(0).profileId, "Arena");
  assert.equal(mirror.getAiConfig(0).searchMs, 95);
  assert.equal(mirror.getAiConfig(0).tier, undefined);
  mirror.destroy();
  console.log("[PASS] Arena mirror ignores both boss profiles, avatars and tiers");
  const pairs = [
    ["Numeron", "Mathmech"],
    ["Mathmech", "Tenpai"],
    ["Tenpai", "Numeron"],
  ];
  let totalErrors = 0;
  let totalMatches = 0;
  for (const [a, b] of pairs) {
    const wins = { [a]: 0, [b]: 0, draw: 0 };
    let sumTurns = 0;
    for (let g = 0; g < 4; g++) {
      const eng = new OcgDuelEngine(runtime, { humanSide: -1, spectateSide0: true, arenaSamples:[samples[a],samples[b]], p0Name: a, p1Name: b });
      eng.startMatch(decks[a].main, decks[a].extra, decks[b].main, decks[b].extra, g % 2, [100 + g * 17, 200 + g * 31, 300 + g * 13, 400 + g * 7], "MR5");
      for (const side of [0, 1]) {
        const cfg = eng.getAiConfig(side);
        assert.equal(cfg.profileId, "Arena");
        assert.equal(cfg.style, eng.aiPlans[side].style);
        assert.deepEqual([cfg.searchMs, cfg.maxDepth, cfg.searchWidth], [95, 4, 4]);
      }
      if (!g) console.log(a, eng.aiPlans[0].style, "vs", b, eng.aiPlans[1].style);
      let steps = 0;
      while (eng.winner === null && steps < 600) {
        const pr = eng.pendingPrompt;
        if (!pr) break;
        const r = chooseOcgAiResponse(eng, pr) || eng._buildSafeCpuFallback(pr, 0);
        eng.submitResponse(r);
        steps++;
      }
      assert.notEqual(eng.winner, null, "Duel stalled or hit step limit");
      assert.equal(eng.aiSearchStats?.errors ?? 0, 0, eng.aiSearchStats?.lastError);
      totalErrors += eng.coreErrors.length;
      totalMatches++;
      sumTurns += eng.turn;
      if (eng.winner === 0) wins[a]++;
      else if (eng.winner === 1) wins[b]++;
      else wins.draw++;
      eng.destroy();
    }
    console.log(`[BENCH] ${a} vs ${b} (4 games): ${a}=${wins[a]}, ${b}=${wins[b]}, draw=${wins.draw}, avgTurns=${(sumTurns / 4).toFixed(1)}`);
  }
  assert.equal(totalErrors, 0, `Expected 0 coreErrors across ${totalMatches} OTK matches, got ${totalErrors}`);
  console.log(`[PASS] 5. ${totalMatches}/${totalMatches} OTK benchmark matches finished with 0 coreErrors`);
}

// No Geargia blueprint. Infer a constrained target and exclude a non-member.
{
  const cards = ["Geargiarsenal", "Geargiarmor", "Kuriboh"].map(findCard);
  const plan = analyzeDeck(cards, []);
  assert.ok(plan.links.some(l => l.from === "Geargiarsenal" && l.to === "Geargiarmor"));
  assert.ok(!plan.links.some(l => l.to === "Kuriboh"));
  assert.ok(planBonus(plan, cards[0], "summon") > planBonus(plan, cards[2], "summon"));
  assert.equal(planBonus(plan, cards[0], "summon", { hasLethalOnBoard: true }), 0);
  console.log("[PASS] 6. Inferred Geargia route without a blueprint");
}

// Check the sync binding as well as the JS state. Replaying branches used to
// retain callback closures after destroyDuel, leaking every simulated engine.
{
  const callbacks = Object.getOwnPropertySymbols(runtime.lib).map(key => runtime.lib[key]?.callbacks).find(Boolean);
  const initial = callbacks.size;
  let events = 0;
  const duel = new OcgDuelEngine(runtime, { humanSide: -1, aiSearchMs: 2000, onEvent: () => events++ });
  const main = Array.from({ length: 40 }, (_, i) => findCard(["Axe Raider", "La Jinn the Mystical Genie of the Lamp", "Battle Ox", "Gemini Elf", "Mystical Elf"][i % 5]));
  try {
    duel.startMatch(main, [], main, [], 0, [1, 2, 3, 4]);
    const snapshot = () => [duel.handle, duel.pendingPrompt, duel._responseHistory.length, events, callbacks.size,
      ...duel.players.map(p => p.hand.map(c => c.name))];
    const before = snapshot();
    assert.ok(duel.forkForSearch(-1) === null);
    assert.deepEqual(snapshot(), before);
    const action = chooseOcgAiResponse(duel, duel.pendingPrompt);
    assert.ok(duel.aiSearchStats?.branches >= 2, JSON.stringify(duel.aiSearchStats));
    assert.deepEqual(snapshot(), before);
    assert.ok(duel.submitResponse(action));
    assert.equal(duel.coreErrors.length, 0);
    assert.equal(callbacks.size, initial + 1);
  } finally {
    duel.destroy();
  }
  assert.equal(callbacks.size, initial);
  console.log("[PASS] 7. Search isolates state, handles, events and callbacks");
}

// A synthetic decision tree isolates depth from WASM timing and shuffled hands.
// Opening B spends resources and only overtakes opening A at action four.
{
  const prompt = { type: OcgMessageType.SELECT_IDLECMD, player: 0, summons: [{ code: 1 }, { code: 2 }] };
  const moves = [0, 1].map(index => ({ response: { action: Idle.SELECT_SUMMON, index } }));
  function run(mode) {
    let handles = 0;
    const engine = {
      pendingPrompt: prompt, phase: "MAIN1", aiPlans: [{}], aiSearchMs: 1000,
      _responseHistory: [], coreErrors: [],
      forkForSearch() {
        handles++;
        return {
          pendingPrompt: prompt, phase: "MAIN1", coreErrors: [], winner: null, depth: 0,
          destroy() { handles--; },
          submitResponse({ index }) {
            this.root ??= index;
            this.depth++;
            if (mode === "draw" && this.root && this.depth === 2) this.onEvent({ type: "draw", side: 0, count: 1 });
            if (mode === "partial" && this.root && this.depth === 4) return false;
            return true;
          },
        };
      },
    };
    const choice = searchMainPhase(engine, prompt, moves, { idleActions: 2 }, {
      init() {}, track() {}, next: () => [moves[0]],
      evaluate: f => ({
        ownLp: 8000, oppLp: 8000, ownCount: 1, oppCount: 0, oppAtkSum: 0,
        ownAtkSum: f.root ? (f.depth === 4 ? 4000 : 500) : 1800,
        ownHandCount: 0, oppHandCount: 0, ownStCount: 0, oppStCount: 0, ownDisruptionCount: 0,
      }),
    });
    assert.equal(handles, 0);
    assert.equal(engine.aiSearchStats.errors, 0);
    return choice;
  }
  assert.equal(run("full"), moves[1]);
  assert.equal(run("draw"), moves[0]);
  assert.equal(run("partial"), moves[0]);
  console.log("[PASS] 8. Four-action payoff, unknown draw and interrupted layer");
}
console.log("ALL AI IQ TESTS PASSED!");
