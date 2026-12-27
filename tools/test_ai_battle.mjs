import assert from "node:assert/strict";
import { OcgMessageType as Msg, OcgLocation as Loc, SelectBattleCMDAction as Battle, SelectIdleCMDAction as Idle } from "../public/js/engine/ocg_engine.js";
import { chooseOcgAiResponse as choose } from "../public/js/engine/ocg_ai.js";

function monster(atk, props = {}) {
  return { pos: "ATK", card: { name: "Fighter " + atk, atk, def: 0, ...props } };
}
function duel(own, opp) {
  const cards = new Map();
  const players = [own, opp].map((monsters, side) => {
    monsters.forEach((m, zone) => {
      m.card.id = 100 + side * 10 + zone;
      cards.set(m.card.id, m.card);
    });
    return { monsters, lp: 8000, backrow: [], hand: [] };
  });
  const engine = {
    players, turn: 2, turnPlayer: 0, phase: "BATTLE", activeAttack: null,
    runtime: { toWctCard: code => cards.get(code) },
    getStat(side, zone, stat) {
      const m = players[side].monsters[zone];
      assert.ok(!m.faceDown, "AI must not inspect a set defender");
      return m[stat] ?? m.card[stat];
    },
  };
  const choices = side => players[side].monsters.map((m, sequence) => ({
    sequence, code: m.card.id, controller: side, location: Loc.MZONE,
    position: m.faceDown ? 8 : m.pos === "DEF" ? 4 : 1,
  }));
  return {
    engine,
    attack: (forced = false) => choose(engine, { player: 0, type: Msg.SELECT_BATTLECMD,
      chains: [], attacks: choices(0), to_m2: !forced, to_ep: !forced }),
    target(indices = opp.map((_, i) => i)) {
      engine.lastSelectMsgCode = 549;
      return choose(engine, { player: 0, type: Msg.SELECT_CARD, min: 1, max: 1,
        can_cancel: true, selects: indices.map(i => choices(1)[i]) }).indicies;
    },
  };
}

assert.equal(duel([monster(1800), monster(1200)], [monster(1800)]).attack().action, Battle.TO_M2);
assert.equal(duel([monster(1800), monster(2300)], [monster(1800)]).attack().index, 1);
const boosted = duel([monster(1900), monster(3500)], [
  { ...monster(1700), atk: 2800 }, { ...monster(300), atk: 1500 },
]);
// Force the smaller monster to declare first, then the larger can join a replay.
boosted.engine.players[0].monsters[1].atk = 0;
assert.equal(boosted.attack().index, 0);
assert.deepEqual(boosted.target(), [1]);
boosted.engine.players[0].monsters[1].atk = 3500;
boosted.engine.players[1].monsters[1].atk = 2400;
assert.equal(choose(boosted.engine, { type: Msg.SELECT_YESNO, player: 0, description: 30n }).yes, false);
const defense = duel([monster(1900)], [
  { ...monster(100, { def: 1800 }), pos: "DEF", def: 2200 },
  { ...monster(2000, { def: 2000 }), pos: "DEF", def: 1200 },
]);
assert.equal(defense.attack().action, Battle.SELECT_BATTLE);
assert.deepEqual(defense.target(), [1]);
const lethal = duel([monster(2000)], [monster(1900), monster(500)]);
lethal.engine.players[1].lp = 1500;
lethal.attack();
assert.deepEqual(lethal.target(), [1]);
assert.equal(duel([monster(1800)], [{ ...monster(3000), faceDown: true }]).attack().action, Battle.SELECT_BATTLE);
const wall = { ...monster(0, { desc: "Cannot be destroyed by battle." }), pos: "DEF" };
const restricted = duel([monster(1900)], [wall, monster(100)]);
restricted.attack();
assert.equal(restricted.target([0]), null);
assert.equal(restricted.attack().action, Battle.TO_M2);
assert.equal(restricted.attack(true).action, Battle.SELECT_BATTLE);
assert.deepEqual(restricted.target([0]), [0], "Forced attacks must not enter a cancel loop");
assert.equal(duel([monster(0, { name: "Michion, the Timelord", desc: "If this card battled, halve LP." })],
  [monster(2400)]).attack().action, Battle.SELECT_BATTLE);
const yubel = duel([monster(0, { name: "Yubel", desc: "Cannot be destroyed by battle." })], [monster(3000)]);
assert.equal(yubel.attack().action, Battle.TO_M2);
yubel.engine.players[0].backrow.push({ card: { name: "Nightmare Pain" } });
assert.equal(yubel.attack().action, Battle.SELECT_BATTLE);
console.log("PASS Battle decisions, live stats, forced attacks, replay, lethal and deck-specific exceptions");

// A 2200 attacker must take the DEF wall, leaving 3000 to deal 1100.
// The old local scoring sent 2200 into the 1900 attacker for just 300.
function splitBattle(lp) {
  const match = duel([monster(2200), monster(3000)], [
    monster(1900), { ...monster(800, { def: 1600 }), pos: "DEF" },
  ]);
  match.engine.players[1].lp = lp;
  return match;
}
for (const lp of [1100, 8000]) {
  const match = splitBattle(lp);
  const first = match.attack();
  assert.equal(first.action, Battle.SELECT_BATTLE);
  assert.deepEqual(match.target(), [1 - first.index], "reserve high ATK for battle damage");
}
const finish = splitBattle(1100);
finish.engine.phase = "MAIN1";
assert.equal(choose(finish.engine, {
  type: Msg.SELECT_IDLECMD, player: 0, to_bp: true, to_ep: true,
  summons: [{ code: 100, location: Loc.HAND }], monster_sets: [], special_summons: [],
  activates: [], repositions: [], spell_sets: [],
}).action, Idle.TO_BP, "take lethal through blockers before spending another card");

const blocked = duel([monster(2100), monster(3100)], [
  monster(1900), { ...monster(400, { def: 2300 }), pos: "DEF" },
]);
const opener = blocked.attack();
assert.deepEqual(blocked.target(), [opener.index], "use the only attacker that beats 2300 DEF on the wall");
const changed = splitBattle(1100);
const initial = changed.attack();
const predicted = 1 - initial.index;
changed.engine.players[1].monsters[predicted].atk = 4100;
changed.engine.players[1].monsters[predicted].def = 4100;
assert.deepEqual(changed.target(), [initial.index], "discard stale target after a stat change");
console.log("PASS attack assignment, lethal through blockers, live target changes");

function galaxyChoice(power) {
  const { engine } = duel([monster(2000), monster(2000)], power ? [monster(power)] : []);
  engine.phase = "MAIN1";
  const lookup = engine.runtime.toWctCard;
  engine.runtime.toWctCard = code => code === 500 ? { id: 500, name: "Galaxy-Eyes Photon Dragon", atk: 3000 } : lookup(code);
  return choose(engine, { type: Msg.SELECT_IDLECMD, player: 0, to_bp: true, to_ep: true,
    summons: [], monster_sets: [], special_summons: [{ code: 500, location: Loc.HAND }],
    activates: [], repositions: [], spell_sets: [], pos_changes: [],
  }).action;
}
assert.equal(galaxyChoice(0), Idle.TO_BP, "keep both 2000 attackers on an open board");
assert.equal(galaxyChoice(2500), Idle.SELECT_SPECIAL_SUMMON, "upgrade to beat a real blocker");
