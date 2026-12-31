/**
 * Card Gallery — Browse all 14,153+ OCG/TCG cards with larger thumbnails,
 * inspect any card in a rigid WebGL1 3D Foil Showcase across 8 real-world rarities,
 * and pin any card's preferred Foil Skin to your profile.
 */

import { bindGridPaging } from "./grid_paging.js";
import { gameHeader } from "./game_header.js";
import { deckCode, isUnreleasedCard } from "../data/card_codes.js";
import { sfx } from "../audio.js";
import { createHdCard, escapeHtml, formatCardDescHtml } from "./card_render.js";
import { RARITIES, defaultRarityIndex, createCardFoilViewer } from "./card_foil.js";

const LIGHTS = {
  Studio: { key: [1, .81, .54], fill: [.38, .69, 1], diffraction: .38 },
  Lunar: { key: [.26, .89, 1], fill: [.52, .36, 1], diffraction: .12 },
  Prism: { key: [1, .32, .72], fill: [.14, 1, .84], diffraction: 1 },
  Classic: { key: [0, 0, 0], fill: [0, 0, 0], diffraction: 0 },
};

const BAN_FORBIDDEN_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" fill="#16070a" stroke="#ef4444" stroke-width="2.6"/><line x1="5.6" y1="5.6" x2="18.4" y2="18.4" stroke="#ef4444" stroke-width="2.8" stroke-linecap="round"/></svg>`;

export function renderCardGallery(root, ctx) {
  const { cards, profile, banlist, saveProfile, notify, onBack } = ctx;
  if (!profile.cardSkins) profile.cardSkins = {};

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

  let filterQuery = "";
  let filterFrame = "ALL";
  let filterAttr = "ALL";
  let filterRarity = "ALL";
  let filterOwnedOnly = false;
  let filterBanlistOnly = false;
  let filterUnreleasedOnly = false;
  let page = 0;
  const PAGE_SIZE = 28;
  let filtered = [];

  const playableCards = cards.filter((c) => !(c.isToken || c.frameType === "token"));
  const packOwnedCount = playableCards.filter((c) => (profile.ownedCards?.[c.id] || 0) > 0).length;
  const getBanMode = () => profile.settings?.banlist || "TCG";
  const initialBanMode = getBanMode();
  const tcgLabel = banlist?.lists?.TCG?.name || "TCG";
  const ocgLabel = banlist?.lists?.OCG?.name || "OCG";
  const unreleasedCardCount = playableCards.filter(isUnreleasedCard).length;
  const showUnreleasedFilter = unreleasedCardCount > 0 || Boolean(profile.settings?.includeUnreleased);

  let showcaseOpen = false;
  let showcaseIdx = 0;
  let activeRarity = 3;
  let autoTilt = true;
  let showInfo = true;
  let viewer = null;

  root.innerHTML = `
    <div class="vault-screen-bg">
      ${gameHeader("gal", `CARD GALLERY • ${cards.length.toLocaleString()} HD CARDS`, profile.dp)}

      <div class="gallery-layout">
        <div class="gallery-toolbar">
          <div class="trunk-toolbar-row">
            <div class="game-tab-strip" id="gal-frame-tabs">
              ${["ALL", "MONSTER", "FUSION", "SYNCHRO", "XYZ", "PENDULUM", "LINK", "SPELL", "TRAP"].map((f) => `<button class="gtab ${f === "ALL" ? "active" : ""}" data-frame="${f}">${f}</button>`).join("")}
            </div>
            <div class="game-tab-strip" id="gal-attr-tabs">
              ${["ALL", "LIGHT", "DARK", "FIRE", "WATER", "EARTH", "WIND"].map((a) => `<button class="gtab gtab-sm ${a === "ALL" ? "active" : ""}" data-attr="${a}">${a}</button>`).join("")}
            </div>
            <div class="game-tab-strip" id="gal-rarity-tabs">
              ${["ALL", "ULTRA", "SUPER", "RARE", "COMMON"].map((r) => `<button class="gtab gtab-sm ${r === "ALL" ? "active" : ""}" data-rfilter="${r}">${r}</button>`).join("")}
            </div>
          </div>
          <div class="trunk-toolbar-row">
            <div class="gallery-search-field">
              <input id="gal-search" class="game-input trunk-search-input" type="text" aria-label="Search cards" placeholder="Search card name, archetype, race or effect..." />
            </div>
            <div class="ban-split-wrap" id="gal-ban-split-wrap">
              <div id="gal-btn-banlist-unified" class="gtab gtab-ban-unified" role="group">
                <span id="gal-banlist-filter" class="ban-uni-main" title="Filter Forbidden &amp; Limited cards">
                  <span class="gtab-ban-ico">${BAN_FORBIDDEN_SVG}</span>
                  <span id="gal-ban-filter-text">BAN / LIM</span>
                </span>
                <span class="ban-uni-sep"></span>
                <span id="gal-banlist-mode" class="ban-uni-mode" title="Switch Banlist Format (TCG / OCG / OFF)">
                  <span id="gal-ban-mode-label">${escapeHtml(initialBanMode)}</span><span class="ban-caret">▾</span>
                </span>
              </div>
              <div id="gal-ban-mode-menu" class="ban-mode-menu hidden">
                <button type="button" class="ban-mode-opt" data-bmode="TCG"><strong>TCG</strong><span>${escapeHtml(tcgLabel)}</span></button>
                <button type="button" class="ban-mode-opt" data-bmode="OCG"><strong>OCG</strong><span>${escapeHtml(ocgLabel)}</span></button>
                <button type="button" class="ban-mode-opt" data-bmode="OFF"><strong>OFF</strong><span>Unlimited</span></button>
              </div>
            </div>
            ${showUnreleasedFilter ? `
              <button id="gal-unreleased-filter" class="gtab gtab-unreleased-filter" type="button" title="Filter Unreleased / Pre-release cards">
                <span class="gtab-unrel-ico">?</span> UNRELEASED (${unreleasedCardCount})
              </button>
            ` : ""}
            <div class="game-tab-strip owned-mode-strip" id="gal-owned-mode-tabs">
              <button type="button" class="gtab ${filterOwnedOnly ? "active" : ""}" data-owned-mode="owned">OWNED (${packOwnedCount.toLocaleString()})</button>
              <button type="button" class="gtab ${!filterOwnedOnly ? "active" : ""}" data-owned-mode="all">ALL</button>
            </div>
          </div>
        </div>

        <div class="gallery-tray">
          <div class="gallery-grid" id="gal-grid">
            <nav class="gallery-pages" aria-label="Gallery pages">
              <span id="gal-pager-info" aria-live="polite"></span>
              <button type="button" id="gal-prev-page" aria-label="Previous page"><img src="/assets/shared/controls/arrow-prev.png" alt="" draggable="false" /></button>
              <button type="button" id="gal-next-page" aria-label="Next page"><img src="/assets/shared/controls/arrow-next.png" alt="" draggable="false" /></button>
            </nav>
          </div>
        </div>
      </div>

      <div id="gal-showcase" class="gallery-showcase-overlay hidden">
        <div class="gallery-showcase-topbar">
          ${gameHeader("foil", "FOIL SHOWCASE", profile.dp, "GALLERY")}
          <div class="gallery-showcase-actions">
            <button type="button" id="gal-sc-equip-skin" class="blade-btn blade-gold btn-xs" aria-pressed="false">★ SKIN OFF</button>
            <button type="button" id="gal-sc-autotilt" class="gtab active">AUTO-TILT: ON</button>
            <button type="button" id="gal-sc-info-btn" class="gtab active" aria-controls="gal-info-drawer" aria-expanded="true">INFO</button>
          </div>
        </div>

        <div class="gallery-showcase-body">
          <div class="gallery-viewer">
            <div class="gallery-showcase-stage">
              <button type="button" id="gal-sc-prev" aria-label="Previous card" class="gallery-nav-arrow left" title="Previous card (←)"><img src="/assets/shared/controls/arrow-prev.png" alt="" draggable="false" /></button>
              <canvas id="gal-gl-canvas" class="gallery-gl-canvas"></canvas>
              <div id="gal-sc-loading" class="gallery-loading-pill hidden">Loading HD Scan...</div>
              <button type="button" id="gal-sc-next" aria-label="Next card" class="gallery-nav-arrow right" title="Next card (→)"><img src="/assets/shared/controls/arrow-next.png" alt="" draggable="false" /></button>
            </div>
            <div class="gallery-rarity-strip" id="gal-sc-rarities">
              ${RARITIES.map((r) => `<button type="button" class="gtab gtab-sm" data-rarity="${r.id}" title="${escapeHtml(r.desc || r.label)}">${r.label}</button>`).join("")}
            </div>
          </div>
          <aside id="gal-info-drawer" class="gallery-info-drawer">
            <div class="gallery-info-content"></div>
          </aside>
        </div>
        <div class="gallery-lights" role="group" aria-label="Gallery lighting">
          <strong>LIGHTING</strong>
          ${Object.keys(LIGHTS).map(name => `<button type="button" data-light="${name}">${name}</button>`).join("")}
          <label>Intensity <input id="gal-power" type="range" min="0" max="100" value="75"><output for="gal-power"></output></label>
        </div>
      </div>
    </div>
  `;

  const gridEl = root.querySelector("#gal-grid");
  const pager = root.querySelector(".gallery-pages");
  const pagerEl = root.querySelector("#gal-pager-info");
  const showcaseEl = root.querySelector("#gal-showcase");
  const canvasEl = root.querySelector("#gal-gl-canvas");
  const scLoadingEl = root.querySelector("#gal-sc-loading");
  const equipSkinBtn = root.querySelector("#gal-sc-equip-skin");
  const autoBtn = root.querySelector("#gal-sc-autotilt");
  const infoBtn = root.querySelector("#gal-sc-info-btn");
  const infoDrawerEl = root.querySelector("#gal-info-drawer");

  function getOwnedCount(cardId) {
    if (profile.sandboxUnlockAll) return 3;
    return profile.ownedCards[cardId] || 0;
  }

  function renderGrid() {
    const q = filterQuery.toLowerCase().trim();
    filtered = cards.filter((c) => {
      if (c.isToken || c.frameType === "token") return false;
      if (filterOwnedOnly && (profile.ownedCards?.[c.id] || 0) <= 0) return false;
      if (filterBanlistOnly && getCardBanLimit(c) >= 3) return false;
      if (filterUnreleasedOnly && !isUnreleasedCard(c)) return false;
      if (filterFrame === "MONSTER" && !["normal", "effect", "ritual", "pendulum"].includes(c.frameType)) return false;
      if (filterFrame === "FUSION" && c.frameType !== "fusion") return false;
      if (filterFrame === "SYNCHRO" && c.frameType !== "synchro") return false;
      if (filterFrame === "XYZ" && c.frameType !== "xyz") return false;
      if (filterFrame === "PENDULUM" && !c.isPendulum && c.frameType !== "pendulum") return false;
      if (filterFrame === "LINK" && c.frameType !== "link") return false;
      if (filterFrame === "SPELL" && c.frameType !== "spell") return false;
      if (filterFrame === "TRAP" && c.frameType !== "trap") return false;
      if (filterAttr !== "ALL" && (c.attribute || "").toUpperCase() !== filterAttr) return false;
      if (filterRarity !== "ALL") {
        const cr = (c.rarity || "Common").toUpperCase();
        if (filterRarity === "RARE" && cr !== "RARE") return false;
        if (filterRarity !== "RARE" && !cr.includes(filterRarity)) return false;
      }
      if (q) {
        const hit =
          c.name.toLowerCase().includes(q) ||
          (c.altName || "").toLowerCase().includes(q) ||
          (c.desc || "").toLowerCase().includes(q) ||
          (c.archetype || "").toLowerCase().includes(q) ||
          (c.race || "").toLowerCase().includes(q) ||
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
    const startIdx = page * PAGE_SIZE;
    const slice = filtered.slice(startIdx, startIdx + PAGE_SIZE);
    pagerEl.textContent = `PAGE ${page + 1} / ${totalPages} (${filtered.length.toLocaleString()} cards)`;

    gridEl.scrollTop = 0;
    // Keep the pager mounted so it retains focus across page changes.
    gridEl.querySelectorAll(".size-grid, .gallery-empty").forEach(item => item.remove());
    pager.querySelector("#gal-prev-page").disabled = page === 0;
    pager.querySelector("#gal-next-page").disabled = page === totalPages - 1;
    if (!slice.length) {
      const empty = document.createElement("p");
      empty.className = "gallery-empty";
      empty.textContent = "No cards match these filters.";
      gridEl.insertBefore(empty, pager);
    }
    slice.forEach((c, offset) => {
      const idx = startIdx + offset;
      const customSkin = profile.cardSkins?.[c.id];
      const badge = customSkin !== undefined
        ? `★ ${RARITIES[customSkin]?.short || ""}`
        : (c.rarity && c.rarity !== "Common" ? c.rarity.replace(" Rare", "").toUpperCase() : "");
      const hd = createHdCard(c, {
        size: "grid",
        tilt: true,
        skin: customSkin !== undefined ? Number(customSkin) : defaultRarityIndex(c),
        badge,
      });
      const banLimit = getCardBanLimit(c);
      if (banLimit < 3) {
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
      hd.title = `${c.name} (${c.rarity || "Common"}) — Click to inspect in 3D`;
      hd.addEventListener("click", () => {
        sfx.click();
        openShowcase(idx);
      });
      gridEl.insertBefore(hd, pager);
    });
  }

  const infoContent = infoDrawerEl.querySelector(".gallery-info-content");
  function renderInfoDrawer(card) {
    infoContent.scrollTop = 0;
    if (!card) {
      infoContent.innerHTML = "";
      return;
    }
    const isMon = card.atk !== null && card.atk !== undefined;
    const ft = (card.frameType || "").toLowerCase();
    const isLink = ft === "link";
    const isXyz = ft === "xyz";
    const fmtStat = (v) => (v === null || v === undefined || v < 0 ? "?" : v);
    const levelLabel = isMon && (card.level || card.linkRating)
      ? (isLink ? `LINK-${card.linkRating || card.level}` : isXyz ? `Rank ${card.level}` : `Lv.${card.level}`)
      : "";
    const setsHtml = card.sets?.length
      ? `<div class="gal-info-sets"><strong>PACKS / SETS:</strong> ${card.sets.slice(0, 6).map((s) => escapeHtml(s)).join(" • ")}</div>`
      : "";

    infoContent.innerHTML = `
      <div class="gal-info-title">${escapeHtml(card.name)}</div>
      <div class="gal-info-tags">
        <span class="insp-tag">${escapeHtml(card.type || card.frameType || "Card")}</span>
        ${card.attribute ? `<span class="insp-tag">${escapeHtml(card.attribute)}</span>` : ""}
        ${card.race ? `<span class="insp-tag">${escapeHtml(card.race)}</span>` : ""}
        ${levelLabel ? `<span class="insp-tag">${escapeHtml(levelLabel)}</span>` : ""}
        <span class="insp-tag">${escapeHtml(card.rarity || "Common")}</span>
      </div>
      ${
        isMon
          ? `<div class="insp-stats">
               <div class="insp-stat-box"><span>ATK</span><strong>${fmtStat(card.atk)}</strong></div>
               ${isLink ? `<div class="insp-stat-box"><span>LINK</span><strong>-${card.linkRating || card.level || 1}</strong></div>` : `<div class="insp-stat-box"><span>DEF</span><strong>${fmtStat(card.def)}</strong></div>`}
             </div>`
          : ""
      }
      <div class="gal-info-desc">${formatCardDescHtml(card.desc, { isExtra: Boolean(card.isExtra || ["fusion", "synchro", "xyz", "link"].includes((card.frameType || "").toLowerCase())) })}</div>
      ${setsHtml}
    `;
  }

  const power = root.querySelector("#gal-power");
  const lights = root.querySelector(".gallery-lights");
  let light = "Studio";
  function syncLighting() {
    const classic = light === "Classic";
    const amount = classic ? 0 : power.valueAsNumber / 100;
    power.disabled = classic;
    lights.querySelector("output").value = classic ? "--" : power.value + "%";
    lights.querySelectorAll("[data-light]").forEach(btn => {
      btn.setAttribute("aria-pressed", String(btn.dataset.light === light));
    });
    showcaseEl.dataset.scene = light;
    showcaseEl.style.setProperty("--light-level", amount);
    viewer?.setLighting(LIGHTS[light], amount * 1.4);
  }
  lights.querySelectorAll("[data-light]").forEach(btn => {
    btn.addEventListener("click", () => {
      sfx.click();
      light = btn.dataset.light;
      syncLighting();
    });
  });
  power.addEventListener("input", syncLighting);
  power.addEventListener("keydown", e => {
    if (e.key === "Escape") closeShowcase();
  });
  canvasEl.setAttribute("aria-label", "Drag or hover to tilt / Scroll or use left and right arrows to switch cards / Esc closes");

  function syncRarityButtons() {
    root.querySelectorAll("#gal-sc-rarities .gtab").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.rarity) === activeRarity);
    });
    const card = filtered[showcaseIdx];
    const savedSkin = card ? profile.cardSkins?.[card.id] : undefined;
    const equipped = Number(savedSkin) === activeRarity;
    equipSkinBtn.setAttribute("aria-pressed", String(equipped));
    equipSkinBtn.textContent = equipped ? "★ SKIN ON" : "☆ SKIN OFF";
    equipSkinBtn.title = equipped ? "Remove this skin and restore the default" : "Equip the selected foil for this card";
    equipSkinBtn.classList.toggle("blade-gold", equipped);
    equipSkinBtn.classList.toggle("blade-dark", !equipped);
  }

  function loadShowcaseCard(idx) {
    if (!filtered.length) return;
    showcaseIdx = ((idx % filtered.length) + filtered.length) % filtered.length;
    const card = filtered[showcaseIdx];
    const savedSkin = profile.cardSkins?.[card.id];
    activeRarity = savedSkin !== undefined ? Number(savedSkin) : defaultRarityIndex(card);
    syncRarityButtons();
    renderInfoDrawer(card);

    if (viewer) {
      viewer.setAutoTilt(autoTilt);
      viewer.setCard(card, activeRarity);
    }
  }

  function openShowcase(idx) {
    // Never let a pending search change the result list under the viewer.
    if (searchTimer) {
      const selected = filtered[idx];
      applySearch();
      idx = filtered.indexOf(selected);
      if (idx < 0) return;
    }
    showcaseIdx = idx;
    showcaseEl.classList.remove("hidden");
    showcaseOpen = true;
    root.querySelector(".gallery-layout").inert = true;
    root.querySelector("#gal-btn-back").inert = true;
    if (!viewer) {
      viewer = createCardFoilViewer(canvasEl, {
        mode: "showcase",
        onLoadState: (st) => {
          scLoadingEl.classList.toggle("hidden", st !== "loading");
        },
      });
    }
    if (!viewer) {
      notify("WebGL is unavailable in this browser.", "error");
      closeShowcase();
      return;
    }
    root.querySelector("#foil-btn-back").focus({ preventScroll: true });
    syncLighting();
    viewer.start();
    loadShowcaseCard(idx);
  }

  function closeShowcase() {
    showcaseOpen = false;
    showcaseEl.classList.add("hidden");
    root.querySelector(".gallery-layout").inert = false;
    root.querySelector("#gal-btn-back").inert = false;
    viewer?.stop();
    const destination = Math.floor(showcaseIdx / PAGE_SIZE);
    if (page !== destination) {
      page = destination;
      renderGrid();
    }
    const tile = gridEl.children[showcaseIdx % PAGE_SIZE];
    if (!tile) return;
    gridEl.querySelector(".last-viewed")?.classList.remove("last-viewed");
    tile.classList.add("last-viewed");
    tile.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  showcaseEl.addEventListener("contextmenu", (e) => {
    if (!showcaseOpen) return;
    e.preventDefault();
    e.stopPropagation();
    sfx.click();
    closeShowcase();
  });

  function changePage(delta) {
    const next = page + delta;
    if (next < 0 || next * PAGE_SIZE >= filtered.length) return false;
    sfx.click();
    page = next;
    renderGrid();
    return true;
  }

  bindGridPaging(gridEl, changePage, {
    blocked: () => showcaseOpen || document.querySelector("#modal-root > *") ||
      galBanModeMenu?.classList.contains("hidden") === false,
  });

  const onKeyDown = (e) => {
    if (e.defaultPrevented || e.isComposing || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey ||
        document.querySelector("#modal-root > *") ||
        e.target.closest?.("input, textarea, select, [contenteditable]")) return;
    if (showcaseOpen && e.key === "Escape") {
      e.preventDefault();
      sfx.click();
      closeShowcase();
      return;
    }
    const delta = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (!delta || !galBanModeMenu?.classList.contains("hidden")) return;
    e.preventDefault();
    if (showcaseOpen) {
      stepCard(delta);
    } else {
      changePage(delta);
    }
  };
  window.addEventListener("keydown", onKeyDown);

  root.querySelector("#gal-btn-back").addEventListener("click", () => {
    sfx.click();
    onBack();
  });

  let searchTimer = null;
  const searchInput = root.querySelector("#gal-search");
  function applySearch() {
    clearTimeout(searchTimer);
    searchTimer = null;
    filterQuery = searchInput.value;
    page = 0;
    renderGrid();
    gridEl.scrollTop = 0;
  }
  searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(applySearch, 60);
  });
  searchInput.addEventListener("keydown", e => {
    if (e.key !== "Enter" || e.isComposing) return;
    if (searchTimer) applySearch();
    searchInput.blur();
  });

  root.querySelectorAll("#gal-frame-tabs .gtab").forEach((btn) => {
    btn.addEventListener("click", () => {
      sfx.click();
      root.querySelectorAll("#gal-frame-tabs .gtab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      filterFrame = btn.dataset.frame;
      page = 0;
      renderGrid();
    });
  });

  root.querySelectorAll("#gal-attr-tabs .gtab").forEach((btn) => {
    btn.addEventListener("click", () => {
      sfx.click();
      root.querySelectorAll("#gal-attr-tabs .gtab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      filterAttr = btn.dataset.attr;
      page = 0;
      renderGrid();
    });
  });

  root.querySelectorAll("#gal-rarity-tabs .gtab").forEach((btn) => {
    btn.addEventListener("click", () => {
      sfx.click();
      root.querySelectorAll("#gal-rarity-tabs .gtab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      filterRarity = btn.dataset.rfilter;
      page = 0;
      renderGrid();
    });
  });

  const galBanWrap = root.querySelector("#gal-ban-split-wrap");
  const galBanUnifiedBtn = root.querySelector("#gal-btn-banlist-unified");
  const galBanFilterBtn = root.querySelector("#gal-banlist-filter");
  const galBanFilterText = root.querySelector("#gal-ban-filter-text");
  const galBanModeBtn = root.querySelector("#gal-banlist-mode");
  const galBanModeLabel = root.querySelector("#gal-ban-mode-label");
  const galBanModeMenu = root.querySelector("#gal-ban-mode-menu");

  const syncGalBanlistUi = () => {
    const mode = getBanMode();
    const active = getActiveBanlist();
    const cnt = active ? playableCards.filter((c) => getCardBanLimit(c) < 3).length : 0;
    if (galBanFilterText) {
      galBanFilterText.textContent = mode === "OFF" ? "BAN / LIM" : `BAN / LIM (${cnt})`;
    }
    if (galBanUnifiedBtn) {
      galBanUnifiedBtn.classList.toggle("active", filterBanlistOnly && mode !== "OFF");
      galBanUnifiedBtn.classList.toggle("is-off", mode === "OFF");
    }
    if (galBanFilterBtn) {
      galBanFilterBtn.title = active
        ? `Filter Forbidden & Limited cards (${active.name})`
        : "Banlist is OFF — select TCG or OCG";
    }
    if (galBanModeLabel) galBanModeLabel.textContent = mode;
    galBanModeMenu?.querySelectorAll(".ban-mode-opt").forEach((b) => {
      b.classList.toggle("active", b.dataset.bmode === mode);
    });
  };
  syncGalBanlistUi();

  const onDocBanClick = (ev) => {
    if (galBanWrap && !galBanWrap.contains(ev.target)) {
      galBanModeMenu?.classList.add("hidden");
    }
  };
  document.addEventListener("click", onDocBanClick);

  galBanFilterBtn?.addEventListener("click", (e) => {
    sfx.click();
    if (getBanMode() === "OFF") {
      e.stopPropagation();
      galBanModeMenu?.classList.toggle("hidden");
      return;
    }
    filterBanlistOnly = !filterBanlistOnly;
    syncGalBanlistUi();
    page = 0;
    renderGrid();
  });

  galBanModeBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    sfx.click();
    galBanModeMenu?.classList.toggle("hidden");
  });

  galBanModeMenu?.querySelectorAll(".ban-mode-opt").forEach((opt) => {
    opt.addEventListener("click", async () => {
      sfx.click();
      const mode = opt.dataset.bmode;
      if (!profile.settings) profile.settings = {};
      profile.settings.banlist = mode;
      galBanModeMenu.classList.add("hidden");
      filterBanlistOnly = mode !== "OFF";
      syncGalBanlistUi();
      page = 0;
      renderGrid();
      await saveProfile();
      notify(`Banlist set to ${mode}`, "success");
    });
  });

  root.querySelector("#gal-unreleased-filter")?.addEventListener("click", (e) => {
    sfx.click();
    filterUnreleasedOnly = !filterUnreleasedOnly;
    e.currentTarget.classList.toggle("active", filterUnreleasedOnly);
    if (filterUnreleasedOnly && filterOwnedOnly) {
      const hasOwnedUnreleased = playableCards.some(
        (c) => isUnreleasedCard(c) && (profile.ownedCards?.[c.id] || 0) > 0
      );
      if (!hasOwnedUnreleased) {
        filterOwnedOnly = false;
        root.querySelectorAll("#gal-owned-mode-tabs [data-owned-mode]").forEach((b) => {
          b.classList.toggle("active", b.dataset.ownedMode === "all");
        });
      }
    }
    page = 0;
    renderGrid();
  });

  root.querySelectorAll("#gal-owned-mode-tabs [data-owned-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      sfx.click();
      filterOwnedOnly = btn.dataset.ownedMode === "owned";
      root.querySelectorAll("#gal-owned-mode-tabs [data-owned-mode]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      page = 0;
      renderGrid();
    });
  });

  root.querySelector("#gal-prev-page").addEventListener("click", () => changePage(-1));
  root.querySelector("#gal-next-page").addEventListener("click", () => changePage(1));

  root.querySelectorAll("#gal-sc-rarities .gtab").forEach((btn) => {
    btn.addEventListener("click", () => {
      sfx.click();
      activeRarity = Number(btn.dataset.rarity);
      syncRarityButtons();
      viewer?.setRarity(activeRarity);
    });
  });

  equipSkinBtn.addEventListener("click", async () => {
    const card = filtered[showcaseIdx];
    if (!card) return;
    const remove = Number(profile.cardSkins[card.id]) === activeRarity;
    const rarity = activeRarity;
    if (remove) {
      delete profile.cardSkins[card.id];
      activeRarity = defaultRarityIndex(card);
      viewer?.setRarity(activeRarity);
    } else {
      profile.cardSkins[card.id] = rarity;
    }
    syncRarityButtons();
    renderGrid();
    equipSkinBtn.disabled = true;
    try {
      await saveProfile();
      if (remove) sfx.click();
      else sfx.activateSpell();
      notify(remove ? `Reset ${card.name} to default rarity.` : `Saved "${RARITIES[rarity].name}" skin for ${card.name}!`, "success");
    } finally {
      equipSkinBtn.disabled = false;
    }
  });

  autoBtn.addEventListener("click", () => {
    sfx.click();
    autoTilt = !autoTilt;
    autoBtn.classList.toggle("active", autoTilt);
    autoBtn.textContent = `AUTO-TILT: ${autoTilt ? "ON" : "OFF"}`;
    viewer?.setAutoTilt(autoTilt);
  });

  infoBtn.addEventListener("click", () => {
    sfx.click();
    showInfo = !showInfo;
    infoBtn.classList.toggle("active", showInfo);
    infoBtn.setAttribute("aria-expanded", String(showInfo));
    infoDrawerEl.classList.toggle("hidden", !showInfo);
  });

  root.querySelector("#foil-btn-back").addEventListener("click", () => {
    sfx.click();
    closeShowcase();
  });

  function stepCard(delta) {
    if (filtered.length < 2) return;
    sfx.click();
    loadShowcaseCard(showcaseIdx + delta);
  }
  root.querySelector("#gal-sc-prev").addEventListener("click", () => stepCard(-1));
  root.querySelector("#gal-sc-next").addEventListener("click", () => stepCard(1));

  // One wheel notch or trackpad gesture per card. Keep the info drawer independently scrollable.
  let lastWheel = -Infinity;
  let wheelDelta = 0;
  let lastTurn = -Infinity;
  root.querySelector(".gallery-viewer").addEventListener("wheel", e => {
    if (!showcaseOpen || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey ||
        !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY) ||
        document.querySelector("#modal-root > *")) return;
    e.preventDefault();
    const now = performance.now();
    if (now - lastWheel > 110 || Math.sign(e.deltaY) !== Math.sign(wheelDelta)) {
      wheelDelta = 0;
      lastTurn = -Infinity;
    }
    lastWheel = now;
    wheelDelta += e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
    // Allow repeated physical notches without following a trackpad's fading tail.
    const notch = e.deltaMode !== 0 || Math.abs(e.deltaY) >= 90;
    if (Math.abs(wheelDelta) >= 24 && (lastTurn === -Infinity || (notch && now - lastTurn >= 75))) {
      lastTurn = now;
      stepCard(Math.sign(wheelDelta));
    }
  }, { passive: false });

  renderGrid();

  return function cleanup() {
    window.removeEventListener("keydown", onKeyDown);
    document.removeEventListener("click", onDocBanClick);
    if (searchTimer) clearTimeout(searchTimer);
    viewer?.destroy();
    viewer = null;
  };
}
