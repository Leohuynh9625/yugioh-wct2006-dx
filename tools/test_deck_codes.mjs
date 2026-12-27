import assert from "node:assert/strict";
import fs from "node:fs";
import { releaseCodes, deckCode } from "../public/js/data/card_codes.js";
import { buildDeckResolver, parseDeckInput, exportDeckToYdk } from "../public/js/data/deck_import.js";

const cards = JSON.parse(fs.readFileSync(new URL("../data/all_cards.json", import.meta.url)));
const resolver = buildDeckResolver(cards);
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
  assert.equal(parsed.sideSkipped, 1);
  assert.equal(parsed.mainCount, 5);
  assert.equal(parsed.extraCount, 2);
  const out = exportDeckToYdk(parsed, resolver.byId);
  assert.deepEqual(out.split("\n").filter(s=>/^\d+$/.test(s)).map(Number), [...main,...extra]);
}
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
console.log("PASS", releaseCodes.length, "passcodes, YDK/ydke, mixed IDs, export and collisions");
