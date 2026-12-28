import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CPU_OPPONENTS } from "../public/js/data/presets.js";

const portraits = CPU_OPPONENTS.filter(cpu => cpu.avatarId);
const names = new Set();
for (const cpu of portraits) {
  assert.ok(!names.has(cpu.name), cpu.name);
  names.add(cpu.name);
  for (const size of [104, 400]) {
    const path = new URL(`../public/assets/avatars/${size}/${cpu.avatarId}.png`, import.meta.url);
    const image = readFileSync(path);
    assert.equal(image.toString("ascii", 1, 4), "PNG", cpu.id);
  }
}
assert.equal(portraits.filter(cpu => cpu.avatarId.startsWith("duelist-")).length, 45);
for (const [id, name] of Object.entries({
  cpu_t1_tea_gardner: "Anzu Mazaki",
  cpu_t1_serenity_wheeler: "Shizuka Kawai",
  cpu_t2_odion: "Rishid Ishtar",
  cpu_t2_arkana: "Pandora",
  cpu_t2_joey: "Joey Wheeler",
})) {
  assert.equal(CPU_OPPONENTS.find(cpu => cpu.id === id)?.name, name);
}
console.log(`PASS ${portraits.length} campaign portraits in both sizes, unique names and stable boss IDs`);
