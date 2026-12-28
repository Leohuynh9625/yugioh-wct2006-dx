import assert from "node:assert/strict";
import * as THREE from "../public/js/vendor/three.module.min.js";
import { ThreeArena, computeZoneCoords } from "../public/js/ui/three_arena.js";
import { OcgDuelEngine, OcgLocation as L, OcgPosition as P, OcgMessageType } from "../public/js/engine/ocg_engine.js";
import { describeTransfer, flyTransfer } from "../public/js/ui/card_transfer.js";

const card = { id: 1234, name: "PRIVATE_CARD" };
const arena = Object.create(ThreeArena.prototype);
const loads = [], events = [], logs = [];
Object.assign(arena, {
  scene: new THREE.Scene(), cardBackTex: new THREE.Texture(), fxObjects: [],
  zoneMap: new Map(), deckMeshes: new Map(), cardMeshes: new Map(),
  screenToBoardWorld: () => new THREE.Vector3(0,1,7),
  _loadTexture: url => { loads.push(url); return new THREE.Texture(); },
});
for (const info of computeZoneCoords()) {
  const { side, row, zone, x, z } = info;
  arena.zoneMap.set([side,row,zone].join("-"), { info, group: { position: new THREE.Vector3(x,0,z) } });
}
const root = { querySelector: () => ({
  querySelectorAll: () => [], getBoundingClientRect: () => ({ left: 50, top: 50, width: 100, height: 120 }),
}) };
const engine = Object.create(OcgDuelEngine.prototype);
Object.assign(engine, {
  runtime: { toWctCard: () => card }, _uidByLocKey: new Map(), playerName: () => "CPU",
  log: line => logs.push(line), emit: (type,data) => events.push({ type, ...data }),
});
function move(from,to,reason,expected,position=P.FACEUP_ATTACK) {
  events.length = logs.length = loads.length = 0;
  engine._handleMessage({
    type: OcgMessageType.MOVE, card: card.id, reason,
    from: { location: from, controller: 1, sequence: 0, position: P.FACEDOWN_DEFENSE },
    to: { location: to, controller: 1, sequence: 0, position },
  });
  assert.deepEqual(events.map(e => e.type), [expected]);
  if (!["cardTransfer","discard"].includes(expected)) return;
  const transfer = describeTransfer(events[0]);
  flyTransfer(arena,root,transfer,460);
  const fx = arena.fxObjects.pop();
  assert.equal(fx.type,"cardTransfer");
  fx.update(.5);
  assert.ok(fx.mesh.position.y > 1.5);
  fx.update(1);
  const target = transfer.to;
  if (target.row !== "hand") {
    const dest = arena.zoneMap.get([1,target.row,target.zone].join("-")).group.position;
    assert.ok(Math.abs(fx.mesh.position.x - dest.x) < .001);
    assert.ok(Math.abs(fx.mesh.position.z - dest.z) < .001);
  }
  return transfer;
}
assert.equal(move(L.HAND,L.GRAVE,0x4000,"discard").tag,"DISCARDED");
assert.equal(move(L.HAND,L.GRAVE,0,"cardTransfer").tag,"SENT TO GY");
assert.equal(move(L.DECK,L.GRAVE,0,"cardTransfer").card,card);
assert.equal(move(L.DECK,L.REMOVED,0,"cardTransfer",P.FACEDOWN_DEFENSE).card,null);
assert.equal(loads.length,0);
assert.equal(move(L.HAND,L.DECK,0,"cardTransfer").card,null);
assert.equal(loads.length,0);
move(L.DECK,L.HAND,0,"deckSearch");
assert.ok(!logs.join("").includes(card.name));
move(L.MZONE,L.GRAVE,1,"destroy");
move(L.MZONE,L.GRAVE,2,"tribute");
move(L.SZONE,L.REMOVED,0,"banish");
move(L.SZONE,L.GRAVE,0,"cardTransfer");
move(L.GRAVE,L.HAND,0,"cardTransfer");
move(L.EXTRA,L.GRAVE,0,"cardTransfer");
console.log("PASS card transfers: 3D trajectory, privacy and exclusive MOVE events");
