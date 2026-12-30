// Offline mono voices. Fixed sample rate keeps cache size and timbre independent of the device.
export const RATE = 32000;

export function renderCue(name) {
  const mix = new Float32Array(RATE * 2);
  let end = 0, seed = 94721;
  // Exponential pitch glide. Noise uses a swept resonant bandpass.
  function layer(at, duration, start, finish, level, attack, decay, noise = false) {
    const offset = Math.round(at * RATE), n = Math.round(duration * RATE);
    const ratio = (finish / start) ** (1 / n);
    let phase = 0, low = 0, band = 0, freq = start;
    for (let i = 0; i < n; i++, freq *= ratio) {
      const x = i / n;
      const envelope = Math.min(1, i / (attack * RATE)) * (1 - x) ** decay;
      let sample;
      if (noise) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const f = 2 * Math.sin(Math.PI * freq / RATE);
        low += f * band;
        band += f * (seed / 2147483648 - 1 - low - 0.7 * band);
        sample = band;
      } else {
        phase += 2 * Math.PI * freq / RATE;
        sample = Math.sin(phase);
      }
      mix[offset + i] += level * envelope * sample;
    }
    end = Math.max(end, offset + n);
  }
  const air = (...args) => layer(...args, true);
  function ring(at, hz, volume, length) {
    for (const [ratio, gain, tail] of [[1,1,1],[1.009,.45,.8],[2.04,.28,.58],[3.47,.14,.31]]) {
      layer(at, length * tail, hz * ratio, hz * ratio * .997, volume * gain, .004, 2);
    }
  }
  function hit(at, power, length) {
    air(at, .065, 4200, 820, power * .82, .001, 2);
    air(at, length, 640, 100, power * 1.2, .009, 2);
    layer(at, .055, 245, 83, power * .55, .002, 2);
    layer(at + .012, length, 102, 36, power, .008, 2);
  }
  function shards(at, power) {
    for (let i = 0; i < 11; i++) {
      const t = at + i * i * .0025;
      const hz = 1560 + (i * 1297 % 3100);
      air(t, .075, 4400, 2700, power * .3, .001, 3);
      layer(t, .26, hz, hz * .91, power * .22, .001, 3);
    }
  }
  switch (name) {
    case "draw":
    case "flip":
    case "set": {
      const flip = name === "flip";
      air(0, .043, 3050, 5100, .43, .001, 2);
      air(.012, flip ? .145 : .105, flip ? 4600 : 1700, flip ? 1050 : 5100, .64, .037, 1.1);
      air(.082, .052, 4500, 1800, .52, .002, 2);
      layer(.083, .039, 810, 315, .14, .001, 3);
      if (name === "set") hit(.092, .65, .22);
      break;
    }
    case "spell":
    case "trap":
    case "reveal": {
      const trap = name === "trap", reveal = name === "reveal";
      const hz = trap ? 685 : reveal ? 1320 : 1046;
      air(0, .22, 520, 3900, .63, .066, 1.5);
      layer(.012, .128, trap ? 1680 : 335, hz, .29, .042, .7);
      ring(.098, hz, .34, .58);
      ring(.14, hz * (trap ? .71 : 1.5), .16, .49);
      if (trap) hit(.09, .5, .35);
      break;
    }
    case "chain":
      for (const t of [0, .079]) {
        air(t, .098, 4700, 1200, .85, .001, 2);
        ring(t, t ? 1820 : 988, .28, t ? .54 : .18);
        ring(t, t ? 2430 : 1540, .18, .29);
      }
      hit(.076, .42, .18);
      break;
    case "phase":
    case "battle":
      air(0, .34, 230, 2400, 1.45, .102, 1.5);
      air(.103, .27, 3700, 370, .58, .012, 2);
      if (name === "battle") {
        hit(.13, .78, .41);
        ring(.132, 735, .22, .46);
      }
      break;
    case "summon":
    case "special":
    case "boss":
    case "ritual": {
      const ritual = name === "ritual", big = ritual || name === "boss";
      const t = ritual ? .394 : big ? .215 : .113;
      air(0, t + .13, 230, 3100, 1.65, t * .82, .9);
      if (name !== "summon") {
        layer(0, t, 102, 560, .31, t * .6, .65);
        ring(t, big ? 518 : 880, .27, .72);
        shards(t, .32);
      }
      if (ritual) {
        for (let i = 0; i < 5; i++) ring(.058 * i, 590 + i * 193, .14, .61);
        air(t, 1.18, 2500, 160, .42, .08, 2);
        ring(t + .048, 262, .25, 1.15);
      }
      hit(t, big ? 1.16 : .83, big ? .81 : .43);
      break;
    }
    case "break":
      hit(0, .76, .36);
      shards(.009, .81);
      break;
    case "directRush":
      air(0, .29, 190, 3150, 1.5, .17, .8);
      air(.09, .19, 670, 4600, .53, .091, 1.2);
      layer(.02, .23, 74, 228, .22, .12, .85);
      break;
    case "direct":
    case "directHeavy": {
      const heavy = name === "directHeavy";
      // A sharp crack followed by a low pressure wave and a short ringing tail.
      hit(0, 1.23, heavy ? .84 : .56);
      air(.008, .19, 4100, 310, 1.1, .007, 1.8);
      layer(.008, .12, 610, 68, .49, .002, 2);
      air(.052, heavy ? .92 : .6, 960, 145, .94, .043, 2);
      layer(.069, heavy ? .74 : .48, 83, 42, .63, .024, 2);
      ring(.038, heavy ? 1675 : 2080, .087, heavy ? .91 : .59);
      if (heavy) {
        shards(.068, .38);
        hit(.148, .65, .65);
      }
      break;
    }
    case "impact":
    case "heavy":
    case "finish": {
      const large = name !== "impact", final = name === "finish";
      hit(0, 1.13, large ? .62 : .37);
      air(.016, .31, 3200, 220, .93, .02, 2);
      if (large) shards(.028, .55);
      if (final) {
        hit(.165, 1.22, 1.15);
        air(.17, 1.24, 1200, 130, .96, .045, 2);
        ring(.17, 392, .24, 1.23);
      }
      break;
    }
    default: throw new Error("Unknown duel cue " + name);
  }
  // Short reflections and soft saturation, with spare headroom for overlapping events.
  const tail = end > RATE * .3 ? 2 : 0;
  const out = mix.subarray(0, end + tail * 2200);
  for (let i = 0; i < out.length; i++) {
    if (tail && i >= 2200) out[i] += .14 * out[i - 2200] + .07 * out[i - 1223];
    out[i] = .58 * Math.tanh(out[i] * 1.65) * Math.min(1, (out.length - i - 1) / 512);
  }
  return out;
}


// Keep the first hit at its original pitch. Stagger the room reflections
// between channels and roll off the highs at each repeat.
export function finalBlowRoom(input, rate, channel, seconds) {
  const out = new Float32Array(Math.round(rate * seconds));
  out.set(input.subarray(0, out.length));
  for (const [lag, level, feedback] of [[.087, .39, .57], [.149, .32, .63], [.231, .24, .68]]) {
    const delay = Math.round((lag + channel * .011) * rate);
    const line = new Float32Array(delay);
    const filter = 1 - Math.exp(-2 * Math.PI * 2600 / rate);
    let low = 0;
    for (let i = delay; i < out.length; i++) {
      const index = i % delay;
      const sample = (input[i - delay] || 0) + feedback * line[index];
      low += filter * (sample - low);
      line[index] = low;
      out[i] += level * low;
    }
  }
  const fade = Math.min(out.length, Math.round(rate * .18));
  for (let i = 0; i < fade; i++) {
    out[out.length - 1 - i] *= .5 - .5 * Math.cos(Math.PI * i / fade);
  }
  return out;
}
