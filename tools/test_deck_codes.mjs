import assert from "node:assert/strict";
import fs from "node:fs";
import { releaseCodes, deckCode } from "../public/js/data/card_codes.js";
import { buildDeckResolver, parseDeckInput, exportDeckToYdk } from "../public/js/data/deck_import.js";

const cards = JSON.parse(fs.readFileSync(new URL("../data/all_cards.json", import.meta.url)));
const passcodeAliases = JSON.parse(fs.readFileSync(new URL("../data/passcode_aliases.json", import.meta.url)));
const ocgCardsMap = JSON.parse(fs.readFileSync(new URL("../data/ocg_cards_full.json", import.meta.url))).cards;
const resolver = buildDeckResolver(cards, passcodeAliases);
for (const [local, code, name] of releaseCodes) {
  const c = resolver.resolveByCode(code);
  assert.equal(c?.name, name);
  assert.equal(resolver.resolveByCode(local), c);
  assert.equal(deckCode(c), code);
}
const main = [13068112, 86457955, 12845564, 48340269, 59062857];
const extra = [50284408, 86673403];
const ydk = ["#main", ...main, "#extra", ...extra, "!side", 13068112].join("\n");
const encode = ids => Buffer.from(new Uint32Array(ids).buffer).toString("base64");
const ydke = "ydke://" + [main, extra, [13068112]].map(encode).join("!") + "!";
for (const input of [ydk, ydke]) {
  const parsed = parseDeckInput(input, resolver);
  assert.deepEqual(parsed.notFound, []);
  assert.equal(parsed.sideSkipped, 0);
  assert.equal(parsed.sideCount, 1);
  assert.equal(parsed.sideIds.length, 1);
  assert.equal(parsed.mainCount, 5);
  assert.equal(parsed.extraCount, 2);
  const out = exportDeckToYdk(parsed, resolver.byId);
  assert.deepEqual(out.split("\n").filter(s=>/^\d+$/.test(s)).map(Number), [...main,...extra, 13068112]);
}
const sideCap = parseDeckInput("#main\n13068112\n13068112\n13068112\n!side\n13068112", resolver);
assert.equal(sideCap.mainCount, 3);
assert.equal(sideCap.sideCount, 0);
assert.equal(sideCap.cappedCopies, 1);
const mixed = parseDeckInput("#main\n13068112\n101402092\n13068112\n101402092\n999999999",resolver);
assert.equal(mixed.mainCount,3);
assert.equal(mixed.cappedCopies,1);
assert.deepEqual(mixed.unresolvedCodes,[999999999]);
const released = {id:13068112,name:"Angelechy Strategy Score"};
assert.equal(buildDeckResolver([released]).resolveByCode(101402092),released);
const original = {id:12345678,name:"Existing"};
const custom = {id:101999999,name:"Future",importCode:original.id};
assert.equal(buildDeckResolver([custom,original]).resolveByCode(original.id),original);
assert.equal(buildDeckResolver([custom]).resolveByCode(original.id),custom);

// Regression: Sun God renamed prereleases + legacy beta Mercurium + 9-digit Ra Fusion + alt arts + rule-aliased cards
const sunGodYdkeCodes = [82951145, 18446859, 79654215];
const sunGodExtraCodes = [101303084, 64740385, 101403030];
const sunGodYdke = "ydke://" + [sunGodYdkeCodes, sunGodExtraCodes, []].map(encode).join("!") + "!";
const sunGodParsed = parseDeckInput(sunGodYdke, resolver, ocgCardsMap);
assert.deepEqual(sunGodParsed.notFound, []);
assert.equal(sunGodParsed.mainCount, 3);
assert.equal(sunGodParsed.extraCount, 3);

// Plain-text import works under both official TCG/YGOPRODeck names and OCG prerelease fan names
const dualNameParsed = parseDeckInput(
  "1x Helpoemer, Chanter of the Sun God\n1x The Sun God's Poet - Helpoemer\n1x Purifire of the Winter Raven's Forest\n1x Fallen of the White Dragon\n1x Fallen of Albaz",
  resolver,
  ocgCardsMap
);
assert.deepEqual(dualNameParsed.notFound, []);
assert.equal(dualNameParsed.mainIds[0], dualNameParsed.mainIds[1]);
assert.notEqual(dualNameParsed.mainIds[3], dualNameParsed.mainIds[4]);
assert.notEqual(resolver.resolveByCode(73819701, ocgCardsMap)?.id, resolver.resolveByCode(68468459, ocgCardsMap)?.id);
assert.equal(resolver.resolveByCode(46986415)?.name, "Dark Magician");

console.log("PASS", releaseCodes.length, "passcodes, YDK/ydke, renamed prereleases, beta/alt-art aliases, export and collisions");
