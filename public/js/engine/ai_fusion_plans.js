// Additive preferences for legal engine prompts. No opponent zones or deck order.
const BE = "Blue-Eyes White Dragon", ALT = "Blue-Eyes Alternative White Dragon";
const ANCIENTS = "The White Stone of Ancients", LEGEND = "The White Stone of Legend";
const FLUTE = "The Flute of Summoning Dragon", LORD = "Lord of D.";
const DM = "Dark Magician", CIRCLE = "Dark Magical Circle", SOUL = "Eternal Soul";
const ROD = "Magician's Rod", SOULS = "Magicians' Souls", DRAGOON = "Red-Eyes Dark Dragoon";
const MIST = "Elemental HERO Shadow Mist", LAW = "Masked HERO Dark Law";
const POLY = "Polymerization", MIRACLE = "Miracle Fusion", KING = "King of the Swamp";
const MAL = "Destiny HERO - Malicious", DPE = "Destiny HERO - Destroyer Phoenix Enforcer";
const named = name => c => c?.name === name;
const hero = c => /^(Elemental|Destiny|Vision|Masked|Xtra) HERO /.test(c?.name);
const destiny = c => c?.name?.startsWith("Destiny HERO - ");
const has = cards => name => cards.some(named(name));
const single = (cards, name) => cards.filter(named(name)).length === 1;

function blueEyes(name, { hand, deck, held, up, gy, inDeck, board, action }) {
  const liveStone = name === ANCIENTS && deck.some(c => c.name?.startsWith("Blue-Eyes ") && c.frameType !== "ritual" && c.name !== ALT);
  const pair = (name === BE && held(ALT)) || (name === ALT && held(BE));
  if (action === "cost" || action === "mill") {
    if (liveStone || (name === LEGEND && inDeck(BE))) return 2700;
    if (action === "cost" && pair && single(hand, name)) return -2100;
    if (name === BE && !gy(BE) && (held("Return of the Dragon Lords") ||
        (held("Chaos Form") && (held("Blue-Eyes Chaos MAX Dragon") || held("Blue-Eyes Chaos Dragon"))))) return 1250;
    if (name === "Blue-Eyes Jet Dragon" && (gy(BE) || up(BE))) return 1100;
  }
  if (action === "search") {
    if (pair) return 3400;
    if ((name === LORD && held(FLUTE) && held(BE)) || (name === BE && held(FLUTE) && (held(LORD) || up(LORD)))) return 2200;
    if (name === "Blue-Eyes Chaos MAX Dragon" && ((held("Advanced Ritual Art") && inDeck(BE)) ||
        (held("Chaos Form") && (held(BE) || gy(BE))))) return 2800;
    if (liveStone && (held("The Melody of Awakening Dragon") || held("Dictator of D."))) return 1350;
  }
  if (action === "summon") {
    if (name === LORD && held(FLUTE) && held(BE)) return 1600;
    if (name === "Kaiser Sea Horse" && held(BE)) return 520;
    if (name === "Sage with Eyes of Blue" && (inDeck(ANCIENTS) || inDeck(LEGEND))) return 1100;
  }
  if (action === "special" && name === ALT && held(BE)) return 1500;
  if (action === "activate") {
    if (name === FLUTE && up(LORD) && held(BE)) return 1600;
    if (name === "The Melody of Awakening Dragon" && inDeck(BE) && inDeck(ALT)) return 1200;
    if (name === "Return of the Dragon Lords" && gy(BE)) return 850;
  }
  if (action === "revive" && name === BE && (held("Burst Stream of Destruction") && board.oppCount || held("Ultimate Fusion"))) return 1700;
  return 0;
}

function magician(name, { hand, field, held, up, gy, inDeck, extra, ready, board, action }) {
  const access = held(DM) || gy(DM);
  const summon = ready(SOUL) || held(SOUL) || (held(SOULS) && inDeck(DM));
  const circle = held(CIRCLE) || up(CIRCLE);
  const dragoon = extra(DRAGOON) && [DM,"Red-Eyes Black Dragon"].every(n => held(n) || up(n) || inDeck(n));
  if (action === "search") {
    if (name === CIRCLE && !up(CIRCLE) && summon) return 3300;
    if (name === SOUL && !ready(SOUL) && access) return circle ? 3500 : 2100;
    if (name === SOULS && inDeck(DM) && !access) return 2500;
    if (name === DM && (held("Magician Navigation") || ready("Magician Navigation"))) return 2700;
    if (name === "Dark Magic Attack" && up(DM) && board.oppStCount) return 2400;
  }
  if (action === "mill" && name === DM && !gy(DM) && (summon || circle)) return 2200;
  if (action === "cost" && single(hand, name)) {
    if (name === DM && ready(SOUL) && !gy(DM) && !ready("Magician Navigation")) return 1300;
    if ((name === CIRCLE && summon && !up(CIRCLE)) || (name === SOUL && !ready(SOUL) && access)) return -1700;
  }
  if (action === "summon") {
    if (name === ROD && [CIRCLE, SOUL, "Soul Servant", "Magician's Salvation"].some(inDeck)) return 1300;
    if (name === "Skilled Dark Magician" && inDeck(DM) && hand.some(c => c.frameType === "spell")) return 800;
  }
  if (action === "activate") {
    if (name === "Red-Eyes Fusion" && dragoon) return 1750;
    if (name === CIRCLE && !up(CIRCLE) && summon) return 1500;
    if (name === SOUL && access && up(CIRCLE) && (board.oppCount || board.oppStCount)) return 1250;
    if (name === "Magical Dimension" && held(DM) && field.some(c => c.race === "Spellcaster") && board.oppCount) return 900;
  }
  if (action === "set" && name === SOUL && access && !ready(SOUL)) return 1000;
  if ((action === "special" || action === "revive") && name === DM && up(CIRCLE) && (board.oppCount || board.oppStCount)) return 2200;
  if (action === "special" && name === DRAGOON && extra(DRAGOON)) return 2200;
  return 0;
}

const recipes = [
  ["Flame Wingman", "Avian", "Burstinatrix"],
  ["Thunder Giant", "Sparkman", "Clayman"],
  ["Rampart Blaster", "Burstinatrix", "Clayman"],
  ["Mudballman", "Bubbleman", "Clayman"],
  ["Shining Flare Wingman", "Flame Wingman", "Sparkman"],
].map(names => names.map(n => "Elemental HERO " + n));

function heroPlan(card, { hand, deck, field, grave, held, up, gy, ready, inDeck, extra, action }) {
  const name = card.name;
  const mask = extra(LAW) && (held("Mask Change") || ready("Mask Change"));
  const liveMist = name === MIST && deck.some(c => hero(c) && c.name !== MIST);
  // A mill consumes one of the remaining copies. A discard does not.
  const liveMalicious = name === MAL && !gy(MAL) &&
    deck.filter(named(MAL)).length > (action === "mill" ? 1 : 0);
  if (action === "mill" || action === "material" || action === "cost") {
    if (liveMalicious) return 2600;
    if (liveMist && action !== "cost") return 1700;
    if (action === "cost" && name === MIST && mask && single(hand, MIST)) return -2100;
    if (liveMist) return 1500;
  }
  if (action === "special" && name === DPE && extra(DPE)) return 2700;
  if (action === "special" && name === LAW && extra(LAW)) return 2500;
  if (action === "activate" && name === "Fusion Destiny" && extra(DPE)) {
    const pool = [...hand, ...deck, ...field];
    if (pool.some((a,i) => hero(a) && a.level >= 6 && pool.some((b,j) => i !== j && destiny(b)))) return 1250;
  }
  if (action === "activate" && name === "Mask Change" && up(MIST) && extra(LAW)) return 1500;
  if (name === MIST && (mask || (extra(LAW) && inDeck("Mask Change") && ["special","revive"].includes(action)))) {
    if (action === "search" || action === "revive" || action === "special") return 3100;
    if (action === "summon") return 1400;
  }
  if (action === "summon" || action === "special") {
    if (name === "Elemental HERO Stratos" && deck.some(hero)) return 1150;
    if (name === "Elemental HERO Blazeman" && !held(POLY) && inDeck(POLY)) return 1200;
    if (name === "Vision HERO Vyon" && inDeck(MAL) && deck.filter(named(MAL)).length > 1) return 1300;
  }
  // Polymerization and Miracle Fusion draw on different material pools.
  const available = recipes.filter(([target]) => extra(target));
  const sunrise = extra("Elemental HERO Sunrise");
  const zero = extra("Elemental HERO Absolute Zero");
  const neos = extra("Elemental HERO Brave Neos");
  if (!available.length && !sunrise && !zero && !neos) return 0;
  const poly = [...hand, ...field], miracle = [...grave, ...field];
  const pair = (first,second) => {
    const a = first.name, b = second.name;
    if (sunrise && hero(first) && hero(second) && first.attribute && second.attribute && first.attribute !== second.attribute) return true;
    if (zero && ((hero(first) && second.attribute === "WATER") || (hero(second) && first.attribute === "WATER"))) return true;
    if (neos && ((a === "Elemental HERO Neos" && second.level > 0 && second.level <= 4 && second.frameType === "effect") ||
        (b === "Elemental HERO Neos" && first.level > 0 && first.level <= 4 && first.frameType === "effect"))) return true;
    return available.some(([,x,y]) =>
      (a === x && (b === y || b === KING)) || (a === y && (b === x || b === KING)) || (a === KING && (b === x || b === y)));
  };
  const complete = pool => pool.some((a,i) => pool.some((b,j) => i !== j && pair(a,b)));
  if (action === "activate") {
    if (name === MIRACLE && complete(miracle)) return 1400;
    if (name === POLY && complete(poly)) return 1250;
    if (name === KING && inDeck(POLY) && !held(POLY) && complete(poly.filter(c => c.name !== KING))) return 1100;
  }
  if (action === "search" && held(POLY) && !complete(poly) && poly.some(c => pair(card,c))) return 3000;
  if (action === "cost" && held(POLY) && complete(poly) && single(poly,name) &&
      !complete(poly.filter(c => c.name !== name))) return -1800;
  if (action === "mill" && held(MIRACLE) && !complete(miracle) && miracle.some(c => pair(card,c))) return 1900;
  return 0;
}

export function fusionPlanValue(plan, card, action, own, board = {}) {
  const families = plan?.families;
  if (!card?.name || !own || !families?.size || board?.hasLethalOnBoard) return 0;
  const { hand = [], deck = [], graveyard: grave = [], fusionDeck = [] } = own;
  const held = has(hand);
  if (action === "search" && held(card.name)) return 0;
  const field = (own.monsters || []).filter(s => s?.card && !s.faceDown).map(s => s.card);
  const back = (own.backrow || []).filter(s => s?.card);
  const state = { hand, deck, field, grave, held, inDeck: has(deck), gy: has(grave), extra: has(fusionDeck),
    up: has([...field, ...back.filter(s => !s.faceDown).map(s => s.card)]), ready: has(back.map(s => s.card)),
    board: board || {}, action };
  return (families.has("blueEyes") && blueEyes(card.name,state)) ||
    (families.has("darkMagician") && magician(card.name,state)) ||
    (families.has("hero") && heroPlan(card,state)) || 0;
}
