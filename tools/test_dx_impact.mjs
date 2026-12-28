import assert from "node:assert/strict";
import * as T from "../public/js/vendor/three.module.min.js";
import { DuelEffects } from "../public/js/ui/duel_effects.js";
import { damageShake } from "../public/js/ui/combat_feedback.js";
import { OcgDuelEngine, OcgMessageType as M } from "../public/js/engine/ocg_engine.js";

assert.equal(damageShake(0), 0);
assert.ok(damageShake(100) < damageShake(1000) && damageShake(1000) < damageShake(4000));
assert.equal(damageShake(4500),damageShake(10000));
const events=[];
const engine=Object.create(OcgDuelEngine.prototype);
Object.assign(engine,{players:[{lp:8000},{lp:1000}],log(){},onEvent:e=>events.push(e),playerName:()=>"CPU"});
engine._handleMessage({type:M.LPUPDATE,player:1,lp:1500});
engine._handleMessage({type:M.LPUPDATE,player:1,lp:1500});
engine._handleMessage({type:M.RECOVER,player:1,amount:500});
engine._pendingAttackState={attackerOwner:0};
engine._handleMessage({type:M.DAMAGE,player:1,amount:100});
engine._handleMessage({type:M.DAMAGE,player:1,amount:1900});
assert.deepEqual(events.map(e=>e.type),["lpUpdate","heal","damage","finalBlowImpact","damage"]);
assert.equal(events.at(-1).lp,0);

for (const speedMul of [.65,1,1.35]) for(const side of [0,1]) for(const zone of [null,0]){
  const scene=new T.Scene(), cardMeshes=new Map(), shakes=[];
  const fx=new DuelEffects({scene,cardMeshes,camera:new T.PerspectiveCamera(),shake:v=>shakes.push(v)});
  for(const i of [0,1]){
    const mesh=new T.Mesh(new T.BoxGeometry(1.4,.036,1.92),new T.MeshStandardMaterial());
    mesh.userData.frontMat=mesh.material;
    mesh.position.set(0,.035,i?-2:2);
    cardMeshes.set(i+"-monsters-0",{mesh,targetPos:mesh.position.clone(),targetRotY:i*Math.PI,targetRotZ:0,baseScale:1});
  }
  let hits=0;
  const key=side+"-monsters-0",a=cardMeshes.get(key);
  fx.attack(key,1-side,zone,{lethal:true,speedMul,atk:3000,onHit:()=>hits++});
  const start=[...fx.jobs][0].start;
  const at=ms=>{fx.tick(start+ms*speedMul);return a.mesh.position.clone()};
  const coil=at(340);
  assert.ok(Math.abs(coil.z)>Math.abs(a.targetPos.z)+1);
  const midway=at(385);
  at(429);
  assert.equal(hits,0);
  at(431);
  assert.equal(hits,1);
  assert.ok(shakes[0]>damageShake(5000));
  if(zone===null){
    assert.ok(a.mesh.position.y>1);
    assert.ok(a.mesh.scale.x>1);
    assert.equal(a.mesh.position.x,0);
  }
  const contact=a.mesh.position.clone();
  assert.ok(midway.distanceTo(coil.clone().lerp(contact,.25))<1e-6);
  at(489);
  assert.ok(contact.distanceTo(a.mesh.position)<1e-6);
  const rebound=at(920);
  assert.ok(rebound.y>contact.y);
  assert.ok(rebound.distanceTo(a.targetPos)<contact.distanceTo(a.targetPos) || zone!==null);
  assert.ok(at(1340).distanceTo(a.targetPos)>.01);
  assert.ok(at(1351).distanceTo(a.targetPos)<1e-6);
  fx.tick(start+2500);
  assert.equal(hits,1);
  assert.ok(a.targetPos.distanceTo(a.mesh.position)<1e-6);
  assert.equal(a.mesh.scale.x,1);
  assert.equal(fx.jobs.size,0);
  assert.equal(scene.children.length,0);
}
console.log("PASS LP updates, lethal confirmation, scaled shake, direct and monster finishers on both sides at 3 speeds");
