import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resultLabels, victoryLabels } from "../public/js/ui/victory.js";

const subtitle = "- MATCH SCORE 2 - 1 -";
for (const [options, badge] of [
  [{}, "DUEL WIN"],
  [{tier: 6}, "DUEL WIN"],
  [{tier: 6, spectate: true}, "EXHIBITION WIN"],
  [{puzzle: true}, "PUZZLE CLEAR"],
  [{game: 2}, "GAME 2 WON"],
  [{bo3: true}, "MATCH WIN"],
  [{tournament: true, tier: 6}, "MATCH WIN"],
  [{tournament: true, champion: true}, "WORLD CHAMPION"],
  [{special: true}, "SPECIAL WIN"],
  [{atem: true}, "EXHIBITION WIN"],
]) {
  assert.deepEqual(victoryLabels({...options, subtitle}), {
    royal: true, badge, detail: options.champion ? "CHAMPIONSHIP TROPHY EARNED"
      : options.atem ? "PHARAOH ATEM TAKEOVER" : subtitle,
  });
}
for (const [options, kind, badge] of [
  [{}, "defeat", "DUEL LOST"],
  [{draw: true}, "draw", "STALEMATE"],
  [{atemFailed: true}, "fall", "EXHIBITION LOSS"],
  [{draw: true, spectate: true}, "draw", "EXHIBITION DRAW"],
  [{draw: true, atem: true}, "draw", "EXHIBITION DRAW"],
  [{game: 2}, "defeat", "GAME 2 LOST"],
  [{game: 1, draw: true}, "draw", "GAME 1 DRAW"],
  [{tournament: true}, "defeat", "MATCH LOST"],
  [{bo3: true}, "defeat", "MATCH LOST"],
  [{spectate: true}, "defeat", "EXHIBITION LOSS"],
  [{puzzle: true}, "defeat", "PUZZLE FAILED"],
]) {
  assert.deepEqual(resultLabels({...options, subtitle}), {royal: false, kind, badge, detail: options.atemFailed || options.atem ? "PHARAOH ATEM TAKEOVER" : subtitle});
}
for (const name of ["royal", "wing", "plate", "start", "defeat", "draw"]) {
  const data = readFileSync(new URL("../public/assets/victory/" + name + ".png", import.meta.url));
  assert.equal(data.toString("ascii", 1, 4), "PNG");
  assert.equal(data[25], 6, name + " needs an RGBA layer");
}
console.log("PASS Victory labels and transparent artwork");
