/**
 * WCT 2006 Deck Studio — browse all 2,053 ROM cards with real 813x1185 scans,
 * custom clickable game filter tabs (zero raw dropdown chrome), and visual deck bars.
 */

import { gameHeader } from "./game_header.js";
import { deckCode, isUnreleasedCard } from "../data/card_codes.js";
import { sfx } from "../audio.js";
import { STARTER_DECKS, resolveNamesToCards, resolveDeckCoverCard } from "../data/presets.js";
import { buildDeckResolver, parseDeckInput, exportDeckToYdk } from "../data/deck_import.js";
import { createHdCard, renderCardInspector, createInspectorHover, openZoomCardModal, scrollInspectorDescription, artCropUrl, escapeHtml } from "./card_render.js";
import { RARITIES, defaultRarityIndex, resolveCardSkin, randomizeDeckSkins, createInspectorFoilHost } from "./card_foil.js";

const STUDIO_ICONS = {
  imp: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 3v12"/><polyline points="7 10 12 15 17 10"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>`,
  exp: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 15V3"/><polyline points="7 8 12 3 17 8"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>`,
  edit: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="3 6 5 6 21 6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>`,
  dice: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.3" fill="currentColor"/><circle cx="15.5" cy="8.5" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="8.5" cy="15.5" r="1.3" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.3" fill="currentColor"/></svg>`,
};

const BAN_FORBIDDEN_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" fill="#16070a" stroke="#ef4444" stroke-width="2.6"/><line x1="5.6" y1="5.6" x2="18.4" y2="18.4" stroke="#ef4444" stroke-width="2.8" stroke-linecap="round"/></svg>`;

let cachedOcgCardsMap = null;
async function ensureOcgCardsMap() {
  if (cachedOcgCardsMap) return cachedOcgCardsMap;
  try {
    const res = await fetch("/api/ocg/cards");
    if (res.ok) {
      const data = await res.json();
      cachedOcgCardsMap = data?.cards || {};
      return cachedOcgCardsMap;
    }
  } catch (err) {
    console.warn("Could not load /api/ocg/cards alias map", err);
  }
  return {};
}

export function renderDeckBuilder(root, ctx) {
  const { cards, byId, byName, profile, banlist, saveProfile, notify, onBack } = ctx;

  const getActiveBanlist = () => {
    const mode = profile.settings?.banlist || "TCG";
    if (mode === "OFF") return null;
    return banlist?.lists?.[mode] || null;
  };

  const getCardBanLimit = (card) => {
    const active = getActiveBanlist();
    if (!active || !active.limits || !card) return 3;
    const official = active.limits[String(deckCode(card))];
    if (official !== undefined) return official;
    const byCid = active.limits[String(card.id)];
    if (byCid !== undefined) return byCid;
    if (card.artId) {
      const byAid = active.limits[String(card.artId)];
      if (byAid !== undefined) return byAid;
    }
    return 3;
  };

  let currentDeckId = profile.activeDeckId || "starter_balanced";
  const getDeckData = (deckId) => {
    if (profile.customDecks[deckId]) {
      const cd = profile.customDecks[deckId];
      return {
        id: deckId,
        name: cd.name,
        mainIds: [...cd.mainIds],
        fusionIds: [...(cd.fusionIds || [])],
        coverCardId: cd.coverCardId || null,
        deckSkin: cd.deckSkin ?? null,
        deckCardSkins: cd.deckCardSkins ? { ...cd.deckCardSkins } : {},
        isStarter: false,
      };
    }
    const st = STARTER_DECKS.find((d) => d.id === deckId) || STARTER_DECKS[0];
    return {
      id: st.id,
      name: st.name,
      coverCardName: st.coverCardName,
      mainIds: resolveNamesToCards(byName, st.mainNames).map((c) => c.id),
      fusionIds: resolveNamesToCards(byName, st.fusionNames || []).map((c) => c.id),
      coverCardId: null,
      deckSkin: null,
      deckCardSkins: {},
      isStarter: true,
    };
  };

  let working = getDeckData(currentDeckId);
  const deckResolver = buildDeckResolver(cards, ctx.passcodeAliases);
  let filterQuery = "";
  let filterFrame = "ALL";
  let filterAttr = "ALL";
  let filterOwnedOnly = !profile.sandboxUnlockAll;
  let filterBanlistOnly = false;
  let filterUnreleasedOnly = false;
  let page = 0;
  const PAGE_SIZE = 32;

  const playableCards = cards.filter((c) => !(c.isToken || c.frameType === "token"));
  const packOwnedCount = playableCards.filter((c) => (profile.ownedCards?.[c.id] || 0) > 0).length;
  const getBanMode = () => profile.settings?.banlist || "TCG";
  const initialBanMode = getBanMode();
  const tcgLabel = banlist?.lists?.TCG?.name || "TCG";
  const ocgLabel = banlist?.lists?.OCG?.name || "OCG";
  const unreleasedCardCount = playableCards.filter(isUnreleasedCard).length;
  const showUnreleasedFilter = unreleasedCardCount > 0 || Boolean(profile.settings?.includeUnreleased);

  root.innerHTML = `
    <div class="vault-screen-bg">
      ${gameHeader("deck", `DECK STUDIO • ${cards.length.toLocaleString()} CARD TRUNK`, profile.dp)}

      <div class="deck-studio-layout">
        <aside class="studio-inspector" id="studio-inspector"></aside>

        <section class="studio-trunk">
          <div class="trunk-toolbar">
            <div class="trunk-toolbar-row">
              <div class="game-tab-strip" id="frame-tabs">
                ${["ALL", "MONSTER", "FUSION", "SYNCHRO", "XYZ", "PENDULUM", "LINK", "SPELL", "TRAP"].map((f) => `<button class="gtab ${f === "ALL" ? "active" : ""}" data-frame="${f}">${f}</button>`).join("")}
              </div>
              <div class="game-tab-strip" id="attr-tabs">
                ${["ALL", "LIGHT", "DARK", "FIRE", "WATER", "EARTH", "WIND"].map((a) => `<button class="gtab gtab-sm ${a === "ALL" ? "active" : ""}" data-attr="${a}">${a}</button>`).join("")}
              </div>
            </div>
            <div class="trunk-toolbar-row">
              <input id="trunk-search" class="game-input trunk-search-input" type="text" placeholder="Search card name or effect text..." />
              <div class="ban-split-wrap" id="ban-split-wrap">
                <div id="btn-banlist-unified" class="gtab gtab-ban-unified" role="group">
                  <span id="btn-banlist-filter" class="ban-uni-main" title="Filter Forbidden &amp; Limited cards">
                    <span class="gtab-ban-ico">${BAN_FORBIDDEN_SVG}</span>
                    <span id="ban-filter-text">BAN / LIM</span>
                  </span>
                  <span class="ban-uni-sep"></span>
                  <span id="btn-banlist-mode" class="ban-uni-mode" title="Switch Banlist Format (TCG / OCG / OFF)">
                    <span id="ban-mode-label">${escapeHtml(initialBanMode)}</span><span class="ban-caret">▾</span>
                  </span>
                </div>
                <div id="ban-mode-menu" class="ban-mode-menu hidden">
                  <button type="button" class="ban-mode-opt" data-bmode="TCG"><strong>TCG</strong><span>${escapeHtml(tcgLabel)}</span></button>
                  <button type="button" class="ban-mode-opt" data-bmode="OCG"><strong>OCG</strong><span>${escapeHtml(ocgLabel)}</span></button>
                  <button type="button" class="ban-mode-opt" data-bmode="OFF"><strong>OFF</strong><span>Unlimited</span></button>
                </div>
              </div>
              ${showUnreleasedFilter ? `
                <button id="btn-unreleased-filter" class="gtab gtab-unreleased-filter" type="button" title="Filter Unreleased / Pre-release cards">
                  <span class="gtab-unrel-ico">?</span> UNRELEASED (${unreleasedCardCount})
                </button>
              ` : ""}
              <div class="game-tab-strip owned-mode-strip" id="owned-mode-tabs">
                <button type="button" class="gtab ${filterOwnedOnly ? "active" : ""}" data-owned-mode="owned">OWNED (${packOwnedCount.toLocaleString()})</button>
                <button type="button" class="gtab ${!filterOwnedOnly ? "active" : ""}" data-owned-mode="all">ALL</button>
              </div>
            </div>
          </div>

          <div class="trunk-grid" id="trunk-grid"></div>

          <div class="trunk-pager">
            <button id="btn-prev-page" class="blade-btn blade-dark">PREV</button>
            <span id="pager-info">PAGE 1</span>
            <button id="btn-next-page" class="blade-btn blade-dark">NEXT</button>
          </div>
        </section>

        <aside class="studio-deck-panel">
          <div class="deck-header-banner" id="deck-header-banner">
            <button id="btn-pick-deck" class="deck-pick-trigger">
              <img id="deck-header-thumb" class="deck-header-thumb" src="" alt="" />
              <span id="cur-deck-label" class="deck-header-name">${escapeHtml(working.name)}</span>
              <span class="deck-header-caret">▾</span>
            </button>
            <button id="btn-new-custom" class="blade-btn blade-gold btn-xs" title="Create New Custom Deck">+ NEW</button>
          </div>

          <div class="deck-util-row">
            <button id="btn-import-deck" class="deck-util-btn" title="Import .ydk, ydke://, or text decklist">${STUDIO_ICONS.imp}<span>Import</span></button>
            <button id="btn-export-deck" class="deck-util-btn" title="Download current deck as .ydk">${STUDIO_ICONS.exp}<span>Export</span></button>
            <button id="btn-rename-deck" class="deck-util-btn" title="Rename custom deck">${STUDIO_ICONS.edit}<span>Rename</span></button>
            <button id="btn-delete-deck" class="deck-util-btn is-danger" title="Delete custom deck">${STUDIO_ICONS.trash}<span>Delete</span></button>
          </div>

          <div class="deck-skin-row">
            <button id="btn-deck-skin" class="deck-foil-btn" title="Choose uniform foil skin for this deck">
              <span id="deck-skin-label">FOIL: DEFAULT</span>
              <span>▾</span>
            </button>
            <button id="btn-random-skins" class="deck-rand-btn" title="Randomize card foils weighted by deck key/boss cards">${STUDIO_ICONS.dice}<span>RANDOMIZE</span></button>
          </div>

          <div class="deck-stats-summary" id="deck-summary"></div>
          <div class="deck-list-scroll" id="deck-list-scroll"></div>

          <div class="deck-save-bar">
            <button id="btn-set-active" class="blade-btn blade-gold">SAVE &amp; EQUIP DECK</button>
          </div>
        </aside>
      </div>
      <div id="deck-skin-popover" class="card-skin-popover hidden"></div>
    </div>
  `;

  root.querySelector("#deck-btn-back").addEventListener("click", () => {
    sfx.click();
    onBack();
  });

  const inspEl = root.querySelector("#studio-inspector");
  const gridEl = root.querySelector("#trunk-grid");
  const listEl = root.querySelector("#deck-list-scroll");
  const summaryEl = root.querySelector("#deck-summary");
  const pagerEl = root.querySelector("#pager-info");
  const popoverEl = root.querySelector("#deck-skin-popover");
  const inspFoilHost = createInspectorFoilHost();
  const hover = createInspectorHover(root, inspEl);
  let filtered = [];
  function zoomStudioCard(card) {
    hover.cancel();
    openZoomCardModal(card, {
      cards: filtered,
      onClose(index) {
        page = Math.floor(index / PAGE_SIZE);
        renderGrid();
        inspectStudioCard(filtered[index]);
        gridEl.children[index % PAGE_SIZE]?.classList.add("last-viewed");
      },
    });
  }
  let inspectedCard = byId.get(working.mainIds[0]) || null;
  let skinPopoverCard = null;

  function inspectStudioCard(card, { force = false, previewSkin = null } = {}) {
    if (skinPopoverCard && !force) return;
    const sameCard = card && inspectedCard && card.id === inspectedCard.id;
    const prevScrollTop = (!force && sameCard) ? (inspEl.querySelector(".insp-desc")?.scrollTop || 0) : 0;
    inspectedCard = card || null;
    const skinIndex = card
      ? (previewSkin !== null && previewSkin !== undefined
          ? previewSkin
          : resolveCardSkin(card, { profile, deck: working, side: 0 }))
      : null;
    renderCardInspector(inspEl, card, null, null, { skinIndex, foilHost: inspFoilHost, onZoom: zoomStudioCard });
    const descEl = inspEl.querySelector(".insp-desc");
    if (descEl) descEl.scrollTop = sameCard ? prevScrollTop : 0;
  }

  function closeCardSkinPopover({ restorePreview = true } = {}) {
    if (!skinPopoverCard) return;
    const prevCard = skinPopoverCard;
    skinPopoverCard = null;
    popoverEl.classList.add("hidden");
    popoverEl.innerHTML = "";
    if (restorePreview) {
      inspectStudioCard(prevCard, { force: true });
    }
  }

  function openCardSkinPopover(card, anchorEl) {
    if (!card || !anchorEl) return;
    if (skinPopoverCard && skinPopoverCard.id === card.id) {
      closeCardSkinPopover();
      return;
    }
    skinPopoverCard = card;
    inspectStudioCard(card, { force: true });

    const hasExplicitDeckSkin = working.deckSkin !== null && working.deckSkin !== undefined;
    const hasDeckCardSkin = working.deckCardSkins?.[card.id] !== undefined;
    const hasProfileSkin = profile.cardSkins?.[card.id] !== undefined;
    const isDefault = !hasExplicitDeckSkin && !hasDeckCardSkin && !hasProfileSkin;
    const currentSkin = resolveCardSkin(card, { profile, deck: working, side: 0 });

    popoverEl.innerHTML = `
      <div class="csp-grid">
        <button type="button" class="csp-opt skin-pill-def ${isDefault ? "active" : ""}" data-pskin="default" title="Default Rarity (${escapeHtml(card.rarity || "Common")})">DEF</button>
        ${RARITIES.map((r) => `
          <button type="button" class="csp-opt skin-pill-${r.id} ${!isDefault && currentSkin === r.id ? "active" : ""}" data-pskin="${r.id}" title="${escapeHtml(r.name)}">${r.short}</button>
        `).join("")}
      </div>
    `;
    popoverEl.classList.remove("hidden");

    const uiScale = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ui-scale")) || 1;
    const rowRect = (anchorEl.closest(".deck-strip-row") || anchorEl).getBoundingClientRect();
    const popRect = popoverEl.getBoundingClientRect();
    const rLeft = rowRect.left / uiScale;
    const rTop = rowRect.top / uiScale;
    const rHeight = rowRect.height / uiScale;
    const pWidth = popRect.width / uiScale;
    const pHeight = popRect.height / uiScale;
    const maxH = (window.innerHeight || 900) / uiScale;
    const left = Math.max(12, rLeft - pWidth - 12);
    const top = Math.max(12, Math.min(maxH - pHeight - 12, rTop + rHeight / 2 - pHeight / 2));
    popoverEl.style.left = `${Math.round(left)}px`;
    popoverEl.style.top = `${Math.round(top)}px`;

    popoverEl.querySelectorAll("[data-pskin]").forEach((btn) => {
      btn.addEventListener("mouseenter", () => {
        const val = btn.dataset.pskin;
        const previewIdx = val === "default" ? defaultRarityIndex(card) : Number(val);
        inspectStudioCard(card, { force: true, previewSkin: previewIdx });
      });
      btn.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        sfx.click();
        const val = btn.dataset.pskin;
        if (!profile.cardSkins) profile.cardSkins = {};

        if (!working.isStarter && working.deckSkin !== null && working.deckSkin !== undefined) {
          const oldUniform = Number(working.deckSkin);
          const nextMap = { ...(working.deckCardSkins || {}) };
          for (const cid of [...working.mainIds, ...working.fusionIds]) {
            if (nextMap[cid] === undefined) nextMap[cid] = oldUniform;
          }
          working.deckCardSkins = nextMap;
          working.deckSkin = null;
        }

        if (val === "default") {
          delete profile.cardSkins[card.id];
          if (!working.isStarter && working.deckCardSkins?.[card.id] !== undefined) {
            delete working.deckCardSkins[card.id];
          }
          notify(`Reset "${card.name}" to default rarity.`, "info");
        } else {
          const idx = Number(val);
          if (!working.isStarter && Object.keys(working.deckCardSkins || {}).length > 0) {
            working.deckCardSkins[card.id] = idx;
          } else {
            profile.cardSkins[card.id] = idx;
          }
          notify(`Set "${card.name}" foil to ${RARITIES[idx]?.name}!`, "success");
        }

        if (!working.isStarter && profile.customDecks[working.id]) {
          profile.customDecks[working.id].deckSkin = working.deckSkin ?? null;
          profile.customDecks[working.id].deckCardSkins = { ...(working.deckCardSkins || {}) };
        }

        closeCardSkinPopover({ restorePreview: false });
        inspectStudioCard(card, { force: true });
        renderDeckPanel();
        renderGrid();
        await saveProfile();
      });
    });

    popoverEl.onmouseleave = () => {
      if (skinPopoverCard && skinPopoverCard.id === card.id) {
        inspectStudioCard(card, { force: true });
      }
    };
  }

  const onDocMouseDown = (ev) => {
    if (!skinPopoverCard) return;
    if (popoverEl.contains(ev.target) || ev.target.closest(".strip-skin-pill")) return;
    closeCardSkinPopover();
  };
  const onDocKeyDown = (ev) => {
    if (ev.key === "Escape" && skinPopoverCard) {
      sfx.click();
      closeCardSkinPopover();
      return;
    }
    if (ev.defaultPrevented || ev.altKey || ev.metaKey || ev.ctrlKey || skinPopoverCard ||
        document.querySelector("#modal-root > *") || ev.target?.closest?.("input, textarea, [contenteditable=true]")) return;
    const direction = ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : 0;
    if (!direction) return;
    ev.preventDefault();
    if (page + direction < 0 || (page + direction) * PAGE_SIZE >= filtered.length) return;
    sfx.click();
    page += direction;
    renderGrid();
  };
  gridEl.addEventListener("wheel", (ev) => scrollInspectorDescription(inspEl, ev), { passive: false });
  document.addEventListener("mousedown", onDocMouseDown);
  window.addEventListener("keydown", onDocKeyDown);
  listEl.addEventListener("scroll", () => {
    if (skinPopoverCard) closeCardSkinPopover();
  });

  inspectStudioCard(inspectedCard, { force: true });

  function cloneStarterToCustom() {
    if (!working.isStarter) return;
    const st = STARTER_DECKS.find((d) => d.id === working.id);
    const stCover = resolveDeckCoverCard(working, byId, byName, st);
    const newId = `custom_${Date.now()}`;
    working = {
      id: newId,
      name: `${working.name} (Custom)`,
      mainIds: [...working.mainIds],
      fusionIds: [...working.fusionIds],
      coverCardId: stCover?.id || null,
      deckSkin: working.deckSkin ?? null,
      deckCardSkins: { ...(working.deckCardSkins || {}) },
      isStarter: false,
    };
    profile.customDecks[newId] = {
      name: working.name,
      mainIds: [...working.mainIds],
      fusionIds: [...working.fusionIds],
      coverCardId: working.coverCardId,
      deckSkin: working.deckSkin,
      deckCardSkins: { ...working.deckCardSkins },
    };
    currentDeckId = newId;
    root.querySelector("#cur-deck-label").textContent = working.name;
  }

  function countInDeck(cardId) {
    return working.mainIds.filter((x) => x === cardId).length + working.fusionIds.filter((x) => x === cardId).length;
  }

  function getOwnedCount(cardId) {
    if (profile.sandboxUnlockAll) return 3;
    return profile.ownedCards[cardId] || 0;
  }

  function sameCardMultiset(a, b) {
    if (a.length !== b.length) return false;
    const counts = new Map();
    for (const id of a) counts.set(id, (counts.get(id) || 0) + 1);
    for (const id of b) {
      const n = counts.get(id) || 0;
      if (n === 0) return false;
      counts.set(id, n - 1);
    }
    return true;
  }

  function hasUnsavedChanges() {
    const saved = getDeckData(working.id);
    return !sameCardMultiset(working.mainIds, saved.mainIds) || !sameCardMultiset(working.fusionIds, saved.fusionIds);
  }

  function resetDeckToLastSaved() {
    if (!hasUnsavedChanges()) {
      notify("Deck already matches the last saved state.", "info");
      return;
    }
    working = getDeckData(working.id);
    sfx.click();
    renderDeckPanel();
    renderGrid();
    notify(`Reset "${working.name}" to last saved state.`, "info");
  }

  function isExtraDeckCard(card) {
    const ft = (card?.frameType || "").toLowerCase();
    return Boolean(card?.isExtra) || ["fusion", "synchro", "xyz", "link"].includes(ft);
  }

  function addCardToDeck(card) {
    const owned = getOwnedCount(card.id);
    const cur = countInDeck(card.id);
    const activeBan = getActiveBanlist();
    const banLimit = getCardBanLimit(card);
    if (banLimit === 0) {
      notify(`"${card.name}" is Forbidden under ${activeBan.name}. Switch Banlist to OFF in Options to allow.`, "error");
      return;
    }
    if (cur >= banLimit) {
      notify(`"${card.name}" is Limited to ${banLimit} under ${activeBan.name}.`, "error");
      return;
    }
    if (cur >= 3) {
      notify("Maximum 3 copies allowed per deck.", "error");
      return;
    }
    if (!profile.sandboxUnlockAll && cur >= owned) {
      notify(`You own ${owned} copy of ${card.name}. Open Packs or enable Sandbox in Options!`, "error");
      return;
    }
    if (working.isStarter) {
      cloneStarterToCustom();
    }

    const isExtraCard = isExtraDeckCard(card);
    if (isExtraCard) {
      if (working.fusionIds.length >= 15) {
        notify("Extra Deck limit is 15 cards.", "error");
        return;
      }
      working.fusionIds.push(card.id);
    } else {
      if (working.mainIds.length >= 60) {
        notify("Main Deck limit is 60 cards.", "error");
        return;
      }
      working.mainIds.push(card.id);
    }
    sfx.click();
    renderDeckPanel();
    renderGrid();
  }

  function removeCardFromDeck(cardId, isFusion) {
    const primaryArr = isFusion ? working.fusionIds : working.mainIds;
    const secondaryArr = isFusion ? working.mainIds : working.fusionIds;
    let targetArr = primaryArr;
    let idx = targetArr.lastIndexOf(cardId);
    if (idx === -1) {
      targetArr = secondaryArr;
      idx = targetArr.lastIndexOf(cardId);
    }
    if (idx === -1) return;

    if (working.isStarter) {
      notify("Structure Decks are preset. Click '+ NEW' or add a card to customize a copy!", "info");
      return;
    }
    targetArr.splice(idx, 1);
    sfx.click();
    renderDeckPanel();
    renderGrid();
  }

  function renderGrid() {
    const q = filterQuery.toLowerCase().trim();
    filtered = cards.filter((c) => {
      if (c.isToken || c.frameType === "token") return false;
      if (filterOwnedOnly && (profile.ownedCards?.[c.id] || 0) <= 0) return false;
      if (filterBanlistOnly && getCardBanLimit(c) >= 3) return false;
      if (filterUnreleasedOnly && !isUnreleasedCard(c)) return false;
      if (filterFrame === "MONSTER" && (!["normal", "effect", "ritual", "pendulum"].includes(c.frameType))) return false;
      if (filterFrame === "FUSION" && c.frameType !== "fusion") return false;
      if (filterFrame === "SYNCHRO" && c.frameType !== "synchro") return false;
      if (filterFrame === "XYZ" && c.frameType !== "xyz") return false;
      if (filterFrame === "PENDULUM" && !c.isPendulum && c.frameType !== "pendulum") return false;
      if (filterFrame === "LINK" && c.frameType !== "link") return false;
      if (filterFrame === "SPELL" && c.frameType !== "spell") return false;
      if (filterFrame === "TRAP" && c.frameType !== "trap") return false;
      if (filterAttr !== "ALL" && (c.attribute || "").toUpperCase() !== filterAttr) return false;
      if (q) {
        const hit =
          c.name.toLowerCase().includes(q) ||
          (c.altName || "").toLowerCase().includes(q) ||
          (c.desc || "").toLowerCase().includes(q) ||
          String(c.id) === q ||
          String(deckCode(c)) === q;
        if (!hit) return false;
      }
      return true;
    });

    if (filterBanlistOnly) {
      filtered.sort((a, b) => getCardBanLimit(a) - getCardBanLimit(b));
    }

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    page = Math.max(0, Math.min(page, totalPages - 1));
    const slice = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
    pagerEl.textContent = `PAGE ${page + 1} / ${totalPages} (${filtered.length})`;

    gridEl.innerHTML = "";
    for (const c of slice) {
      const owned = getOwnedCount(c.id);
      const inDeck = countInDeck(c.id);
      const hd = createHdCard(c, {
        size: "grid",
        tilt: true,
        skin: resolveCardSkin(c, { profile, deck: working, side: 0 }),
        badge: profile.sandboxUnlockAll ? (inDeck ? `${inDeck}/3` : "") : `${inDeck}/${owned}`,
        onInspect: (card) => hover.enter(hd, () => inspectStudioCard(card)),
      });
      const banLimit = getCardBanLimit(c);
      if (banLimit < 3) {
        if (banLimit === 0) hd.classList.add("is-banned-card");
        const bEl = document.createElement("span");
        bEl.className = `ban-badge ban-${banLimit}`;
        if (banLimit === 0) {
          bEl.innerHTML = BAN_FORBIDDEN_SVG;
          bEl.title = "Forbidden (Banned — 0 allowed)";
        } else {
          bEl.textContent = String(banLimit);
          bEl.title = banLimit === 1 ? "Limited (Max 1)" : "Semi-Limited (Max 2)";
        }
        hd.appendChild(bEl);
      }
      hd.addEventListener("click", () => addCardToDeck(c));
      hd.addEventListener("contextmenu", (ev) => {
        ev.preventDefault();
        removeCardFromDeck(c.id, isExtraDeckCard(c));
      });
      gridEl.appendChild(hd);
    }
  }

  function renderDeckPanel() {
    root.querySelector("#cur-deck-label").textContent = working.name;
    const renameBtn = root.querySelector("#btn-rename-deck");
    const deleteBtn = root.querySelector("#btn-delete-deck");
    const deckSkinLabel = root.querySelector("#deck-skin-label");
    const headerBanner = root.querySelector("#deck-header-banner");
    const headerThumb = root.querySelector("#deck-header-thumb");
    if (renameBtn) renameBtn.disabled = working.isStarter;
    if (deleteBtn) deleteBtn.disabled = working.isStarter;
    if (deckSkinLabel) {
      if (working.deckSkin !== null && working.deckSkin !== undefined) {
        deckSkinLabel.textContent = `FOIL: ${RARITIES[working.deckSkin]?.label || "CUSTOM"}`;
      } else if (Object.keys(working.deckCardSkins || {}).length > 0) {
        deckSkinLabel.textContent = "FOIL: RANDOM";
      } else {
        deckSkinLabel.textContent = "FOIL: DEFAULT";
      }
    }

    const mainCards = working.mainIds.map((id) => byId.get(id)).filter(Boolean);
    const fusionCards = working.fusionIds.map((id) => byId.get(id)).filter(Boolean);
    const monCount = mainCards.filter((c) => c.atk !== null && c.atk !== undefined).length;
    const spellCount = mainCards.filter((c) => c.frameType === "spell").length;
    const trapCount = mainCards.filter((c) => c.frameType === "trap").length;
    const totalMain = Math.max(1, monCount + spellCount + trapCount);
    const valid = mainCards.length >= 40 && mainCards.length <= 60;
    const stMatch = working.isStarter ? STARTER_DECKS.find((d) => d.id === working.id) : null;
    const coverCard = resolveDeckCoverCard(working, byId, byName, stMatch);
    const activeCoverId = coverCard?.id || null;

    if (headerBanner && coverCard) {
      headerBanner.style.setProperty("--cover-bg", `url("${artCropUrl(coverCard)}")`);
    }
    if (headerThumb) {
      if (coverCard) {
        headerThumb.src = artCropUrl(coverCard);
        headerThumb.classList.remove("hidden");
      } else {
        headerThumb.classList.add("hidden");
      }
    }

    const groupCounts = (ids, isFusion) => {
      const map = new Map();
      for (const id of ids) map.set(id, (map.get(id) || 0) + 1);
      return [...map.entries()].map(([id, cnt]) => ({ card: byId.get(id), cnt, isFusion })).filter((x) => x.card);
    };

    const rows = [...groupCounts(working.mainIds, false), ...groupCounts(working.fusionIds, true)];
    const activeBan = getActiveBanlist();
    const violations = activeBan ? rows.filter((r) => r.cnt > getCardBanLimit(r.card)) : [];
    const banPillHtml = activeBan
      ? `<div class="deck-ban-pill ${violations.length ? "illegal" : "legal"}" title="${
          violations.length
            ? escapeHtml("Violations: " + violations.map((v) => v.card.name).join(", "))
            : escapeHtml(`Legal for ${activeBan.name}`)
        }">${escapeHtml(activeBan.name)}: ${violations.length ? `${violations.length} VIOLATION${violations.length > 1 ? "S" : ""}` : "LEGAL"}</div>`
      : "";

    const dirty = hasUnsavedChanges();
    summaryEl.innerHTML = `
      <div class="deck-summary-top">
        <div class="deck-count-pill ${valid ? "valid" : "invalid"}">
          MAIN <strong>${mainCards.length}</strong>/40–60 • EXTRA <strong>${fusionCards.length}</strong>
        </div>
        <button type="button" id="btn-reset-deck" class="deck-reset-btn" ${dirty ? "" : "disabled"} title="Revert deck to last saved state">↺ RESET</button>
      </div>
      ${banPillHtml}
      <div class="deck-ratio-bar" title="Monster ${monCount} / Spell ${spellCount} / Trap ${trapCount}">
        <span class="drb-mon" style="width:${(monCount / totalMain) * 100}%"></span>
        <span class="drb-spl" style="width:${(spellCount / totalMain) * 100}%"></span>
        <span class="drb-trp" style="width:${(trapCount / totalMain) * 100}%"></span>
      </div>
      <div class="deck-ratio"><span class="dr-mon">MON <strong>${monCount}</strong></span> • <span class="dr-spl">SPL <strong>${spellCount}</strong></span> • <span class="dr-trp">TRP <strong>${trapCount}</strong></span>${coverCard ? ` • <span class="dr-key">★ ${escapeHtml(coverCard.name)}</span>` : ""}</div>
    `;
    summaryEl.querySelector("#btn-reset-deck").addEventListener("click", resetDeckToLastSaved);

    listEl.innerHTML = "";
    for (const row of rows) {
      const item = document.createElement("div");
      const frame = row.card.frameType || "normal";
      const isCover = row.card.id === activeCoverId;
      const skinIdx = resolveCardSkin(row.card, { profile, deck: working, side: 0 });
      const banLimit = getCardBanLimit(row.card);
      const isViolation = activeBan && row.cnt > banLimit;
      item.className = `deck-strip-row frame-${frame}${isViolation ? " ban-violation" : ""}`;
      item.innerHTML = `
        <button type="button" class="strip-cover-btn ${isCover ? "is-cover" : ""}" title="${working.isStarter ? "Key Card (Starter preset)" : "Pin as Deck Key Card"}">★</button>
        <img class="strip-thumb" src="${artCropUrl(row.card)}" alt="" loading="lazy" />
        <span class="strip-name">${row.isFusion ? "[EX] " : ""}${escapeHtml(row.card.name)}</span>
        ${banLimit === 0
          ? `<span class="strip-ban-badge ban-0" title="Forbidden (Banned)">${BAN_FORBIDDEN_SVG}</span>`
          : (banLimit < 3 ? `<span class="strip-ban-badge ban-${banLimit}" title="Limited: max ${banLimit}">${banLimit}</span>` : "")}
        <button type="button" class="strip-skin-pill skin-pill-${skinIdx}" title="Click to change foil skin (${escapeHtml(RARITIES[skinIdx]?.name || "Common")})">${RARITIES[skinIdx]?.short || "C"}</button>
        <span class="strip-cnt">×${row.cnt}</span>
      `;
      item.querySelector(".strip-cover-btn").addEventListener("click", async (ev) => {
        ev.stopPropagation();
        sfx.click();
        if (working.isStarter) {
          notify("Structure Decks are preset. Click '+ NEW' or add a card to customize Key Card!", "info");
          return;
        }
        working.coverCardId = row.card.id;
        if (profile.customDecks[working.id]) {
          profile.customDecks[working.id].coverCardId = row.card.id;
        }
        renderDeckPanel();
        await saveProfile();
        notify(`Key Card set to "${row.card.name}"!`, "success");
      });
      item.querySelector(".strip-skin-pill").addEventListener("click", (ev) => {
        ev.stopPropagation();
        sfx.click();
        openCardSkinPopover(row.card, ev.currentTarget);
      });
      item.addEventListener("mouseenter", () => hover.enter(item, () => inspectStudioCard(row.card)));
      item.addEventListener("click", () => removeCardFromDeck(row.card.id, row.isFusion));
      item.addEventListener("contextmenu", (ev) => {
        ev.preventDefault();
        removeCardFromDeck(row.card.id, row.isFusion);
      });
      listEl.appendChild(item);
    }
  }

  function openRenameDeckModal(targetId) {
    const cd = profile.customDecks?.[targetId];
    if (!cd) {
      notify("Structure Decks cannot be renamed.", "info");
      return;
    }
    const modalRoot = document.getElementById("modal-root");
    modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="game-modal" style="max-width:460px;">
          <div class="modal-tag">RENAME DECK</div>
          <h3>ENTER NEW DECK NAME</h3>
          <input id="rename-deck-input" class="game-input" type="text" value="${escapeHtml(cd.name)}" maxlength="48" style="width:100%;margin:12px 0;" />
          <div class="modal-footer">
            <button id="btn-rename-confirm" class="blade-btn blade-gold">SAVE NAME</button>
            <button id="btn-rename-cancel" class="blade-btn blade-dark">CANCEL</button>
          </div>
        </div>
      </div>
    `;
    const input = modalRoot.querySelector("#rename-deck-input");
    input.focus();
    input.select();
    const doSave = async () => {
      const nextName = (input.value || "").trim();
      if (!nextName) {
        notify("Deck name cannot be empty.", "error");
        return;
      }
      cd.name = nextName;
      if (working.id === targetId) working.name = nextName;
      modalRoot.innerHTML = "";
      renderDeckPanel();
      await saveProfile();
      sfx.activateSpell();
      notify(`Deck renamed to "${nextName}"!`, "success");
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") doSave();
    });
    modalRoot.querySelector("#btn-rename-confirm").addEventListener("click", doSave);
    modalRoot.querySelector("#btn-rename-cancel").addEventListener("click", () => {
      sfx.click();
      modalRoot.innerHTML = "";
    });
  }

  function openDeleteDeckModal(target, onDeleted) {
    const ids = [...new Set(Array.isArray(target) ? target : [target])]
      .filter(id => Object.hasOwn(profile.customDecks, id));
    if (!ids.length) return;
    const names = ids.map(id => profile.customDecks[id].name);
    const modalRoot = document.getElementById("modal-root");
    const previous = document.activeElement;
    const picker = modalRoot.querySelector(".studio-picker")?.parentElement;
    if (picker) picker.inert = true;
    const overlay = document.createElement("div");
    overlay.className = "modal-backdrop";
    overlay.innerHTML = `
      <div class="game-modal deck-delete-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-heading">
        <div class="modal-tag">CONFIRM DELETE</div>
        <h3 id="delete-heading">DELETE ${ids.length === 1 ? "THIS DECK" : ids.length + " DECKS"}?</h3>
        <ul>${names.map(name => `<li>${escapeHtml(name)}</li>`).join("")}</ul>
        <p>This action is permanent. Cards in your Trunk will stay safe.</p>
        <div class="modal-footer">
          <button id="btn-del-confirm" class="blade-btn blade-danger">DELETE${ids.length > 1 ? " (" + ids.length + ")" : ""}</button>
          <button id="btn-del-cancel" class="blade-btn blade-dark">CANCEL</button>
        </div>
      </div>`;
    modalRoot.append(overlay);
    const cancel = overlay.querySelector("#btn-del-cancel");
    const confirm = overlay.querySelector("#btn-del-confirm");
    const close = () => {
      overlay.remove();
      if (picker) picker.inert = false;
      previous?.focus({ preventScroll: true });
    };
    cancel.focus();
    cancel.onclick = close;
    overlay.onkeydown = e => {
      if (e.key === "Escape") cancel.click();
      if (e.key === "Tab") {
        e.preventDefault();
        (document.activeElement === cancel ? confirm : cancel).focus();
      }
    };
    confirm.onclick = async () => {
      cancel.disabled = confirm.disabled = true;
      const oldDecks = profile.customDecks;
      const oldActive = profile.activeDeckId;
      profile.customDecks = { ...oldDecks };
      for (const id of ids) delete profile.customDecks[id];
      if (ids.includes(oldActive)) {
        profile.activeDeckId = Object.entries(profile.customDecks)
          .find(([, d]) => d.mainIds?.length >= 40)?.[0] || STARTER_DECKS[0].id;
      }
      try {
        if (await saveProfile() === false) throw new Error("Save failed");
      } catch {
        profile.customDecks = oldDecks;
        profile.activeDeckId = oldActive;
        cancel.disabled = confirm.disabled = false;
        notify("Could not save deck changes. Please try again.", "error");
        return;
      }
      if (ids.includes(working.id)) {
        currentDeckId = profile.activeDeckId || STARTER_DECKS[0].id;
        working = getDeckData(currentDeckId);
      }
      close();
      renderDeckPanel();
      renderGrid();
      onDeleted?.();
      sfx.click();
      notify(ids.length === 1 ? `Deleted "${names[0]}".` : `Deleted ${ids.length} decks.`, "info");
    };
  }

  function openDeckPickerModal() {
    const modalRoot = document.getElementById("modal-root");
    modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="game-modal studio-picker" role="dialog" aria-modal="true" aria-label="Select deck">
          <div class="modal-tag">SELECT DECK</div>
          <h3>STRUCTURE &amp; CUSTOM DECKS</h3>
          <input id="dp-search" class="game-input" type="text" placeholder="Search decks by name..." aria-label="Search decks by name" autocomplete="off">
          <div class="deck-picker-grid" id="deck-picker-list"></div>
          <div class="modal-footer">
            <button id="dp-bulk" class="blade-btn blade-danger" hidden></button>
            <button id="dp-select" class="blade-btn blade-gold">SELECT</button>
            <button id="btn-close-dpick" class="blade-btn blade-dark">CANCEL</button>
          </div>
        </div>
      </div>`;
    const picker = modalRoot.querySelector(".studio-picker");
    const list = picker.querySelector("#deck-picker-list");
    const search = picker.querySelector("#dp-search");
    const select = picker.querySelector("#dp-select");
    const bulk = picker.querySelector("#dp-bulk");
    const selected = new Set();
    let multi = false;
    function syncButtons() {
      select.textContent = multi ? "DONE" : "SELECT";
      select.disabled = !Object.keys(profile.customDecks).length;
      bulk.hidden = !multi;
      bulk.textContent = `DELETE (${selected.size})`;
      bulk.disabled = !selected.size;
    }
    function refresh(resetScroll = false) {
      const top = resetScroll ? 0 : list.scrollTop;
      const query = search.value.trim().toLowerCase();
      list.replaceChildren();
      function add(id, deck, custom) {
        if (!deck.name.toLowerCase().includes(query)) return;
        const cover = custom ? resolveDeckCoverCard(deck, byId, byName) : resolveDeckCoverCard(null, byId, byName, deck);
        const sub = custom ? `Custom (${deck.mainIds?.length || 0} Main / ${deck.fusionIds?.length || 0} Extra)`
          : `Structure Deck (${deck.mainNames.length} Main)`;
        const row = document.createElement("div");
        row.className = "deck-pick-option with-thumb";
        row.classList.toggle("active", !multi && working.id === id);
        row.innerHTML = `
          <button class="dp-open" type="button">
            ${cover ? `<img class="deck-pick-thumb" src="${artCropUrl(cover)}" alt="" loading="lazy">` : ""}
            <span class="deck-pick-meta"><strong>${escapeHtml(deck.name)}</strong><span>${sub}</span></span>
          </button>
          ${custom && !multi ? '<button class="blade-btn blade-danger btn-xs dp-delete">DEL</button>' : ""}`;
        const open = row.querySelector(".dp-open");
        open.title = deck.name;
        if (multi) open.setAttribute("aria-pressed", String(selected.has(id)));
        open.onclick = () => {
          sfx.click();
          if (multi) {
            if (selected.has(id)) selected.delete(id);
            else selected.add(id);
            open.setAttribute("aria-pressed", String(selected.has(id)));
            syncButtons();
            return;
          }
          currentDeckId = id;
          working = getDeckData(id);
          modalRoot.replaceChildren();
          renderDeckPanel();
          renderGrid();
          inspectStudioCard(inspectedCard);
        };
        const del = row.querySelector(".dp-delete");
        if (del) {
          del.setAttribute("aria-label", "Delete " + deck.name);
          del.onclick = () => openDeleteDeckModal(id, afterDelete);
        }
        list.append(row);
      }
      if (!multi) for (const st of STARTER_DECKS) add(st.id, st, false);
      for (const [id, deck] of Object.entries(profile.customDecks)) if (deck) add(id, deck, true);
      if (!list.childElementCount) list.innerHTML = '<p class="dp-empty">No matching decks</p>';
      list.scrollTop = top;
      syncButtons();
    }
    function afterDelete() {
      selected.clear();
      multi = false;
      refresh();
      search.focus();
    }
    search.oninput = () => refresh(true);
    select.onclick = () => {
      selected.clear();
      multi = !multi;
      refresh();
    };
    bulk.onclick = () => openDeleteDeckModal([...selected], afterDelete);
    const cancel = picker.querySelector("#btn-close-dpick");
    cancel.onclick = () => modalRoot.replaceChildren();
    picker.onkeydown = e => {
      if (e.key === "Escape") (multi ? select : cancel).click();
    };
    refresh();
    search.focus();
  }

  function openImportDeckModal() {
    const modalRoot = document.getElementById("modal-root");
    const customCount = Object.keys(profile.customDecks || {}).length;
    const defaultName = `Imported Deck ${customCount + 1}`;
    let nameTouched = false;
    let lastParsed = null;
    let ocgFetchStarted = false;
    let activeTab = "ydk";

    const tabHints = {
      ydk: {
        desc: "Drop or choose a <code>.ydk</code> file from YGOPRODeck / EDOPro / Master Duel Meta, or paste raw passcodes below.",
        placeholder: "#main\n46986414\n24094653\n...\n#extra\n...",
      },
      ydke: {
        desc: "Paste a <code>ydke://...</code> deck URI copied from YGOPRODeck (More... -> YDKE) or EDOPro.",
        placeholder: "ydke://...",
      },
      text: {
        desc: "Paste plain-text card lists (e.g. <code>3x Ash Blossom &amp; Joyous Spring</code>, <code>2 D.D. Crow</code>, <code>Extra Deck:</code>).",
        placeholder: "3x Ash Blossom & Joyous Spring\n2x Maxx \"C\"\n1x Monster Reborn\nExtra Deck:\n1x Baronne de Fleur",
      },
    };

    modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="game-modal wide-modal import-modal">
          <div class="modal-tag">IMPORT DECK</div>
          <h3>IMPORT FROM .YDK, YDKE:// OR TEXT LIST</h3>

          <div class="game-tab-strip import-tabs" id="imp-tabs">
            <button type="button" class="gtab active" data-itab="ydk">.YDK / FILE</button>
            <button type="button" class="gtab" data-itab="ydke">YDKE://</button>
            <button type="button" class="gtab" data-itab="text">TEXT LIST</button>
          </div>

          <p class="import-hint" id="imp-tab-hint">${tabHints.ydk.desc}</p>

          <div class="import-row">
            <input id="imp-deck-name" class="game-input" type="text" value="${escapeHtml(defaultName)}" placeholder="Deck name..." />
            <button id="btn-imp-file" class="blade-btn blade-dark btn-xs" type="button">CHOOSE .YDK / .TXT</button>
            <input id="imp-file-input" type="file" accept=".ydk,.txt,.ydke" hidden />
          </div>

          <div class="import-input-stage">
            <textarea id="imp-raw-text" class="import-textarea" placeholder="${escapeHtml(tabHints.ydk.placeholder)}"></textarea>
          </div>

          <div id="imp-preview" class="import-preview-box hidden"></div>

          <div class="modal-footer">
            <button id="btn-imp-confirm" class="blade-btn blade-gold" disabled>IMPORT &amp; EQUIP</button>
            <button id="btn-imp-cancel" class="blade-btn blade-dark">CANCEL</button>
          </div>
        </div>
      </div>
    `;

    const nameInput = modalRoot.querySelector("#imp-deck-name");
    const fileBtn = modalRoot.querySelector("#btn-imp-file");
    const fileInput = modalRoot.querySelector("#imp-file-input");
    const hintEl = modalRoot.querySelector("#imp-tab-hint");
    const textarea = modalRoot.querySelector("#imp-raw-text");
    const previewEl = modalRoot.querySelector("#imp-preview");
    const confirmBtn = modalRoot.querySelector("#btn-imp-confirm");

    modalRoot.querySelectorAll("#imp-tabs .gtab").forEach((tab) => {
      tab.addEventListener("click", () => {
        sfx.click();
        modalRoot.querySelectorAll("#imp-tabs .gtab").forEach((b) => b.classList.remove("active"));
        tab.classList.add("active");
        activeTab = tab.dataset.itab;
        hintEl.innerHTML = tabHints[activeTab].desc;
        textarea.placeholder = tabHints[activeTab].placeholder;
      });
    });

    const buildThumbGridHtml = (res) => {
      const grouped = [];
      const addGroup = (ids, isEx) => {
        const counts = new Map();
        for (const id of ids) counts.set(id, (counts.get(id) || 0) + 1);
        for (const [id, cnt] of counts.entries()) {
          const card = byId.get(id);
          if (card) grouped.push({ card, cnt, isEx });
        }
      };
      addGroup(res.mainIds, false);
      addGroup(res.fusionIds, true);
      if (!grouped.length) return "";
      const cardsHtml = grouped
        .map(
          ({ card, cnt, isEx }) => `
            <div class="imp-thumb-item" title="${escapeHtml(card.name)}">
              <img src="${artCropUrl(card)}" alt="${escapeHtml(card.name)}" loading="lazy" />
              ${isEx ? `<span class="imp-thumb-ex">EX</span>` : ""}
              ${cnt > 1 ? `<span class="imp-thumb-cnt">×${cnt}</span>` : ""}
            </div>
          `
        )
        .join("");
      return `<div class="imp-thumb-grid">${cardsHtml}</div>`;
    };

    const refreshPreview = async () => {
      const txt = textarea.value || "";
      if (!txt.trim()) {
        lastParsed = null;
        confirmBtn.disabled = true;
        previewEl.classList.add("hidden");
        previewEl.innerHTML = "";
        return;
      }

      previewEl.classList.remove("hidden");
      let res = parseDeckInput(txt, deckResolver, cachedOcgCardsMap);
      if (res.unresolvedCodes.length > 0 && !cachedOcgCardsMap && !ocgFetchStarted) {
        ocgFetchStarted = true;
        previewEl.innerHTML = `<span class="imp-empty">Resolving alternate passcodes...</span>`;
        const map = await ensureOcgCardsMap();
        res = parseDeckInput(textarea.value || "", deckResolver, map);
      }

      lastParsed = res;
      const total = res.mainCount + res.extraCount;
      confirmBtn.disabled = total === 0;
      confirmBtn.textContent = res.mainCount >= 40 ? "IMPORT & EQUIP" : "SAVE DRAFT DECK";

      const mainOk = res.mainCount >= 40 && res.mainCount <= 60;
      const notes = [];
      if (res.sideSkipped > 0) notes.push(`Side Deck skipped (${res.sideSkipped})`);
      if (res.cappedCopies > 0) notes.push(`${res.cappedCopies} over 3-copy limit trimmed`);
      if (res.trimmedMain > 0) notes.push(`${res.trimmedMain} over 60 Main limit trimmed`);
      if (res.trimmedExtra > 0) notes.push(`${res.trimmedExtra} over 15 Extra limit trimmed`);
      if (res.mainCount > 0 && res.mainCount < 40) notes.push("Main < 40 (saved as draft to edit)");

      const missingHtml = res.notFound.length
        ? `<div class="import-missing-list"><strong>Unmatched (${res.notFound.length}):</strong> ${res.notFound.map((n) => `<span>${escapeHtml(n)}</span>`).join(", ")}</div>`
        : "";

      previewEl.innerHTML = `
        <div class="imp-stats-line">
          <span class="imp-fmt-pill">${escapeHtml(res.format)}</span>
          <span class="${mainOk ? "imp-ok" : "imp-warn"}">Main: <strong>${res.mainCount}</strong>/40–60</span>
          <span class="imp-ok">Extra: <strong>${res.extraCount}</strong>/15</span>
          ${res.notFound.length === 0 && total > 0 ? `<span class="imp-ok">All cards matched!</span>` : ""}
        </div>
        ${notes.length ? `<div class="imp-notes">${escapeHtml(notes.join(" • "))}</div>` : ""}
        ${buildThumbGridHtml(res)}
        ${missingHtml}
      `;
    };

    const loadFileObject = async (file) => {
      if (!file) return;
      const text = await file.text();
      textarea.value = text;
      if (!nameTouched && file.name) {
        nameInput.value = file.name.replace(/\.(ydk|txt|ydke)$/i, "") || defaultName;
      }
      await refreshPreview();
    };

    nameInput.addEventListener("input", () => {
      nameTouched = true;
    });
    fileBtn.addEventListener("click", () => {
      sfx.click();
      fileInput.click();
    });
    fileInput.addEventListener("change", () => {
      if (fileInput.files?.[0]) loadFileObject(fileInput.files[0]);
    });
    textarea.addEventListener("input", () => {
      refreshPreview();
    });
    const bindDropTarget = (el) => {
      el.addEventListener("dragover", (ev) => {
        ev.preventDefault();
        el.classList.add("is-dragover");
      });
      el.addEventListener("dragleave", () => {
        el.classList.remove("is-dragover");
      });
      el.addEventListener("drop", (ev) => {
        ev.preventDefault();
        el.classList.remove("is-dragover");
        const file = ev.dataTransfer?.files?.[0];
        if (file) loadFileObject(file);
      });
    };
    bindDropTarget(textarea);

    confirmBtn.addEventListener("click", async () => {
      if (!lastParsed || (lastParsed.mainCount + lastParsed.extraCount) === 0) return;
      const newId = `custom_${Date.now()}`;
      const deckName = (nameInput.value || "").trim() || defaultName;
      const autoCover = resolveDeckCoverCard(
        { mainIds: lastParsed.mainIds, fusionIds: lastParsed.fusionIds },
        byId,
        byName
      );
      if (!profile.customDecks) profile.customDecks = {};
      profile.customDecks[newId] = {
        name: deckName,
        mainIds: [...lastParsed.mainIds],
        fusionIds: [...lastParsed.fusionIds],
        coverCardId: autoCover?.id || null,
      };
      if (lastParsed.mainIds.length >= 40) {
        profile.activeDeckId = newId;
      }
      currentDeckId = newId;
      working = getDeckData(newId);
      modalRoot.innerHTML = "";
      renderDeckPanel();
      renderGrid();
      await saveProfile();
      sfx.activateSpell();
      if (lastParsed.mainIds.length >= 40) {
        notify(`Imported & equipped "${deckName}" (${lastParsed.mainCount} Main, ${lastParsed.extraCount} Extra)!`, "success");
      } else {
        notify(`Saved draft "${deckName}" (${lastParsed.mainCount}/40 Main). Add ${40 - lastParsed.mainCount} more cards to equip.`, "info");
      }
    });

    modalRoot.querySelector("#btn-imp-cancel").addEventListener("click", () => {
      sfx.click();
      modalRoot.innerHTML = "";
    });
  }

  renderDeckPanel();
  renderGrid();

  let searchTimer = null;
  root.querySelector("#trunk-search").addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.isComposing) {
      clearTimeout(searchTimer);
      filterQuery = e.target.value;
      page = 0;
      renderGrid();
      e.target.blur();
    }
  });
  root.querySelector("#trunk-search").addEventListener("input", (e) => {
    const val = e.target.value;
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      filterQuery = val;
      page = 0;
      renderGrid();
    }, 60);
  });
  root.querySelectorAll("#frame-tabs .gtab").forEach((btn) => {
    btn.addEventListener("click", () => {
      sfx.click();
      root.querySelectorAll("#frame-tabs .gtab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      filterFrame = btn.dataset.frame;
      page = 0;
      renderGrid();
    });
  });
  root.querySelectorAll("#attr-tabs .gtab").forEach((btn) => {
    btn.addEventListener("click", () => {
      sfx.click();
      root.querySelectorAll("#attr-tabs .gtab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      filterAttr = btn.dataset.attr;
      page = 0;
      renderGrid();
    });
  });
  const ownedTabs = root.querySelectorAll("#owned-mode-tabs [data-owned-mode]");
  const unreleasedBtn = root.querySelector("#btn-unreleased-filter");
  let beforeBanFilter = null;

  function syncPoolTabs() {
    ownedTabs.forEach(btn => btn.classList.toggle("active", btn.dataset.ownedMode === (filterOwnedOnly ? "owned" : "all")));
    unreleasedBtn?.classList.toggle("active", filterUnreleasedOnly);
  }

  function setBanFilter(enabled) {
    // Match Gallery's full card pool without changing ownership or deck limits.
    if (enabled) {
      beforeBanFilter ??= { owned: filterOwnedOnly, unreleased: filterUnreleasedOnly };
      filterOwnedOnly = false;
      filterUnreleasedOnly = false;
    } else if (beforeBanFilter) {
      filterOwnedOnly = beforeBanFilter.owned;
      filterUnreleasedOnly = beforeBanFilter.unreleased;
      beforeBanFilter = null;
    }
    filterBanlistOnly = enabled;
    syncPoolTabs();
    syncBanlistControlUi();
    page = 0;
    renderGrid();
  }

  ownedTabs.forEach((btn) => {
    btn.addEventListener("click", () => {
      sfx.click();
      filterOwnedOnly = btn.dataset.ownedMode === "owned";
      beforeBanFilter = null;
      syncPoolTabs();
      page = 0;
      renderGrid();
    });
  });
  const banWrap = root.querySelector("#ban-split-wrap");
  const banUnifiedBtn = root.querySelector("#btn-banlist-unified");
  const banFilterBtn = root.querySelector("#btn-banlist-filter");
  const banFilterText = root.querySelector("#ban-filter-text");
  const banModeBtn = root.querySelector("#btn-banlist-mode");
  const banModeLabel = root.querySelector("#ban-mode-label");
  const banModeMenu = root.querySelector("#ban-mode-menu");

  const syncBanlistControlUi = () => {
    const mode = getBanMode();
    const active = getActiveBanlist();
    const cnt = active ? playableCards.filter((c) => getCardBanLimit(c) < 3).length : 0;
    if (banFilterText) {
      banFilterText.textContent = mode === "OFF" ? "BAN / LIM" : `BAN / LIM (${cnt})`;
    }
    if (banUnifiedBtn) {
      banUnifiedBtn.classList.toggle("active", filterBanlistOnly && mode !== "OFF");
      banUnifiedBtn.classList.toggle("is-off", mode === "OFF");
    }
    if (banFilterBtn) {
      banFilterBtn.title = active
        ? `Filter Forbidden & Limited cards (${active.name})`
        : "Banlist is OFF — select TCG or OCG";
    }
    if (banModeLabel) banModeLabel.textContent = mode;
    banModeMenu?.querySelectorAll(".ban-mode-opt").forEach((b) => {
      b.classList.toggle("active", b.dataset.bmode === mode);
    });
  };
  syncBanlistControlUi();

  const onDocBanClick = (ev) => {
    if (banWrap && !banWrap.contains(ev.target)) {
      banModeMenu?.classList.add("hidden");
    }
  };
  document.addEventListener("click", onDocBanClick);

  banFilterBtn?.addEventListener("click", (e) => {
    sfx.click();
    if (getBanMode() === "OFF") {
      e.stopPropagation();
      banModeMenu?.classList.toggle("hidden");
      return;
    }
    setBanFilter(!filterBanlistOnly);
  });

  banModeBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    sfx.click();
    banModeMenu?.classList.toggle("hidden");
  });

  banModeMenu?.querySelectorAll(".ban-mode-opt").forEach((opt) => {
    opt.addEventListener("click", async () => {
      sfx.click();
      const mode = opt.dataset.bmode;
      if (!profile.settings) profile.settings = {};
      profile.settings.banlist = mode;
      banModeMenu.classList.add("hidden");
      setBanFilter(mode !== "OFF");
      renderDeckPanel();
      await saveProfile();
      notify(`Banlist set to ${mode}`, "success");
    });
  });
  unreleasedBtn?.addEventListener("click", () => {
    sfx.click();
    beforeBanFilter = null;
    filterUnreleasedOnly = !filterUnreleasedOnly;
    if (filterUnreleasedOnly && filterOwnedOnly) {
      const hasOwnedUnreleased = playableCards.some(
        (c) => isUnreleasedCard(c) && (profile.ownedCards?.[c.id] || 0) > 0
      );
      if (!hasOwnedUnreleased) filterOwnedOnly = false;
    }
    syncPoolTabs();
    page = 0;
    renderGrid();
  });
  root.querySelector("#btn-prev-page").addEventListener("click", () => {
    if (page > 0) {
      page--;
      renderGrid();
    }
  });
  root.querySelector("#btn-next-page").addEventListener("click", () => {
    page++;
    renderGrid();
  });
  root.querySelector("#btn-pick-deck").addEventListener("click", () => {
    sfx.click();
    openDeckPickerModal();
  });
  root.querySelector("#btn-import-deck").addEventListener("click", () => {
    sfx.click();
    openImportDeckModal();
  });
  root.querySelector("#btn-export-deck").addEventListener("click", async () => {
    sfx.click();
    const ydk = exportDeckToYdk(working, byId);
    const filename = `${(working.name || "deck").replace(/[\\/:*?"<>|]+/g, "_")}.ydk`;

    if (typeof window.showSaveFilePicker === "function") {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: filename,
          types: [{ description: "Yu-Gi-Oh! Deck (.ydk)", accept: { "text/plain": [".ydk"] } }],
        });
        const writable = await handle.createWritable();
        await writable.write(ydk);
        await writable.close();
        notify(`Exported "${handle.name}"!`, "success");
        return;
      } catch (err) {
        if (err?.name === "AbortError") return;
      }
    }

    const blob = new Blob([ydk], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify(`Exported "${filename}" to Downloads folder.`, "success");
  });
  root.querySelector("#btn-rename-deck").addEventListener("click", () => {
    sfx.click();
    openRenameDeckModal(working.id);
  });
  root.querySelector("#btn-delete-deck").addEventListener("click", () => {
    sfx.click();
    openDeleteDeckModal(working.id);
  });
  function openDeckSkinModal() {
    const modalRoot = document.getElementById("modal-root");
    const isRand = (working.deckSkin === null || working.deckSkin === undefined) && Object.keys(working.deckCardSkins || {}).length > 0;
    const isDef = (working.deckSkin === null || working.deckSkin === undefined) && !isRand;

    modalRoot.innerHTML = `
      <div class="modal-backdrop">
        <div class="game-modal" style="max-width:520px;">
          <div class="modal-tag">DECK FOIL SKIN</div>
          <h3>CHOOSE DECK SKIN FOR "${escapeHtml(working.name)}"</h3>
          <p style="color:var(--text-muted);font-size:12px;margin:6px 0 12px;">Apply one foil style to every card in this deck, or use Default (per-card skins / original rarity).</p>
          <div class="skin-picker-grid" id="deck-skin-options">
            <button type="button" class="skin-pick-opt ${isDef ? "active" : ""}" data-dskin="default">
              <strong>DEFAULT</strong>
              <span>Per-card / Original Rarity</span>
            </button>
            ${RARITIES.map((r) => `
              <button type="button" class="skin-pick-opt ${working.deckSkin === r.id ? "active" : ""}" data-dskin="${r.id}">
                <strong>${r.label}</strong>
                <span>${r.short} • ${escapeHtml(r.name)}</span>
              </button>
            `).join("")}
          </div>
          <div class="modal-footer">
            <button id="btn-close-dskin" class="blade-btn blade-dark">CLOSE</button>
          </div>
        </div>
      </div>
    `;

    modalRoot.querySelectorAll("[data-dskin]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        sfx.click();
        const val = btn.dataset.dskin;
        if (working.isStarter) cloneStarterToCustom();
        if (val === "default") {
          working.deckSkin = null;
          working.deckCardSkins = {};
        } else {
          working.deckSkin = Number(val);
        }
        if (profile.customDecks[working.id]) {
          profile.customDecks[working.id].deckSkin = working.deckSkin;
          profile.customDecks[working.id].deckCardSkins = { ...(working.deckCardSkins || {}) };
        }
        modalRoot.innerHTML = "";
        renderDeckPanel();
        renderGrid();
        inspectStudioCard(inspectedCard);
        await saveProfile();
        notify(
          working.deckSkin === null
            ? `Deck skin reset to Default.`
            : `Applied ${RARITIES[working.deckSkin]?.name} skin to "${working.name}"!`,
          "success"
        );
      });
    });

    modalRoot.querySelector("#btn-close-dskin").addEventListener("click", () => {
      sfx.click();
      modalRoot.innerHTML = "";
    });
  }

  root.querySelector("#btn-deck-skin").addEventListener("click", () => {
    sfx.click();
    openDeckSkinModal();
  });

  root.querySelector("#btn-random-skins").addEventListener("click", async () => {
    if (working.isStarter) cloneStarterToCustom();
    const coverCardId = working.coverCardId || resolveDeckCoverCard(working, byId, byName)?.id || null;
    working.coverCardId = coverCardId;
    working.deckSkin = null;
    working.deckCardSkins = randomizeDeckSkins(working, byId);
    if (profile.customDecks[working.id]) {
      profile.customDecks[working.id].coverCardId = coverCardId;
      profile.customDecks[working.id].deckSkin = null;
      profile.customDecks[working.id].deckCardSkins = { ...working.deckCardSkins };
    }
    renderDeckPanel();
    renderGrid();
    inspectStudioCard(inspectedCard);
    await saveProfile();
    sfx.activateSpell();
    notify(`Randomized foil skins for "${working.name}" based on Key & Boss cards!`, "success");
  });

  root.querySelector("#btn-new-custom").addEventListener("click", async () => {
    const newId = `custom_${Date.now()}`;
    const name = `Custom Deck ${Object.keys(profile.customDecks || {}).length + 1}`;
    const stMatch = working.isStarter ? STARTER_DECKS.find((d) => d.id === working.id) : null;
    const coverCardId = working.coverCardId || resolveDeckCoverCard(working, byId, byName, stMatch)?.id || null;
    profile.customDecks[newId] = {
      name,
      mainIds: [...working.mainIds],
      fusionIds: [...working.fusionIds],
      coverCardId,
      deckSkin: working.deckSkin ?? null,
      deckCardSkins: { ...(working.deckCardSkins || {}) },
    };
    currentDeckId = newId;
    working = getDeckData(newId);
    renderDeckPanel();
    await saveProfile();
    notify(`Created ${name}!`, "success");
  });
  root.querySelector("#btn-set-active").addEventListener("click", async () => {
    if (working.mainIds.length < 40) {
      notify(`Deck needs at least 40 Main cards (${working.mainIds.length}/40).`, "error");
      return;
    }
    if (!working.isStarter) {
      const coverCardId = working.coverCardId || resolveDeckCoverCard(working, byId, byName)?.id || null;
      working.coverCardId = coverCardId;
      profile.customDecks[working.id] = {
        name: working.name,
        mainIds: [...working.mainIds],
        fusionIds: [...working.fusionIds],
        coverCardId,
        deckSkin: working.deckSkin ?? null,
        deckCardSkins: { ...(working.deckCardSkins || {}) },
      };
    }
    profile.activeDeckId = working.id;
    await saveProfile();
    renderDeckPanel();
    sfx.activateSpell();
    notify(`Active Deck set to "${working.name}"!`, "success");
  });

  return function cleanup() {
    if (searchTimer) clearTimeout(searchTimer);
    document.removeEventListener("mousedown", onDocMouseDown);
    document.removeEventListener("click", onDocBanClick);
    window.removeEventListener("keydown", onDocKeyDown);
    closeCardSkinPopover({ restorePreview: false });
    hover.destroy();
    inspFoilHost.destroy();
  };
}
