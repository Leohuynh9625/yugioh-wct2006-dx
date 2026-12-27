// Duel-local texture lookup. Tokens keep their OCG code even when multiple
// variants have the same name. Normal cards still go through the usual API.
const textures = new Map();
let generation = 0;
let fallback;
// Attribute medallions from the game's local full-card scans, keyed by OCG bit.
const icons = { 1: 73915052, 2: 13429800, 4: 45231178, 8: 88819587,
  16: 89631139, 32: 15303296, 64: 10000000 };

export function cardArtUrl(id, kind = "full") {
  const key = Number(id);
  if (!textures.has(key)) fallback?.(key);
  return textures.get(key)?.[kind] || `/api/art/${kind}/${id}`;
}

function scan(id) {
  return new Promise(resolve => {
    const image = new Image();
    // The portable server also returns HTTP 200 for its 420x612 placeholder.
    image.onload = () => resolve(image.naturalWidth === 420 && image.naturalHeight === 612 ? null : image);
    image.onerror = () => resolve(null);
    image.src = `/api/art/full/${id}`;
  });
}

function canvas(w, h) {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  return el.getContext("2d");
}

function portrait(image, pendulum = false) {
  const ctx = canvas(620, 620);
  const side = image.naturalWidth * (pendulum ? 0.66 : 0.762);
  ctx.drawImage(image, (image.naturalWidth - side) / 2, image.naturalHeight * 0.183,
    side, side, 0, 0, 620, 620);
  return ctx.canvas;
}

// Keep the stable deck matching keys, but never display the invented stand-ins.
// Unity's full scan contains four of the original duelists (813 x 1185).
export const unityFaces = {
  "duelist-fairy-ace": [466,453,158],
  "duelist-gear-pilot": [343,441,130],
  "duelist-dice-count": [251,449,100],
  "duelist-dusk-swordsman": [129,353,182],
};
let unityImage;
const faces = new Map();
export const usesCardPortrait = id => id?.startsWith("duelist-") === true;

export async function showCardPortrait(img, boss, resolve) {
  if (!img || !usesCardPortrait(boss?.avatarId)) return;
  const key = boss.avatarId;
  const rect = unityFaces[key];
  if (rect) {
    if (!faces.has(key)) {
      const image = await (unityImage ??= scan(14731897));
      if (image) {
        const [x,y,size] = rect;
        const ctx = canvas(320,320);
        const k = image.naturalWidth/813;
        ctx.drawImage(image,x*k,y*k,size*k,size*k,0,0,320,320);
        faces.set(key,ctx.canvas.toDataURL());
      }
    }
    if (faces.has(key)) {
      img.src = faces.get(key);
      return;
    }
  }
  const card = resolve(boss.avatarCardName);
  if (!card) return;
  const alternate = boss.alternateArtName && resolve(boss.alternateArtName);
  recoverBossPortrait(img,card,alternate);
  img.src = cardArtUrl(card.artId ?? card.id,"crop");
}

// The portable edition may have a full card scan but no separate portrait.
export function recoverBossPortrait(img, card, alternate) {
  if (!img || !card) return;
  const tryScan = async () => {
    img.onload = img.onerror = null;
    img.src = "/assets/card_back.png";
    const source = alternate || card;
    const full = await scan(source.artId ?? source.id);
    if (full && img.isConnected) {
      img.src = portrait(full, source.isPendulum).toDataURL("image/jpeg", 0.92);
    }
  };
  img.onerror = tryScan;
  img.onload = () => {
    // server.py uses a 400×400 SVG for unavailable cropped artwork.
    if (img.naturalWidth === 400 && img.naturalHeight === 400) tryScan();
  };
}

// Offline fallback: render one full-size texture using the local Token frame
// and the summoning card's illustration. Never bake live field buffs into it.
function renderToken(frame, art, card, data, icon) {
  const c = canvas(813, 1185);
  c.drawImage(frame, 0, 0, 813, 1185);
  c.drawImage(art, 97, 216, 620, 620);
  const panel = (x, y, w, h, colors) => {
    const g = c.createLinearGradient(x, y, x + w, y + h);
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
    c.fillStyle = g;
    c.fillRect(x, y, w, h);
  };
  panel(52, 54, 706, 72, ["#ada9a8", "#e4e3e0", "#a6a3a4"]);
  c.fillStyle = "#100f0e";
  c.font = 'small-caps bold 65px "Times New Roman", serif';
  c.fillText(card.name, 61, 110, 601);
  if (icon) {
    c.save();
    c.beginPath();
    c.arc(716, 90, 37, 0, Math.PI * 2);
    c.clip();
    c.drawImage(icon, 0, 0, 813, 1185);
    c.restore();
  }
  // The supplied Sheep Token frame has one star. Extend the row to the left.
  const level = Math.min(12, data.level & 255);
  if (!level) c.drawImage(frame, 620, 141, 57, 57, 678, 141, 57, 57);
  for (let i = 1; i < level; i++) c.drawImage(frame, 678, 141, 57, 57, 678 - 58 * i, 141, 57, 57);
  panel(58, 890, 697, 222, ["#dedbd7", "#f1eeeb", "#cbc8c5"]);
  c.fillStyle = "#151311";
  c.textAlign = "left";
  c.font = 'small-caps bold 32px "Times New Roman", serif';
  c.fillText(`[${card.race || "Monster"}/Token]`, 64, 921, 675);
  c.font = '27px "Times New Roman", serif';
  c.fillText(`This card can be used as a "${card.name}".`, 64, 955, 675);
  c.fillText("If used for another Token, apply that Token's", 64, 985);
  c.fillText("Type, Attribute, Level, ATK and DEF.", 64, 1015);
  c.fillRect(64, 1077, 681, 2);
  c.textAlign = "right";
  c.font = 'bold 29px "Times New Roman", serif';
  const stat = n => n >= 0 ? n : "?";
  c.fillText(`ATK/ ${stat(data.attack)}   DEF/ ${stat(data.defense)}`, 743, 1106);
  return c.canvas.toDataURL("image/jpeg", 0.94);
}

export function prepareTokenArt(runtime, bundle) {
  const run = ++generation;
  textures.clear();
  fallback = null;
  const scans = new Map();
  const load = id => {
    if (!scans.has(id)) scans.set(id, scan(id));
    return scans.get(id);
  };
  const frameScan = load(73915052);
  // A script can summon another card's Token. Keep a local illustration
  // (Token Stampede) ready for those cases and for missing creator scans.
  const jobs = [Promise.all([frameScan, load(14342283)]).then(([frame, generic]) => {
    if (!frame || !generic || run !== generation) return;
    fallback = id => {
      const data = runtime.cardsMap[id];
      if (!(data?.type & 0x4000) || id === 73915052 || id === 15341822) return;
      const art = portrait(generic);
      const full = renderToken(frame, art, runtime.toWctCard(id), data);
      textures.set(id, { full, crop: art.toDataURL("image/jpeg", 0.92), temporary: true });
    };
  })];
  // The server includes all token records in every bundle. Only warm tokens
  // associated with scripts actually loaded for these two decks.
  for (const file of Object.keys(bundle.ocgScripts || {})) {
    const match = /^c(\d+)\.lua$/.exec(file);
    if (!match) continue;
    const source = Number(match[1]);
    if (!runtime.cardsMap[source] || (runtime.cardsMap[source].type & 0x4000)) continue;
    for (let id = source + 1; runtime.cardsMap[id]?.type & 0x4000; id++) {
      const data = runtime.cardsMap[id];
      const icon = icons[data.attribute];
      const save = (full, art) => {
        if (run === generation) textures.set(id, { full, crop: art.toDataURL("image/jpeg", 0.92) });
      };
      const real = load(id).then(image => {
        if (image && run === generation) save(`/api/art/full/${id}`, portrait(image));
      });
      jobs.push(real);
      // Do not wait for a network timeout before making a local texture.
      jobs.push(Promise.all([frameScan, load(source), icon && load(icon)]).then(([frame, maker, badge]) => {
        const current = textures.get(id);
        if (!frame || run !== generation || (current && !current.temporary)) return;
        if (data.name === "Sheep Token") return save("/api/art/full/73915052", portrait(frame));
        if (!maker) return;
        const art = portrait(maker, Boolean(runtime.cardsMap[source].type & 0x1000000));
        save(renderToken(frame, art, runtime.toWctCard(id), data, badge), art);
      }));
    }
  }
  return Promise.allSettled(jobs);
}

