import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { victoryLabels } from "../public/js/ui/victory.js";

const subtitle = "- MATCH SCORE 2 - 1 -";
for (const [options, royal, badge] of [
  [{}, false, "DUEL WIN"],
  [{tier: 6}, true, "DUEL WIN"],
  [{tier: 6, spectate: true}, false, "EXHIBITION WIN"],
  [{puzzle: true}, false, "PUZZLE CLEAR"],
  [{bo3: true}, false, "MATCH WIN"],
  [{tournament: true, tier: 6}, false, "MATCH WIN"],
  [{tournament: true, champion: true}, true, "WORLD CHAMPION"],
  [{special: true}, true, "SPECIAL WIN"],
  [{atem: true}, true, "EXHIBITION WIN"],
]) {
  assert.deepEqual(victoryLabels({...options, subtitle}), {
    royal, badge, detail: options.champion ? "CHAMPIONSHIP TROPHY EARNED"
      : options.atem ? "PHARAOH ATEM TAKEOVER" : subtitle,
  });
}
for (const name of ["royal", "wing", "slash", "impact"]) {
  const data = readFileSync(new URL("../public/assets/victory/" + name + ".png", import.meta.url));
  assert.equal(data.toString("ascii", 1, 4), "PNG");
  assert.equal(data[25], 6, name + " needs an RGBA layer");
}
console.log("PASS Victory labels and transparent artwork");
