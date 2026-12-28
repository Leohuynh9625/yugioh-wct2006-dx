import { comboHold } from "./ai_combo_plans.js";
// A lead and a complementary target for each campaign deck. Named pairs can
// also identify a strategy in imported decks, independently of the opponent.
const routes = {
  tea_gardner: ["The Agent of Creation - Venus", "Mystical Shine Ball"],
  tristan_taylor: ["Mechanicalchaser", "7 Completed"],
  mokuba_kaiba: ["Masked Dragon", "Kidmodo Dragon"],
  serenity_wheeler: ["The Forgiving Maiden", "Darklord Marie"],
  bonz: ["Pyramid Turtle", "Book of Life"],
  duke_devlin: ["Dice Dungeon", "Dimension Dice"],
  rebecca_hawkins: ["Card Trooper", "Shadow Ghoul"],
  panik: ["Man-Eater Bug", "Castle of Dark Illusions"],
  syrus_truesdale: ["Steamroid", "Gyroid"],
  chumley_huffington: ["Des Kangaroo", "Big Koala"],
  paradox_brothers: ["Labyrinth Wall Shadow", "Labyrinth Heavy Tank"],
  odion: ["Temple of the Kings", "Mystical Beast of Serket"],
  espa_roba: ["Jinzo - Jector", "Jinzo"],
  arkana: ["Magician's Rod", "Dark Magic Curtain"],
  lumis_umbra: ["The Masked Beast", "Curse of the Masked Beast"],
  strings: ["Reactor Slime", "Guardian Slime"],
  alister: ["Machina Gearframe", "Machina Sniper"],
  leon_von_schroeder: ["Golden Castle of Stromberg", "Prinzessin"],
  johnny_steps: ["Witch of the Black Forest", "Lady of Faith"],
  bastion_misawa: ["Duoterion", "Bonding - D2O"],
  chazz_princeton: ["Ojama Blue", "Ojamagic"],
  jesse_anderson: ["Crystal Bond", "Crystal Beast Sapphire Pegasus"],
  alexis_rhodes: ["Cyber Angel Benten", "Machine Angel Ritual"],
  tyranno_hassleberry: ["Souleating Oviraptor", "Babycerasaurus"],
  axel_brodie: ["Volcanic Rocket", "Blaze Accelerator"],
  jim_crocodile_cook: ["Weathering Soldier", "Fossil Fusion"],
  zigfried_von_schroeder: ["Valkyrie Dritte", "Ride of the Valkyries"],
  rafael: ["Guardian Eatos", "Banisher of the Radiance"],
  celina: ["Lunalight Kaleido Chick", "Lunalight Yellow Marten"],
  sora_perse: ["Fluffal Dog", "Edge Imp Sabres"],
  ishizu_ishtar: ["Necrovalley", "Gravekeeper's Spiritualist"],
  kagemaru: ["Opening of the Spirit Gates", "Dark Beckoning Beast"],
  yubel: ["Nightmare Throne", "Samsara D Lotus"],
  yugi_muto: ["Gadget Trio", "Shining Sarcophagus"],
  noah_kaiba: ["Manju of the Ten Thousand Hands", "Shinato, King of a Higher Plane"],
  solomon_muto: ["Emissary of the Afterlife", "Exodia the Forbidden One"],
  dartz: ["Rescue Rabbit", "The Seal of Orichalcos"],
  marik_ishtar: ["Ancient Chant", "Reactor Slime"],
  sartorius_kumar: ["Light Barrier", "Arcana Force XXI - The World"],
  adrian_gecko: ["Cloudian - Turbulence", "Cloudian - Smoke Ball"],
  akiza_izinski: ["Roxrose Dragon", "White Rose Dragon"],
  crow_hogan: ["Blackwing - Simoon the Poison Wind", "Blackwing - Sudri the Phantom Glimmer"],
  shark: ["Buzzsaw Shark", "Silent Angler"],
  shay_obsidian: ["Raidraptor - Tribute Lanius", "Raidraptor - Fuzzy Lanius"],
  kalin_kessler: ["Infernity Launcher", "Infernity Archfiend"],
  anna_kaboom: ["Night Express Knight", "Heavy Freight Train Derricrane"],
  trey: ["Chronomaly Nebra Disk", "Chronomaly Crystal Skull"],
  yugo: ["Speedroid Terrortop", "Speedroid Taketomborg"],
  blue_angel: ["Trickstar Candina", "Trickstar Lycoris"],
  declan_akaba: ["D/D Savant Kepler", "D/D Gryphon"],
  soulburner: ["Salamangreat Gazelle", "Salamangreat Spinny"],
  z_one: ["Time Maiden", "Michion, the Timelord"],
  aporia: ["Meklord Nucleus Infinity Core", "Meklord Army Deployer Obbligato"],
  quattro: ["Gimmick Puppet Little Soldiers", "Gimmick Puppet Rouge Doll"],
  yuri: ["Predaplant Ophrys Scorpio", "Predaplant Darlingtonia Cobra"],
  ghost_gal: ["Altergeist Marionetter", "Altergeist Multifaker"],
  spectre: ["Sunseed Genius Loci", "Sunseed Shadow"],
  the_gore: ["Gouki Suprex", "Gouki Headbatt"],
};

export function identifyStrategy(names, bossId) {
  const key = String(bossId || "").replace(/^cpu_t\d+_/, "");
  const matches = id => Array.isArray(routes[id]) && routes[id].every(name => names.has(name));
  const specific = Boolean(matches(key));
  const id = specific ? key : Object.keys(routes).find(matches);
  if (!id) return null;
  const [lead, partner] = routes[id];
  return { id, lead, partner, specific };
}

export function isProtectedPiece(plan, name) {
  return Boolean(((plan?.families?.has("exodia") || plan?.tactics?.id === "solomon_muto") && /the Forbidden One$/.test(name)) ||
    (plan?.arena?.style === "exodia" && plan.arena.finishers.has(name)));
}

// Apply to legal options only. Never assume a search will find a particular
// target outside the choices OCGCore actually returned.
export function routeValue(plan, card, action, own, board) {
  const route = plan?.tactics;
  if (!route || !card) return 0;
  const { id, lead, partner, specific } = route;
  const name = card.name;
  const held = key => own.hand.some(c => c.name === key);
  const up = key => own.monsters.some(m => m && !m.faceDown && m.card.name === key) ||
    (own.fieldSpell && !own.fieldSpell.faceDown && own.fieldSpell.card?.name === key) ||
    own.backrow.some(m => m && !m.faceDown && m.card.name === key);
  if (action === "search") {
    if (held(name)) return 0;
    if (isProtectedPiece(plan, name)) return 8000;
    if (id === "jesse_anderson" && name.startsWith("Crystal Beast ") && !up(name) &&
        !own.graveyard.some(c => c.name === name)) return 3200;
    if (id === "alexis_rhodes" || id === "lumis_umbra" || id === "noah_kaiba") {
      const ritual = c => c.race === "Ritual" ? "spell" : c.frameType === "ritual" ? "monster" : "";
      if (ritual(card) && !own.hand.some(c => ritual(c) === ritual(card))) return 4200;
    }
    if (name === partner && (held(lead) || up(lead))) return 3600;
    if (name === lead && !up(lead)) return specific ? 3000 : 2100;
    if (name === partner && !up(partner)) return 1200;
    return 0;
  }
  if (action === "cost") {
    if (isProtectedPiece(plan, name)) return 0; // Already protected by scoreCardKeepValue.
    if (id === "chazz_princeton" && name === "Ojamagic") {
      // All three names must still be present. Check membership, never deck order.
      const live = ["Ojama Green", "Ojama Yellow", "Ojama Black"].every(n => own.deck.some(c => c.name === n));
      return live ? 3100 : 0;
    }
    if (id === "soulburner" && name === partner && up(lead)) return 1800;
    if (id === "kalin_kessler" && name === partner && held(lead)) return 2600;
    return name === lead && !up(lead) ? -500 : 0;
  }
  // Empty-field starters must precede regular summons. Deploy floodgates
  // before they would have to destroy the monsters the deck wants to keep.
  if (board?.ownCount === 0 && name === lead &&
      ((action === "special" && ["yugo", "rafael"].includes(id)) ||
       (action === "activate" && id === "crow_hogan"))) return 1500;
  if (id === "dartz" && name === partner && !board?.ownCount && held(lead)) return 1600;
  if (id === "soulburner" && name === partner && up(lead)) return 900;
  if (up(name) && action !== "activate") return 0;
  if (board?.hasStrongLead || board?.hasLethalOnBoard) return 0;
  if (name === lead) return (specific ? 600 : 350) + (held(partner) ? 210 : 0);
  return name === partner && up(lead) ? 410 : 0;
}

// Optional activations only. Avoid effects with no productive target or those
// that undo the board already built this turn.
export function holdEffect(plan, card, own, board, fromHand, mainPhase) {
  if (!card) return false;
  const name = card.name;
  const hold = comboHold(plan, card, own, board, fromHand, mainPhase);
  if (hold !== undefined) return hold;
  const enemyCards = board.oppCount + board.oppStCount;
  if (fromHand && card.race === "Field" && own.fieldSpell && !own.fieldSpell.faceDown &&
      own.fieldSpell.card?.name === name && !/when this card is activated:/i.test(card.desc || "")) return true;
  if (name === "Black Rose Dragon" && !mainPhase && (!enemyCards ||
      (board.hasBoardLead && enemyCards <= board.ownCount + board.ownStCount))) return true;
  if (name === "Crystal Abundance" && enemyCards <= board.ownCount) return true;
  if (name === "Big Evolution Pill" && !own.hand.some(c => c.race === "Dinosaur" && c.level >= 5)) return true;
  if (name === "Allure of Darkness" && board.ownHandCount > 2 &&
      !own.hand.some(c => c.attribute === "DARK" && !isProtectedPiece(plan, c.name))) return true;
  if (name === "Double Summon" && !own.hand.some(c => c.level > 0 && c.level <= 4)) return true;
  if (name === "Soul Exchange" && !own.hand.some(c => c.level >= 5 && !["ritual", "fusion"].includes(c.frameType))) return true;
  if (name === "Infernity Launcher" && !fromHand && !board.ownHandCount &&
      own.graveyard.filter(c => c.name.startsWith("Infernity ") && c.level > 0).length === 1 &&
      board.hasStrongLead) return true;
  if (name === "Gandora the Dragon of Destruction" && enemyCards < Math.max(1, board.ownCount + board.ownStCount - 1)) return true;
  if (name === "Torrential Tribute" && !board.oppCount && plan?.tactics?.id !== "yubel") return true;
  if (name === "The Seal of Orichalcos" && fromHand && board.ownFaceUpCount >= 2) return true;
  if (name === "Dark Magic Curtain" && (board.ownLp <= 2000 && board.ownCount > 0 || board.hasStrongLead)) return true;
  if (name === "Into the Void" && plan?.tactics?.id !== "kalin_kessler" && board.ownHandCount > 4) return true;
  if (name === "The Agent of Creation - Venus" && board.ownCount >= 2 &&
      !own.fusionDeck?.length && !own.hand.some(c => c.level >= 5)) return true;
  return false;
}
