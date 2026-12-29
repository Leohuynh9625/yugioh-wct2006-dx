/**
 * Yu-Gi-Oh! Ultimate Masters: WCT 2006 DX — Shared UI Kit Primitives
 * Single source of truth for Championship Metalwork dialogs, ESC-to-close modal stack,
 * unified Equip Deck picker, and Deck Strip rows.
 * Safe to import in headless Node.js tests (zero top-level DOM/window side effects).
 */

import { sfx } from "../audio.js";
import { STARTER_DECKS, resolveCardByName, resolveNamesToCards, resolveDeckCoverCard } from "../data/presets.js";
import { artCropUrl, artFullUrl, escapeHtml } from "./card_render.js";

const modalStack = [];
let escBound = false;

function pruneDisconnectedModals() {
  for (let i = modalStack.length - 1; i >= 0; i--) {
    if (!modalStack[i]?.overlay?.isConnected) {
      modalStack.splice(i, 1);
    }
  }
}

function ensureModalEscapeListener() {
  if (escBound || typeof window === "undefined") return;
  escBound = true;
  window.addEventListener(
    "keydown",
    (ev) => {
      if (ev.key !== "Escape") return;
      pruneDisconnectedModals();
      if (!modalStack.length) return;
      const top = modalStack[modalStack.length - 1];
      if (!top) return;
      ev.preventDefault();
      ev.stopPropagation();
      sfx.click?.();
      top.cancel();
    },
    true,
  );
}

export function closeAllGameModals(modalRoot = null) {
  const root = modalRoot || (typeof document !== "undefined" ? document.getElementById("modal-root") : null);
  modalStack.length = 0;
  if (root) root.innerHTML = "";
}

/**
 * Opens a canonical Tier 1 Championship Metalwork modal inside #modal-root.
 * ESC always closes the topmost open modal (invoking onCancel if provided).
 */
export function openGameModal({
  modalRoot = null,
  tag = "",
  tagTone = "",
  title = "",
  titleHtml = "",
  headingId = "",
  size = "md",
  extraClass = "",
  backdropClass = "",
  role = "dialog",
  ariaLabel = "",
  bodyHtml = "",
  footerHtml = "",
  append = false,
  closeOnBackdrop = false,
  onCancel = null,
} = {}) {
  const root = modalRoot || (typeof document !== "undefined" ? document.getElementById("modal-root") : null);
  if (!root || typeof document === "undefined") return null;

  ensureModalEscapeListener();
  pruneDisconnectedModals();

  const previousFocus = document.activeElement;
  if (!append) {
    modalStack.length = 0;
    root.innerHTML = "";
  }

  const overlay = document.createElement("div");
  overlay.className = `modal-backdrop ${backdropClass}`.trim();

  const tagCls = `modal-tag${tagTone ? ` is-${tagTone}` : ""}`;
  const headingContent = titleHtml || (title ? escapeHtml(title) : "");
  const hId = headingId || (headingContent ? `dx-modal-title-${Date.now()}-${Math.floor(Math.random() * 1000)}` : "");
  const ariaAttr = hId
    ? `aria-labelledby="${hId}"`
    : ariaLabel
      ? `aria-label="${escapeHtml(ariaLabel)}"`
      : "";

  overlay.innerHTML = `
    <div class="game-modal dx-modal-${size} ${extraClass}".trim() role="${role}" aria-modal="true" ${ariaAttr}>
      ${tag ? `<div class="${tagCls}">${escapeHtml(tag)}</div>` : ""}
      ${headingContent ? `<h3 id="${hId}">${headingContent}</h3>` : ""}
      ${bodyHtml}
      ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ""}
    </div>
  `.replace('".trim()', '"');

  root.appendChild(overlay);
  const dialog = overlay.firstElementChild;

  let closed = false;
  const close = ({ restoreFocus = true } = {}) => {
    if (closed) return;
    closed = true;
    const idx = modalStack.findIndex((entry) => entry.overlay === overlay);
    if (idx >= 0) modalStack.splice(idx, 1);
    overlay.remove();
    if (restoreFocus && previousFocus && typeof previousFocus.focus === "function" && previousFocus.isConnected) {
      previousFocus.focus({ preventScroll: true });
    }
  };

  const api = {
    overlay,
    dialog,
    close,
    cancel: () => {
      if (closed) return;
      if (typeof onCancel === "function") {
        onCancel(api);
      } else {
        close();
      }
    },
  };

  if (closeOnBackdrop) {
    overlay.addEventListener("click", (ev) => {
      if (ev.target === overlay) {
        sfx.click?.();
        api.cancel();
      }
    });
  }

  modalStack.push({ overlay, cancel: api.cancel });
  return api;
}

/**
 * Opens a Championship Metalwork confirmation / choice modal.
 * actions: [{ id, label, variant: "gold" | "danger" | "dark", onClick(api) }]
 */
export function openConfirmModal({
  modalRoot = null,
  tag = "CONFIRM",
  tagTone = "",
  title = "",
  descHtml = "",
  noteHtml = "",
  warningText = "",
  size = "sm",
  extraClass = "",
  backdropClass = "",
  role = "dialog",
  append = false,
  closeOnBackdrop = false,
  actions = [],
  onCancel = null,
} = {}) {
  const bodyHtml = [
    descHtml ? `<div class="dx-modal-desc">${descHtml}</div>` : "",
    noteHtml ? `<div class="dx-modal-note">${noteHtml}</div>` : "",
    warningText ? `<p class="match-warning">${escapeHtml(warningText)}</p>` : "",
  ]
    .filter(Boolean)
    .join("");

  const footerHtml = actions
    .map((act, i) => {
      const btnId = act.id || `dx-confirm-act-${i}`;
      const cls =
        act.variant === "gold"
          ? "blade-btn blade-gold"
          : act.variant === "danger"
            ? "blade-btn blade-danger"
            : "blade-btn blade-dark";
      return `<button type="button" id="${escapeHtml(btnId)}" class="${cls}">${escapeHtml(act.label)}</button>`;
    })
    .join("");

  const api = openGameModal({
    modalRoot,
    tag,
    tagTone,
    title,
    size,
    extraClass,
    backdropClass,
    role,
    bodyHtml,
    footerHtml,
    append,
    closeOnBackdrop,
    onCancel,
  });
  if (!api) return null;

  actions.forEach((act, i) => {
    const btnId = act.id || `dx-confirm-act-${i}`;
    const btn = api.dialog.querySelector(`#${btnId}`);
    if (!btn) return;
    btn.addEventListener("click", () => {
      if (typeof act.onClick === "function") {
        act.onClick(api);
      } else {
        sfx.click?.();
        api.close();
      }
    });
  });

  return api;
}

/**
 * Unified Championship Equip Deck picker shared by Main Menu, Tournament Lobby, and UI Kit.
 * Displays Starter & Custom Decks with cover art thumbnails and Main / Extra / Side counts.
 */
export function openEquipDeckModal({
  modalRoot = null,
  profile,
  byId,
  byName,
  activeDeckId = "",
  tag = "EQUIP DECK",
  title = "CHOOSE YOUR DUEL DECK",
  onPick = null,
} = {}) {
  const api = openGameModal({
    modalRoot,
    tag,
    title,
    size: "md",
    closeOnBackdrop: true,
    bodyHtml: `<div class="deck-picker-grid" id="dx-equip-deck-list"></div>`,
    footerHtml: `<button type="button" id="btn-dx-equip-cancel" class="blade-btn blade-dark">CANCEL</button>`,
  });
  if (!api) return null;

  const list = api.dialog.querySelector("#dx-equip-deck-list");
  const addDeck = (id, name, sub, coverCard, isDraft = false) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `deck-pick-option with-thumb ${activeDeckId === id ? "active" : ""}`;
    b.innerHTML = `
      ${coverCard ? `<img class="deck-pick-thumb" src="${artCropUrl(coverCard)}" alt="" loading="lazy" />` : ""}
      <span class="deck-pick-meta">
        <strong>${escapeHtml(name)}</strong>
        <span>${escapeHtml(sub)}</span>
      </span>
    `;
    b.addEventListener("click", async () => {
      api.close({ restoreFocus: false });
      await onPick?.({ id, name, isDraft });
    });
    list.appendChild(b);
  };

  for (const s of STARTER_DECKS) {
    const stCover =
      (byName ? resolveCardByName(byName, s.coverCardName) : null) ||
      (byName ? resolveNamesToCards(byName, s.mainNames)[0] : null);
    const mLen = (s.mainNames || []).length;
    const eLen = (s.fusionNames || []).length;
    addDeck(s.id, s.name, `Starter (${mLen} Main • ${eLen} Extra • 0 Side)`, stCover, false);
  }

  for (const [cid, cd] of Object.entries(profile?.customDecks || {})) {
    if (!cd) continue;
    const cdCover = byId && byName ? resolveDeckCoverCard(cd, byId, byName) : null;
    const mLen = (cd.mainIds || []).length;
    const eLen = (cd.fusionIds || []).length;
    const sLen = (cd.sideIds || []).length;
    const isDraft = mLen < 40;
    addDeck(
      cid,
      cd.name,
      `Custom (${mLen} Main • ${eLen} Extra • ${sLen} Side)${isDraft ? " • Draft (<40)" : ""}`,
      cdCover,
      isDraft,
    );
  }

  api.dialog.querySelector("#btn-dx-equip-cancel")?.addEventListener("click", () => {
    sfx.click?.();
    api.close();
  });

  return api;
}

/**
 * Shared compact grouped deck-list row (.deck-strip-row) for Side Decking & UI Kit.
 */
export function createDeckStripRow({
  card,
  count = 1,
  isExtra = false,
  outBadge = false,
  swapBtn = true,
  title = "",
} = {}) {
  const row = document.createElement("button");
  row.type = "button";
  row.className = `deck-strip-row dx-strip-row frame-${card?.frameType || "normal"}`;
  if (title) row.title = title;
  row.innerHTML = `
    <span class="strip-thumb"><img src="${artFullUrl(card)}" alt=""></span>
    <span class="strip-name">${isExtra ? "[EX] " : ""}${escapeHtml(card?.name || "")}</span>
    ${outBadge ? '<span class="siding-out">OUT</span>' : ""}
    <span class="strip-cnt">×${count}</span>
    ${swapBtn ? '<span class="strip-swap-btn" aria-hidden="true">⇄</span>' : ""}
  `;
  return row;
}
