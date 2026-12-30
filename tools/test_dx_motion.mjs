import { activationShaders } from "../public/js/ui/activation_shaders.js";
import assert from "node:assert/strict";
import * as T from "../public/js/vendor/three.module.min.js";
import { ThreeArena } from "../public/js/ui/three_arena.js";
import { DuelEffects } from "../public/js/ui/duel_effects.js";

for (const side of [0,1]) for (const speed of [.65,1,1.35]) {
  const scene = new T.Scene(), cardMeshes = new Map(), zoneMap = new Map();
  const arena = Object.assign(Object.create(ThreeArena.prototype), {
    scene, cardMeshes, zoneMap, cardBackTex:new T.Texture(), deckMeshes:new Map(),
    recentDestroyUntil:new Map(), recentFlipUntil:new Map(),
    _loadTexture(){ throw Error("Hidden card art was requested"); },
  });
  const fx = arena.duelEffects = new DuelEffects(arena);
  const sign = side ? -1 : 1;
  const deck = new T.Group();
  deck.position.set(6*sign,0,4*sign);
  zoneMap.set(side+"-deck-DECK",{group:deck});
  const drain = () => {
    fx.tick(performance.now()+5000);
    assert.equal(fx.jobs.size,0);
    assert.equal(scene.children.length,cardMeshes.size);
  };
  const slot = (zone,row="monsters") => {
    const group = new T.Group();
    group.position.set(zone,0,2*sign);
    const key = [side,row,zone].join("-");
    zoneMap.set(key,{group});
    const mesh = arena._makeCardMesh(0,true);
    scene.add(mesh);
    const entry = {mesh,targetPos:new T.Vector3(zone,.035,2*sign),
      targetRotY:side*Math.PI+(row==="monsters"?Math.PI/2:0),targetRotZ:Math.PI};
    cardMeshes.set(key,entry);
    return entry;
  };
  for(let i=0;i<7;i++) arena.triggerDrawSlide(side,210*speed);
  assert.equal(fx.jobs.size,7);
  for(const job of fx.jobs) {
    job.update(job.duration*.44);
    assert.equal(job.objects.length,1,"Draw should only animate the card");
    const card=job.objects[0];
    assert.equal(card.userData.frontMat.map,arena.cardBackTex);
    assert.ok(card.position.y>1);
    assert.ok(card.position.z*sign>4);
  }
  drain();
  const a=slot(0), b=slot(1), c=slot(2,"backrow");
  arena.camera = new T.PerspectiveCamera();
  arena.camera.position.set(0,12,8);
  arena.camera.lookAt(0,0,0);
  arena._loadTexture = () => new T.Texture();
  fx.declareCard({id:123},1250*speed);
  const declaration = [...fx.jobs][0];
  declaration.update(declaration.duration/2);
  const shown = declaration.objects[0];
  const front = new T.Vector3(0,1,0).applyQuaternion(shown.quaternion);
  assert.ok(front.dot(arena.camera.getWorldDirection(new T.Vector3())) < -.99);
  drain();
  arena._loadTexture = () => { throw Error("Hidden card art was requested"); };
  fx.attackCharge({attackerOwner:side,attackerZone:0},760*speed);
  const charge = [...fx.jobs][0];
  charge.update(charge.duration/2);
  const [edge] = charge.objects;
  assert.equal(charge.objects.length, 1);
  assert.ok(edge.material.fragmentShader.includes(activationShaders.edge));
  assert.equal(edge.material.uniforms.intensity.value, 1);
  assert.ok(edge.material.uniforms.ink.value.r > .99 && edge.material.uniforms.ink.value.b < .2);
  assert.equal(edge.scale.x, 2.16 * cardMeshes.get(side+"-monsters-0").mesh.scale.x);
  const key = side+"-monsters-0";
  cardMeshes.delete(key);
  fx.tick(charge.start+charge.duration*.6);
  assert.equal(fx.jobs.size,0);
  cardMeshes.set(key,a);
  drain();
  for(const [zone,row,entry] of [[0,"monsters",a],[2,"backrow",c]]) {
    fx.placeCard("Set",side,row,zone,420*speed);
    drain();
    assert.equal(entry.mesh.rotation.z,Math.PI);
    assert.ok(entry.mesh.position.distanceTo(entry.targetPos)<1e-6);
  }
  for (const loss of [false,true]) {
    fx.cardGlow(key, "#a855f7", 540*speed, loss);
    const [pulse] = fx.jobs;
    pulse.update(pulse.duration*.25);
    assert.equal(pulse.objects.length, 1);
    const [glow] = pulse.objects;
    assert.ok(glow.position.y > a.mesh.position.y, "Glow must clear a face-down card");
    assert.ok(glow.material.fragmentShader.includes(activationShaders.edge));
    const startTime = glow.material.uniforms.time.value;
    pulse.update(pulse.duration*.75);
    assert.equal(glow.material.uniforms.time.value < startTime, loss);
    drain();
  }
  a.targetRotY=side*Math.PI;
  a.targetRotZ=0;
  fx.placeCard("Flip",side,"monsters",0,520*speed);
  const job=[...fx.jobs][0];
  fx.tick(job.start+job.duration*.46);
  assert.ok(a.mesh.position.y>1 && Math.abs(a.mesh.rotation.z-Math.PI/2)<.01);
  drain();
  assert.equal(a.mesh.rotation.z,0);
  arena.tributeCard(side,0,410*speed);
  arena.tributeCard(side,1,410*speed,true);
  assert.equal(fx.jobs.size,2);
  const replacement=slot(0);
  drain();
  assert.equal(replacement.mesh.parent,scene);
  assert.equal(a.mesh.parent,null);
  assert.equal(b.mesh.parent,null);
  fx.placeCard("Set",side,"backrow",2,520*speed);
  arena.triggerCardDestruction3D(side,"backrow",2,{id:123,artId:0},true,0,false,speed);
  fx.tick(performance.now()+30);
  assert.equal(fx.jobs.size,1);
  assert.equal(c.mesh.userData.frontMat.map,arena.cardBackTex);
  drain();
  arena.triggerDrawSlide(side,215);
  fx.destroy();
  assert.deepEqual(scene.children,[replacement.mesh]);
}
console.log("PASS DX Draw, Set, Flip, Tribute, Banish, privacy and cleanup on both sides at three speeds");
