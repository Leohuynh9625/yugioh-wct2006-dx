import assert from "node:assert/strict";
import * as T from "../public/js/vendor/three.module.min.js";
import {chainStage,chainStep} from "../public/js/ui/chain_stage.js";

const labels=[];
globalThis.document={createElement:()=>({getContext:()=>({
  save(){},restore(){},translate(){},transform(){},clearRect(){},beginPath(){},arc(){},fill(){},stroke(){},fillText(s){assert.match(this.font,/italic 700 .*Chakra Petch/);labels.push(s)}
})})};
const tex=new T.Texture();
let freed=false;
tex.addEventListener("dispose",()=>{freed=true});
for(const n of [2,3,4,6,12,30]){
  const links=Array.from({length:n},(_,i)=>({chainSize:i+1,owner:i%2,card:{name:"Card "+i}}));
  const order=[],caption=[];
  const stage=chainStage(links,()=>tex,(i,building)=>order.push((building?1:-1)*(i+1)));
  const renderer={
    autoClear:true,clearDepth(){},
    render(scene,camera){
      assert.equal(this.autoClear,false);
      const rings=scene.children.find(m=>m.isInstancedMesh);
      assert.ok(rings.count<=rings.instanceMatrix.count);
      assert.ok(rings.instanceMatrix.array.every(Number.isFinite));
      assert.ok(camera.right>=6);
      const title=scene.children.find(m=>m.material?.map?.image?.width===1536);
      caption.push(title.material.map.version);
    }
  };
  const ms=chainStep(n,0).duration;
  for(let i=0;i<=ms;i+=10){
    if(i===600) links[1].negated=true;
    stage.update(i/ms);
    stage.render(renderer,16/9);
    assert.ok(renderer.autoClear);
  }
  const ids=links.map(l=>l.chainSize);
  assert.deepEqual(order,[...ids,...ids.reverse().map(x=>-x)]);
  assert.equal(new Set(caption).size,n*2);
  assert.ok(labels.includes("NEGATED   2 / "+n));
  assert.ok(!labels.some(label => label.startsWith("Card ")));
  stage.dispose();
  assert.ok(!freed);
}
console.log("PASS DX chain 2-30 links, reverse order, live negation, caption refresh, shared texture ownership");

const { ThreeArena } = await import("../public/js/ui/three_arena.js");
const classes = new Set();
const arena = Object.assign(Object.create(ThreeArena.prototype), {
  container: { classList: {add: name=>classes.add(name),remove: name=>classes.delete(name)} },
  cardBackTex:tex
});
const links=[{chainSize:1,owner:1,card:{name:"Raigeki"},negated:true},
  {chainSize:2,owner:0,card:{name:"Red-Eyes Dark Dragoon"}}];
for(let n=0;n<2;n++){
  arena.showChain(links,1200,()=>{});
  arena.chain.stage.update(.87);
  assert.ok(classes.has("is-chain-playing"));
}
arena.endChain();
arena.endChain();
assert.equal(classes.size,0);
assert.ok(!freed);
console.log("PASS HUD suppression survives chain replacement, negation and cleanup");
