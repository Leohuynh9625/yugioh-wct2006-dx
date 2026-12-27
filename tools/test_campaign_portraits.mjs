import assert from "node:assert/strict";
import { CPU_OPPONENTS } from "../public/js/data/presets.js";
import { showCardPortrait, usesCardPortrait, unityFaces } from "../public/js/ui/token_art.js";

const bosses = CPU_OPPONENTS.filter(cpu=>usesCardPortrait(cpu.avatarId));
assert.equal(bosses.length,45);
const crops = [];
let scans=0;
globalThis.Image=class {
  set src(url){
    assert.equal(url,"/api/art/full/14731897");
    scans++;
    this.naturalWidth=813;
    this.naturalHeight=1185;
    this.onload();
  }
};
globalThis.document={createElement:()=>({
  getContext:()=>({drawImage(img,x,y,size){crops.push([x,y,size])},canvas:{toDataURL:()=>"data:image/png;base64,portrait"}})
})};
for(const cpu of bosses){
  const img={};
  await showCardPortrait(img,cpu,name=>({id: name===cpu.avatarCardName ? 1:2}));
  if(unityFaces[cpu.avatarId]){
    assert.ok(img.src.startsWith("data:image/png"));
    assert.deepEqual(crops.at(-1),unityFaces[cpu.avatarId]);
  }else{
    assert.equal(img.src,"/api/art/crop/1");
    assert.equal(typeof img.onerror,"function");
  }
}
assert.equal(scans,1);
assert.equal(crops.length,4);
assert.equal(usesCardPortrait("yami-yugi"),false);
console.log("PASS 45 campaign replacements, four Unity portraits and shared scan");
