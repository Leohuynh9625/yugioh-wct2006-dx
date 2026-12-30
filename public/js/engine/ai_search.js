import { OcgLocation, OcgPosition, OcgMessageType as Msg, OcgResponseType as Resp, SelectIdleCMDAction as Idle } from "./ocg_engine.js";
import { getTacticalModifiers } from "./boss_profiles.js";
import { getCardRoles } from "./ai_roles.js";

// Compare up to four opening moves and follow each for up to four actions.
// Only the first action is committed. Replan after any real response.
function shortlist(moves, prompt, width) {
  const seen = new Set();
  const result = [];
  const keyOf = (move) => {
    const { action, index } = move.response;
    const pool =
      action === Idle.SELECT_ACTIVATE ? prompt.activates :
      action === Idle.SELECT_SUMMON ? prompt.summons :
      action === Idle.SELECT_MONSTER_SET ? prompt.monster_sets :
      prompt.special_summons;
    const item = pool?.[index] || {};
    return [action, item.code, item.location, item.description].join("/");
  };
  const tryPush = (move) => {
    if (!move || result.length >= width) return;
    const key = keyOf(move);
    if (seen.has(key)) return;
    seen.add(key);
    result.push(move);
  };
  tryPush(moves[0]);
  if (moves[0]?.response.action === Idle.SELECT_SUMMON) {
    tryPush(moves.find((m) => m.response.action === Idle.SELECT_MONSTER_SET));
  }
  // Always keep action-type diversity so search compares combos against defensive sets & activations.
  if (width >= 3) {
    tryPush(moves.find((m) => m.response.action === Idle.SELECT_ACTIVATE));
    tryPush(moves.find((m) => m.response.action === Idle.SELECT_SUMMON));
    tryPush(moves.find((m) => m.response.action === Idle.SELECT_MONSTER_SET));
  }
  for (const move of moves) {
    tryPush(move);
    if (result.length === width) break;
  }
  return result;
}

function getMultiAttackInfo(card, overlays = 0, bonusAttacks = 1) {
  const d = String(card?.desc || "").toLowerCase();
  const baseBonus = Math.max(1, Number(bonusAttacks || 1));
  if (!d) return { maxAttacks: baseBonus, monstersOnlyExtra: false, allMonsters: false };
  if (/can attack all monsters your opponent controls, once each/.test(d)) {
    return { maxAttacks: baseBonus, monstersOnlyExtra: false, allMonsters: true };
  }
  if (/number of attacks[^.]*materials attached[^.]*\+\s*1|attack monsters[^.]*materials attached[^.]*\+\s*1|make attacks on monsters[^.]*number of materials attached[^.]*\+\s*1/.test(d)) {
    return { maxAttacks: Math.max(baseBonus, Math.min(4, Math.max(1, Number(overlays || 0) + 1))), monstersOnlyExtra: true, allMonsters: false };
  }
  if (/(?:this card )?can make up to 3 attacks? during each battle phase|(?:this card )?can attack thrice/.test(d) && !/that (?:link|fusion|synchro|xyz) monster can make/.test(d)) {
    return { maxAttacks: Math.max(baseBonus, 3), monstersOnlyExtra: /on monsters/.test(d), allMonsters: false };
  }
  if (/(?:this card )?can make (?:a second|up to 2) attacks? during each battle phase|(?:this card )?can attack twice during each battle phase/.test(d) && !/that (?:link|fusion|synchro|xyz) monster can make/.test(d)) {
    return { maxAttacks: Math.max(baseBonus, 2), monstersOnlyExtra: /on monsters/.test(d), allMonsters: false };
  }
  return { maxAttacks: baseBonus, monstersOnlyExtra: false, allMonsters: false };
}

// Compact Zero-Cheat board signature for per-search evaluation memoization & transposition skipping.
// Never inspects opponent hand/deck or face-down/masked card identities.
function boardSignature(fork, side, drawn, milled) {
  if (!fork?.players) return null;
  const own = fork.players[side];
  const opp = fork.players[1 - side];
  if (!own || !opp) return null;
  const ownMons = (own.monsters || []).map((m, z) =>
    m ? `${z}:${m.card?.id || 0}:${m.pos}:${m.faceDown ? 1 : 0}:${m.liveAtk ?? 0}:${m.overlayCards?.length || 0}:${m.disabled ? 1 : 0}` : ""
  ).join(",");
  const oppMons = (opp.monsters || []).map((m, z) => {
    if (!m) return "";
    if (m.faceDown || m._maskedHidden) return `${z}:FD:${m.pos}`;
    return `${z}:${m.card?.id || 0}:${m.pos}:${m.liveAtk ?? 0}:${m.liveDef ?? 0}:${m.overlayCards?.length || 0}:${m.disabled ? 1 : 0}`;
  }).join(",");
  const ownSt = (own.backrow || []).map((b, z) =>
    b ? `${z}:${b.card?.id || 0}:${b.faceDown ? 1 : 0}:${b.disabled ? 1 : 0}` : ""
  ).join(",");
  const oppSt = (opp.backrow || []).map((b, z) => {
    if (!b) return "";
    if (b.faceDown || b._maskedHidden) return `${z}:FD`;
    return `${z}:${b.card?.id || 0}:${b.disabled ? 1 : 0}`;
  }).join(",");
  return [
    fork.winner ?? "N",
    fork.phase || "",
    fork.pendingPrompt?.to_bp ? 1 : 0,
    own.lp ?? 0,
    opp.lp ?? 0,
    own.hand?.length ?? 0,
    opp.hand?.length ?? 0,
    own.graveyard?.length ?? 0,
    opp.graveyard?.length ?? 0,
    drawn,
    milled,
    fork._turnDamageZeroed?.[side] ? 1 : 0,
    fork._turnDamageHalved?.[side] ? 1 : 0,
    fork._turnEndSelfWipe?.[side] ? 1 : 0,
    own.fieldSpell ? `${own.fieldSpell.card?.id || 0}:${own.fieldSpell.disabled ? 1 : 0}` : "",
    opp.fieldSpell ? ((opp.fieldSpell.faceDown || opp.fieldSpell._maskedHidden) ? "FD" : `${opp.fieldSpell.card?.id || 0}:${opp.fieldSpell.disabled ? 1 : 0}`) : "",
    ownMons,
    oppMons,
    ownSt,
    oppSt,
  ].join("|");
}

// A conservative Main 1 forecast, not a declaration of battle. A defender
// consumes one attacker slot. Multi-attackers expand into virtual slots.
// A set or hidden-masked card never contributes its hidden stats.
function estimateDamage(fork, side, b) {
  if (!b.ownMonAtks || b.cannotBattleThisTurn || b.battleDamageZeroed || fork._turnDamageZeroed?.[side]) return 0;
  const blockers = [];
  let clear = true;
  for (const m of fork.players?.[1 - side]?.monsters || []) {
    if (!m) continue;
    if (m.faceDown || m._maskedHidden || /cannot be destroyed by battle|no battle damage|takes? (?:any|all) battle damage you/i.test(m.card?.desc)) {
      clear = false;
      continue;
    }
    const defense = m.pos === "DEF";
    blockers.push({ defense, power: defense ? m.liveDef ?? m.card.def : m.liveAtk ?? m.card.atk });
  }
  const attacks = [];
  for (const m of b.ownMonAtks) {
    if (m.faceDown || m.pos !== "ATK" || m.atk <= 0) continue;
    if (/\bthis card cannot (?:declare an )?attack\b(?! directly)/i.test(m.card?.desc)) continue;
    const slot = fork.players?.[side]?.monsters?.[m.zone];
    const bonusAtks = fork._turnBonusAttacks?.[side]?.get(m.zone) || 1;
    const ma = slot?.disabled ? { maxAttacks: bonusAtks, monstersOnlyExtra: false, allMonsters: false } : getMultiAttackInfo(m.card, slot?.overlayCards?.length || 0, bonusAtks);
    const totalSlots = ma.allMonsters ? Math.max(1, blockers.length) : ma.maxAttacks;
    for (let k = 0; k < totalSlots; k++) {
      attacks.push({
        atk: m.atk,
        card: m.card,
        canDirectSlot: !(ma.allMonsters && k > 0) && !(ma.monstersOnlyExtra && k > 0),
      });
    }
  }
  attacks.sort((a, x) => a.atk - x.atk);

  let damage = 0;
  for (const { defense, power } of blockers.sort((a, x) => x.power - a.power)) {
    const index = attacks.findIndex(m => m.atk > power);
    if (index < 0) { clear = false; continue; }
    const [m] = attacks.splice(index, 1);
    if (!defense || getCardRoles(m.card).isPiercing) damage += m.atk - power;
  }
  if (clear) {
    for (const m of attacks) {
      if (m.canDirectSlot && !getCardRoles(m.card).isDirectAtkLock) damage += m.atk;
    }
  }
  if (b.battleDamageHalved || fork._turnDamageHalved?.[side]) {
    damage = Math.floor(damage / 2);
  }
  return damage;
}

// A negate or quick-disruption without the discard or Xyz units to pay its cost is not live.
// Score opponent face-up public information only. Unknown draws count as cards only.
function interaction(player, own, drawn) {
  let value = 0;
  let discards = player.hand?.length || 0;
  for (const m of player.monsters || []) {
    if (!m || m.faceDown || m.disabled || (!own && m._maskedHidden)) continue;
    const roles = getCardRoles(m.card);
    const desc = m.card?.desc || "";
    if (roles.isFloodgate) value += 0.85;
    if (roles.isAttackFloodgate) value += 0.65;

    const overlays = m.overlayCards?.length ?? 0;
    const detachSentence = desc.split(/[.\n]/).find(sentence => /negate|quick effect|during either player's turn/i.test(sentence) && sentence.includes(";"))?.split(";")[0] || "";
    const reqUnits = Number(detachSentence.match(/detach (\d+)/i)?.[1] || 0);
    const reqDiscard = Number(detachSentence.match(/discard (\d+)/i)?.[1] || 0);
    const canPayQuick = reqUnits <= overlays && reqDiscard <= discards;

    if (roles.isQuickProtection) {
      const needsDetachForProtect = /detach \d+[^.]*unaffected|detach \d+[^.]*cannot be destroyed/i.test(desc);
      if (!needsDetachForProtect || overlays > 0) {
        value += needsDetachForProtect ? 0.95 : 0.65;
      }
    }
    // Check Xyz attached materials that grant a live quick pop when detached (e.g. Heavy Freight Train Derricrane under Super Dora).
    if (overlays > 0 && Array.isArray(m.overlayCards) && (/\bquick effect\b|during either player's turn/i.test(desc))) {
      const hasPopMat = m.overlayCards.some((oc) => getCardRoles(oc).isMaterialBonus && /destroy|banish|negate/i.test(oc?.desc || ""));
      if (hasPopMat) value += 0.8;
    }

    if (!roles.isOmniNegate && !roles.isQuickDisruption && !(/\bquick effect\b/i.test(desc) && roles.isRemoval)) continue;
    if (!canPayQuick) continue;
    discards -= reqDiscard;
    value += roles.isOmniNegate ? 1.05 : 0.7;
  }
  for (const m of player.backrow || []) {
    if (!m || m.disabled || (!own && (m.faceDown || m._maskedHidden))) continue;
    const r = getCardRoles(m.card);
    if (r.isOmniNegate || r.isFloodgate || r.isAttackFloodgate || (r.isRemoval && m.card?.frameType === "trap")) value += 0.65;
  }
  if (own && !drawn) {
    const answers = new Set((player.hand || []).filter(c => getCardRoles(c).isHandtrap).map(c => c.name));
    value += 0.65 * answers.size;
  }
  return value;
}

function estimateIncomingCrackback(fork, side, b) {
  const oppMonsters = fork.players?.[1 - side]?.monsters;
  if (!Array.isArray(oppMonsters) || !b?.ownLp) return 0;

  const oppAttackers = [];
  for (let z = 0; z < oppMonsters.length; z++) {
    const m = oppMonsters[z];
    if (!m || m.faceDown || m._maskedHidden) continue;
    const desc = String(m.card?.desc || "");
    if (/\bthis card cannot (?:declare an )?attack\b(?! directly)/i.test(desc)) continue;
    const atk = Number(m.liveAtk ?? m.card?.atk ?? 0);
    if (atk <= 0) continue;
    const isDef = m.pos === "DEF" && m.card?.frameType !== "link";
    const clearStat = isDef ? Number(m.liveDef ?? m.card?.def ?? 0) : atk;
    oppAttackers.push({
      atk,
      clearStat,
      piercing: getCardRoles(m.card).isPiercing,
      battleSafe: /cannot be destroyed by (?:either )?battle/i.test(desc),
    });
  }
  if (!oppAttackers.length) return 0;
  oppAttackers.sort((a, x) => x.atk - a.atk);

  // Only remove threats our ready attackers strictly beat if our Battle Phase is actually open and unblocked this turn!
  const canClearInBattle =
    fork.phase === "MAIN1" &&
    fork.pendingPrompt?.to_bp &&
    !b.cannotBattleThisTurn &&
    (fork.turn ?? 2) > 1 &&
    Array.isArray(b.ownMonAtks);
  if (canClearInBattle) {
    const ready = b.ownMonAtks
      .filter(
        (m) =>
          !m.faceDown &&
          (m.pos === "ATK" || m.card?.frameType === "link") &&
          m.atk > 0 &&
          !/\bthis card cannot (?:declare an )?attack\b(?! directly)/i.test(m.card?.desc || ""),
      )
      .map((m) => m.atk)
      .sort((a, x) => a - x);
    for (let i = 0; i < oppAttackers.length; ) {
      const opp = oppAttackers[i];
      if (opp.battleSafe) {
        i++;
        continue;
      }
      const idx = ready.findIndex((a) => a > opp.clearStat);
      if (idx >= 0) {
        ready.splice(idx, 1);
        oppAttackers.splice(i, 1);
      } else {
        i++;
      }
    }
  }
  if (!oppAttackers.length) return 0;

  const selfWipeDoomed = Boolean(fork._turnEndSelfWipe?.[side]);
  const ownMons = selfWipeDoomed ? [] : (Array.isArray(b.ownMonAtks) ? b.ownMonAtks : []);
  const vulnerableAtk = [];
  const walls = [];
  for (const m of ownMons) {
    const desc = String(m.card?.desc || "").toLowerCase();
    const roles = getCardRoles(m.card);
    const safe = desc.includes("cannot be destroyed by battle") || desc.includes("no battle damage") ||
      (roles.isQuickProtection && (fork.players?.[side]?.monsters?.[m.zone]?.overlayCards?.length || 0) > 0);
    const isAtkPos = !m.faceDown && (m.pos === "ATK" || m.card?.frameType === "link");
    if (isAtkPos && !safe) {
      vulnerableAtk.push(Number(m.atk || 0));
    } else {
      const defVal = m.faceDown
        ? null
        : Number(fork.players?.[side]?.monsters?.[m.zone]?.liveDef ?? m.card?.def ?? 0);
      walls.push({ defVal, battleSafe: safe });
    }
  }
  vulnerableAtk.sort((a, x) => a - x);

  let damage = 0;
  for (const opp of oppAttackers) {
    const vIdx = vulnerableAtk.findIndex((a) => opp.atk > a);
    if (vIdx >= 0) {
      damage += opp.atk - vulnerableAtk[vIdx];
      vulnerableAtk.splice(vIdx, 1);
      continue;
    }
    if (walls.length > 0) {
      const w = walls.shift();
      if (opp.piercing && w.defVal !== null && opp.atk > w.defVal && !w.battleSafe) {
        damage += opp.atk - w.defVal;
      }
      continue;
    }
    if (vulnerableAtk.length === 0) {
      damage += opp.atk;
    }
  }
  return damage;
}

export function scoreSearchPosition(fork, side, evaluate, drawn = 0, mods = null, milled = 0) {
  if (fork.winner !== null && fork.winner !== undefined) {
    return fork.winner === side ? 1e6 : fork.winner === 1 - side ? -1e6 : 0;
  }
  const b = evaluate(fork, side, drawn + milled);
  const profileId = mods?.cfg?.profileId || "Standard";
  const state = b.strategicState || (b.hasStrongLead ? "WINNING" : (b.maxOppAtk > (b.maxOwnAtk || 0) + 500 ? "LOSING" : "EQUAL"));

  // Apex dynamically adapts weights to WINNING / EQUAL / LOSING state.
  let atkW = mods?.searchAtkWeight ?? 0.55;
  let disruptW = mods?.searchDisruptionWeight ?? 700;
  let reserveScale = (mods?.searchReserveWeight ?? 260) / 260;
  if (profileId === "Apex") {
    if (state === "WINNING") {
      disruptW = Math.round(disruptW * 1.12);
      reserveScale *= 1.25;
    } else if (state === "LOSING") {
      atkW = Number((atkW * 1.12).toFixed(3));
      reserveScale *= 0.75;
    }
  } else if (profileId === "Sentinel" && state === "WINNING") {
    reserveScale *= 1.25;
  } else if (profileId === "Juggernaut" && !b.cannotBattleThisTurn) {
    atkW = Number((atkW * 1.08).toFixed(3));
  }

  const brPenalty = b.oppStCount > 0 ? Math.round((mods?.searchBackrowCautionPenalty || 0) * Math.min(2, b.oppStCount) * 0.35) : 0;

  let exposurePenalty = 0;
  let defWallBonus = 0;
  if (b.maxOppFaceUpAtk > 0 && Array.isArray(b.ownMonAtks)) {
    let worstPunch = 0;
    for (const m of b.ownMonAtks) {
      const isAtkPos = !m.faceDown && (m.pos === "ATK" || m.card?.frameType === "link");
      if (isAtkPos && m.atk < b.maxOppFaceUpAtk) {
        const desc = String(m.card?.desc || "").toLowerCase();
        const safe = desc.includes("cannot be destroyed by battle") || desc.includes("no battle damage");
        if (!safe) {
          const diff = b.maxOppFaceUpAtk - m.atk;
          worstPunch = Math.max(worstPunch, diff);
          exposurePenalty += Math.round(m.atk * atkW + Math.min(1350, diff * 0.55 + 300));
        }
      } else if (m.faceDown || m.pos === "DEF") {
        const defVal = fork.players?.[side]?.monsters?.[m.zone]?.liveDef ?? (Number(m.card?.def) || 0);
        defWallBonus += 210 + (defVal >= b.maxOppFaceUpAtk ? 340 : 0);
      }
    }
    if (worstPunch > 0 && b.ownLp > 0 && worstPunch >= b.ownLp) {
      exposurePenalty += 9000;
    }
  }

  const canDealDamageThisTurn =
    Boolean(fork.pendingPrompt?.to_bp) &&
    !b.cannotBattleThisTurn &&
    !b.battleDamageZeroed &&
    !fork._turnDamageZeroed?.[side];
  const rawDamage = canDealDamageThisTurn ? (b.projectedDamage ?? estimateDamage(fork, side, b)) : 0;
  const damage = (b.battleDamageHalved || fork._turnDamageHalved?.[side]) ? Math.floor(rawDamage / 2) : rawDamage;
  const threatBackrow = b.oppThreatStCount ?? b.oppStCount ?? 0;
  const reliableLethal = damage >= b.oppLp && damage > 0 && threatBackrow === 0;
  const attack = reliableLethal ? 30000 :
    Math.min(damage, b.oppLp || 0) * (threatBackrow ? 0.2 : 0.42);

  // Delayed End-Phase self-wipe guard (e.g. Limiter Removal activated in Main Phase 1!):
  // If an End-Phase mass self-wipe is active without guaranteed immediate lethal, penalize heavily
  // and zero out transient ATK inflation so Main Phase 1 search is never tricked by temporary doubled ATK.
  const selfWipeActive = Boolean(fork._turnEndSelfWipe?.[side] || b.selfWipeActive);
  const selfWipePenalty = selfWipeActive && !reliableLethal ? (15000 + (b.ownCount || 0) * 1400) : 0;

  const own = fork.players?.[side];
  const other = fork.players?.[1 - side];
  const disruption = own && other
    ? interaction(own, true, drawn + milled) - interaction(other, false, false)
    : (b.ownDisruptionCount || 0);

  let crackbackPenalty = 0;
  if (attack < 30000 && b.ownLp > 0) {
    const hasBattleHandtrap =
      !(drawn + milled) &&
      Array.isArray(own?.hand) &&
      own.hand.some((c) => c && getCardRoles(c).isBattleHandtrap);
    if (!hasBattleHandtrap) {
      const crackback = estimateIncomingCrackback(fork, side, b);
      if (crackback >= b.ownLp) {
        crackbackPenalty = 16000 + Math.min(8000, crackback - b.ownLp);
      } else if (b.ownLp - crackback <= 1200 && crackback >= 2000) {
        crackbackPenalty = 1800;
      }
    }
  }

  const leadBonus = (b.hasBoardLead ? 360 : 0) + (b.hasStrongLead ? 300 : 0);

  const effectiveOwnAtkSum = selfWipeActive ? 0 : b.ownAtkSum;
  const effectiveReadyAtk = selfWipeActive ? 0 : b.ownAttackReadyAtk;
  const pressure = effectiveReadyAtk == null ? effectiveOwnAtkSum :
    effectiveReadyAtk + (effectiveOwnAtkSum - effectiveReadyAtk) * 0.4;

  // Tactical non-ATK board value (towers like Super Dora, attached Derricrane quick-pop, live floaters)
  const tacticalDelta = (selfWipeActive ? 0 : (b.ownTacticalBonus || 0)) - (b.oppTacticalBonus || 0);
  // Wire personality protection weight (Sentinel/Apex value towers & quick-protections higher)
  const protectionBonus = selfWipeActive
    ? 0
    : Math.round((b.ownLiveProtections || 0) * (mods?.searchProtectionWeight ?? 220) * 0.65);
  // Wire losingRiskBonus: when trailing or facing opponent bosses/floodgates, reward clearing threats & landing comeback bosses
  const losingRisk = mods?.losingRiskBonus ?? 0;
  const oppBossThreatPenalty = (b.oppBossOrFloodgateCount || 0) * (240 + Math.round(losingRisk * 0.45));
  const comebackBossPayoff =
    state === "LOSING" && !selfWipeActive && (b.ownBossCount || 0) > 0
      ? Math.round(losingRisk * 0.7)
      : 0;
  // Overextension diminishing returns: 4th+ monster body yields reduced incremental board value
  const ownMonBodyScore =
    Math.min(3, b.ownCount || 0) * 380 + Math.max(0, (b.ownCount || 0) - 3) * 130;
  const oppMonBodyScore = (b.oppCount || 0) * 380;
  // GY recovery & follow-up value (skipped for newly milled random top-deck cards)
  const gyDelta = ((milled ? 0 : (b.ownGyRecoveryScore || 0)) - (b.oppGyThreatScore || 0)) *
    ((mods?.searchGyRecoveryWeight ?? 180) / 180);
  // Next-turn hand reserve bonus (avoid burning entire hand to 0 when already winning, except Infernity)
  const isInfernity = Boolean(fork.aiPlans?.[side]?.families?.has("infernity"));
  const reserveBonus = isInfernity ? 0 : Math.round((b.ownReserveScore || 0) * reserveScale);

  const arena = fork.aiPlans?.[side]?.arena;
  let goal = 0;
  if (arena) {
    if (arena.style === "burn") goal += (8000 - b.oppLp) * 0.65;
    if (arena.style === "mill") goal -= (fork.players?.[1 - side]?.deck?.length || 0) * 155;
    if (arena.style === "exodia" && !(drawn + milled)) {
      const held = new Set((fork.players?.[side]?.hand || []).map(c => c.name).filter(name => arena.finishers.has(name)));
      goal += held.size * 1700;
    }
    if (fork.turn === 1) goal += disruption * 260;
    else if (b.oppCount === 0 && !b.oppStCount) goal += damage * arena.scores.otk * 0.002;
  }
  return goal + attack + leadBonus + tacticalDelta + protectionBonus + comebackBossPayoff + gyDelta + reserveBonus
    + (b.ownLp - b.oppLp) * 0.32 + (pressure - b.oppAtkSum) * atkW
    + (ownMonBodyScore - oppMonBodyScore) + (b.ownHandCount - b.oppHandCount) * 550
    + (b.ownStCount - b.oppStCount) * 320 + disruption * disruptW
    + (b.maxOwnAtk > b.maxOppAtk && b.oppCount && !selfWipeActive ? 500 : 0) + defWallBonus
    - brPenalty - oppBossThreatPenalty - exposurePenalty - crackbackPenalty - selfWipePenalty;
}

function advance(line, move, side, api, deadline) {
  const { fork } = line;
  api.track(fork, move);
  let response = move.response;
  for (let step = 0; step < 14; step++) {
    if (performance.now() >= deadline || !response || !fork.submitResponse(response) ||
        fork.coreErrors.length || fork._cpuRetryCount) return false;
    if (line.random || performance.now() >= deadline) return false;
    if (fork.winner !== null) return true;
    const p = fork.pendingPrompt;
    if (!p || fork.phase !== "MAIN1") return false;
    if (p.type === Msg.SELECT_IDLECMD) return p.player === side;
    if (line.stop) return false;
    // Never ask the opponent AI to reveal a hand trap or a set card.
    if (p.player !== side) {
      if (p.type !== Msg.SELECT_CHAIN || p.forced) return false;
      response = { type: Resp.SELECT_CHAIN, index: null };
    } else {
      if (p.type === Msg.ROCK_PAPER_SCISSORS || p.selects?.some(c =>
        c.controller === 1 - side && (c.location === OcgLocation.DECK || c.location === OcgLocation.HAND || (c.position & OcgPosition.FACEDOWN)))) return false;
      response = api.decide(fork, p);
    }
  }
  return false;
}

export function searchMainPhase(engine, prompt, moves, tracker, api) {
  const first = moves[0];
  const mods = getTacticalModifiers(engine, prompt.player);
  const budgetMs = engine.getAiConfig ? engine.getAiConfig(prompt.player).searchMs : engine.aiSearchMs;
  const histLen = engine._responseHistory?.length || 0;
  const lateTurn = histLen > 220 || (tracker.idleActions || 0) >= 7;
  const maxDepth = Math.max(1, Math.min(4, lateTurn ? Math.min(2, mods.cfg?.maxDepth ?? 4) : (mods.cfg?.maxDepth ?? 4)));
  const cfgWidth = mods.cfg?.searchWidth ?? 3;
  const width = Math.max(2, Math.min(4, lateTurn ? 2 : histLen > 150 ? 2 : histLen > 85 ? Math.min(3, cfgWidth) : cfgWidth));

  // Include keeping the current board (PASS / TO_BP / TO_EP) as a first-class strategic option
  // whenever exiting Main Phase 1 is legal.
  const canExitPhase = Boolean(prompt.to_bp || prompt.to_ep);
  const boardNow = canExitPhase ? api.evaluate(engine, prompt.player, 0) : null;
  const hasLeadNow = Boolean(boardNow?.hasBoardLead || boardNow?.hasStrongLead || boardNow?.strategicState === "WINNING");
  const pureOptionalMoves =
    moves.length > 0 && moves.every(m => [Idle.SELECT_ACTIVATE, Idle.SELECT_SPECIAL_SUMMON].includes(m.response.action));
  const canHold = canExitPhase && moves.length > 0 && (pureOptionalMoves || hasLeadNow || (boardNow?.ownCount || 0) >= 1);

  if (!budgetMs || !engine.aiPlans?.[prompt.player] || engine.phase !== "MAIN1" ||
      engine.pendingPrompt !== prompt || tracker.idleActions >= 13 || (!canHold && !canExitPhase && moves.length < 2) ||
      (!canHold && moves.length < 2 && !(canExitPhase && moves.length === 1 && (boardNow?.ownLp || 0) > 0 && (boardNow?.maxOppFaceUpAtk || 0) > 0)) ||
      histLen > 520 || engine.coreErrors.length) return first;
  const roots = shortlist(moves, prompt, width);
  if (!canHold && roots.length < 2 && !(canExitPhase && roots.length === 1 && (boardNow?.maxOppFaceUpAtk || 0) > 0)) return first;

  // Adaptive 1-move skip: avoid spawning a full WASM replay fork for an uncontested single Normal Summon
  // or low-cost starter activation when we have no established lead/multi-monster board to protect.
  if (
    roots.length === 1 &&
    !hasLeadNow &&
    !engine._turnMaxxC?.[1 - prompt.player] &&
    (boardNow?.maxOppFaceUpAtk || 0) === 0 &&
    !((boardNow?.ownCount || 0) >= 2 && canExitPhase) &&
    (roots[0].response.action === Idle.SELECT_SUMMON ||
      (roots[0].response.action === Idle.SELECT_ACTIVATE &&
        (roots[0].meta?.resourceCost === "NONE" || roots[0].meta?.resourceCost === "LOW")))
  ) {
    return first;
  }

  const stats = engine.aiSearchStats ??= { searches: 0, branches: 0, expanded: 0, depth2: 0, depth3: 0, depth4: 0, changed: 0, held: 0, errors: 0, ms: 0, maxMs: 0 };
  const start = performance.now();
  const deadline = start + budgetMs;
  const side = prompt.player;
  stats.searches++;
  const forks = [];
  const evalCache = new Map();
  const seenExpandedSigs = new Set();

  function evalCached(fork, drawn, milled) {
    const sig = boardSignature(fork, side, drawn, milled);
    if (sig && evalCache.has(sig)) return { value: evalCache.get(sig), sig };
    const value = scoreSearchPosition(fork, side, api.evaluate, drawn, mods, milled);
    if (sig) evalCache.set(sig, value);
    return { value, sig };
  }

  function open(root) {
    if (performance.now() >= deadline) return null;
    const fork = engine.forkForSearch(deadline);
    if (!fork) return null;
    forks.push(fork);
    api.init(fork);
    const line = { root, fork, stop: false, canStop: false, score: -Infinity, drawn: 0, milled: 0, oppMaxxCDraws: 0, lastSig: null };
    fork.onEvent = e => {
      if (e.type === "summon" && e.isSpecial && e.owner === side && fork._turnMaxxC?.[1 - side]) {
        line.oppMaxxCDraws = (line.oppMaxxCDraws || 0) + 1;
      } else if (e.type === "draw") {
        line.stop = true;
        if (e.side === side) line.drawn = (line.drawn || 0) + e.count;
      } else if (e.type === "deckOrderMill") {
        line.stop = true;
        if (e.side === side) line.milled = (line.milled || 0) + 1;
      } else if (e.type === "hiddenInfoTouched") {
        if (e.kind === "flipOppFaceDown") {
          const slot = fork.players?.[1 - side]?.monsters?.[e.sequence];
          if (slot) slot._maskedHidden = true;
          line.stop = true;
        } else {
          line.random = true;
        }
      } else if (["coinToss", "diceRoll", "randomSelected", "revealCards"].includes(e.type)) {
        line.random = true;
      }
    };
    return line;
  }

  function step(line, move, depth) {
    if (!advance(line, move, side, api, deadline)) return null;
    if (depth === 1) stats.branches++;
    else stats.expanded++;
    const { value: rawValue, sig } = evalCached(line.fork, line.drawn, line.milled);
    // Deduct known public opponent draws caused by Special Summoning under an already-resolved Maxx "C"
    // (count only — never reads what card the opponent would draw).
    const maxxCPenalty = line.oppMaxxCDraws ? line.oppMaxxCDraws * 550 : 0;
    const value = rawValue - maxxCPenalty;
    line.lastSig = sig;
    if (line.fork.winner !== null || rawValue >= 30000) line.stop = true;
    const canStopHere =
      line.fork.winner !== null ||
      (line.fork.pendingPrompt?.type === Msg.SELECT_IDLECMD &&
        Boolean(line.fork.pendingPrompt.to_bp || line.fork.pendingPrompt.to_ep));
    const discounted = value - 45 * (depth - 1);
    // Only retain an earlier depth's peak score if that earlier state was actually a legal stopping point.
    const nextScore = line.canStop ? Math.max(line.score, discounted) : discounted;
    line.canStop = canStopHere;
    return nextScore;
  }

  try {
    const lines = [];
    let incomplete = false;
    let confirmedLethalLine = null;
    const threatBackrowNow = boardNow?.oppThreatStCount ?? boardNow?.oppStCount ?? 0;

    for (const root of roots) {
      const line = open(root);
      if (!line) {
        incomplete = true;
        break;
      }
      const sc = step(line, root, 1);
      if (sc === null) {
        incomplete = true;
        continue;
      }
      line.score = sc;
      lines.push(line);
      if (line.lastSig) seenExpandedSigs.add(line.lastSig);
      // Early termination on confirmed win or clean Depth-1 lethal without threatening backrow.
      if (sc >= 900000 || (sc >= 30000 && !line.drawn && !line.milled && threatBackrowNow === 0)) {
        confirmedLethalLine = line;
        break;
      }
    }
    if (!lines.length) return first;

    if (!confirmedLethalLine) {
      for (let depth = 2; depth <= maxDepth; depth++) {
        const layer = [];
        for (const line of lines) {
          if (line.stop) continue;
          if (performance.now() >= deadline) { incomplete = true; break; }
          const nextMoves = api.next(line.fork);
          if (depth === 2) line.alternate = shortlist(nextMoves, line.fork.pendingPrompt, 2)[1];
          const next = nextMoves[0];
          if (!next) { line.stop = true; continue; }
          const score = step(line, next, depth);
          if (score === null) { incomplete = true; break; }
          if (line.lastSig) seenExpandedSigs.add(line.lastSig);
          layer.push({ line, score });
        }
        if (incomplete || !layer.length) break;
        for (const { line, score } of layer) line.score = score;
        stats[`depth${depth}`]++;
      }
    }
    if (!confirmedLethalLine && !incomplete && performance.now() - start < budgetMs * 0.6) {
      const candidates = lines.filter(l => l.alternate).sort((a, b) => b.score - a.score).slice(0, 2);
      const alternatives = [];
      for (const parent of candidates) {
        const line = open(parent.root);
        if (!line || step(line, parent.root, 1) === null || line.stop) { incomplete = true; break; }
        alternatives.push({ line, parent });
      }
      for (let depth = 2; depth <= maxDepth && !incomplete; depth++) {
        const layer = [];
        for (const { line, parent } of alternatives) {
          if (line.stop) continue;
          if (performance.now() >= deadline) { incomplete = true; break; }
          const move = depth === 2 ? parent.alternate : api.next(line.fork)[0];
          if (!move) { line.stop = true; continue; }
          const score = step(line, move, depth);
          if (score === null) { incomplete = true; break; }
          // Transposition shortcut: if an alternate line reaches an already-explored board state, stop expanding it.
          if (line.lastSig && seenExpandedSigs.has(line.lastSig)) {
            line.stop = true;
          } else if (line.lastSig) {
            seenExpandedSigs.add(line.lastSig);
          }
          layer.push({ line, parent, score });
        }
        if (incomplete || !layer.length) break;
        for (const { line, parent, score } of layer) {
          line.score = score;
          parent.score = Math.max(parent.score, score);
          if (line.drawn) parent.drawn = line.drawn;
          if (line.milled) parent.milled = line.milled;
        }
      }
    }

    const best = confirmedLethalLine || lines.reduce((a, b) => b.score > a.score ? b : a);
    const baseline = canExitPhase ? evalCached(engine, 0, 0).value : null;

    if (confirmedLethalLine) {
      if (baseline !== null) {
        engine._lastSearchTrace = {
          baselineRaw: Math.round(baseline),
          candidateRaw: Math.round(confirmedLethalLine.score),
          firstRaw: Math.round(lines[0]?.score ?? confirmedLethalLine.score),
          stopped: false,
          stopReason: "",
          bestMove: confirmedLethalLine.root,
        };
      }
      if (confirmedLethalLine.root !== first) stats.changed++;
      return confirmedLethalLine.root;
    }

    if (canExitPhase && baseline !== null && !incomplete && lines.every(l => !l.drawn && !l.milled)) {
      const state = boardNow?.strategicState || (boardNow?.hasStrongLead ? "WINNING" : "EQUAL");
      const guardEnabled = mods.overextendGuard !== false;
      const winMargin = mods.winningHoldMargin ?? 110;
      const eqMargin = mods.equalHoldMargin ?? 350;
      const bestIsOptionalOrExtra = [Idle.SELECT_ACTIVATE, Idle.SELECT_SPECIAL_SUMMON].includes(best.root.response.action);

      // In WINNING state with an established board, optional / Extra Deck extensions must not degrade
      // board + reserve score; in EQUAL / LOSING state, allow normal tolerances and calculated comeback risks.
      let shouldStopCombo = false;
      let stopReason = "";
      const oppMaxxCActive = Boolean(engine._turnMaxxC?.[1 - side]);
      const hasPassableAnchorUnderMaxxC =
        oppMaxxCActive &&
        !boardNow?.hasLethalOnBoard &&
        ((boardNow?.ownBossCount || 0) >= 1 ||
          (boardNow?.ownDisruptionCount || 0) >= 1 ||
          ((boardNow?.maxOwnAtk || 0) >= Math.max(2400, boardNow?.maxOppAtk || 0)));

      if (best.score <= baseline - 6500) {
        shouldStopCombo = true;
        stopReason = "Avoid catastrophic self-wipe or lethal crackback exposure";
      } else if (guardEnabled && hasPassableAnchorUnderMaxxC && best.score < baseline + 120) {
        shouldStopCombo = true;
        stopReason = "Stop non-lethal extension under active opponent Maxx \"C\"";
      } else if (guardEnabled && state === "WINNING" && (roots.length === moves.length || hasLeadNow)) {
        const threshold = (boardNow?.hasStrongLead && bestIsOptionalOrExtra && (boardNow?.ownCount || 0) >= 2)
          ? baseline - Math.min(40, winMargin)
          : baseline - winMargin;
        if (best.score < threshold) {
          shouldStopCombo = true;
          stopReason = "Preserve existing winning board structure and reserve resources";
        }
      } else if (canHold && state === "EQUAL" && (roots.length === moves.length || pureOptionalMoves) && best.score < baseline - eqMargin) {
        shouldStopCombo = true;
        stopReason = "Candidate extension loses net card/field advantage in equal state";
      } else if (canHold && state === "LOSING" && pureOptionalMoves && best.score < baseline - 1200) {
        shouldStopCombo = true;
        stopReason = "Candidate optional action worsens losing position without comeback payoff";
      }

      engine._lastSearchTrace = {
        baselineRaw: Math.round(baseline),
        candidateRaw: Math.round(best.score),
        firstRaw: Math.round(lines[0]?.score ?? best.score),
        stopped: shouldStopCombo,
        stopReason,
        bestMove: best.root,
      };

      if (shouldStopCombo) {
        stats.held = (stats.held || 0) + 1;
        return null;
      }
    } else if (baseline !== null) {
      engine._lastSearchTrace = {
        baselineRaw: Math.round(baseline),
        candidateRaw: Math.round(best.score),
        firstRaw: Math.round(lines[0]?.score ?? best.score),
        stopped: false,
        stopReason: "",
        bestMove: best.root,
      };
    }

    const firstLine = lines.find((l) => l.root === first);
    if (!firstLine) return first;
    if (best.root !== firstLine.root && best.score > firstLine.score + 75) {
      stats.changed++;
      return best.root;
    }
  } catch (error) {
    stats.errors++;
    stats.lastError = String(error);
  } finally {
    for (const fork of forks) fork.destroy();
    const elapsed = performance.now() - start;
    stats.ms += elapsed;
    stats.maxMs = Math.max(stats.maxMs, elapsed);
  }
  return first;
}
