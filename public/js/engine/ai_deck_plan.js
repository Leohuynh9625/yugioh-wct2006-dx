import { identifyFamilies } from "./ai_family_plans.js";
import { getCardRoles } from "./ai_roles.js";

// These are candidate routes, never permission to summon or pay a cost.
// Restrict discovery to explicit English deck-access clauses and named materials.
const access = /\b(add|special summon|send|take|set) (?:up to )?\d+ ([^.;:\n]{1,96}?) (?:directly )?from (?:your |the )?(?:hand or )?(extra )?deck\b([^.;\n]*)/gi;
const material = /\bby using "([^"]+)" you control as (?:xyz )?material/i;
const isMonster = c => c.frameType !== "spell" && c.frameType !== "trap";

function matchTarget(spec, cards, families) {
  const mentions = (c, name) => (c.desc || "").split('"' + name + '"').slice(1)
    .some(tail => !/^ (?:monsters?|cards?|spells?|traps?)\b/i.test(tail));
  // "mentions" requires an exact printed reference, not just an archetype.
  const ref = spec.match(/^"([^"]+)",? or 1 non-Ritual Monster that mentions it,?$/i);
  if (ref) return cards.filter(c => c.name === ref[1] ||
    (isMonster(c) && c.frameType !== "ritual" && mentions(c, ref[1])));
  const spellRef = spec.match(/^Spell\/Trap that mentions "([^"]+)"$/i);
  if (spellRef) return cards.filter(c => !isMonster(c) && mentions(c, spellRef[1]));
  const either = spec.match(/^"([^"]+)" or (?:1 )?"([^"]+)"$/i);
  if (either) return cards.filter(c => c.name === either[1] || c.name === either[2]);
  const level = spec.match(/^Level (\d+)( or lower| or higher)? (.+)$/i);
  if (level) {
    const [, n, bound, rest] = level;
    const eligible = cards.filter(c => isMonster(c) && c.level > 0 &&
      (bound?.toLowerCase() === " or lower" ? c.level <= +n :
        bound?.toLowerCase() === " or higher" ? c.level >= +n : c.level === +n));
    return /^monsters?$/i.test(rest) ? eligible : matchTarget(rest, eligible, families);
  }
  const spell = spec.match(/^(?:"([^"]+)" )?(Field|Quick-Play|Normal|Continuous|Ritual|Equip) Spell(?: Card)?$/i);
  if (spell) return cards.filter(c => c.frameType === "spell" &&
    c.race?.toLowerCase() === spell[2].toLowerCase() &&
    (!spell[1] || c.name.includes(spell[1]) || c.archetype === spell[1]));
  if (/^Ritual Monster$/i.test(spec)) return cards.filter(c => c.frameType === "ritual");
  const quoted = spec.match(/^"([^"]+)"(?: (card|monster|spell\/trap|spell|trap|normal spell|xyz monster)s?)?(?: with different names)?$/i);
  if (quoted) {
    const [, name, type] = quoted;
    if (!type) return cards.filter(c => c.name === name);
    const matches = cards.filter(c => c.name.includes(name) || c.archetype === name);
    if (matches.length) families.add(name);
    return matches.filter(c => {
      switch (type.toLowerCase()) {
        case "card": return true;
        case "monster": return isMonster(c);
        case "xyz monster": return c.frameType === "xyz";
        case "spell/trap": return !isMonster(c);
        case "normal spell": return c.frameType === "spell" && c.race === "Normal";
        default: return c.frameType === type.toLowerCase();
      }
    });
  }
  // Match a whole constrained monster specification. Ignore unsupported qualifiers.
  const rule = spec.match(/^(?:(LIGHT|DARK|EARTH|WATER|WIND|FIRE) )?(?:([\w-]+) )?monsters?$/i);
  if (!rule || !(rule[1] || rule[2])) return [];
  const [, attr, race] = rule;
  return cards.filter(c => isMonster(c) && (!attr || c.attribute === attr.toUpperCase()) &&
    (!race || c.race?.toLowerCase() === race.toLowerCase()));
}

// Collect a few distinct, acyclic lines per starter. A route is a potential
// dependency, not a promise that effects can all resolve in the same turn.
function discoverLines(routes, roles) {
  const lines = new Map();
  for (const start of routes.keys()) {
    const paths = [];
    // Breadth first so a large family cannot crowd out direct targets.
    const queue = [[start]];
    let remaining = 192;
    for (const path of queue) {
      if (remaining <= 0) break;
      for (const edge of routes.get(path.at(-1)).values()) {
        if (--remaining < 0) break;
        if (path.includes(edge.to)) continue;
        const line = path.concat(edge.to);
        paths.push(line);
        if (line.length < 5 && (edge.kind !== "send" || roles.get(edge.to).isGyBenefit)) {
          queue.push(line);
        }
      }
    }
    // Retain shorter alternatives too, in case a longer line is exhausted.
    paths.sort((a, b) => b.length - a.length);
    lines.set(start, paths);
  }
  return lines;
}

function inferStyle(main, extra, roles) {
  const count = test => main.filter(c => test(roles.get(c.name), c)).length;
  const density = test => count(test) / Math.max(1, main.length);
  if (density((r, c) => /inflict [^.]{0,60}damage to your opponent/i.test(c.desc)) >= 0.25) return "burn";
  if (density(r => r.isFloodgate) >= 0.2) return "stun";
  const offensive = main.concat(extra).some(c => roles.get(c.name).isMultiAttack || /double [^.]{0,50}ATK/i.test(c.desc));
  if (offensive && density(r => r.isBoardBreaker || r.isPiercing) >= 0.10) return "otk";
  if (density((r, c) => c.frameType === "trap" || r.isOmniNegate || r.isHandtrap) >= 0.35) return "control";
  if (density(r => r.isStarter || r.isExtender) >= 0.30) return "combo";
  return "midrange";
}

export function analyzeDeck(main = [], extra = []) {
  main = main.filter(c => c?.name);
  extra = extra.filter(c => c?.name);
  const unique = cards => [...new Map(cards.map(c => [c.name, c])).values()];
  const deck = unique(main);
  const fusion = unique(extra);
  const cards = deck.concat(fusion);
  const roles = new Map(cards.map(c => [c.name, getCardRoles(c)]));
  const families = new Set(cards.map(c => c.archetype).filter(Boolean));
  const routes = new Map(cards.map(c => [c.name, new Map()]));
  const links = [];
  function link(from, to, kind, evidence) {
    if (from === to || !routes.has(from) || routes.get(from).has(to)) return;
    const edge = { from, to, kind, evidence };
    routes.get(from).set(to, edge);
    links.push(edge);
  }
  for (const c of cards) {
    const desc = c.desc || "";
    const upgrade = desc.match(material);
    if (upgrade && fusion.includes(c)) link(upgrade[1], c.name, "upgrade", upgrade[0]);
    for (const [evidence, verb, spec, isExtra, tail] of desc.matchAll(access)) {
      const kind = verb.toLowerCase();
      if (kind === "add" && !/^ to your hand/i.test(tail)) continue;
      if (kind === "send" && !/^ to the (gy|graveyard)/i.test(tail)) continue;
      if (kind === "take" && !/add it to your hand|special summon it/i.test(tail)) continue;
      const mention = tail.match(/^ to your hand,? that mentions "([^"]+)"/i);
      if (!mention && /^(?: to your hand| to the GY)?,? (?:that |with |whose |which )/i.test(tail)) continue;
      const targetSpec = mention ? spec + ' that mentions "' + mention[1] + '"' : spec;
      const except = tail.match(/except "([^"]+)"/i)?.[1];
      for (const target of matchTarget(targetSpec, isExtra ? fusion : deck, families)) {
        if (target.name !== except) link(c.name, target.name, kind, evidence);
      }
    }
  }
  const archetypes = [...families].map(name => ({
    name, size: cards.filter(c => c.archetype === name || c.name.includes(name)).length,
  })).filter(f => f.size >= 2).sort((a, b) => b.size - a.size).map(f => f.name);

  const lines = discoverLines(routes, roles);
  const scores = new Map();
  for (const c of cards) {
    const family = archetypes.some(a => c.archetype === a || c.name.includes(a));
    scores.set(c.name, (family ? 25 : 0) + lineBonus(lines.get(c.name)[0]));
  }
  const style = inferStyle(main, extra, roles);
  return { style, archetypes, families: identifyFamilies(roles), roles, links, scores, lines, preferSecond: style === "otk" };
}

function lineBonus(line) {
  return line ? [0, 0, 80, 180, 220, 245][line.length] : 0;
}

export function planBonus(plan, card, action, board, ownPlayer) {
  const r = plan?.roles.get(card?.name);
  if (!r || board?.hasLethalOnBoard || r.isHandtrap || r.isDirectAtkLock) return 0;
  let value = plan.scores.get(card.name);
  const paths = plan.lines?.get(card.name);
  if (paths?.length && Array.isArray(ownPlayer?.deck)) {
    // Membership only: never use deck order, even inside a simulated duel.
    const remaining = new Set(ownPlayer.deck.map(c => c.name));
    for (const c of ownPlayer.fusionDeck || []) remaining.add(c.name);
    const live = paths.find(path => path.every((name, i) => !i || remaining.has(name)));
    value += lineBonus(live) - lineBonus(paths[0]);
  }
  if (r.isStarter && !board?.ownCount) value += 100;
  if (r.isExtender && board?.ownCount) value += 75;
  if (action === "special" && r.isOmniNegate) value += 60;
  if (action === "search" && r.isSearcher) value += 45;
  if (plan.style === "otk" && board?.oppCount && r.isBoardBreaker) value += 70;
  if (board?.hasStrongLead && action !== "search") return 0;
  return Math.min(350, value);
}
