import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  STARTER_DECKS,
  CPU_OPPONENTS,
  buildCardLookup,
  resolveNamesToCards,
} from "../public/js/data/presets.js";
import { loadOcgRuntime, OcgDuelEngine } from "../public/js/engine/ocg_engine.js";
import { chooseOcgAiResponse } from "../public/js/engine/ocg_ai.js";

// Offline MR5 gauntlet. Each boss goes second against the same starter deck.
// node tools/benchmark_ai.mjs --limit=12 --seeds=101,202
// node tools/benchmark_ai.mjs --boss=yubel --seeds=101 --json
// Use --reference-root=<trusted local checkout> to keep the starter AI
// fixed while comparing revisions with compatible OCGCore prompt formats.
// Each counter is a review signal, not proof of a mistake. It cannot account
// for hidden responses, nonstandard damage, delayed effects or every lock.
import { parseArgs } from "node:util";
import { OcgMessageType as Msg, SelectBattleCMDAction as Battle, SelectIdleCMDAction as Idle } from "../public/js/engine/ocg_engine.js";
const { values } = parseArgs({ options: {
  "reference-root": { type: "string" },
  seeds: { type: "string", default: "101" },
  limit: { type: "string", default: "96" },
  boss: { type: "string", default: "" },
  json: { type: "boolean" },
}});
const seeds = [...new Set(values.seeds.split(",").map(Number))];
const limit = Number(values.limit);
assert.ok(seeds.every(n => Number.isInteger(n) && n > 0 && n < 4e7), "Seeds must be positive integers below 40000000");
assert.ok(Number.isInteger(limit) && limit > 0, "Expected positive --limit");
// Interleave tiers so a small sample still covers multiple difficulty levels.
const tiers = Array.from({length: 6}, (_, i) => CPU_OPPONENTS.filter(b => b.tier === i + 1));
const roster = Array.from({ length: Math.max(...tiers.map(t => t.length)) }, (_, i) => tiers.map(t => t[i]))
  .flat().filter(b => b && b.id.includes(values.boss)).slice(0, limit);
assert.ok(roster.length, "No bosses matched --boss");

function readScriptsZip(zipPath) {
  const buf = fs.readFileSync(zipPath);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  assert.ok(eocdOffset !== -1, `Invalid ZIP (missing EOCD): ${zipPath}`);
  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const out = {};
  let pos = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    assert.equal(buf.readUInt32LE(pos), 0x02014b50, `Corrupt CD entry at ${pos}`);
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const lfhOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
    pos += 46 + nameLen + extraLen + commentLen;

    assert.equal(buf.readUInt32LE(lfhOffset), 0x04034b50, `Corrupt LFH at ${lfhOffset}`);
    const lfhNameLen = buf.readUInt16LE(lfhOffset + 26);
    const lfhExtraLen = buf.readUInt16LE(lfhOffset + 28);
    const dataStart = lfhOffset + 30 + lfhNameLen + lfhExtraLen;
    const rawSlice = buf.subarray(dataStart, dataStart + compSize);
    if (method === 0) out[name] = rawSlice.toString("utf8");
    else if (method === 8) out[name] = zlib.inflateRawSync(rawSlice).toString("utf8");
    else throw new Error(`Unsupported ZIP compression method ${method} for ${name}`);
  }
  return out;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const wasmBinary = fs.readFileSync(path.join(rootDir, "public", "js", "vendor", "ocgcore", "ocgcore.sync.wasm"));
const cards = JSON.parse(fs.readFileSync(path.join(rootDir, "data", "all_cards.json"), "utf8"));
const ocgCards = JSON.parse(fs.readFileSync(path.join(rootDir, "data", "ocg_cards_full.json"), "utf8"));
const ocgScripts = readScriptsZip(path.join(rootDir, "data", "ocg_scripts.zip"));
const ocgStrings = JSON.parse(fs.readFileSync(path.join(rootDir, "data", "ocg_strings.json"), "utf8"));

const { byId, byName } = buildCardLookup(cards);
const runtime = await loadOcgRuntime({
  wasmBinary: new Uint8Array(wasmBinary),
  ocgCards,
  ocgScripts,
  ocgStrings,
  byId,
  byName,
});

const starter = STARTER_DECKS.find(d => d.id === "zombie_madness") || STARTER_DECKS[0];
const deck = d => [d.mainNames, d.fusionNames || []].map(names => resolveNamesToCards(byName, names));
const reference = deck(starter);
const decideStarter = values["reference-root"]
  ? (await import(pathToFileURL(path.resolve(values["reference-root"], "public/js/engine/ocg_ai.js")).href)).chooseOcgAiResponse
  : chooseOcgAiResponse;
const side = 1;
const fields = ["games", "wins", "losses", "draws", "stalled", "turnCap", "errors", "turns", "prompts", "ms",
  "directWindows", "passedLethal", "attacks", "riskyAttacks", "combos", "materialDrops"];
const stats = () => Object.fromEntries(fields.map(key => [key, 0]));
const add = (to, from) => fields.forEach(key => { to[key] += from[key]; });
const fmt = s => ({
  ...s, ms: +s.ms.toFixed(2),
  winPct: s.games ? +(100 * s.wins / s.games).toFixed(1) : null,
  avgTurns: +(s.turns / s.games).toFixed(1),
  msPerPrompt: s.prompts ? +(s.ms / s.prompts).toFixed(3) : null,
});

function snapshot(e) {
  const count = p => p.monsters.filter(Boolean).length + p.backrow.filter(Boolean).length + Number(!!p.fieldSpell);
  const [opp, own] = e.players;
  return {
    material: count(own) + own.hand.length,
    enemy: count(opp) + opp.hand.length,
    lp: opp.lp,
    atk: own.monsters.reduce((sum, m, z) => sum + (m && !m.faceDown && m.pos === "ATK" ? e.getStat(side, z, "atk") : 0), 0),
  };
}

const review = [];
function play(boss, seed) {
  const s = stats();
  s.games++;
  let optional = false;
  let prior = null;
  const engine = new OcgDuelEngine(runtime, {
    humanSide: -1, autoResolvePrompts: false, chainMode: "AUTO", p1AiProfile: boss,
    p0Name: starter.name, p1Name: boss.name,
    onEvent(event) {
      if (event.type !== "attack" || event.attackerOwner !== side) return;
      s.attacks++;
      if (!optional || event.isDirect) return;
      const defender = engine.players[0].monsters[event.defenderZone];
      if (!defender || defender.faceDown || defender.pos !== "ATK") return;
      const atk = engine.getStat(side, event.attackerZone, "atk");
      const power = engine.getStat(0, event.defenderZone, "atk");
      if (power > 0 && atk <= power && !/cannot be destroyed by battle/i.test(event.attackerCard?.desc)) s.riskyAttacks++;
    },
  });
  try {
    engine.startMatch(...reference, ...deck(boss), 0, [seed, seed * 17 + 3, seed * 31 + 7, seed * 97 + 11], "MR5");
    for (let i = 0; i < 1200 && engine.winner === null && engine.turn <= 35; i++) {
      const p = engine.pendingPrompt;
      if (!p) break;
      const start = performance.now();
      const r = (p.player === side ? chooseOcgAiResponse : decideStarter)(engine, p);
      const elapsed = performance.now() - start;
      if (!r) break;
      if (p.player === side) {
        s.prompts++;
        s.ms += elapsed;
        if (p.type === Msg.SELECT_BATTLECMD) {
          optional = p.to_ep || p.to_m2;
          const opp = engine.players[0];
          // An empty opposing field and a legal single-hit direct kill.
          const open = !opp.monsters.some(Boolean) && !opp.backrow.some(Boolean) && !opp.fieldSpell;
          if (open && p.attacks.some(a => a.can_direct && engine.getStat(side, a.sequence, "atk") >= opp.lp)) {
            s.directWindows++;
            if ([Battle.TO_EP, Battle.TO_M2].includes(r.action)) s.passedLethal++;
          }
        }
        if (p.type === Msg.SELECT_IDLECMD && engine.phase === "MAIN1") {
          const now = snapshot(engine);
          // Consecutive Main 1 decisions only. Flag a loss of 2+ cards with
          // no immediate ATK gain, enemy card loss, or opposing LP damage.
          if (prior && prior.turn === engine.turn) {
            s.combos++;
            if (prior.material >= now.material + 2 && prior.atk >= now.atk &&
                prior.enemy <= now.enemy && prior.lp <= now.lp) {
              s.materialDrops++;
              review.push({ boss: boss.id, seed, turn: engine.turn, action: prior.action,
                spent: prior.material - now.material, atkBefore: prior.atk, atkAfter: now.atk });
            }
          }
          const item = r.action === Idle.SELECT_ACTIVATE ? p.activates[r.index] :
            r.action === Idle.SELECT_SPECIAL_SUMMON ? p.special_summons[r.index] : null;
          prior = item ? { ...now, turn: engine.turn, action: runtime.toWctCard(item.code)?.name } : null;
        }
      }
      engine.submitResponse(r);
    }
    s.turns = engine.turn;
    if (engine.coreErrors.length) s.errors++;
    else if (engine.winner === side) s.wins++;
    else if (engine.winner === 0) s.losses++;
    else if (engine.winner !== null) s.draws++;
    else if (engine.turn > 35) s.turnCap++;
    else s.stalled++;
  } finally {
    engine.destroy();
  }
  return s;
}

const total = stats();
const rows = roster.map(boss => {
  const sum = stats();
  for (const seed of seeds) add(sum, play(boss, seed));
  add(total, sum);
  return { boss: boss.id, ...fmt(sum) };
});
const result = { starter: starter.id, fixedReference: !!values["reference-root"], seeds, rows, review, total: fmt(total) };
if (values.json) console.log(JSON.stringify(result));
else {
  console.log("MR5 vs", starter.id, "seeds", seeds);
  console.table(rows, ["boss","games","wins","losses","draws","winPct","avgTurns","msPerPrompt","stalled","turnCap","errors","passedLethal","riskyAttacks","materialDrops"]);
  console.log("Review flags only: declined single-hit open lethal, optional attacks into equal/stronger ATK, immediate 2+ card drops.");
  console.log(result.total);
}
if (total.stalled || total.errors) process.exitCode = 1;
