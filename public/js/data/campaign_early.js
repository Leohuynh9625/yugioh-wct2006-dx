// Classic campaign decks. The three main-deck groups hold triples, pairs and singles.
function deck(name, title, triples, pairs, singles, fusionNames = []) {
  const mainNames = [
    ...triples.flatMap(card => [card, card, card]),
    ...pairs.flatMap(card => [card, card]),
    ...singles,
  ];
  return { name, title, mainNames, fusionNames };
}

export const early = [
  deck("Anzu Mazaki", "Light of Friendship",
    [
      "Shining Friendship", "Mystical Shine Ball", "Shining Angel",
      "The Agent of Creation - Venus", "Cestus of Dagla", "Luminous Spark",
    ],
    [
      "Hysteric Fairy", "Dancing Fairy", "Skelengel",
      "Dunames Dark Witch", "Silver Bow and Arrow", "Mystik Wok",
      "Gift of The Mystical Elf", "Waboku", "Light of Intervention",
    ],
    [
      "Graceful Dice", "Dian Keto the Cure Master", "The Sanctuary in the Sky",
      "Draining Shield",
    ],
  ),
  deck("Hiroto Honda", "Steel Vanguard",
    [
      "Cyber Commander", "Robotic Knight", "Mechanicalchaser",
      "Gradius", "7 Completed", "Machine Assembly Line",
    ],
    [
      "Guardian of the Throne Room", "Heavy Mech Support Platform", "Gradius' Option",
      "X-Head Cannon", "Axe of Despair", "Limiter Removal",
      "Reinforcements", "Trap Hole", "Metalmorph",
    ],
    [
      "Machine Conversion Factory", "Rare Metalmorph", "Waboku",
      "Monster Reborn",
    ],
  ),
  deck("Mokuba Kaiba", "Little Dragon Tamer",
    [
      "Kidmodo Dragon", "Masked Dragon", "Troop Dragon",
      "Luster Dragon", "Stamping Destruction", "Dragon's Gunfire",
    ],
    [
      "Twin-Headed Behemoth", "Spear Dragon", "Luster Dragon #2",
      "Tri-Horned Dragon", "Pitch-Dark Dragon", "Mountain",
      "Dragon Treasure", "Dragon's Rage", "Threatening Roar",
    ],
    [
      "Foolish Burial", "Dark Hole", "A Wingbeat of Giant Dragon",
      "Call of the Haunted",
    ],
  ),
  deck("Shizuka Kawai", "Saint of the Arena",
    [
      "The Forgiving Maiden", "Darklord Marie", "Shining Angel",
      "Hysteric Fairy", "Polymerization", "King of the Swamp",
    ],
    [
      "Skelengel", "Dunames Dark Witch", "Guardian Angel Joan",
      "Fusion Sage", "Cestus of Dagla", "Graceful Charity",
      "Draining Shield", "Waboku", "Trap Hole",
    ],
    [
      "Monster Reborn", "Sangan", "De-Fusion",
      "Mystical Space Typhoon",
    ],
    [
      "St. Joan", "St. Joan", "St. Joan",
    ],
  ),
  deck("Ghost Kotsuzuka", "Graveyard Ringleader",
    [
      "Pumpking the King of Ghosts", "Pyramid Turtle", "Armored Zombie",
      "Dragon Zombie", "Book of Life", "Call of the Mummy",
    ],
    [
      "Castle of Dark Illusions", "Clown Zombie", "Regenerating Mummy",
      "Goblin Zombie", "Ryu Kokki", "Violet Crystal",
      "Zombie World", "Waboku", "Dust Tornado",
    ],
    [
      "Call of the Haunted", "Monster Reborn", "Foolish Burial",
      "Trap Hole",
    ],
  ),
  deck("Ryuji Otogi", "Dungeon Dice Master",
    [
      "Orgoth the Relentless", "Dice Dungeon", "Dimension Dice",
      "Dice Jar", "Roulette Barrel", "Graceful Dice",
    ],
    [
      "Nimble Momonga", "The Calculator", "Sangan",
      "Giant Rat", "Goblin Attack Force", "Skull Dice",
      "Dice Re-Roll", "Dicephoon", "Waboku",
    ],
    [
      "Terraforming", "Diced Dice", "Monster Reborn",
      "Threatening Roar",
    ],
  ),
  deck("Rebecca Hopkins", "Graveyard Prodigy",
    [
      "Shadow Ghoul", "Witch of the Black Forest", "Sangan",
      "Mystic Tomato", "Giant Rat", "Card Trooper",
    ],
    [
      "Cannon Soldier", "Gilasaurus", "Giant Germ",
      "Nimble Momonga", "Dekoichi the Battlechanted Locomotive", "Graceful Charity",
      "Foolish Burial", "Needlebug Nest", "Waboku",
    ],
    [
      "Monster Reborn", "Call of the Haunted", "Mirror Force",
      "Mystical Space Typhoon",
    ],
  ),
  deck("Yami no Player Killer", "Fortress of Darkness",
    [
      "Castle of Dark Illusions", "Reaper of the Cards", "Man-Eater Bug",
      "Hane-Hane", "Wall of Illusion", "Swords of Concealing Light",
    ],
    [
      "King of Yamimakai", "Armored Zombie", "Dragon Zombie",
      "Mystic Tomato", "Slate Warrior", "Shield & Sword",
      "Book of Moon", "Waboku", "Trap Hole",
    ],
    [
      "Dark Hole", "Monster Reborn", "Yami",
      "Swords of Revealing Light",
    ],
  ),
  deck("Sho Marufuji", "Vehicroid Pilot",
    [
      "Gyroid", "Steamroid", "Drillroid",
      "Submarineroid", "Polymerization", "King of the Swamp",
    ],
    [
      "Truckroid", "Expressroid", "Decoyroid",
      "Patroid", "Vehicroid Connection Zone", "Fusion Sage",
      "Waboku", "Sakuretsu Armor", "Rush Recklessly",
    ],
    [
      "Limiter Removal", "Monster Reborn", "Mystical Space Typhoon",
      "Call of the Haunted",
    ],
    [
      "Steam Gyroid", "Steam Gyroid", "Super Vehicroid Jumbo Drill",
      "Super Vehicroid Jumbo Drill",
    ],
  ),
  deck("Hayato Maeda", "Outback Heavyweight",
    [
      "Big Koala", "Des Kangaroo", "Des Koala",
      "Giant Rat", "Polymerization", "Wild Nature's Release",
    ],
    [
      "Kangaroo Champ", "Sea Koala", "Tree Otter",
      "Enraged Battle Ox", "Nimble Momonga", "Beast Fangs",
      "Gaia Power", "Waboku", "Trap Hole",
    ],
    [
      "Monster Reborn", "Rush Recklessly", "Mystical Space Typhoon",
      "Swords of Revealing Light",
    ],
    [
      "Master of Oz", "Master of Oz", "Koalo-Koala",
    ],
  ),
  deck("Meikyu Kyodai", "Keepers of the Labyrinth",
    [
      "Labyrinth Heavy Tank", "Labyrinth Wall Shadow", "Shadow Ghoul of the Labyrinth",
      "Labyrinth Wall", "The Tricky", "Double Summon",
    ],
    [
      "Sanga of the Thunder", "Kazejin", "Suijin",
      "Giant Rat", "Wall Shadow", "Magical Labyrinth",
      "Double Attack! Wind and Thunder!!", "Soul Exchange", "Prey of the Jirai Gumo",
    ],
    [
      "Gate Guardian", "Monster Reborn", "Terraforming",
      "Swords of Revealing Light",
    ],
    [
      "Gate Guardians Combined", "Gate Guardian of Thunder and Wind", "Gate Guardian of Water and Thunder",
      "Gate Guardian of Wind and Water",
    ],
  ),
  deck("Rishid Ishtar", "Guardian of the Tomb",
    [
      "Embodiment of Apophis", "Apophis the Swamp Deity", "A Cat of Ill Omen",
      "Mystical Beast of Serket", "Temple of the Kings", "Metal Reflect Slime",
    ],
    [
      "Statue of Anguish Pattern", "Zoma the Spirit", "The First Monarch",
      "Tiki Curse", "Tiki Soul", "Imperial Custom",
      "Cardcar D", "Battle Fader", "Magic Planter",
    ],
    [
      "Mirror Force", "Torrential Tribute", "Mystical Space Typhoon",
      "Seven Tools of the Bandit",
    ],
    [
      "Blue-Eyes Ultimate Dragon",
    ],
  ),
  deck("Esper Roba", "Psychic Interference",
    [
      "Jinzo", "Jinzo - Returner", "Jinzo - Jector",
      "Psychic Bounder", "The Fiend Megacyber", "Amplifier",
    ],
    [
      "Reflect Bounder", "Jinzo #7", "Jinzo - Lord",
      "Cyber Dragon", "Psychic Wave", "Foolish Burial",
      "Brain Control", "Soul Exchange", "Mystical Space Typhoon",
    ],
    [
      "Monster Reborn", "Limiter Removal", "Change of Heart",
      "Raigeki",
    ],
  ),
  deck("Pandora", "Master of the Curtain",
    [
      "Dark Magician", "Dark Magic Curtain", "Skilled Dark Magician",
      "Magician's Rod", "Apprentice Magician", "Legion the Fiend Jester",
    ],
    [
      "Dark Magician Girl", "Old Vindictive Magician", "Magical Dimension",
      "Thousand Knives", "Dark Magic Attack", "Magician's Circle",
      "Sage's Stone", "Illusion Magic", "Mystical Space Typhoon",
    ],
    [
      "Diffusion Wave-Motion", "Monster Reborn", "Witch of the Black Forest",
      "Mirror Force",
    ],
  ),
  deck("Hikari & Yami no Kamen", "Twin Masks of Terror",
    [
      "The Masked Beast", "Curse of the Masked Beast", "Manju of the Ten Thousand Hands",
      "Melchid the Four-Face Beast", "Grand Tiki Elder", "Mask of the Accursed",
    ],
    [
      "Masked Beast Des Gardius", "Senju of the Thousand Hands", "Sonic Bird",
      "Mask of Weakness", "Mask of Brutality", "The Mask of Remnants",
      "Advanced Ritual Art", "Mystical Space Typhoon", "Sakuretsu Armor",
    ],
    [
      "Monster Reborn", "Pre-Preparation of Rites", "Dark Hole",
      "Contract with the Abyss",
    ],
  ),
  deck("Pantomimer", "The Silent Puppeteer",
    [
      "Revival Jam", "Mother Grizzly", "Reactor Slime",
      "Guardian Slime", "Metal Reflect Slime", "Jam Defender",
    ],
    [
      "Slifer the Sky Dragon", "Humanoid Slime", "Worm Drake",
      "Polymerization", "Jam Breeding Machine", "Supply Squad",
      "Mound of the Bound Creator", "Magic Cylinder", "Waboku",
    ],
    [
      "Monster Reborn", "Card of Safe Return", "The True Name",
      "Card Advance",
    ],
    [
      "Humanoid Worm Drake", "Humanoid Worm Drake", "Egyptian God Slime",
    ],
  ),
  deck("Amelda", "Machine Army Commander",
    [
      "Machine King", "Machine King Prototype", "Machina Gearframe",
      "Machina Soldier", "Machina Sniper", "Machine Assembly Line",
    ],
    [
      "Perfect Machine King", "Machina Armored Unit", "Cyber Dragon",
      "Heavy Mech Support Platform", "Solidarity", "Limiter Removal",
      "Mystical Space Typhoon", "Rare Metalmorph", "Sakuretsu Armor",
    ],
    [
      "Monster Reborn", "The Seal of Orichalcos", "Double Summon",
      "Call of the Haunted",
    ],
  ),
  deck("Leonhart von Schroeder", "Keeper of Stromberg",
    [
      "Golden Castle of Stromberg", "Glife the Phantom Bird", "Hexe Trude",
      "Prinzessin", "Iron Hans", "Iron Knight",
    ],
    [
      "Pumpkin Carriage", "Glass Slippers", "Gren Maju Da Eiza",
      "Giant Rat", "Iron Cage", "Lucky Iron Axe",
      "Mystical Space Typhoon", "Compulsory Evacuation Device", "Waboku",
    ],
    [
      "Terraforming", "Monster Reborn", "Mirror Force",
      "Gold Sarcophagus",
    ],
  ),
  deck("Step Johnny", "Battle of the Bands",
    [
      "Witch of the Black Forest", "Lady of Faith", "King of the Swamp",
      "Polymerization", "Fusion Sage", "Axe of Despair",
    ],
    [
      "Mystic Tomato", "Shining Angel", "Sangan",
      "Magician's Circle", "United We Stand", "Mage Power",
      "Fusion Weapon", "Sakuretsu Armor", "Mystical Space Typhoon",
    ],
    [
      "Monster Reborn", "Premature Burial", "Mirror Force",
      "Heavy Storm",
    ],
    [
      "Musician King", "Musician King", "Musician King",
    ],
  ),
  deck("Daichi Misawa", "The Formula for Victory",
    [
      "Hydrogeddon", "Oxygeddon", "Duoterion",
      "Water Dragon", "Bonding - H2O", "Bonding - D2O",
    ],
    [
      "Water Dragon Cluster", "Mother Grizzly", "Gilasaurus",
      "Souleating Oviraptor", "Fossil Dig", "Bonding - DHO",
      "Double Summon", "Lost World", "Fossil Excavation",
    ],
    [
      "Monster Reborn", "Foolish Burial", "Mirror Force",
      "Mystical Space Typhoon",
    ],
  ),
];
