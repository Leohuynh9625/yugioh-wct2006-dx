/**
 * WCT 2006 Booster Vault & Foil Pack Opening Ceremony using real 813x1185 official scans.
 */

import { gameHeader } from "./game_header.js";
import { sfx } from "../audio.js";
import { vfx } from "../vfx.js";
import { createHdCard, artFullUrl, openZoomCardModal, artCropUrl, escapeHtml, getRarityClass } from "./card_render.js";

function rollPackCards(pack, byId) {
  const pool = pack.cardIds.map((id) => byId.get(id)).filter(Boolean);
  const commons = pool.filter((c) => (c.rarity || "Common") === "Common");
  const rares = pool.filter((c) => ["Rare", "Super Rare"].includes(c.rarity));
  const ultras = pool.filter((c) => (c.rarity || "").includes("Ultra"));

  const pickFrom = (arr) => arr[Math.floor(Math.random() * arr.length)] || pool[Math.floor(Math.random() * pool.length)];

  const pulled = [];
  for (let i = 0; i < 4; i++) pulled.push(pickFrom(commons.length ? commons : pool));

  const roll = Math.random();
  if (roll < 0.22 && ultras.length) pulled.push(pickFrom(ultras));
  else if (roll < 0.65 && rares.length) pulled.push(pickFrom(rares));
  else pulled.push(pickFrom(ultras.length ? ultras : rares.length ? rares : pool));
  return pulled;
}

// Keep the hit area still while the foil moves, so hover never feeds back
// into the pointer coordinates. Angles and drag sensitivity match Card Gallery.
function attachPackTilt(stage) {
  let drag = null;
  let pitch = 0, yaw = 0;
  function tilt(x, y) {
    pitch = Math.max(-0.24, Math.min(0.24, x));
    yaw = Math.max(-0.38, Math.min(0.38, y));
    stage.style.setProperty("--pitch", pitch + "rad");
    stage.style.setProperty("--yaw", yaw + "rad");
    stage.style.setProperty("--glint", (50 + yaw * 100 - pitch * 28) + "%");
  }
  function reset() {
    drag = null;
    stage.classList.remove("is-dragging");
    tilt(0, 0);
  }
  stage.onpointerdown = e => {
    if (e.button !== 0 || drag) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, pitch, yaw };
    stage.setPointerCapture(e.pointerId);
    stage.classList.add("is-dragging");
  };
  stage.onpointermove = e => {
    if (drag) {
      if (drag.id !== e.pointerId) return;
      tilt(drag.pitch - (e.clientY - drag.y) * 0.55 / 160,
           drag.yaw + (e.clientX - drag.x) * 0.72 / 160);
    } else if (e.isPrimary) {
      const r = stage.getBoundingClientRect();
      tilt((1 - 2 * (e.clientY - r.top) / r.height) * 0.216,
           (2 * (e.clientX - r.left) / r.width - 1) * 0.342);
    }
  };
  stage.onlostpointercapture = e => {
    if (e.pointerId !== drag?.id) return;
    drag = null;
    stage.classList.remove("is-dragging");
    if (e.pointerType !== "mouse" || !stage.matches(":hover")) reset();
  };
  stage.onpointerleave = () => { if (!drag) reset(); };
}

export function renderPackShop(root, ctx) {
  const { packs, byId, profile, saveProfile, notify, onBack } = ctx;
  const find = selector => root.querySelector(selector);
  let selected = packs[0];
  root.innerHTML = `
    <div class="vault-screen-bg booster-vault">
      ${gameHeader("shop", "BOOSTER VAULT", profile.dp)}
      <div class="vault-layout">
        <aside class="vault-catalog">
          <div id="pack-era-tabs" aria-label="Filter packs">
            <button data-era="ALL" aria-pressed="true">All</button>
            <button data-era="modern" aria-pressed="false">Modern</button>
            <button data-era="classic" aria-pressed="false">Classic</button>
          </div>
          <div id="packs-grid" aria-label="Expansion packs"></div>
        </aside>
        <div class="vault-display"></div>
        <footer class="vault-order">
          <div class="vault-summary" aria-live="polite"></div>
          <div class="vault-prices"></div>
        </footer>
      </div>
    </div>`;

  find("#shop-btn-back").onclick = () => { sfx.click(); onBack(); };
  const grid = find("#packs-grid");
  const display = find(".vault-display");
  const prices = find(".vault-prices");
  const packName = pack => escapeHtml(pack.name.replace(/\s*\([^()]+\)$/, ""));
  const cover = pack => artCropUrl({ artId: pack.coverArtId });

  function selectPack(pack) {
    selected = pack;
    for (const item of grid.children) item.setAttribute("aria-pressed", String(item.dataset.pack === pack.id));

    // A few classic sets and the archive have promotional art outside the pool.
    const featured = (pack.cardIds.includes(pack.coverArtId) && byId.get(pack.coverArtId))
      || byId.get(pack.cardIds.find(id => byId.get(id)?.rarity === "Ultra Rare"))
      || byId.get(pack.cardIds.find(id => byId.has(id)));
    if (!featured) {
      display.textContent = "This pack is unavailable.";
      prices.replaceChildren();
      find(".vault-summary").replaceChildren();
      return;
    }
    const rarity = {"Ultra Rare":"UR", "Super Rare":"SR", Rare:"R", Common:"C"}[featured.rarity] || featured.rarity || "C";
    display.style.setProperty("--foil", pack.color || "#72eaff");
    display.innerHTML = `
      <div class="vault-showcase">
        <div class="vault-grip" title="${escapeHtml(pack.subtitle)} • Drag to tilt">
          <div class="vault-wrapper">
            <div class="seal"></div>
            <div class="wrapper-face">
              <img class="wrapper-image" src="${cover(pack)}" alt="">
              <div class="wrapper-title">
                <img class="wrapper-logo" src="/assets/ultimate_masters.svg" alt="Ultimate Masters">
                <strong>${packName(pack)}</strong>
              </div>
            </div>
            <div class="seal"></div>
          </div>
        </div>
      </div>
      <button class="vault-feature" title="Inspect ${escapeHtml(featured.name)}">
        <svg class="vault-frame" viewBox="0 0 260 360" preserveAspectRatio="none" aria-hidden="true">
          <path d="M15 2H245L258 15V345L245 358H15L2 345V15Z"/>
          <path class="vault-corners" d="M2 34V15L15 2H34 M226 2H245L258 15V34
            M258 326V345L245 358H226 M34 358H15L2 345V326"/>
        </svg>
        <img src="${artFullUrl(featured)}" alt="Inspect ${escapeHtml(featured.name)}">
      </button>`;
    attachPackTilt(find(".vault-grip"));
    find(".vault-feature").onclick = () => openZoomCardModal(featured);
    find(".vault-summary").innerHTML = `
      <div><span>FEATURED ${escapeHtml(rarity)}</span> ${pack.cardIds.length.toLocaleString()} CARDS IN SET</div>
      <strong>${escapeHtml(featured.name)}</strong>`;
    prices.replaceChildren();
    for (const count of [1, 10]) {
      const button = document.createElement("button");
      button.className = "btn-buy-" + count;
      button.textContent = `OPEN ${count} · ${(pack.cost * count).toLocaleString()} DP`;
      button.onclick = () => buyPacks(pack, count);
      prices.append(button);
    }
  }

  function renderGrid(era) {
    const shown = packs.filter(p => era === "ALL" || (p.era || "classic") === era);
    grid.replaceChildren();
    for (const pack of shown) {
      const item = document.createElement("button");
      item.dataset.pack = pack.id;
      item.title = pack.name + " — " + pack.subtitle;
      item.innerHTML = `<img src="${cover(pack)}" alt="" loading="lazy">
        <span>${escapeHtml(pack.code)}</span><strong>${packName(pack)}</strong>`;
      item.onclick = () => {
        sfx.click();
        selectPack(pack);
        item.scrollIntoView({block:"nearest"});
      };
      grid.append(item);
    }
    if (shown.length) {
      selectPack(shown.includes(selected) ? selected : shown[0]);
      grid.querySelector('[aria-pressed="true"]').scrollIntoView({block:"nearest"});
    }
  }
  for (const tab of root.querySelectorAll("#pack-era-tabs button")) {
    tab.onclick = () => {
      sfx.click();
      for (const peer of tab.parentElement.children) peer.setAttribute("aria-pressed", String(peer === tab));
      renderGrid(tab.dataset.era);
    };
  }
  renderGrid("ALL");

  async function buyPacks(pack, count) {
    const totalCost = pack.cost * count;
    if (profile.dp < totalCost) {
      notify(`Need ${totalCost.toLocaleString()} DP! Win Duels or enable Sandbox Mode in Options.`, "error");
      return;
    }

    const vault = find(".booster-vault");
    if (vault.inert) return;
    vault.inert = true;
    profile.dp -= totalCost;
    const allPulled = [];

    for (let i = 0; i < count; i++) {
      const five = rollPackCards(pack, byId);
      for (const c of five) {
        const prev = profile.ownedCards[c.id] || 0;
        profile.ownedCards[c.id] = prev + 1;
        allPulled.push({ card: c, isNew: prev === 0 });
      }
    }

    try {
      if (await saveProfile() === false) throw new Error("Save failed");
    } catch {
      profile.dp += totalCost;
      for (const {card, isNew} of allPulled.reverse()) {
        if (isNew) delete profile.ownedCards[card.id];
        else profile.ownedCards[card.id]--;
      }
      notify("Could not save purchase. Please try again.", "error");
      return;
    } finally {
      vault.inert = false;
    }
    const dpEl = root.querySelector("#shop-dp");
    if (dpEl) dpEl.textContent = profile.dp.toLocaleString();
    openPackCeremony(pack, allPulled);
  }
}

function openPackCeremony(pack, pulledItems) {
  const modalRoot = document.getElementById("modal-root");
  sfx.packRip(true);

  const displayItems = pulledItems.slice(0, 10);
  const extraCount = pulledItems.length - displayItems.length;
  const hasSuperOrUltra = displayItems.some(
    (it) => (it.card.rarity || "").includes("Ultra") || (it.card.rarity || "").includes("Super")
  );
  const hasUltra = displayItems.some((it) => (it.card.rarity || "").includes("Ultra"));

  modalRoot.innerHTML = `
    <div class="modal-backdrop pack-ceremony-bg">
      <div class="pack-ceremony-modal">
        <div class="md-pack-intro-stage ${hasUltra ? "is-ur-burst" : hasSuperOrUltra ? "is-sr-burst" : ""}" id="md-pack-intro">
          <div class="md-pack-spotlight"></div>
          ${hasSuperOrUltra ? `<div class="md-pack-pillars"><span></span><span></span><span></span><span></span><span></span></div>` : ""}
          <div class="md-pack-hero">
            <img src="${artCropUrl({ artId: pack.coverArtId })}" alt="${escapeHtml(pack.name)}" />
            <div class="md-pack-title">${escapeHtml(pack.name)}</div>
          </div>
          <div class="md-pack-slash-line"></div>
          <div class="md-pack-skip-hint">CLICK TO UNSEAL</div>
        </div>

        <div class="ceremony-stage-wrap hidden" id="md-pack-results">
          <div class="ceremony-header">
            <div>
              <div class="ceremony-tag">${escapeHtml(pack.code)} • BOOSTER UNSEALED</div>
              <h2>${escapeHtml(pack.name)}</h2>
            </div>
            <div class="ceremony-controls">
              <button id="btn-reveal-all" class="blade-btn blade-gold">REVEAL ALL</button>
              <button id="btn-close-ceremony" class="blade-btn blade-dark">FINISH</button>
            </div>
          </div>

          <div class="pack-cards-stage" id="pack-cards-stage"></div>
          <div class="md-pack-floor-reflect"></div>
          ${extraCount > 0 ? `<div class="ceremony-extra-note">+ ${extraCount} additional cards stored in your Trunk</div>` : ""}
        </div>
      </div>
    </div>
  `;

  const introEl = modalRoot.querySelector("#md-pack-intro");
  const resultsEl = modalRoot.querySelector("#md-pack-results");
  let introDone = false;
  const finishIntro = () => {
    if (introDone || !introEl || !resultsEl) return;
    introDone = true;
    introEl.classList.add("hidden");
    resultsEl.classList.remove("hidden");
  };
  introEl.addEventListener("click", finishIntro);
  setTimeout(finishIntro, 1300);

  const stage = modalRoot.querySelector("#pack-cards-stage");
  const cardsToReveal = [];

  displayItems.forEach((item) => {
    const slot = document.createElement("div");
    const rCls = getRarityClass(item.card.rarity);
    slot.className = `reveal-slot ${rCls}`;
    slot.innerHTML = `
      <div class="reveal-card-inner">
        <div class="reveal-card-back">
          <img src="/assets/card_back.png" alt="Sealed Card" />
          <span class="click-flip-hint">CLICK TO UNSEAL</span>
        </div>
        <div class="reveal-card-front"></div>
      </div>
    `;
    const front = slot.querySelector(".reveal-card-front");
    const hdCard = createHdCard(item.card, {
      size: "grid",
      tilt: true,
      badge: item.isNew ? "NEW" : "",
    });
    front.appendChild(hdCard);

    const reveal = () => {
      if (slot.classList.contains("revealed")) return;
      slot.classList.add("revealed");
      const isUltra = (item.card.rarity || "").includes("Ultra") || (item.card.rarity || "").includes("Super");
      sfx.packRip(isUltra);
      vfx.summonBurst(slot, item.card.attribute || "LIGHT", isUltra);
    };

    slot.addEventListener("click", reveal);
    cardsToReveal.push(reveal);
    stage.appendChild(slot);
  });

  modalRoot.querySelector("#btn-reveal-all").addEventListener("click", () => {
    finishIntro();
    cardsToReveal.forEach((fn, idx) => setTimeout(fn, idx * 90));
  });

  modalRoot.querySelector("#btn-close-ceremony").addEventListener("click", () => {
    sfx.click();
    modalRoot.innerHTML = "";
  });
}
