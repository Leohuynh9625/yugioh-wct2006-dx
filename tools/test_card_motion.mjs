import assert from "node:assert/strict";
import * as THREE from "../public/js/vendor/three.module.min.js";
import { ThreeArena, computeZoneCoords } from "../public/js/ui/three_arena.js";
import { DuelEffects } from "../public/js/ui/duel_effects.js";

// Exercise real Three.js meshes and transforms without a WebGL context.
const arena = Object.create(ThreeArena.prototype);
Object.assign(arena, {
  scene: new THREE.Scene(), cardBackTex: new THREE.Texture(), fxObjects: [],
  zoneMap: new Map(), cardMeshes: new Map(), recentFlipUntil: new Map(),
  recentDestroyUntil: new Map(), pendingControlSlides: new Map(), pendingDeckSpawns: new Set(),
  pendingSummonKinds: new Map(), pendingBossSlams: new Map(), _loadTexture: () => new THREE.Texture(),
});
for (const info of computeZoneCoords()) {
  const { side, row, zone, x, z } = info;
  arena.zoneMap.set(`${side}-${row}-${zone}`, { info, group: { position: new THREE.Vector3(x, 0, z) } });
}
const cards = () => arena.scene.children.filter(m => m.userData.frontMat);
const card = { id: 41418852, frameType: "spell" };
const slot = { uid: "field1", card, faceDown: false, pos: "ATK" };
const fx = arena.duelEffects = new DuelEffects(arena);
const activateField = () => fx.activate({owner:0,card,source:{owner:0,row:"field",zone:"FIELD"}}, "spell", 400);
activateField();
const field = arena.cardMeshes.get("0-field-FIELD");
const mesh = field.mesh;
arena.syncSingleSlot(0, "field", "FIELD", slot);
assert.equal(field.uid, slot.uid);
fx.tick(performance.now()+401);
for (let i = 0; i < 2; i++) {
  activateField();
  const start = [...fx.jobs][0].start;
  for (const ms of [0, 80, 200, 340, 401]) {
    fx.tick(start + ms);
    assert.equal(cards().length, 1);
    assert.equal(cards()[0], mesh);
    if (ms === 200) assert.ok(mesh.position.y > field.targetPos.y + .8);
  }
  assert.ok(mesh.position.equals(field.targetPos));
  assert.equal(mesh.rotation.x, 0);
  assert.equal(mesh.scale.x, 1);
}
arena.triggerCardDestruction3D(0, "field", "FIELD", card);
assert.equal(arena.cardMeshes.size, 0);
assert.ok([...fx.jobs][0].objects.includes(mesh));
arena.camera = new THREE.PerspectiveCamera();
fx.tick(performance.now()+1000);
fx.tick(performance.now()+2000);
assert.equal(mesh.parent,null);

arena.syncSingleSlot(1, "backrow", 0, { ...slot, uid: "set", faceDown: true });
const set = arena.cardMeshes.get("1-backrow-0");
arena.triggerFlipReveal3D(1, "backrow", 0, card);
arena._animateCardLift(set, set.lift.start + 700);
assert.equal(set.mesh.rotation.z, Math.PI);
assert.equal(set.mesh.userData.frontMat.map, arena.cardBackTex);
fx.activate({owner:1,card,fromSet:true,source:{owner:1,row:"backrow",zone:0}}, "trap", 820);
arena.syncSingleSlot(1, "backrow", 0, { ...slot, uid: "set" });
fx.tick(performance.now()+830);
assert.equal(set.mesh.rotation.z, 0);
assert.equal(cards().length, 1);
assert.equal(cards()[0], set.mesh);
arena.triggerCardDestruction3D(1, "backrow", 0, card, true);
assert.ok([...fx.jobs][0].objects.includes(set.mesh));
assert.equal(cards().length, 1);
fx.tick(performance.now()+2000);
assert.equal(set.mesh.parent,null);
console.log("PASS: single mesh across activation, repeated lift, reveal, destroy and banish");

// Summon handoff: no board copy during cut-in or exit, even with Xyz materials.
arena.camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 100);
arena.camera.position.set(-0.35, 19, 15.8);
arena.camera.lookAt(-0.35, 0, 0.35);
for (const side of [0, 1]) {
  arena.triggerSummonEffect(side, "monsters", 2, 0xfacc15, true, "XYZ", false, 1.75, true);
  arena.syncSingleSlot(side, "monsters", 2, {
    uid: "xyz" + side, card: { id: 15232745 }, faceDown: false, pos: "DEF", overlayCards: [{}, {}],
  });
  const entry = arena.cardMeshes.get(side + "-monsters-2");
  arena.scheduleSummonDrop(side, 2, 1750, 280);
  arena._animateSummonDrop(entry, 1710);
  assert.equal(entry.mesh.visible, false);
  assert.ok(entry.overlayMeshes.every(m => !m.visible));
  arena._animateSummonDrop(entry, 1750);
  assert.ok(entry.mesh.position.clone().project(arena.camera).y > 1);
  arena._animateSummonDrop(entry, 1930);
  assert.ok(entry.mesh.visible && entry.mesh.position.y > entry.targetPos.y);
  assert.ok(arena.isSlotSpawnPending(side, "monsters", 2));
  arena._animateSummonDrop(entry, 2030);
  assert.ok(entry.mesh.position.equals(entry.targetPos));
  assert.equal(entry.mesh.rotation.y, entry.targetRotY);
  assert.ok(entry.overlayMeshes.every(m => m.visible));
  assert.ok(!arena.isSlotSpawnPending(side, "monsters", 2));
}
console.log("PASS: both sides drop after exit with correct orientation and overlay timing");

arena.deckMeshes = new Map();
arena.deckShuffles = new Map();
for (const [side, row, count] of [[0, "deck", 38], [1, "extra", 7]]) {
  const key = `${side}-${row}-${row.toUpperCase()}`;
  arena._syncDeckStack(side, row, row.toUpperCase(), count);
  const stack = arena.deckMeshes.get(key);
  assert.equal(arena.triggerDeckShuffle3D(side, row), Math.min(count, 12));
  const fx = arena.deckShuffles.get(key);
  assert.ok(!stack.visible);
  arena._poseDeckShuffle(fx, 0.30);
  const packets = fx.group.children;
  assert.ok(packets[1].position.x - packets[0].position.x > 1.4);
  arena._poseDeckShuffle(fx, 0.8);
  assert.ok(packets[1].position.y < packets[2].position.y);
  arena._poseDeckShuffle(fx, 1);
  assert.ok(packets.every(p => Math.abs(p.position.x) < 1e-6));
  arena._finishDeckShuffle(key);
  assert.ok(stack.visible && !fx.group.parent && !arena.deckShuffles.size);
}
console.log("PASS: Main and Extra Deck split, interleave and square");
