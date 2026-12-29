import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

import { buildDeckResolver, parseDeckInput, exportDeckToYdk } from "../public/js/data/deck_import.js";
import {
  STARTER_DECKS,
  CPU_OPPONENTS,
  buildCardLookup,
  resolveCardByName,
  resolveNamesToCards,
} from "../public/js/data/presets.js";
import {
  createBanLimitLookup,
  isExtraDeckCard,
  synthesizeBossSideDeck,
  computeAiSideSwap,
  decideAiTurnOrder,
} from "../public/js/engine/match_side_ai.js";
import { analyzeDeck } from "../public/js/engine/ai_deck_plan.js";
import { createSideTelemetry, resolveMatchRuleset } from "../public/js/engine/boss_profiles.js";
import { OcgDuelEngine, OcgMessageType, loadOcgRuntime } from "../public/js/engine/ocg_engine.js";
import { chooseOcgAiResponse } from "../public/js/engine/ocg_ai.js";
import { AtemTagController } from "../public/js/engine/atem_tag.js";
import {
  TOURNAMENT_ROUNDS,
  createSeededTournament32,
  findPlayerCurrentMatch,
  advanceTournamentRound,
} from "../public/js/ui/tournament_ui.js";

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
    if (method === 0) out[name] = rawSlice.toString("utf8");
    else if (method === 8) out[name] = zlib.inflateRawSync(rawSlice).toString("utf8");
    else throw new Error(`Unsupported ZIP method ${method} for ${name}`);
  }
  return out;
}

function makeSeededRng(seed = 1337) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 1000000) / 1000000;
  };
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const cards = JSON.parse(fs.readFileSync(path.join(rootDir, "data", "all_cards.json"), "utf8"));
const passcodeAliases = JSON.parse(fs.readFileSync(path.join(rootDir, "data", "passcode_aliases.json"), "utf8"));
const ocgCards = JSON.parse(fs.readFileSync(path.join(rootDir, "data", "ocg_cards_full.json"), "utf8"));
const banlist = JSON.parse(fs.readFileSync(path.join(rootDir, "data", "banlist.json"), "utf8"));
const { byId, byName } = buildCardLookup(cards);
const resolver = buildDeckResolver(cards, passcodeAliases);

// ---------------------------------------------------------------------------
// 1. Side Deck Import & Export (.ydk, ydke://, plain-text Side Deck:)
// ---------------------------------------------------------------------------
{
  const mst = resolveCardByName(byName, "Mystical Space Typhoon");
  const ash = resolveCardByName(byName, "Ash Blossom & Joyous Spring");
  const veiler = resolveCardByName(byName, "Effect Veiler");
  const cyclone = resolveCardByName(byName, "Cosmic Cyclone");
  const beud = resolveCardByName(byName, "Blue-Eyes Ultimate Dragon");
  const stardust = resolveCardByName(byName, "Stardust Dragon");
  assert.ok(mst && ash && veiler && cyclone && beud && stardust, "Core test cards must exist");
  assert.equal(isExtraDeckCard(beud), true);
  assert.equal(isExtraDeckCard(stardust), true);
  assert.equal(isExtraDeckCard(mst), false);

  const mainCodes = [mst.artId || mst.id, ash.artId || ash.id];
  const extraCodes = [beud.artId || beud.id];
  const sideCodes = [veiler.artId || veiler.id, cyclone.artId || cyclone.id, stardust.artId || stardust.id];

  const ydkText = ["#created by test", "#main", ...mainCodes, "#extra", ...extraCodes, "!side", ...sideCodes].join("\n");
  const encode = (ids) => Buffer.from(new Uint32Array(ids).buffer).toString("base64");
  const ydkeText = "ydke://" + [mainCodes, extraCodes, sideCodes].map(encode).join("!") + "!";
  const plainText = [
    "Main Deck:",
    "1x Mystical Space Typhoon",
    "1x Ash Blossom & Joyous Spring",
    "Extra Deck:",
    "1x Blue-Eyes Ultimate Dragon",
    "Side Deck:",
    "1x Effect Veiler",
    "1x Cosmic Cyclone",
    "1x Stardust Dragon",
  ].join("\n");

  for (const [label, text] of [
    ["ydk", ydkText],
    ["ydke", ydkeText],
    ["plain", plainText],
  ]) {
    const parsed = parseDeckInput(text, resolver, ocgCards.cards);
    assert.deepEqual(parsed.notFound, [], `${label}: unexpected notFound`);
    assert.equal(parsed.mainCount, 2, `${label}: mainCount`);
    assert.equal(parsed.extraCount, 1, `${label}: extraCount`);
    assert.equal(parsed.sideCount, 3, `${label}: sideCount`);
    assert.ok(parsed.sideIds.includes(stardust.id), `${label}: Extra monster under !side must stay in sideIds`);
    assert.ok(!parsed.fusionIds.includes(stardust.id), `${label}: Extra monster under !side must not move to fusionIds`);

    const exported = exportDeckToYdk(parsed, resolver.byId);
    assert.ok(exported.includes("!side"), `${label}: export must include !side section`);
    const reparsed = parseDeckInput(exported, resolver, ocgCards.cards);
    assert.deepEqual(reparsed.mainIds, parsed.mainIds, `${label}: round-trip mainIds`);
    assert.deepEqual(reparsed.fusionIds, parsed.fusionIds, `${label}: round-trip fusionIds`);
    assert.deepEqual(reparsed.sideIds, parsed.sideIds, `${label}: round-trip sideIds`);
  }

  // >15 Side Deck trimming & combined 3-copy limit across Main + Extra + Side
  const sideCandidates = [
    "Mystical Space Typhoon",
    "Cosmic Cyclone",
    "Twin Twisters",
    "Effect Veiler",
    "Ash Blossom & Joyous Spring",
    "Infinite Impermanence",
    "Book of Moon",
    "D.D. Crow",
    "Nibiru, the Primal Being",
    "Droll & Lock Bird",
    "Ghost Belle & Haunted Mansion",
    "Raigeki",
    "Dark Hole",
    "Lightning Storm",
    "Forbidden Droplet",
    "Dark Ruler No More",
    "Enemy Controller",
  ];
  const overflowLines = [
    "Main Deck:",
    "3x Mystical Space Typhoon",
    "Side Deck:",
    "1x Mystical Space Typhoon", // 4th copy -> capped!
    ...sideCandidates.slice(1).map((n) => `1x ${n}`), // 16 unique cards -> 1 trimmed!
  ].join("\n");
  const overParsed = parseDeckInput(overflowLines, resolver, ocgCards.cards);
  assert.equal(overParsed.mainCount, 3);
  assert.equal(overParsed.sideCount, 15);
  assert.equal(overParsed.cappedCopies, 1);
  assert.equal(overParsed.trimmedSide, 1);

  console.log("[PASS] 1. Side Deck import/export (.ydk, ydke://, plain-text, Extra-in-Side, 15-cap & 3-copy cap)");
}

// ---------------------------------------------------------------------------
// 2. 96-Boss Deterministic Side Deck Synthesis & Banlist Legality (TCG & OCG)
// ---------------------------------------------------------------------------
{
  assert.equal(CPU_OPPONENTS.length, 96, "Expected 96 campaign bosses");
  for (const banMode of ["TCG", "OCG"]) {
    const getBanLimit = createBanLimitLookup(banlist, banMode);
    for (const boss of CPU_OPPONENTS) {
      const main = resolveNamesToCards(byName, boss.mainNames || []);
      const extra = resolveNamesToCards(byName, boss.fusionNames || []);
      const side1 = synthesizeBossSideDeck(boss, main, extra, byName, getBanLimit);
      const side2 = synthesizeBossSideDeck(boss, main, extra, byName, getBanLimit);

      assert.equal(side1.length, 15, `${boss.id} (${banMode}): expected 15 side cards, got ${side1.length}`);
      assert.deepEqual(
        side1.map((c) => c.id),
        side2.map((c) => c.id),
        `${boss.id} (${banMode}): synthesis must be deterministic`,
      );

      const baseCounts = new Map();
      for (const c of [...main, ...extra]) {
        baseCounts.set(c.id, (baseCounts.get(c.id) || 0) + 1);
      }
      const totalCounts = new Map(baseCounts);
      for (const c of side1) {
        const lim = Math.min(3, getBanLimit(c));
        assert.ok(lim > 0, `${boss.id} (${banMode}): Forbidden card "${c.name}" placed in Side Deck`);
        const nextTotal = (totalCounts.get(c.id) || 0) + 1;
        assert.ok(
          nextTotal <= lim,
          `${boss.id} (${banMode}): "${c.name}" total copies ${nextTotal} exceeds limit ${lim}`,
        );
        totalCounts.set(c.id, nextTotal);
      }
    }
  }
  console.log("[PASS] 2. All 96 Bosses synthesize deterministic 15-card legal Side Decks under both TCG & OCG banlists");
}

// ---------------------------------------------------------------------------
// 3. Zero-Cheat AI Counter-Siding (computeAiSideSwap)
// ---------------------------------------------------------------------------
{
  const getTcgLimit = createBanLimitLookup(banlist, "TCG");

  // Case A: Trap/Backrow-heavy opponent telemetry on an MR1/MR2 boss
  const bossA = CPU_OPPONENTS.find((c) => c.id === "cpu_kaiba") || CPU_OPPONENTS[1];
  const mainA = resolveNamesToCards(byName, bossA.mainNames);
  const extraA = resolveNamesToCards(byName, bossA.fusionNames || []);
  const sideA = synthesizeBossSideDeck(bossA, mainA, extraA, byName, getTcgLimit);
  const planA = analyzeDeck(mainA, extraA);
  const aceA = bossA.avatarCardName || "";
  const hadAceInMainA = mainA.some((c) => c.name === aceA);

  const backrowNames = new Set([
    "Mystical Space Typhoon",
    "Dust Tornado",
    "Heavy Storm",
    "Harpie's Feather Duster",
    "Cosmic Cyclone",
    "Twin Twisters",
    "Lightning Storm",
    "Breaker the Magical Warrior",
    "Mobius the Frost Monarch",
    "Jinzo",
    "Royal Decree",
  ]);
  const beforeBackrowHate = mainA.filter((c) => backrowNames.has(c.name)).length;
  const sideHasBackrowHate = sideA.some((c) => backrowNames.has(c.name));
  assert.ok(sideHasBackrowHate, "Synthesized MR1 side deck should include backrow hate");

  const resA = computeAiSideSwap({
    mainCards: mainA,
    extraCards: extraA,
    sideCards: sideA,
    oppTelemetry: { setBackrows: 4, trapsActivated: 3, battleTrapsRevealed: 1, specialSummons: 0 },
    goingFirstNext: false,
    deckPlan: planA,
    aceCardName: aceA,
  });
  assert.ok(resA.swapCount >= 1, `Case A: expected >=1 swap vs heavy backrow, got ${resA.swapCount}`);
  assert.equal(resA.mainCards.length, mainA.length, "Case A: exact Main count preserved");
  assert.equal(resA.extraCards.length, extraA.length, "Case A: exact Extra count preserved");
  assert.equal(resA.sideCards.length, sideA.length, "Case A: exact Side count preserved");
  const afterBackrowHate = resA.mainCards.filter((c) => backrowNames.has(c.name)).length;
  assert.ok(
    afterBackrowHate > beforeBackrowHate,
    `Case A: expected backrow hate to increase (${beforeBackrowHate} -> ${afterBackrowHate})`,
  );
  if (hadAceInMainA) {
    assert.ok(
      resA.mainCards.some((c) => c.name === aceA),
      `Case A: Ace card "${aceA}" must never be sided out`,
    );
  }

  // Case B: Combo-heavy opponent telemetry going second on an MR5 boss
  const bossB = CPU_OPPONENTS.find((c) => c.tier === 5 && (c.fusionNames || []).length >= 4) || CPU_OPPONENTS[80];
  const mainB = resolveNamesToCards(byName, bossB.mainNames);
  const extraB = resolveNamesToCards(byName, bossB.fusionNames || []);
  const sideB = synthesizeBossSideDeck(bossB, mainB, extraB, byName, getTcgLimit);
  const planB = analyzeDeck(mainB, extraB);
  const aceB = bossB.avatarCardName || "";
  const hadAceB = [...mainB, ...extraB].some((c) => c.name === aceB);

  const resB = computeAiSideSwap({
    mainCards: mainB,
    extraCards: extraB,
    sideCards: sideB,
    oppTelemetry: { specialSummons: 6, comboPlays: 5, setBackrows: 0, trapsActivated: 0 },
    goingFirstNext: false,
    deckPlan: planB,
    aceCardName: aceB,
  });
  assert.ok(resB.swapCount >= 1, `Case B: expected >=1 swap vs combo going second, got ${resB.swapCount}`);
  assert.equal(resB.mainCards.length, mainB.length, "Case B: exact Main count preserved");
  assert.equal(resB.extraCards.length, extraB.length, "Case B: exact Extra count preserved");
  assert.equal(resB.sideCards.length, sideB.length, "Case B: exact Side count preserved");
  if (hadAceB) {
    assert.ok(
      [...resB.mainCards, ...resB.extraCards].some((c) => c.name === aceB),
      `Case B: Ace card "${aceB}" must remain in deck`,
    );
  }

  // Case C: Extra Deck monster placed in Side Deck only ever swaps with Extra Deck, never Main
  const extraSideCard = resolveCardByName(byName, "Knightmare Phoenix") || resolveCardByName(byName, "Tornado Dragon");
  assert.ok(extraSideCard && isExtraDeckCard(extraSideCard), "Extra-deck test card must exist");
  const resC = computeAiSideSwap({
    mainCards: mainB,
    extraCards: extraB,
    sideCards: [extraSideCard, ...sideB.slice(0, 14)],
    oppTelemetry: { setBackrows: 4, trapsActivated: 3, specialSummons: 4, comboPlays: 4 },
    goingFirstNext: false,
    deckPlan: planB,
    aceCardName: aceB,
  });
  assert.equal(resC.mainCards.length, mainB.length, "Case C: exact Main count preserved");
  assert.equal(resC.extraCards.length, extraB.length, "Case C: exact Extra count preserved");
  assert.equal(resC.sideCards.length, 15, "Case C: exact Side count preserved");
  assert.equal(
    resC.mainCards.some((c) => isExtraDeckCard(c)),
    false,
    "Case C: Extra Deck card must never enter Main Deck",
  );

  console.log("[PASS] 3. Zero-Cheat AI counter-siding preserves Main/Extra/Side counts and protects Ace/Core");
}

// ---------------------------------------------------------------------------
// 4. AI Turn-Order Decision (decideAiTurnOrder)
// ---------------------------------------------------------------------------
{
  assert.equal(decideAiTurnOrder({ arena: { preferSecond: true }, style: "combo" }), "second");
  assert.equal(decideAiTurnOrder({ style: "otk" }), "second");
  assert.equal(decideAiTurnOrder({ arena: { preferSecond: false }, style: "control" }), "first");

  const starterMain = resolveNamesToCards(byName, STARTER_DECKS[0].mainNames);
  const starterExtra = resolveNamesToCards(byName, STARTER_DECKS[0].fusionNames || []);
  const starterPlan = analyzeDeck(starterMain, starterExtra);
  assert.equal(decideAiTurnOrder(starterPlan), "first");

  console.log("[PASS] 4. AI Turn-Order preference (OTK/going-second vs standard/control) verified");
}

// ---------------------------------------------------------------------------
// 5. OCGCore Live Bo3 Flow: startingPlayer = 1 -> Siding -> Game 2
// ---------------------------------------------------------------------------
{
  const wasmBinary = fs.readFileSync(path.join(rootDir, "public", "js", "vendor", "ocgcore", "ocgcore.sync.wasm"));
  const ocgScripts = readScriptsZip(path.join(rootDir, "data", "ocg_scripts.zip"));
  const ocgStrings = JSON.parse(fs.readFileSync(path.join(rootDir, "data", "ocg_strings.json"), "utf8"));
  const runtime = await loadOcgRuntime({
    wasmBinary,
    ocgCards,
    ocgScripts,
    ocgStrings,
    byId,
    byName,
  });

  const getTcgLimit = createBanLimitLookup(banlist, "TCG");
  const p0Spec = STARTER_DECKS[0];
  const p1Spec = CPU_OPPONENTS[0];
  let p0Main = resolveNamesToCards(byName, p0Spec.mainNames);
  let p0Extra = resolveNamesToCards(byName, p0Spec.fusionNames || []);
  let p0Side = synthesizeBossSideDeck(p0Spec, p0Main, p0Extra, byName, getTcgLimit);

  let p1Main = resolveNamesToCards(byName, p1Spec.mainNames);
  let p1Extra = resolveNamesToCards(byName, p1Spec.fusionNames || []);
  let p1Side = synthesizeBossSideDeck(p1Spec, p1Main, p1Extra, byName, getTcgLimit);

  const origCounts = {
    p0Main: p0Main.length,
    p0Extra: p0Extra.length,
    p0Side: p0Side.length,
    p1Main: p1Main.length,
    p1Extra: p1Extra.length,
    p1Side: p1Side.length,
  };

  const matchRule = resolveMatchRuleset({
    requestedMode: "AUTO",
    mode: "campaign",
    playerCards: [...p0Main, ...p0Extra, ...p0Side],
    oppCards: [...p1Main, ...p1Extra, ...p1Side],
    playerSpec: p0Spec,
    cpuOpponent: p1Spec,
  });

  const runHeadlessGame = (main0, extra0, main1, extra1, startingPlayer, seed, { verifyFork = false } = {}) => {
    const engine = new OcgDuelEngine(runtime, {
      humanSide: -1,
      autoResolvePrompts: false,
      p0Name: p0Spec.name,
      p1Name: p1Spec.name,
    });
    engine.startMatch(main0, extra0, main1, extra1, startingPlayer, seed, matchRule.effectiveRuleset);
    assert.equal(engine.turn, 1, "Initial turn must be 1");
    assert.equal(engine.turnPlayer, startingPlayer, `Turn 1 turnPlayer must equal startingPlayer (${startingPlayer})`);
    const expectedStarterHand = matchRule.effectiveRuleset === "MR5" ? 5 : 6;
    assert.equal(
      engine.players[startingPlayer].hand.length,
      expectedStarterHand,
      `Turn 1 starter hand size under ${matchRule.effectiveRuleset} must be ${expectedStarterHand}`,
    );
    assert.equal(
      engine.players[1 - startingPlayer].hand.length,
      5,
      "Turn 1 going-second player must start with 5 cards",
    );

    let forkVerified = !verifyFork;
    let steps = 0;
    while (engine.winner === null && steps < 600) {
      const p = engine.pendingPrompt;
      assert.ok(p, `Expected pendingPrompt at step ${steps}`);
      if (!forkVerified && p.type === OcgMessageType.SELECT_IDLECMD && p.player === startingPlayer) {
        const fork = engine.forkForSearch(performance.now() + 250);
        assert.ok(fork, `forkForSearch must succeed when startingPlayer=${startingPlayer}`);
        assert.equal(fork.turnPlayer, startingPlayer, "Fork turnPlayer must match startingPlayer");
        assert.equal(fork.pendingPrompt?.player, startingPlayer, "Fork prompt player must match startingPlayer");
        fork.destroy();
        forkVerified = true;
      }
      const resp = chooseOcgAiResponse(engine, p) || engine._buildSafeCpuFallback(p, 0);
      engine.submitResponse(resp);
      steps++;
    }
    assert.ok(forkVerified, "Expected forkForSearch verification to run");
    assert.equal((engine.coreErrors || []).length, 0, `Unexpected OCGCore errors: ${JSON.stringify(engine.coreErrors)}`);
    assert.ok(engine.winner === 0 || engine.winner === 1, `Game did not finish cleanly within 600 steps (winner=${engine.winner})`);
    return { winner: engine.winner, turns: engine.turn, steps, memory: engine.opponentMemory };
  };

  // Game 1: startingPlayer = 1 (CPU wins coin toss & goes first) + verify forkForSearch on flipped side
  const g1 = runHeadlessGame(p0Main, p0Extra, p1Main, p1Extra, 1, [202601, 1001, 2002, 3003], { verifyFork: true });
  const cumMem = [createSideTelemetry(), createSideTelemetry()];
  for (const s of [0, 1]) {
    for (const k of Object.keys(cumMem[s])) {
      cumMem[s][k] += Number(g1.memory?.[s]?.[k] || 0);
    }
  }

  // Between Game 1 and Game 2: Both sides run Zero-Cheat counter-siding
  const loserSide = 1 - g1.winner;
  const p0Plan = analyzeDeck(p0Main, p0Extra);
  const p1Plan = analyzeDeck(p1Main, p1Extra);
  const p0FirstNext = loserSide === 0 ? decideAiTurnOrder(p0Plan) === "first" : decideAiTurnOrder(p1Plan) === "second";
  const g2Starter = p0FirstNext ? 0 : 1;

  const swap0 = computeAiSideSwap({
    mainCards: p0Main,
    extraCards: p0Extra,
    sideCards: p0Side,
    oppTelemetry: cumMem[1],
    goingFirstNext: g2Starter === 0,
    deckPlan: p0Plan,
    aceCardName: p0Spec.coverCardName || "",
  });
  const swap1 = computeAiSideSwap({
    mainCards: p1Main,
    extraCards: p1Extra,
    sideCards: p1Side,
    oppTelemetry: cumMem[0],
    goingFirstNext: g2Starter === 1,
    deckPlan: p1Plan,
    aceCardName: p1Spec.avatarCardName || "",
  });
  p0Main = swap0.mainCards;
  p0Extra = swap0.extraCards;
  p0Side = swap0.sideCards;
  p1Main = swap1.mainCards;
  p1Extra = swap1.extraCards;
  p1Side = swap1.sideCards;

  assert.equal(p0Main.length, origCounts.p0Main);
  assert.equal(p0Extra.length, origCounts.p0Extra);
  assert.equal(p0Side.length, origCounts.p0Side);
  assert.equal(p1Main.length, origCounts.p1Main);
  assert.equal(p1Extra.length, origCounts.p1Extra);
  assert.equal(p1Side.length, origCounts.p1Side);

  // Game 2: Fresh OCGCore duel with sided decks & loser's turn-order choice
  const g2 = runHeadlessGame(p0Main, p0Extra, p1Main, p1Extra, g2Starter, [202602, 4004, 5005, 6006]);

  // AtemTagController smoke check when CPU goes first (startingPlayer = 1 -> UI side 0 is Core team 1)
  {
    const atemEng = new OcgDuelEngine(runtime, { humanSide: -1, autoResolvePrompts: false });
    atemEng.startMatch(p0Main, p0Extra, p1Main, p1Extra, 1, [202603, 7, 8, 9], "MR5");
    assert.equal(atemEng.turnPlayer, 1);
    assert.equal(atemEng.toCoreSide(0), 1);
    const atem = new AtemTagController(atemEng);
    assert.equal(atem.activate(), true, "AtemTagController must activate cleanly when startingPlayer=1");
    for (let s = 0; s < 40 && atemEng.winner === null; s++) {
      const p = atemEng.pendingPrompt;
      if (!p) break;
      if (p.player === 0) atem.beforeAiStep(p);
      const resp = chooseOcgAiResponse(atemEng, p) || atemEng._buildSafeCpuFallback(p, 0);
      atemEng.submitResponse(resp);
      atem.afterStep();
    }
    assert.equal((atemEng.coreErrors || []).length, 0, `Atem on startingPlayer=1 coreErrors: ${JSON.stringify(atemEng.coreErrors)}`);
    atemEng.destroy();
  }

  console.log(
    `[PASS] 5. Live OCGCore Bo3 flow + forkForSearch + Atem on startingPlayer=1 (G1 starter=1 -> W=${g1.winner} in ${g1.turns}T, swaps=${swap0.swapCount}/${swap1.swapCount}, G2 starter=${g2Starter} -> W=${g2.winner} in ${g2.turns}T, 0 coreErrors)`,
  );
}

// ---------------------------------------------------------------------------
// 6. 32-Duelist Seeded Knockout Tournament (Champion & Elimination Runs)
// ---------------------------------------------------------------------------
{
  const starterMainIds = resolveNamesToCards(byName, STARTER_DECKS[0].mainNames).map((c) => c.id);
  const starterExtraIds = resolveNamesToCards(byName, STARTER_DECKS[0].fusionNames || []).map((c) => c.id);
  const sampleSideIds = synthesizeBossSideDeck(
    STARTER_DECKS[0],
    resolveNamesToCards(byName, STARTER_DECKS[0].mainNames),
    resolveNamesToCards(byName, STARTER_DECKS[0].fusionNames || []),
    byName,
    createBanLimitLookup(banlist, "TCG"),
  ).map((c) => c.id);

  const sourceDeck = {
    id: "test_locked",
    name: "Test Championship Deck",
    mainIds: [...starterMainIds],
    fusionIds: [...starterExtraIds],
    sideIds: [...sampleSideIds],
  };

  // 6a. Championship Run (5 consecutive wins)
  const rngChamp = makeSeededRng(4242);
  const tChamp = createSeededTournament32({
    playerName: "Yugi Test",
    lockedDeck: sourceDeck,
    cpuOpponents: CPU_OPPONENTS,
    rng: rngChamp,
  });

  // Mutating original deck after registration must not mutate lockedDeck
  sourceDeck.mainIds.pop();
  sourceDeck.sideIds.pop();
  assert.equal(tChamp.lockedDeck.mainIds.length, starterMainIds.length, "lockedDeck mainIds must be cloned");
  assert.equal(tChamp.lockedDeck.sideIds.length, 15, "lockedDeck sideIds must stay 15");

  const entrantIds = Object.keys(tChamp.entrants);
  assert.equal(entrantIds.length, 32, "Tournament must have exactly 32 unique entrants");
  assert.ok(tChamp.entrants.__player__?.isPlayer, "Player must be registered as __player__");

  // Reconstruct initial R32 slot order from round 0 pairings
  const r0Slots = [];
  for (const m of tChamp.rounds[0]) {
    r0Slots.push(tChamp.entrants[m.a], tChamp.entrants[m.b]);
  }
  assert.equal(r0Slots.length, 32);
  assert.equal(r0Slots[0].id, "__player__");
  assert.ok(r0Slots[1].tier <= 2, `Player R32 opponent should be Tier 1-2, got Tier ${r0Slots[1].tier}`);
  for (const octSlot of [3, 7, 11, 15, 19, 23, 27, 31]) {
    assert.ok(
      r0Slots[octSlot].tier >= 5,
      `Octant top seed at slot ${octSlot} should be Tier 5-6, got Tier ${r0Slots[octSlot].tier}`,
    );
  }

  let finalOutcome = null;
  for (let r = 0; r < TOURNAMENT_ROUNDS.length; r++) {
    const pm = findPlayerCurrentMatch(tChamp);
    assert.ok(pm, `Player must have active match in round ${r}`);
    assert.equal(tChamp.currentRound, r);

    finalOutcome = advanceTournamentRound(
      tChamp,
      { won: true, score: r % 2 === 0 ? [2, 0] : [2, 1] },
      rngChamp,
    );

    // Every match in completed round must have a valid Bo3 winner & score
    for (const m of tChamp.rounds[r]) {
      assert.ok(m.winnerId === m.a || m.winnerId === m.b, `Invalid winner in round ${r} match ${m.matchIndex}`);
      const [wA, wB] = m.score;
      assert.ok(
        (wA === 2 && (wB === 0 || wB === 1)) || (wB === 2 && (wA === 0 || wA === 1)),
        `Invalid Bo3 score [${wA}, ${wB}] in round ${r} match ${m.matchIndex}`,
      );
    }
  }
  assert.equal(tChamp.status, "champion");
  assert.equal(tChamp.championId, "__player__");
  assert.equal(finalOutcome.becameChampion, true);
  assert.equal(finalOutcome.rewardDp, 6000);

  // 6b. Elimination Run (win R32, lose R16 1-2)
  const rngElim = makeSeededRng(9001);
  const tElim = createSeededTournament32({
    playerName: "Yugi Test",
    lockedDeck: { ...sourceDeck, mainIds: [...starterMainIds], sideIds: [...sampleSideIds] },
    cpuOpponents: CPU_OPPONENTS,
    rng: rngElim,
  });
  const r0Out = advanceTournamentRound(tElim, { won: true, score: [2, 1] }, rngElim);
  assert.equal(r0Out.eliminated, false);
  assert.equal(tElim.currentRound, 1);

  const r1Out = advanceTournamentRound(tElim, { won: false, score: [1, 2] }, rngElim);
  assert.equal(r1Out.eliminated, true);
  assert.equal(r1Out.becameChampion, false);
  assert.equal(r1Out.rewardDp, TOURNAMENT_ROUNDS[1].elimDp);
  assert.equal(r1Out.rewardDp, 500);
  assert.equal(tElim.status, "eliminated");
  assert.equal(tElim.eliminatedRound, 1);
  assert.ok(tElim.championId && tElim.championId !== "__player__", "Elimination must simulate remainder and crown an AI Champion");
  assert.equal(tElim.rounds[4][0].winnerId, tElim.championId);

  console.log("[PASS] 6. 32-Duelist Seeded Knockout Tournament (Octant seeding, Champion 6000 DP, Elimination auto-finish)");
}

console.log("ALL TOURNAMENT / BO3 / SIDE DECK / COIN TOSS TESTS PASSED!");
