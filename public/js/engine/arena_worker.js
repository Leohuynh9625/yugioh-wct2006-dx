import { loadOcgRuntime } from "./ocg_engine.js";
import { simulateOpenings } from "./arena_sim.js";
import { buildCardLookup } from "../data/presets.js";

async function read(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(String(response.status));
  return response;
}

self.onmessage = async ({ data: { main, extra, ruleset } }) => {
  try {
    const cards = [...main, ...extra];
    const [wasm, strings, bundle] = await Promise.all([
      read("/js/vendor/ocgcore/ocgcore.sync.wasm").then((r) => r.arrayBuffer()),
      read("/api/ocg/strings").then((r) => r.json()),
      read("/api/ocg/duel-bundle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ codes: [...new Set(cards.map((c) => c.id))] }),
      }).then((r) => r.json()),
    ]);
    const runtime = await loadOcgRuntime({
      wasmBinary: new Uint8Array(wasm),
      ocgStrings: strings,
      ...buildCardLookup(cards),
    });
    runtime.mergeBundle(bundle);
    self.postMessage({ result: simulateOpenings(runtime, main, extra, ruleset) });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
