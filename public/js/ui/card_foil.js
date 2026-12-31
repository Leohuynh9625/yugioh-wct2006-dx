/**
 * Shared WebGL1 3D Card Foil Engine, Skin Resolver & Boss-Weighted Deck Skin Randomizer.
 */

import { artFullUrl } from "./card_render.js";

export const RARITIES = [
  { id: 0, short: "C", name: "Common", label: "COMMON", desc: "Common (Matte card surface, gentle light sheen)" },
  { id: 1, short: "R", name: "Rare", label: "RARE", desc: "Rare (Silver foil card name)" },
  { id: 2, short: "SR", name: "Super Rare", label: "SUPER", desc: "Super Rare (Rainbow holo + glitter artwork)" },
  { id: 3, short: "UR", name: "Ultra Rare", label: "ULTRA", desc: "Ultra Rare (Gold foil name + rainbow holo & glitter artwork)" },
  { id: 4, short: "ScR", name: "Secret Rare", label: "SECRET", desc: "Secret Rare (Silver-rainbow name + 1-way diagonal /// sparkle in artwork)" },
  { id: 5, short: "PScR", name: "Prismatic", label: "PRISMATIC", desc: "Prismatic Secret Rare (Silver-rainbow name + fine ++ grid in artwork)" },
  { id: 6, short: "SL", name: "Starlight", label: "STARLIGHT", desc: "Starlight Rare (Full-card fine ++ foil & border, matte text box)" },
  { id: 7, short: "GR", name: "Ghost Rare", label: "GHOST", desc: "Ghost Rare (Ethereal 3D silver hologram artwork)" },
];

export function defaultRarityIndex(card) {
  const r = (card?.rarity || "").toLowerCase();
  if (r.includes("ultra")) return 3;
  if (r.includes("super")) return 2;
  if (r.includes("rare")) return 1;
  return 0;
}

export function resolveCardSkin(card, { profile, deck, side = 0 } = {}) {
  if (!card) return 0;

  if (side === 1) {
    if ((card.rarity || "").toLowerCase().includes("ultra")) {
      const ft = (card.frameType || "").toLowerCase();
      if (card.isExtra || ["fusion", "synchro", "xyz", "link"].includes(ft) || (card.atk ?? 0) >= 2500) {
        return 6; // Starlight Rare for CPU boss Ultra Rares
      }
      return 4; // Secret Rare for other CPU Ultra Rares
    }
    return defaultRarityIndex(card);
  }

  if (deck?.deckSkin !== null && deck?.deckSkin !== undefined) {
    return Number(deck.deckSkin);
  }
  if (deck?.deckCardSkins && deck.deckCardSkins[card.id] !== undefined) {
    return Number(deck.deckCardSkins[card.id]);
  }
  if (profile?.cardSkins && profile.cardSkins[card.id] !== undefined) {
    return Number(profile.cardSkins[card.id]);
  }
  return defaultRarityIndex(card);
}

function pickWeighted(entries) {
  let total = 0;
  for (const [, w] of entries) total += w;
  let roll = Math.random() * total;
  for (const [val, w] of entries) {
    roll -= w;
    if (roll <= 0) return val;
  }
  return entries[0][0];
}

export function randomizeDeckSkins(deck, byId) {
  const uniqueIds = new Set([...(deck?.mainIds || []), ...(deck?.fusionIds || [])]);
  const out = {};

  for (const id of uniqueIds) {
    const card = byId?.get(id);
    if (!card) continue;

    if (deck?.coverCardId && id === deck.coverCardId) {
      out[id] = pickWeighted([[6, 45], [7, 30], [4, 25]]);
      continue;
    }

    const ft = (card.frameType || "").toLowerCase();
    const rar = (card.rarity || "").toLowerCase();
    const isBoss =
      Boolean(card.isExtra) ||
      ["fusion", "synchro", "xyz", "link"].includes(ft) ||
      (card.level ?? 0) >= 7 ||
      (card.atk ?? 0) >= 2500 ||
      rar.includes("ultra");

    if (isBoss) {
      out[id] = pickWeighted([[6, 28], [4, 28], [5, 20], [7, 14], [3, 10]]);
    } else if ((card.level ?? 0) >= 5 || rar.includes("super")) {
      out[id] = pickWeighted([[4, 25], [5, 25], [3, 30], [2, 20]]);
    } else {
      out[id] = pickWeighted([[3, 15], [2, 30], [1, 35], [0, 20]]);
    }
  }

  return out;
}

export function createCardFoilViewer(canvas, { onLoadState, mode = "showcase" } = {}) {
  const gl = canvas.getContext("webgl", { alpha: true, antialias: true, premultipliedAlpha: false });
  if (!gl) return null;

  const isInspector = mode === "inspector";

  const vsSource = `
    precision highp float;
    attribute vec2 aPos;
    attribute vec2 aUv;
    uniform vec2 uRot;       // x = pitch (rotX), y = yaw (rotY)
    uniform vec2 uAspect;    // (cardW/viewW, cardH/viewH)
    uniform float uDepthOffset;
    uniform float uPass;     // 0.0 = shadow, 1.0 = slab edge, 2.0 = card front
    varying vec2 vUv;

    void main() {
      float cardH = 1.0;
      float cardW = 813.0 / 1185.0;
      vec3 p = vec3(aPos.x * cardW, aPos.y * cardH, uDepthOffset);

      vUv = aUv;
      if (uPass < 0.5) {
        // Extend the shadow mesh beyond the entire fade, keeping its UV footprint fixed.
        vec2 spread = ${isInspector ? "vec2(1.0)" : "vec2(1.22, 1.15)"};
        p.xy *= 1.03 * spread;
        vUv = (aUv - 0.5) * spread + 0.5;
      }

      float cy = cos(uRot.y);
      float sy = sin(uRot.y);
      p = vec3(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy);

      float cx = cos(uRot.x);
      float sx = sin(uRot.x);
      p = vec3(p.x, p.y * cx - p.z * sx, p.y * sx + p.z * cx);

      if (uPass < 0.5) {
        p.x -= uRot.y * 0.08;
        p.y += uRot.x * 0.08 - 0.03;
        p.z -= 0.06;
      }

      float camDist = 4.6;
      float zPersp = max(0.8, camDist - p.z);
      vec2 clipXY = vec2(p.x * camDist * uAspect.x, p.y * camDist * uAspect.y);

      gl_Position = vec4(clipXY, -p.z * 0.25, zPersp);
    }
  `;

  const fsSource = `
    precision highp float;
    uniform sampler2D uTex;
    uniform int uRarity;
    uniform vec2 uRot;
    uniform float uTime;
    uniform float uPass;          // 0.0 = shadow, 1.0 = slab edge, 2.0 = card front
    uniform float uEdgeLayer;
    uniform float uIsPendulum;
    uniform float uIsLink;
    uniform float uLightTitleText;
    uniform vec3 uKey;
    uniform vec3 uFill;
    uniform vec2 uLighting; // strength, diffraction
    uniform vec2 uCardPx;
    varying vec2 vUv;

    float hash21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    vec3 rainbow(float t) {
      return 0.5 + 0.5 * cos(6.28318 * (t + vec3(0.0, 0.33, 0.67)));
    }

    vec3 addSoftFoil(vec3 baseCol, vec3 foilAdd) {
      return baseCol + foilAdd * (1.0 - baseCol * 0.72);
    }

    float rectMask(vec2 uv, vec2 mn, vec2 mx, float feather) {
      vec2 bl = smoothstep(mn - feather, mn + feather, uv);
      vec2 tr = smoothstep(1.0 - mx - feather, 1.0 - mx + feather, 1.0 - uv);
      return bl.x * bl.y * tr.x * tr.y;
    }

    float roundedCardAlpha(vec2 uv, float radius) {
      vec2 aspect = vec2(813.0 / 1185.0, 1.0);
      vec2 p = (uv - 0.5) * aspect;
      vec2 b = 0.5 * aspect - vec2(radius);
      vec2 q = abs(p) - b;
      float dist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
      float aa = max(0.0012, 1.35 / max(1.0, uCardPx.y));
      return 1.0 - smoothstep(-aa, aa, dist);
    }

    float sparkleLayer(vec2 uv, float scale, vec2 viewVec, float thresh) {
      vec2 gv = uv * vec2(scale * 0.686, scale);
      vec2 id = floor(gv);
      vec2 f = fract(gv) - 0.5;
      float h = hash21(id);
      float h2 = hash21(id + 19.37);
      if (h < thresh) return 0.0;
      vec2 offset = (vec2(h, h2) - 0.5) * 0.55;
      float d = length(f - offset);
      float star = smoothstep(0.24, 0.02, d);
      float ang = dot(viewVec, vec2(cos(h * 6.2831), sin(h2 * 6.2831))) * 5.5 + h * 12.0;
      float twinkle = pow(max(0.0, 0.55 + 0.45 * sin(ang)), 3.0);
      return star * twinkle;
    }

    void main() {
      if (uPass < 0.5) {
        vec2 aspect = vec2(813.0 / 1185.0, 1.0);
        vec2 p = (vUv - 0.5) * aspect;
        vec2 b = 0.5 * aspect - vec2(0.03);
        vec2 q = abs(p) - b;
        float dist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.03;
        float shadowAlpha = (1.0 - smoothstep(-0.02, 0.055, dist)) * 0.62;
        if (shadowAlpha < 0.005) discard;
        gl_FragColor = vec4(0.0, 0.0, 0.0, shadowAlpha);
        return;
      }

      float cardAlpha = roundedCardAlpha(vUv, 0.020);
      if (cardAlpha < 0.01) discard;

      if (uPass < 1.5) {
        vec2 edgeDir = normalize((vUv - 0.5) + 0.0001);
        vec2 lightNorm = normalize(vec2(0.45, 0.65) + vec2(uRot.y, -uRot.x) * 1.4);
        float catchLight = 0.35 + 0.65 * clamp(dot(edgeDir, lightNorm) * 0.5 + 0.5, 0.0, 1.0);
        vec3 coreDark = vec3(0.09, 0.08, 0.06);
        vec3 coreLit = (uRarity == 3) ? vec3(0.55, 0.44, 0.18) : (uRarity == 6 ? vec3(0.58, 0.66, 0.78) : vec3(0.32, 0.33, 0.36));
        vec3 edgeCol = mix(coreDark, coreLit, catchLight * (0.45 + 0.55 * uEdgeLayer));
        gl_FragColor = vec4(edgeCol, cardAlpha);
        return;
      }

      vec2 viewVec = vec2(uRot.y, -uRot.x) * 2.2;

      vec2 baseArtMin = mix(vec2(0.118, 0.181), vec2(0.1195, 0.1832), uIsLink);
      vec2 baseArtMax = mix(vec2(0.882, 0.706), vec2(0.8805, 0.7038), uIsLink);
      vec2 artMin = mix(baseArtMin, vec2(0.064, 0.179), uIsPendulum);
      vec2 artMax = mix(baseArtMax, vec2(0.934, 0.621), uIsPendulum);
      vec2 bezelMin = mix(vec2(0.104, 0.172), vec2(0.054, 0.171), uIsPendulum);
      vec2 bezelMax = mix(vec2(0.896, 0.715), vec2(0.944, 0.628), uIsPendulum);

      vec2 linkP = abs((vUv - vec2(0.5, 0.4435)) * vec2(813.0, 1185.0));
      float linkCut = mix(1.0, smoothstep(602.0, 599.0, linkP.x + linkP.y), uIsLink);

      vec2 sampleUv = vUv;
      float artRect = rectMask(vUv, artMin, artMax, 0.0018);
      float artMaskRaw = artRect * linkCut;
      if (uRarity == 7) {
        sampleUv -= viewVec * 0.008 * artMaskRaw;
      }

      vec4 tex = texture2D(uTex, clamp(sampleUv, 0.0, 1.0));
      vec3 col = tex.rgb;
      float luma = dot(col, vec3(0.299, 0.587, 0.114));

      float artMask = artRect * linkCut;
      float artOuter = rectMask(vUv, bezelMin, bezelMax, 0.0018);
      float artBezel = clamp(artOuter - artRect, 0.0, 1.0) * linkCut;

      vec2 textMin = mix(vec2(0.072, 0.744), vec2(0.072, 0.630), uIsPendulum);
      vec2 textMax = vec2(0.928, 0.934);
      float textBoxMask = rectMask(vUv, textMin, textMax, 0.003);

      float titleBox = rectMask(vUv, vec2(0.068, 0.052), vec2(0.830, 0.105), 0.0018);
      float darkInk = smoothstep(0.45, 0.12, luma);
      float lightInk = smoothstep(0.55, 0.88, luma);
      float titleInk = mix(darkInk, lightInk, uLightTitleText);
      float titleMask = titleBox * titleInk;

      float starBox = rectMask(vUv, vec2(0.08, 0.118), vec2(0.90, 0.163), 0.0018);
      float starWarm = smoothstep(0.12, 0.35, col.r - col.b * 0.7);
      float starMask = starBox * starWarm * (1.0 - uIsLink);

      float attrDist = length((vUv - vec2(0.880, 0.078)) * vec2(813.0 / 1185.0, 1.0));
      float attrMask = 1.0 - smoothstep(0.036, 0.044, attrDist);

      vec2 lightDir = normalize(vec2(0.65, 0.75) + viewVec * 0.9);
      float sweepCoord = dot(vUv - 0.5, lightDir) + dot(viewVec, vec2(0.38, -0.24));
      float glossBand = exp(-pow((sweepCoord - 0.05) * 4.2, 2.0));
      float specBand = exp(-pow((sweepCoord + 0.08) * 7.5, 2.0));

      float g1 = sparkleLayer(vUv, 95.0, viewVec, 0.80);
      float g2 = sparkleLayer(vUv + 0.37, 155.0, viewVec * 1.3, 0.84);
      float glitter = g1 * 0.85 + g2 * 0.95;

      float holoPhase = vUv.x * 1.35 + vUv.y * 0.85 + viewVec.x * 0.95 + viewVec.y * 0.75;
      vec3 holoCol = rainbow(holoPhase);
      vec3 holoCol2 = rainbow(holoPhase * 1.6 - 0.25 + uTime * 0.03);

      vec2 safeFreq = min(vec2(140.0, 204.0), max(vec2(48.0, 70.0), uCardPx * 0.22)) * 6.28318;

      float tiltShade = 1.0 + dot(viewVec, vUv - 0.5) * 0.14;
      col *= tiltShade;
      col += vec3(0.05, 0.05, 0.06) * glossBand;

      if (uRarity == 1) {
        float foilSweep = 0.45 + 0.55 * exp(-pow((vUv.x - 0.5 - viewVec.x * 0.45) * 3.0, 2.0));
        vec3 silver = mix(vec3(0.58, 0.64, 0.72), vec3(0.98, 0.99, 1.0), foilSweep);
        col = mix(col, silver, titleMask * 0.92);
      } else if (uRarity == 2) {
        float holoMask = artMask * (0.35 + 0.65 * smoothstep(0.10, 0.95, luma));
        col = addSoftFoil(col, holoCol * holoMask * (0.14 + 0.26 * glossBand));
        col = addSoftFoil(col, mix(vec3(1.0), holoCol2, 0.75) * glitter * artMask * 0.52);
        col = addSoftFoil(col, holoCol * (starMask * 0.20 + attrMask * 0.18) * (0.35 + 0.55 * specBand));
      } else if (uRarity == 3) {
        float foilSweep = exp(-pow((vUv.x - 0.5 - viewVec.x * 0.55) * 3.2, 2.0));
        vec3 goldBase = vec3(0.84, 0.64, 0.18);
        vec3 goldHi = vec3(1.0, 0.93, 0.58);
        vec3 gold = mix(goldBase, goldHi, 0.35 + 0.65 * foilSweep);
        col = mix(col, gold, titleMask * 0.95);

        float artHoloStrength = artMask * (0.40 + 0.60 * smoothstep(0.08, 0.92, luma));
        col = addSoftFoil(col, holoCol * artHoloStrength * (0.18 + 0.30 * glossBand));
        col = addSoftFoil(col, mix(vec3(1.0), holoCol2, 0.65) * glitter * artMask * 0.72);
        col = addSoftFoil(col, vec3(1.0, 0.92, 0.65) * artBezel * (0.14 + 0.45 * specBand));
        col = addSoftFoil(col, mix(vec3(1.0, 0.85, 0.35), holoCol, 0.4) * (starMask * 0.30 + attrMask * 0.25) * (0.30 + 0.55 * specBand));
      } else if (uRarity == 4) {
        float foilSweep = 0.4 + 0.6 * exp(-pow((vUv.x - 0.5 - viewVec.x * 0.5) * 3.2, 2.0));
        vec3 prismSilver = mix(vec3(0.72, 0.78, 0.86), holoCol * 0.55 + 0.55, foilSweep);
        col = mix(col, prismSilver, titleMask * 0.94);

        float diagTrack = pow(0.5 + 0.5 * sin((vUv.x * safeFreq.x + vUv.y * safeFreq.y) * 0.65 + viewVec.x * 4.5), 6.0);
        float diagBead = 0.35 + 0.65 * pow(0.5 + 0.5 * sin((vUv.x * safeFreq.x - vUv.y * safeFreq.y) * 0.52 - viewVec.y * 3.0), 2.5);
        float secSlash = diagTrack * diagBead;
        float secSheen = 0.05 + 0.26 * glossBand + 0.34 * specBand;
        vec3 secAdd = holoCol * (0.08 + 0.14 * glossBand)
          + mix(vec3(1.0), holoCol2, 0.75) * secSlash * (secSheen + 0.30 * glitter)
          + mix(vec3(1.0), holoCol, 0.65) * glitter * 0.34;
        col = addSoftFoil(col, secAdd * artMask);
        col = addSoftFoil(col, holoCol * (starMask * 0.24 + attrMask * 0.20) * (0.30 + 0.55 * specBand));
      } else if (uRarity == 5) {
        float foilSweep = 0.42 + 0.58 * exp(-pow((vUv.x - 0.5 - viewVec.x * 0.5) * 3.2, 2.0));
        vec3 prismSilver = mix(vec3(0.74, 0.80, 0.88), holoCol * 0.55 + 0.55, foilSweep);
        col = mix(col, prismSilver, titleMask * 0.94);

        float gridH = pow(0.5 + 0.5 * sin(vUv.y * safeFreq.y + viewVec.y * 4.5), 6.0);
        float gridV = pow(0.5 + 0.5 * sin(vUv.x * safeFreq.x + viewVec.x * 4.5), 6.0);
        float pGrid = max(gridH, gridV) * (0.65 + 0.35 * sin(vUv.x * 18.0 + vUv.y * 14.0 + viewVec.x * 3.0));
        float pSheen = 0.04 + 0.22 * glossBand + 0.32 * specBand;
        vec3 pAdd = holoCol * (0.08 + 0.14 * glossBand)
          + mix(vec3(1.0), holoCol2, 0.78) * pGrid * (pSheen + 0.28 * glitter)
          + mix(vec3(1.0), holoCol2, 0.65) * glitter * 0.38;
        col = addSoftFoil(col, pAdd * artMask);
        col = addSoftFoil(col, holoCol * (starMask * 0.24 + attrMask * 0.20) * (0.30 + 0.55 * specBand));
      } else if (uRarity == 6) {
        float foilSweep = 0.45 + 0.55 * exp(-pow((vUv.x - 0.5 - viewVec.x * 0.5) * 3.0, 2.0));
        vec3 slTitle = mix(vec3(0.76, 0.82, 0.90), holoCol * 0.55 + 0.58, foilSweep);
        col = mix(col, slTitle, titleMask * 0.95);

        float gridH = pow(0.5 + 0.5 * sin(vUv.y * safeFreq.y + viewVec.y * 4.5), 6.0);
        float gridV = pow(0.5 + 0.5 * sin(vUv.x * safeFreq.x + viewVec.x * 4.5), 6.0);
        float slGrid = max(gridH, gridV) * (0.62 + 0.38 * cos(vUv.x * 16.0 - vUv.y * 16.0 + viewVec.y * 3.0));
        float nonText = 1.0 - textBoxMask;
        float starlightMask = nonText * (0.42 + 0.58 * artMask);
        float slSheen = 0.03 + 0.20 * glossBand + 0.28 * specBand;
        vec3 slAdd = holoCol * (0.07 + 0.13 * glossBand)
          + mix(vec3(1.0), holoCol2, 0.78) * slGrid * (slSheen + 0.26 * glitter)
          + mix(vec3(1.0), holoCol2, 0.65) * glitter * 0.46;
        col = addSoftFoil(col, slAdd * starlightMask);
      } else if (uRarity == 7) {
        float foilSweep = 0.45 + 0.55 * exp(-pow((vUv.x - 0.5 - viewVec.x * 0.45) * 3.0, 2.0));
        vec3 silver = mix(vec3(0.68, 0.74, 0.82), vec3(1.0), foilSweep);
        col = mix(col, silver, titleMask * 0.95);

        float edgeDetail = clamp(abs(luma - dot(texture2D(uTex, clamp(sampleUv + vec2(0.0025, 0.0), 0.0, 1.0)).rgb, vec3(0.3, 0.59, 0.11))) * 6.5, 0.0, 1.0);
        vec3 ghostBase = mix(vec3(0.76, 0.82, 0.88), vec3(0.95, 0.98, 1.0), pow(luma, 0.75));
        vec3 ghostHolo = mix(ghostBase, holoCol * 0.6 + 0.55, 0.28 + 0.42 * glossBand);
        ghostHolo += vec3(0.85, 0.95, 1.0) * edgeDetail * (0.35 + 0.55 * specBand);
        col = mix(col, ghostHolo, artMask * 0.90);
        col += vec3(0.9, 0.96, 1.0) * artBezel * 0.35 * specBand;
      }

      // Two broad softboxes and a grazing reflection, locked to the card's tilt.
      if (uLighting.x > 0.0) {
        vec2 p = (vUv - 0.5) * vec2(0.686, 1.0);
        vec2 normalShift = viewVec * vec2(0.52, 0.40);
        vec2 a = p + vec2(0.32, 0.39) - normalShift;
        vec2 b = p - vec2(0.33, 0.27) - normalShift;
        float key = exp(-6.0 * dot(a,a));
        float fill = exp(-8.0 * dot(b,b));
        vec2 edge = min(vUv, 1.0 - vUv) * uCardPx;
        float lip = 1.0 - smoothstep(0.0, 2.4, min(edge.x, edge.y));
        vec3 reflection = (key * uKey + fill * uFill) * (0.16 + lip * 0.78);
        if (uRarity >= 2) {
          float d = dot(p - normalShift, vec2(0.91, 0.42)) + 0.07;
          float soft = exp(-38.0 * d*d);
          float line = exp(-580.0 * d*d);
          vec3 spectrum = rainbow(2.3*d + 0.35*viewVec.y + 0.24);
          vec3 sheen = mix(uKey, spectrum, uLighting.y);
          float film = (0.08 + 0.15*uLighting.y)*soft + 0.11*line;
          reflection += sheen * (film + glitter*soft*0.36) * artMask * (0.35 + 0.65*luma);
          reflection += sheen * (0.42*line + 0.21*soft) * artBezel;
        }
        float surface = (1.0 - textBoxMask) * (1.0 - titleMask);
        col += (1.0 - clamp(col, 0.0, 1.0)) * reflection * surface * uLighting.x;
      }

      float outerRim = 1.0 - roundedCardAlpha(vUv, 0.025);
      float tiltMag = clamp(length(uRot) * 2.0, 0.0, 1.0);
      col += vec3(0.75, 0.72, 0.64) * outerRim * (0.14 + 0.28 * tiltMag);

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), cardAlpha);
    }
  `;

  function compileShader(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error("CardFoil WebGL shader error:", gl.getShaderInfoLog(sh));
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  const vs = compileShader(gl.VERTEX_SHADER, vsSource);
  const fs = compileShader(gl.FRAGMENT_SHADER, fsSource);
  if (!vs || !fs) return null;

  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.error("CardFoil WebGL link error:", gl.getProgramInfoLog(prog));
    return null;
  }
  gl.useProgram(prog);

  const verts = new Float32Array([
    -1, -1, 0, 1,
     1, -1, 1, 1,
    -1,  1, 0, 0,
     1,  1, 1, 0,
  ]);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);

  const aPos = gl.getAttribLocation(prog, "aPos");
  const aUv = gl.getAttribLocation(prog, "aUv");
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(aUv);
  gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 16, 8);

  const uTex = gl.getUniformLocation(prog, "uTex");
  const uRarity = gl.getUniformLocation(prog, "uRarity");
  const uRot = gl.getUniformLocation(prog, "uRot");
  const uAspect = gl.getUniformLocation(prog, "uAspect");
  const uTime = gl.getUniformLocation(prog, "uTime");
  const uDepthOffset = gl.getUniformLocation(prog, "uDepthOffset");
  const uPass = gl.getUniformLocation(prog, "uPass");
  const uEdgeLayer = gl.getUniformLocation(prog, "uEdgeLayer");
  const uIsPendulum = gl.getUniformLocation(prog, "uIsPendulum");
  const uIsLink = gl.getUniformLocation(prog, "uIsLink");
  const uKey = gl.getUniformLocation(prog, "uKey");
  const uFill = gl.getUniformLocation(prog, "uFill");
  const uLighting = gl.getUniformLocation(prog, "uLighting");
  const uLightTitleText = gl.getUniformLocation(prog, "uLightTitleText");
  const uCardPx = gl.getUniformLocation(prog, "uCardPx");

  const tex = gl.createTexture();
  const anisoExt =
    gl.getExtension("EXT_texture_filter_anisotropic") ||
    gl.getExtension("MOZ_EXT_texture_filter_anisotropic") ||
    gl.getExtension("WEBKIT_EXT_texture_filter_anisotropic");
  const maxAniso = anisoExt
    ? Math.min(8, gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 1)
    : 0;
  const mipW = 1024;
  const mipH = isInspector ? 1024 : 2048;
  const mipCanvas = document.createElement("canvas");
  mipCanvas.width = mipW;
  mipCanvas.height = mipH;
  const mipCtx = mipCanvas.getContext("2d");
  if (mipCtx) {
    mipCtx.imageSmoothingEnabled = true;
    mipCtx.imageSmoothingQuality = "high";
  }
  let texReady = false;
  let lastArtKey = null;
  let loadSeq = 0;

  let rarity = 3;
  let autoTilt = true;
  let isHovering = false;
  let isDragging = false;
  let isPendulum = 0.0;
  let isLink = 0.0;
  let lightTitleText = 0.0;
  let dragStart = { x: 0, y: 0, rx: 0, ry: 0 };
  let targetRot = { x: 0, y: 0 };
  let currentRot = { x: 0, y: 0 };
  let rafId = null;
  let active = false;

  const maxYaw = isInspector ? 0.26 : 0.38;
  const maxPitch = isInspector ? 0.17 : 0.24;

  function updatePointerTilt(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const nx = ((clientX - r.left) / r.width) * 2 - 1;
    const ny = ((clientY - r.top) / r.height) * 2 - 1;
    targetRot.y = Math.max(-maxYaw, Math.min(maxYaw, nx * (maxYaw * 0.9)));
    targetRot.x = Math.max(-maxPitch, Math.min(maxPitch, -ny * (maxPitch * 0.9)));
  }

  const onPointerDown = (e) => {
    if (isInspector) return;
    isDragging = true;
    isHovering = true;
    dragStart = { x: e.clientX, y: e.clientY, rx: targetRot.x, ry: targetRot.y };
    canvas.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e) => {
    isHovering = true;
    if (isDragging) {
      const dx = (e.clientX - dragStart.x) / 160;
      const dy = (e.clientY - dragStart.y) / 160;
      targetRot.y = Math.max(-maxYaw, Math.min(maxYaw, dragStart.ry + dx * 0.72));
      targetRot.x = Math.max(-maxPitch, Math.min(maxPitch, dragStart.rx - dy * 0.55));
    } else {
      updatePointerTilt(e.clientX, e.clientY);
    }
  };
  const onPointerUp = () => {
    isDragging = false;
  };
  const onPointerLeave = () => {
    isDragging = false;
    isHovering = false;
    if (!autoTilt) {
      targetRot.x = 0;
      targetRot.y = 0;
    }
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointerleave", onPointerLeave);

  function resizeCanvas() {
    const uiScale = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ui-scale")) || 1;
    const dpr = Math.min(2.5, (window.devicePixelRatio || 1) * uiScale);
    const w = canvas.clientWidth || (isInspector ? 220 : 720);
    const h = canvas.clientHeight || (isInspector ? 320 : 540);
    const rw = Math.round(w * dpr);
    const rh = Math.round(h * dpr);
    if (canvas.width !== rw || canvas.height !== rh) {
      canvas.width = rw;
      canvas.height = rh;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);

  const EDGE_SLICES = [-0.026, -0.022, -0.017, -0.013, -0.008, -0.004];
  const startTime = performance.now();

  function frame(now) {
    if (!active) return;
    resizeCanvas();
    const t = (now - startTime) * 0.001;

    if (autoTilt && !isHovering && !isDragging) {
      if (isInspector) {
        targetRot.y = Math.sin(t * 0.72) * 0.11;
        targetRot.x = 0.03 + Math.sin(t * 0.36) * 0.025;
      } else {
        targetRot.y = Math.sin(t * 0.85) * 0.26;
        targetRot.x = 0.06 + Math.sin(t * 0.425) * 0.05;
      }
    }

    currentRot.x += (targetRot.x - currentRot.x) * 0.16;
    currentRot.y += (targetRot.y - currentRot.y) * 0.16;

    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    if (texReady) {
      const aspectView = canvas.width / Math.max(1, canvas.height);
      const cardScaleY = isInspector ? 0.94 : Math.min(0.84, aspectView * 1.15);
      const cardScaleX = cardScaleY / aspectView;

      gl.useProgram(prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(uTex, 0);
      gl.uniform1i(uRarity, rarity);
      gl.uniform2f(uRot, currentRot.x, currentRot.y);
      gl.uniform2f(uAspect, cardScaleX, cardScaleY);
      gl.uniform1f(uTime, t);
      gl.uniform1f(uIsPendulum, isPendulum);
      gl.uniform1f(uIsLink, isLink);
      gl.uniform1f(uLightTitleText, lightTitleText);
      const cardPxH = canvas.height * cardScaleY;
      const cardPxW = cardPxH * (813 / 1185);
      gl.uniform2f(uCardPx, cardPxW, cardPxH);

      gl.depthMask(false);
      gl.uniform1f(uPass, 0.0);
      gl.uniform1f(uDepthOffset, -0.032);
      gl.uniform1f(uEdgeLayer, 0.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.depthMask(true);
      gl.uniform1f(uPass, 1.0);
      for (let i = 0; i < EDGE_SLICES.length; i++) {
        gl.uniform1f(uDepthOffset, EDGE_SLICES[i]);
        gl.uniform1f(uEdgeLayer, i / (EDGE_SLICES.length - 1));
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }

      gl.uniform1f(uPass, 2.0);
      gl.uniform1f(uDepthOffset, 0.0);
      gl.uniform1f(uEdgeLayer, 1.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    rafId = requestAnimationFrame(frame);
  }

  return {
    start() {
      if (active) return;
      active = true;
      rafId = requestAnimationFrame(frame);
    },
    stop() {
      active = false;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    },
    setRarity(idx) {
      rarity = Math.max(0, Math.min(RARITIES.length - 1, idx | 0));
    },
    setLighting({ key, fill, diffraction }, strength) {
      if (isInspector) return;
      gl.useProgram(prog);
      gl.uniform3fv(uKey, key);
      gl.uniform3fv(uFill, fill);
      gl.uniform2f(uLighting, strength, diffraction);
    },
    setAutoTilt(val) {
      autoTilt = Boolean(val);
      if (!autoTilt && !isHovering && !isDragging) {
        targetRot.x = 0;
        targetRot.y = 0;
      }
    },
    setCard(card, rarityIdx = null) {
      if (rarityIdx !== null && rarityIdx !== undefined) {
        this.setRarity(rarityIdx);
      }
      const ft = (card?.frameType || "").toLowerCase();
      isPendulum = card?.isPendulum || ft.includes("pendulum") ? 1.0 : 0.0;
      isLink = ft === "link" ? 1.0 : 0.0;
      lightTitleText = ["xyz", "link", "spell", "trap"].includes(ft) ? 1.0 : 0.0;

      const artKey = card?.artId ?? card?.id ?? 0;
      // Returning to the displayed card also cancels pending loads for skipped cards.
      const seq = ++loadSeq;
      if (lastArtKey === artKey && texReady) {
        onLoadState?.("ready");
        return;
      }

      onLoadState?.("loading");

      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        if (seq !== loadSeq) return;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        if (mipCtx) {
          mipCtx.clearRect(0, 0, mipW, mipH);
          mipCtx.drawImage(img, 0, 0, mipW, mipH);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mipCanvas);
          gl.generateMipmap(gl.TEXTURE_2D);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
          if (anisoExt && maxAniso > 1) {
            gl.texParameterf(gl.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, maxAniso);
          }
        } else {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        }
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        lastArtKey = artKey;
        texReady = true;
        onLoadState?.("ready");
      };
      img.onerror = () => {
        if (seq !== loadSeq) return;
        onLoadState?.("error");
      };
      img.src = artFullUrl(card);
    },
    destroy() {
      this.stop();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      gl.deleteTexture(tex);
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    },
  };
}

export function createInspectorFoilHost() {
  const canvas = document.createElement("canvas");
  canvas.className = "insp-foil-canvas";
  let viewer = null;
  let failed = false;

  return {
    mount(slotEl, card, rarityIdx = 0) {
      if (!slotEl || !card || failed) return false;
      if (!viewer) {
        viewer = createCardFoilViewer(canvas, { mode: "inspector" });
        if (!viewer) {
          failed = true;
          return false;
        }
      }
      const fallbackImg = slotEl.querySelector("img");
      if (fallbackImg) fallbackImg.classList.add("insp-fallback-hidden");
      if (canvas.parentElement !== slotEl) {
        slotEl.appendChild(canvas);
      }
      viewer.start();
      viewer.setCard(card, rarityIdx);
      return true;
    },
    hide() {
      viewer?.stop();
    },
    destroy() {
      viewer?.destroy();
      viewer = null;
      canvas.remove();
    },
  };
}
