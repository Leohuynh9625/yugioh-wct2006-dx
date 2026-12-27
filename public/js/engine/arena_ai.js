// Arena tuning is local to this mode. Only the player's own analyzed deck
// determines play style. Preset identity, avatar and Campaign difficulty are irrelevant.
const styles = {
  midrange: { aggression: 0.82, control: 0.90, combo: 0.96, caution: 0.86 },
  combo:    { aggression: 0.80, control: 0.86, combo: 1.00, caution: 0.78 },
  control:  { aggression: 0.68, control: 1.00, combo: 0.86, caution: 0.96 },
  stun:     { aggression: 0.62, control: 1.00, combo: 0.76, caution: 0.98 },
  mill:     { aggression: 0.55, control: 0.98, combo: 0.90, caution: 0.96 },
  exodia:   { aggression: 0.40, control: 0.95, combo: 1.00, caution: 1.00 },
  burn:     { aggression: 0.66, control: 0.94, combo: 0.90, caution: 0.94 },
  otk:      { aggression: 1.00, control: 0.76, combo: 1.00, caution: 0.68 },
};

export function createArenaAiConfig(style = "midrange") {
  const key = Object.hasOwn(styles, style) ? style : "midrange";
  return Object.freeze({
    profileId: "Arena", style: key, explicit: true,
    searchMs: 95, maxDepth: 4, searchWidth: 4,
    overextendGuard: true, adaptationScale: 1.15,
    handtrapBaseDelta: 4, comboThreatDelta: 5, holdOmniNegateMinThreat: 35,
    ...styles[key],
  });
}
