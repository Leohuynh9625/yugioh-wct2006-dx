/**
 * Lightweight WindBot-Style Combo Blueprints for Yu-Gi-Oh! WCT 2006 HD.
 * Guides multi-step lines (starter -> send -> search -> climb -> OTK)
 * without slowing down OCGCore or breaking custom/unlisted decks.
 */

function countByName(engine, side, name) {
  const p = engine.players[side];
  if (!p) return 0;
  let n = 0;
  for (const m of p.monsters) if (m && !m.faceDown && m.card?.name === name) n++;
  for (const b of p.backrow) if (b && !b.faceDown && b.card?.name === name) n++;
  if (p.fieldSpell && !p.fieldSpell.faceDown && p.fieldSpell.card?.name === name) n++;
  return n;
}

function hasCardInHand(engine, side, name) {
  return (engine.players[side]?.hand || []).some((c) => c?.name === name);
}

function hasCardInGy(engine, side, name) {
  return (engine.players[side]?.graveyard || []).some((c) => c?.name === name);
}

function hasNumeronGateOnField(engine, side) {
  return (engine.players[side]?.monsters || []).some((m) => m && !m.faceDown && (m.card?.name || "").includes("Numeron Gate"));
}

function hasAnyExtraBoss(engine, side, name) {
  return (engine.players[side]?.fusionDeck || []).some((c) => c?.name === name);
}

function hasFieldNamed(engine, side, substr) {
  const fs = engine.players[side]?.fieldSpell;
  return Boolean(fs && !fs.faceDown && (fs.card?.name || "").includes(substr));
}

function hasOwnMonsterNamed(engine, side, substr) {
  return (engine.players[side]?.monsters || []).some((m) => m && !m.faceDown && (m.card?.name || "").includes(substr));
}

/**
 * Activation score adjustment in Main Phase (SELECT_IDLECMD).
 */
export function getComboActivationBonus(engine, card, act, player, board) {
  const name = card?.name || "";
  if (!name) return 0;

  if (name === "Machine Duplication" && hasAnyExtraBoss(engine, player, "Cyber Dragon Nova")) return 950;

  // 0. Yugi Signature Backup: Red-Eyes Fusion -> Red-Eyes Dark Dragoon
  if (name === "Red-Eyes Fusion" && hasAnyExtraBoss(engine, player, "Red-Eyes Dark Dragoon")) return 2500;

  // 1. Numeron OTK blueprint
  if (name === "Numeron Network") {
    if (board.ownCount === 0 && !hasNumeronGateOnField(engine, player)) return 900;
    return -350; // Calling requires controlling no monsters!
  }
  if (name === "Numeron Wall") {
    return hasFieldNamed(engine, player, "Numeron Network") ? -500 : 720;
  }
  if (name === "Planet Pathfinder") {
    return hasFieldNamed(engine, player, "Numeron Network") ? -300 : 780;
  }
  if (name === "Memories of Hope") {
    return hasNumeronGateOnField(engine, player) ? 950 : -500;
  }
  // 1b. Anna Kaboom / EARTH Machine Rail Cannon blueprint
  if (name === "Limiter Removal") {
    // NEVER fire Limiter Removal in Main Phase! It destroys ALL own Machines during the End Phase.
    // Only chain in Battle Phase when attacks are live and doubling ATK secures lethal or critical board clear.
    return engine.phase === "BATTLE" ? 420 : -2000;
  }
  if (name === "Ruffian Railcar" && act.location === 0x04 /* MZONE */) {
    // Field effect inflicts 500 burn at the cost of skipping the entire Battle Phase!
    // Never treat its GY End-Phase search clause as a reason to fire its MZONE burn when we have attackers.
    if (board.oppLp <= 500) return 2200;
    return -700;
  }
  if (name === "Urgent Schedule") {
    return board.oppCount > board.ownCount ? 940 : -500;
  }
  if (name === "Machina Redeployment") {
    return board.hasStrongLead && board.ownCount >= 2 ? -300 : 840;
  }
  if (name === "Revolving Switchyard") {
    // Activating the Field Spell itself or its search effect is great setup unless we already hold a commanding tower board with low hand.
    if (act.location === 0x02 /* HAND */) return hasFieldNamed(engine, player, "Revolving Switchyard") ? -600 : 860;
    if (board.hasStrongLead && board.ownHandCount <= 1) return -450;
    return 720;
  }

  // 2. Mathmech Circular OTK / Plan B blueprint
  if (name === "Mathmech Circular") return 880;
  if (name === "Mathmech Sigma") return 760;
  if (name === "Mathmech Addition" || name === "Mathmech Subtraction") {
    return board.ownCount > 0 ? 520 : -200;
  }
  if (name === "Mathmech Equation") {
    return hasCardInGy(engine, player, "Mathmech") || (engine.players[player]?.graveyard || []).some((c) => (c?.name || "").includes("Mathmech")) ? 640 : -300;
  }
  if (name === "Cynet Mining") {
    return hasCardInHand(engine, player, "Mathmech Circular") ? 200 : 860;
  }
  if (name === "Small World") return 700;
  if (name === "Primathmech Alembertian") return 820;
  if (name === "Splash Mage") return 790;
  if (name === "Transcode Talker") return 740;
  if (name === "Accesscode Talker") {
    return board.oppCount > 0 || board.oppStCount > 0 ? 900 : -450;
  }

  // 3. Tenpai Dragon OTK blueprint
  if (name === "Sangen Summoning") return 920;
  if (name === "Sangen Kaimen") {
    // Huge in Battle Phase, still great searcher in Main 1
    return engine.phase === "BATTLE" ? 950 : 740;
  }
  if (name === "Tenpai Dragon Paidra" || name === "Tenpai Dragon Chundra" || name === "Tenpai Dragon Genroku") {
    return 760;
  }
  if (name === "Gold Sarcophagus") return 580;

  // 4. Synchron / Cosmic Quasar blueprint
  if (name === "Tuning") return 780;
  if (name === "Junk Speeder") return 960;
  if (name === "Junk Converter") return 720;
  if (name === "Stardust Synchron") {
    return board.ownCount > 0 ? 600 : -200;
  }

  // 5. Toon blueprint
  if (name === "Toon World the Perfect World" || name === "Toon Table of Contents" || name === "Toon Bookmark") {
    return 840;
  }
  if (name === "Evil Box" && act.location === 0x02 /* HAND */) return 800;
  if (name === "Funny Dark Rabbit") return 700;

  return 0;
}

/**
 * Normal Summon preference bonus in Main Phase.
 */
export function getComboNormalSummonBonus(engine, card, player) {
  const name = card?.name || "";
  if (hasCardInHand(engine, player, "Red-Eyes Fusion") && hasAnyExtraBoss(engine, player, "Red-Eyes Dark Dragoon")) {
    // Do NOT Normal Summon before activating Red-Eyes Fusion (it locks other summons that turn).
    return -1500;
  }
  if (name === "Planet Pathfinder") return hasFieldNamed(engine, player, "Numeron Network") ? -400 : 950;
  if (name === "Cyber Dragon Core") return 950;
  if (name === "Cyber Dragon Herz" && hasCardInHand(engine, player, "Machine Duplication")) return 850;
  if (name === "Tenpai Dragon Paidra") return 900;
  if (name === "Tenpai Dragon Chundra") return 780;
  if (name === "Tenpai Dragon Fadra") return 650;
  if (name === "Dora Dora") return 720;
  if (name === "Mathmech Diameter") return hasCardInGy(engine, player, "Mathmech Sigma") ? 880 : 620;
  if (name === "Funny Dark Rabbit") return 750;
  if (name === "Junk Synchron" || name === "Stardust Synchron") return 780;
  if (name === "Galaxy Wizard") return 650;
  return 0;
}

/**
 * Special Summon (especially Extra Deck) blueprint override.
 * Returns { bonus, allowOverride } so key combo stepping stones (Splash Mage, Update Jammer,
 * Alembertian, Numeron Gates, Bident Dragion, Junk Speeder) are allowed even with lower ATK.
 */
export function getComboSpecialSummonAdvice(engine, card, sp, player, board) {
  const name = card?.name || "";
  if (!name) return { bonus: 0, allowOverride: false };

  // Numeron: never link away Gates in Main Phase 1 before attacking!
  if (hasNumeronGateOnField(engine, player) && engine.phase === "MAIN1" && sp.location === 0x40 /* EXTRA */) {
    return { bonus: -3000, allowOverride: false };
  }

  // Nova is the intermediate Xyz for Infinity.
  if (name === "Cyber Dragon Nova" && hasAnyExtraBoss(engine, player, "Cyber Dragon Infinity") && !board.hasLethalOnBoard) {
    return { bonus: 950, allowOverride: true };
  }

  // Anna Kaboom Train Xyz discipline:
  // - Super Dora (3200/4000 Quick-Effect Tower) is the premier turn-1 / non-battle / winning anchor!
  // - Gustav Max (2000 burn) -> Juggernaut Liebe (4000-6000 multi-attack) is for live Battle Phase / lethal pushes,
  //   NEVER for throwing away a live Super Dora when we cannot attack this turn!
  if (name === "Number 81: Superdreadnought Rail Cannon Super Dora") {
    if (!board.hasLethalOnBoard) {
      // In Main Phase 1 with Battle Phase open against opponent monsters, do not overlay a >= 3600 ATK
      // beater (e.g. Sephylon 4000 ATK) down into 3200 ATK Super Dora BEFORE attacking — swing first, overlay in Main 2!
      if (engine.phase === "MAIN1" && !board.cannotBattleThisTurn && !board.battleDamageZeroed && board.oppCount > 0) {
        const lv10s = (engine.players[player]?.monsters || [])
          .map((m, z) => (m && !m.faceDown && Number(m.card?.level || 0) === 10 ? (engine.getStat(player, z, "atk") ?? Number(m.card?.atk || 0)) : null))
          .filter((a) => a !== null)
          .sort((a, b) => a - b);
        if (lv10s.length >= 2 && lv10s[1] >= 3600 && lv10s[1] > board.maxOppAtk) {
          return { bonus: -650, allowOverride: false };
        }
      }
      return { bonus: 920, allowOverride: true };
    }
  }
  if (name === "Superdreadnought Rail Cannon Gustav Max") {
    if (board.oppLp <= 2000) return { bonus: 2500, allowOverride: true };
    if (!board.cannotBattleThisTurn) return { bonus: 780, allowOverride: true };
  }
  if (name === "Superdreadnought Rail Cannon Juggernaut Liebe") {
    const hasSpentGustav = (engine.players[player]?.monsters || []).some(
      (m) => m && !m.faceDown && m.card?.name === "Superdreadnought Rail Cannon Gustav Max" && (m.overlayCards?.length || 0) <= 1
    );
    const onlyDoraMaterial =
      !hasSpentGustav &&
      (engine.players[player]?.monsters || []).some(
        (m) => m && !m.faceDown && m.card?.name === "Number 81: Superdreadnought Rail Cannon Super Dora" && (m.overlayCards?.length || 0) >= 1
      );
    if (board.cannotBattleThisTurn && onlyDoraMaterial) {
      return { bonus: -2500, allowOverride: false };
    }
    if (!board.cannotBattleThisTurn && (hasSpentGustav || board.maxOppAtk > 3200)) {
      return { bonus: 1050, allowOverride: true };
    }
  }

  const cleanLethalOnBoard = Boolean(board?.hasLethalOnBoard) && (board?.oppThreatStCount ?? board?.oppStCount ?? 0) === 0;
  if (
    cleanLethalOnBoard &&
    (name === "Primathmech Alembertian" ||
      name === "Splash Mage" ||
      name === "Update Jammer" ||
      name === "Transcode Talker" ||
      name === "Junk Speeder")
  ) {
    return { bonus: -800, allowOverride: false };
  }

  // Mathmech climb sequence
  if (name === "Primathmech Alembertian" && hasOwnMonsterNamed(engine, player, "Mathmech") && !countByName(engine, player, "Primathmech Alembertian")) {
    return { bonus: 950, allowOverride: true };
  }
  if (name === "Splash Mage" && hasAnyExtraBoss(engine, player, "Accesscode Talker") && !countByName(engine, player, "Splash Mage") && board.ownCount >= 2) {
    return { bonus: 780, allowOverride: true };
  }
  if (name === "Update Jammer" && hasAnyExtraBoss(engine, player, "Accesscode Talker") && !countByName(engine, player, "Update Jammer") && board.ownCount >= 2) {
    return { bonus: 860, allowOverride: true };
  }
  if (name === "Transcode Talker" && hasAnyExtraBoss(engine, player, "Accesscode Talker") && board.ownCount >= 2) {
    return { bonus: 820, allowOverride: true };
  }
  if (name === "Accesscode Talker") {
    return { bonus: 1100, allowOverride: true };
  }
  if (name === "Geomathmech Final Sigma" && board.oppCount > 0) {
    return { bonus: 920, allowOverride: true };
  }

  // Tenpai Battle Phase Synchro climb
  if (name === "Sangenpai Bident Dragion" || name === "Sangenpai Transcendent Dragion" || name === "Trident Dragion") {
    return { bonus: 1050, allowOverride: true };
  }

  // Synchron climb
  if (name === "Junk Speeder") {
    return { bonus: 1150, allowOverride: true };
  }
  if (name === "Crystal Wing Synchro Dragon" || name === "Cosmic Quasar Dragon" || name === "Cosmic Blazar Dragon" || name === "Baronne de Fleur") {
    return { bonus: 1000, allowOverride: true };
  }

  return { bonus: 0, allowOverride: false };
}

/**
 * Specific target/search/send priorities for iconic archetype cards inside SELECT_CARD.
 */
export function getComboSelectCardBonus(engine, item, info, player, lastCard) {
  const lastName = lastCard?.name || "";
  const candName = info?.name || "";
  if (!lastName || !candName) return 0;

  if (lastName === "Cyber Emergency" && candName === "Cyber Dragon Core" && !hasCardInHand(engine, player, candName)) return 5000;
  if (lastName === "Red-Eyes Fusion") {
    if (candName === "Red-Eyes Dark Dragoon") return 5500;
    if (candName === "Dark Magician" || candName === "Red-Eyes Black Dragon") return 4500;
  }
  if (lastName === "Numeron Network") {
    return candName === "Numeron Calling" ? 5000 : -2000;
  }
  if (lastName === "Mathmech Circular") {
    if (candName === "Mathmech Sigma") return 5000;
    if (candName === "Mathmech Equation") return engine.turn === 1 ? 800 : 4000;
    if (candName === "Mathmech Superfactorial") return engine.turn === 1 ? 4500 : 900;
  }
  if (lastName === "Primathmech Alembertian") {
    if (candName === "Mathmech Diameter") return 4200;
    if (candName === "Mathmech Multiplication") return 3400;
    if (candName === "Mathmech Circular") return 4800;
  }
  if (lastName === "Cynet Mining") {
    return candName === "Mathmech Circular" ? 5000 : 0;
  }
  if (lastName === "Tenpai Dragon Paidra") {
    if (candName === "Sangen Summoning") return 5000;
    if (candName === "Sangen Kaimen") return 4200;
  }
  if (lastName === "Sangen Summoning" || lastName === "Sangen Kaimen") {
    if (candName === "Tenpai Dragon Chundra") return 4800;
    if (candName === "Tenpai Dragon Paidra") return 4400;
    if (candName === "Tenpai Dragon Genroku") return 3800;
  }
  if (lastName === "Terraforming") {
    if (candName === "Numeron Network" || candName === "Sangen Summoning" || candName === "Toon World the Perfect World") return 5000;
  }
  if (lastName === "Toon Table of Contents" || lastName === "Toon Bookmark") {
    if (candName === "Toon World the Perfect World" || candName === "Toon Bookmark" || candName === "Toon Terror") return 4200;
  }
  if (lastName === "Stardust Illumination") {
    if (candName === "Stardust Synchron") return 4500;
  }
  return 0;
}

/**
 * Chain priority bonus for archetype Battle Phase / reactive triggers.
 */
export function getComboChainBonus(engine, chainItem, card, player, board) {
  const name = card?.name || "";
  // Always detach to double ALL Numeron Gate ATK after each battle!
  if (name.includes("Numeron Gate")) return 900;
  // Limiter Removal ONLY during Battle Phase when doubling Machine ATK actually lethal-pushes or clears a superior threat!
  if (name === "Limiter Removal") {
    if (engine.phase !== "BATTLE") return -2500;
    if (board.cannotBattleThisTurn || board.battleDamageZeroed) return -2500;
    if (board.ownAttackReadyAtk > 0 && board.ownAttackReadyAtk * 2 >= board.oppLp && board.oppCount === 0 && board.oppThreatStCount === 0) {
      return 1400;
    }
    // Only burn our entire Machine board in Battle Phase if we are losing on board or pushing lethal damage!
    if (board.hasStrongLead && board.ownAttackReadyAtk < board.oppLp) return -1800;
    return board.ownAtkSum >= 2000 && (board.projectedDamage || 0) * 2 >= board.oppLp ? 850 : -1200;
  }
  // Tenpai Battle Phase Quick Effects & Synchros
  if (engine.phase === "BATTLE" && (name === "Sangen Kaimen" || name.includes("Tenpai Dragon") || name.includes("Sangenpai"))) {
    return 820;
  }
  // Numeron Wall when facing a direct attack with empty field
  if (name === "Numeron Wall" && board.ownCount === 0 && engine.turnPlayer !== player) return 860;
  // Mathmech Superfactorial on opponent's turn
  if (name === "Mathmech Superfactorial" && engine.turnPlayer !== player) return 880;
  return 0;
}

/**
 * Exact Numeron Gate attack order: attack with the Gate that still has Xyz material first!
 */
export function getComboAttackBonus(engine, atkItem, card, player) {
  const name = card?.name || "";
  if (name.includes("Numeron Gate")) {
    const slot = engine.players[player]?.monsters[atkItem.sequence];
    const mats = slot?.overlayCards?.length || 0;
    return mats > 0 ? 4000 : -500;
  }
  if (name === "Accesscode Talker" || name === "Trident Dragion" || name === "Geomathmech Final Sigma") {
    return 600;
  }
  return 0;
}
