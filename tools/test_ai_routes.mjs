import assert from "node:assert/strict";
import fs from "node:fs";
import { analyzeDeck, planBonus } from "../public/js/engine/ai_deck_plan.js";
import { CPU_OPPONENTS } from "../public/js/data/presets.js";

const data = JSON.parse(fs.readFileSync(new URL("../data/all_cards.json", import.meta.url), "utf8"));
const db = new Map((data.cards || data).map(c => [c.name, c]));
const find = name => {
  assert.ok(db.has(name), name);
  return db.get(name);
};
function verifyLine(plan, names) {
  const lines = plan.lines.get(names[0]);
  assert.ok(lines.some(path => path.join("/") === names.join("/")), names.join(" -> "));
  for (const paths of plan.lines.values()) {
    assert.ok(paths.length <= 192);
    for (const path of paths) {
      assert.ok(path.length <= 5);
      assert.equal(new Set(path).size, path.length);
    }
  }
  console.log("PASS", names.join(" -> "));
}

const boss = CPU_OPPONENTS.find(c => c.id === "cpu_t6_master_of_chaos");
const main = boss.mainNames.map(find);
const plan = analyzeDeck(main, boss.fusionNames.map(find));
verifyLine(plan, ["Preparation of Rites", "Illusion of Chaos", "Magician's Rod", "Magician's Salvation", "Eternal Soul"]);
verifyLine(plan, ["Magician's Salvation", "Eternal Soul", "Dark Magic Attack"]);
assert.ok(!plan.links.some(l => l.from === "Magician's Rod" && l.to === "The Eye of Timaeus"));
assert.ok(!plan.links.some(l => l.from === "Illusion of Chaos" && l.to === "Red-Eyes Black Dragon"));
const opening = find("Preparation of Rites");
const score = deck => planBonus(plan, opening, "activate", {}, { deck });
assert.ok(score(main) > score(main.filter(c => c.frameType !== "ritual")));
assert.equal(score(main), score(main.slice().reverse()));
assert.ok(score(main) <= 350);
assert.equal(planBonus(plan, opening, "activate", { hasLethalOnBoard: true }, { deck: main }), 0);
console.log("PASS Deck depletion, ordering, lethal and score limits");

const hero = ["A Hero Lives", "Elemental HERO Shadow Mist", "Mask Change", "Elemental HERO Stratos",
  "Elemental HERO Neos", "E - Emergency Call", "Kuriboh", "Change of Heart"];
const heroes = analyzeDeck(hero.map(find));
verifyLine(heroes, ["A Hero Lives", "Elemental HERO Shadow Mist", "Mask Change"]);
verifyLine(heroes, ["E - Emergency Call", "Elemental HERO Stratos", "Elemental HERO Neos"]);
assert.ok(!heroes.links.some(l => l.from === "A Hero Lives" && l.to === "Elemental HERO Neos"));
assert.ok(!heroes.links.some(l => l.to === "Change of Heart" || l.to === "Kuriboh"));
assert.deepEqual(analyzeDeck([]).links, []);
console.log("PASS HERO exclusions and empty decks");

