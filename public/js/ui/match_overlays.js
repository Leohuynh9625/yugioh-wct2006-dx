/**
 * Pre-Duel Millennium Coin Toss, Turn-Order Choice & Between-Game Side Decking Overlays
 * for Bo1, Bo3 Match Series, Auto Arena & 32-Duelist World Championship Tournament.
 */

import { sfx } from "../audio.js";
import { isExtraDeckCard } from "../engine/match_side_ai.js";
import { createHdCard, renderCardInspector, createInspectorHover, openZoomCardModal, escapeHtml } from "./card_render.js";
import { resolveCardSkin, createInspectorFoilHost } from "./card_foil.js";
import { createDeckStripRow } from "./ui_kit.js";

/**
 * Runs either:
 *  - Game 1 / Draw 0-0: 3D Millennium Coin Toss -> Winner chooses Go First (0) or Go Second (1)
 *  - Game 2 / Game 3 (chooserSide = 0 or 1): Loser of previous game chooses Go First or Go Second
 *
 * Returns { promise, cancel }.
 */
export function runCoinTossAndTurnChoiceOverlay(root, opts) {
  const {
    isSpectate = false,
    chooserSide = null,
    p0PreferSecond = false,
    p1PreferSecond = false,
    gameNumber = 1,
    score = [0, 0],
    matchFormat = "bo1",
    tournamentRoundLabel = "",
    rulesetBadge = "",
  } = opts || {};

  let finished = false;
  let resolveFn = null;
  const timers = new Set();

  const wait = (ms) =>
    new Promise((res) => {
      const t = setTimeout(() => {
        timers.delete(t);
        res();
      }, ms);
      timers.add(t);
    });

  const cleanup = () => {
    timers.forEach((t) => clearTimeout(t));
    timers.clear();
  };

  const finish = (val) => {
    if (finished) return;
    finished = true;
    cleanup();
    resolveFn?.(val);
  };

  const toss = chooserSide !== 0 && chooserSide !== 1;
  root.innerHTML = `
    <div class="vault-screen-bg match-pre-stage">
      <div class="match-pre-card" id="match-pre-card">
        <img class="coin-crest" src="/assets/tournament/coin-toss-crest.png" alt="">
        <h2 class="match-pre-title">${toss ? "MILLENNIUM COIN TOSS" : "TURN ORDER"}</h2>
        <div class="match-pre-body${toss ? " has-toss" : ""}" id="match-pre-body">
          <div class="match-pre-visual"></div>
          <div class="match-pre-status" aria-live="polite"></div>
        </div>
      </div>
    </div>
  `;

  const visual = root.querySelector(".match-pre-visual");
  const status = root.querySelector(".match-pre-status");
  const reveal = (html) => {
    status.innerHTML = `<div class="match-pre-reveal">${html}</div>`;
  };

  const announceChoice = async (side, startingPlayer) => {
    if (finished) return;
    reveal(`
      <div class="match-pre-decision">
        <strong class="${side === 0 ? "is-you" : "is-opps"}">${side === 0 ? "You" : "Opps"}</strong>
        chose to <span>${startingPlayer === side ? "GO FIRST" : "GO SECOND"}</span>
      </div>
    `);
    await wait(isSpectate ? 950 : 1250);
    finish({ startingPlayer });
  };

  const chooseTurn = (side, tossFace = "") => {
    if (finished) return;
    if (isSpectate || side === 1) {
      const second = side === 0 ? p0PreferSecond : p1PreferSecond;
      return announceChoice(side, second ? 1 - side : side);
    }
    reveal(`
      ${tossFace ? `<div class="coin-result-badge">${tossFace} — YOU WON THE TOSS</div>` : ""}
      <div class="coin-result-sub"><strong>Choose turn order</strong> to begin Game ${escapeHtml(String(gameNumber))}</div>
      <div class="match-pre-actions">
        <button type="button" id="btn-go-first" class="blade-btn blade-gold match-choice-btn"><strong>GO FIRST</strong></button>
        <button type="button" id="btn-go-second" class="blade-btn blade-dark match-choice-btn"><strong>GO SECOND</strong></button>
      </div>
    `);
    for (const [index, button] of status.querySelectorAll(".match-choice-btn").entries()) {
      button.addEventListener("click", () => {
        sfx.activateSpell();
        announceChoice(0, index);
      });
    }
  };

  const runCoinFlipAnimation = async (calledHeads) => {
    if (finished) return;
    const isHeads = Math.random() < 0.5;
    const playerWonToss = isSpectate ? isHeads : calledHeads === isHeads;
    const coinWinner = playerWonToss ? 0 : 1;
    const flipMs = isSpectate ? 860 : 1080;

    sfx.cardFlip?.();
    visual.innerHTML = `
      <div class="coin3d-wrap">
        <div class="coin3d" style="--end:${isHeads ? "0deg" : "180deg"}; --flip-ms:${flipMs}ms">
          <div class="coin-face coin-heads"><img src="/assets/coin_heads.png" alt="HEADS" /></div>
          <div class="coin-face coin-tails"><img src="/assets/coin_tails.png" alt="TAILS" /></div>
        </div>
      </div>
    `;
    status.innerHTML = `
      <div class="chance-result ${playerWonToss ? "is-good" : "is-bad"}" style="--reveal-delay:${Math.round(flipMs * 0.92)}ms">
        ${isHeads ? "HEADS" : "TAILS"}
      </div>
    `;

    await wait(flipMs + 520);
    if (finished) return;

    if (!isSpectate && playerWonToss) sfx.packRip?.(false);
    chooseTurn(coinWinner, isHeads ? "HEADS" : "TAILS");
  };

  const promise = new Promise((resolve) => {
    resolveFn = resolve;
    if (!toss) {
      chooseTurn(chooserSide);
      return;
    }

    // Game 1 or Draw 0-0: Coin Toss
    if (isSpectate) {
      runCoinFlipAnimation(true);
      return;
    }

    visual.innerHTML = `
      <div class="coin-call-preview">
        <button type="button" id="btn-call-heads" class="coin-call-card">
          <img src="/assets/coin_heads.png" alt="HEADS" />
          <strong>HEADS</strong>
        </button>
        <button type="button" id="btn-call-tails" class="coin-call-card">
          <img src="/assets/coin_tails.png" alt="TAILS" />
          <strong>TAILS</strong>
        </button>
      </div>
    `;

    visual.querySelector("#btn-call-heads")?.addEventListener("click", () => {
      sfx.click();
      runCoinFlipAnimation(true);
    });
    visual.querySelector("#btn-call-tails")?.addEventListener("click", () => {
      sfx.click();
      runCoinFlipAnimation(false);
    });
  });

  return {
    promise,
    cancel: () => finish({ cancelled: true }),
  };
}

/**
 * Full-screen Between-Game Side Decking Screen for Bo3 & Tournament matches.
 * Strictly requires final Main & Extra counts to match original Game 1 counts.
 *
 * Returns { promise, cancel }.
 */
export function runSideDeckOverlay(root, ctx, opts) {
  const {
    gameNumber = 2,
    origCounts = { main: 40, extra: 0, side: 0 },
    currentDeck = { main: [], extra: [], side: [] },
    deckSkinSource = null,
  } = opts || {};

  const { profile } = ctx;
  let workingMain = [...(currentDeck.main || [])];
  let workingExtra = [...(currentDeck.extra || [])];
  let workingSide = [...(currentDeck.side || [])];
  const initialSnapshot = {
    main: [...workingMain],
    extra: [...workingExtra],
    side: [...workingSide],
  };

  let finished = false;
  let resolveFn = null;
  const inspFoilHost = createInspectorFoilHost();
  let hover = null;

  const cleanup = () => {
    hover?.destroy?.();
    inspFoilHost.destroy();
  };

  const finish = (val) => {
    if (finished) return;
    finished = true;
    cleanup();
    resolveFn?.(val);
  };

  root.innerHTML = `
    <div class="vault-screen-bg siding-screen">
      <header class="game-top-bar siding-actions" aria-label="Side Deck">
        <button type="button" id="btn-siding-forfeit" class="blade-btn blade-danger btn-xs">EXIT MATCH</button>
        <div class="siding-message" role="status"></div>
        <div class="siding-actions-right">
          <button type="button" id="btn-siding-reset" class="blade-btn blade-dark">↺ RESET</button>
          <button type="button" id="btn-siding-confirm" class="blade-btn blade-gold">CONFIRM &amp; START GAME ${gameNumber}</button>
        </div>
      </header>

      <div class="deck-studio-layout siding-layout">
        <aside class="studio-inspector" id="siding-inspector"></aside>

        <section class="studio-trunk siding-main-col">
          <div class="deck-zone-tabs" role="group" aria-label="Deck view">
            <button type="button" class="deck-zone-tab" data-zone="main" aria-controls="siding-main-grid">MAIN DECK <strong><span id="sm-count"></span> / ${origCounts.main}</strong></button>
            <button type="button" class="deck-zone-tab" data-zone="extra" aria-controls="siding-extra-grid">EXTRA DECK <strong><span id="se-count"></span> / ${origCounts.extra}</strong></button>
          </div>
          <div class="siding-tray">
            <div class="siding-card-grid" id="siding-main-grid"></div>
            <div class="siding-card-grid" id="siding-extra-grid" hidden></div>
          </div>
        </section>

        <aside class="studio-deck-panel siding-side-col">
          <div class="siding-side-inner">
            <div class="deck-header-banner">SIDE DECK <strong><span id="ss-count"></span> / ${origCounts.side}</strong></div>
            <div class="deck-list-scroll" id="siding-side-grid"></div>
          </div>
        </aside>
      </div>
    </div>
  `;

  const inspEl = root.querySelector("#siding-inspector");
  hover = createInspectorHover(root, inspEl);

  const countById = (arr) => {
    const map = new Map();
    for (const c of arr || []) {
      if (c?.id !== undefined) map.set(c.id, (map.get(c.id) || 0) + 1);
    }
    return map;
  };
  const initMainCounts = countById(initialSnapshot.main);
  const initExtraCounts = countById(initialSnapshot.extra);
  const initSideCounts = countById(initialSnapshot.side);

  const inspectCard = (card) => {
    if (!card) return;
    const skinIndex = resolveCardSkin(card, { profile, deck: deckSkinSource, side: 0 });
    renderCardInspector(inspEl, card, null, null, {
      skinIndex,
      foilHost: inspFoilHost,
      onZoom: (c) => {
        hover.cancel();
        openZoomCardModal(c);
      },
    });
  };
  inspectCard(workingSide[0] || workingMain[0] || null);

  const tabs = root.querySelectorAll(".siding-main-col [data-zone]");
  const showZone = zone => {
    tabs.forEach(tab => {
      const active = tab.dataset.zone === zone;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-pressed", String(active));
      root.querySelector("#" + tab.getAttribute("aria-controls")).hidden = !active;
    });
  };
  tabs.forEach(tab => tab.addEventListener("click", () => {
    sfx.click();
    showZone(tab.dataset.zone);
  }));
  showZone("main");

  const renderSidingLists = () => {
    const mainOk = workingMain.length === origCounts.main;
    const extraOk = workingExtra.length === origCounts.extra;
    const sideOk = workingSide.length === origCounts.side;
    const allValid = mainOk && extraOk && sideOk;

    tabs.forEach(tab => {
      const ok = tab.dataset.zone === "main" ? mainOk : extraOk;
      tab.classList.toggle("valid", ok);
      tab.classList.toggle("invalid", !ok);
    });
    root.querySelector("#sm-count").textContent = String(workingMain.length);
    root.querySelector("#se-count").textContent = String(workingExtra.length);
    root.querySelector("#ss-count").textContent = String(workingSide.length);

    const confirmBtn = root.querySelector("#btn-siding-confirm");
    const msgEl = root.querySelector(".siding-message");
    confirmBtn.disabled = !allValid;
    root.querySelector(".siding-side-col .deck-header-banner").classList.toggle("invalid", !sideOk);
    msgEl.classList.toggle("invalid", !allValid);
    msgEl.classList.toggle("is-info", origCounts.side === 0);
    if (origCounts.side === 0) {
      msgEl.textContent = "No Side Deck registered. Ready for the next game.";
    } else if (!allValid) {
      msgEl.textContent = `Main (${workingMain.length}/${origCounts.main}) and Extra (${workingExtra.length}/${origCounts.extra}) must match Game 1.`;
    } else {
      msgEl.textContent = "Deck counts valid. Your Game 1 deck returns after the match.";
    }

    const bindMove = (el, card, cards, move) => {
      el.addEventListener("click", () => {
        hover.cancel();
        sfx.click();
        move();
        renderSidingLists();
      });
      el.addEventListener("contextmenu", ev => {
        ev.preventDefault();
        hover.cancel();
        openZoomCardModal(card, { cards });
      });
    };

    const renderDeck = (zone, cards, baseCounts) => {
      const grid = root.querySelector("#siding-" + zone + "-grid");
      grid.replaceChildren();
      if (!cards.length) {
        grid.innerHTML = `<div class="siding-empty-note">${zone === "extra" ? "No Extra Deck cards" : "Empty"}</div>`;
      }
      const seen = new Map();
      cards.forEach((card, idx) => {
        const count = (seen.get(card.id) || 0) + 1;
        seen.set(card.id, count);
        const added = count > (baseCounts.get(card.id) || 0);
        const tile = createHdCard(card, {
          size: "grid", tilt: false, badge: added ? "IN" : "",
          skin: resolveCardSkin(card, { profile, deck: deckSkinSource, side: 0 }),
          onInspect: c => hover.enter(tile, () => inspectCard(c)),
        });
        tile.classList.add("siding-card-tile");
        if (added) tile.classList.add("is-sided-in");
        tile.title = "Move to Side Deck";
        bindMove(tile, card, cards, () => workingSide.push(...cards.splice(idx, 1)));
        grid.appendChild(tile);
      });
    };
    renderDeck("main", workingMain, initMainCounts);
    renderDeck("extra", workingExtra, initExtraCounts);

    // Deck Studio groups copies by card. Each click returns just one copy.
    const list = root.querySelector("#siding-side-grid");
    const previousTop = list.scrollTop;
    list.replaceChildren();
    const counts = countById(workingSide);
    if (!counts.size) list.innerHTML = '<div class="siding-empty-note">Empty</div>';
    for (const [id, count] of counts) {
      const idx = workingSide.findIndex(c => c.id === id);
      const card = workingSide[idx];
      const extra = isExtraDeckCard(card);
      const row = createDeckStripRow({
        card,
        count,
        isExtra: extra,
        outBadge: count > (initSideCounts.get(id) || 0),
        swapBtn: true,
        title: card.name + " → " + (extra ? "Extra Deck" : "Main Deck"),
      });
      row.addEventListener("mouseenter", () => hover.enter(row, () => inspectCard(card)));
      bindMove(row, card, workingSide, () => {
        (extra ? workingExtra : workingMain).push(...workingSide.splice(idx, 1));
        showZone(extra ? "extra" : "main");
      });
      list.appendChild(row);
    }
    list.scrollTop = previousTop;
  };

  root.querySelector("#btn-siding-reset")?.addEventListener("click", () => {
    sfx.click();
    workingMain = [...initialSnapshot.main];
    workingExtra = [...initialSnapshot.extra];
    workingSide = [...initialSnapshot.side];
    showZone("main");
    renderSidingLists();
  });

  root.querySelector("#btn-siding-confirm")?.addEventListener("click", () => {
    if (workingMain.length !== origCounts.main || workingExtra.length !== origCounts.extra) return;
    sfx.activateSpell();
    finish({
      confirmed: true,
      main: workingMain,
      extra: workingExtra,
      side: workingSide,
    });
  });

  root.querySelector("#btn-siding-forfeit")?.addEventListener("click", () => {
    sfx.click();
    finish({ cancelled: true });
  });

  renderSidingLists();

  const promise = new Promise((resolve) => {
    resolveFn = resolve;
  });

  return {
    promise,
    cancel: () => finish({ cancelled: true }),
  };
}
