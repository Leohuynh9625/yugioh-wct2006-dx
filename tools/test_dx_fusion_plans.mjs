import assert from "node:assert/strict";
import fs from "node:fs";
import { buildCardLookup } from "../public/js/data/presets.js";
import { fusionPlanValue } from "../public/js/engine/ai_fusion_plans.js";

const { byName } = buildCardLookup(JSON.parse(fs.readFileSync(new URL("../data/all_cards.json", import.meta.url))));
function card(name) {
  const c = byName.get(name.toLowerCase());
  assert.ok(c, name);
  return c;
}
const fixture = (family, { hand=[], deck=[], field=[], back=[], set=[], gy=[], extra=[] }={}) => {
  const plan = { families: new Set([family]) };
  const own = {
    hand: hand.map(card), deck: deck.map(card), graveyard: gy.map(card), fusionDeck: extra.map(card),
    monsters: field.map(n => ({ card: card(n), faceDown: false })),
    backrow: [...back.map(n => ({ card: card(n) })), ...set.map(n => ({ card:card(n), faceDown:true }))],
  };
  return (name, action, board={}) => {
    const restricted = new Proxy(board, { get(target,key) {
      assert.ok(["hasLethalOnBoard","oppStCount","oppCount"].includes(key), String(key));
      return target[key];
    } });
    const score = fusionPlanValue(plan,card(name),action,own,restricted);
    own.deck.reverse();
    assert.equal(fusionPlanValue(plan,card(name),action,own,restricted),score);
    return score;
  };
};
const BE="Blue-Eyes White Dragon", ALT="Blue-Eyes Alternative White Dragon";
const STONE="The White Stone of Ancients", LORD="Lord of D.", FLUTE="The Flute of Summoning Dragon";
const DM="Dark Magician", CIRCLE="Dark Magical Circle", SOUL="Eternal Soul";
const AV="Elemental HERO Avian", BURST="Elemental HERO Burstinatrix", WING="Elemental HERO Flame Wingman";
const POLY="Polymerization", MIRACLE="Miracle Fusion", MIST="Elemental HERO Shadow Mist";
const MAL="Destiny HERO - Malicious", FD="Fusion Destiny", DPE="Destiny HERO - Destroyer Phoenix Enforcer";
const score = fixture("blueEyes",{ hand:[BE,ALT,STONE], deck:[BE,ALT] });
assert.ok(score(STONE,"cost")>0 && score(BE,"cost")<0);
assert.equal(fixture("blueEyes",{deck:[ALT]})(STONE,"mill"),0);
assert.ok(fixture("blueEyes",{hand:[BE]})(ALT,"search")>0);
assert.equal(fixture("blueEyes")(ALT,"search"),0);
assert.ok(fixture("blueEyes",{hand:[BE,FLUTE]})(LORD,"summon")>0);
assert.equal(fixture("blueEyes",{hand:[FLUTE]})(LORD,"summon"),0);
assert.ok(fixture("blueEyes",{hand:["Advanced Ritual Art"],deck:[BE]})("Blue-Eyes Chaos MAX Dragon","search")>0);
assert.equal(fixture("blueEyes",{hand:["Advanced Ritual Art"]})("Blue-Eyes Chaos MAX Dragon","search"),0);
assert.ok(fixture("darkMagician",{hand:[CIRCLE],gy:[DM]})(SOUL,"search")>0);
assert.ok(fixture("darkMagician",{set:[SOUL],gy:[DM]})(CIRCLE,"activate")>0);
assert.ok(fixture("darkMagician",{back:[CIRCLE]})(DM,"revive",{oppCount:1})>0);
assert.equal(fixture("darkMagician",{set:[CIRCLE]})(DM,"revive",{oppCount:1}),0);
assert.equal(fixture("darkMagician",{back:[CIRCLE]})(DM,"revive",{oppCount:0}),0);
const dragoon={deck:[DM,"Red-Eyes Black Dragon"],extra:["Red-Eyes Dark Dragoon"]};
assert.ok(fixture("darkMagician",dragoon)("Red-Eyes Fusion","activate")>0);
assert.equal(fixture("darkMagician",{...dragoon,deck:[DM]})("Red-Eyes Fusion","activate"),0);
assert.ok(fixture("hero",{hand:[AV,POLY],extra:[WING]})(BURST,"search")>0);
assert.equal(fixture("hero",{hand:[AV,POLY]})(BURST,"search"),0);
assert.ok(fixture("hero",{hand:[AV,BURST,POLY],extra:[WING]})(AV,"cost")<0);
assert.equal(fixture("hero",{hand:[AV],gy:[BURST],extra:[WING]})(POLY,"activate"),0);
assert.ok(fixture("hero",{field:[AV],gy:[BURST],extra:[WING]})(MIRACLE,"activate")>0);
assert.ok(fixture("hero",{hand:[MIRACLE],gy:[BURST],extra:[WING]})(AV,"mill")>0);
assert.ok(fixture("hero",{hand:["Mask Change"],extra:["Masked HERO Dark Law"]})(MIST,"summon")>0);
assert.equal(fixture("hero",{hand:["Mask Change"]})(MIST,"summon"),0);
assert.ok(fixture("hero",{deck:[MAL,"Destiny HERO - Denier"],extra:[DPE]})(FD,"activate")>0);
assert.equal(fixture("hero",{deck:[MAL],extra:[DPE]})(FD,"activate"),0);
assert.ok(fixture("hero",{hand:[MAL],deck:[MAL]})(MAL,"cost")>0);
assert.equal(fixture("hero",{hand:[MAL]})(MAL,"cost"),0);
assert.equal(fixture("hero",{deck:[MAL]})(MAL,"mill"),0);
assert.ok(fixture("hero",{deck:[MAL,MAL]})(MAL,"mill")>0);
assert.ok(fixture("hero",{hand:[MIST,AV],extra:["Elemental HERO Sunrise"]})(POLY,"activate")>0);
assert.equal(fixture("hero",{hand:[MIST,MIST],extra:["Elemental HERO Sunrise"]})(POLY,"activate"),0);
assert.ok(fixture("hero",{gy:[MIST,"Elemental HERO Liquid Soldier"],extra:["Elemental HERO Absolute Zero"]})(MIRACLE,"activate")>0);
assert.equal(score(STONE,"cost",{hasLethalOnBoard:true}),0);
assert.equal(fixture("other",{deck:[BE]})(STONE,"mill"),0);
console.log("PASS Blue-Eyes, Dark Magician and HERO: live resources, missing pieces, privacy, deck-order invariance and lethal guard");
