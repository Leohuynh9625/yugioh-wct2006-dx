import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

import {
  CPU_OPPONENTS,
  buildCardLookup,
  resolveNamesToCards,
} from "../public/js/data/presets.js";
import {
  OcgMessageType,
  OcgResponseType,
  SelectBattleCMDAction,
  SelectIdleCMDAction,
  loadOcgRuntime,
  OcgDuelEngine,
} from "../public/js/engine/ocg_engine.js";
import { OcgCoreInternal } from "../public/js/vendor/ocgcore/index.js";
import { resolveMatchRuleset } from "../public/js/engine/boss_profiles.js";
import {
  chooseOcgAiResponse,
  evaluateStrategicBoard,
  normalizeBoardScore,
} from "../public/js/engine/ocg_ai.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const DEFAULT_MATCHUPS = [
  {
    label: "Aggro vs Control",
    bossA: "cpu_t5_anna_kaboom",
    bossB: "cpu_t6_ghost_gal",
  },
  {
    label: "Combo vs Control",
    bossA: "cpu_t6_soulburner",
    bossB: "cpu_t6_z_one",
  },
  {
    label: "Combo vs Combo",
    bossA: "cpu_playmaker_link",
    bossB: "cpu_t5_revolver",
  },
  {
    label: "Old Era vs Old Era",
    bossA: "cpu_chaos",
    bossB: "cpu_goat",
  },
  {
    label: "Modern Era vs Modern Era",
    bossA: "cpu_t6_cyber_infinity",
    bossB: "cpu_t6_master_of_chaos",
  },
  {
    label: "Low Tier vs High Tier",
    bossA: "cpu_t1_rex",
    bossB: "cpu_t6_declan_akaba",
  },
];

const EXTENDED_MATCHUPS = [
  { label: "Anna vs Ghost Gal (MR5)", bossA: "cpu_t5_anna_kaboom", bossB: "cpu_t6_ghost_gal" },
  { label: "Anna vs Kite Tenjo (MR5)", bossA: "cpu_t5_anna_kaboom", bossB: "cpu_t5_kite" },
  { label: "Anna vs Kaiser Infinity (MR5)", bossA: "cpu_t5_anna_kaboom", bossB: "cpu_t6_cyber_infinity" },
  { label: "Ghost Gal vs Cyberse Architect (MR5)", bossA: "cpu_t6_ghost_gal", bossB: "cpu_playmaker_link" },
  { label: "Soulburner vs Z-one (MR5)", bossA: "cpu_t6_soulburner", bossB: "cpu_t6_z_one" },
  { label: "Soulburner vs Firewall Singularity (MR5)", bossA: "cpu_t6_soulburner", bossB: "cpu_t6_firewall_singularity" },
  { label: "Cyberse Architect vs Revolver (MR5)", bossA: "cpu_playmaker_link", bossB: "cpu_t5_revolver" },
  { label: "Cosmic Quasar vs Declan Akaba (MR5)", bossA: "cpu_t6_cosmic_quasar", bossB: "cpu_t6_declan_akaba" },
  { label: "Pendulum Virtuoso vs Emperor Eclipse (MR5)", bossA: "cpu_yuya_pendulum", bossB: "cpu_t6_emperor_eclipse" },
  { label: "Kalin Infernity vs Akiza Rose (MR2)", bossA: "cpu_t5_kalin_kessler", bossB: "cpu_t5_akiza_izinski" },
  { label: "Stardust Duelist vs Jack Atlas (MR2)", bossA: "cpu_yusei_synchro", bossB: "cpu_t5_jack" },
  { label: "Astral Number Keeper vs Shark (MR2)", bossA: "cpu_yuma_xyz", bossB: "cpu_t5_shark" },
  { label: "Blue-Eyes Sovereign vs Master of Chaos (MR5)", bossA: "cpu_t6_blue_eyes_chaos", bossB: "cpu_t6_master_of_chaos" },
  { label: "Envoy of Chaos vs Goat Grandmaster (MR1)", bossA: "cpu_chaos", bossB: "cpu_goat" },
  { label: "Horus Lockdown vs Ishizu Ishtar (MR1)", bossA: "cpu_horus", bossB: "cpu_t4_ishizu_ishtar" },
  { label: "Alexis Cyber Angel vs Aster Phoenix (MR5)", bossA: "cpu_t3_alexis_rhodes", bossB: "cpu_t4_aster" },
];

function parseCliArgs(argv) {
  const opts = {
    suite: "standard",
    games: 20,
    seed: 20261230,
    bossA: null,
    bossB: null,
    tierA: null,
    tierB: null,
    ruleset: "AUTO",
    maxTurns: 40,
    maxSteps: 1200,
    decisionTimeoutMs: 250,
    duelTimeoutMs: 15000,
    jsonOut: null,
    compare: null,
    quiet: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${arg}`);
      return argv[++i];
    };
    switch (arg) {
      case "--suite":
        opts.suite = String(next() || "standard").toLowerCase();
        break;
      case "--games":
        opts.games = Math.max(1, parseInt(next(), 10) || 20);
        break;
      case "--seed":
        opts.seed = parseInt(next(), 10) || 20261230;
        break;
      case "--bossA":
        opts.bossA = next();
        break;
      case "--bossB":
        opts.bossB = next();
        break;
      case "--tierA":
        opts.tierA = Math.max(1, Math.min(6, parseInt(next(), 10) || 1));
        break;
      case "--tierB":
        opts.tierB = Math.max(1, Math.min(6, parseInt(next(), 10) || 1));
        break;
      case "--ruleset":
        opts.ruleset = String(next() || "AUTO").toUpperCase();
        break;
      case "--max-turns":
        opts.maxTurns = Math.max(4, parseInt(next(), 10) || 40);
        break;
      case "--max-steps":
        opts.maxSteps = Math.max(100, parseInt(next(), 10) || 1200);
        break;
      case "--decision-timeout-ms":
        opts.decisionTimeoutMs = Math.max(10, parseInt(next(), 10) || 250);
        break;
      case "--duel-timeout-ms":
        opts.duelTimeoutMs = Math.max(1000, parseInt(next(), 10) || 15000);
        break;
      case "--json-out":
        opts.jsonOut = next();
        break;
      case "--compare":
        opts.compare = next();
        break;
      case "--quiet":
        opts.quiet = true;
        break;
      default:
        throw new Error(`Unknown CLI flag: ${arg}`);
    }
  }
  return opts;
}

function readScriptsZip(zipPath) {
  const buf = fs.readFileSync(zipPath);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) throw new Error(`Invalid ZIP (missing EOCD): ${zipPath}`);
  const total = buf.readUInt16LE(eocdOffset + 10);
  let pos = buf.readUInt32LE(eocdOffset + 16);
  const out = {};
  for (let i = 0; i < total; i++) {
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const lfhOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
    pos += 46 + nameLen + extraLen + commentLen;
    const ds = lfhOffset + 30 + buf.readUInt16LE(lfhOffset + 26) + buf.readUInt16LE(lfhOffset + 28);
    const sl = buf.subarray(ds, ds + compSize);
    out[name] = method === 0 ? sl.toString("utf8") : zlib.inflateRawSync(sl).toString("utf8");
  }
  return out;
}

function resolveBossSpec(id, tierOverride = null) {
  const found = CPU_OPPONENTS.find((c) => c.id === id);
  if (!found) {
    throw new Error(`Unknown boss id: ${id}`);
  }
  if (tierOverride == null) return found;
  return {
    ...found,
    tier: tierOverride,
    aiLevel: tierOverride,
  };
}

function percentile(sorted, q) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * q));
  return sorted[idx];
}

function average(arr) {
  if (!arr.length) return 0;
  let sum = 0;
  for (let i = 0; i < arr.length; i++) sum += arr[i];
  return sum / arr.length;
}

function round3(n) {
  return Number((Number.isFinite(n) ? n : 0).toFixed(3));
}

function round2(n) {
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
}

function buildStateLoopKey(engine, prompt) {
  const p0 = engine.players?.[0];
  const p1 = engine.players?.[1];
  const monSig = (p) =>
    (p?.monsters || [])
      .map((m, z) => (m ? `${z}:${m.card?.id || 0}:${m.pos}:${m.faceDown ? 1 : 0}` : ""))
      .filter(Boolean)
      .join(",");
  const brSig = (p) =>
    (p?.backrow || [])
      .map((b, z) => (b ? `${z}:${b.faceDown ? "F" : b.card?.id || 0}` : ""))
      .filter(Boolean)
      .join(",");
  return [
    engine.turn,
    engine.phase,
    prompt.type,
    prompt.player,
    p0?.lp ?? 0,
    p1?.lp ?? 0,
    p0?.hand?.length ?? 0,
    p1?.hand?.length ?? 0,
    p0?.graveyard?.length ?? 0,
    p1?.graveyard?.length ?? 0,
    monSig(p0),
    monSig(p1),
    brSig(p0),
    brSig(p1),
  ].join("|");
}

function hasPublicAttackLock(engine, side) {
  const opp = 1 - side;
  if (engine._turnDamageZeroed?.[side]) return true;
  if ((engine._turnGuards?.[opp] || "") === "Threatening Roar") return true;
  const oppP = engine.players?.[opp];
  const selfP = engine.players?.[side];
  const ownMonCount = (selfP?.monsters || []).filter(Boolean).length;
  const oppMonCount = (oppP?.monsters || []).filter(Boolean).length;
  for (const b of [...(oppP?.backrow || []), oppP?.fieldSpell, selfP?.fieldSpell]) {
    if (!b || b.faceDown || !b.card) continue;
    const n = b.card.name || "";
    if (n === "Swords of Revealing Light" || n === "Screen of Red" || n === "Gravity Bind" || n === "Level Limit - Area B" || n === "Messenger of Peace") {
      return true;
    }
    if (n === "Mystic Mine" && ownMonCount > oppMonCount) return true;
  }
  return false;
}

function hasAnyDirectLethalAttacker(engine, prompt) {
  const side = prompt.player;
  const opp = 1 - side;
  if (hasPublicAttackLock(engine, side)) return false;
  const oppLp = engine.players?.[opp]?.lp ?? 8000;
  const attacks = prompt.attacks || [];
  for (const atkEntry of attacks) {
    if (!atkEntry.can_direct) continue;
    const liveAtk = engine.getStat(side, atkEntry.sequence, "atk") ?? 0;
    if (liveAtk >= oppLp) return true;
  }
  return false;
}

function countOppBoardResources(engine, oppSide) {
  const oppP = engine.players?.[oppSide];
  if (!oppP) return 0;
  let n = 0;
  for (const m of oppP.monsters || []) if (m) n++;
  for (const b of oppP.backrow || []) if (b) n++;
  if (oppP.fieldSpell) n++;
  return n;
}

function getWasmCallbackCount(runtime) {
  const internal = runtime?.lib?.[OcgCoreInternal];
  return internal?.callbacks ? internal.callbacks.size : -1;
}

function formatComparison(current, baseline) {
  const lines = [];
  lines.push("");
  lines.push("=== COMPARISON VS BASELINE ===");
  const diff = (cur, base, unit = "", lowerIsBetter = false) => {
    const delta = cur - base;
    const sign = delta > 0 ? "+" : "";
    const pct = base !== 0 ? ` (${sign}${((delta / Math.abs(base)) * 100).toFixed(1)}%)` : "";
    const tag = lowerIsBetter
      ? delta < 0 ? "BETTER" : delta > 0 ? "SLOWER/WORSE" : "SAME"
      : delta > 0 ? "HIGHER" : delta < 0 ? "LOWER" : "SAME";
    return `${base}${unit} -> ${cur}${unit} [${sign}${round3(delta)}${unit}${pct}] (${tag})`;
  };

  lines.push(`Wall time:                 ${diff(current.summary.wallMs, baseline.summary.wallMs, "ms", true)}`);
  lines.push(`Avg decision time:         ${diff(current.summary.avgDecisionMs, baseline.summary.avgDecisionMs, "ms", true)}`);
  lines.push(`P95 decision time:         ${diff(current.summary.p95DecisionMs, baseline.summary.p95DecisionMs, "ms", true)}`);
  lines.push(`Avg idle decision time:    ${diff(current.summary.avgIdleMs, baseline.summary.avgIdleMs, "ms", true)}`);
  lines.push(`P95 idle decision time:    ${diff(current.summary.p95IdleMs, baseline.summary.p95IdleMs, "ms", true)}`);
  lines.push(`Avg search time:           ${diff(current.summary.avgSearchMs, baseline.summary.avgSearchMs, "ms", true)}`);
  lines.push(`Total search calls:        ${diff(current.summary.totalSearchCalls, baseline.summary.totalSearchCalls, "", true)}`);
  lines.push(`Confirmed illegal actions: ${diff(current.confirmedErrors.illegalActions, baseline.confirmedErrors.illegalActions, "", true)}`);
  lines.push(`Confirmed infinite loops:  ${diff(current.confirmedErrors.infiniteLoops, baseline.confirmedErrors.infiniteLoops, "", true)}`);
  lines.push(`Confirmed missed lethal:   ${diff(current.confirmedErrors.confirmedMissedDirectLethal, baseline.confirmedErrors.confirmedMissedDirectLethal, "", true)}`);
  lines.push(`Confirmed self-destruct:   ${diff(current.confirmedErrors.confirmedSelfDestruct, baseline.confirmedErrors.confirmedSelfDestruct, "", true)}`);
  lines.push(`Heuristic missed open BP:  ${diff(current.heuristicSignals.heuristicMissedOpenLethal, baseline.heuristicSignals.heuristicMissedOpenLethal, "", true)}`);
  lines.push(`Heuristic board downgrade: ${diff(current.heuristicSignals.heuristicBoardDowngrade, baseline.heuristicSignals.heuristicBoardDowngrade, "", true)}`);
  lines.push(`Heuristic win overextend:  ${diff(current.heuristicSignals.heuristicOverextendWhenWinning, baseline.heuristicSignals.heuristicOverextendWhenWinning, "", true)}`);
  lines.push(`Decision timeouts:         ${diff(current.summary.decisionTimeouts, baseline.summary.decisionTimeouts, "", true)}`);
  lines.push(`Duel timeouts:             ${diff(current.summary.duelTimeouts, baseline.summary.duelTimeouts, "", true)}`);
  lines.push(`WASM callback delta:       ${baseline.summary.wasmCallbackDelta} -> ${current.summary.wasmCallbackDelta}`);

  lines.push("");
  lines.push("Per-matchup Win Rate A:");
  for (const curM of current.matchups) {
    const baseM = (baseline.matchups || []).find((m) => m.label === curM.label && m.bossA.id === curM.bossA.id && m.bossB.id === curM.bossB.id);
    if (!baseM) continue;
    lines.push(
      `  ${curM.label} (${curM.bossA.name} vs ${curM.bossB.name}): ` +
      `${baseM.winsA}-${baseM.winsB}-${baseM.draws} (${baseM.winRateA}%) -> ` +
      `${curM.winsA}-${curM.winsB}-${curM.draws} (${curM.winRateA}%)`
    );
  }
  return lines.join("\n");
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const wasmBinary = new Uint8Array(fs.readFileSync(path.join(rootDir, "public/js/vendor/ocgcore/ocgcore.sync.wasm")));
  const cards = JSON.parse(fs.readFileSync(path.join(rootDir, "data/all_cards.json"), "utf8"));
  const ocgCards = JSON.parse(fs.readFileSync(path.join(rootDir, "data/ocg_cards_full.json"), "utf8"));
  const ocgScripts = readScriptsZip(path.join(rootDir, "data/ocg_scripts.zip"));
  const ocgStrings = JSON.parse(fs.readFileSync(path.join(rootDir, "data/ocg_strings.json"), "utf8"));
  const { byId, byName } = buildCardLookup(cards);
  const runtime = await loadOcgRuntime({ wasmBinary, ocgCards, ocgScripts, ocgStrings, byId, byName });

  const matchupConfigs = opts.bossA && opts.bossB
    ? [{ label: "Custom Matchup", bossA: opts.bossA, bossB: opts.bossB }]
    : opts.suite === "extended"
      ? EXTENDED_MATCHUPS
      : DEFAULT_MATCHUPS;

  const wasmCallbackStart = getWasmCallbackCount(runtime);
  const allDecisionTimes = [];
  const allIdleTimes = [];
  const allTurns = [];
  const matchupResults = [];

  const totals = {
    games: 0,
    winsA: 0,
    winsB: 0,
    draws: 0,
    totalSteps: 0,
    decisionTimeouts: 0,
    duelTimeouts: 0,
    totalSearchCalls: 0,
    totalSearchMs: 0,
    maxSearchMs: 0,
    totalHeld: 0,
    totalChanged: 0,
  };

  const confirmedErrors = {
    illegalActions: 0,
    infiniteLoops: 0,
    confirmedMissedDirectLethal: 0,
    confirmedSelfDestruct: 0,
  };

  const heuristicSignals = {
    heuristicMissedOpenLethal: 0,
    heuristicBoardDowngrade: 0,
    heuristicOverextendWhenWinning: 0,
  };

  const t0All = performance.now();

  for (let mIdx = 0; mIdx < matchupConfigs.length; mIdx++) {
    const cfg = matchupConfigs[mIdx];
    const specA = resolveBossSpec(cfg.bossA, opts.tierA);
    const specB = resolveBossSpec(cfg.bossB, opts.tierB);
    const mainA = resolveNamesToCards(byName, specA.mainNames);
    const extraA = resolveNamesToCards(byName, specA.fusionNames || []);
    const mainB = resolveNamesToCards(byName, specB.mainNames);
    const extraB = resolveNamesToCards(byName, specB.fusionNames || []);

    const rulesetResolution = resolveMatchRuleset({
      requestedMode: opts.ruleset,
      mode: "spectate",
      playerCards: [...mainA, ...extraA],
      oppCards: [...mainB, ...extraB],
      playerSpec: specA,
      cpuOpponent: specB,
    });
    const effectiveRuleset = rulesetResolution.effectiveRuleset;

    const mDecisionTimes = [];
    const mIdleTimes = [];
    const mTurns = [];
    let winsA = 0;
    let winsB = 0;
    let draws = 0;
    let mDecisionTimeouts = 0;
    let mDuelTimeouts = 0;
    let mSearchCalls = 0;
    let mSearchMs = 0;
    let mMaxSearchMs = 0;
    let mHeld = 0;
    let mChanged = 0;
    const mConfirmed = {
      illegalActions: 0,
      infiniteLoops: 0,
      confirmedMissedDirectLethal: 0,
      confirmedSelfDestruct: 0,
    };
    const mHeuristic = {
      heuristicMissedOpenLethal: 0,
      heuristicBoardDowngrade: 0,
      heuristicOverextendWhenWinning: 0,
    };

    for (let g = 0; g < opts.games; g++) {
      totals.games++;
      const pairIdx = Math.floor(g / 2);
      const startingPlayer = g % 2;
      const baseSeed = opts.seed + mIdx * 1009 + pairIdx * 37;
      const seeds = [
        baseSeed,
        baseSeed + 101,
        baseSeed + 211,
        baseSeed + 307,
      ];

      const engine = new OcgDuelEngine(runtime, {
        humanSide: -1,
        chainMode: "AUTO",
        p0Name: specA.name,
        p1Name: specB.name,
        p0AiProfile: specA,
        p1AiProfile: specB,
      });

      // Instrument _buildSafeCpuFallback to catch every MSG_RETRY (even recovered ones).
      let duelIllegalRetries = 0;
      const origFallback = engine._buildSafeCpuFallback.bind(engine);
      engine._buildSafeCpuFallback = (prompt, attempt = 0) => {
        duelIllegalRetries++;
        return origFallback(prompt, attempt);
      };

      const duelStartMs = performance.now();
      let duelTimedOut = false;
      let duelInfiniteLoop = false;
      const loopCounts = new Map();

      // Per-turn tactical signal tracking (strictly separated into Confirmed vs Heuristic)
      let activeTurnKey = "";
      let winTurnSide = -1;
      let winTurnStartHand = 0;
      let winTurnWasWinning = false;
      let winTurnCountedOverextend = false;
      let pendingIdleCheck = null;

      try {
        engine.startMatch(mainA, extraA, mainB, extraB, startingPlayer, seeds, effectiveRuleset);
        let steps = 0;

        while (engine.winner === null && steps < opts.maxSteps && engine.turn <= opts.maxTurns) {
          if (performance.now() - duelStartMs > opts.duelTimeoutMs) {
            duelTimedOut = true;
            break;
          }
          const prompt = engine.pendingPrompt;
          if (!prompt) break;

          const side = prompt.player;
          const opp = 1 - side;
          const turnKey = `${engine.turn}:${engine.turnPlayer}`;
          if (turnKey !== activeTurnKey) {
            // Check previous winning turn overextend signal if turn ended without winning
            if (
              winTurnWasWinning &&
              !winTurnCountedOverextend &&
              engine.winner === null &&
              winTurnSide >= 0
            ) {
              const spent = winTurnStartHand - (engine.players?.[winTurnSide]?.hand?.length ?? 0);
              if (spent >= 2) {
                mHeuristic.heuristicOverextendWhenWinning++;
                heuristicSignals.heuristicOverextendWhenWinning++;
              }
            }
            activeTurnKey = turnKey;
            winTurnSide = -1;
            winTurnStartHand = 0;
            winTurnWasWinning = false;
            winTurnCountedOverextend = false;
            pendingIdleCheck = null;
          }

          // Infinite-loop detector on identical prompt + board state
          const stateKey = buildStateLoopKey(engine, prompt);
          const seenCount = (loopCounts.get(stateKey) || 0) + 1;
          loopCounts.set(stateKey, seenCount);
          if (seenCount >= 6) {
            duelInfiniteLoop = true;
            break;
          }

          // Resolve pending board-downgrade check when returning to IDLECMD or entering BATTLECMD on same turn
          if (
            pendingIdleCheck &&
            pendingIdleCheck.side === side &&
            pendingIdleCheck.turn === engine.turn &&
            (prompt.type === OcgMessageType.SELECT_IDLECMD || prompt.type === OcgMessageType.SELECT_BATTLECMD)
          ) {
            const afterEval = evaluateStrategicBoard(engine, side);
            const afterScore = normalizeBoardScore(afterEval.netComposite);
            const oppLpNow = engine.players?.[opp]?.lp ?? 8000;
            const oppResNow = countOppBoardResources(engine, opp);
            if (
              pendingIdleCheck.beforeScore - afterScore >= 18 &&
              pendingIdleCheck.oppLp - oppLpNow < 1500 &&
              oppResNow >= pendingIdleCheck.oppRes
            ) {
              mHeuristic.heuristicBoardDowngrade++;
              heuristicSignals.heuristicBoardDowngrade++;
            }
            pendingIdleCheck = null;
          }

          // Pre-decision snapshots for Confirmed & Heuristic checks
          let idlePreEval = null;
          let battleDirectLethalAvail = false;
          let ownLpBefore = engine.players?.[side]?.lp ?? 8000;
          let hadSafePass = false;

          if (prompt.type === OcgMessageType.SELECT_IDLECMD) {
            idlePreEval = evaluateStrategicBoard(engine, side);
            hadSafePass = Boolean(prompt.to_bp || prompt.to_ep);
            if (
              !winTurnWasWinning &&
              idlePreEval.strategicState === "WINNING" &&
              idlePreEval.ownCount >= 3 &&
              idlePreEval.oppCount === 0
            ) {
              winTurnWasWinning = true;
              winTurnSide = side;
              winTurnStartHand = engine.players?.[side]?.hand?.length ?? 0;
            }
          } else if (prompt.type === OcgMessageType.SELECT_BATTLECMD) {
            battleDirectLethalAvail = hasAnyDirectLethalAttacker(engine, prompt);
            hadSafePass = Boolean(prompt.to_m2 || prompt.to_ep);
          }

          const t0 = performance.now();
          let resp = chooseOcgAiResponse(engine, prompt);
          const dt = performance.now() - t0;

          allDecisionTimes.push(dt);
          mDecisionTimes.push(dt);
          if (prompt.type === OcgMessageType.SELECT_IDLECMD) {
            allIdleTimes.push(dt);
            mIdleTimes.push(dt);
          }
          if (dt > opts.decisionTimeoutMs) {
            totals.decisionTimeouts++;
            mDecisionTimeouts++;
          }

          if (!resp) {
            duelIllegalRetries++;
            resp = origFallback(prompt, 0);
          }

          // Confirmed Error: Missed guaranteed direct-attack lethal in Battle Phase
          if (
            prompt.type === OcgMessageType.SELECT_BATTLECMD &&
            battleDirectLethalAvail &&
            resp.type === OcgResponseType.SELECT_BATTLECMD &&
            (resp.action === SelectBattleCMDAction.TO_M2 || resp.action === SelectBattleCMDAction.TO_EP)
          ) {
            mConfirmed.confirmedMissedDirectLethal++;
            confirmedErrors.confirmedMissedDirectLethal++;
          }

          // Heuristic Signal: Open board lethal in Main Phase skipped straight to End Phase
          if (
            prompt.type === OcgMessageType.SELECT_IDLECMD &&
            prompt.to_bp &&
            resp.type === OcgResponseType.SELECT_IDLECMD &&
            resp.action === SelectIdleCMDAction.TO_EP &&
            idlePreEval &&
            !hasPublicAttackLock(engine, side) &&
            idlePreEval.oppCount === 0 &&
            idlePreEval.oppStCount === 0 &&
            idlePreEval.ownAttackReadyAtk >= (engine.players?.[opp]?.lp ?? 8000)
          ) {
            mHeuristic.heuristicMissedOpenLethal++;
            heuristicSignals.heuristicMissedOpenLethal++;
          }

          // Track board-downgrade candidate when WINNING and choosing a non-pass IDLECMD action
          const isNonPassIdle =
            prompt.type === OcgMessageType.SELECT_IDLECMD &&
            resp.type === OcgResponseType.SELECT_IDLECMD &&
            resp.action !== SelectIdleCMDAction.TO_BP &&
            resp.action !== SelectIdleCMDAction.TO_EP;

          if (isNonPassIdle && idlePreEval && idlePreEval.strategicState === "WINNING" && idlePreEval.ownCount >= 1) {
            pendingIdleCheck = {
              side,
              turn: engine.turn,
              beforeScore: normalizeBoardScore(idlePreEval.netComposite),
              oppLp: engine.players?.[opp]?.lp ?? 8000,
              oppRes: countOppBoardResources(engine, opp),
            };
          }

          const isNonPassDecision =
            isNonPassIdle ||
            (prompt.type === OcgMessageType.SELECT_BATTLECMD &&
              resp.type === OcgResponseType.SELECT_BATTLECMD &&
              resp.action !== SelectBattleCMDAction.TO_M2 &&
              resp.action !== SelectBattleCMDAction.TO_EP);

          engine.submitResponse(resp);
          steps++;
          totals.totalSteps++;

          // Confirmed Error: Immediate self-destruct (non-pass action killed self when pass existed)
          if (
            isNonPassDecision &&
            hadSafePass &&
            ownLpBefore > 0 &&
            engine.winner === opp &&
            (engine.players?.[side]?.lp ?? 0) <= 0
          ) {
            mConfirmed.confirmedSelfDestruct++;
            confirmedErrors.confirmedSelfDestruct++;
          }
        }

        if (engine.winner === null && steps >= opts.maxSteps) {
          duelInfiniteLoop = true;
        }

        if (engine.coreErrors?.length) {
          duelIllegalRetries += engine.coreErrors.length;
        }
      } catch (err) {
        duelIllegalRetries++;
        if (!opts.quiet) {
          console.error(`[ERROR] ${cfg.label} game ${g + 1}:`, err?.message || err);
        }
      } finally {
        if (duelIllegalRetries > 0) {
          mConfirmed.illegalActions += duelIllegalRetries;
          confirmedErrors.illegalActions += duelIllegalRetries;
        }
        if (duelInfiniteLoop) {
          mConfirmed.infiniteLoops++;
          confirmedErrors.infiniteLoops++;
        }
        if (duelTimedOut) {
          mDuelTimeouts++;
          totals.duelTimeouts++;
        }
        if (engine.winner === 0) {
          winsA++;
          totals.winsA++;
        } else if (engine.winner === 1) {
          winsB++;
          totals.winsB++;
        } else {
          draws++;
          totals.draws++;
        }
        const turnsPlayed = Math.max(1, engine.turn || 1);
        mTurns.push(turnsPlayed);
        allTurns.push(turnsPlayed);

        if (engine.aiSearchStats) {
          const s = engine.aiSearchStats;
          mSearchCalls += s.searches || 0;
          mSearchMs += s.ms || 0;
          mMaxSearchMs = Math.max(mMaxSearchMs, s.maxMs || 0);
          mHeld += s.held || 0;
          mChanged += s.changed || 0;

          totals.totalSearchCalls += s.searches || 0;
          totals.totalSearchMs += s.ms || 0;
          totals.maxSearchMs = Math.max(totals.maxSearchMs, s.maxMs || 0);
          totals.totalHeld += s.held || 0;
          totals.totalChanged += s.changed || 0;
        }
        engine.destroy();
      }
    }

    mDecisionTimes.sort((a, b) => a - b);
    mIdleTimes.sort((a, b) => a - b);

    const mRow = {
      label: cfg.label,
      ruleset: effectiveRuleset,
      games: opts.games,
      bossA: { id: specA.id, name: specA.name, tier: specA.tier, profile: specA.bossProfile || "Standard" },
      bossB: { id: specB.id, name: specB.name, tier: specB.tier, profile: specB.bossProfile || "Standard" },
      winsA,
      winsB,
      draws,
      winRateA: round2((winsA / opts.games) * 100),
      winRateB: round2((winsB / opts.games) * 100),
      drawRate: round2((draws / opts.games) * 100),
      avgTurns: round2(average(mTurns)),
      decisions: mDecisionTimes.length,
      avgDecisionMs: round3(average(mDecisionTimes)),
      p95DecisionMs: round3(percentile(mDecisionTimes, 0.95)),
      avgIdleMs: round3(average(mIdleTimes)),
      p95IdleMs: round3(percentile(mIdleTimes, 0.95)),
      searchCalls: mSearchCalls,
      avgSearchMs: mSearchCalls ? round3(mSearchMs / mSearchCalls) : 0,
      maxSearchMs: round3(mMaxSearchMs),
      held: mHeld,
      changed: mChanged,
      decisionTimeouts: mDecisionTimeouts,
      duelTimeouts: mDuelTimeouts,
      confirmedErrors: mConfirmed,
      heuristicSignals: mHeuristic,
    };
    matchupResults.push(mRow);

    if (!opts.quiet) {
      console.log(
        `[${mIdx + 1}/${matchupConfigs.length}] ${cfg.label} (${effectiveRuleset}): ` +
        `${specA.name} (T${specA.tier} ${mRow.bossA.profile}) ${winsA}-${winsB}-${draws} ` +
        `${specB.name} (T${specB.tier} ${mRow.bossB.profile}) | ` +
        `avgTurns=${mRow.avgTurns} avgDec=${mRow.avgDecisionMs}ms p95=${mRow.p95DecisionMs}ms ` +
        `err=(ill:${mConfirmed.illegalActions},loop:${mConfirmed.infiniteLoops},ml:${mConfirmed.confirmedMissedDirectLethal},sd:${mConfirmed.confirmedSelfDestruct}) ` +
        `heur=(openL:${mHeuristic.heuristicMissedOpenLethal},down:${mHeuristic.heuristicBoardDowngrade},over:${mHeuristic.heuristicOverextendWhenWinning})`
      );
    }
  }

  const wallMs = Math.round(performance.now() - t0All);
  const wasmCallbackEnd = getWasmCallbackCount(runtime);
  const wasmCallbackDelta = wasmCallbackStart >= 0 && wasmCallbackEnd >= 0 ? wasmCallbackEnd - wasmCallbackStart : 0;

  allDecisionTimes.sort((a, b) => a - b);
  allIdleTimes.sort((a, b) => a - b);

  const report = {
    meta: {
      timestamp: new Date().toISOString(),
      seed: opts.seed,
      gamesPerMatchup: opts.games,
      totalGames: totals.games,
      rulesetRequested: opts.ruleset,
      maxTurns: opts.maxTurns,
      maxSteps: opts.maxSteps,
      decisionTimeoutMs: opts.decisionTimeoutMs,
      duelTimeoutMs: opts.duelTimeoutMs,
    },
    metricDefinitions: {
      confirmedErrors: {
        illegalActions: "OCGCore MSG_RETRY fallback invocations, coreErrors, or runtime exceptions.",
        infiniteLoops: "Identical (turn, phase, prompt, LP, hand/GY/field) state repeating >= 6 times or hitting maxSteps without winner.",
        confirmedMissedDirectLethal: "In SELECT_BATTLECMD, a direct-attack-capable monster with live ATK >= opp LP existed (no public attack lock), yet AI chose TO_M2 or TO_EP.",
        confirmedSelfDestruct: "AI chose a non-pass IDLECMD/BATTLECMD action when pass existed and immediately dropped its own LP to <= 0, losing on that resolution.",
      },
      heuristicSignals: {
        heuristicMissedOpenLethal: "In SELECT_IDLECMD with to_bp legal, opp had 0 monsters & 0 backrow and ownAttackReadyAtk >= opp LP (no public attack lock), yet AI jumped straight to TO_EP.",
        heuristicBoardDowngrade: "In SELECT_IDLECMD while WINNING with >= 1 monster, AI took a non-pass action and by next IDLECMD/BATTLECMD on the same turn strategic score dropped >= 18 without dealing >= 1500 damage or removing opp cards (heuristic: intermediate combo dips or opponent handtraps can trigger this).",
        heuristicOverextendWhenWinning: "While WINNING with >= 3 own monsters and 0 opp monsters, AI spent >= 2 hand cards before ending turn without achieving lethal that turn (heuristic: does not distinguish protective follow-up vs redundant bodies).",
      },
    },
    summary: {
      wallMs,
      games: totals.games,
      winsA: totals.winsA,
      winsB: totals.winsB,
      draws: totals.draws,
      winRateA: round2((totals.winsA / totals.games) * 100),
      winRateB: round2((totals.winsB / totals.games) * 100),
      drawRate: round2((totals.draws / totals.games) * 100),
      avgTurns: round2(average(allTurns)),
      totalSteps: totals.totalSteps,
      totalDecisions: allDecisionTimes.length,
      avgDecisionMs: round3(average(allDecisionTimes)),
      p50DecisionMs: round3(percentile(allDecisionTimes, 0.50)),
      p95DecisionMs: round3(percentile(allDecisionTimes, 0.95)),
      p99DecisionMs: round3(percentile(allDecisionTimes, 0.99)),
      maxDecisionMs: round3(percentile(allDecisionTimes, 1.00)),
      idleDecisions: allIdleTimes.length,
      avgIdleMs: round3(average(allIdleTimes)),
      p95IdleMs: round3(percentile(allIdleTimes, 0.95)),
      totalSearchCalls: totals.totalSearchCalls,
      avgSearchMs: totals.totalSearchCalls ? round3(totals.totalSearchMs / totals.totalSearchCalls) : 0,
      maxSearchMs: round3(totals.maxSearchMs),
      totalHeld: totals.totalHeld,
      totalChanged: totals.totalChanged,
      decisionTimeouts: totals.decisionTimeouts,
      duelTimeouts: totals.duelTimeouts,
      wasmCallbackStart,
      wasmCallbackEnd,
      wasmCallbackDelta,
    },
    confirmedErrors,
    heuristicSignals,
    matchups: matchupResults,
  };

  if (opts.jsonOut) {
    const outPath = path.resolve(opts.jsonOut);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2), "utf8");
  }

  console.log("");
  console.log("=== SUMMARY ===");
  console.log(JSON.stringify({
    summary: report.summary,
    confirmedErrors: report.confirmedErrors,
    heuristicSignals: report.heuristicSignals,
  }, null, 2));

  if (opts.compare) {
    const baseline = JSON.parse(fs.readFileSync(path.resolve(opts.compare), "utf8"));
    console.log(formatComparison(report, baseline));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
