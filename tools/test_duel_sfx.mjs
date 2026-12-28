import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { RATE, renderCue } from "../public/js/duel_sfx.js";
import { sfx } from "../public/js/audio.js";

const cues = ["draw", "flip", "set", "spell", "chain", "trap", "reveal", "phase",
  "summon", "special", "boss", "ritual", "battle", "impact", "heavy", "break", "directRush", "direct", "directHeavy", "finish"];
const preview = new Float32Array(17 * RATE);
let cursor = 0;
for (const name of cues) {
  const samples = renderCue(name);
  assert.deepEqual(samples, renderCue(name));
  assert(samples.at(-1) === 0);
  let peak = 0;
  for (const [i, value] of samples.entries()) {
    peak = Math.max(peak, Math.abs(value));
    preview[cursor + i] += value * .65;
  }
  assert(peak > .1 && peak <= .59, name);
  cursor += Math.round(samples.length * .78 + RATE * .072);
}
assert(cursor < preview.length);
sfx.setMuted(true);
sfx.draw();
assert.equal(sfx.ctx, null);
sfx.setMuted(false);
if (process.argv[2]) writeFileSync(process.argv[2], preview);
console.log("PASS", cues.length, "duel cues", cursor / RATE, "seconds");
