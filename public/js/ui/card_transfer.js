import { OcgLocation as L, OcgPosition as P } from "../engine/ocg_engine.js";

// Classify both endpoints separately. A private-to-private transfer must
// never request the real texture, even while the card rolls in mid-air.
function endpoint({ controller: side, location, sequence: zone, position }) {
  const up = Boolean(position & P.FACEUP);
  const defense = Boolean(position & P.DEFENSE);
  switch (location) {
    case L.HAND: return { side, row: "hand", zone, face: side === 0, label: "Hand" };
    case L.DECK: return { side, row: "deck", zone: "DECK", face: false, label: "Deck" };
    case L.EXTRA: return { side, row: "extra", zone: "EXTRA", face: up, label: "Extra Deck" };
    case L.GRAVE: return { side, row: "gy", zone: "GY", face: true, label: "Graveyard" };
    case L.REMOVED: return { side, row: "ban", zone: "BAN", face: up, defense: true, label: "Banished" };
    case L.MZONE: return { side, row: "monsters", zone, field: true, face: up, defense, label: "Field" };
    case L.SZONE:
    case L.FZONE:
      return location === L.FZONE || zone === 5
        ? { side, row: "field", zone: "FIELD", field: true, face: up, label: "Field" }
        : { side, row: "backrow", zone, field: true, face: up, label: "Back Row" };
    default: return null;
  }
}

export function describeTransfer(ev) {
  const from = endpoint(ev.from);
  const to = endpoint(ev.to);
  if (!from || !to || to.field || (from.row === to.row && from.side === to.side)) return null;
  const tag = ev.type === "discard" ? "DISCARDED" : {
    gy: "SENT TO GY", ban: "BANISHED", deck: "RETURNED TO DECK",
    extra: "RETURNED TO EXTRA DECK", hand: "RETURNED TO HAND",
  }[to.row];
  const card = from.face || to.face ? ev.card : null;
  return { from, to, card, tag };
}

function point(arena, root, { side, row, zone }) {
  if (row === "hand") {
    const strip = root.querySelector(side === 0 ? "#player-hand-strip" : "#opp-hand-strip");
    const el = strip?.querySelectorAll(side === 0 ? ".ygo-scan-card" : ".opp-hand-back")[zone] || strip;
    const r = el?.getBoundingClientRect();
    if (r?.width) return arena.screenToBoardWorld(r.left + r.width / 2, r.top + r.height / 2, 1.2);
    return null;
  }
  const key = [side, row, zone].join("-");
  const pos = arena.zoneMap.get(key)?.group.position.clone();
  if (!pos) return null;
  const stack = arena.deckMeshes.get(key);
  if (row === "deck" || row === "extra") {
    const top = stack ? stack.position.y + stack.geometry.parameters.height / 2 : 0.01;
    pos.y = top + 0.018; // Half the thickness of a card, resting flush on the stack.
  } else {
    pos.y = 0.12;
  }
  return pos;
}

export function flyTransfer(arena, root, { from, to, card }, durationMs) {
  if (!arena || arena.disposed) return;
  const start = point(arena, root, from);
  const end = point(arena, root, to);
  if (!start || !end) return;
  if (from.field) arena.removeCardMeshImmediate(from.side, from.row, from.zone);
  const mesh = arena._makeCardMesh(card?.artId || card?.id || 0, !card);
  const life = durationMs / 1000;
  const update = t => poseTransfer(mesh, start, end, from, to, t);
  update(0);
  arena.scene.add(mesh);
  arena.fxObjects.push({ type: "cardTransfer", mesh, life, maxLife: life, update });
}

export function poseTransfer(mesh, start, end, from, to, t) {
  const yaw = p => Math.PI * (p.side + (p.defense ? 0.5 : 0));
  const roll = p => p.face ? 0 : Math.PI;
  const inward = from.side ? 1 : -1;
  const stacking = to.row === "deck" || to.row === "extra";
  // The last few frames rest on the pile before the transfer mesh is removed.
  const travel = stacking ? Math.min(1, t / 0.92) : t;
  const u = travel * travel * (3 - 2 * travel);
  const lift = 4 * travel * (1 - travel);
  // Turn around the apex, then descend flat. Private cards never turn over.
  const phase = Math.max(0, Math.min(1, (t - 0.16) / 0.56));
  const turn = stacking ? phase * phase * (3 - 2 * phase) : u;
  const tilt = stacking ? lift * (1 - turn) : lift;
  mesh.position.lerpVectors(start, end, u);
  mesh.position.y += 1.65 * lift;
  mesh.position.x += inward * lift * (from.row === "hand" ? 0.35 : 0.9);
  mesh.rotation.set(
    0.33 * tilt,
    yaw(from) + (yaw(to) - yaw(from)) * turn - inward * 0.18 * tilt,
    roll(from) + (roll(to) - roll(from)) * turn + (stacking ? 0 : inward * 0.12 * lift)
  );
  mesh.scale.setScalar(1 + 0.12 * lift);
}
