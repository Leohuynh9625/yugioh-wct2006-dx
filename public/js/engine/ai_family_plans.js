import { fusionPlanValue } from "./ai_fusion_plans.js";
import { comboPlanValue } from "./ai_combo_plans.js";

const pieces = new Set(["Exodia the Forbidden One", ...["Left Arm", "Right Arm", "Left Leg", "Right Leg"].map(n => n + " of the Forbidden One")]);
const guards = new Set(["Battle Fader", "Swift Scarecrow", "Waboku", "Threatening Roar"]);
export function identifyFamilies(names) {
  const ids = new Set();
  const any = (...keys) => keys.some(key => names.has(key));
  if ([...pieces].every(n => names.has(n))) ids.add("exodia");
  if (names.has("Blue-Eyes White Dragon") && any("Blue-Eyes Alternative White Dragon", "The White Stone of Ancients",
    "The White Stone of Legend", "The Flute of Summoning Dragon", "Kaiser Sea Horse", "Burst Stream of Destruction",
    "Blue-Eyes Chaos MAX Dragon", "The Melody of Awakening Dragon")) ids.add("blueEyes");
  if (names.has("Dark Magician") && any("Dark Magical Circle", "Magician's Rod", "Magicians' Souls", "Eternal Soul",
    "Magical Dimension", "Skilled Dark Magician", "Dark Magic Attack", "Magician Navigation")) ids.add("darkMagician");
  if (any("Polymerization","Miracle Fusion","Fusion Destiny","Mask Change") &&
      [...names.keys()].filter(n => /^(Elemental|Destiny|Vision|Masked|Xtra) HERO /.test(n)).length >= 2) ids.add("hero");
  if (names.has("Cyber Angel Benten") && any("Machine Angel Ritual","Machine Angel Absolute Ritual")) ids.add("cyberAngel");
  if (names.has("Black Rose Dragon") && any("White Rose Dragon","Roxrose Dragon","Basal Rose Shoot")) ids.add("blackRose");
  if (names.has("Infernity Archfiend") && any("Infernity Launcher","Infernity Necromancer")) ids.add("infernity");
  return ids;
}

export function familyValue(plan, card, action, own, board) {
  if (!plan?.families?.size || !card || !own) return 0;
  if (plan.families.has("exodia")) {
    const held = new Set(own.hand.map(c => c.name));
    const part = pieces.has(card.name);
    const exposed = board && !board.ownCount && board.visibleAttack >= own.lp && own.lp > 0;
    const protectedTurn = own.hand.some(c => guards.has(c.name)) ||
      own.backrow.some(s => guards.has(s?.card?.name));
    if (action === "search") {
      if (part && !held.has(card.name)) {
        const wins = [...pieces].every(n => n === card.name || held.has(n));
        return wins ? 50000 : 11000;
      }
      if (exposed && !protectedTurn && guards.has(card.name)) return 30000;
      if (["Sangan","Witch of the Black Forest","Emissary of the Afterlife"].includes(card.name) && !held.has(card.name)) return 1550;
    }
    if (part && ["material","mill","cost","special","summon"].includes(action)) return -30000;
    if (guards.has(card.name) && exposed && own.hand.filter(c => guards.has(c.name)).length === 1 &&
        ["cost","summon","material"].includes(action)) return -6500;
    if (action === "set" && guards.has(card.name) && exposed) return 2500;
    if (action === "activate" && ["Dark Factory of Mass Production","Backup Soldier"].includes(card.name) &&
        own.graveyard.some(c => pieces.has(c.name) && !held.has(c.name))) return 2800;
  }
  return fusionPlanValue(plan,card,action,own,board) + comboPlanValue(plan,card,action,own,board);
}
