import assert from "node:assert/strict";
import { OcgMessageType as Msg, SelectIdleCMDAction as Idle } from "../public/js/engine/ocg_engine.js";
import { searchMainPhase } from "../public/js/engine/ai_search.js";

const unit = (atk, extra = {}) => ({ pos: "ATK", liveAtk: atk, card: { name: "Body " + atk, atk }, ...extra });
const player = (monsters = [], hand = []) => ({ monsters, hand, backrow: [] });
const move = index => ({ response: { action: Idle.SELECT_SPECIAL_SUMMON, index } });
function decide(start, branches, enemy = player(), lp = 8000, battle = true) {
  const prompt = { type: Msg.SELECT_IDLECMD, player: 0, to_bp: battle, to_ep: true,
    special_summons: [{ code: 1 }, { code: 2 }] };
  const engine = {
    phase: "MAIN1", coreErrors: [], winner: null, pendingPrompt: prompt,
    aiSearchMs: 500, aiPlans: [{}], players: [start, enemy], state: "",
    forkForSearch() {
      return {
        ...this, destroy() {},
        submitResponse({ index }) {
          this.state += index;
          this.players = [branches[this.state], enemy];
          return true;
        },
      };
    },
  };
  const next = fork => [0, 1].filter(i => branches[fork.state + i]).map(move);
  const result = searchMainPhase(engine, prompt, next(engine), { idleActions: 0 }, {
    init() {}, track() {}, next,
    evaluate(fork) {
      const [own] = fork.players;
      const atk = own.monsters.reduce((n, m) => n + m.liveAtk, 0);
      return { ownLp: 8000, oppLp: lp, ownCount: own.monsters.length, oppCount: enemy.monsters.length,
        ownHandCount: own.hand.length, oppHandCount: enemy.hand.length, ownStCount: 0, oppStCount: 0,
        ownDisruptionCount: 0, ownAtkSum: atk, oppAtkSum: 0, ownAttackReadyAtk: atk,
        ownMonAtks: own.monsters.map((m, zone) => ({ ...m, atk: m.liveAtk, zone })),
      };
    },
  });
  assert.equal(engine.aiSearchStats.errors, 0, engine.aiSearchStats.lastError);
  return result?.response.index ?? null;
}

const wide = player([unit(2500), unit(2000)]);
assert.equal(decide(wide, { 0: player([unit(3000)]) }), null, "keep existing 4500 pressure");
const xyz = n => unit(2100, { card: { name: "Xyz counter", desc: "When a card is activated: You can detach 1 material; negate the activation." },
  overlayCards: Array(n).fill({}) });
assert.equal(decide(player(), { 0: player([xyz(0)]), 1: player([xyz(1)]) }), 1, "prefer live interaction");
const locked = unit(4500, { card: { name: "Locked", desc: "This card cannot attack directly." } });
assert.equal(decide(player(), { 0: player([locked]), 1: player([unit(2300)]) }, player(), 2200), 1);
const wall = unit(400, { pos: "DEF", liveDef: 1100 });
const fork = { 0: player([unit(4200)]), 1: player([unit(1300), unit(2100)]) };
assert.equal(decide(player(), fork, player([wall]), 2000), 1, "clear DEF then hit directly");
const hidden = player([{ faceDown: true, get card() { throw Error("hidden identity"); } }]);
Object.defineProperty(hidden.hand, "0", { get() { throw Error("opposing hand"); } });
assert.equal(decide(player(), fork, hidden, 2000), 0, "no assumed lethal through a set card");
assert.equal(decide(player(), {
  0: player([unit(2000)]), 1: player([unit(500)]),
  10: player([unit(1000)]), 11: player(), 110: player([unit(3300)]),
}), 1, "second choice on action two pays off on action three");
console.log("PASS Hold resources, live interaction, attack restrictions, visible defense, hidden cards and alternate combo payoff");
