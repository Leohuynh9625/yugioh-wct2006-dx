import fs from "node:fs";
import assert from "node:assert/strict";
import { buildCardLookup } from "../public/js/data/presets.js";
import { campaignExpansion } from "../public/js/data/campaign_expansion.js";
import { comboHold, comboPlanValue } from "../public/js/engine/ai_combo_plans.js";

const { byName } = buildCardLookup(JSON.parse(fs.readFileSync(new URL("../data/all_cards.json", import.meta.url))));
const card = n => byName.get(n.toLowerCase());
const cards = (...names) => names.map(card);
function setup(id, family) {
  const spec = campaignExpansion.find(c => c.id.endsWith("_" + id));
  const own = { deck: spec.mainNames.map(card), hand: [], monsters: [], backrow: [], graveyard: [] };
  const board = { ownCount: 1, ownStCount: 0, oppCount: 1, oppStCount: 0, maxOwnAtk: 2400, maxOppAtk: 1700 };
  const plan = { families: new Set([family]) };
  return { own, board, hold: name => comboHold(plan, card(name), own, board, false, false),
    value: (name, action) => {
      assert.ok(spec.mainNames.includes(name) || spec.fusionNames.includes(name), name);
      return comboPlanValue(plan, card(name), action, own, board);
    } };
}
{
  const { own, board, value } = setup("alexis_rhodes", "cyberAngel");
  const benten = "Cyber Angel Benten", idaten = "Cyber Angel Idaten";
  const basic = "Machine Angel Ritual", exact = "Machine Angel Absolute Ritual";
  own.hand = cards(benten);
  assert.ok(value(basic,"search") > value(exact,"search"));
  own.graveyard = cards("Cyber Petit Angel","Manju of the Ten Thousand Hands");
  assert.ok(value(basic,"search") < value(exact,"search"));
  assert.ok(value(benten,"material") > value(idaten,"material"));
  board.maxOppAtk = 3100;
  assert.ok(value(benten,"material") < value(idaten,"material"));
  own.deck = cards(basic);
  assert.ok(value(benten,"material") <= 0);
  assert.equal(value(benten,"cost"), 0);
}
{
  const { own, board, hold, value } = setup("akiza_izinski", "blackRose");
  const rose = "Black Rose Dragon";
  assert.equal(hold(rose),true);
  board.maxOppAtk = 3300;
  assert.equal(hold(rose),false);
  board.ownStCount = 1;
  assert.equal(hold(rose),true);
  own.backrow = [{ faceDown: true, card: card("Basal Rose Shoot") }];
  assert.equal(hold(rose),false);
  board.oppStCount = 2;
  assert.ok(value(rose,"special") > 0);
  board.hasLethalOnBoard = true;
  assert.equal(hold(rose),true);
  assert.equal(value(rose,"special"),0);
}
{
  const { own, board, value, hold } = setup("kalin_kessler", "infernity");
  const arch = "Infernity Archfiend", necro = "Infernity Necromancer", launcher = "Infernity Launcher";
  own.backrow = [{ card: card(launcher) }];
  assert.ok(value(arch,"mill") > value(necro,"mill"));
  own.graveyard = cards(arch);
  assert.ok(value(necro,"mill") > value(arch,"mill"));
  assert.equal(hold(launcher),false);
  own.graveyard.push(card(necro));
  assert.ok(value(necro,"revive") > value(arch,"revive"));
  board.ownCount = 4;
  assert.ok(value(necro,"revive") < value(arch,"revive"));
  own.backrow = [];
  assert.ok(value(launcher,"search") > 0);
  own.graveyard = cards("Infernity Mirage");
  assert.equal(value(launcher,"search"), 0);
  own.hand = cards(launcher);
  assert.equal(value(arch,"revive"),0);
}
assert.equal(comboPlanValue({},card("Cyber Angel Benten"),"material",{}),0);
console.log("PASS DX ritual tribute and exact levels, Black Rose field trade, Infernity recovery and fallback");
