/**
 * Counter type registry (EDOPro card_counter_constants.lua + common classic counters).
 * Counter IDs may carry the 0x1000 / 0x2000 permit flags, so lookups mask to the low 12 bits.
 */

const COUNTER_INFO = {
  0x001: { name: "Spell Counter", short: "SPELL", color: "#a855f7" },
  0x003: { name: "Bushido Counter", short: "BUSHIDO", color: "#f97316" },
  0x009: { name: "Venom Counter", short: "VENOM", color: "#84cc16" },
  0x00e: { name: "A-Counter", short: "A", color: "#22c55e" },
  0x010: { name: "Feather Counter", short: "FEATHER", color: "#e2e8f0" },
  0x011: { name: "Hyper Venom Counter", short: "H.VENOM", color: "#65a30d" },
  0x019: { name: "Fog Counter", short: "FOG", color: "#94a3b8" },
  0x028: { name: "Counter", short: "CTR", color: "#38bdf8" },
  0x037: { name: "Kaiju Counter", short: "KAIJU", color: "#ef4444" },
  0x041: { name: "Predator Counter", short: "PREDATOR", color: "#be185d" },
  0x148: { name: "Signal Counter", short: "SIGNAL", color: "#06b6d4" },
  0x211: { name: "Resonance Counter", short: "RESON", color: "#facc15" },
  0x217: { name: "EC Counter", short: "EC", color: "#0ea5e9" },
};

const FALLBACK_COLORS = ["#38bdf8", "#f472b6", "#fbbf24", "#34d399", "#a78bfa", "#fb7185"];

export function getCounterInfo(type, ocgStrings = null) {
  const raw = Number(type) || 0;
  const low = raw & 0xfff;
  const known = COUNTER_INFO[low];
  if (known) return { type: raw, ...known };
  const strName = ocgStrings?.counter?.[String(raw)] || ocgStrings?.counter?.[String(low)];
  const name = strName ? strName.replace(/^Counter \("(.+)"\)$/, "Counter ($1)") : `Counter 0x${low.toString(16)}`;
  return {
    type: raw,
    name,
    short: "CTR",
    color: FALLBACK_COLORS[low % FALLBACK_COLORS.length],
  };
}

/** Turn a { [type]: count } map into a sorted list of { type, count, name, short, color } entries. */
export function listCounters(counterMap, ocgStrings = null) {
  if (!counterMap) return [];
  return Object.entries(counterMap)
    .map(([t, c]) => ({ ...getCounterInfo(Number(t), ocgStrings), count: Number(c) || 0 }))
    .filter((e) => e.count > 0)
    .sort((a, b) => (a.type & 0xfff) - (b.type & 0xfff));
}
