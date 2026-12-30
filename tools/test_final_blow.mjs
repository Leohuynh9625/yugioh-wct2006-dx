import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { DuelEffects } from "../public/js/ui/duel_effects.js";
import * as T from "../public/js/vendor/three.module.min.js";
import { finalBlowRoom } from "../public/js/duel_sfx.js";

const wav = readFileSync(new URL("../public/assets/sfx/finish.wav", import.meta.url));
const rate = wav.readUInt32LE(24);
assert.equal(wav.toString("ascii",36,40), "data");
assert.equal(wav.readUInt16LE(22), 2);
assert.equal(wav.readUInt16LE(34), 16);
const channels = [0,1].map(ch => Float32Array.from({length:(wav.length-44)/4},
  (_,i) => wav.readInt16LE(44+4*i+2*ch)/32768));

for (const [speed,skip] of [[1,0],[1.35,0],[1,45]]) {
  const mesh = new T.Mesh(new T.PlaneGeometry(1,1.4));
  mesh.userData.frontMat = {};
  mesh.position.z = 3;
  const targetPos = mesh.position.clone();
  const card = { mesh, targetPos, targetRotY:0, targetRotZ:0, baseScale:1 };
  const fx = new DuelEffects({scene:new T.Scene(),cardMeshes:new Map([["a",card]]),shake(){}});
  fx.burst = () => {};
  const hits = [];
  fx.attack("a",1,null,{lethal:true,speedMul:speed,onHit:ms=>hits.push(ms)});
  const [job] = fx.jobs;
  const contact = 430*speed + skip;
  job.update(contact);
  assert(mesh.position.distanceTo(targetPos)>1);
  job.update(job.duration);
  assert(mesh.position.distanceTo(targetPos)<1e-6);
  assert.equal(hits.length,1);
  assert(Math.abs(hits[0]+contact-job.duration)<.001);
  const output = channels.map((data,ch)=>finalBlowRoom(data,rate,ch,hits[0]/1000));
  for (const data of output) {
    assert.equal(data.length,Math.round(rate*hits[0]/1000));
    assert.equal(Math.abs(data.at(-1)),0);
    assert(data.every(x=>Math.abs(x)<1));
    assert(data.slice(-Math.round(rate*.1)).some(x=>Math.abs(x)>.02));
  }
  if (process.argv[2] && speed===1 && !skip) {
    const preview = Buffer.alloc(44+4*output[0].length);
    wav.copy(preview,0,0,44);
    preview.writeUInt32LE(preview.length-8,4);
    preview.writeUInt32LE(preview.length-44,40);
    output.forEach((data,ch)=>data.forEach((x,i)=>preview.writeInt16LE(Math.round(x*.65*32767),44+4*i+2*ch)));
    writeFileSync(process.argv[2],preview);
  }
  console.log("PASS Final Blow", speed, "return", hits[0], "ms");
}
