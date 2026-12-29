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

// A conservative Main 1 forecast, not a declaration of battle. A defender
// consumes one attacker. A set card never contributes its hidden stats.
function estimateDamage(fork, side, b) {
  if (!b.ownMonAtks) return 0;
  const attacks = b.ownMonAtks.filter(m => !m.faceDown && m.pos === "ATK" && m.atk > 0 &&
    !/\bthis card cannot (?:declare an )?attack\b(?! directly)/i.test(m.card?.desc))
    .sort((a, b) => a.atk - b.atk);
  const blockers = [];
  let clear = true;
  for (const m of fork.players[1 - side].monsters) {
    if (!m) continue;
    if (m.faceDown || /cannot be destroyed by battle|no battle damage|takes? (?:any|all) battle damage you/i.test(m.card?.desc)) {
      clear = false;
      continue;
    }
    const defense = m.pos === "DEF";
    blockers.push({ defense, power: defense ? m.liveDef ?? m.card.def : m.liveAtk ?? m.card.atk });
  }
  let damage = 0;
  for (const { defense, power } of blockers.sort((a, b) => b.power - a.power)) {
    const index = attacks.findIndex(m => m.atk > power);
    if (index < 0) { clear = false; continue; }
    const [m] = attacks.splice(index, 1);
    if (!defense || getCardRoles(m.card).isPiercing) damage += m.atk - power;
  }
  if (clear) {
    for (const m of attacks) if (!getCardRoles(m.card).isDirectAtkLock) damage += m.atk;
  }
  return damage;
}

// A negate without the discard or Xyz units to pay its cost is not live.
// Score opponent face-up information only. Unknown draws count as cards only.
function interaction(player, own, drawn) {
  let value = 0;
  let discards = player.hand.length;
  for (const m of player.monsters) {
    if (!m || m.faceDown) continue;
    const roles = getCardRoles(m.card);
    const desc = m.card?.desc || "";
    if (roles.isFloodgate) value += 0.8;
    if (!roles.isOmniNegate && !(/\bquick effect\b/i.test(desc) && roles.isRemoval)) continue;
    const cost = desc.split(/[.\n]/).find(sentence => /negate|quick effect/i.test(sentence) && sentence.includes(";"))?.split(";")[0] || "";
    const units = Number(cost.match(/detach (\d+)/i)?.[1] || 0);
    if (units > (m.overlayCards?.length ?? 0)) continue;
    const discard = Number(cost.match(/discard (\d+)/i)?.[1] || 0);
    if (discard > discards) continue;
    discards -= discard;
    value += roles.isOmniNegate ? 1 : 0.6;
  }
  for (const m of player.backrow) {
    if (!m || (!own && m.faceDown)) continue;
    const r = getCardRoles(m.card);
    if (r.isOmniNegate || r.isFloodgate || (r.isRemoval && m.card?.frameType === "trap")) value += 0.65;
  }
  if (own && !drawn) {
    const answers = new Set(player.hand.filter(c => getCardRoles(c).isHandtrap).map(c => c.name));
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
    if (!m || m.faceDown) continue;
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

  // If our Battle Phase happens before opponent's next turn, remove threats our ready attackers strictly beat.
  if (fork.phase === "MAIN1" && fork.pendingPrompt?.to_bp && (fork.turn ?? 2) > 1 && Array.isArray(b.ownMonAtks)) {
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

  const ownMons = Array.isArray(b.ownMonAtks) ? b.ownMonAtks : [];
  const vulnerableAtk = [];
  const walls = [];
  for (const m of ownMons) {
    const desc = String(m.card?.desc || "").toLowerCase();
    const safe = desc.includes("cannot be destroyed by battle") || desc.includes("no battle damage");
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
    // Prefer punching a vulnerable ATK monster if it can be run over; otherwise break a wall or hit face.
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

function scorePosition(fork, side, evaluate, drawn, mods = null) {
  if (fork.winner !== null) return fork.winner === side ? 1e6 : fork.winner === 1 - side ? -1e6 : 0;
  const b = evaluate(fork, side, drawn);
  const atkW = mods?.searchAtkWeight ?? 0.55;
  const disruptW = mods?.searchDisruptionWeight ?? 700;
  const brPenalty = b.oppStCount > 0 ? Math.round((mods?.searchBackrowCautionPenalty || 0) * Math.min(2, b.oppStCount) * 0.35) : 0;
  // Penalize leaving weak face-up Attack-Position monsters exposed to a larger face-up enemy monster, and reward DEF walls.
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
  const damage = fork.pendingPrompt?.to_bp ? (b.projectedDamage ?? estimateDamage(fork, side, b)) : 0;
  const attack = damage >= b.oppLp && damage > 0 && !b.oppStCount ? 30000 :
    Math.min(damage, b.oppLp) * (b.oppStCount ? 0.2 : 0.4);
  const own = fork.players?.[side];
  const other = fork.players?.[1 - side];
  const disruption = own && other
    ? interaction(own, true, drawn) - interaction(other, false, false)
    : b.ownDisruptionCount;

  // Lethal crackback guard: heavily penalize lines that leave us dead next turn to visible opponent attackers.
  let crackbackPenalty = 0;
  if (attack < 30000 && b.ownLp > 0) {
    const hasBattleHandtrap =
      !drawn &&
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

  // Board advantage retention bonus: preserve winning boards instead of trading down.
  const leadBonus = (b.hasBoardLead ? 360 : 0) + (b.hasStrongLead ? 260 : 0);

  // DEF and set monsters contribute survivability but cannot deal their ATK this turn.
  const pressure = b.ownAttackReadyAtk == null ? b.ownAtkSum :
    b.ownAttackReadyAtk + (b.ownAtkSum - b.ownAttackReadyAtk) * 0.4;
  // Arena goals supplement the common evaluation. Never score the identity of a future draw.
  const arena = fork.aiPlans?.[side]?.arena;
  let goal = 0;
  if (arena) {
    if (arena.style === "burn") goal += (8000-b.oppLp)*0.65;
    if (arena.style === "mill") goal -= fork.players[1-side].deck.length*155;
    if (arena.style === "exodia" && !drawn) {
      const held = new Set(fork.players[side].hand.map(c=>c.name).filter(name=>arena.finishers.has(name)));
      goal += held.size*1700;
    }
    if (fork.turn===1) goal += disruption*260;
    else if (b.oppCount===0 && !b.oppStCount) goal += damage*arena.scores.otk*0.002;
  }
  return goal + attack + leadBonus + (b.ownLp - b.oppLp) * 0.32 + (pressure - b.oppAtkSum) * atkW
    + (b.ownCount - b.oppCount) * 380 + (b.ownHandCount - b.oppHandCount) * 550
    + (b.ownStCount - b.oppStCount) * 320 + disruption * disruptW
    + (b.maxOwnAtk > b.maxOppAtk && b.oppCount ? 500 : 0) + defWallBonus - brPenalty - exposurePenalty - crackbackPenalty;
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
  const maxDepth = Math.max(1, Math.min(4, mods.cfg?.maxDepth ?? 4));
  const histLen = engine._responseHistory?.length || 0;
  const cfgWidth = mods.cfg?.searchWidth ?? 3;
  const width = Math.max(2, Math.min(4, histLen > 150 ? 2 : histLen > 85 ? Math.min(3, cfgWidth) : cfgWidth));
  // Include keeping the current board as an alternative to spending combo
  // pieces or throwing away an existing board lead.
  const canExitPhase = Boolean(prompt.to_bp || prompt.to_ep);
  const boardNow = canExitPhase ? api.evaluate(engine, prompt.player, 0) : null;
  const hasLeadNow = Boolean(boardNow?.hasBoardLead || boardNow?.hasStrongLead);
  const pureOptionalMoves =
    moves.length > 0 && moves.every(m => [Idle.SELECT_ACTIVATE, Idle.SELECT_SPECIAL_SUMMON].includes(m.response.action));
  const canHold = canExitPhase && moves.length > 0 && (pureOptionalMoves || hasLeadNow);
  if (!budgetMs || !engine.aiPlans?.[prompt.player] || engine.phase !== "MAIN1" ||
      engine.pendingPrompt !== prompt || tracker.idleActions >= 7 || (!canHold && !canExitPhase && moves.length < 2) ||
      (!canHold && moves.length < 2 && !(canExitPhase && moves.length === 1 && (boardNow?.ownLp || 0) > 0 && (boardNow?.maxOppFaceUpAtk || 0) > 0)) ||
      histLen > 260 || engine.coreErrors.length) return first;
  const roots = shortlist(moves, prompt, width);
  if (!canHold && roots.length < 2 && !(canExitPhase && roots.length === 1 && (boardNow?.maxOppFaceUpAtk || 0) > 0)) return first;
  const stats = engine.aiSearchStats ??= { searches: 0, branches: 0, expanded: 0, depth2: 0, depth3: 0, depth4: 0, changed: 0, errors: 0, ms: 0, maxMs: 0 };
  const start = performance.now();
  const deadline = start + budgetMs;
  const side = prompt.player;
  stats.searches++;
  const forks = [];
  // Reuse handles down each line. Depth costs one additional action, not
  // another replay of the match. A stopped line keeps its last known value.
  function open(root) {
    if (performance.now() >= deadline) return null;
    const fork = engine.forkForSearch(deadline);
    if (!fork) return null;
    forks.push(fork);
    api.init(fork);
    const line = { root, fork, stop: false, score: -Infinity };
    fork.onEvent = e => {
      if (e.type === "draw") {
        line.stop = true;
        if (e.side === side) line.drawn = (line.drawn || 0) + e.count;
      }
      if (["coinToss", "diceRoll", "randomSelected", "revealCards"].includes(e.type)) line.random = true;
    };
    return line;
  }
  function step(line, move, depth) {
    if (!advance(line, move, side, api, deadline)) return null;
    if (depth === 1) stats.branches++;
    else stats.expanded++;
    const value = scorePosition(line.fork, side, api.evaluate, line.drawn, mods);
    if (line.fork.winner !== null || value >= 30000) line.stop = true;
    // A setup can lose material before the payoff. Keep the best reachable
    // stopping point, with a small preference for shorter lines.
    return Math.max(line.score, value - 45 * (depth - 1));
  }
  try {
    const lines = [];
    for (const root of roots) {
      const line = open(root);
      if (!line) return first;
      line.score = step(line, root, 1);
      if (line.score === null) return first;
      lines.push(line);
    }
    // Compare complete layers only. An expired budget must not reward the
    // first branch just because it was visited first.
    let incomplete = false;
    for (let depth = 2; depth <= maxDepth; depth++) {
      const layer = [];
      for (const line of lines) {
        if (line.stop) continue;
        if (performance.now() >= deadline) { incomplete = true; break; }
        const moves = api.next(line.fork);
        if (depth === 2) line.alternate = shortlist(moves, line.fork.pendingPrompt, 2)[1];
        const next = moves[0];
        if (!next) { line.stop = true; continue; }
        const score = step(line, next, depth);
        if (score === null) { incomplete = true; break; }
        layer.push({ line, score });
      }
      if (incomplete || !layer.length) break;
      for (const { line, score } of layer) line.score = score;
      stats[`depth${depth}`]++;
    }
    // A second action can itself be a setup. Replay the most promising
    // alternatives through the same depth, comparing only completed layers.
    if (!incomplete && performance.now() - start < budgetMs * 0.6) {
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
          layer.push({ line, parent, score });
        }
        if (incomplete || !layer.length) break;
        for (const { line, parent, score } of layer) {
          line.score = score;
          parent.score = Math.max(parent.score, score);
          if (line.drawn) parent.drawn = line.drawn;
        }
      }
    }
    const best = lines.reduce((a, b) => b.score > a.score ? b : a);
    // Don't veto a setup based on a truncated continuation or future draws.
    if (canExitPhase && !incomplete && lines.every(l => !l.drawn)) {
      const baseline = scorePosition(engine, side, api.evaluate, 0, mods);
      const holdMargin = boardNow?.hasStrongLead ? 120 : boardNow?.hasBoardLead ? 320 : 700;
      const shouldHoldAdvantage = canHold && (roots.length === moves.length || hasLeadNow) && best.score < baseline - holdMargin;
      const catastrophicLoss = best.score <= baseline - 8000;
      if (shouldHoldAdvantage || catastrophicLoss) {
        stats.held = (stats.held || 0) + 1;
        return null;
      }
    }
    if (best.score > lines[0].score + 240) {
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

