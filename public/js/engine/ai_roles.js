/**
 * Automatic Card Role Tagger for Yu-Gi-Oh! WCT 2006 HD.
 * Scans card metadata & PSCT text once per card code (cached in Map)
 * across all 14,498 cards — zero hardcoded deck lock-in, ~0ms runtime cost.
 */

const roleCache = new Map();

const KNOWN_CHOKEPOINTS = new Set([
  "Mathmech Circular",
  "Primathmech Alembertian",
  "Tenpai Dragon Paidra",
  "Sangen Kaimen",
  "Sangen Summoning",
  "Numeron Network",
  "Numeron Calling",
  "Junk Speeder",
  "Snake-Eye Ash",
  "Snake-Eyes Poplar",
  "Diabellstar the Black Witch",
  "Brand Fusion",
  "Branded Fusion",
  "Pot of Greed",
  "Graceful Charity",
  "Pot of Prosperity",
  "Pot of Desires",
  "Pot of Extravagance",
  "Reinforcement of the Army",
  "Cynet Mining",
  "Toon Table of Contents",
  "Toon Bookmark",
  "Tuning",
  "Painful Choice",
  "Reasoning",
  "That Grass Looks Greener",
  "Small World",
]);

const KNOWN_HANDTRAPS = new Set([
  "Ash Blossom & Joyous Spring",
  "Infinite Impermanence",
  "Effect Veiler",
  'Maxx "C"',
  "Droll & Lock Bird",
  "Ghost Ogre & Snow Rabbit",
  "Ghost Belle & Haunted Mansion",
  "Nibiru, the Primal Being",
  "Dominus Impulse",
  "Dominus Purge",
  "Dimension Shifter",
  "Mulcharmy Fuwalos",
  "Mulcharmy Purulia",
  "Artifact Lancea",
  "Bystial Magnamhut",
  "Bystial Druiswurm",
  "Skull Meister",
  "D.D. Crow",
]);

const KNOWN_GY_BENEFIT = new Set([
  "Mathmech Sigma",
  "Jet Synchron",
  "Stardust Synchron",
  "Doppelwarrior",
  "Destiny HERO - Malicious",
  "Plaguespreader Zombie",
  "Glow-Up Bulb",
  "Sangan",
  "Witch of the Black Forest",
  "Treeborn Frog",
  "Sinister Serpent",
  "Dandylion",
  "Spore",
  "Harpie Harpist",
  "Grapha, Dragon Lord of Dark World",
  "Snoww, Unlight of Dark World",
  "Broww, Huntsman of Dark World",
  "Photon Jumper",
  "Stardust Illumination",
  "Toon Bookmark",
  "Dotscaper",
  "Edge Imp Chain",
  "Shaddoll Beast",
  "Shaddoll Squamata",
  "Shaddoll Hedgehog",
  "Salamangreat Spinny",
  "Salamangreat Gazelle",
]);

const EMPTY_ROLES = Object.freeze({
  isStarter: false,
  isExtender: false,
  isSearcher: false,
  isDraw: false,
  isHandtrap: false,
  isOmniNegate: false,
  isBoardBreaker: false,
  isFloodgate: false,
  isMultiAttack: false,
  isPiercing: false,
  isGyBenefit: false,
  isRemoval: false,
  isDirectAtkLock: false,
  isLevelMod: false,
  isCostHeavy: false,
  isChokepoint: false,
  isDeckMill: false,
  isSpecialFromDeck: false,
});

export function getCardRoles(card) {
  if (!card) return EMPTY_ROLES;
  const key = card.id || card.artId || card.name;
  if (key && roleCache.has(key)) return roleCache.get(key);

  const name = card.name || "";
  const d = (card.desc || "").toLowerCase();
  const ft = (card.frameType || "").toLowerCase();
  const isSpell = ft === "spell";
  const isTrap = ft === "trap";
  const isMonster = !isSpell && !isTrap;

  const isSearcher =
    d.includes("add 1 ") ||
    d.includes("add up to") ||
    d.includes("add it to your hand") ||
    d.includes("add them to your hand");
  const isDraw =
    d.includes("draw 1") ||
    d.includes("draw 2") ||
    d.includes("draw 3") ||
    d.includes("draw cards");
  const isSpecialFromDeck =
    d.includes("special summon 1 ") && (d.includes("from your deck") || d.includes("from the deck")) ||
    (d.includes("special summon") && d.includes("from your deck"));
  const isDeckMill =
    d.includes("send 1 ") && d.includes("from your deck to the gy");

  const isStarter =
    KNOWN_CHOKEPOINTS.has(name) ||
    isSpecialFromDeck ||
    (isSearcher && (isSpell || d.includes("normal summon") || d.includes("if this card is normal or special summoned")));

  const isExtender =
    isMonster &&
    (d.includes("special summon this card from your hand") ||
      (d.includes("if you control") && d.includes("special summon this card")) ||
      (d.includes("you can special summon this card") && (d.includes("from your hand") || d.includes("from your gy"))));

  const isHandtrap =
    KNOWN_HANDTRAPS.has(name) ||
    (isMonster &&
      d.includes("quick effect") &&
      (d.includes("discard this card") || d.includes("send this card from your hand")) &&
      (d.includes("negate") || d.includes("destroy") || d.includes("banish") || d.includes("draw"))) ||
    (isTrap && d.includes("from your hand") && d.includes("negate"));

  const isOmniNegate =
    d.includes("negate the activation") ||
    (d.includes("negate that effect") && (d.includes("card or effect") || d.includes("spell/trap"))) ||
    (d.includes("when your opponent activates") && d.includes("negate"));

  const isBoardBreaker =
    d.includes("destroy all") ||
    d.includes("banish all") ||
    d.includes("return all") ||
    d.includes("neither player can activate monster effects in response") ||
    d.includes("tribute 1 monster your opponent controls") ||
    d.includes("tribute 2 monsters your opponent controls") ||
    d.includes("tribute 3 monsters") ||
    name === "Dark Ruler No More" ||
    name === "Forbidden Droplet" ||
    name === "Evenly Matched" ||
    name === "Lightning Storm";

  const isFloodgate =
    d.includes("neither player can special summon") ||
    d.includes("your opponent cannot special summon") ||
    d.includes("negate the effects of all face-up") ||
    d.includes("cannot activate") && (isTrap || ft === "spell");

  const isMultiAttack =
    d.includes("can make a second attack") ||
    d.includes("can attack twice") ||
    d.includes("can make up to 2 attacks") ||
    d.includes("can make up to 3 attacks") ||
    d.includes("attack all monsters") ||
    d.includes("additional attack");

  const isPiercing = d.includes("piercing battle damage");

  const isGyBenefit =
    KNOWN_GY_BENEFIT.has(name) ||
    d.includes("if this card is sent to the gy") ||
    d.includes("if this card is sent to the graveyard") ||
    d.includes("if this card is in your gy: you can special summon") ||
    d.includes("if this card is in your graveyard: you can special summon") ||
    (d.includes("you can banish this card from your gy") && (isSearcher || isDraw || d.includes("special summon"))) ||
    (d.includes("if this card is destroyed") && (isSearcher || d.includes("special summon")));

  const isRemoval =
    d.includes("destroy") ||
    d.includes("banish") ||
    d.includes("return it to the hand") ||
    d.includes("return them to the hand") ||
    d.includes("shuffle it into the deck") ||
    d.includes("take control") ||
    d.includes("face-down defense position");

  const isDirectAtkLock = d.includes("cannot attack directly");
  const isLevelMod =
    d.includes("increase or decrease its level") ||
    d.includes("increase its level") ||
    d.includes("decrease its level") ||
    d.includes("becomes level");

  const isCostHeavy =
    d.includes("pay half") ||
    d.includes("discard 2") ||
    d.includes("tribute 1") ||
    d.includes("banish 10") ||
    d.includes("banish 6") ||
    d.includes("send 1 card you control") ||
    isDirectAtkLock;

  const isChokepoint =
    KNOWN_CHOKEPOINTS.has(name) ||
    isSpecialFromDeck ||
    isDraw ||
    (isSearcher && d.includes("from your deck")) ||
    (isDeckMill && d.includes("special summon"));

  const roles = Object.freeze({
    isStarter,
    isExtender,
    isSearcher,
    isDraw,
    isHandtrap,
    isOmniNegate,
    isBoardBreaker,
    isFloodgate,
    isMultiAttack,
    isPiercing,
    isGyBenefit,
    isRemoval,
    isDirectAtkLock,
    isLevelMod,
    isCostHeavy,
    isChokepoint,
    isDeckMill,
    isSpecialFromDeck,
  });

  if (key) roleCache.set(key, roles);
  return roles;
}

/**
 * Returns a discard/send cost adjustment (negative = eager to put in GY).
 * Higher values mean "protect this card in hand/field".
 */
export function getGyDiscardAdjustment(card) {
  const r = getCardRoles(card);
  let adj = 0;
  if (r.isGyBenefit) adj -= 950;
  if (r.isHandtrap) adj += 550;
  if (r.isOmniNegate) adj += 600;
  if (r.isStarter) adj += 500;
  if (r.isBoardBreaker) adj += 480;
  if (r.isDraw) adj += 450;
  return adj;
}

/**
 * Scores how valuable it is to negate/interrupt the top opponent Chain Link.
 * Used for Handtrap choke-point discipline (Ash Blossom, Imperm, Veiler, etc.).
 */
export function evaluateChainThreatScore(topCard) {
  if (!topCard) return 40;
  const name = topCard.name || "";
  if (KNOWN_CHOKEPOINTS.has(name)) return 100;
  const r = getCardRoles(topCard);
  let score = 25;
  if (r.isSpecialFromDeck) score += 60;
  if (r.isDraw) score += 50;
  if (r.isBoardBreaker) score += 55;
  if (r.isOmniNegate) score += 50;
  if (r.isStarter) score += 40;
  if (r.isSearcher) score += 30;
  if (r.isRemoval) score += 30;
  if (r.isFloodgate) score += 45;
  return Math.min(100, score);
}

/**
 * Decides whether a handtrap should fire on the current opponent Chain Link
 * or wait for a real choke-point.
 */
export function shouldFireHandtrapNow(handtrapCard, topCard, engine, player, thresholdDelta = 0) {
  const htName = handtrapCard?.name || "";
  if (htName === 'Maxx "C"' || htName === "Mulcharmy Fuwalos" || htName === "Mulcharmy Purulia") {
    return engine.turnPlayer !== player;
  }
  if (!topCard) return false;
  const threat = evaluateChainThreatScore(topCard);
  const oppHand = (engine.players[1 - player]?.hand || []).length;
  const ownLp = engine.players[player]?.lp || 0;
  const delta = Number.isFinite(Number(thresholdDelta)) ? Number(thresholdDelta) : 0;

  // Always stop lethal threats, low-LP danger, or late-hand plays when opponent is nearly out of cards
  if (ownLp <= 2500 || oppHand <= 1) return threat >= Math.max(25, 35 + Math.min(0, delta));

  // Otherwise hold Ash / Imperm / Veiler / Ghost Belle for high-value choke-points (scaled by tier & adaptation)
  if (htName === "Ash Blossom & Joyous Spring" || htName === "Infinite Impermanence" || htName === "Effect Veiler") {
    const need = Math.max(25, Math.min(75, 55 + delta));
    return threat >= need;
  }
  const need = Math.max(25, Math.min(70, 45 + delta));
  return threat >= need;
}
