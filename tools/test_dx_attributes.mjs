import assert from "node:assert/strict";
import * as T from "../public/js/vendor/three.module.min.js";
import { DuelEffects } from "../public/js/ui/duel_effects.js";
import { attributeEffect } from "../public/js/ui/attribute_effects.js";

const scene=new T.Scene(), camera=new T.PerspectiveCamera(), cardMeshes=new Map();
const fx=new DuelEffects({scene,camera,cardMeshes});
assert.equal(attributeEffect(scene,"unknown",new T.Vector3()),null);
const shapes=new Set();
for(const attribute of ["DARK","LIGHT","FIRE","WATER","WIND","EARTH","DIVINE"]){
  for(const side of [0,1]) for(const speed of [.65,1,1.35]){
    const key=side+"-monsters-2", duration=520*speed;
    const mesh=new T.Mesh(), targetPos=new T.Vector3(1,.035,side?-2:2);
    const entry={mesh,targetPos,targetRotY:side*Math.PI,targetRotZ:0,baseScale:1};
    cardMeshes.set(key,entry);
    fx.summon(key,{attribute},duration);
    const start=[...fx.jobs][0].start;
    const chips=scene.children.find(o=>o.isInstancedMesh);
    const strips=scene.children.find(o=>o.material.uniforms?.rim);
    assert.ok(chips.count>0);
    assert.ok(!chips.visible);
    fx.tick(start+.48*duration+.001);
    assert.ok(mesh.position.distanceTo(targetPos)<1e-6);
    assert.ok(strips.visible);
    fx.tick(start+.66*duration);
    const coords=strips.geometry.attributes.position.array;
    assert.ok(coords.every(Number.isFinite));
    shapes.add(coords.slice(0,48).join());
    assert.ok(chips.instanceMatrix.array.every(Number.isFinite));
    assert.ok(Math.abs(chips.instanceMatrix.array[0])>1e-6);
    fx.tick(start+duration+1);
    assert.equal(scene.children.length,0);
    assert.equal(fx.jobs.size,0);

    entry.drop={start:performance.now()+1750,duration:280};
    fx.summonAttribute(key,{attribute});
    const landing=entry.drop.start+280;
    fx.tick(landing-300);
    assert.ok(scene.children.every(o=>!o.visible));
    fx.tick(landing);
    assert.ok(scene.children.every(o=>o.visible));
    if(side) cardMeshes.delete(key);
    fx.tick(landing+(side?10:370));
    assert.equal(scene.children.length,0);
    assert.equal(fx.jobs.size,0);
  }
}
assert.equal(shapes.size,7);
console.log("PASS seven distinct attributes, landing, particle transforms, cut-in timing and cleanup on both sides at three speeds");
