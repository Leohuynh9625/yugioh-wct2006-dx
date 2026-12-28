import fs from "node:fs";
import assert from "node:assert/strict";
import { buildCardLookup, CPU_OPPONENTS, resolveNamesToCards } from "../public/js/data/presets.js";
import { OcgMessageType as M, OcgLocation as L } from "../public/js/engine/ocg_engine.js";
import { analyzeDeck } from "../public/js/engine/ai_deck_plan.js";
import { chooseOcgAiResponse as choose } from "../public/js/engine/ocg_ai.js";

const { byName, byId } = buildCardLookup(JSON.parse(fs.readFileSync(new URL("../data/all_cards.json",import.meta.url))));
const card = n => { const c = byName.get(n.toLowerCase()); assert.ok(c,n); return c; };
const empty = () => ({hand:[],deck:[],graveyard:[],monsters:[],backrow:[],lp:8000,fusionDeck:[]});
function fixture(names, family) {
  const plan = analyzeDeck(names.map(card));
  assert.ok(plan.families.has(family),family);
  return {players:[empty(),empty()], aiPlans:[plan], turnPlayer:0, turn:3, phase:"MAIN1", aiSearchMs:0,
    runtime:{toWctCard:code=>byId.get(code)}, isMonsterCard:c=>!["spell","trap"].includes(c.frameType),
    getStat(side,zone,key){return this.players[side].monsters[zone]?.card[key];}};
}
const option = (name,location) => ({location,controller:0,sequence:0,code:card(name).id});
function pick(e,names,hint=506,location=L.DECK){
  e.lastSelectMsgCode=hint;
  const res=choose(e,{type:M.SELECT_CARD,player:0,selects:names.map(n=>option(n,location)),min:1,max:1});
  return names[res.indicies[0]];
}
const parts=["Exodia","Left Leg of","Right Leg of","Left Arm of","Right Arm of"].map(n=>n+" the Forbidden One");
{
  const e=fixture(parts,"exodia"), own=e.players[0];
  own.lp=900;
  e.players[1].monsters=[{card:card("Dark Magician"),pos:"ATK"},{faceDown:true,get card(){throw Error("hidden");}}];
  const options=[parts[1],"Battle Fader"];
  assert.equal(pick(e,options),"Battle Fader");
  own.hand=parts.filter(n=>n!==parts[1]).map(card);
  assert.equal(pick(e,options),parts[1]);
  own.hand=[];
  e.players[1].monsters[0].pos="DEF";
  assert.equal(pick(e,options),parts[1]);
}
{
  const e=fixture(["Cyber Angel Benten","Machine Angel Ritual"],"cyberAngel");
  const own=e.players[0];
  own.deck=[card("Cyber Angel Idaten")];
  const selects=["Summoned Skull","Cyber Angel Benten"].map(n=>({...option(n,L.HAND),amount:6}));
  const p={type:M.SELECT_SUM,player:0,amount:6,min:1,max:1,select_max:0,selects};
  assert.deepEqual(choose(e,p).indicies,[1]);
  selects[1].location=L.GRAVE;
  assert.deepEqual(choose(e,p).indicies,[0]);
  selects[1].location=L.HAND;
  selects[1].amount=4;
  assert.deepEqual(choose(e,p).indicies,[0]);
}
{
  const e=fixture(["Infernity Archfiend","Infernity Necromancer"],"infernity");
  const names=["Infernity Archfiend","Infernity Necromancer"];
  e.players[0].graveyard=names.map(card);
  assert.equal(pick(e,names,509,L.GRAVE),names[1]);
}
{
  const e=fixture(["Dark Magician","Dark Magical Circle"],"darkMagician");
  e.players[0].graveyard=[card("Dark Magician")];
  e.players[0].backrow=[{card:card("Dark Magical Circle")}];
  assert.equal(pick(e,["Dark Magic Attack","Eternal Soul"]),"Eternal Soul");
}
{
  const e=fixture(["Blue-Eyes White Dragon","Blue-Eyes Alternative White Dragon"],"blueEyes");
  e.players[0].hand=[card("Blue-Eyes White Dragon")];
  assert.equal(pick(e,["Alexandrite Dragon","Blue-Eyes Alternative White Dragon"]),"Blue-Eyes Alternative White Dragon");
}
{
  const e=fixture(["Elemental HERO Shadow Mist","Masked HERO Dark Law","Mask Change"],"hero");
  e.players[0].fusionDeck=[card("Masked HERO Dark Law")];
  e.players[0].hand=[card("Mask Change")];
  assert.equal(pick(e,["Elemental HERO Neos","Elemental HERO Shadow Mist"]),"Elemental HERO Shadow Mist");
}
{
  const e=fixture(["Black Rose Dragon","White Rose Dragon"],"blackRose");
  const rose=card("Black Rose Dragon");
  const p={type:M.SELECT_EFFECTYN,player:0,location:L.MZONE,code:rose.id};
  e.players[0].monsters=[{card:rose,pos:"ATK"}];
  assert.equal(choose(e,p).yes,false);
  e.players[1].monsters=[{card:card("Blue-Eyes White Dragon"),pos:"ATK"}];
  assert.equal(choose(e,p).yes,true);
}
const counts={};
for(const cpu of CPU_OPPONENTS){
  const plan=analyzeDeck(resolveNamesToCards(byName,cpu.mainNames||[]),resolveNamesToCards(byName,cpu.fusionNames||[]));
  for(const family of plan.families) counts[family]=(counts[family]||0)+1;
}
console.log("PASS seven families via chooseOcgAiResponse. Campaign matches",counts);

{
  const ids=["Dark Magician","Dark Magical Circle","Eternal Soul","Pot of Greed","Upstart Goblin"];
  const e=fixture(ids,"darkMagician");
  const spells=ids.slice(-2);
  e.players[0].hand=spells.map(card);
  e.players[0].deck=ids.map(card);
  const p={type:M.SELECT_IDLECMD,player:0,activates:spells.map(n=>option(n,L.HAND)),summons:[],special_summons:[],
    spell_sets:[],monster_sets:[],pos_changes:[],to_ep:true};
  const first=choose(e,p);
  assert.equal(first.index,0);
  const second=fixture(ids,"darkMagician");
  second.players=e.players;
  second.arenaInterrupted=[new Set([spells[0]]),new Set()];
  assert.equal(choose(second,p).index,1);
  console.log("PASS switch to another legal starter after negation");
}
