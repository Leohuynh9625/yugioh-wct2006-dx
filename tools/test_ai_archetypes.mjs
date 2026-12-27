import fs from "node:fs";
import assert from "node:assert/strict";
import { campaignExpansion } from "../public/js/data/campaign_expansion.js";
import { buildCardLookup, resolveNamesToCards } from "../public/js/data/presets.js";
import { OcgMessageType as Msg, OcgLocation as Loc, SelectIdleCMDAction as Idle } from "../public/js/engine/ocg_engine.js";
import { resolveBossAiConfig } from "../public/js/engine/boss_profiles.js";
import { analyzeDeck } from "../public/js/engine/ai_deck_plan.js";
import { identifyStrategy, routeValue } from "../public/js/engine/ai_archetypes.js";
import { chooseOcgAiResponse } from "../public/js/engine/ocg_ai.js";
import { searchMainPhase } from "../public/js/engine/ai_search.js";

const { byName, byId } = buildCardLookup(JSON.parse(fs.readFileSync(new URL("../data/all_cards.json", import.meta.url))));
const card = name => byName.get(name.toLowerCase());
const plans = new Map();
for (const spec of campaignExpansion) {
  const plan = analyzeDeck(resolveNamesToCards(byName, spec.mainNames), resolveNamesToCards(byName, spec.fusionNames));
  const { bossId } = resolveBossAiConfig(spec);
  plan.tactics = identifyStrategy(plan.roles, bossId);
  assert.ok(plan.tactics?.specific, spec.id);
  assert.equal(identifyStrategy(plan.roles)?.specific, false);
  plans.set(plan.tactics.id, plan);
}
assert.equal(plans.size, 58);
assert.equal(identifyStrategy(new Set(["Infernity Archfiend"]), "cpu_t5_kalin_kessler"), null);
console.log("PASS 58 real boss decks, anonymous deck recognition and missing pieces");

const side = () => ({ monsters: [], backrow: [], hand: [], graveyard: [], fusionDeck: [], deck: [], lp: 8000 });
function fixture(id) {
  return {
    phase: "MAIN1", turn: 3, turnPlayer: 0, aiSearchMs: 0, players: [side(), side()], aiPlans: [plans.get(id)],
    runtime: { toWctCard: code => byId.get(code) },
    getStat(player, zone, stat) { return this.players[player].monsters[zone]?.card[stat]; },
    isMonsterCard: c => !["spell", "trap"].includes(c.frameType),
  };
}
const item = (name, location = Loc.HAND) => ({ code: card(name).id, location, controller: 0, sequence: 0 });
const idle = {
  type: Msg.SELECT_IDLECMD, player: 0, to_ep: true, summons: [], monster_sets: [], spell_sets: [],
  special_summons: [], pos_changes: [], activates: [],
};
{
  const e = fixture("solomon_muto");
  const arm = item("Left Arm of the Forbidden One");
  e.players[0].hand = [byId.get(arm.code)];
  assert.equal(chooseOcgAiResponse(e, { ...idle, summons: [arm], monster_sets: [arm] }).action, Idle.TO_EP);
  e.lastSelectMsgCode = 506;
  const selects = ["Battle Fader", "Right Arm of the Forbidden One"].map(n => item(n, Loc.DECK));
  assert.deepEqual(chooseOcgAiResponse(e, { type: Msg.SELECT_CARD, player: 0, selects }).indicies, [1]);
}
{
  const e = fixture("chazz_princeton");
  const own = e.players[0];
  own.deck = ["Ojama Yellow", "Ojama Black", "Ojama Green"].map(card);
  own.hand = ["Polymerization", "Ojamagic"].map(card);
  e.lastSelectMsgCode = 501;
  const selects = own.hand.map(c => item(c.name));
  assert.deepEqual(chooseOcgAiResponse(e, { type: Msg.SELECT_CARD, player: 0, selects }).indicies, [1]);
  own.deck.pop();
  assert.equal(routeValue(e.aiPlans[0], own.hand[1], "cost", own), 0);
}
{
  const e = fixture("alexis_rhodes");
  e.players[0].hand = [card("Cyber Angel Benten")];
  const bonus = c => routeValue(e.aiPlans[0], card(c), "search", e.players[0]);
  assert.ok(bonus("Machine Angel Ritual") > bonus("Cyber Angel Benten"));
}
console.log("PASS Exodia protection and search, live Ojama discard, Ritual pairing");
{
  const e = fixture("akiza_izinski");
  const rose = card("Black Rose Dragon");
  e.players[0].monsters = [{ card: rose, pos: "ATK" }];
  const prompt = { type: Msg.SELECT_EFFECTYN, player: 0, code: rose.id, location: Loc.MZONE };
  assert.equal(chooseOcgAiResponse(e, prompt).yes, false);
  e.players[1].monsters = [{ faceDown: true, get card() { throw Error("read hidden identity"); } }];
  e.players[1].backrow = [{ faceDown: true }];
  assert.equal(chooseOcgAiResponse(e, prompt).yes, true);
}
{
  const e = fixture("crow_hogan");
  e.players[0].hand = ["Allure of Darkness", "Black Whirlwind", "Monster Reborn"].map(card);
  assert.equal(chooseOcgAiResponse(e, { ...idle, activates: [item("Allure of Darkness")] }).action, Idle.TO_EP);
}
{
  const e = fixture("kalin_kessler");
  e.players[0].hand = [card("Monster Reborn")];
  assert.equal(chooseOcgAiResponse(e, { ...idle, spell_sets: [item("Monster Reborn")] }).action, Idle.SELECT_SPELL_SET);
}
console.log("PASS avoid empty wipes and dead draws, protect hidden cards, empty Infernity hand");

// Only one legal combo. Its first step loses two cards. Allow a real follow-up
// to recover that investment before choosing whether to keep the board.
function tryLine(payoff) {
  const response = { action: Idle.SELECT_ACTIVATE, index: 0 };
  const prompt = { ...idle, activates: [item("Monster Reborn")] };
  const engine = {
    phase: "MAIN1", pendingPrompt: prompt, winner: null, aiPlans: [plans.get("shark")], coreErrors: [],
    aiSearchMs: 200, depth: 0,
    forkForSearch() {
      return {
        ...this,
        submitResponse() {
          this.depth++;
          return !(payoff === "truncated" && this.depth === 2);
        },
        destroy() {},
      };
    },
  };
  const result = searchMainPhase(engine, prompt, [{ response }], { idleActions: 0 }, {
    init() {}, track() {}, next: fork => fork.depth === 1 ? [{ response }] : [],
    evaluate: f => ({
      ownLp: 8000, oppLp: 8000, ownCount: 1, oppCount: 0, oppAtkSum: 0,
      ownAtkSum: f.depth === 2 && payoff ? 4000 : 1000, ownHandCount: f.depth ? 0 : 2,
      oppHandCount: 0, ownStCount: 0, oppStCount: 0, ownDisruptionCount: 0,
    }),
  });
  assert.equal(engine.aiSearchStats.errors, 0);
  return result;
}
assert.equal(tryLine(false), null);
assert.equal(tryLine(true).response.action, Idle.SELECT_ACTIVATE);
assert.equal(tryLine("truncated").response.action, Idle.SELECT_ACTIVATE);
console.log("PASS decline a losing combo and accept one with a payoff");
