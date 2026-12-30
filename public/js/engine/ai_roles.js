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

const KNOWN_BATTLE_HANDTRAPS = new Set([
  "Kuriboh",
  "Sphere Kuriboh",
  "Rainbow Kuriboh",
  "Kuriphoton",
  "Battle Fader",
  "Swift Scarecrow",
  "Gorz the Emissary of Darkness",
  "Tragoedia",
  "Speedroid Menko",
  "Mahaama the Fairy Dragon",
  "Construction Train Signal Red",
  "Numeron Wall",
  "Arcana Force XIV - Temperance",
  "Honest",
  "Dark Honest",
  "Blackwing - Kalut the Moon Shadow",
  "Bujingi Crane",
]);

const KNOWN_HANDTRAPS = new Set([
  "Ash Blossom & Joyous Spring",
  "Infinite Impermanence",
  "Effect Veiler",
  'Maxx "C"',
  "Droll & Lock Bird",
  "Ghost Ogre & Snow Rabbit",
  "Ghost Belle & Haunted Mansion",
  "Ghost Mourner & Moonlit Chill",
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
  "Herald of Orange Light",
  "Herald of Green Light",
  "Herald of Purple Light",
  "PSY-Framegear Gamma",
  "PSY-Framegear Delta",
  "PSY-Framegear Epsilon",
  "Fantastical Dragon Phantazmay",
  "Chaos Hunter",
  'Retaliating "C"',
  'Contact "C"',
  "Token Collector",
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
  isBattleHandtrap: false,
  isHandOnlyEngine: false,
  isFlip: false,
  isBattleSafe: false,
  isFloater: false,
  isOmniNegate: false,
  isQuickProtection: false,
  isQuickDisruption: false,
  isMaterialBonus: false,
  isGyRecovery: false,
  isSelfWipeDelayed: false,
  isAttackFloodgate: false,
  isBoardBreaker: false,
  isFloodgate: false,
  isMultiAttack: false,
  isPiercing: false,
  isGyBenefit: false,
  isRemoval: false,
  isDirectAtkLock: false,
  isBattlePhaseLock: false,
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

  const isFlip =
    isMonster &&
    (d.includes("flip:") ||
      d.includes("when this card is flipped face-up") ||
      d.includes("if this card is flipped face-up"));

  const isBattleSafe =
    isMonster &&
    (d.includes("cannot be destroyed by battle") ||
      d.includes("take no battle damage from battles involving this card"));

  const isBattleHandtrap =
    KNOWN_BATTLE_HANDTRAPS.has(name) ||
    (isMonster &&
      !isFlip &&
      /(?:when an opponent's monster declares a (?:direct )?attack|during damage calculation[^.]*(?:discard|send) this card from your hand)/i.test(d) &&
      /(?:special summon this card from your hand|end the battle phase|take no battle damage|battle damage [^.]{0,35}becomes 0|gains atk)/i.test(d));

  const isHandtrap =
    KNOWN_HANDTRAPS.has(name) ||
    (!isBattleHandtrap &&
      isMonster &&
      (d.includes("quick effect") ||
        d.includes("during either player's turn") ||
        d.includes("during your opponent's turn") ||
        d.includes("when your opponent activates")) &&
      (d.includes("discard this card") ||
        d.includes("send this card from your hand") ||
        d.includes("tribute this card from your hand")) &&
      (d.includes("negate") ||
        d.includes("destroy") ||
        d.includes("banish") ||
        d.includes("draw") ||
        d.includes("cannot special summon") ||
        d.includes("cannot banish"))) ||
    (isTrap && d.includes("from your hand") && d.includes("negate"));

  const hasHandAction =
    isMonster &&
    !isHandtrap &&
    !isBattleHandtrap &&
    (/(?:you can (?:discard|reveal) this card|send this card from your hand to the (?:gy|graveyard)|discard this card to the (?:gy|graveyard)|if this card is in your hand:\s*you can (?!special summon this card))/i.test(d) ||
      (d.includes("to your opponent's field") && d.includes("tribut")));
  const hasFieldOrSummonPayoff =
    isFlip ||
    /(?:when|if) this card is normal(?: or special)? summoned|while this card is face-up|once per turn:\s*you can (?!discard this card)|\(quick effect\):\s*you can (?!discard this card|send this card from your hand)/i.test(d);
  const isHandOnlyEngine = hasHandAction && !hasFieldOrSummonPayoff;

  const isOmniNegate =
    d.includes("negate the activation") ||
    (d.includes("negate that effect") && (d.includes("card or effect") || d.includes("spell/trap"))) ||
    (d.includes("when your opponent activates") && d.includes("negate"));

  const isQuickProtection =
    isMonster &&
    (d.includes("unaffected by") ||
      d.includes("cannot be destroyed by card effects") ||
      d.includes("cannot be targeted by your opponent's card effects") ||
      d.includes("neither player can target this card") ||
      (/\(quick effect\)|during either player's turn/i.test(d) &&
        /unaffected by|cannot be destroyed by battle or card effects|cannot be destroyed by card effects/i.test(d)));

  const isQuickDisruption =
    isMonster &&
    !isHandtrap &&
    !isBattleHandtrap &&
    /\(quick effect\)|during either player's turn/i.test(d) &&
    /\b(destroy|banish|return|shuffle|face-down defense|take control|attach|negate|send 1)\b/i.test(d);

  const isMaterialBonus =
    isMonster &&
    (/detached from an xyz monster[^.]*:/i.test(d) ||
      /an xyz monster whose original [^.]* has this card as material gains this effect/i.test(d) ||
      /a (?:synchro|link|fusion|xyz) monster that used this card as material/i.test(d) ||
      /if this card is sent to the (?:gy|graveyard) as (?:synchro|link|fusion) material/i.test(d) ||
      /if this card is tributed:/i.test(d));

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
    d.includes("cards sent to the gy are banished instead") ||
    d.includes("any card sent to the gy is banished instead") ||
    (d.includes("cannot activate") && (isTrap || ft === "spell"));

  const isAttackFloodgate =
    (isSpell || isTrap || isMonster) &&
    (name === "Swords of Revealing Light" ||
      name === "Gravity Bind" ||
      name === "Level Limit - Area B" ||
      name === "Messenger of Peace" ||
      name === "Mystic Mine" ||
      name === "Wall of Revealing Light" ||
      name === "Screen of Red" ||
      /monsters your opponent controls cannot declare an attack|your opponent's monsters cannot attack|cannot declare an attack while this card is face-up/i.test(d));

  const isSelfWipeDelayed =
    /during the end phase[^.]*destroy (?:those monsters|all monsters you control)/i.test(d);

  const isBattlePhaseLock =
    /cannot conduct your battle phase/i.test(d);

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

  const isFloater =
    isMonster &&
    (isGyBenefit ||
      /(?:destroyed by battle|when this card is destroyed|if this card on the field is destroyed)[^.]*(?:special summon|add 1|draw \d|take no battle damage|destroy 1)/i.test(d));

  const isGyRecovery =
    isGyBenefit ||
    /special summon this card \(?from your (?:hand or )?(?:gy|graveyard)\)?/i.test(d) ||
    /if this card is in (?:your|the) (?:gy|graveyard)[^:]*:/i.test(d) ||
    /you can banish this card from your (?:gy|graveyard)/i.test(d);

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
    isBattleHandtrap,
    isHandOnlyEngine,
    isFlip,
    isBattleSafe,
    isFloater,
    isOmniNegate,
    isQuickProtection,
    isQuickDisruption,
    isMaterialBonus,
    isGyRecovery,
    isSelfWipeDelayed,
    isAttackFloodgate,
    isBoardBreaker,
    isFloodgate,
    isMultiAttack,
    isPiercing,
    isGyBenefit,
    isRemoval,
    isDirectAtkLock,
    isBattlePhaseLock,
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
  if (r.isHandOnlyEngine) adj += 150;
  if (r.isOmniNegate) adj += 600;
  if (r.isStarter) adj += 500;
  if (r.isBoardBreaker) adj += 480;
  if (r.isDraw) adj += 450;
  return adj;
}

/**
 * Inspects whether a monster's on-summon / on-field combo condition is currently live
 * or whether the card should be held in hand until its partner/GY setup arrives.
 */
export function inspectMonsterComboReadiness(card, ownPlayer, board, hasLink1 = false) {
  if (!card) return { hasCondition: false, isLive: true, worthHoldingForCombo: false };
  const roles = getCardRoles(card);
  const d = (card.desc || "").toLowerCase();
  const hand = ownPlayer?.hand || [];
  const gy = ownPlayer?.graveyard || [];
  const extra = ownPlayer?.fusionDeck || [];
  const isMon = (c) => c && c.frameType !== "spell" && c.frameType !== "trap";

  let hasCondition = false;
  let isLive = true;

  const needsGyMonster =
    !roles.isSearcher &&
    !roles.isSpecialFromDeck &&
    (/(?:when|if) this card is normal(?: or special)? summoned[^.]*:\s*(?:you can )?target 1 [^.;]*monster[^.;]* in your (?:gy|graveyard)/i.test(d) ||
      /(?:when|if) this card is normal(?: or special)? summoned[^.]*:\s*(?:you can )?(?:special summon|add) 1 [^.;]*monster[^.;]* from your (?:gy|graveyard)/i.test(d) ||
      /special summon 1 [^.;]*monster[^.;]* from your (?:gy|graveyard)/i.test(d));
  if (needsGyMonster) {
    hasCondition = true;
    if (!gy.some(isMon)) isLive = false;
  }

  const needsHandMonster =
    /(?:when|if) this card is normal(?: or special)? summoned[^.]*:\s*(?:you can )?special summon 1 [^.;]*monster[^.;]* from your hand/i.test(d);
  if (needsHandMonster) {
    hasCondition = true;
    if (!hand.some((h) => h && h !== card && isMon(h))) isLive = false;
  }

  const needsFusionPool =
    /(?:during the main phase|\(quick effect\)|when this card is normal or special summoned)[^.]*:\s*you can fusion summon/i.test(d);
  if (needsFusionPool) {
    hasCondition = true;
    const hasFusionExtra = extra.some((f) => f?.frameType === "fusion");
    const totalMons = hand.filter(isMon).length + (board?.ownCount || 0);
    if (!hasFusionExtra || totalMons < 2) isLive = false;
  }

  const loneDeadTuner =
    !(hasCondition && isLive) &&
    Boolean(card.isTuner) &&
    !roles.isStarter &&
    !roles.isSearcher &&
    !roles.isSpecialFromDeck &&
    !roles.isRemoval &&
    (board?.ownCount || 0) === 0 &&
    !hasLink1 &&
    !hand.some((h) => h && h !== card && getCardRoles(h).isExtender);

  return {
    hasCondition,
    isLive,
    worthHoldingForCombo: (!isLive && hasCondition) || loneDeadTuner,
  };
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
  const d = String(topCard.desc || "").toLowerCase();
  let score = 25;
  if (r.isSpecialFromDeck) score += 60;
  if (r.isDraw) {
    // Multi-draw / advantage draws (+1 or better) are prime choke-points; plain 1-for-1 cantrips
    // (e.g. Upstart Goblin, Jar of Greed) should not bait out Ash Blossom.
    const isMultiDraw =
      /draw [2-9]|draw cards|draw until|draw 1 card for each|draw 1 card, and if you do, draw/.test(d) ||
      r.isSearcher ||
      r.isSpecialFromDeck;
    score += isMultiDraw ? 50 : 15;
  }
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
