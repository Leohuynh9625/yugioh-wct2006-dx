import assert from "node:assert/strict";
import {OcgDuelEngine,OcgMessageType as M,OcgPosition as P} from "../public/js/engine/ocg_engine.js";
import * as T from "../public/js/vendor/three.module.min.js";
import {DuelEffects} from "../public/js/ui/duel_effects.js";
import {gates} from "../public/js/ui/summon_gates.js";

const events=[];
const engine=Object.assign(Object.create(OcgDuelEngine.prototype),{
  runtime:{toWctCard:name=>({name,frameType:name==="SPECIAL"?"effect":name.toLowerCase()})},
  opponentMemory:[],log(){},playerName(){return "CPU"},onEvent:e=>events.push(e)
});
const scene=new T.Scene(),cardMeshes=new Map();
const fx=new DuelEffects({scene,cardMeshes});
for(const kind of Object.keys(gates)) for(const side of [0,1]){
  for(const position of [P.FACEUP_ATTACK,P.FACEDOWN_DEFENSE]){
    engine._handleMessage({type:M.SPSUMMONING,code:kind,controller:side,sequence:2,position});
    assert.equal(events.at(-1).summonType,kind);
    assert.equal(events.at(-1).isSet,position===P.FACEDOWN_DEFENSE);
  }
  const key=side+"-monsters-2";
  for(const cut of [true,false]) for(const speed of [.65,1,1.35]){
    const start=performance.now();
    const ms=cut?2440:520*speed;
    const mesh=new T.Mesh();
    const entry={mesh,targetPos:new T.Vector3(0,.035,side?-2:2),targetRotY:side*Math.PI,targetRotZ:0,baseScale:1};
    if(cut) entry.drop={start:start+1750,duration:280};
    cardMeshes.set(key,entry);
    assert.equal(fx.specialSummon(key,kind,ms,start),true);
    const job=[...fx.jobs][0];
    job.update(cut?2030:ms*.62);
    const [plane,...batches]=job.objects;
    assert.ok(Math.abs(plane.material.uniforms.t.value-.62)<1e-6);
    if(!cut) assert.ok(mesh.position.distanceTo(entry.targetPos)<1e-6);
    else assert.equal(mesh.position.y,0);
    if(kind==="SPECIAL") assert.deepEqual(batches.map(m=>m.geometry.type),["OctahedronGeometry"]);
    for(const batch of batches){
      assert.ok(batch.count>0 && batch.count<=batch.instanceMatrix.count);
      assert.ok(batch.instanceMatrix.array.every(Number.isFinite));
    }
    if(side) cardMeshes.delete(key);
    fx.tick(start+ms+25);
    assert.equal(fx.jobs.size,0);
    assert.equal(scene.children.length,0);
  }
}
console.log("PASS seven summon types, hidden cards, quick and cinematic landing, cancellation and cleanup");
