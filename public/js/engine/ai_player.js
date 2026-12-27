/**
 * Tactical CPU Duelist AI for WCT 2006 HD.
 * Returns individual actions so the UI can pace each AI move with smooth 500ms beats,
 * or runs step-by-step in headless Node verification.
 */

import { getCardScript } from "./card_scripts.js";

export function decideAiTrapResponse(engine, responderSide, trigger, candidates) {
  if (!candidates.length) return null;
  const opp = 1 - responderSide;

  if (trigger === "onAttackDeclare" && engine.pendingAttack) {
    const att = engine.pendingAttack;
    const attAtk = engine.getStat(att.attackerOwner, att.attackerZone, "atk");
    const dZone = att.defenderZone;
    const defSlot = dZone !== null ? engine.players[responderSide].monsters[dZone] : null;
    const defStat = defSlot
      ? engine.getStat(responderSide, dZone, defSlot.pos === "ATK" ? "atk" : "def")
      : 0;

    // Only spend battle trap if attack would actually hurt us or destroy our monster
    const dangerous =
      dZone === null ||
      (defSlot.pos === "ATK" && attAtk >= defStat) ||
      (defSlot.pos === "DEF" && attAtk > defStat);

    if (!dangerous) return null;

    // Prioritize Mirror Force if >=2 ATK monsters, then Sakuretsu / Magic Cylinder / Widespread / Negate Attack / Quick-Plays
    const order = ["Mirror Force", "Sakuretsu Armor", "Widespread Ruin", "Magic Cylinder", "Negate Attack", "Book of Moon", "Enemy Controller", "Scapegoat", "Waboku", "Threatening Roar", "Enchanted Javelin"];
    for (const name of order) {
      const hit = candidates.find((c) => c.card.name === name);
      if (hit) {
        if (name === "Mirror Force") {
          const atkCount = engine.getFieldMonsters(opp).filter((m) => m.pos === "ATK" && !m.faceDown).length;
          if (atkCount >= 2 || candidates.length === 1) return hit;
          continue;
        }
        return hit;
      }
    }
    return candidates[0];
  }

  if (trigger === "onSummon" && engine.lastSummoned) {
    const ls = engine.lastSummoned;
    const m = engine.players[ls.owner].monsters[ls.zone];
    if (!m) return null;
    const atk = engine.getStat(ls.owner, ls.zone, "atk");
    const bth = candidates.find((c) => c.card.name === "Bottomless Trap Hole");
    if (bth && atk >= 1500) return bth;
    const th = candidates.find((c) => c.card.name === "Trap Hole");
    if (th && atk >= 1400) return th;
    const tt = candidates.find((c) => c.card.name === "Torrential Tribute");
    if (tt && engine.getFieldMonsters(opp).length >= engine.getFieldMonsters(responderSide).length + 1) {
      return tt;
    }
    return null;
  }

  if ((trigger === "onSpellTrapActivate" || trigger === "onTrapActivate") && engine.pendingChainAction) {
    const act = engine.pendingChainAction;
    if (act.owner === opp) {
      const highValue = ["Heavy Storm", "Raigeki", "Dark Hole", "Mirror Force", "Monster Reborn", "Snatch Steal", "Power Bond"].includes(act.card.name);
      const sj = candidates.find((c) => c.card.name === "Solemn Judgment");
      if (sj && highValue && engine.players[responderSide].lp > 2500) return sj;
      const st = candidates.find((c) => c.card.name === "Seven Tools of the Bandit");
      if (st && act.isTrap && engine.players[responderSide].lp > 1500) return st;
      // Chain Quick-Play MST from hand or set if opponent activated a Continuous/Equip Spell/Trap!
      if (["Premature Burial", "Snatch Steal", "Call of the Haunted", "Swords of Revealing Light", "Gravity Bind", "Royal Decree"].includes(act.card.name)) {
        const mst = candidates.find((c) => c.card.name === "Mystical Space Typhoon" || c.card.name === "Dust Tornado");
        if (mst) return mst;
      }
    }
    return null;
  }

  if (trigger === "onPhaseEnd" && engine.phase === "MAIN2") {
    const endPlay = candidates.find((c) =>
      ["Dust Tornado", "Mystical Space Typhoon", "Jar of Greed"].includes(c.card.name)
    );
    if (endPlay) return endPlay;
    return null;
  }

  return null;
}

/**
 * Picks and executes ONE tactical action for `side`.
 * Returns `{ acted: boolean, description: string }` so UI can animate step-by-step.
 */
export function stepAiTurn(engine, side) {
  if (engine.winner !== null || engine.turnPlayer !== side) {
    return { acted: false, description: "" };
  }

  const opp = 1 - side;
  const p = engine.players[side];

  // Auto-resolve any pending prompt if somehow left open
  if (engine.pendingChain) {
    const z = decideAiTrapResponse(engine, engine.pendingChain.responder, engine.pendingChain.trigger, engine.pendingChain.candidates);
    engine.resolvePendingChain(z);
    return { acted: true, description: "Resolved Chain" };
  }
  if (engine.pendingDiscard) {
    const idxs = [];
    for (let i = 0; i < engine.pendingDiscard.count; i++) idxs.push(i);
    engine.resolveDiscard(idxs);
    return { acted: true, description: "Discarded cards" };
  }
  if (engine.pendingHandSet) {
    engine.resolveHandSet(null);
    return { acted: true, description: "Resolved Hand Set" };
  }
  if (engine.pendingOption) {
    engine.resolveOptionPrompt(engine.pendingOption.options[0]?.id);
    return { acted: true, description: "Resolved Effect Option" };
  }
  if (engine.pendingGravePick) {
    engine.resolveGravePick(0);
    return { acted: true, description: "Resolved GY Selection" };
  }
  if (engine.pendingFieldPick) {
    engine.resolveFieldTargetPick(engine.pendingFieldPick.candidates[0]);
    return { acted: true, description: "Resolved Target Selection" };
  }
  if (engine.pendingReplay) {
    engine.resolveBattleReplay({ cancel: true });
    return { acted: true, description: "Resolved Battle Replay" };
  }

  if (engine.phase === "MAIN1") {
    // 1. Activate pure advantage Spells (Pot of Greed, Graceful Charity, ROTA, Reinforcement)
    const advOrder = ["Pot of Greed", "Graceful Charity", "Reinforcement of the Army", "The Warrior Returning Alive", "Upstart Goblin", "Pot of Avarice"];
    for (const sName of advOrder) {
      const hi = p.hand.findIndex((c) => c.name === sName);
      if (hi !== -1 && engine.canActivateFromHand(side, hi).ok) {
        engine.activateSpellFromHand(side, hi);
        return { acted: true, description: `Activated ${sName}` };
      }
    }

    // 2. Clear opponent backrow before committing
    const oppBrCount = engine.getFieldBackrow(opp).length + (engine.players[opp].fieldSpell ? 1 : 0);
    if (oppBrCount >= 2) {
      const hs = p.hand.findIndex((c) => c.name === "Heavy Storm");
      if (hs !== -1 && engine.getFieldBackrow(side).length <= oppBrCount && engine.canActivateFromHand(side, hs).ok) {
        engine.activateSpellFromHand(side, hs);
        return { acted: true, description: "Activated Heavy Storm" };
      }
    }
    if (oppBrCount >= 1) {
      const mst = p.hand.findIndex((c) => c.name === "Mystical Space Typhoon" || c.name === "Stamping Destruction" || c.name === "Dark Magic Attack");
      if (mst !== -1 && engine.canActivateFromHand(side, mst).ok) {
        const cName = p.hand[mst].name;
        engine.activateSpellFromHand(side, mst);
        return { acted: true, description: `Activated ${cName}` };
      }
    }

    // 3. Activate Field Spell if none active
    for (let i = 0; i < p.hand.length; i++) {
      const c = p.hand[i];
      if ((c.race || "").toLowerCase() === "field" && !p.fieldSpell && engine.canActivateFromHand(side, i).ok) {
        engine.activateSpellFromHand(side, i);
        return { acted: true, description: `Activated ${c.name}` };
      }
    }

    // 4. Special Summon from hand (Cyber Dragon, BLS Envoy, Chaos Sorcerer, Red-Eyes Darkness)
    for (let i = 0; i < p.hand.length; i++) {
      if (engine.canSpecialSummonFromHand(side, i)) {
        const name = p.hand[i].name;
        engine.specialSummonFromHand(side, i);
        return { acted: true, description: `Special Summoned ${name}` };
      }
    }

    // 5. Monster Removal / Steal / Revival Spells
    const oppMons = engine.getFieldMonsters(opp);
    if (oppMons.length > 0) {
      const myMaxAtk = Math.max(0, ...engine.getFieldMonsters(side).map((m) => engine.getStat(side, m.zone, "atk")));
      const oppMaxAtk = Math.max(0, ...oppMons.filter((m) => !m.faceDown).map((m) => engine.getStat(opp, m.zone, "atk")));

      for (const remName of ["Raigeki", "Snatch Steal", "Change of Heart", "Smashing Ground", "Fissure", "Brain Control", "Lightning Vortex"]) {
        const hi = p.hand.findIndex((c) => c.name === remName);
        if (hi !== -1 && engine.canActivateFromHand(side, hi).ok) {
          if (remName === "Dark Hole" && engine.getFieldMonsters(side).length >= oppMons.length) continue;
          engine.activateSpellFromHand(side, hi);
          return { acted: true, description: `Activated ${remName}` };
        }
      }
      if (oppMons.some((m) => m.faceDown)) {
        const noc = p.hand.findIndex((c) => c.name === "Nobleman of Crossout");
        if (noc !== -1 && engine.canActivateFromHand(side, noc).ok) {
          engine.activateSpellFromHand(side, noc);
          return { acted: true, description: "Activated Nobleman of Crossout" };
        }
      }
      if (oppMaxAtk > myMaxAtk) {
        const dh = p.hand.findIndex((c) => c.name === "Dark Hole");
        if (dh !== -1 && engine.canActivateFromHand(side, dh).ok) {
          engine.activateSpellFromHand(side, dh);
          return { acted: true, description: "Activated Dark Hole" };
        }
      }
    }

    // Revival Spells
    for (const revName of ["Monster Reborn", "Premature Burial", "Book of Life", "Call of the Haunted"]) {
      const hi = p.hand.findIndex((c) => c.name === revName);
      if (hi !== -1 && engine.canActivateFromHand(side, hi).ok) {
        engine.activateSpellFromHand(side, hi);
        return { acted: true, description: `Activated ${revName}` };
      }
    }

    // Fusion Spells
    for (const fusName of ["Power Bond", "Miracle Fusion", "Polymerization"]) {
      const hi = p.hand.findIndex((c) => c.name === fusName);
      if (hi !== -1 && engine.canActivateFromHand(side, hi).ok) {
        engine.activateSpellFromHand(side, hi);
        return { acted: true, description: `Activated ${fusName}` };
      }
    }

    // 6. Flip Summon any set monster if safe or helpful
    for (let z = 0; z < 5; z++) {
      if (engine.canFlipSummon(side, z)) {
        const m = p.monsters[z];
        const sc = getCardScript(m.card);
        if (sc?.onFlip || (m.card.atk || 0) >= 1400) {
          engine.flipSummon(side, z);
          return { acted: true, description: `Flip Summoned ${m.card.name}` };
        }
      }
    }

    // 7. Smart Normal Summon or Set
    if (!p.summonedThisTurn && !p.cannotSummonThisTurn) {
      const ownMons = engine.getFieldMonsters(side);
      // Evaluate best Tribute Summon vs best Level <=4 Summon
      let bestChoice = null;
      let bestScore = -9999;

      p.hand.forEach((c, hi) => {
        const check = engine.canNormalSummonOrSet(side, hi);
        if (!check.ok) return;
        const req = check.tributesRequired;
        const atk = c.atk || 0;
        const def = c.def || 0;
        const sc = getCardScript(c);

        if (req === 0) {
          const isFlip = Boolean(sc?.onFlip) || atk < 1000 && def >= 1500;
          const score = isFlip ? 1600 : atk;
          if (score > bestScore) {
            bestScore = score;
            bestChoice = { hi, isSet: isFlip, tributes: [] };
          }
        } else {
          // Only tribute monsters strictly weaker than the boss (unless boss has strong on-summon removal)
          const sortedOwn = [...ownMons].sort((a, b) => engine.getStat(side, a.zone, "atk") - engine.getStat(side, b.zone, "atk"));
          const maxTribAtk = Math.max(...sortedOwn.slice(0, req).map((m) => engine.getStat(side, m.zone, "atk")));
          const bonus = ["Zaborg the Thunder Monarch", "Mobius the Frost Monarch", "Thestalos the Firestorm Monarch", "Jinzo"].includes(c.name) ? 500 : 0;
          if (atk + bonus > maxTribAtk + 200) {
            const score = atk + bonus;
            if (score > bestScore) {
              bestScore = score;
              bestChoice = { hi, isSet: false, tributes: sortedOwn.slice(0, req).map((m) => m.zone) };
            }
          }
        }
      });

      if (bestChoice) {
        const name = p.hand[bestChoice.hi].name;
        engine.normalSummonOrSet(side, bestChoice.hi, bestChoice.isSet, bestChoice.tributes);
        return { acted: true, description: `${bestChoice.isSet ? "Set" : "Summoned"} ${name}` };
      }
    }

    // 8. Ignition effects (Breaker, Exiled Force, BLS, Chaos Sorcerer)
    for (let z = 0; z < 5; z++) {
      if (engine.canUseMonsterIgnition(side, z)) {
        const m = p.monsters[z];
        if (m.card.name === "Exiled Force") {
          const oppBest = Math.max(0, ...engine.getFieldMonsters(opp).map((x) => engine.getStat(opp, x.zone, "atk")));
          if (oppBest < 1600) continue;
        }
        engine.useMonsterIgnition(side, z);
        return { acted: true, description: `Activated ${m.card.name} effect` };
      }
    }

    // 9. Equip Spells onto strongest own monster
    if (engine.getFieldMonsters(side).some((m) => !m.faceDown)) {
      for (let i = 0; i < p.hand.length; i++) {
        const c = p.hand[i];
        if ((c.race || "").toLowerCase() === "equip" && c.name !== "Snatch Steal" && engine.canActivateFromHand(side, i).ok) {
          const bestOwn = engine.getFieldMonsters(side)
            .filter((m) => !m.faceDown)
            .sort((a, b) => engine.getStat(side, b.zone, "atk") - engine.getStat(side, a.zone, "atk"))[0];
          if (bestOwn) {
            engine.activateSpellFromHand(side, i, { owner: side, zone: bestOwn.zone });
            return { acted: true, description: `Equipped ${c.name} to ${bestOwn.card.name}` };
          }
        }
      }
    }

    // 10. Activate useful Continuous Spells (Swords of Revealing Light if losing board)
    const swordsIdx = p.hand.findIndex((c) => c.name === "Swords of Revealing Light");
    if (swordsIdx !== -1 && engine.getFieldMonsters(opp).length > engine.getFieldMonsters(side).length && engine.canActivateFromHand(side, swordsIdx).ok) {
      engine.activateSpellFromHand(side, swordsIdx);
      return { acted: true, description: "Activated Swords of Revealing Light" };
    }

    // 11. Activate Set Call of the Haunted / Dust Tornado if ready
    for (const s of engine.getFieldBackrow(side)) {
      if (s.faceDown && (s.card.name === "Call of the Haunted" || s.card.name === "Dust Tornado") && engine.canActivateSetBackrow(side, s.zone, "any")) {
        engine.activateSetBackrow(side, s.zone);
        return { acted: true, description: `Activated ${s.card.name}` };
      }
    }

    // 12. Switch weak ATK monsters to DEF / strong DEF monsters to ATK
    for (const m of engine.getFieldMonsters(side)) {
      if (engine.canChangePosition(side, m.zone)) {
        const atk = engine.getStat(side, m.zone, "atk");
        const def = engine.getStat(side, m.zone, "def");
        const oppMaxAtk = Math.max(0, ...engine.getFieldMonsters(opp).filter((x) => !x.faceDown).map((x) => engine.getStat(opp, x.zone, "atk")));
        if (m.pos === "DEF" && atk >= 1400 && atk >= oppMaxAtk) {
          engine.changePosition(side, m.zone);
          return { acted: true, description: `Switched ${m.card.name} to ATK` };
        }
        if (m.pos === "ATK" && atk < 1000 && def > atk && oppMons.length > 0) {
          engine.changePosition(side, m.zone);
          return { acted: true, description: `Switched ${m.card.name} to DEF` };
        }
      }
    }

    // 13. Set Traps / Quick-Plays before Battle Phase
    for (let i = 0; i < p.hand.length; i++) {
      const c = p.hand[i];
      if ((engine.isTrapCard(c) || (c.race || "").toLowerCase() === "quick-play") && engine.canSetSpellTrap(side, i)) {
        engine.setSpellTrap(side, i);
        return { acted: true, description: "Set a Spell/Trap card" };
      }
    }

    // Move to Battle Phase (or End if Turn 1)
    engine.advancePhase();
    return { acted: true, description: `Entered ${engine.phase}` };
  }

  if (engine.phase === "BATTLE") {
    // Activate Limiter Removal from hand in Battle Phase if we have Machines
    const lrIdx = p.hand.findIndex((c) => c.name === "Limiter Removal");
    if (
      lrIdx !== -1 &&
      engine.canActivateFromHand(side, lrIdx).ok &&
      engine.getFieldMonsters(side).some((m) => !m.faceDown && (m.card.race || "").toLowerCase() === "machine" && engine.canAttackWith(side, m.zone))
    ) {
      engine.activateSpellFromHand(side, lrIdx);
      return { acted: true, description: "Activated Limiter Removal" };
    }

    // Pick an attacker with a profitable attack
    for (const att of engine.getFieldMonsters(side)) {
      if (!engine.canAttackWith(side, att.zone)) continue;
      const myAtk = engine.getStat(side, att.zone, "atk");
      const targets = engine.getValidAttackTargets(side, att.zone);
      if (!targets.length) continue;

      const direct = targets.find((t) => t.type === "DIRECT");
      if (direct && (engine.getFieldMonsters(opp).length === 0 || myAtk > 0)) {
        engine.declareAttack(side, att.zone, null);
        return { acted: true, description: `${att.card.name} attacks directly!` };
      }

      // Evaluate best monster target
      const monsterTargets = targets.filter((t) => t.type === "MONSTER");
      // Prefer face-up ATK monsters we can beat (highest ATK <= myAtk), then DEF monsters we beat, then face-down if myAtk >= 1400
      let bestTarget = null;
      let bestScore = -9999;

      for (const t of monsterTargets) {
        const m = t.slot;
        if (m.faceDown) {
          const score = myAtk >= 1400 ? 500 : -500;
          if (score > bestScore) {
            bestScore = score;
            bestTarget = t;
          }
        } else if (m.pos === "ATK") {
          const eAtk = engine.getStat(opp, m.zone, "atk");
          if (myAtk > eAtk) {
            const score = 2000 + eAtk;
            if (score > bestScore) {
              bestScore = score;
              bestTarget = t;
            }
          } else if (myAtk === eAtk && engine.getFieldMonsters(side).length >= engine.getFieldMonsters(opp).length) {
            const score = 400;
            if (score > bestScore) {
              bestScore = score;
              bestTarget = t;
            }
          }
        } else {
          const eDef = engine.getStat(opp, m.zone, "def");
          if (myAtk > eDef) {
            const score = 1500 + eDef;
            if (score > bestScore) {
              bestScore = score;
              bestTarget = t;
            }
          }
        }
      }

      if (bestTarget && bestScore > 0) {
        engine.declareAttack(side, att.zone, bestTarget.zone);
        return { acted: true, description: `${att.card.name} attacks!` };
      }
    }

    // Done attacking
    engine.advancePhase();
    return { acted: true, description: `Entered ${engine.phase}` };
  }

  if (engine.phase === "MAIN2") {
    // Set any remaining defensive Traps/Quick-Plays
    for (let i = 0; i < p.hand.length; i++) {
      const c = p.hand[i];
      if ((engine.isTrapCard(c) || (c.race || "").toLowerCase() === "quick-play") && engine.canSetSpellTrap(side, i)) {
        engine.setSpellTrap(side, i);
        return { acted: true, description: "Set a Spell/Trap card" };
      }
    }
    engine.endTurn();
    return { acted: true, description: "Ended Turn" };
  }

  if (engine.phase === "END") {
    engine.advancePhase();
    return { acted: true, description: "Turn Complete" };
  }

  return { acted: false, description: "" };
}
