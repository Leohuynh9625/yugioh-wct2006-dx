import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

import {
  STARTER_DECKS,
  CPU_OPPONENTS,
  buildCardLookup,
  resolveCardByName,
  resolveNamesToCards,
} from "../public/js/data/presets.js";
import { campaignExpansion } from "../public/js/data/campaign_expansion.js";
import { loadOcgRuntime, OcgDuelEngine } from "../public/js/engine/ocg_engine.js";
import { chooseOcgAiResponse } from "../public/js/engine/ocg_ai.js";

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
const avatarDir = path.join(rootDir, "public", "assets", "avatars");

for (const cpu of CPU_OPPONENTS) {
  assert.ok(cpu.mainNames.length >= 40, `${cpu.id} has fewer than 40 Main Deck cards`);
  const resolved = [...cpu.mainNames, ...(cpu.fusionNames || []), cpu.avatarCardName].filter((n) => !resolveCardByName(byName, n));
  assert.equal(resolved.length, 0, `${cpu.id} has missing card names: ${resolved.join(", ")}`);
  if (cpu.avatarId) {
    assert.ok(fs.existsSync(path.join(avatarDir, "104", `${cpu.avatarId}.png`)), `Missing 104/${cpu.avatarId}.png`);
    assert.ok(fs.existsSync(path.join(avatarDir, "400", `${cpu.avatarId}.png`)), `Missing 400/${cpu.avatarId}.png`);
  }
}

const runtime = await loadOcgRuntime({
  wasmBinary: new Uint8Array(wasmBinary),
  ocgCards,
  ocgScripts,
  ocgStrings,
  byId,
  byName,
});

const signatures = new Set();
for (const cpu of campaignExpansion) {
  assert.equal(cpu.mainNames.length, 40, cpu.id);
  assert.ok(cpu.fusionNames.length <= 15, cpu.id);
  const names = [...cpu.mainNames, ...cpu.fusionNames];
  assert.ok(names.includes(cpu.avatarCardName), cpu.id + " missing ace");
  if (cpu.alternateArtName) assert.ok(names.includes(cpu.alternateArtName), cpu.id + " invalid alternate art");
  const copies = new Map();
  for (const [i, name] of names.entries()) {
    const card = resolveCardByName(byName, name);
    assert.equal(Boolean(card.isExtra), i >= 40, cpu.id + " wrong zone: " + name);
    const code = runtime.resolveCode(card);
    assert.ok(!card.isToken && ocgCards.cards[code], cpu.id + " invalid card: " + name);
    copies.set(code, (copies.get(code) || 0) + 1);
    assert.ok(copies.get(code) <= 3, cpu.id + " too many copies: " + name);
  }
  signatures.add(names.sort().join("|"));
}
assert.equal(signatures.size, campaignExpansion.length, "Duplicate campaign deck");

const p0Starter = STARTER_DECKS.find((d) => d.id === "zombie_madness") || STARTER_DECKS[0];
const p0Main = resolveNamesToCards(byName, p0Starter.mainNames);
const p0Fus = resolveNamesToCards(byName, p0Starter.fusionNames || []);

let failures = 0;
let totalCases = 0;

for (const cpu of CPU_OPPONENTS) {
  const seeds = cpu.tier >= 5 ? [101, 202] : [101];
  for (const s of seeds) {
    totalCases++;
    const engine = new OcgDuelEngine(runtime, {
      humanSide: -1,
      autoResolvePrompts: false,
      chainMode: "AUTO",
      p0Name: "PlayerTest",
      p1Name: cpu.name,
      p1AiProfile: cpu,
    });
    const p1Main = resolveNamesToCards(byName, cpu.mainNames);
    const p1Fus = resolveNamesToCards(byName, cpu.fusionNames || []);
    engine.startMatch(p0Main, p0Fus, p1Main, p1Fus, 0, [s, s * 17 + 3, s * 31 + 7, s * 97 + 11], "MR5");

    let steps = 0;
    let stuckReason = null;
    while (engine.winner === null && steps < 1200) {
      steps++;
      const cur = engine.pendingPrompt;
      if (!cur) {
        stuckReason = `pendingPrompt became null at turn=${engine.turn} phase=${engine.phase}`;
        break;
      }
      let resp = chooseOcgAiResponse(engine, cur);
      if (!resp) resp = engine._buildSafeCpuFallback?.(cur, 0) || null;
      if (!resp) {
        stuckReason = `Null response for prompt type=${cur.type}`;
        break;
      }
      engine.submitResponse(resp);
      if (engine.turn > 35) break;
    }

    if (steps >= 1200 && engine.winner === null) stuckReason = "prompt limit reached";
    const bad = Boolean(stuckReason) || (engine.coreErrors && engine.coreErrors.length > 0);
    if (bad) {
      failures++;
      console.error(`FAIL [T${cpu.tier}] ${cpu.name} (seed ${s}):`, stuckReason || engine.coreErrors);
    }
    engine.destroy();
  }
}

console.log(`Boss Verification: ${totalCases - failures}/${totalCases} passed (${CPU_OPPONENTS.length} bosses checked).`);
if (failures > 0) process.exit(1);
