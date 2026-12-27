import assert from 'node:assert/strict';
import {OcgDuelEngine,OcgLocation as L,OcgMessageType as M} from '../public/js/engine/ocg_engine.js';
import * as T from '../public/js/vendor/three.module.min.js';
import {DuelEffects} from '../public/js/ui/duel_effects.js';

const events=[];
const engine=Object.assign(Object.create(OcgDuelEngine.prototype),{
  runtime:{toWctCard:id=>({id,name:'Card '+id})},
  _activeChains:[],players:[],opponentMemory:[],log(){},onEvent:ev=>events.push(ev)
});
const msg=(type,data={})=>engine._handleMessage({type,...data});
const activate=(n,owner,loc,zone)=>msg(M.CHAINING,{
  chain_size:n,controller:owner,location:loc,sequence:zone,code:n,position:1
});
activate(1,0,L.MZONE,2);
activate(2,1,L.SZONE,3);
const first=events[0], second=events[1];
assert.deepEqual(first.source,{owner:0,row:'monsters',zone:2});
assert.deepEqual(second.source,{owner:1,row:'backrow',zone:3});
const target=()=>msg(M.BECOME_TARGET,{cards:[
  {controller:1,location:L.SZONE,sequence:5},
  {controller:1,location:L.HAND,sequence:1}
]});
target();
assert.equal(events.at(-1).source,second.source);
assert.deepEqual(events.at(-1).targets,[{owner:1,row:'field',zone:'FIELD'}]);
msg(M.CHAIN_SOLVING,{chain_size:1});
target();
assert.equal(events.at(-1).source,first.source);
msg(M.CHAIN_NEGATED,{chain_size:1});
msg(M.CHAIN_DISABLED,{chain_size:1});
const neg=events.filter(e=>e.type==='chainNegated');
assert.equal(neg.length,1);
assert.equal(neg[0].source,first.source);
msg(M.CHAIN_END);
target();
assert.equal(events.at(-1).source,undefined);
activate(1,0,L.GRAVE,1);
assert.equal(events.at(-1).source,null);
engine._pendingAttackState={attackerOwner:0,attackerZone:2,defenderOwner:1,defenderZone:null};
msg(M.ATTACK_DISABLED);
assert.deepEqual(events.at(-1).source,first.source);

const scene=new T.Scene(),zoneMap=new Map(),cardMeshes=new Map();
function slot(ev,z){
  const ref=ev.source,key=[ref.owner,ref.row,ref.zone].join('-');
  const mesh=new T.Mesh(new T.BoxGeometry(1.4,.036,1.92),new T.MeshBasicMaterial());
  mesh.position.z=z;
  zoneMap.set(key,{group:mesh});
  cardMeshes.set(key,{mesh,targetPos:mesh.position.clone(),targetRotY:0,artId:ev.card.id});
  return mesh;
}
const mon=slot(first,2),trap=slot(second,-2);
const fx=new DuelEffects({scene,zoneMap,cardMeshes,camera:new T.PerspectiveCamera()});
for(const speed of [.65,1,1.35]){
  for(const run of [
    ()=>fx.activate(first,'monster',780*speed),
    ()=>fx.activate(second,'spell',780*speed),
    ()=>fx.activate({...second,fromSet:true},'trap',780*speed),
    ()=>fx.connect(first.source,second.source,620*speed),
    ()=>fx.connect(null,second.source,620*speed),
    ()=>fx.connect(second.source,first.source,680*speed,true),
    ()=>fx.negate(neg[0],740*speed)
  ]){
    run();
    assert.ok(scene.children.length);
    const start=performance.now();
    for(let t=0;t<=2500;t+=25)fx.tick(start+t);
    assert.equal(scene.children.length,0);
    assert.equal(fx.jobs.size,0);
    assert.equal(mon.position.z,2);
    assert.equal(trap.position.z,-2);
  }
}
console.log('PASS DX chain sources, negation, six action effects and cleanup');
