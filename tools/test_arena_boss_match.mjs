import assert from "node:assert/strict";
import fs from "node:fs";
import { CPU_OPPONENTS, buildCardLookup, resolveNamesToCards } from "../public/js/data/presets.js";
import { matchBossToDeck } from "../public/js/data/boss_match.js";

const { byId, byName } = buildCardLookup(JSON.parse(fs.readFileSync(new URL("../data/all_cards.json", import.meta.url), "utf8")));
const ids = names => resolveNamesToCards(byName, names).map(c => c.id);
const match = (deck, glitchBossDeck) => matchBossToDeck(deck, { byId, cpuOpponents: CPU_OPPONENTS, glitchBossDeck });
const bosses = CPU_OPPONENTS.filter(cpu => cpu.avatarId && !cpu.isGlitchBoss);
for (const cpu of bosses) {
  const deck = { name: "Imported", mainIds: ids(cpu.mainNames), fusionIds: ids(cpu.fusionNames) };
  assert.equal(match({ ...deck, bossId: cpu.id }).id, cpu.id, cpu.name + " preset");
  assert.equal(match(deck).id, cpu.id, cpu.name + " imported");
}
const unknown = {
  name: "Toon Blue-Eyes",
  mainIds: ids(["Mystical Space Typhoon", "Mirror Force", "Dark Hole", "Monster Reborn"]),
  fusionIds: ids(["Accesscode Talker"]),
  bossOverride: "seto-kaiba",
  avatarId: "maximillion-pegasus",
};
assert.ok(match(unknown).isGlitchBoss, "Unrelated deck name, tech card and stale override cannot force a match");
const fire = { mainIds: ids(["Salamangreat Gazelle", "Salamangreat Spinny", "Salamangreat Circle"]) };
assert.equal(match(fire).avatarId, "soulburner");
assert.equal(match({mainIds: ids(["Toon World", "Toon Kingdom", "Toon Table of Contents"])}).avatarId, "maximillion-pegasus");
assert.ok(match(fire, fire).isGlitchBoss, "Custom Glitch deck");
assert.ok(match({ ...fire, isGlitchBoss: true }).isGlitchBoss, "Explicit Glitch preset");
console.log(`PASS: ${bosses.length} campaign avatars, imported decks, archetypes and Glitch fallback`);
