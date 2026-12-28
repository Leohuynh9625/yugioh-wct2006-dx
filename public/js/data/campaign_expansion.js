import { early } from "./campaign_early.js";
import { middle } from "./campaign_middle.js";
import { late } from "./campaign_late.js";

// Stable save IDs. Deck authors can change titles and card lists independently.
const decks = new Map([...early, ...middle, ...late].map(deck => [deck.name, deck]));
const labels = ["Novice", "Challenger", "Championship", "WCT Legend", "Modern Era", "Apex Legends"];
const rewards = [300, 600, 1000, 2000, 2500, 4000];

// Alternate artwork from the same deck when the portable cache lacks the ace.
const alternateArt = {
  "Leonhart von Schroeder": "Glife the Phantom Bird",
  "Jim Crocodile Cook": "Fossil Dragon Skullgios",
  "Sora Perse": "Frightfur Tiger",
  "Dartz": "Orichalcos Shunoros",
  "Adrian Gecko": "Cloudian - Nimbusman",
  "Kalin Kessler": "Infernity Doom Archfiend",
  "Yugo": "Crystal Wing Synchro Dragon",
  "Spectre": "Sunavalon Dryades",
  "The Gore": "Gouki The Master Ogre"
};

function boss(tier, id, name, strategy, avatarCardName, bossProfile, avatarId = null) {
  const deck = decks.get(name);
  if (!deck) throw new Error("Missing campaign deck: " + name);
  return {
    ...deck, id, tier, tierLabel: `Tier ${tier} • ${labels[tier - 1]}`,
    rewardDp: rewards[tier - 1], aiLevel: tier, bossProfile,
    avatarCardName, alternateArtName: alternateArt[name], avatarId, strategy,
  };
}

export const campaignExpansion = [
  // Tier 1
  boss(1, "cpu_t1_tea_gardner", "Anzu Mazaki", "Fairy", "Shining Friendship", "Sentinel", "duelist-fairy-ace"),
  boss(1, "cpu_t1_tristan_taylor", "Hiroto Honda", "Machine", "Cyber Commander", "Juggernaut", "duelist-gear-pilot"),
  boss(1, "cpu_t1_mokuba_kaiba", "Mokuba Kaiba", "Dragon", "Kidmodo Dragon", "Juggernaut", "duelist-dragon-keeper"),
  boss(1, "cpu_t1_serenity_wheeler", "Shizuka Kawai", "Fairy Fusion", "St. Joan", "Virtuoso", "duelist-seraph-knight"),
  boss(1, "cpu_t1_bonz", "Ghost Kotsuzuka", "Zombie", "Pumpking the King of Ghosts", "Sentinel", "duelist-grave-stitch"),
  boss(1, "cpu_t1_duke_devlin", "Ryuji Otogi", "Dice", "Orgoth the Relentless", "Virtuoso", "duelist-dice-count"),
  boss(1, "cpu_t1_rebecca_hawkins", "Rebecca Hopkins", "Graveyard", "Shadow Ghoul", "Juggernaut", "duelist-grave-witch"),
  boss(1, "cpu_t1_panik", "Yami no Player Killer", "Fiend", "Castle of Dark Illusions", "Sentinel", "duelist-fiend-warden"),
  boss(1, "cpu_t1_syrus_truesdale", "Sho Marufuji", "Vehicroid", "Steam Gyroid", "Virtuoso", "duelist-roid-racer"),
  boss(1, "cpu_t1_chumley_huffington", "Hayato Maeda", "Koala", "Master of Oz", "Juggernaut", "duelist-koala-keeper"),
  // Tier 2
  boss(2, "cpu_t2_paradox_brothers", "Meikyu Kyodai", "Gate Guardian", "Gate Guardian", "Juggernaut", "paradox-brothers"),
  boss(2, "cpu_t2_odion", "Rishid Ishtar", "Trap Monster", "Embodiment of Apophis", "Sentinel", "odion"),
  boss(2, "cpu_t2_espa_roba", "Esper Roba", "Psychic Machine", "Jinzo", "Juggernaut", "duelist-mind-engine"),
  boss(2, "cpu_t2_arkana", "Pandora", "Magician Tribute", "Dark Magician", "Virtuoso", "duelist-crimson-mage"),
  boss(2, "cpu_t2_lumis_umbra", "Hikari & Yami no Kamen", "Mask Ritual", "The Masked Beast", "Sentinel", "duelist-sun-mask"),
  boss(2, "cpu_t2_strings", "Pantomimer", "Slime", "Revival Jam", "Sentinel", "duelist-slime-alchemist"),
  boss(2, "cpu_t2_alister", "Amelda", "Machine Beatdown", "Machine King", "Juggernaut", "duelist-steel-general"),
  boss(2, "cpu_t2_leon_von_schroeder", "Leonhart von Schroeder", "Fairy Tale", "Golden Castle of Stromberg", "Virtuoso", "duelist-story-prince"),
  boss(2, "cpu_t2_johnny_steps", "Step Johnny", "Music Fusion", "Musician King", "Juggernaut", "duelist-punk-star"),
  boss(2, "cpu_t2_bastion_misawa", "Daichi Misawa", "Water Dragon", "Water Dragon", "Virtuoso", "duelist-tide-scholar"),
  // Tier 3
  boss(3, "cpu_t3_chazz_princeton", "Chazz Princeton", "Ojama", "Ojama King", "Sentinel", "chazz-princeton"),
  boss(3, "cpu_t3_jesse_anderson", "Jesse Anderson", "Crystal Beast", "Rainbow Dragon", "Virtuoso", "jesse-andersen"),
  boss(3, "cpu_t3_alexis_rhodes", "Alexis Rhodes", "Cyber Angel", "Cyber Angel Idaten", "Virtuoso", "duelist-sky-seraph"),
  boss(3, "cpu_t3_tyranno_hassleberry", "Tyranno Hassleberry", "Dinosaur", "Ultimate Tyranno", "Juggernaut", "duelist-fossil-hunter"),
  boss(3, "cpu_t3_axel_brodie", "Axel Brodie", "Volcanic", "Volcanic Doomfire", "Sentinel", "duelist-lava-guard"),
  boss(3, "cpu_t3_jim_crocodile_cook", "Jim Crocodile Cook", "Fossil", "Fossil Warrior Skull King", "Virtuoso", "duelist-dig-chief"),
  boss(3, "cpu_t3_zigfried_von_schroeder", "Zigfried von Schroeder", "Valkyrie", "Valkyrie Brunhilde", "Juggernaut", "duelist-wing-knight"),
  boss(3, "cpu_t3_rafael", "Rafael", "Guardian", "Guardian Eatos", "Sentinel", "duelist-lion-sentinel"),
  boss(3, "cpu_t3_celina", "Celina", "Lunalight", "Lunalight Leo Dancer", "Juggernaut", "duelist-moon-dancer"),
  boss(3, "cpu_t3_sora_perse", "Sora Perse", "Fluffal", "Frightfur Bear", "Virtuoso", "duelist-toy-maker"),
  // Tier 4
  boss(4, "cpu_t4_ishizu_ishtar", "Ishizu Ishtar", "Gravekeeper", "Necrovalley", "Sentinel", "ishizu-ishtar"),
  boss(4, "cpu_t4_kagemaru", "Kagemaru", "Sacred Beast", "Hamon, Lord of Striking Thunder", "Juggernaut", "kagemaru"),
  boss(4, "cpu_t4_yubel", "Yubel", "Yubel", "Yubel", "Apex", "yubel"),
  boss(4, "cpu_t4_yugi_muto", "Yugi Muto", "Silent & Gandora", "Gandora the Dragon of Destruction", "Virtuoso", "duelist-dusk-swordsman"),
  boss(4, "cpu_t4_noah_kaiba", "Noah Kaiba", "Spirit Ritual", "Shinato, King of a Higher Plane", "Virtuoso", "duelist-spirit-monk"),
  boss(4, "cpu_t4_solomon_muto", "Solomon Muto", "Exodia", "Exodia the Forbidden One", "Sentinel", "duelist-relic-elder"),
  boss(4, "cpu_t4_dartz", "Dartz", "Orichalcos", "The Seal of Orichalcos", "Apex", "duelist-emerald-regent"),
  boss(4, "cpu_t4_marik_ishtar", "Marik Ishtar", "Ra Tribute", "The Winged Dragon of Ra - Sphere Mode", "Sentinel", "duelist-falcon-priest"),
  boss(4, "cpu_t4_sartorius_kumar", "Sartorius Kumar", "Arcana Force", "Arcana Force XXI - The World", "Virtuoso", "duelist-arcana-reader"),
  boss(4, "cpu_t4_adrian_gecko", "Adrian Gecko", "Cloudian", "Cloudian - Eye of the Typhoon", "Sentinel", "duelist-cloud-pilot"),
  // Tier 5
  boss(5, "cpu_t5_akiza_izinski", "Akiza Izinski", "Plant Synchro", "Black Rose Dragon", "Virtuoso", "akiza-izinski"),
  boss(5, "cpu_t5_crow_hogan", "Crow Hogan", "Blackwing", "Blackwing Armor Master", "Juggernaut", "crow-hogan"),
  boss(5, "cpu_t5_shark", "Shark", "Shark Xyz", "Number 32: Shark Drake", "Juggernaut", "shark"),
  boss(5, "cpu_t5_shay_obsidian", "Shay Obsidian", "Raidraptor", "Raidraptor - Rise Falcon", "Virtuoso", "shay-obsidian"),
  boss(5, "cpu_t5_kalin_kessler", "Kalin Kessler", "Infernity", "Infernity Doom Dragon", "Virtuoso", "duelist-dusk-outlaw"),
  boss(5, "cpu_t5_anna_kaboom", "Anna Kaboom", "Train", "Superdreadnought Rail Cannon Gustav Max", "Juggernaut", "duelist-rail-captain"),
  boss(5, "cpu_t5_trey", "Trey", "Chronomaly", "Number 6: Chronomaly Atlandis", "Virtuoso", "duelist-relic-scout"),
  boss(5, "cpu_t5_yugo", "Yugo", "Speedroid", "Clear Wing Synchro Dragon", "Virtuoso", "duelist-speed-pilot"),
  boss(5, "cpu_t5_blue_angel", "Blue Angel", "Trickstar", "Trickstar Holly Angel", "Sentinel", "duelist-neon-idol"),
  // Tier 6
  boss(6, "cpu_t6_declan_akaba", "Declan Akaba", "D/D/D", "D/D/D Doom King Armageddon", "Apex", "declan-akaba"),
  boss(6, "cpu_t6_soulburner", "Soulburner", "Salamangreat", "Salamangreat Heatleo", "Apex", "soulburner"),
  boss(6, "cpu_t6_z_one", "Z-one", "Timelord", "Sephylon, the Ultimate Timelord", "Sentinel", "duelist-time-elder"),
  boss(6, "cpu_t6_aporia", "Aporia", "Meklord", "Meklord Astro Dragon Triskelion", "Juggernaut", "duelist-iron-emperor"),
  boss(6, "cpu_t6_quattro", "Quattro", "Gimmick Puppet", "Number 15: Gimmick Puppet Giant Grinder", "Apex", "duelist-puppet-ace"),
  boss(6, "cpu_t6_yuri", "Yuri", "Predaplant", "Starving Venom Fusion Dragon", "Virtuoso", "duelist-thorn-alchemist"),
  boss(6, "cpu_t6_ghost_gal", "Ghost Gal", "Altergeist", "Altergeist Multifaker", "Sentinel", "duelist-ghost-coder"),
  boss(6, "cpu_t6_spectre", "Spectre", "Sunavalon", "Sunavalon Dryatrentiay", "Virtuoso", "duelist-tree-warden"),
  boss(6, "cpu_t6_the_gore", "The Gore", "Gouki", "Gouki The Great Ogre", "Juggernaut", "duelist-ring-champion"),
];
