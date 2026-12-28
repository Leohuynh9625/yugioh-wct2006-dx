import assert from "node:assert/strict";
import { OcgDuelEngine, OcgMessageType as M, OcgPosition as P, OcgLocation as L } from "../public/js/engine/ocg_engine.js";

for (const side of [0, 1]) {
  for (const mode of ["direct", "heavy", "monster", "blocked", "reflected", "lethal", "cost"]) {
    const events = [];
    const engine = Object.assign(Object.create(OcgDuelEngine.prototype), {
      players: [{ lp: 8000 }, { lp: 8000 }],
      _pendingAttackState: { defenderOwner: side, defenderZone: mode === "monster" ? 0 : null },
      log() {}, playerName: String, _battleGuard() {},
      emit: (type, data) => events.push({ type, ...data }),
    });
    const send = (type, data = {}) => engine._handleMessage({ type, ...data });
    const card = { controller: 1 - side, position: P.FACEUP_ATTACK, attack: 2000 };
    const target = mode === "monster" ? { ...card, location: L.MZONE, controller: side, attack: 500, destroyed: true } : null;
    send(M.BATTLE, { card, target });
    if (mode === "blocked") send(M.DAMAGE_STEP_END);
    send(mode === "cost" ? M.PAY_LPCOST : M.DAMAGE, {
      player: mode === "reflected" ? 1 - side : side,
      amount: mode === "lethal" ? 8000 : mode === "heavy" ? 2500 : 500,
    });
    const damage = events.find(e => e.type === "damage");
    assert.equal(Boolean(damage.isDirectHit), ["direct", "heavy", "lethal"].includes(mode), mode);
    assert.equal(events.some(e => e.type === "finalBlowImpact"), mode === "lethal");
    send(M.DAMAGE_STEP_END);
    send(M.DAMAGE, { player: side, amount: 100 });
    assert.equal(events.at(-1).isDirectHit, false);
  }
}
console.log("PASS: direct damage routing on both sides");
