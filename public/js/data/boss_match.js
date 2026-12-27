/**
 * Deck-to-Boss Auto-Linker for AI Arena (Spectate Mode).
 * Links custom, starter, and boss decks to the matching Campaign Boss (avatar/standee/profile),
 * with UNKNOWN // GLITCH as the anomaly option and fallback for unlinked modern decks.
 */

const UNIVERSAL_STAPLES = new Set([
  "pot of greed",
  "graceful charity",
  "mystical space typhoon",
  "heavy storm",
  "dark hole",
  "monster reborn",
  "book of moon",
  "enemy controller",
  "mirror force",
  "call of the haunted",
  "torrential tribute",
  "solemn judgment",
  "solemn warning",
  "ash blossom & joyous spring",
  'maxx "c"',
  "effect veiler",
  "droll & lock bird",
  "infinite impermanence",
  "called by the grave",
  "nibiru, the primal being",
  "lightning storm",
  "reinforcement of the army",
  "terraforming",
  "foolish burial",
  "sangan",
  "kuriboh",
  "sakuretsu armor",
  "bottomless trap hole",
  "smashing ground",
  "premature burial",
  "snatch steal",
  "nobleman of crossout",
  "swords of revealing light",
  "magic cylinder",
  "ring of destruction",
  "compulsory evacuation device",
  "dust tornado",
  "fissure",
  "dimensional prison",
  "artifact lancea",
  "mulcharmy fuwalos",
  "ghost ogre & snow rabbit",
  "ghost belle & haunted mansion",
  "divine arsenal aa-zeus - sky thunder",
  "evilswarm exciton knight",
]);

/**
 * Curated archetype/name affinity rules for every Campaign Boss avatarId.
 * Each keyword hit in a deck card name adds `weight`; hits in deck name add `nameWeight`.
 */
const BOSS_AFFINITY_RULES = [
  {
    avatarId: "maximillion-pegasus",
    keywords: [
      { kw: "toon", weight: 5, nameWeight: 26 },
      { kw: "relinquished", weight: 10, nameWeight: 28 },
      { kw: "thousand-eyes", weight: 10, nameWeight: 24 },
      { kw: "eyes restrict", weight: 9, nameWeight: 20 },
      { kw: "illusionist", weight: 5, nameWeight: 12 },
      { kw: "comic hand", weight: 8, nameWeight: 16 },
      { kw: "comic cat", weight: 7, nameWeight: 14 },
      { kw: "funny dark rabbit", weight: 7, nameWeight: 14 },
      { kw: "mimicat", weight: 8, nameWeight: 14 },
      { kw: "pegasus", weight: 6, nameWeight: 30 },
    ],
  },
  {
    avatarId: "yuya-sakaki",
    keywords: [
      { kw: "performapal", weight: 6, nameWeight: 26 },
      { kw: "performage", weight: 6, nameWeight: 24 },
      { kw: "odd-eyes", weight: 8, nameWeight: 28 },
      { kw: "stargazer", weight: 7, nameWeight: 16 },
      { kw: "timegazer", weight: 7, nameWeight: 16 },
      { kw: "pendulum", weight: 3.5, nameWeight: 22 },
      { kw: "pepe", weight: 8, nameWeight: 28 },
      { kw: "yuya", weight: 8, nameWeight: 30 },
    ],
  },
  {
    avatarId: "seto-kaiba",
    keywords: [
      { kw: "blue-eyes", weight: 8, nameWeight: 28 },
      { kw: "eyes of blue", weight: 6, nameWeight: 18 },
      { kw: "chaos max", weight: 10, nameWeight: 22 },
      { kw: "dragon's roar", weight: 6, nameWeight: 18 },
      { kw: "kaiba", weight: 8, nameWeight: 30 },
      { kw: "obelisk", weight: 8, nameWeight: 18 },
      { kw: "azure-eyes", weight: 7, nameWeight: 18 },
      { kw: "kaiser sea horse", weight: 5, nameWeight: 10 },
      { kw: "lord of d.", weight: 5, nameWeight: 10 },
    ],
  },
  {
    avatarId: "yami-yugi",
    keywords: [
      { kw: "dark magician", weight: 8, nameWeight: 28 },
      { kw: "magician girl", weight: 6, nameWeight: 18 },
      { kw: "dark paladin", weight: 9, nameWeight: 20 },
      { kw: "dark dragoon", weight: 10, nameWeight: 22 },
      { kw: "magical dimension", weight: 6, nameWeight: 14 },
      { kw: "spellcaster's judgment", weight: 6, nameWeight: 20 },
      { kw: "black luster soldier", weight: 6, nameWeight: 18 },
      { kw: "yugi", weight: 8, nameWeight: 30 },
      { kw: "atem", weight: 8, nameWeight: 30 },
      { kw: "exodia", weight: 8, nameWeight: 24 },
      { kw: "slifer", weight: 8, nameWeight: 20 },
    ],
  },
  {
    avatarId: "joey-wheeler",
    keywords: [
      { kw: "red-eyes", weight: 7, nameWeight: 26 },
      { kw: "gearfried", weight: 6, nameWeight: 14 },
      { kw: "time wizard", weight: 7, nameWeight: 16 },
      { kw: "gilford", weight: 7, nameWeight: 16 },
      { kw: "flame swordsman", weight: 7, nameWeight: 16 },
      { kw: "joey", weight: 8, nameWeight: 30 },
      { kw: "marauding captain", weight: 3, nameWeight: 10 },
      { kw: "warrior's triumph", weight: 5, nameWeight: 16 },
    ],
  },
  {
    avatarId: "yami-bakura",
    keywords: [
      { kw: "necrofear", weight: 10, nameWeight: 28 },
      { kw: "destiny board", weight: 9, nameWeight: 24 },
      { kw: "bakura", weight: 8, nameWeight: 30 },
      { kw: "vampire", weight: 5, nameWeight: 20 },
      { kw: "pumpking", weight: 7, nameWeight: 20 },
      { kw: "haunted", weight: 4.5, nameWeight: 14 },
      { kw: "grave ghosts", weight: 6, nameWeight: 18 },
      { kw: "uni-zombie", weight: 6, nameWeight: 14 },
      { kw: "goblin zombie", weight: 6, nameWeight: 14 },
      { kw: "zombie", weight: 3, nameWeight: 18 },
      { kw: "ghost", weight: 2.2, nameWeight: 16 },
      { kw: "eldlich", weight: 5, nameWeight: 18 },
      { kw: "shiranui", weight: 5, nameWeight: 18 },
    ],
  },
  {
    avatarId: "yami-marik",
    keywords: [
      { kw: "winged dragon of ra", weight: 10, nameWeight: 28 },
      { kw: "marik", weight: 8, nameWeight: 30 },
      { kw: "lava golem", weight: 6, nameWeight: 16 },
      { kw: "gravekeeper", weight: 5, nameWeight: 20 },
      { kw: "helpoemer", weight: 7, nameWeight: 16 },
      { kw: "slime", weight: 3.5, nameWeight: 14 },
    ],
  },
  {
    avatarId: "mai-valentine",
    keywords: [
      { kw: "harpie", weight: 7, nameWeight: 28 },
      { kw: "amazoness", weight: 6, nameWeight: 24 },
      { kw: "mai", weight: 4, nameWeight: 24 },
    ],
  },
  {
    avatarId: "weevil-underwood",
    keywords: [
      { kw: "insect queen", weight: 10, nameWeight: 26 },
      { kw: "weevil", weight: 8, nameWeight: 30 },
      { kw: "beetrooper", weight: 6, nameWeight: 22 },
      { kw: "battlewasp", weight: 6, nameWeight: 22 },
      { kw: "pinch hopper", weight: 5, nameWeight: 12 },
      { kw: "man-eater bug", weight: 3, nameWeight: 10 },
    ],
  },
  {
    avatarId: "rex-raptor",
    keywords: [
      { kw: "tyranno", weight: 8, nameWeight: 26 },
      { kw: "dinosaur", weight: 5, nameWeight: 22 },
      { kw: "dino", weight: 3, nameWeight: 18 },
      { kw: "jurrac", weight: 6, nameWeight: 20 },
      { kw: "oviraptor", weight: 7, nameWeight: 18 },
      { kw: "rex", weight: 3, nameWeight: 20 },
    ],
  },
  {
    avatarId: "mako-tsunami",
    keywords: [
      { kw: "legendary fisherman", weight: 10, nameWeight: 28 },
      { kw: "a legendary ocean", weight: 7, nameWeight: 18 },
      { kw: "umi", weight: 3.5, nameWeight: 16 },
      { kw: "mako", weight: 8, nameWeight: 30 },
      { kw: "mermail", weight: 5, nameWeight: 20 },
      { kw: "atlantean", weight: 5, nameWeight: 20 },
      { kw: "ghoti", weight: 6, nameWeight: 20 },
    ],
  },
  {
    avatarId: "bandit-keith",
    keywords: [
      { kw: "barrel dragon", weight: 9, nameWeight: 26 },
      { kw: "slot machine", weight: 7, nameWeight: 20 },
      { kw: "desperado", weight: 7, nameWeight: 18 },
      { kw: "bandit keith", weight: 8, nameWeight: 30 },
    ],
  },
  {
    avatarId: "jaden-yuki",
    keywords: [
      { kw: "elemental hero", weight: 7, nameWeight: 28 },
      { kw: "neos", weight: 6, nameWeight: 22 },
      { kw: "flame wingman", weight: 9, nameWeight: 20 },
      { kw: "jaden", weight: 8, nameWeight: 30 },
      { kw: "masked hero", weight: 5, nameWeight: 18 },
    ],
  },
  {
    avatarId: "aster-phoenix",
    keywords: [
      { kw: "destiny hero", weight: 7, nameWeight: 28 },
      { kw: "vision hero", weight: 6, nameWeight: 22 },
      { kw: "aster", weight: 8, nameWeight: 30 },
      { kw: "phoenix enforcer", weight: 8, nameWeight: 22 },
    ],
  },
  {
    avatarId: "dr-crowler",
    keywords: [
      { kw: "ancient gear", weight: 7, nameWeight: 28 },
      { kw: "crowler", weight: 8, nameWeight: 30 },
    ],
  },
  {
    avatarId: "zane-truesdale",
    keywords: [
      { kw: "cyber dragon", weight: 8, nameWeight: 28 },
      { kw: "cyberdark", weight: 7, nameWeight: 24 },
      { kw: "cyber end", weight: 10, nameWeight: 24 },
      { kw: "cyber twin", weight: 9, nameWeight: 20 },
      { kw: "chimeratech", weight: 7, nameWeight: 20 },
      { kw: "power bond", weight: 6, nameWeight: 16 },
      { kw: "cybernetic", weight: 5, nameWeight: 20 },
      { kw: "zane", weight: 8, nameWeight: 30 },
    ],
  },
  {
    avatarId: "yusei-fudo",
    keywords: [
      { kw: "stardust", weight: 8, nameWeight: 28 },
      { kw: "synchron", weight: 6, nameWeight: 24 },
      { kw: "junk warrior", weight: 8, nameWeight: 20 },
      { kw: "shooting quasar", weight: 10, nameWeight: 24 },
      { kw: "shooting star", weight: 8, nameWeight: 20 },
      { kw: "synchro", weight: 2.5, nameWeight: 18 },
      { kw: "yusei", weight: 8, nameWeight: 30 },
    ],
  },
  {
    avatarId: "jack-atlas",
    keywords: [
      { kw: "red dragon archfiend", weight: 9, nameWeight: 28 },
      { kw: "resonator", weight: 6, nameWeight: 22 },
      { kw: "scarlight", weight: 8, nameWeight: 20 },
      { kw: "hot red", weight: 7, nameWeight: 18 },
      { kw: "jack atlas", weight: 8, nameWeight: 30 },
    ],
  },
  {
    avatarId: "yuma-tsukumo",
    keywords: [
      { kw: "utopia", weight: 8, nameWeight: 28 },
      { kw: "gagaga", weight: 6, nameWeight: 22 },
      { kw: "zubaba", weight: 6, nameWeight: 18 },
      { kw: "onomat", weight: 6, nameWeight: 20 },
      { kw: "zexal", weight: 5, nameWeight: 22 },
      { kw: "number 39", weight: 9, nameWeight: 24 },
      { kw: "yuma", weight: 8, nameWeight: 30 },
    ],
  },
  {
    avatarId: "kite-tenjo",
    keywords: [
      { kw: "galaxy-eyes", weight: 8, nameWeight: 28 },
      { kw: "photon", weight: 5.5, nameWeight: 22 },
      { kw: "cipher", weight: 5, nameWeight: 18 },
      { kw: "kite", weight: 6, nameWeight: 26 },
    ],
  },
  {
    avatarId: "mizar",
    keywords: [
      { kw: "tachyon", weight: 8, nameWeight: 28 },
      { kw: "levianeer", weight: 9, nameWeight: 24 },
      { kw: "mizar", weight: 8, nameWeight: 30 },
      { kw: "hieratic", weight: 5, nameWeight: 20 },
    ],
  },
  {
    avatarId: "playmaker",
    keywords: [
      { kw: "code talker", weight: 8, nameWeight: 28 },
      { kw: "accesscode", weight: 8, nameWeight: 22 },
      { kw: "firewall", weight: 9, nameWeight: 26 },
      { kw: "cyberse", weight: 5.5, nameWeight: 24 },
      { kw: "cynet", weight: 6, nameWeight: 20 },
      { kw: "playmaker", weight: 8, nameWeight: 30 },
      { kw: "vrains", weight: 5, nameWeight: 22 },
    ],
  },
  {
    avatarId: "revolver",
    keywords: [
      { kw: "borrel", weight: 8, nameWeight: 28 },
      { kw: "rokket", weight: 7, nameWeight: 26 },
      { kw: "topologic", weight: 7, nameWeight: 22 },
      { kw: "revolver", weight: 8, nameWeight: 30 },
    ],
  },
];

function buildIdSet(ids) {
  const s = new Set();
  for (const id of ids || []) {
    const n = Number(id);
    if (n > 0) s.add(n);
  }
  return s;
}

function jaccardIds(aIds, bIds) {
  const a = buildIdSet(aIds);
  const b = buildIdSet(bIds);
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const id of a) if (b.has(id)) inter++;
  return inter / (a.size + b.size - inter);
}

// Imported builds can differ from the campaign's card list. Match distinctive
// families only, never generic words such as "dragon", "machine" or "fairy".
const ARCHETYPE_HINTS = {
  "Vehicroid": ["vehicroid", "gyroid", "steamroid", "expressroid"],
  "Koala": ["koala", "master of oz"],
  "Gate Guardian": ["gate guardian", "sanga of the thunder", "kazejin", "suijin"],
  "Trap Monster": ["apophis", "metal reflect slime"],
  "Psychic Machine": ["jinzo"],
  "Mask Ritual": ["masked beast", "mask of the accursed", "mask of restrict"],
  "Slime": ["revival jam", "jam breeding", "jam defender"],
  "Fairy Tale": ["stromberg", "iron hans", "glass slippers", "pumpkin carriage"],
  "Water Dragon": ["bonding -", "hydrogeddon", "oxygeddon", "duoterion", "water dragon"],
  "Ojama": ["ojama"],
  "Crystal Beast": ["crystal beast", "rainbow dragon", "crystal bond"],
  "Cyber Angel": ["cyber angel", "machine angel", "cyber petit angel"],
  "Dinosaur": ["tyranno", "oviraptor", "babycerasaurus", "miscellaneousaurus"],
  "Volcanic": ["volcanic", "blaze accelerator"],
  "Fossil": ["fossil warrior", "fossil dragon", "fossil machine", "fossil fusion"],
  "Valkyrie": ["valkyrie"],
  "Lunalight": ["lunalight"],
  "Fluffal": ["fluffal", "frightfur", "edge imp"],
  "Gravekeeper": ["gravekeeper", "necrovalley"],
  "Sacred Beast": ["sacred beast", "hamon,", "uria,", "raviel,"],
  "Yubel": ["yubel", "nightmare pain", "samsara d lotus"],
  "Silent & Gandora": ["silent swordsman", "silent magician", "gandora"],
  "Exodia": ["exodia", "the forbidden one"],
  "Arcana Force": ["arcana force"],
  "Cloudian": ["cloudian"],
  "Plant Synchro": ["rose dragon", "rose maiden", "black garden"],
  "Blackwing": ["blackwing", "black whirlwind"],
  "Shark Xyz": ["shark", "fish sonar"],
  "Raidraptor": ["raidraptor"],
  "Infernity": ["infernity"],
  "Train": ["superdreadnought", "railcar", "derricrane", "heavy freight train", "railway"],
  "Chronomaly": ["chronomaly"],
  "Speedroid": ["speedroid", "clear wing"],
  "Trickstar": ["trickstar"],
  "D/D/D": ["d/d", "dark contract with"],
  "Salamangreat": ["salamangreat"],
  "Timelord": ["timelord", "time maiden"],
  "Meklord": ["meklord"],
  "Gimmick Puppet": ["gimmick puppet"],
  "Predaplant": ["predaplant", "predapractice", "predaprime"],
  "Altergeist": ["altergeist"],
  "Sunavalon": ["sunavalon", "sunseed", "sunvine"],
  "Gouki": ["gouki"],
};

/**
 * Automatically links a deck to the closest Campaign Boss (or UNKNOWN // GLITCH).
 */
export function matchBossToDeck(deck, { byId, cpuOpponents = [], glitchBossDeck = null } = {}) {
  const glitchDef = cpuOpponents.find((c) => c.isGlitchBoss) || {
    id: "cpu_t6_glitch_phantom",
    name: "UNKNOWN // GLITCH",
    avatarId: null,
    isGlitchBoss: true,
    bossProfile: "Apex",
    tier: 6,
  };

  const makeGlitchResult = (reason, isAuto = true, score = 0) => ({
    id: glitchDef.id,
    name: glitchDef.name,
    avatarId: null,
    isGlitchBoss: true,
    bossProfile: glitchDef.bossProfile || "Apex",
    tier: glitchDef.tier || 6,
    reason,
    score,
    isAuto,
  });

  const makeBossResult = (cpu, reason, isAuto = true, score = 100) => ({
    id: cpu.id,
    name: cpu.name,
    avatarId: cpu.avatarId || null,
    avatarCardName: cpu.avatarCardName,
    alternateArtName: cpu.alternateArtName,
    isGlitchBoss: Boolean(cpu.isGlitchBoss),
    bossProfile: cpu.bossProfile || "Apex",
    tier: cpu.tier || 6,
    reason,
    score,
    isAuto,
  });

  if (!deck) return makeGlitchResult("No deck", true, 0);

  // A preset has a stable campaign ID. Ignore stale manual avatar overrides.
  if (deck.isGlitchBoss) return makeGlitchResult("Glitch Boss Deck");
  if (deck.bossId) {
    const preset = cpuOpponents.find(c => c.id === deck.bossId);
    if (preset?.isGlitchBoss) return makeGlitchResult("Glitch Boss Deck");
    if (preset?.avatarId) return makeBossResult(preset, "Campaign deck");
  }

  // Exact or near-exact match with the player's configured Glitch Boss deck
  const allDeckIds = [...(deck.mainIds || []), ...(deck.fusionIds || [])];
  const deckNameLow = String(deck.name || "").toLowerCase();
  if (glitchBossDeck?.mainIds?.length) {
    const glitchAllIds = [...glitchBossDeck.mainIds, ...(glitchBossDeck.fusionIds || [])];
    const sim = jaccardIds(allDeckIds, glitchAllIds);
    if (sim >= 0.72) {
      return makeGlitchResult("Matches Glitch Boss Deck", true, Math.round(sim * 100));
    }
  }

  // Resolve unique card names & counts in the deck (non-staple focus)
  const cardCounts = new Map();
  for (const rawId of allDeckIds) {
    const c = byId?.get(Number(rawId));
    if (!c?.name) continue;
    const low = c.name.toLowerCase().trim();
    cardCounts.set(low, (cardCounts.get(low) || 0) + 1);
  }

  const avatarBestBoss = new Map();
  const avatarScores = new Map();
  const avatarReasons = new Map();

  // Score keyword affinities per avatarId
  for (const rule of BOSS_AFFINITY_RULES) {
    let score = 0;
    const hits = [];
    const matchedCards = new Set();
    for (const { kw, weight, nameWeight } of rule.keywords) {
      let kwUniqueHits = 0;
      for (const [cardName, cnt] of cardCounts) {
        if (UNIVERSAL_STAPLES.has(cardName)) continue;
        if (cardName.includes(kw)) {
          matchedCards.add(cardName);
          kwUniqueHits += 1;
          score += weight * (1 + Math.min(cnt - 1, 2) * 0.25);
          if (kwUniqueHits >= 4) break;
        }
      }
      if (kwUniqueHits > 0) {
        hits.push(kw);
        if (deckNameLow.includes(kw)) score += nameWeight * 0.25;
      }
    }
    if (matchedCards.size >= 2) {
      avatarScores.set(rule.avatarId, score);
      avatarReasons.set(rule.avatarId, hits.slice(0, 2).join(" / "));
    }
  }

  // Score card-list overlap against every Campaign Boss with an avatarId
  for (const cpu of cpuOpponents) {
    if (!cpu || cpu.isGlitchBoss || !cpu.avatarId) continue;
    const hints = ARCHETYPE_HINTS[cpu.strategy];
    if (hints) {
      const family = [...cardCounts.keys()].filter(n => hints.some(k => n.includes(k)));
      if (family.length >= 2) {
        avatarScores.set(cpu.avatarId, Math.min(family.length, 6) * 9);
        avatarReasons.set(cpu.avatarId, cpu.strategy);
      }
    }
    let overlapScore = 0;
    const bossAvatarCard = String(cpu.avatarCardName || "").toLowerCase().trim();
    if (bossAvatarCard && cardCounts.has(bossAvatarCard) && !UNIVERSAL_STAPLES.has(bossAvatarCard)) {
      overlapScore += 24;
    }
    const bossCardSet = new Set(
      [...(cpu.mainNames || []), ...(cpu.fusionNames || [])]
        .map((n) => String(n || "").toLowerCase().trim())
        .filter((n) => n && !UNIVERSAL_STAPLES.has(n))
    );
    let sharedUnique = 0;
    for (const cardName of bossCardSet) {
      if (cardCounts.has(cardName)) {
        sharedUnique++;
        overlapScore += 3.5;
      }
    }
    // Exact or nearly exact imported presets outrank broad name rules.
    if (sharedUnique >= 5 && sharedUnique >= bossCardSet.size * 0.85) overlapScore += 100;
    // A single tech card (e.g. Accesscode Talker) is not a deck identity.
    if (sharedUnique < 2) overlapScore = 0;
    // Prefer the boss variant with strongest card overlap for this avatarId (tie-break: higher tier)
    const prevBest = avatarBestBoss.get(cpu.avatarId);
    if (
      !prevBest ||
      overlapScore > prevBest.overlapScore ||
      (overlapScore === prevBest.overlapScore && Number(cpu.tier || 0) > Number(prevBest.cpu.tier || 0))
    ) {
      avatarBestBoss.set(cpu.avatarId, { cpu, overlapScore, sharedUnique });
    }
  }

  // Combine affinity + card overlap and choose best
  let best = null;
  for (const [avatarId, entry] of avatarBestBoss) {
    const aff = avatarScores.get(avatarId) || 0;
    const total = aff + entry.overlapScore;
    if (!best || total > best.total || (total === best.total && Number(entry.cpu.tier || 0) > Number(best.cpu.tier || 0))) {
      best = {
        avatarId,
        cpu: entry.cpu,
        total,
        aff,
        overlap: entry.overlapScore,
        sharedUnique: entry.sharedUnique,
        kwHint: avatarReasons.get(avatarId) || "",
      };
    }
  }

  if (best && best.total >= 14) {
    const reason = best.kwHint
      ? `Linked: ${best.kwHint}`
      : `${best.sharedUnique} shared cards`;
    return makeBossResult(best.cpu, reason, true, Math.round(best.total));
  }

  return makeGlitchResult("No boss match → Glitch", true, best ? Math.round(best.total) : 0);
}
