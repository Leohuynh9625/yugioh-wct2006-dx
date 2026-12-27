/**
 * Headless AI Arena Blunder Auditor & Benchmark Runner.
 * Runs AI-vs-AI duels in Node (no UI) in ~3–10 seconds, tracks winrates,
 * and flags tactical blunders (BAD_SWAP, DELAY_LETHAL, MISSED_DIRECT_BP, SELF_ATK_DROP).
 *
 * Usage:
 *   node tools/audit_ai_blunders.mjs
 *   node tools/audit_ai_blunders.mjs --games 45
 *   node tools/audit_ai_blunders.mjs --compare --games 40
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

import { buildCardLookup, STARTER_DECKS, CPU_OPPONENTS, resolveNamesToCards } from "../public/js/data/presets.js";
import { buildDeckResolver, parseDeckInput } from "../public/js/data/deck_import.js";
import { loadOcgRuntime, OcgDuelEngine, OcgMessageType, SelectIdleCMDAction } from "../public/js/engine/ocg_engine.js";
import { chooseOcgAiResponse } from "../public/js/engine/ocg_ai.js";

function readScriptsZip(zipPath) {
  const b = fs.readFileSync(zipPath);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65558); i--) {
    if (b.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  const total = b.readUInt16LE(eocd + 10);
  const cd = b.readUInt32LE(eocd + 16);
  const out = {};
  let pos = cd;
  for (let i = 0; i < total; i++) {
    const m = b.readUInt16LE(pos + 10);
    const cs = b.readUInt32LE(pos + 20);
    const nl = b.readUInt16LE(pos + 28);
    const el = b.readUInt16LE(pos + 30);
    const cl = b.readUInt16LE(pos + 32);
    const lfh = b.readUInt32LE(pos + 42);
    const name = b.subarray(pos + 46, pos + 46 + nl).toString("utf8");
    pos += 46 + nl + el + cl;
    const ds = lfh + 30 + b.readUInt16LE(lfh + 26) + b.readUInt16LE(lfh + 28);
    const raw = b.subarray(ds, ds + cs);
    out[name] = m === 0 ? raw.toString("utf8") : zlib.inflateRawSync(raw).toString("utf8");
  }
  return out;
}

const args = process.argv.slice(2);
const gIdx = args.indexOf("--games");
const maxGames = gIdx >= 0 ? Math.max(1, Number(args[gIdx + 1]) || 30) : 30;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const cards = JSON.parse(fs.readFileSync(path.join(rootDir, "data/all_cards.json"), "utf8"));
const ocgCards = JSON.parse(fs.readFileSync(path.join(rootDir, "data/ocg_cards_full.json"), "utf8"));
const ocgScripts = readScriptsZip(path.join(rootDir, "data/ocg_scripts.zip"));
const ocgStrings = JSON.parse(fs.readFileSync(path.join(rootDir, "data/ocg_strings.json"), "utf8"));
const wasmBinary = new Uint8Array(fs.readFileSync(path.join(rootDir, "public/js/vendor/ocgcore/ocgcore.sync.wasm")));

const { byId, byName } = buildCardLookup(cards);
const runtime = await loadOcgRuntime({ wasmBinary, ocgCards, ocgScripts, ocgStrings, byId, byName });
const resolver = buildDeckResolver(cards);

const loadYdk = (rel) => {
  const full = path.join(rootDir, rel);
  const r = parseDeckInput(fs.readFileSync(full, "utf8"), resolver, ocgCards.cards);
  return {
    name: path.basename(rel, ".ydk"),
    main: r.mainIds.map((id) => byId.get(id)).filter(Boolean),
    extra: r.fusionIds.map((id) => byId.get(id)).filter(Boolean),
  };
};

const toDeck = (d) => ({
  name: d.name,
  main: Array.isArray(d.mainIds) ? d.mainIds.map((id) => byId.get(id)).filter(Boolean) : resolveNamesToCards(byName, d.mainNames),
  extra: Array.isArray(d.fusionIds) ? d.fusionIds.map((id) => byId.get(id)).filter(Boolean) : resolveNamesToCards(byName, d.fusionNames || []),
});

const pool = [
  ...STARTER_DECKS.slice(0, 4).map(toDeck),
  ...CPU_OPPONENTS.filter((c) => c.tier === 6 && !c.isGlitchBoss).slice(0, 3).map(toDeck),
  loadYdk("decks/Numeron_OTK.ydk"),
  loadYdk("decks/Mathmech_OTK.ydk"),
  loadYdk("decks/Tenpai_Dragon_OTK.ydk"),
];

// Matched mirror games. Switch which seat gets planning and search, keeping
// the same decks, seed, draw order and first player for both games of a pair.
if (args.includes("--compare")) {
  const result = { wins: 0, losses: 0, draws: 0, unfinished: 0, coreErrors: 0, searches: 0, expanded: 0, changed: 0, errors: 0, ms: 0 };
  for (let i = 0; i < Math.floor(maxGames / 2); i++) {
    const { main, extra } = pool[i % pool.length];
    for (const side of [0, 1]) {
      const e = new OcgDuelEngine(runtime, { humanSide: -1 });
      try {
        e.startMatch(main, extra, main, extra, 0, [i * 13 + 1, i * 29 + 3, 7, 19]);
        e.aiPlans[1 - side] = null;
        for (let step = 0; step < 600 && e.pendingPrompt && e.winner === null; step++) {
          const p = e.pendingPrompt;
          e.submitResponse(chooseOcgAiResponse(e, p) || e._buildSafeCpuFallback(p, 0));
        }
        result[e.winner === null ? "unfinished" : e.winner === side ? "wins" : e.winner === 1 - side ? "losses" : "draws"]++;
        result.coreErrors += e.coreErrors.length;
        for (const key of ["searches", "expanded", "changed", "errors", "ms"]) result[key] += e.aiSearchStats?.[key] || 0;
      } finally {
        e.destroy();
      }
    }
  }
  console.log("Deck planning + search vs tactics alone", result);
  process.exit(result.unfinished || result.coreErrors || result.errors ? 1 : 0);
}

const blunders = [];
const deckStats = new Map();
const statFor = (name) => {
  if (!deckStats.has(name)) deckStats.set(name, { w: 0, l: 0, d: 0 });
  return deckStats.get(name);
};

// getStat expects the original zone, even when earlier zones are empty.
function fieldMonsters(eng, side) {
  return eng.players[side].monsters.map((m, z) => m && ({
    atk: m.faceDown ? 0 : (eng.getStat(side, z, "atk") ?? 0),
    fd: m.faceDown,
    pos: m.pos,
  })).filter(Boolean);
}

let games = 0;
let totalSteps = 0;
let coreErrs = 0;

for (let i = 0; i < pool.length && games < maxGames; i++) {
  for (let j = i + 1; j < pool.length && games < maxGames; j++) {
    const d0 = pool[i];
    const d1 = pool[j];
    const eng = new OcgDuelEngine(runtime, { humanSide: -1, p0Name: d0.name, p1Name: d1.name });
    eng.startMatch(d0.main, d0.extra, d1.main, d1.extra, games % 2, [games * 13 + 1, games * 29 + 3, 7, 19], "MR5");
    let steps = 0;
    while (eng.winner === null && steps < 400) {
      const p = eng.pendingPrompt;
      if (!p) break;
      const resp = chooseOcgAiResponse(eng, p) || eng._buildSafeCpuFallback(p, 0);
      const side = p.player;
      const opp = 1 - side;
      const ownMons = fieldMonsters(eng, side);
      const oppMons = fieldMonsters(eng, opp);

      if (p.type === OcgMessageType.SELECT_IDLECMD && resp.action === SelectIdleCMDAction.SELECT_ACTIVATE) {
        const act = p.activates[resp.index];
        const card = runtime.toWctCard(act?.code);
        const nm = card?.name || "";
        const low = (card?.desc || "").toLowerCase();
        if (nm === "Creature Swap" || nm === "Shien's Spy" || nm === "Switcheroroo" || low.includes("switch control")) {
          const minOwn = ownMons.length ? Math.min(...ownMons.map((m) => m.atk)) : 9999;
          const minOpp = oppMons.length ? Math.min(...oppMons.map((m) => m.atk)) : 0;
          if (minOwn >= minOpp) {
            blunders.push({ kind: "BAD_SWAP", match: `${d0.name} vs ${d1.name}`, card: nm, detail: `minOwn=${minOwn} >= minOpp=${minOpp}` });
          }
        }
        const ownReadyAtk = ownMons.filter((m) => !m.fd && m.pos === "ATK").reduce((a, m) => a + m.atk, 0);
        if (p.to_bp && eng.phase === "MAIN1" && oppMons.length === 0 && ownReadyAtk >= eng.players[opp].lp && eng.players[opp].backrow.filter(Boolean).length === 0) {
          blunders.push({ kind: "DELAY_LETHAL", match: `${d0.name} vs ${d1.name}`, card: nm, detail: `ready=${ownReadyAtk} vs oppLP=${eng.players[opp].lp}` });
        }
      }
      if (p.type === OcgMessageType.SELECT_IDLECMD && resp.action === SelectIdleCMDAction.TO_EP && p.to_bp && eng.turn > 1) {
        const maxOwn = ownMons.filter((m) => !m.fd && m.pos === "ATK").reduce((a, m) => Math.max(a, m.atk), 0);
        if (oppMons.length === 0 && maxOwn >= 1000) {
          blunders.push({ kind: "MISSED_DIRECT_BP", match: `${d0.name} vs ${d1.name}`, card: "-", detail: `maxOwn=${maxOwn}` });
        }
      }

      const prevOwnAtk = ownMons.reduce((a, m) => a + m.atk, 0);
      const prevOppCount = oppMons.length;
      const prevOwnCount = ownMons.length;
      eng.submitResponse(resp);
      steps++;
      totalSteps++;

      if (
        p.type === OcgMessageType.SELECT_IDLECMD &&
        (resp.action === SelectIdleCMDAction.SELECT_SPECIAL_SUMMON || resp.action === SelectIdleCMDAction.SELECT_ACTIVATE) &&
        prevOppCount === 0 && prevOwnCount >= 2 && eng.phase === "MAIN1"
      ) {
        const postOwnAtk = fieldMonsters(eng, side).reduce((a, m) => a + m.atk, 0);
        const postOppCount = eng.players[opp].monsters.filter(Boolean).length;
        if (postOppCount === 0 && postOwnAtk < prevOwnAtk - 1000) {
          const item = resp.action === SelectIdleCMDAction.SELECT_SPECIAL_SUMMON ? p.special_summons[resp.index] : p.activates[resp.index];
          blunders.push({ kind: "SELF_ATK_DROP", match: `${d0.name} vs ${d1.name}`, card: runtime.toWctCard(item?.code)?.name || "?", detail: `${prevOwnAtk} -> ${postOwnAtk}` });
        }
      }
    }
    coreErrs += eng.coreErrors.length;
    if (eng.winner === 0) { statFor(d0.name).w++; statFor(d1.name).l++; }
    else if (eng.winner === 1) { statFor(d1.name).w++; statFor(d0.name).l++; }
    else { statFor(d0.name).d++; statFor(d1.name).d++; }
    eng.destroy();
    games++;
  }
}

console.log(`=== AI BLUNDER AUDIT: ${games} games, ${totalSteps} steps, ${coreErrs} coreErrors, ${blunders.length} blunders ===`);
const sorted = [...deckStats.entries()].sort((a, b) => b[1].w - a[1].w);
for (const [name, s] of sorted) console.log(`  ${name.padEnd(28)} ${s.w}W - ${s.l}L - ${s.d}D`);

const byKind = {};
for (const b of blunders) (byKind[b.kind] = byKind[b.kind] || []).push(b);
for (const [k, list] of Object.entries(byKind)) {
  console.log(`\n[${k}] x${list.length}`);
  for (const b of list.slice(0, 8)) console.log(`  - ${b.card} (${b.detail}) in ${b.match}`);
}
