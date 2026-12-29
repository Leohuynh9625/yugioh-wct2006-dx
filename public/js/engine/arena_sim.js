import { OcgDuelEngine, OcgMessageType, SelectIdleCMDAction as Idle } from "./ocg_engine.js";
import { chooseOcgAiResponse } from "./ocg_ai.js";
import { getCardRoles } from "./ai_roles.js";

function openingAction(engine, prompt, response) {
  if (prompt.type !== OcgMessageType.SELECT_IDLECMD) return;
  const list =
    response.action === Idle.SELECT_ACTIVATE
      ? prompt.activates
      : response.action === Idle.SELECT_SUMMON
        ? prompt.summons
        : response.action === Idle.SELECT_SPECIAL_SUMMON
          ? prompt.special_summons
          : null;
  const item = list?.[response.index];
  return item && engine.runtime.toWctCard(item.code)?.name;
}

// Mirror deals keep one deck's observations independent of the other Arena slot.
// Use real legal prompts but disable nested search. Never export hands or shuffled order.
export function simulateOpenings(runtime, main, extra, ruleset, runs = 6) {
  const openers = [],
    transitions = [];
  const sides = [0, 1].map(() => ({ count: 0, good: 0, damage: 0, bodies: 0, line: [] }));
  for (let i = 0; i < runs; i++) {
    const duel = new OcgDuelEngine(runtime, { humanSide: -1, spectateSide0: true, aiSearchMs: 0 });
    const lines = [[], []];
    const results = [];
    try {
      duel.startMatch(main, extra, main, extra, 0, [31 + i * 67, 47 + i * 59, 113 + i * 13, 53 + i * 71], ruleset);
      for (let step = 0; step < 180 && duel.winner === null && duel.turn <= 2; step++) {
        const p = duel.pendingPrompt;
        if (!p || duel.coreErrors.length) break;
        const side = duel.turnPlayer;
        const reply = chooseOcgAiResponse(duel, p) || duel._buildSafeCpuFallback(p, 0);
        if (!reply) break;
        const name = openingAction(duel, p, reply);
        if (name && p.player === side && lines[side].length < 5) lines[side].push(name);
        duel.submitResponse(reply);
        if (duel.turnPlayer !== side || duel.winner !== null) {
          const player = duel.players[side];
          const bodies = player.monsters.filter(Boolean).length;
          const damage = Math.max(0, 8000 - duel.players[1 - side].lp);
          const oppMaxAtk = Math.max(
            0,
            ...duel.players[1 - side].monsters.map((m) => (m && !m.faceDown ? (m.liveAtk ?? m.card?.atk ?? 0) : 0)),
          );
          const exposedWeak =
            oppMaxAtk >= 1800 &&
            player.monsters.some(
              (m) =>
                m &&
                !m.faceDown &&
                (m.pos === "ATK" || m.card?.frameType === "link") &&
                (m.liveAtk ?? m.card?.atk ?? 0) <= oppMaxAtk - 800,
            );
          const hasDisruption = player.monsters.some(
            (m) => m && !m.faceDown && (getCardRoles(m.card).isOmniNegate || getCardRoles(m.card).isFloodgate),
          );
          const good =
            duel.winner === side ||
            (duel.winner === null &&
              !exposedWeak &&
              player.lp >= 2000 &&
              (damage >= 3000 ||
                hasDisruption ||
                (bodies >= 2 && (player.hand.length >= 2 || side === 0)) ||
                player.backrow.filter(Boolean).length >= 2 ||
                player.monsters.some((m) => m && !m.faceDown && (m.liveAtk ?? m.card?.atk ?? 0) >= 2400)));
          results.push({ side, bodies, damage, good });
        }
      }
      if (duel.coreErrors.length || (duel.turn <= 2 && duel.winner === null)) continue;
      for (const { side, bodies, damage, good } of results) {
        const s = sides[side],
          line = lines[side];
        s.count++;
        s.bodies += bodies;
        s.damage += damage;
        s.good += Number(good);
        if (good && line.length > s.line.length) s.line = line;
        if (!line.length) continue;
        let stat = openers.find((x) => x.name === line[0] && x.side === side);
        if (!stat) openers.push((stat = { side, name: line[0], count: 0, good: 0 }));
        stat.count++;
        stat.good += Number(good);
        // Count each pair at most once per deal, even for looping effects.
        const seen = new Set();
        for (let j = 1; j < line.length; j++) {
          const from = line[j - 1],
            to = line[j];
          const key = JSON.stringify([from, to]);
          if (seen.has(key) || from === to) continue;
          seen.add(key);
          let pair = transitions.find((x) => x.side === side && x.from === from && x.to === to);
          if (!pair) transitions.push((pair = { side, from, to, count: 0, good: 0 }));
          pair.count++;
          pair.good += Number(good);
        }
      }
    } finally {
      duel.destroy();
    }
  }
  if (!sides[0].count) throw new Error("No complete opening samples");
  return { openers, sides, transitions };
}
