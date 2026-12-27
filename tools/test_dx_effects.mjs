import assert from "node:assert/strict";
import * as T from "../public/js/vendor/three.module.min.js";
import { DuelEffects } from "../public/js/ui/duel_effects.js";

const scene = new T.Scene(), cardMeshes = new Map();
const fx = new DuelEffects({scene, cardMeshes, camera:new T.PerspectiveCamera(), shake(){}});
function slot(x,z,yaw) {
  const mat = new T.MeshStandardMaterial();
  const mesh = new T.Mesh(new T.BoxGeometry(1.4,.036,1.92),mat);
  mesh.userData.frontMat = mat;
  mesh.position.set(x,.035,z);
  return {mesh,targetPos:mesh.position.clone(),targetRotY:yaw,targetRotZ:0,baseScale:1};
}
const firstStart = () => [...fx.jobs][0].start;
function drain() {
  fx.tick(performance.now()+5000);
  assert.equal(fx.jobs.size,0);
  assert.equal(scene.children.length,0);
}
for(const speed of [.65,1,1.35]) for(const side of [0,1]) {
  const sign = side===0 ? 1 : -1;
  const a=slot(-2,sign*2,side*Math.PI), d=slot(2,-sign*2,Math.PI/2);
  cardMeshes.set("a",a);
  cardMeshes.set((1-side)+"-monsters-0",d);
  fx.summon("a",{attribute:"WIND"},520*speed);
  const start=firstStart();
  fx.tick(start+260*speed);
  assert.ok(a.mesh.position.equals(a.targetPos));
  drain();
  for(const zone of [0,null]){
    let hits=0;
    fx.attack("a",1-side,zone,{speedMul:speed,atk:3000,onHit(){hits++;}});
    const t=firstStart();
    fx.tick(t+180*speed);
    assert.ok(a.mesh.position.z*sign>2);
    assert.equal(hits,0);
    fx.tick(t+320*speed);
    assert.equal(hits,1);
    if(zone===0) assert.ok(Math.abs(d.targetPos.x-a.mesh.position.x-1.66)<1e-6);
    else assert.equal(a.mesh.position.z,-sign*5.85);
    fx.tick(t+390*speed);
    if(zone===0) assert.ok(d.mesh.position.distanceTo(d.targetPos)>0);
    fx.tick(t+581*speed);
    assert.equal(hits,1);
    assert.ok(a.mesh.position.distanceTo(a.targetPos)<1e-6);
    assert.ok(d.mesh.position.equals(d.targetPos));
    drain();
  }
  let breaks=0;
  for(const entry of [a,d]){
    scene.add(entry.mesh);
    fx.shatter(entry.mesh,entry.targetPos,entry.targetRotY,null,.1,speed,()=>breaks++);
  }
  fx.tick(firstStart()-10);
  assert.equal(breaks,0);
  fx.tick(firstStart()+400*speed);
  assert.equal(breaks,2);
  drain();
}
console.log("PASS DX normal summon, contact, direct, double shatter and cleanup at 3 speeds on both sides");
