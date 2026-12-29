import { inspectMonsterComboReadiness } from "./ai_roles.js";

// Arena-only estimates. Scores describe evidence in the list, not probabilities.
const cap = (n) => Math.max(0, Math.min(100, Math.round(n)));
const pieces = new Set([
  "Exodia the Forbidden One",
  ...["Left Arm", "Right Arm", "Left Leg", "Right Leg"].map((x) => x + " of the Forbidden One"),
]);
export function analyzeArena(plan, main, extra, sample = null) {
  const all = main.concat(extra);
  const role = (c) => plan.roles.get(c.name) || {};
  const density = (fn) => main.filter((c) => fn(c, role(c))).length / Math.max(1, main.length);
  const burst = new Set(
    all
      .filter(
        (c) =>
          role(c).isMultiAttack ||
          /double[^.]{0,52}(?:atk|battle damage)|(?:atk|battle damage)[^.]{0,48}doubled|(?:second|additional) attack|attack all monsters/i.test(
            c.desc,
          ),
      )
      .map((c) => c.name),
  );
  const breakers = density(
    (c, r) => r.isBoardBreaker || r.isPiercing || /tribute.*opponent.s monster/i.test(c.desc),
  );
  const combat = density((c) => /during (?:the |your )?battle phase|start of the damage step/i.test(c.desc));
  const starts = density((c, r) => !r.isHandtrap && (r.isStarter || r.isExtender || r.isSpecialFromDeck));
  const stops = density(
    (c, r) =>
      !r.isHandtrap &&
      (c.frameType === "trap" || r.isOmniNegate || r.isFloodgate || /quick effect.*negate/i.test(c.desc)),
  );
  const burn = new Set(
    main.filter((c) => /inflict [^.]{0,70}damage to your opponent/i.test(c.desc)).map((c) => c.name),
  );
  const mill = new Set(
    all
      .filter((c) =>
        /(?:send|banish|discard)[^.]{0,90}(?:top of (?:your opponent.s|their) deck|top \w+ cards? of (?:your opponent.s|their) deck)/i.test(
          c.desc,
        ),
      )
      .map((c) => c.name),
  );
  const exodia = [...pieces].every((name) => main.some((c) => c.name === name));
  const paths = [...plan.lines.values()].flat().sort((a, b) => b.length - a.length);
  const branches = new Set(paths.map((p) => p[0])).size;
  const scores = {
    combo: cap(starts * 158 + Math.min(22, branches * 3) + Math.min(12, extra.length)),
    otk: cap(
      (burst.size ? 32 : 0) +
        Math.min(32, burst.size * 11) +
        Math.min(34, breakers * 200) +
        Math.min(24, combat * 160) +
        (burst.size && starts >= 0.25 ? 14 : 0),
    ),
    control: cap(stops * 210 + density((c, r) => r.isHandtrap) * 60 + density((c, r) => r.isRemoval) * 45),
    stun: cap(density((c, r) => r.isFloodgate) * 420),
    burn: cap(density((c) => burn.has(c.name)) * 360),
    mill: cap(density((c) => mill.has(c.name)) * 400 + Math.min(32, mill.size * 8)),
    exodia: exodia ? 100 : 0,
    midrange: cap(42 + density((c, r) => r.isDraw || r.isSearcher || r.isGyBenefit) * 50),
  };
  // Specific win conditions take precedence over generic engines at equal scores.
  const rank = ["exodia", "mill", "burn", "otk", "stun", "combo", "control", "midrange"];
  rank.sort((a, b) => scores[b] - scores[a]);
  const style = rank[0];
  const goals = {
    combo: "Build a combo board",
    otk: "Finish in battle",
    control: "Trade for advantage",
    stun: "Restrict opposing plays",
    burn: "Deal effect damage",
    mill: "Empty the opposing deck",
    exodia: "Collect all five pieces",
    midrange: "Maintain board advantage",
  };
  const finishers = exodia ? pieces : style === "mill" ? mill : style === "burn" ? burn : burst;
  // Show distinct openers before repeated branches from the same starter.
  const routes = [
    ...new Map(
      paths
        .slice()
        .reverse()
        .map((p) => [p[0], p]),
    ).values(),
  ].sort((a, b) => b.length - a.length);
  return {
    scores,
    rank,
    style,
    goal: goals[style],
    finishers,
    routes,
    sample,
    preferSecond: scores.otk >= 72 && !exodia && scores.stun < 65,
  };
}

export function arenaBonus(plan, card, action, b, own, turn, phase, interrupted, previous) {
  const a = plan?.arena;
  const r = plan?.roles.get(card?.name);
  if (!a || !r) return 0;
  const key = a.finishers.has(card.name);
  if (a.style === "exodia" && key) return action === "search" ? 5000 : -3200;
  if (a.style === "exodia" && r.isDraw) return 420;
  if (key && (a.style === "burn" || a.style === "mill")) return 350;
  if (!b || b.hasLethalOnBoard || r.isHandtrap || r.isBattleHandtrap) return 0;
  const pressure = b.ownLp <= 2500 || b.maxOppAtk > b.maxOwnAtk;
  const battle = turn > 1 && phase === "MAIN1";
  const paths = plan.lines.get(card.name);

  // Advantage-first restraint: when already dominating the board without pressure,
  // hold fresh combo starters/extenders/costly pieces in hand as Wave-2 insurance.
  if (b.hasStrongLead && !pressure && action !== "search") {
    if ((r.isOmniNegate || r.isFloodgate) && (b.ownCount || 0) < 3) return 120;
    if (r.isStarter || r.isExtender || r.isCostHeavy || paths?.length) return -240;
    return 0;
  }

  let value = 0;
  if (battle && key) value += a.scores.otk * 3;
  if (battle && b.oppCount && (r.isBoardBreaker || r.isRemoval)) value += pressure ? 360 : 200;
  if (!battle && (r.isOmniNegate || r.isFloodgate)) value += 150 + a.scores.control;
  if (b.hasStrongLead && !pressure && r.isExtender) value -= 180;
  if (!b.ownCount && r.isStarter) value += a.scores.combo;
  if (b.ownCount && r.isExtender) value += a.scores.combo;
  // Re-evaluate alternate paths after costs, searches or interruptions. Never inspect deck order.
  if (interrupted?.size && !interrupted.has(card.name) && (r.isStarter || r.isExtender)) value += 150;
  if (paths?.length && own?.deck) {
    const live = new Set([...own.deck, ...(own.fusionDeck || [])].map((c) => c.name));
    const path = paths.find((p) => p.slice(1).every((n) => live.has(n) && !interrupted?.has(n)));
    value += path ? 35 * (path.length - 1) : -100;
  }
  // Only reward continuations observed repeatedly, and only among currently legal actions.
  const side = turn - 1;
  const trials =
    turn <= 2 &&
    phase === "MAIN1" &&
    !interrupted?.size &&
    (previous
      ? a.sample?.transitions?.find((x) => x.side === side && x.from === previous && x.to === card.name)
      : a.sample?.openers?.find((x) => x.side === side && x.name === card.name));
  if (trials && trials.count >= 2)
    value += Math.round((80 * (trials.good - trials.count / 2)) / (trials.count + 2));

  // Unready combo starters should be held for multi-turn setup; live comeback plays get urgency.
  if (action === "summon" && own) {
    const cond = inspectMonsterComboReadiness(card, own, b, plan?.extraProfile?.hasLink1);
    if (cond.worthHoldingForCombo && Number(card.atk || 0) < Math.max(1500, b.maxOppAtk || 0)) {
      value -= 260;
    } else if (pressure && !cond.worthHoldingForCombo && (r.isStarter || r.isBoardBreaker || r.isRemoval)) {
      value += 110;
    }
  } else if (pressure && (r.isStarter || r.isBoardBreaker || r.isRemoval)) {
    value += 110;
  }

  if (b.hasBoardLead && !b.hasStrongLead && !pressure && action !== "search" && value > 0 && !(r.isOmniNegate || r.isFloodgate)) {
    value = Math.round(value * 0.45);
  }
  return value;
}
