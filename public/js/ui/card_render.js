/**
 * Official Full-Card HD Renderer (813x1185 scans + painted vortex card back),
 * 3D Mouse Tilt, Crisp SVG Game Icons, and Full-Art Card Inspector.
 */

import { sfx } from "../audio.js";
import { cardArtUrl } from "./token_art.js";
import { listCounters } from "../data/counters.js";
import { RARITIES } from "./card_foil.js";

export const SVG_ICONS = {
  millennium: `<svg viewBox="0 0 36 36" width="22" height="22"><polygon points="18,31 5,8 31,8" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="18" cy="17" r="4.5" fill="none" stroke="#38bdf8" stroke-width="2"/></svg>`,
  soundOn: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>`,
  soundOff: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>`,
  fullscreen: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>`,
  back: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="15 18 9 12 15 6"/></svg>`,
  sword: `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M21 3l-6.5 1.5-8 8-2.5-.5-2 2 3.5 1.5L7 19l2-2-.5-2.5 8-8L21 3z"/></svg>`,
  dp: `<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><polygon points="12,2 21,9 17,21 7,21 3,9"/></svg>`,
};

export function artCropUrl(card) {
  const id = card?.artId ?? card?.id ?? 0;
  return cardArtUrl(id, "crop");
}

export function artFullUrl(card) {
  const id = card?.artId ?? card?.id ?? 0;
  return cardArtUrl(id);
}

export function getRarityClass(rarity) {
  const r = (rarity || "").toLowerCase();
  if (r.includes("ultra")) return "rarity-ur";
  if (r.includes("super")) return "rarity-sr";
  if (r.includes("rare")) return "rarity-r";
  return "rarity-c";
}

export function attachTilt3D(el, maxDeg = 13) {
  el.addEventListener("mousemove", (ev) => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const nx = (ev.clientX - r.left) / r.width - 0.5;
    const ny = (ev.clientY - r.top) / r.height - 0.5;
    el.style.setProperty("--rx", `${(-ny * maxDeg).toFixed(2)}deg`);
    el.style.setProperty("--ry", `${(nx * maxDeg).toFixed(2)}deg`);
    el.style.setProperty("--mx", `${((nx + 0.5) * 100).toFixed(1)}%`);
    el.style.setProperty("--my", `${((ny + 0.5) * 100).toFixed(1)}%`);
  });
  el.addEventListener("mouseleave", () => {
    el.style.setProperty("--rx", "0deg");
    el.style.setProperty("--ry", "0deg");
  });
}

export const VALID_CARD_SIZES = Object.freeze(["hand", "grid", "showcase"]);

export function createHdCard(card, opts = {}) {
  const {
    size = "grid", // hand | grid | showcase
    faceDown = false,
    playable = false,
    canAttack = false,
    tilt = false,
    badge = "",
    skin = null,
    onInspect = null,
  } = opts;

  const safeSize = VALID_CARD_SIZES.includes(size) ? size : "grid";
  if (!VALID_CARD_SIZES.includes(size) && size !== "normal") {
    console.warn(`[DesignSystem] Unknown card size "${size}", falling back to "grid".`);
  }

  const el = document.createElement("div");

  if (faceDown) {
    el.className = `ygo-scan-card size-${safeSize} is-facedown`;
    el.innerHTML = `
      <img class="scan-img" src="/assets/card_back.png" alt="Card Back" draggable="false" />
      ${badge ? `<div class="card-corner-badge">${escapeHtml(badge)}</div>` : ""}
    `;
    return el;
  }

  const rarCls = getRarityClass(card.rarity);
  const skinCls = skin !== null && skin !== undefined ? `skin-${skin}` : "";
  el.className = `ygo-scan-card size-${safeSize} ${rarCls} ${skinCls} ${playable ? "is-playable" : ""} ${canAttack ? "can-attack" : ""}`;
  el.innerHTML = `
    <img class="scan-img" src="${artFullUrl(card)}" alt="${escapeHtml(card.name)}" loading="lazy" draggable="false" />
    <div class="card-foil"></div>
    ${badge ? `<div class="card-corner-badge">${escapeHtml(badge)}</div>` : ""}
  `;

  if (tilt) attachTilt3D(el);
  if (onInspect) {
    el.addEventListener("mouseenter", () => {
      sfx.hover();
      onInspect(card);
    });
  }
  return el;
}

// Crossing another card on the way to the left inspector should not replace
// the one being read. Commit once movement pauses, or immediately on wheel.
export function createInspectorHover(root, inspector) {
  let lastX = null;
  let leftAt = -Infinity;
  let pending = null;
  let timer;
  const events = new AbortController();
  const listen = (type, fn) => root.addEventListener(type, fn, { capture: true, signal: events.signal });
  function cancel() {
    clearTimeout(timer);
    pending = null;
  }
  function commit() {
    const job = pending;
    cancel();
    if (job?.source.isConnected) job.show();
  }
  function track(e) {
    if (inspector.contains(e.target)) {
      leftAt = -Infinity;
      lastX = null;
      cancel();
      return;
    }
    if (pending && !pending.source.contains(e.target)) cancel();
    if (lastX !== null && e.clientX < lastX) {
      leftAt = performance.now();
      if (pending) {
        clearTimeout(timer);
        timer = setTimeout(commit, 150);
      }
    } else if (e.clientX > lastX) leftAt = -Infinity;
    lastX = e.clientX;
  }
  listen("mouseover", track);
  listen("mousemove", track);
  listen("wheel", e => {
    if (pending?.source.contains(e.target)) commit();
  });
  listen("mouseleave", e => {
    if (e.target === root || e.target === pending?.source) cancel();
  });
  return {
    enter(source, show) {
      cancel();
      if (performance.now() - leftAt > 100) return show();
      pending = { source, show };
      timer = setTimeout(commit, 150);
    },
    cancel,
    destroy() { cancel(); events.abort(); },
  };
}

export function openZoomCardModal(card, { cards = [], onClose } = {}) {
  if (!card) return;
  const modalRoot = document.getElementById("modal-root");
  if (!modalRoot) return;
  let index = cards.findIndex(c => c.id === card.id);
  modalRoot.innerHTML = `
    <div class="modal-backdrop" id="zoom-backdrop" role="dialog" aria-label="Card preview" tabindex="-1">
      <div class="zoom-card-modal">
        <img src="${artFullUrl(card)}" alt="${escapeHtml(card.name)}" draggable="false" />
      </div>
    </div>`;
  const backdrop = modalRoot.querySelector("#zoom-backdrop");
  const image = backdrop.querySelector("img");
  function close(ev) {
    ev.preventDefault();
    ev.stopPropagation();
    backdrop.remove();
    if (index >= 0) onClose?.(index);
  }
  backdrop.addEventListener("click", close);
  backdrop.addEventListener("contextmenu", close);
  backdrop.addEventListener("keydown", ev => {
    if (ev.key === "Escape") return close(ev);
    if (index < 0 || !["ArrowLeft", "ArrowRight"].includes(ev.key)) return;
    ev.preventDefault();
    ev.stopPropagation();
    index = (index + (ev.key === "ArrowRight" ? 1 : -1) + cards.length) % cards.length;
    image.src = artFullUrl(cards[index]);
    image.alt = cards[index].name;
  });
  backdrop.focus({ preventScroll: true });
}

// Wheel events can use pixels, text lines or whole pages.
export function scrollInspectorDescription(container, ev) {
  if (!ev.deltaY || ev.ctrlKey || ev.defaultPrevented) return;
  const desc = container.querySelector(".insp-desc");
  if (!desc || desc.scrollHeight <= desc.clientHeight) return;
  const scale = ev.deltaMode === 1 ? 28 : ev.deltaMode === 2 ? desc.clientHeight : 1;
  ev.preventDefault();
  desc.scrollTop += ev.deltaY * scale;
}

export function renderCardInspector(container, card, liveSlot = null, liveStats = null, opts = {}) {
  if (!container) return;
  const { skinIndex = null, foilHost = null } = opts || {};
  if (!card) {
    foilHost?.hide();
    container.innerHTML = `
      <div class="inspector-empty">
        <div class="inspector-emblem">${SVG_ICONS.millennium}</div>
        <div class="inspector-title">CARD DETAIL</div>
        <p>Hover any card on the 3D field, in your hand, or in the Graveyard to inspect full official card art and rulings.</p>
      </div>
    `;
    return;
  }

  const isMon = card.atk !== null && card.atk !== undefined;
  const isLink = (card.frameType || "").toLowerCase() === "link";
  const isXyz = (card.frameType || "").toLowerCase() === "xyz";
  const atk = liveStats ? liveStats.atk : card.atk;
  const def = liveStats ? liveStats.def : card.def;
  const fmtStat = (v) => (v === null || v === undefined || v < 0 ? "?" : v);
  const skinMeta = skinIndex !== null && skinIndex !== undefined ? RARITIES[skinIndex] : null;
  const rarity = skinMeta ? skinMeta.name : (card.rarity || "Common");
  const ctrList = listCounters(liveSlot?.counterMap);
  const counters = ctrList.length
    ? ctrList.map((c) => `<span class="insp-tag insp-ctr-tag" style="--ctr:${c.color}">${escapeHtml(c.name)} ×${c.count}</span>`).join("")
    : (liveSlot?.counters ? `<span class="insp-tag">Counters: ${liveSlot.counters}</span>` : "");
  const hints = liveSlot?.cardHints || null;
  const hintTags = [];
  if (hints?.turn) hintTags.push(`<span class="insp-tag">Turn ${hints.turn}</span>`);
  if (hints?.declaredCard?.name) hintTags.push(`<span class="insp-tag insp-declare-tag">Declared: ${escapeHtml(hints.declaredCard.name)}</span>`);
  if (hints?.declaredRace?.length) hintTags.push(`<span class="insp-tag insp-declare-tag">Declared: ${escapeHtml(hints.declaredRace.join(" / "))}</span>`);
  if (hints?.declaredAttr?.length) hintTags.push(`<span class="insp-tag insp-declare-tag">Declared: ${escapeHtml(hints.declaredAttr.join(" / "))}</span>`);
  if (hints?.declaredNumber) hintTags.push(`<span class="insp-tag insp-declare-tag">Declared: ${hints.declaredNumber}</span>`);
  const tunerTag = card.isTuner ? `<span class="insp-tag">Tuner</span>` : "";
  const pendTag = card.isPendulum ? `<span class="insp-tag">Scale ${card.lscale ?? 0}/${card.rscale ?? 0}</span>` : "";
  const eqInfo = liveStats?.equipInfo || null;
  let equipBannerHtml = "";
  if (eqInfo?.equippedToText) {
    const lbl = eqInfo.linkKind === "LINK" ? "LINKED TO:" : "EQUIPPED TO:";
    equipBannerHtml = `<div class="insp-equip-banner">${lbl} <strong>${escapeHtml(eqInfo.equippedToText)}</strong></div>`;
  } else {
    const parts = [];
    if (eqInfo?.equippedByNames?.length) {
      parts.push(`EQUIPPED BY: <strong>${escapeHtml(eqInfo.equippedByNames.join(", "))}</strong>`);
    }
    if (eqInfo?.linkedByNames?.length) {
      parts.push(`LINKED BY: <strong>${escapeHtml(eqInfo.linkedByNames.join(", "))}</strong>`);
    }
    if (parts.length) {
      equipBannerHtml = `<div class="insp-equip-banner">${parts.join("<br />")}</div>`;
    }
  }

  let xyzHtml = "";
  if (liveSlot?.overlayCards?.length) {
    xyzHtml = `<div class="insp-xyz-mats"><strong>OVERLAY (${liveSlot.overlayCards.length}):</strong> ${liveSlot.overlayCards.map((c) => escapeHtml(c.name)).join(" • ")}</div>`;
  }

  let linkArrowHtml = "";
  if (isLink) {
    const m = liveSlot?.linkMarker ?? card.linkMarker ?? 0;
    const dirs = [
      [0x080, "↖"], [0x100, "↑"], [0x200, "↗"],
      [0x008, "←"], [0x020, "→"],
      [0x001, "↙"], [0x002, "↓"], [0x004, "↘"],
    ];
    const active = dirs.filter(([bit]) => (m & bit) !== 0).map(([, sym]) => sym).join(" ");
    if (active) linkArrowHtml = `<span class="insp-tag">${active}</span>`;
  }

  const levelBadge = isMon && (card.level || card.linkRating)
    ? (isLink
      ? `<span>/ LINK-${card.linkRating || card.level}</span>`
      : (isXyz ? `<span>/ ☆ Rank ${card.level}</span>` : `<span>/ ★ Lv.${card.level}</span>`))
    : "";

  container.innerHTML = `
    <div class="inspector-card">
      <div class="insp-full-scan" id="insp-zoom-trigger" title="Click to enlarge">
        <img src="${artFullUrl(card)}" alt="${escapeHtml(card.name)}" />
      </div>
      <div class="insp-lore-box">
        <div class="insp-name">${escapeHtml(card.name)}</div>
        <div class="insp-meta">
          <span>${escapeHtml(card.attribute || (card.frameType === "spell" ? "SPELL" : "TRAP"))}</span>
          <span>/</span>
          <span>${escapeHtml(card.race || "")}</span>
          ${levelBadge}
          <span class="insp-tag">${escapeHtml(rarity)}</span>
          ${tunerTag}
          ${pendTag}
          ${linkArrowHtml}
          ${counters}
          ${hintTags.join("")}
        </div>
        ${
          isMon
            ? `<div class="insp-stats">
                 <div class="insp-stat-box"><span>ATK</span><strong class="${liveStats && card.atk >= 0 && liveStats.atk > card.atk ? "stat-buff" : liveStats && card.atk >= 0 && liveStats.atk < card.atk ? "stat-debuff" : ""}">${fmtStat(atk)}</strong></div>
                 ${isLink
                   ? `<div class="insp-stat-box"><span>LINK</span><strong>-${card.linkRating || card.level || 1}</strong></div>`
                   : `<div class="insp-stat-box"><span>DEF</span><strong class="${liveStats && card.def >= 0 && liveStats.def > card.def ? "stat-buff" : liveStats && card.def >= 0 && liveStats.def < card.def ? "stat-debuff" : ""}">${fmtStat(def)}</strong></div>`
                 }
               </div>`
            : ""
        }
        ${xyzHtml}
        ${equipBannerHtml}
        <div class="insp-desc">${formatCardDescHtml(card.desc, { isExtra: Boolean(card.isExtra || ["fusion", "synchro", "xyz", "link"].includes((card.frameType || "").toLowerCase())) })}</div>
      </div>
    </div>
  `;

  const zoomTriggerEl = container.querySelector("#insp-zoom-trigger");
  if (zoomTriggerEl) {
    if (foilHost) {
      foilHost.mount(zoomTriggerEl, card, skinIndex ?? 0);
    }
    zoomTriggerEl.addEventListener("click", () => {
      sfx.click();
      if (opts.onZoom) opts.onZoom(card);
      else openZoomCardModal(card);
    });
  }
}

export function formatCardDescHtml(rawDesc, opts = {}) {
  const normalized = String(rawDesc ?? "")
    .replace(/\r\n?/g, "\n")
    .trim();
  if (!normalized) {
    return `<p class="insp-desc-p insp-desc-empty">No description.</p>`;
  }

  // Split trailing unofficial OCG note (e.g., "* The above text is unofficial...")
  let body = normalized;
  let noteText = "";
  const noteMatch = body.match(/\n*\s*(\*\s*The above text[\s\S]*)$/i);
  if (noteMatch) {
    noteText = noteMatch[1].replace(/\s+/g, " ").trim();
    body = body.slice(0, noteMatch.index).trim();
  }

  const highlightQuick = (escaped) =>
    escaped.replace(/\(Quick Effect\)/g, `<span class="insp-qe-badge">Quick Effect</span>`);

  const splitLongBlock = (text) => {
    const t = text.trim();
    if (!t) return [];
    // Split before well-known standalone Yu-Gi-Oh! clauses when the block is long
    if (t.length < 130) return [t];
    const parts = [];
    const re = /\.\s+(?=(?:You can only (?:use|activate|Special Summon|Summon|apply)|You can (?:banish|target|discard|send|tribute|pay|destroy|detach|Special Summon|add|reveal|return|shuffle|draw)|Once per turn|Once while face-up|During (?:the|your|either|each)|If this card (?:is|was|leaves|destroys|battles)|When (?:a card|your opponent|this card|another)|You cannot (?:draw|Special Summon|activate|conduct|attack)|For the rest of this turn|Neither player can|While you control|While this card)\b)/g;
    let last = 0;
    let m;
    while ((m = re.exec(t)) !== null) {
      parts.push(t.slice(last, m.index + 1).trim());
      last = m.index + m[0].length;
    }
    parts.push(t.slice(last).trim());
    return parts.filter(Boolean);
  };

  const blocks = [];
  const rawLines = body.split("\n");
  let firstContentLine = true;
  const isExtraHint = Boolean(opts?.isExtra);

  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Divider line
    if (/^-{3,}$/.test(line)) {
      continue;
    }

    // Section headers (Pendulum Effect / Monster Effect)
    if (/^\[\s*(?:Pendulum|Monster|Flavor)\s+Effect\s*\]$/i.test(line)) {
      blocks.push(`<div class="insp-desc-sec">${escapeHtml(line.replace(/^\[|\]$/g, "").trim())}</div>`);
      firstContentLine = false;
      continue;
    }

    // Bullet line (or multiple inline bullets on one line)
    if (/[●•]/.test(line)) {
      const chunks = line.split(/\s*[●•]\s*/);
      const lead = chunks.shift().trim();
      if (lead) {
        for (const seg of splitLongBlock(lead)) {
          blocks.push(`<p class="insp-desc-p">${highlightQuick(escapeHtml(seg))}</p>`);
        }
      }
      for (const item of chunks) {
        const clean = item.trim();
        if (!clean) continue;
        // Separate trailing "You can only..." restriction stuck after the last bullet
        const optIdx = clean.search(/\.\s+(?=You can only\b)/);
        if (optIdx !== -1) {
          const bPart = clean.slice(0, optIdx + 1).trim();
          const rPart = clean.slice(optIdx + 1).trim();
          blocks.push(`<div class="insp-desc-bullet"><span class="insp-bullet-dot">●</span><span>${highlightQuick(escapeHtml(bPart))}</span></div>`);
          for (const seg of splitLongBlock(rPart)) {
            blocks.push(`<p class="insp-desc-opt">${highlightQuick(escapeHtml(seg))}</p>`);
          }
        } else {
          blocks.push(`<div class="insp-desc-bullet"><span class="insp-bullet-dot">●</span><span>${highlightQuick(escapeHtml(clean))}</span></div>`);
        }
      }
      firstContentLine = false;
      continue;
    }

    // Material requirement line at top of Extra Deck monsters (short, contains '+' or 'monsters' or quoted names)
    if (
      firstContentLine &&
      rawLines.length > 1 &&
      (isExtraHint || (line.length <= 96 && /\+|\bmonsters?\b|\bTuner\b|\bLevel\s+\d/i.test(line) && !/[.;]/.test(line)))
    ) {
      blocks.push(`<div class="insp-desc-mat">${escapeHtml(line)}</div>`);
      firstContentLine = false;
      continue;
    }

    // Regular paragraph (split long walls of text on standalone clause boundaries)
    for (const seg of splitLongBlock(line)) {
      const isOpt = /^You can only (?:use|activate|Special Summon|Summon|apply)\b/i.test(seg) || /^You cannot\b/i.test(seg);
      const cls = isOpt ? "insp-desc-opt" : "insp-desc-p";
      blocks.push(`<p class="${cls}">${highlightQuick(escapeHtml(seg))}</p>`);
    }
    firstContentLine = false;
  }

  if (noteText) {
    blocks.push(`<div class="insp-desc-note">${escapeHtml(noteText)}</div>`);
  }

  return blocks.join("");
}

export function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function createGlitchAvatarHtml(sizeClass = "") {
  return `<div class="glitch-avatar-box glitch-cloak ${escapeHtml(sizeClass)}" aria-hidden="true">
    <div class="glitch-layer glitch-layer-cyan"></div>
    <div class="glitch-layer glitch-layer-magenta"></div>
    <div class="glitch-layer glitch-layer-base"></div>
  </div>`;
}

export function createUnknownAvatarHtml() {
  const silhouette = `<svg viewBox="0 0 100 100" aria-hidden="true">
    <path d="M50 14c-11.5 0-19.5 8.8-19.5 21 0 10.2 5.6 18.4 13.5 20.6v4.6C27 63.4 15 74.8 12 96h76c-3-21.2-15-32.6-32-35.8v-4.6C63.9 53.4 69.5 45.2 69.5 35c0-12.2-8-21-19.5-21z"/>
  </svg>`;
  return `
    <div class="glitch-avatar-box">
      <div class="glitch-layer glitch-layer-cyan">${silhouette}</div>
      <div class="glitch-layer glitch-layer-magenta">${silhouette}</div>
      <div class="glitch-layer glitch-layer-base">${silhouette}</div>
      <div class="glitch-scanlines"></div>
    </div>
  `;
}
