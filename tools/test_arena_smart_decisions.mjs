import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

import { buildCardLookup, resolveCardByName, resolveNamesToCards } from "../public/js/data/presets.js";
import {
  loadOcgRuntime,
  OcgDuelEngine,
  OcgMessageType,
  OcgLocation,
  SelectIdleCMDAction as Idle,
} from "../public/js/engine/ocg_engine.js";
import { analyzeDeck, genericSynergyBonus } from "../public/js/engine/ai_deck_plan.js";
import { analyzeArena } from "../public/js/engine/arena_strategy.js";
import { createArenaAiConfig } from "../public/js/engine/arena_ai.js";
import { getCardRoles, inspectMonsterComboReadiness } from "../public/js/engine/ai_roles.js";
import { searchMainPhase } from "../public/js/engine/ai_search.js";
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

const findCard = (n) =>
  resolveCardByName(byName, n) ||
  runtime.toWctCard(Object.values(ocgCards.cards).find((c) => c.name === n)?.code);
const rList = (ns) => ns.map(findCard).filter(Boolean);

function attachArenaPlan(eng, side, mainNames, extraNames = []) {
  const main = rList(mainNames);
  const extra = rList(extraNames);
  const plan = analyzeDeck(main, extra);
  plan.arena = analyzeArena(plan, main, extra);
  plan.style = plan.arena.style;
  eng.aiPlans[side] = plan;
  eng.aiConfigs[side] = createArenaAiConfig(plan.style);
}

// =========================================================================
// 0. Role Tagger sanity checks for new hand-effect / battle-handtrap roles
// =========================================================================
{
  assert.equal(getCardRoles(findCard("Battle Fader")).isBattleHandtrap, true, "Battle Fader must be isBattleHandtrap");
  assert.equal(getCardRoles(findCard("Swift Scarecrow")).isBattleHandtrap, true, "Swift Scarecrow must be isBattleHandtrap");
  assert.equal(getCardRoles(findCard("Kuriboh")).isBattleHandtrap, true, "Kuriboh must be isBattleHandtrap");
  assert.equal(getCardRoles(findCard("Gorz the Emissary of Darkness")).isBattleHandtrap, true, "Gorz must be isBattleHandtrap");
  assert.equal(getCardRoles(findCard("Ash Blossom & Joyous Spring")).isHandtrap, true, "Ash must be isHandtrap");
  assert.equal(getCardRoles(findCard("King of the Swamp")).isHandOnlyEngine, true, "King of the Swamp must be isHandOnlyEngine");
  assert.equal(getCardRoles(findCard("Sangan")).isFloater, true, "Sangan must be isFloater");
  assert.equal(getCardRoles(findCard("Marshmallon")).isBattleSafe, true, "Marshmallon must be isBattleSafe");
  assert.equal(getCardRoles(findCard("Man-Eater Bug")).isFlip, true, "Man-Eater Bug must be isFlip");

  const jsync = findCard("Junk Synchron");
  assert.equal(
    inspectMonsterComboReadiness(jsync, { hand: [jsync], graveyard: [], fusionDeck: [] }, { ownCount: 0 }, false).worthHoldingForCombo,
    true,
    "Junk Synchron with empty GY must be worthHoldingForCombo",
  );
  assert.equal(
    inspectMonsterComboReadiness(jsync, { hand: [jsync], graveyard: [findCard("Sangan")], fusionDeck: [] }, { ownCount: 0 }, false).isLive,
    true,
    "Junk Synchron with monster in GY must be live",
  );
  console.log("[PASS] 0. Universal PSCT roles & combo readiness detection");
}

// =========================================================================
// 1. Scenario 1: Board Advantage Preservation & Clean Lethal Through Face-Up Board
// =========================================================================
{
  // 1a. Dominant board (BEWD 3000 + Dark Magician 2500) on empty opp board with Magician's Rod in hand:
  //     Auto Arena must preserve its core starter in hand as Wave-2 insurance & press TO_BP!
  const eng = new OcgDuelEngine(runtime, { humanSide: -1, spectateSide0: true, aiSearchMs: 95 });
  try {
    eng.loadPuzzleState({
      title: "Hold Starter On Dominant Board",
      playerLp: 8000,
      oppLp: 8000,
      playerDeckNames: ["Dark Magical Circle", "Eternal Soul", "Dark Magician", "Magician's Rod", "Illusion of Chaos", "Kuriboh"],
      oppDeckNames: Array(8).fill("Kuriboh"),
      playerHandNames: ["Magician's Rod"],
      playerMonsters: [
        { name: "Blue-Eyes White Dragon", pos: "ATK" },
        { name: "Dark Magician", pos: "ATK" },
      ],
      oppMonsters: [],
      playerBackrow: [],
      oppBackrow: [],
    }, findCard, rList);
    attachArenaPlan(eng, 0, ["Magician's Rod", "Dark Magical Circle", "Eternal Soul", "Dark Magician", "Blue-Eyes White Dragon"]);
    eng.turn = 2;
    const resp = chooseOcgAiResponse(eng, eng.pendingPrompt);
    assert.equal(
      resp?.action,
      Idle.TO_BP,
      `On dominant board (5500 ATK vs empty), Auto Arena should hold Magician's Rod and enter Battle Phase (TO_BP), got ${JSON.stringify(resp)}`,
    );
  } finally {
    eng.destroy();
  }

  // 1b. Clean lethal through face-up monster even when opponent has a harmless face-up Field Spell (Toon World / Sogen)
  const engLethal = new OcgDuelEngine(runtime, { humanSide: -1, spectateSide0: true, aiSearchMs: 95 });
  try {
    engLethal.loadPuzzleState({
      title: "Lethal Through Face-Up Monster + Passive Spell",
      playerLp: 8000,
      oppLp: 2000,
      playerDeckNames: Array(8).fill("Kuriboh"),
      oppDeckNames: Array(8).fill("Kuriboh"),
      playerHandNames: ["Monster Reborn", "Gemini Elf"],
      playerGraveNames: ["Dark Magician"],
      playerMonsters: [{ name: "Blue-Eyes White Dragon", pos: "ATK" }],
      oppMonsters: [{ name: "Sangan", pos: "ATK" }],
      playerBackrow: [],
      oppBackrow: [{ name: "Toon World", pos: "FACEUP" }],
    }, findCard, rList);
    attachArenaPlan(engLethal, 0, ["Blue-Eyes White Dragon", "Monster Reborn", "Gemini Elf", "Dark Magician"]);
    engLethal.turn = 2;
    const resp = chooseOcgAiResponse(engLethal, engLethal.pendingPrompt);
    assert.equal(
      resp?.action,
      Idle.TO_BP,
      `With 3000 ATK vs 1000 ATK and 2000 LP (harmless Toon World), AI must immediately take lethal (TO_BP), got ${JSON.stringify(resp)}`,
    );
  } finally {
    engLethal.destroy();
  }
  console.log("[PASS] 1. Board advantage preservation & lethal recognition through face-up boards");
}

// =========================================================================
// 2. Scenario 2: Post-Action Lethal Crackback ("Hay là thua luôn?") Guard
// =========================================================================
{
  // 2a. LP payment guard: at 2500 LP facing 1900 ATK attacker on empty board + harmless Toon World,
  //     refuse paying 1000 LP for Cosmic Cyclone (drops LP to 1500 <= 1900 -> fatal direct hit next turn!)
  const engLp = new OcgDuelEngine(runtime, { humanSide: -1, spectateSide0: true, aiSearchMs: 95 });
  try {
    engLp.loadPuzzleState({
      title: "Refuse Fatal LP Payment",
      playerLp: 2500,
      oppLp: 8000,
      playerDeckNames: Array(6).fill("Gemini Elf"),
      oppDeckNames: Array(6).fill("Gemini Elf"),
      playerHandNames: ["Cosmic Cyclone"],
      playerMonsters: [],
      oppMonsters: [{ name: "Luster Dragon", pos: "ATK" }],
      playerBackrow: [],
      oppBackrow: [{ name: "Toon World", pos: "FACEUP" }],
    }, findCard, rList);
    attachArenaPlan(engLp, 0, ["Cosmic Cyclone", "Gemini Elf"]);
    engLp.turn = 2;
    const p = engLp.pendingPrompt;
    const resp = chooseOcgAiResponse(engLp, p);
    assert.notEqual(
      resp?.action,
      Idle.SELECT_ACTIVATE,
      `AI at 2500 LP facing 1900 ATK Luster Dragon must NOT pay 1000 LP for Cosmic Cyclone (1500 <= 1900 lethal next turn!), got ${JSON.stringify(resp)}`,
    );
  } finally {
    engLp.destroy();
  }

  // 2b. Lookahead crackback lethal guard: at 2000 LP facing two 2200 ATK attackers with 2 DEF blockers on board,
  //     refuse consolidating both blockers into 1x 2100 ATK body (1st destroys 2100 for 100, 2nd hits directly for 2200 -> 2300 lethal!).
  const opp = {
    monsters: [
      { pos: "ATK", liveAtk: 2200, card: { name: "Opp A", atk: 2200, def: 1000, desc: "" } },
      { pos: "ATK", liveAtk: 2200, card: { name: "Opp B", atk: 2200, def: 1000, desc: "" } },
    ],
    hand: [],
    backrow: [],
  };
  const twoWalls = {
    monsters: [
      { pos: "DEF", liveAtk: 1000, liveDef: 1500, card: { name: "Wall A", atk: 1000, def: 1500, desc: "" } },
      { pos: "DEF", liveAtk: 1000, liveDef: 1500, card: { name: "Wall B", atk: 1000, def: 1500, desc: "" } },
    ],
    hand: [],
    backrow: [],
  };
  const oneConsolidation = {
    monsters: [
      { pos: "ATK", liveAtk: 2100, liveDef: 1500, card: { name: "Climb 2100", atk: 2100, def: 1500, desc: "" } },
    ],
    hand: [],
    backrow: [],
  };
  const prompt = {
    type: OcgMessageType.SELECT_IDLECMD,
    player: 0,
    to_bp: false,
    to_ep: true,
    special_summons: [{ code: 999 }],
  };
  const mockEng = {
    phase: "MAIN1",
    turn: 2,
    coreErrors: [],
    winner: null,
    pendingPrompt: prompt,
    aiSearchMs: 300,
    aiPlans: [{}],
    players: [twoWalls, opp],
    done: false,
    forkForSearch() {
      return {
        ...this,
        destroy() {},
        submitResponse() {
          this.done = true;
          this.players = [oneConsolidation, opp];
          return true;
        },
      };
    },
  };
  const evalMock = (fork) => {
    const [own] = fork.players;
    const atk = own.monsters.reduce((n, m) => n + (m.pos === "ATK" ? m.liveAtk : 0), 0);
    return {
      ownLp: 2000,
      oppLp: 8000,
      ownCount: own.monsters.length,
      oppCount: opp.monsters.length,
      ownHandCount: 0,
      oppHandCount: 0,
      ownStCount: 0,
      oppStCount: 0,
      ownDisruptionCount: 0,
      ownAtkSum: own.monsters.reduce((n, m) => n + m.liveAtk, 0),
      oppAtkSum: 4400,
      maxOwnAtk: Math.max(0, ...own.monsters.map((m) => m.liveAtk)),
      maxOppAtk: 2200,
      maxOppFaceUpAtk: 2200,
      ownAttackReadyAtk: atk,
      ownMonAtks: own.monsters.map((m, zone) => ({ ...m, atk: m.liveAtk, zone })),
    };
  };
  const held = searchMainPhase(
    mockEng,
    prompt,
    [{ response: { action: Idle.SELECT_SPECIAL_SUMMON, index: 0 } }],
    { idleActions: 0 },
    { init() {}, track() {}, next: () => [], evaluate: evalMock },
  );
  assert.equal(held, null, "Search must veto consolidating 2 blockers into 1 monster when 2nd opp attacker causes lethal crackback");
  console.log("[PASS] 2. Post-action lethal crackback & fatal LP payment guards");
}

// =========================================================================
// 3. Scenario 3: Hand-Effect & Battle-Handtrap Discipline
// =========================================================================
{
  // 3a. Battle Fader / Swift Scarecrow / Kuriboh stay in hand on empty board vs BEWD (never summoned or set!)
  for (const stopper of ["Battle Fader", "Swift Scarecrow", "Kuriboh"]) {
    const eng = new OcgDuelEngine(runtime, { humanSide: -1, spectateSide0: true, aiSearchMs: 95 });
    try {
      eng.loadPuzzleState({
        title: `Keep ${stopper} In Hand`,
        playerLp: 2000,
        oppLp: 8000,
        playerDeckNames: Array(6).fill("Gemini Elf"),
        oppDeckNames: Array(6).fill("Gemini Elf"),
        playerHandNames: [stopper],
        playerMonsters: [],
        oppMonsters: [{ name: "Blue-Eyes White Dragon", pos: "ATK" }],
        playerBackrow: [],
        oppBackrow: [],
      }, findCard, rList);
      attachArenaPlan(eng, 0, [stopper, "Gemini Elf"]);
      eng.turn = 2;
      const resp = chooseOcgAiResponse(eng, eng.pendingPrompt);
      assert.equal(
        resp?.action,
        Idle.TO_EP,
        `${stopper} must stay in hand (TO_EP) to block from hand, NOT summon/set! Got ${JSON.stringify(resp)}`,
      );
    } finally {
      eng.destroy();
    }
  }

  // 3b. Ash Blossom (1800 DEF, Lv3 Tuner) stays in hand on Turn 1 / with Extra Deck & healthy LP
  const engAsh = new OcgDuelEngine(runtime, { humanSide: -1, spectateSide0: true, aiSearchMs: 95 });
  try {
    engAsh.loadPuzzleState({
      title: "Hold Ash Blossom In Hand",
      playerLp: 8000,
      oppLp: 8000,
      playerDeckNames: Array(8).fill("Gemini Elf"),
      oppDeckNames: Array(8).fill("Gemini Elf"),
      playerFusionNames: ["Accesscode Talker", "S:P Little Knight"],
      playerHandNames: ["Ash Blossom & Joyous Spring", 'Maxx "C"'],
      playerMonsters: [{ name: "Gemini Elf", pos: "ATK" }],
      oppMonsters: [],
      playerBackrow: [],
      oppBackrow: [],
    }, findCard, rList);
    attachArenaPlan(engAsh, 0, ["Ash Blossom & Joyous Spring", 'Maxx "C"', "Gemini Elf"], ["Accesscode Talker", "S:P Little Knight"]);
    engAsh.turn = 1;
    const resp = chooseOcgAiResponse(engAsh, engAsh.pendingPrompt);
    assert.ok(
      resp?.action === Idle.TO_EP || resp?.action === Idle.TO_BP,
      `Ash Blossom & Maxx "C" must stay in hand (never summon/set) even with a monster + Extra Deck! Got ${JSON.stringify(resp)}`,
    );
  } finally {
    engAsh.destroy();
  }

  // 3c. Desperation override: at 1500 LP, empty board, 0 traps, facing 1700 ATK attacker,
  //     holding ONLY Ash Blossom (1800 DEF) -> AI SHOULD Set Ash Blossom face-down to survive lethal!
  const engDesp = new OcgDuelEngine(runtime, { humanSide: -1, spectateSide0: true, aiSearchMs: 95 });
  try {
    engDesp.loadPuzzleState({
      title: "Desperation Set Ash Blossom",
      playerLp: 1500,
      oppLp: 8000,
      playerDeckNames: Array(6).fill("Gemini Elf"),
      oppDeckNames: Array(6).fill("Gemini Elf"),
      playerHandNames: ["Ash Blossom & Joyous Spring"],
      playerMonsters: [],
      oppMonsters: [{ name: "Cyber-Tech Alligator", pos: "ATK" }], // 2500 ATK > 1500 LP lethal!
      playerBackrow: [],
      oppBackrow: [],
    }, findCard, rList);
    attachArenaPlan(engDesp, 0, ["Ash Blossom & Joyous Spring", "Gemini Elf"]);
    engDesp.turn = 2;
    const resp = chooseOcgAiResponse(engDesp, engDesp.pendingPrompt);
    assert.equal(
      resp?.action,
      Idle.SELECT_MONSTER_SET,
      `At 1500 LP facing 2500 ATK lethal with ONLY Ash Blossom and 0 protection, AI must Set Ash Blossom to survive! Got ${JSON.stringify(resp)}`,
    );
  } finally {
    engDesp.destroy();
  }
  console.log("[PASS] 3. Battle handtraps, disruption handtraps & desperation wall override");
}

// =========================================================================
// 4. Scenario 4: Hold Multi-Turn Combo Starter vs Set Expendable Floater ("chờ bài" vs "thủ thế")
// =========================================================================
{
  // 4a. Hand [Junk Synchron, Sangan], empty GY, facing 2400 ATK monster at 8000 LP ->
  //     AI must Set Sangan (expendable floater) and keep Junk Synchron in hand!
  const engFloater = new OcgDuelEngine(runtime, { humanSide: -1, spectateSide0: true, aiSearchMs: 95 });
  try {
    engFloater.loadPuzzleState({
      title: "Set Floater And Hold Combo Starter",
      playerLp: 8000,
      oppLp: 8000,
      playerDeckNames: ["Sangan", "Junk Synchron", "Doppelwarrior", "Gemini Elf", "Gemini Elf", "Gemini Elf"],
      oppDeckNames: Array(6).fill("Gemini Elf"),
      playerFusionNames: ["Junk Speeder", "Stardust Dragon"],
      playerHandNames: ["Junk Synchron", "Sangan"],
      playerMonsters: [],
      oppMonsters: [{ name: "Jinzo", pos: "ATK" }],
      playerBackrow: [],
      oppBackrow: [],
    }, findCard, rList);
    attachArenaPlan(engFloater, 0, ["Junk Synchron", "Sangan", "Doppelwarrior"], ["Junk Speeder", "Stardust Dragon"]);
    engFloater.turn = 2;
    const p = engFloater.pendingPrompt;
    const resp = chooseOcgAiResponse(engFloater, p);
    assert.equal(resp?.action, Idle.SELECT_MONSTER_SET, `Expected defensive Monster Set, got ${JSON.stringify(resp)}`);
    const setCard = runtime.toWctCard(p.monster_sets[resp.index].code);
    assert.equal(setCard?.name, "Sangan", `Expected AI to Set Sangan and keep Junk Synchron in hand, got ${setCard?.name}`);
  } finally {
    engFloater.destroy();
  }

  // 4b. Hand ONLY [Junk Synchron] (500 DEF), empty GY, facing 1900 ATK Luster Dragon:
  //     - At 8000 LP (healthy): HOLD Junk Synchron in hand (TO_EP) for next turn's combo!
  //     - At 1800 LP (lethal threat!): SET Junk Synchron face-down to survive!
  for (const [lp, expectedAction, label] of [
    [8000, Idle.TO_EP, "hold unready Junk Synchron in hand at healthy 8000 LP"],
    [1800, Idle.SELECT_MONSTER_SET, "emergency Set Junk Synchron at 1800 LP vs 1900 ATK lethal"],
  ]) {
    const engHold = new OcgDuelEngine(runtime, { humanSide: -1, spectateSide0: true, aiSearchMs: 95 });
    try {
      engHold.loadPuzzleState({
        title: `Junk Synchron LP=${lp}`,
        playerLp: lp,
        oppLp: 8000,
        playerDeckNames: ["Junk Synchron", "Doppelwarrior", "Sangan", "Gemini Elf", "Gemini Elf", "Gemini Elf"],
        oppDeckNames: Array(6).fill("Gemini Elf"),
        playerFusionNames: ["Junk Speeder", "Stardust Dragon"],
        playerHandNames: ["Junk Synchron"],
        playerMonsters: [],
        oppMonsters: [{ name: "Luster Dragon", pos: "ATK" }],
        playerBackrow: [],
        oppBackrow: [],
      }, findCard, rList);
      attachArenaPlan(engHold, 0, ["Junk Synchron", "Doppelwarrior", "Sangan"], ["Junk Speeder", "Stardust Dragon"]);
      engHold.turn = 2;
      const resp = chooseOcgAiResponse(engHold, engHold.pendingPrompt);
      assert.equal(resp?.action, expectedAction, `Expected to ${label}, got ${JSON.stringify(resp)}`);
    } finally {
      engHold.destroy();
    }
  }
  console.log("[PASS] 4. Multi-turn combo hold vs expendable floater set & lethal emergency block");
}

// =========================================================================
// 5. Scenario 5: Arbitrary Imported Custom Deck (Generic Synergy + Live Comeback vs Advantage Hold)
// =========================================================================
{
  // 5a. Generic Ritual & Synchro synergy on unlisted custom deck
  const customMain = rList([
    "Manju of the Ten Thousand Hands",
    "Demise, King of Armageddon",
    "End of the World",
    "Junk Synchron",
    "Sangan",
    "Luster Dragon",
    "Gemini Elf",
  ]);
  const customExtra = rList(["Stardust Dragon", "Black Rose Dragon"]);
  const customPlan = analyzeDeck(customMain, customExtra);
  assert.equal(customPlan.extraProfile.hasRitual, true, "Generic Ritual detection");
  assert.equal(customPlan.extraProfile.hasSynchro, true, "Generic Synchro detection");
  assert.ok(customPlan.extraProfile.synchroLevels.has(8), "Synchro Lv8 detected");
  const ritualSearchBonus = genericSynergyBonus(
    customPlan,
    findCard("End of the World"),
    "search",
    {},
    { hand: [findCard("Demise, King of Armageddon")] },
  );
  assert.ok(ritualSearchBonus >= 200, `Expected generic Ritual Spell search pairing bonus >= 200, got ${ritualSearchBonus}`);

  // 5b. Live comeback combo on custom Synchro deck: Junk Synchron + Lv2 GY target (Doppelwarrior)
  //     vs 2100 ATK Cyber Dragon -> AI commits to Normal Summon Junk Synchron (live GY combo -> Junk Warrior 2300+ Synchro climb!)
  const engComeback = new OcgDuelEngine(runtime, { humanSide: -1, spectateSide0: true, aiSearchMs: 95 });
  try {
    engComeback.loadPuzzleState({
      title: "Custom Deck Live Comeback Combo",
      playerLp: 5000,
      oppLp: 8000,
      playerDeckNames: Array(8).fill("Gemini Elf"),
      oppDeckNames: Array(8).fill("Gemini Elf"),
      playerFusionNames: ["Junk Warrior", "Stardust Dragon"],
      playerHandNames: ["Junk Synchron"],
      playerGraveNames: ["Doppelwarrior"],
      playerMonsters: [],
      oppMonsters: [{ name: "Cyber Dragon", pos: "ATK" }],
      playerBackrow: [],
      oppBackrow: [],
    }, findCard, rList);
    attachArenaPlan(
      engComeback,
      0,
      ["Junk Synchron", "Doppelwarrior", "Gemini Elf"],
      ["Junk Warrior", "Stardust Dragon"],
    );
    engComeback.turn = 2;
    const resp = chooseOcgAiResponse(engComeback, engComeback.pendingPrompt);
    assert.equal(
      resp?.action,
      Idle.SELECT_SUMMON,
      `With live GY target (Doppelwarrior) for Junk Synchron comeback vs Cyber Dragon, Auto Arena should execute the combo (SELECT_SUMMON), got ${JSON.stringify(resp)}`,
    );
  } finally {
    engComeback.destroy();
  }
  console.log("[PASS] 5. Arbitrary imported deck generic synergy & live comeback execution");
}

console.log("ALL AUTO ARENA SMART DECISION TESTS PASSED!");
