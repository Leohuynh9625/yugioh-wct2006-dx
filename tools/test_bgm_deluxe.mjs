import assert from "node:assert/strict";
import { setImmediate as settle } from "node:timers/promises";
import { bgm, sfx } from "../public/js/audio.js";
import { TOURNAMENT_ROUNDS } from "../public/js/ui/tournament_ui.js";

// Run the actual deck swaps, seeks and pause/resume paths without a browser or MP3 files.
globalThis.window = {};
globalThis.Audio = class MockAudio {
  constructor(src) {
    this.src = src;
    this.readyState = 1;
    this.paused = true;
    this.currentTime = 0;
    this.duration = 110;
  }
  async play() { this.paused = false; }
  pause() { this.paused = true; }
  removeAttribute(name) { delete this[name]; }
  load() {}
};

const menu = {
  hub: "menu_main", settings: "menu_main", campaign: "menu_campaign",
  deck: "menu_lounge", gallery: "menu_lounge", shop: "menu_shop",
  tournament: "menu_tournament", arena: "menu_arena", puzzles: "menu_main",
};
const eras = ["MR1", "MR2", "MR5"];
const tiers = ["battle", "keycard", "climax"];
const trackIds = new Set([
  ...Object.values(menu),
  ...eras.flatMap(era => tiers.map(tier => `${era.toLowerCase()}_${tier}`)),
  "special_final_boss", "special_glitch", "special_finals", "special_atem",
]);
const tracks = Object.fromEntries([...trackIds].map(id => [id, `/assets/bgm/${id}.mp3`]));
const played = new Set();
function expectPlaying(id) {
  const deck = bgm.decks[bgm.activeSlot];
  assert.equal(deck?.trackId, id);
  assert.equal(deck.el.src.split("?")[0], tracks[id]);
  assert.equal(deck.el.loop, true, id);
  assert.equal(deck.el.paused, false, id);
  assert.ok(bgm.decks.every(d => !d || d === deck || d.el.paused),
    "HTMLAudio fallback must not play two full-volume tracks together");
  played.add(id);
  return deck.el;
}

bgm.manifest = { ...tracks };
bgm.unlock();
for (const [screen, id] of Object.entries(menu)) {
  await bgm.enterMenuScreen(screen);
  expectPlaying(id);
}
await bgm.enterMenuScreen("deck");
const lounge = expectPlaying("menu_lounge");
await bgm.enterMenuScreen("gallery");
assert.equal(expectPlaying("menu_lounge"), lounge, "Shared music must not restart");

for (const era of eras) {
  const id = tier => `${era.toLowerCase()}_${tier}`;
  await bgm.startDuel(era);
  expectPlaying(id("battle")).currentTime = 12;
  await bgm.escalateDuelTier(1);
  assert.equal(expectPlaying(id("keycard")).currentTime, 12, "Preserve duel position");
  await bgm.escalateDuelTier(2);
  const climax = expectPlaying(id("climax"));
  await bgm.escalateDuelTier(1);
  assert.equal(expectPlaying(id("climax")), climax, "A later summon cannot demote climax");
}

const boss = { mode: "cpu", cpuOpponent: { id: "cpu_chaos" } };
const glitch = { mode: "cpu", cpuOpponent: { isGlitchBoss: true } };
const tournament = { isTournament: true, tournamentRoundLabel: TOURNAMENT_ROUNDS.at(-1).name };
for (const [config, track] of [
  [boss, "special_final_boss"],
  [glitch, "special_glitch"],
  [{ mode: "spectate", playerDeck: { isGlitchBoss: true } }, "special_glitch"],
  [{ ...glitch, ...tournament }, "special_finals"],
]) {
  await bgm.startDuel("MR2", config);
  const special = expectPlaying(track);
  await bgm.escalateDuelTier(2);
  assert.equal(expectPlaying(track), special);
}
expectPlaying("special_finals").currentTime = 17;
await bgm.awakenAtem();
assert.equal(expectPlaying("special_atem").currentTime, 0, "Atem starts from its own intro");
assert.deepEqual(played, trackIds, "All 19 themes must be reachable");

for (const config of [
  { ...boss, mode: "puzzle" },
  { ...glitch, mode: "puzzle" },
  { ...boss, isTournament: true, tournamentRoundLabel: TOURNAMENT_ROUNDS.at(-2).name },
]) {
  await bgm.startDuel("MR1", config);
  expectPlaying("mr1_battle");
}

const music = expectPlaying("mr1_battle");
bgm.setVolume(0.25);
const low = music.volume;
bgm.setVolume(0.5);
assert.ok(low > 0 && music.volume === 2 * low);
bgm.setEnabled(false);
assert.equal(music.volume, 0);
await bgm.startDuel("MR5", glitch);
bgm.setEnabled(true);
await settle();
const active = expectPlaying("special_glitch");
sfx.setMuted(true);
assert.equal(active.paused, true);
await bgm.enterMenuScreen("shop");
sfx.setMuted(false);
await settle();
expectPlaying("menu_shop");
sfx.setMuted(true);
await bgm.startDuel("MR2", boss);
sfx.setMuted(false);
await settle();
expectPlaying("special_final_boss");

// A partial installation must still be usable.
delete bgm.manifest.menu_shop;
await bgm.enterMenuScreen("shop");
expectPlaying("menu_lounge");
bgm.manifest = { menu_main: tracks.menu_main, mr1_battle: tracks.mr1_battle, mr2_climax: tracks.mr2_climax };
await bgm.enterMenuScreen("shop");
expectPlaying("menu_main");
await bgm.startDuel("MR2", glitch);
expectPlaying("mr1_battle");
await bgm.escalateDuelTier(2);
expectPlaying("mr2_climax");
await bgm.awakenAtem();
expectPlaying("mr2_climax");

// A slow URL lookup from a previous screen must not steal the active deck.
bgm.manifest = { ...tracks };
const lookup = bgm._resolveUrl.bind(bgm);
const delayed = Promise.withResolvers();
bgm._resolveUrl = id => id === "menu_shop" ? delayed.promise : lookup(id);
const pending = bgm.enterMenuScreen("shop");
await bgm.enterMenuScreen("campaign");
delayed.resolve(tracks.menu_shop);
await pending;
expectPlaying("menu_campaign");

const slowBattle = Promise.withResolvers();
bgm._resolveUrl = id => id === "mr5_battle" ? slowBattle.promise : lookup(id);
const loading = bgm.startDuel("MR5");
await bgm.escalateDuelTier(2);
slowBattle.resolve(tracks.mr5_battle);
await loading;
expectPlaying("mr5_climax");
console.log("PASS 19 BGM themes, era escalation, specials, mute, fallback and late responses");
