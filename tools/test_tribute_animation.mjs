import assert from "node:assert/strict";
import { ThreeArena, computeZoneCoords, summonForce } from "../public/js/ui/three_arena.js";
import { Scene, Vector3, Texture, PerspectiveCamera } from "../public/js/vendor/three.module.min.js";

const small = summonForce({ level: 4, atk: 1500 }, false);
const medium = summonForce({ level: 6, atk: 2400 }, true, 1);
const heavy = summonForce({ level: 8, atk: 3000 }, true, 2);
assert.equal(small, 0);
assert(medium > small && medium < heavy && heavy < 1);
assert.equal(summonForce({ level: 12, atk: 5000 }, true, 3), 1);
for (const side of [0, 1]) for (const mul of [0.65, 1, 1.35]) for (const set of [false, true]) {
  const a = Object.assign(Object.create(ThreeArena.prototype), {
    camera: new PerspectiveCamera(40, 1.6, 0.1, 100), scene: new Scene(),
    cardMeshes: new Map(), fxObjects: [], cardBackTex: new Texture(),
    zoneMap: new Map(computeZoneCoords().map(info => [
      `${info.side}-${info.row}-${info.zone}`, { info, group: { position: new Vector3(info.x, 0, info.z) } },
    ])),
  });
  const sources = [{owner: side, zone: 0}, {owner: 1 - side, zone: 3}];
  for (const {owner, zone} of sources) {
    const key = `${owner}-monsters-${zone}`;
    const mesh = a._makeCardMesh(0);
    mesh.position.copy(a.zoneMap.get(key).group.position);
    a.scene.add(mesh);
    a.cardMeshes.set(key, { mesh });
  }
  const gather = Math.round(760 * mul), fall = Math.round(310 * mul);
  a.triggerTributeSummon(sources, side, 0, 0, gather);
  assert.equal(a.cardMeshes.size, 0);
  const key = side + "-monsters-0";
  const entry = { mesh: a._makeCardMesh(0), targetPos: a.zoneMap.get(key).group.position.clone().setY(0.035),
    baseScale: 1, targetRotY: side * Math.PI, targetRotZ: set ? Math.PI : 0 };
  a.cardMeshes.set(key, entry);
  let hits = 0;
  a.scheduleSummonDrop(side, 0, gather, fall, set ? 0 : heavy, () => hits++, true);
  a._animateSummonDrop(entry, gather - 1);
  assert.equal(entry.mesh.visible, false);
  for (const fx of a.fxObjects) {
    a._poseOffering(fx, 0.5);
    assert(fx.mesh.position.y > 0);
    a._poseOffering(fx, 1);
    assert(fx.mesh.position.distanceTo(entry.drop.origin) < 1e-6);
  }
  a._animateSummonDrop(entry, gather + fall - 1);
  assert.equal(hits, 0);
  assert(!a.summonQuake);
  a._animateSummonDrop(entry, gather + fall);
  assert.equal(hits, 1);
  assert.equal(entry.drop, null);
  assert.equal(entry.mesh.rotation.z, set ? Math.PI : 0);
  assert.equal(Boolean(a.summonQuake), !set);
  if (!set) {
    const t = gather + fall;
    a._applySummonQuake(t);
    assert(a.camera.position.y < 0);
    a._applySummonQuake(t + 501);
    assert.equal(a.summonQuake, null);
  }
}
console.log("PASS: 12 summon sequences, force scaling, source transfer, impact and face-down privacy");
