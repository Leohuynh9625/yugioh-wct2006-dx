import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

import {
  buildCardLookup,
  resolveCardByName,
  resolveNamesToCards,
} from "../public/js/data/presets.js";
import {
  loadOcgRuntime,
  OcgAttribute,
  OcgDuelEngine,
  OcgMessageType,
  OcgLocation,
  OcgPosition,
  OcgOpCode,
  OcgResponseType,
  OcgType,
  cardMatchesAnnounceOpcodes,
} from "../public/js/engine/ocg_engine.js";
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

const rCard = (n) => resolveCardByName(byName, n);
const rList = (ns) => resolveNamesToCards(byName, ns);

function stepAiTurn(engine, targetSide, maxSteps = 25) {
  for (let i = 0; i < maxSteps && engine.winner === null; i++) {
    const p = engine.pendingPrompt;
    if (!p || p.player !== targetSide) break;
    const resp = chooseOcgAiResponse(engine, p);
    assert.ok(resp, `Null AI response for prompt type ${p.type}`);
    engine.submitResponse(resp);
  }
}

// 1. CPU equips Axe of Despair onto its OWN monster, NOT player's stronger monster!
{
  const eng = new OcgDuelEngine(runtime, { humanSide: -1, p0Name: "AI-0", p1Name: "AI-1" });
  eng.loadPuzzleState({
    title: "Equip Own Monster",
    playerLp: 8000,
    oppLp: 8000,
    playerDeckNames: Array(10).fill("Kuriboh"),
    oppDeckNames: Array(10).fill("Kuriboh"),
    playerHandNames: ["Axe of Despair"],
    playerMonsters: [{ name: "Luster Dragon", pos: "ATK" }],
    oppMonsters: [{ name: "Blue-Eyes White Dragon", pos: "ATK" }],
    playerBackrow: [],
    oppBackrow: [],
  }, rCard, rList);

  for (let i = 0; i < 15 && eng.winner === null && eng.turn === 1 && eng.phase === "MAIN1"; i++) {
    const p = eng.pendingPrompt;
    if (!p) break;
    const resp = chooseOcgAiResponse(eng, p);
    eng.submitResponse(resp);
    if (eng.getStat(0, 0, "atk") === 2900 && eng.pendingPrompt?.type === OcgMessageType.SELECT_IDLECMD) break;
  }
  const lusterAtk = eng.getStat(0, 0, "atk");
  const bewdAtk = eng.getStat(1, 0, "atk");
  assert.equal(lusterAtk, 2900, `Expected Axe of Despair (+1000) on own Luster Dragon (2900), got ${lusterAtk}`);
  assert.equal(bewdAtk, 3000, `Opponent BEWD must stay 3000, got ${bewdAtk}`);
  eng.destroy();
  console.log("[PASS] 1. Equip Spells target own monster (Luster Dragon 1900 -> 2900 ATK)");
}

// 2. CPU does NOT bounce its own monster with Compulsory Evacuation Device when opp board is empty,
//    and targets opponent's strongest monster when opponent HAS monsters.
{
  const eng = new OcgDuelEngine(runtime, { humanSide: 0, p0Name: "Human", p1Name: "Boss", chainMode: "ON" });
  eng.loadPuzzleState({
    title: "Compulsory No Self-Bounce",
    playerLp: 8000,
    oppLp: 8000,
    playerDeckNames: Array(10).fill("Kuriboh"),
    oppDeckNames: Array(10).fill("Kuriboh"),
    playerHandNames: [],
    playerMonsters: [],
    oppMonsters: [{ name: "Blue-Eyes White Dragon", pos: "ATK" }],
    playerBackrow: [],
    oppBackrow: [{ name: "Compulsory Evacuation Device", faceDown: true }],
  }, rCard, rList);

  eng.endTurn(); // Opp turn
  stepAiTurn(eng, 1, 15);
  assert.equal(eng.players[1].monsters[0]?.card?.name, "Blue-Eyes White Dragon", "Boss must NOT bounce its own BEWD when player board is empty!");
  eng.destroy();
  console.log("[PASS] 2. Boss does NOT self-bounce with Compulsory Evacuation Device on empty opp board");
}

// 3. CPU discards its weakest card (Kuriboh) for Lightning Vortex cost instead of Blue-Eyes White Dragon
{
  const eng = new OcgDuelEngine(runtime, { humanSide: -1, p0Name: "AI-0", p1Name: "AI-1" });
  eng.loadPuzzleState({
    title: "Smart Discard Cost",
    playerLp: 8000,
    oppLp: 8000,
    playerDeckNames: Array(10).fill("Kuriboh"),
    oppDeckNames: Array(10).fill("Kuriboh"),
    playerHandNames: ["Lightning Vortex", "Kuriboh", "Blue-Eyes White Dragon"],
    playerMonsters: [],
    oppMonsters: [{ name: "Dark Magician", pos: "ATK" }],
    playerBackrow: [],
    oppBackrow: [],
  }, rCard, rList);

  for (let i = 0; i < 12 && eng.winner === null && eng.turn === 1 && eng.phase === "MAIN1"; i++) {
    const p = eng.pendingPrompt;
    if (!p) break;
    eng.submitResponse(chooseOcgAiResponse(eng, p));
    if (eng.players[0].graveyard.some((c) => c.name === "Lightning Vortex")) break;
  }
  const discardedNames = eng.players[0].graveyard.map((c) => c.name);
  assert.ok(discardedNames.includes("Kuriboh"), `Expected Kuriboh to be discarded, GY: ${discardedNames.join(", ")}`);
  assert.ok(eng.players[0].hand.some((c) => c.name === "Blue-Eyes White Dragon"), "BEWD must remain in hand!");
  eng.destroy();
  console.log("[PASS] 3. Smart discard cost keeps Blue-Eyes White Dragon and discards Kuriboh");
}

// 4. Boss does NOT self-chain Solemn Judgment or MST onto its own Chain Link 1!
{
  const eng = new OcgDuelEngine(runtime, { humanSide: 0, p0Name: "Human", p1Name: "Boss", chainMode: "ON" });
  eng.loadPuzzleState({
    title: "No Self-Negate",
    playerLp: 8000,
    oppLp: 8000,
    playerDeckNames: Array(10).fill("Pot of Greed"),
    oppDeckNames: Array(10).fill("Pot of Greed"),
    playerHandNames: [],
    playerMonsters: [],
    oppMonsters: [],
    playerBackrow: [],
    oppBackrow: [{ name: "Solemn Judgment", faceDown: true }, { name: "Mystical Space Typhoon", faceDown: true }],
  }, rCard, rList);

  // Give Opp Pot of Greed in hand via loadPuzzleState? Let's just check pickChainCmd directly when _activeChains has own CL1!
  eng.endTurn();
  const pot = rCard("Pot of Greed");
  eng._activeChains = [{ chainSize: 1, card: pot, owner: 1, negated: false }];
  const fakeChainPrompt = {
    type: OcgMessageType.SELECT_CHAIN,
    player: 1,
    forced: false,
    selects: [
      { code: rCard("Solemn Judgment").id, controller: 1, location: 8, sequence: 0 },
      { code: rCard("Mystical Space Typhoon").id, controller: 1, location: 8, sequence: 1 },
    ],
  };
  const resp = chooseOcgAiResponse(eng, fakeChainPrompt);
  assert.equal(resp.index, null, `Boss must NOT self-chain Solemn/MST onto own CL1, got index=${resp.index}`);
  eng.destroy();
  console.log("[PASS] 4. Boss refuses to chain Solemn Judgment / MST onto its own Chain Link 1");
}

// 5. Monster Reborn revives Opponent's GY Blue-Eyes White Dragon (3000 ATK) over own GY Kuriboh (300 ATK)
{
  const eng = new OcgDuelEngine(runtime, { humanSide: -1, p0Name: "AI-0", p1Name: "AI-1" });
  eng.loadPuzzleState({
    title: "Smart Monster Reborn",
    playerLp: 8000,
    oppLp: 8000,
    playerDeckNames: Array(10).fill("Kuriboh"),
    oppDeckNames: Array(10).fill("Kuriboh"),
    playerHandNames: ["Monster Reborn"],
    playerGraveNames: ["Kuriboh"],
    oppGraveNames: ["Blue-Eyes White Dragon"],
    playerMonsters: [],
    oppMonsters: [],
    playerBackrow: [],
    oppBackrow: [],
  }, rCard, rList);

  for (let i = 0; i < 12 && eng.winner === null && eng.turn === 1 && eng.phase === "MAIN1"; i++) {
    const p = eng.pendingPrompt;
    if (!p) break;
    eng.submitResponse(chooseOcgAiResponse(eng, p));
    if (eng.players[0].monsters.some((m) => m?.card?.name === "Blue-Eyes White Dragon")) break;
  }
  assert.ok(
    eng.players[0].monsters.some((m) => m?.card?.name === "Blue-Eyes White Dragon"),
    "AI must revive opponent's 3000 ATK BEWD instead of own 300 ATK Kuriboh!"
  );
  eng.destroy();
  console.log("[PASS] 5. Monster Reborn steals opponent's GY Blue-Eyes White Dragon over own Kuriboh");
}

// 6. 3-Link Chain emits single "chainLink" at CHAIN_SOLVING with 3 ordered links & negation tracking
{
  const chainEvents = [];
  const negEvents = [];
  const eng = new OcgDuelEngine(runtime, {
    humanSide: 0,
    p0Name: "Player",
    p1Name: "Boss",
    chainMode: "ON",
    onEvent: (ev) => {
      if (ev.type === "chainLink") chainEvents.push(ev);
      if (ev.type === "chainNegated") negEvents.push(ev);
    },
  });
  eng.loadPuzzleState({
    title: "3-Link Chain Event Test",
    playerLp: 8000,
    oppLp: 8000,
    playerDeckNames: Array(10).fill("Kuriboh"),
    oppDeckNames: Array(10).fill("Kuriboh"),
    playerHandNames: ["Mystical Space Typhoon"],
    playerMonsters: [],
    oppMonsters: [],
    playerBackrow: [{ name: "Ring of Destruction", faceDown: true }],
    oppBackrow: [{ name: "Mystical Space Typhoon", faceDown: true }, { name: "Solemn Judgment", faceDown: true }],
  }, rCard, rList);

  // Player activates MST (CL1) -> Boss chains MST (CL2) -> Player chains Ring? Or Boss chains Solemn Judgment (CL3)!
  // Set up CL1 Player MST targeting Boss's MST (zone 0), Boss won't chain MST? Let's manually drive CL1 -> CL2 -> CL3 cleanly!
  const mstIdx = eng.players[0].hand.findIndex((c) => c.name === "Mystical Space Typhoon");
  eng.getHandActions(mstIdx, 0).find((a) => a.label.includes("ACTIVATE")).run();
  // Select Boss backrow 0 (MST)
  if (eng.pendingPrompt?.type === OcgMessageType.SELECT_CARD) {
    eng.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [0] });
  }
  // Boss CL2: activate MST
  if (eng.pendingPrompt?.player === 1 && eng.pendingPrompt?.type === OcgMessageType.SELECT_CHAIN) {
    const idx = eng.pendingPrompt.selects.findIndex((s) => rCard("Mystical Space Typhoon").id === s.code);
    eng.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: idx >= 0 ? idx : 0 });
    if (eng.pendingPrompt?.type === OcgMessageType.SELECT_CARD) {
      eng.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [0] });
    }
  }
  // Player CL3: pass or activate if available; wait Boss still has Solemn Judgment in CL3!
  if (eng.pendingPrompt?.player === 0 && eng.pendingPrompt?.type === OcgMessageType.SELECT_CHAIN) {
    eng.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: null });
  }
  if (eng.pendingPrompt?.player === 1 && eng.pendingPrompt?.type === OcgMessageType.SELECT_CHAIN) {
    const sjIdx = eng.pendingPrompt.selects.findIndex((s) => rCard("Solemn Judgment").id === s.code);
    if (sjIdx >= 0) {
      eng.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: sjIdx });
    }
  }
  // Drain remaining prompts of the chain
  for (let i = 0; i < 12 && eng.pendingPrompt && eng.pendingPrompt.type !== OcgMessageType.SELECT_IDLECMD; i++) {
    const p = eng.pendingPrompt;
    if (p.type === OcgMessageType.SELECT_CHAIN) {
      eng.submitResponse({ type: OcgResponseType.SELECT_CHAIN, index: null });
    } else if (p.type === OcgMessageType.SELECT_CARD) {
      eng.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [0] });
    } else {
      eng.submitResponse(chooseOcgAiResponse(eng, p));
    }
  }

  assert.equal(chainEvents.length, 1, `Expected exactly 1 chainLink event per chain, got ${chainEvents.length}`);
  assert.equal(chainEvents[0].links.length, 3, `Expected 3 links in chain, got ${chainEvents[0].links.length}`);
  assert.deepEqual(chainEvents[0].links.map((l) => l.chainSize), [1, 2, 3]);
  assert.ok(negEvents.some((n) => n.chainSize === 2), "Expected CL2 MST to be marked negated by Solemn Judgment CL3");
  eng.destroy();
  console.log("[PASS] 6. 3-Link Chain emits single complete chainLink [1,2,3] + negation tracking");
}

// 7. SORT_CARD accepts both default and custom permutation arrays without MSG_RETRY
{
  const runSortCase = (order) => {
    const eng = new OcgDuelEngine(runtime, { humanSide: 0, p0Name: "P0", p1Name: "P1" });
    eng.loadPuzzleState({
      title: "Sort Regression",
      playerLp: 8000,
      oppLp: 8000,
      playerDeckNames: ["Kuriboh", "Sangan", "Blue-Eyes White Dragon", "Dark Magician", "Effect Veiler", "Ghost Ogre & Snow Rabbit"],
      oppDeckNames: ["Kuriboh", "Kuriboh", "Kuriboh"],
      playerFusionNames: Array(6).fill("Blue-Eyes Ultimate Dragon"),
      playerHandNames: ["Pot of Prosperity"],
      playerMonsters: [],
      oppMonsters: [],
      playerBackrow: [],
      oppBackrow: [],
    }, rCard, rList);
    eng.getHandActions(0, 0).find((a) => a.label.includes("ACTIVATE")).run();
    if (eng.pendingPrompt?.type === OcgMessageType.ANNOUNCE_NUMBER) {
      eng.submitResponse({ type: OcgResponseType.ANNOUNCE_NUMBER, value: 1 });
    }
    if (eng.pendingPrompt?.type === OcgMessageType.SELECT_CARD) {
      eng.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [0, 1, 2, 3, 4, 5] });
    }
    if (eng.pendingPrompt?.type === OcgMessageType.SELECT_CARD) {
      eng.submitResponse({ type: OcgResponseType.SELECT_CARD, indicies: [0] });
    }
    assert.equal(eng.pendingPrompt?.type, OcgMessageType.SORT_CARD, "Expected SORT_CARD prompt");
    eng.coreErrors = [];
    eng.submitResponse({ type: OcgResponseType.SORT_CARD, order });
    assert.equal(eng.coreErrors.length, 0, `SORT_CARD failed for order=${JSON.stringify(order)}: ${JSON.stringify(eng.coreErrors)}`);
    assert.equal(eng.pendingPrompt?.type, OcgMessageType.SELECT_IDLECMD, "Expected return to SELECT_IDLECMD after SORT_CARD");
    const deckNames = eng.players[0].deck.map((c) => c.name);
    eng.destroy();
    return deckNames;
  };
  const d1 = runSortCase([0, 1, 2, 3, 4]);
  const d2 = runSortCase([4, 3, 2, 1, 0]);
  assert.deepEqual(d1, [...d2].reverse(), "Reversing SORT_CARD permutation must reverse resulting deck order");
  console.log("[PASS] 7. SORT_CARD accepts custom & default permutations with 0 MSG_RETRY");
}

// 8. Mind Scan (34298391) ANNOUNCE_CARD under Atem TAG respects opcode filter (no TYPE_NORMAL freeze)
{
  const findAnyCard = (name) => {
    const wct = resolveCardByName(byName, name);
    if (wct) return wct;
    const hit = Object.values(ocgCards.cards).find((c) => c.name === name);
    return hit ? runtime.toWctCard(hit.code) : null;
  };
  const rAnyList = (names) => names.map(findAnyCard).filter(Boolean);

  // Unit check: opcode filter rejects TYPE_NORMAL and handles ISATTRIBUTE accurately
  const bewd = runtime.getOcgCardData(89631139);
  const ash = runtime.getOcgCardData(14558127);
  const noNormalFilter = [BigInt(OcgType.NORMAL), OcgOpCode.ISTYPE, OcgOpCode.NOT];
  assert.equal(cardMatchesAnnounceOpcodes(bewd, noNormalFilter), false, "Blue-Eyes must be rejected by non-Normal filter");
  assert.equal(cardMatchesAnnounceOpcodes(ash, noNormalFilter), true, "Ash Blossom must pass non-Normal filter");
  const fireOnlyFilter = [BigInt(OcgAttribute.FIRE), OcgOpCode.ISATTRIBUTE];
  assert.equal(cardMatchesAnnounceOpcodes(ash, fireOnlyFilter), true, "Ash Blossom (FIRE) must pass ISATTRIBUTE FIRE");
  assert.equal(cardMatchesAnnounceOpcodes(bewd, fireOnlyFilter), false, "Blue-Eyes (LIGHT) must fail ISATTRIBUTE FIRE");

  const eng = new OcgDuelEngine(runtime, { humanSide: -1, p0Name: "Atem", p1Name: "Kite" });
  eng.atemActive = true;
  eng.loadPuzzleState({
    title: "Mind Scan Opcode Regression",
    playerLp: 5500,
    oppLp: 5600,
    playerDeckNames: Array(10).fill("Kuriboh"),
    oppDeckNames: Array(10).fill("Kuriboh"),
    playerHandNames: ["Mulcharmy Fuwalos"],
    oppHandNames: ["Kuriboh"],
    playerMonsters: [{ name: "Funny Dark Rabbit", pos: "ATK" }],
    playerBackrow: [
      { name: "Toon World", pos: "FACEUP" },
      { name: "Mind Scan", pos: "FACEUP" },
    ],
    oppMonsters: [],
    oppBackrow: [],
  }, findAnyCard, rAnyList);

  const p0 = eng.pendingPrompt;
  assert.equal(p0?.type, OcgMessageType.SELECT_IDLECMD, "Expected SELECT_IDLECMD");
  const msIdx = p0.activates.findIndex((a) => a.code === 34298391);
  assert.ok(msIdx >= 0, "Expected Mind Scan activate option");
  eng.submitResponse({ type: OcgResponseType.SELECT_IDLECMD, action: 5, index: msIdx });

  const pAnn = eng.pendingPrompt;
  assert.equal(pAnn?.type, OcgMessageType.ANNOUNCE_CARD, "Expected ANNOUNCE_CARD prompt from Mind Scan");

  const aiResp = chooseOcgAiResponse(eng, pAnn);
  assert.equal(aiResp?.type, OcgResponseType.ANNOUNCE_CARD, "Expected ANNOUNCE_CARD response");
  const aiCard = runtime.getOcgCardData(aiResp.card);
  assert.ok(aiCard && (aiCard.type & OcgType.NORMAL) === 0, `AI must not declare Normal monster, got ${aiResp.card}`);

  const fb0 = eng._buildSafeCpuFallback(pAnn, 0);
  const fb1 = eng._buildSafeCpuFallback(pAnn, 1);
  assert.notEqual(fb0.card, fb1.card, "Safe fallback must cycle distinct candidates across retry attempts");
  assert.equal((runtime.getOcgCardData(fb0.card).type & OcgType.NORMAL), 0, "Fallback candidate must satisfy non-Normal filter");

  eng.submitResponse(aiResp);
  assert.equal(eng.coreErrors.length, 0, `Mind Scan produced coreErrors: ${JSON.stringify(eng.coreErrors)}`);
  assert.ok(eng.pendingPrompt !== null, "Engine must NOT freeze (pendingPrompt=null) after Mind Scan ANNOUNCE_CARD");
  eng.destroy();
  console.log("[PASS] 8. Mind Scan ANNOUNCE_CARD filters non-Normal card with 0 MSG_RETRY and cycles fallbacks");
}

// 9. Video Regression: Do NOT Link-downgrade Chaos Angel + strong Effect board into S:P Little Knight / Dharc on empty opp board
{
  const findAnyCard = (name) => {
    const wct = resolveCardByName(byName, name);
    if (wct) return wct;
    const hit = Object.values(ocgCards.cards).find((c) => c.name === name);
    return hit ? runtime.toWctCard(hit.code) : null;
  };
  const rAnyList = (names) => names.map(findAnyCard).filter(Boolean);

  const eng = new OcgDuelEngine(runtime, { humanSide: -1, p0Name: "Atem", p1Name: "Boss" });
  eng.atemActive = true;
  eng.loadPuzzleState({
    title: "Anti-Downgrade Empty Board",
    playerLp: 3500,
    oppLp: 8000,
    playerDeckNames: Array(10).fill("Kuriboh"),
    oppDeckNames: Array(10).fill("Kuriboh"),
    playerHandNames: [],
    playerFusionNames: ["S:P Little Knight", "Dharc the Dark Charmer, Gloomy"],
    playerMonsters: [
      { name: "Chaos Angel", pos: "ATK" },
      { name: "Evil Box", pos: "ATK" },
    ],
    oppMonsters: [],
    playerBackrow: [],
    oppBackrow: [],
  }, findAnyCard, rAnyList);

  const p = eng.pendingPrompt;
  assert.equal(p?.type, OcgMessageType.SELECT_IDLECMD);
  const resp = chooseOcgAiResponse(eng, p);
  // Action 1 = SELECT_SPECIAL_SUMMON; MUST NOT link away Chaos Angel (3500) + Evil Box (2300) into S:P (1600) or Dharc (1850)!
  assert.notEqual(resp?.action, 1, `AI must NOT Link-downgrade winning board into smaller Extra Deck monster! Got ${JSON.stringify(resp)}`);
  eng.destroy();
  console.log("[PASS] 9. AI refuses Link-downgrade (Chaos Angel + Evil Box -> S:P / Dharc) on winning board");
}

// 10. Video Regression: S:P Little Knight optional effects (on-summon lock & empty-board self-banish chain)
{
  const spData = Object.values(ocgCards.cards).find((c) => c.name === "S:P Little Knight");
  assert.ok(spData, "S:P Little Knight must exist in ocgCards");
  const findAnyCard = (name) => resolveCardByName(byName, name) || runtime.toWctCard(Object.values(ocgCards.cards).find((c) => c.name === name)?.code);
  const eng = new OcgDuelEngine(runtime, { humanSide: -1, p0Name: "Atem", p1Name: "Boss" });
  eng.loadPuzzleState({
    title: "S:P Discipline",
    playerLp: 5000,
    oppLp: 4000,
    playerDeckNames: Array(6).fill("Kuriboh"),
    oppDeckNames: Array(6).fill("Kuriboh"),
    playerHandNames: [],
    playerMonsters: [{ name: "S:P Little Knight", pos: "ATK" }, { name: "Chaos Angel", pos: "ATK" }],
    oppMonsters: [],
    playerBackrow: [],
    oppBackrow: [],
  }, findAnyCard, (ns) => ns.map(findAnyCard).filter(Boolean));

  const ynResp = chooseOcgAiResponse(eng, {
    type: OcgMessageType.SELECT_EFFECTYN,
    player: 0,
    code: spData.code,
    location: 4,
    sequence: 0,
  });
  assert.equal(ynResp?.yes, false, "S:P must decline optional direct-attack-locking banish on empty opp board");

  const chResp = chooseOcgAiResponse(eng, {
    type: OcgMessageType.SELECT_CHAIN,
    player: 0,
    forced: false,
    selects: [{ code: spData.code, controller: 0, location: 4, sequence: 0 }],
  });
  assert.equal(chResp?.index, null, "S:P must NOT self-banish on empty opp board");
  eng.destroy();
  console.log("[PASS] 10. S:P Little Knight declines direct-attack lock and empty-board self-banish");
}

// 11. Video Regression: Stardust Illumination skips pointless GY level tweak with < 2 own monsters
{
  const illumData = Object.values(ocgCards.cards).find((c) => c.name === "Stardust Illumination");
  assert.ok(illumData, "Stardust Illumination must exist in ocgCards");
  const findAnyCard = (name) => resolveCardByName(byName, name) || runtime.toWctCard(Object.values(ocgCards.cards).find((c) => c.name === name)?.code);
  const eng = new OcgDuelEngine(runtime, { humanSide: -1, p0Name: "Boss", p1Name: "Player" });
  eng.loadPuzzleState({
    title: "Stardust Illumination Discipline",
    playerLp: 8000,
    oppLp: 8000,
    playerDeckNames: Array(6).fill("Kuriboh"),
    oppDeckNames: Array(6).fill("Kuriboh"),
    playerHandNames: [],
    playerMonsters: [{ name: "Stardust Synchron", pos: "ATK" }],
    playerGraveNames: ["Stardust Illumination"],
    oppMonsters: [],
    playerBackrow: [],
    oppBackrow: [],
  }, findAnyCard, (ns) => ns.map(findAnyCard).filter(Boolean));

  const resp = chooseOcgAiResponse(eng, {
    type: OcgMessageType.SELECT_IDLECMD,
    player: 0,
    summons: [],
    special_summons: [],
    pos_changes: [],
    monster_sets: [],
    spell_sets: [],
    activates: [{ code: illumData.code, controller: 0, location: 0x10, sequence: 0 }],
    to_bp: true,
    to_ep: true,
  });
  assert.equal(resp?.action, 6 /* TO_BP */, `AI must skip pointless Stardust Illumination level tweak with 1 monster; got ${JSON.stringify(resp)}`);
  eng.destroy();
  console.log("[PASS] 11. Boss skips pointless Stardust Illumination GY level tweak with no Synchro partner");
}

// 12. Plan B backrow cap + Atem TAG reveal visibility
{
  const findAnyCard = (name) => resolveCardByName(byName, name) || runtime.toWctCard(Object.values(ocgCards.cards).find((c) => c.name === name)?.code);
  const trapCode = findAnyCard("Mirror Force")?.artId || findAnyCard("Mirror Force")?.id;
  let revealEv = null;
  const eng = new OcgDuelEngine(runtime, {
    humanSide: 0,
    p0Name: "Atem",
    p1Name: "Boss",
    onEvent: (e) => {
      if (e.type === "revealCards") revealEv = e;
    },
  });
  eng.atemActive = true;
  eng.loadPuzzleState({
    title: "Plan B Backrow Cap & Reveal",
    playerLp: 8000,
    oppLp: 4000,
    playerDeckNames: Array(6).fill("Kuriboh"),
    oppDeckNames: Array(6).fill("Kuriboh"),
    playerHandNames: ["Mirror Force"],
    playerMonsters: [
      { name: "Dark Magician", pos: "ATK" },
      { name: "Chaos Angel", pos: "ATK" },
    ],
    oppMonsters: [],
    playerBackrow: [
      { name: "Mirror Force", pos: "SET" },
      { name: "Torrential Tribute", pos: "SET" },
      { name: "Toon Terror", pos: "SET" },
    ],
    oppBackrow: [],
  }, findAnyCard, (ns) => ns.map(findAnyCard).filter(Boolean));

  const idleResp = chooseOcgAiResponse(eng, {
    type: OcgMessageType.SELECT_IDLECMD,
    player: 0,
    summons: [],
    special_summons: [],
    pos_changes: [],
    monster_sets: [],
    spell_sets: [{ code: trapCode, controller: 0, location: 0x02, sequence: 0 }],
    activates: [],
    to_bp: true,
    to_ep: true,
  });
  assert.notEqual(idleResp?.action, 4 /* SELECT_SPELL_SET */, "AI must cap set backrow at 3 when strongly ahead (Plan B vs wipes)");

  eng._handleMessage({
    type: OcgMessageType.CONFIRM_CARDS,
    player: 0,
    cards: [{ code: 46986414, controller: 0, location: 0x01, sequence: 0 }],
  });
  assert.equal(revealEv?.hidden, false, "Atem TAG (player 0) reveals must NOT be hidden as CPU-only");
  eng.destroy();
  console.log("[PASS] 12. Plan B caps set backrow on strong lead & Atem TAG reveals stay face-up");
}

// 13. Creature Swap: refuse swapping stronger monster over weaker monster; allow swapping disposable weak monster for boss
{
  const findAnyCard = (name) => resolveCardByName(byName, name) || runtime.toWctCard(Object.values(ocgCards.cards).find((c) => c.name === name)?.code);
  const swapCode = runtime.resolveCode(findAnyCard("Creature Swap"));

  // Case A: Own Blue-Eyes (3000) vs Opp Kuriboh (300) -> MUST NOT activate Creature Swap!
  const engA = new OcgDuelEngine(runtime, { humanSide: -1, p0Name: "AI-0", p1Name: "AI-1" });
  engA.loadPuzzleState({
    title: "Bad Creature Swap",
    playerLp: 8000,
    oppLp: 8000,
    playerDeckNames: Array(6).fill("Kuriboh"),
    oppDeckNames: Array(6).fill("Kuriboh"),
    playerHandNames: ["Creature Swap"],
    playerMonsters: [{ name: "Blue-Eyes White Dragon", pos: "ATK" }],
    oppMonsters: [{ name: "Kuriboh", pos: "ATK" }],
    playerBackrow: [],
    oppBackrow: [],
  }, findAnyCard, (ns) => ns.map(findAnyCard).filter(Boolean));
  const respA = chooseOcgAiResponse(engA, {
    type: OcgMessageType.SELECT_IDLECMD,
    player: 0,
    summons: [],
    special_summons: [],
    pos_changes: [],
    monster_sets: [],
    spell_sets: [],
    activates: [{ code: swapCode, controller: 0, location: 0x02, sequence: 0 }],
    to_bp: true,
    to_ep: true,
  });
  assert.equal(respA?.action, 6 /* TO_BP */, `AI must NOT Creature Swap its Blue-Eyes for opp Kuriboh! Got ${JSON.stringify(respA)}`);
  // A set monster is an unknown return even if the other choice is a boss.
  engA.players[0].monsters[0].card = findAnyCard("Kuriboh");
  engA.players[0].monsters[0].faceDown = true;
  engA.players[1].monsters[0].faceDown = true;
  engA.players[1].monsters[2] = { card: findAnyCard("Blue-Eyes White Dragon"), faceDown: false, pos: "ATK" };
  const hidden = chooseOcgAiResponse(engA, {
    type: OcgMessageType.SELECT_IDLECMD, player: 0,
    summons: [], special_summons: [], pos_changes: [], monster_sets: [], spell_sets: [],
    activates: [{ code: swapCode, controller: 0, location: 0x02, sequence: 0 }],
    to_bp: false, to_ep: true,
  });
  assert.equal(hidden.action, 7, "Skip Creature Swap when the opponent can offer a set monster");
  engA.destroy();

  // Case B: Own Kuriboh (300) vs Opp Blue-Eyes (3000) -> SHOULD activate Creature Swap & hand over Kuriboh!
  const engB = new OcgDuelEngine(runtime, { humanSide: -1, p0Name: "AI-0", p1Name: "AI-1" });
  engB.loadPuzzleState({
    title: "Good Creature Swap",
    playerLp: 8000,
    oppLp: 8000,
    playerDeckNames: Array(6).fill("Kuriboh"),
    oppDeckNames: Array(6).fill("Kuriboh"),
    playerHandNames: ["Creature Swap"],
    playerMonsters: [{ name: "Kuriboh", pos: "ATK" }, { name: "Dark Magician", pos: "ATK" }],
    oppMonsters: [{ name: "Blue-Eyes White Dragon", pos: "ATK" }],
    playerBackrow: [],
    oppBackrow: [],
  }, findAnyCard, (ns) => ns.map(findAnyCard).filter(Boolean));
  const respB = chooseOcgAiResponse(engB, {
    type: OcgMessageType.SELECT_IDLECMD,
    player: 0,
    summons: [],
    special_summons: [],
    pos_changes: [],
    monster_sets: [],
    spell_sets: [],
    activates: [{ code: swapCode, controller: 0, location: 0x02, sequence: 0 }],
    to_bp: true,
    to_ep: true,
  });
  assert.equal(respB?.action, 5 /* SELECT_ACTIVATE */, "AI should Creature Swap Kuriboh for opp Blue-Eyes");
  engB.lastActivatedCard = findAnyCard("Creature Swap");
  engB.lastSelectMsgCode = 504;
  const giveResp = chooseOcgAiResponse(engB, {
    type: OcgMessageType.SELECT_CARD,
    player: 0,
    can_cancel: false,
    min: 1,
    max: 1,
    selects: [
      { code: runtime.resolveCode(findAnyCard("Dark Magician")), controller: 0, location: 0x04, sequence: 1, position: 1 },
      { code: runtime.resolveCode(findAnyCard("Kuriboh")), controller: 0, location: 0x04, sequence: 0, position: 1 },
    ],
  });
  assert.deepEqual(giveResp?.indicies, [1], "Creature Swap must give away weakest monster (Kuriboh)");
  engB.destroy();
  console.log("[PASS] 13. Creature Swap skips losing trades and gives weakest monster when profitable");
}

// 14. The Fallen & The Virtuous (30271097) & SELECT_OPTION: never self-destruct own board on Turn 1
{
  const findAnyCard = (name) => {
    const wct = resolveCardByName(byName, name);
    if (wct) return wct;
    const hit = Object.values(ocgCards.cards).find((c) => c.name === name);
    return hit ? runtime.toWctCard(hit.code) : null;
  };
  const rAnyList = (names) => names.map(findAnyCard).filter(Boolean);
  const fallenCode = 30271097;
  const optDestroy = (BigInt(fallenCode) << 20n) | 1n;
  const optRevive = (BigInt(fallenCode) << 20n) | 2n;

  // 14a: Turn 1, Cartesia on own field, opp field empty, GYs empty -> MUST NOT activate The Fallen & The Virtuous!
  const engA = new OcgDuelEngine(runtime, { humanSide: -1, p0Name: "ROLAD", p1Name: "Boss" });
  engA.loadPuzzleState({
    title: "Fallen & Virtuous Turn 1 Empty Opp",
    playerLp: 8000,
    oppLp: 8000,
    playerDeckNames: Array(6).fill("Kuriboh"),
    oppDeckNames: Array(6).fill("Kuriboh"),
    playerHandNames: ["The Fallen & The Virtuous"],
    playerFusionNames: ["Albion the Branded Dragon"],
    playerMonsters: [{ name: "Blazing Cartesia, the Virtuous", pos: "ATK" }],
    oppMonsters: [],
    playerBackrow: [],
    oppBackrow: [],
  }, findAnyCard, rAnyList);
  const respA = chooseOcgAiResponse(engA, {
    type: OcgMessageType.SELECT_IDLECMD,
    player: 0,
    summons: [],
    special_summons: [],
    pos_changes: [],
    monster_sets: [],
    spell_sets: [{ code: fallenCode, controller: 0, location: 0x02, sequence: 0 }],
    activates: [{ code: fallenCode, controller: 0, location: 0x02, sequence: 0 }],
    to_bp: false,
    to_ep: true,
  });
  assert.notEqual(respA?.action, 5 /* SELECT_ACTIVATE */, `AI must NOT activate The Fallen & The Virtuous on Turn 1 empty board! Got ${JSON.stringify(respA)}`);
  assert.equal(respA?.action, 4 /* SELECT_SPELL_SET */, `AI should Set The Fallen & The Virtuous face-down instead! Got ${JSON.stringify(respA)}`);

  // 14b: SELECT_OPTION with empty opp field & monster in GY -> MUST pick revive (index 1), NOT destroy (index 0)
  engA.players[0].graveyard.push(findAnyCard("Blazing Cartesia, the Virtuous"));
  const optRespB = chooseOcgAiResponse(engA, {
    type: OcgMessageType.SELECT_OPTION,
    player: 0,
    options: [optDestroy, optRevive],
  });
  assert.equal(optRespB?.index, 1, `SELECT_OPTION must choose Revive (1) over self-Destroy (0) on empty opp board! Got ${JSON.stringify(optRespB)}`);
  engA.destroy();

  // 14c: SELECT_OPTION with opp monster on field & empty GY -> MUST pick destroy (index 0)
  const engC = new OcgDuelEngine(runtime, { humanSide: -1, p0Name: "ROLAD", p1Name: "Boss" });
  engC.loadPuzzleState({
    title: "Fallen & Virtuous With Opp Monster",
    playerLp: 8000,
    oppLp: 8000,
    playerDeckNames: Array(6).fill("Kuriboh"),
    oppDeckNames: Array(6).fill("Kuriboh"),
    playerHandNames: ["The Fallen & The Virtuous"],
    playerMonsters: [{ name: "Blazing Cartesia, the Virtuous", pos: "ATK" }],
    oppMonsters: [{ name: "Blue-Eyes White Dragon", pos: "ATK" }],
    playerBackrow: [],
    oppBackrow: [],
  }, findAnyCard, rAnyList);
  const optRespC = chooseOcgAiResponse(engC, {
    type: OcgMessageType.SELECT_OPTION,
    player: 0,
    options: [optDestroy, optRevive],
  });
  assert.equal(optRespC?.index, 0, `SELECT_OPTION must choose Destroy (0) when opp has a monster and GYs are empty! Got ${JSON.stringify(optRespC)}`);

  // 14d: Enemy Controller option check (strong own monster -> Mode 0 position change)
  const ecCode = 98045062;
  const ecPos = (BigInt(ecCode) << 20n) | 1n;
  const ecTake = (BigInt(ecCode) << 20n) | 2n;
  engC.lastActivatedCard = findAnyCard("Enemy Controller");
  engC.players[0].monsters[0] = { card: findAnyCard("Dark Magician"), pos: "ATK", faceDown: false };
  const ecResp = chooseOcgAiResponse(engC, {
    type: OcgMessageType.SELECT_OPTION,
    player: 0,
    options: [ecPos, ecTake],
  });
  assert.equal(ecResp?.index, 0, `Enemy Controller should pick battle position change (0) when no weak tribute fodder! Got ${JSON.stringify(ecResp)}`);
  engC.destroy();
  console.log("[PASS] 14. The Fallen & The Virtuous & SELECT_OPTION avoid Turn 1 self-destruct and pick optimal effects");
}

{
  const eng = new OcgDuelEngine(runtime, { humanSide: -1 });
  const gates = [15232745, 42230449, 78625448, 4019153].map((code, sequence) =>
    ({ code, sequence, controller: 0, location: 0x40 }));
  const prompt = {
    type: OcgMessageType.SELECT_UNSELECT_CARD, player: 0, can_finish: true, max: 4,
    unselect_cards: gates.slice(0, 1), select_cards: gates.slice(),
  };
  for (const name of ["Numeron Network", "Numeron Calling"]) {
    eng._activeChains = [{ card: { name } }];
    for (let i = 1; i <= 4; i++) {
      prompt.unselect_cards = gates.slice(0, i);
      assert.equal(chooseOcgAiResponse(eng, prompt).index, i === 4 ? null : i, name);
    }
  }
  eng._activeChains = [];
  prompt.unselect_cards = gates.slice(0, 1);
  assert.equal(chooseOcgAiResponse(eng, prompt).index, null);
  eng.destroy();
  console.log("[PASS] 15. Numeron selects four distinct Gates only for Calling or Network");
}

// Exercise complete OCGCore prompts, including follow-up options, costs and targets.
{
  const temple = "Temple of the Kings", beast = "Mystical Beast of Serket";
  const combined = "Gate Guardians Combined", tank = "Labyrinth Heavy Tank";
  const mst = "Mystical Space Typhoon", steal = "Snatch Steal", blue = "Blue-Eyes White Dragon";
  function play(hand, monsters, { back = [], opp = [], enemyBack = [], grave = [] } = {}) {
    const eng = new OcgDuelEngine(runtime, { humanSide: -1, aiSearchMs: 0 });
    try {
      eng.loadPuzzleState({
        playerDeckNames: Array(10).fill("Kuriboh"), oppDeckNames: Array(10).fill("Kuriboh"),
        playerHandNames: hand, playerGraveNames: grave,
        playerMonsters: monsters.map(name => ({ name, pos: "ATK" })),
        oppMonsters: opp.map(name => ({ name, pos: "ATK" })),
        playerBackrow: back, oppBackrow: enemyBack,
      }, rCard, rList);
      for (let i = 0; i < 20 && eng.phase === "MAIN1" && eng.pendingPrompt; i++) {
        eng.submitResponse(chooseOcgAiResponse(eng, eng.pendingPrompt));
      }
      assert.notEqual(eng.phase, "MAIN1", "AI stalled with " + hand);
      const own = eng.players[0];
      const names = slots => slots.filter(Boolean).map(s => s.card.name);
      return { field: names(own.monsters), back: names(own.backrow), enemyBack: names(eng.players[1].backrow),
        hand: own.hand.map(c => c.name), grave: own.graveyard.map(c => c.name) };
    } finally {
      eng.destroy();
    }
  }

  for (const back of [[], [{ name: temple, faceDown: true }]]) {
    const state = play([beast], ["Kuriboh"], { back });
    assert.ok(state.hand.includes(beast) || (state.field.includes(beast) && state.back.includes(temple)));
    if (state.hand.includes(beast)) assert.deepEqual(state.field, ["Kuriboh"]);
  }
  assert.deepEqual(play([beast, temple], ["Kuriboh"]).field, [beast]);
  assert.deepEqual(play([beast], ["Kuriboh"], { back: [{ name: temple }] }).field, [beast]);
  assert.ok(play(["Monster Reborn"], [], { grave: [beast] }).hand.includes("Monster Reborn"));
  assert.deepEqual(play(["Monster Reborn"], [], { grave: [beast, "Gemini Elf"] }).field, ["Gemini Elf"]);
  assert.deepEqual(play([tank], [combined, "Kuriboh"], { opp: [blue] }).field, [combined, "Kuriboh", tank]);
  assert.deepEqual(play(["Summoned Skull"], [combined]).field, [combined]);
  assert.deepEqual(play(["The Fiend Megacyber"], ["Jinzo"]).field, ["Jinzo"]);
  assert.deepEqual(play(["Jinzo - Lord"], ["Jinzo"]).field, ["Jinzo - Lord"]);
  assert.deepEqual(play(["Jinzo"], ["Kuriboh"]).field, ["Jinzo"]);
  const zaborg = "Zaborg the Thunder Monarch";
  assert.deepEqual(play([zaborg], ["Kuriboh"]).field, ["Kuriboh"]);
  assert.deepEqual(play([zaborg], ["Summoned Skull"], { opp: [blue] }).field, [zaborg]);
  const stolen = play([mst, steal], [], { opp: [blue] });
  assert.deepEqual(stolen.field, [blue]);
  assert.ok(stolen.back.includes(steal) && !stolen.grave.includes(mst));
  const clear = play([mst], ["Jinzo"], { back: [{ name: "Amplifier" }], enemyBack: [{ name: "Mirror Force", faceDown: true }] });
  assert.deepEqual(clear.enemyBack, []);
  assert.deepEqual(clear.back, ["Amplifier"]);
  assert.deepEqual(clear.field, ["Jinzo"]);
  // A targeting hint can look like a cost. Always use the actual target controllers.
  const eng = new OcgDuelEngine(runtime, { humanSide: -1 });
  try {
    eng.loadPuzzleState({
      playerDeckNames: Array(10).fill("Kuriboh"), oppDeckNames: Array(10).fill("Kuriboh"),
      playerMonsters: [{ name: "Cloudian - Acid Cloud", pos: "ATK" }],
      oppMonsters: [{ name: blue, pos: "ATK" }],
    }, rCard, rList);
    const position = chooseOcgAiResponse(eng, {
      type: OcgMessageType.SELECT_POSITION, player: 0, code: rCard("Cloudian - Acid Cloud").id,
      positions: OcgPosition.FACEUP_ATTACK | OcgPosition.FACEUP_DEFENSE,
    });
    assert.equal(position.position, OcgPosition.FACEUP_ATTACK);
    eng.lastSelectMsgCode = 504;
    for (const name of [mst, "Dust Tornado", "Cosmic Cyclone", "Twin Twisters"]) {
      eng.lastActivatedCard = rCard(name);
      const prompt = {
        type: OcgMessageType.SELECT_CARD, player: 0, min: 1, max: 1, can_cancel: true,
        selects: [{ code: rCard(steal).id, location: OcgLocation.SZONE, controller: 0, sequence: 0 }],
      };
      assert.equal(chooseOcgAiResponse(eng, prompt).indicies, null, name);
      prompt.selects.push({ code: rCard("Mirror Force").id, location: OcgLocation.SZONE, controller: 1, sequence: 0 });
      assert.deepEqual(chooseOcgAiResponse(eng, prompt).indicies, [1], name);
    }
  } finally {
    eng.destroy();
  }
  console.log("[PASS] 16. Preserve live equips, summon support and valuable tribute material");
}

console.log("ALL AI TACTICS & MULTI-CHAIN TESTS PASSED!");
