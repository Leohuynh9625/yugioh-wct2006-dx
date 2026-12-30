import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import * as THREE from "../public/js/vendor/three.module.min.js";
import { CPU_OPPONENTS } from "../public/js/data/presets.js";
import { ThreeArena } from "../public/js/ui/three_arena.js";
import { ARENA_PACKS, resolveArenaTheme, mountArenaTheme } from "../public/js/ui/arena_theme.js";

const boss = CPU_OPPONENTS.find(b => b.isGlitchBoss);
const resolve = mode => resolveArenaTheme(boss, "campaign", mode);
const auto = resolve();
assert.equal(auto.id, "glitch");
assert.deepEqual(resolve("unknown"), auto);
assert.equal(resolve("CLASSIC"), null);
assert.equal(resolve("STATIC").video, null);
assert.equal(resolveArenaTheme(null, "campaign"), null);
assert.deepEqual(resolveArenaTheme({id:"arena_ai2", isGlitchBoss:true}, "spectate"), auto);
const assigned = new Set();
for (const pack of ARENA_PACKS) {
  for (const id of pack.bosses) {
    assert(!assigned.has(id), id);
    assigned.add(id);
    const opponent = CPU_OPPONENTS.find(b => b.id === id);
    assert(opponent, id);
    const theme = resolveArenaTheme(opponent, "campaign");
    assert.equal(theme.id, pack.id);
    for (const key of ["portrait", "mask", "surface", "frame", "background", "video"]) {
      const path = theme[key];
      if (path) assert(existsSync(new URL("../public" + path, import.meta.url)), path);
    }
  }
}
for (const cpu of CPU_OPPONENTS) {
  assert.equal(resolveArenaTheme(cpu, "puzzle"), null);
  assert.equal(Boolean(resolveArenaTheme(cpu, "campaign")), assigned.has(cpu.id));
}
const packs = [{ id:"test", bosses:["a","b"], video:null }];
const sample = resolveArenaTheme({id:"a"}, "campaign", "AUTO", packs);
assert.deepEqual(sample, resolveArenaTheme({bossId:"b"}, "spectate", "AUTO", packs));
assert.equal(sample.video, null);
assert.equal(sample.frame, "/assets/arenas/test/board-frame.png");
console.log("PASS arena selection, shared packs, installed assets and puzzle isolation");

function build(arenaTheme, ruleset, fail = false) {
  const loads = new Map();
  const arena = Object.assign(Object.create(ThreeArena.prototype), {
    scene: new THREE.Scene(), callbacks: {arenaTheme}, texCache: new Map(), maxAniso: 4,
    texLoader: { load(url, ready, progress, error) {
      const map = new THREE.Texture();
      map.name = url;
      loads.set(url, () => fail ? error?.() : ready(map));
      return map;
    }},
    pickables: [], zoneMap: new Map(), ruleset, _refreshZoneAndTetherHighlights() {},
  });
  arena._buildTable();
  for (const load of [...loads.values()]) load();
  const [table,rim,frame] = arena.scene.children;
  assert.equal(table.material[2].map.name, fail ? "/assets/playmat_arena.png" : arenaTheme?.surface ?? "/assets/playmat_arena.png");
  if (arenaTheme && !fail) assert.equal(frame.material.map.name, arenaTheme.frame);
  else assert(!frame);
  arena._buildZones();
  assert(!arena.pickables.includes(rim) && !arena.pickables.includes(frame));
  return [...arena.zoneMap].map(([key,z]) => [key,z.group.position.toArray(),z.baseColor,z.group.visible,arena.pickables.indexOf(z.hitMesh)]);
}
for (const ruleset of ["MR1","MR2","MR5"]) {
  const classic = build(null, ruleset);
  for (const theme of [auto,sample]) {
    assert.deepEqual(build(theme,ruleset), classic);
    assert.deepEqual(build(theme,ruleset,true), classic);
  }
}
console.log("PASS board fallback and identical zone geometry, colors and picking across eras");

const motion = Object.assign(new EventTarget(), {matches:true});
globalThis.matchMedia = () => motion;
let current;
globalThis.document = Object.assign(new EventTarget(), {
  createElement() {
    const classes = new Set();
    current = {
      classList: {add:c=>classes.add(c),remove:c=>classes.delete(c)}, classes,
      setAttribute(){}, removeAttribute(){this.src="";}, load(){}, remove(){this.removed=true;},
      play(){this.onplaying(); return Promise.resolve();}, pause(){this.paused=true;},
    };
    return current;
  }
});
const viewport = {dataset:{},style:{setProperty(){}},prepend(){}};
assert.equal(mountArenaTheme(viewport,resolve("STATIC")),null);
assert.equal(current,undefined);
const stop = mountArenaTheme(viewport,auto);
assert(!current.src);
motion.matches=false;
motion.dispatchEvent(new Event("change"));
assert.equal(current.src,auto.video + "?v=source24-1");
assert(current.muted && current.loop && current.classes.has("is-playing"));
document.hidden=true;
document.dispatchEvent(new Event("visibilitychange"));
assert(current.paused && !current.classes.size);
stop();
assert(current.removed && !current.src);
document.hidden=false;
document.dispatchEvent(new Event("visibilitychange"));
assert(!current.src);
motion.matches=true;
const end = mountArenaTheme(viewport,resolve("ANIMATED"));
assert(current.classes.has("is-playing"));
current.onerror();
assert(!current.classes.size);
end();
console.log("PASS static, reduced motion, animated, hidden window, video error and cleanup");

const createElement = document.createElement;
const weights = [];
const ctx = { drawImage() { weights.push(this.globalAlpha); } };
let canvas;
document.createElement = tag => {
  if (tag !== "canvas") return createElement();
  canvas = {classList:new Set(), getContext:()=>ctx, setAttribute(){}, remove(){this.removed=true;}};
  canvas.classList.remove = canvas.classList.delete;
  return canvas;
};
motion.matches=false;
const ocean = resolveArenaTheme({id:"cpu_t1_mako"}, "cpu", "AUTO");
const dispose = mountArenaTheme(viewport,ocean);
dispose.paint(0);
assert.equal(weights.length,0);
Object.assign(current,{videoWidth:1920,videoHeight:1080,readyState:4});
dispose.paint(10);
dispose.paint(20);
dispose.paint(40);
assert.equal(weights[0],1);
assert(weights[1]>0 && weights[1]<weights[2] && weights[2]<1);
assert(canvas.classList.has("is-playing") && !current.classes.has("is-playing"));
motion.matches=true;
motion.dispatchEvent(new Event("change"));
dispose.paint(50);
assert.equal(weights.length,3);
assert(!canvas.classList.size);
motion.matches=false;
motion.dispatchEvent(new Event("change"));
dispose.paint(60);
assert.equal(weights[3],1);
dispose();
dispose.paint(70);
assert.equal(weights.length,4);
assert(canvas.removed && current.removed);
console.log("PASS board-clock background smoothing, pause, resume and disposal");
