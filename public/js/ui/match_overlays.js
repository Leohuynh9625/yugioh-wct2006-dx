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
    p0Name = "YOU",
    p1Name = "OPPONENT",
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

  const matchTag = [
    tournamentRoundLabel ? tournamentRoundLabel.toUpperCase() : "",
    matchFormat === "bo3" ? `MATCH BO3 • GAME ${gameNumber} (${score[0]} – ${score[1]})` : "SINGLE DUEL",
    rulesetBadge || "",
  ]
    .filter(Boolean)
    .join(" • ");

  root.innerHTML = `
    <div class="vault-screen-bg match-pre-stage">
      <div class="match-pre-card" id="match-pre-card">
        <div class="match-pre-tag">${escapeHtml(matchTag)}</div>
        <div class="match-pre-vs">
          <span class="mpv-name is-p0">${escapeHtml(p0Name)}</span>
          <span class="mpv-vs">VS</span>
          <span class="mpv-name is-p1">${escapeHtml(p1Name)}</span>
        </div>
        <div id="match-pre-body" class="match-pre-body"></div>
      </div>
    </div>
  `;

  const bodyEl = root.querySelector("#match-pre-body");
  let resultCoin = "";

  const showTurnChoiceButtons = (headline) => {
    if (finished) return;
    bodyEl.innerHTML = `
      ${resultCoin}
      <h2 class="match-pre-title is-gold">${escapeHtml(headline)}</h2>
      <div class="match-pre-actions">
        <button type="button" id="btn-go-first" class="blade-btn blade-gold match-choice-btn">
          <strong>GO FIRST</strong>
        </button>
        <button type="button" id="btn-go-second" class="blade-btn blade-dark match-choice-btn">
          <strong>GO SECOND</strong>
        </button>
      </div>
    `;
    bodyEl.querySelector("#btn-go-first")?.addEventListener("click", () => {
      sfx.activateSpell();
      finish({ startingPlayer: 0 });
    });
    bodyEl.querySelector("#btn-go-second")?.addEventListener("click", () => {
      sfx.activateSpell();
      finish({ startingPlayer: 1 });
    });
  };

  const announceAutoTurnChoice = async (deciderSide, reasonText) => {
    if (finished) return;
    const deciderName = deciderSide === 0 ? p0Name : p1Name;
    const preferSecond = deciderSide === 0 ? p0PreferSecond : p1PreferSecond;
    const startingPlayer = preferSecond ? 1 - deciderSide : deciderSide;
    const choiceWord = preferSecond ? "GO SECOND" : "GO FIRST";

    bodyEl.innerHTML = `
      ${resultCoin}
      <h2 class="match-pre-title">${escapeHtml(reasonText)}</h2>
      <div class="match-pre-decision">
        <strong>${escapeHtml(deciderName)}</strong> chose to <span>${choiceWord}</span>
      </div>
      <div class="match-pre-actions">
        <button type="button" id="btn-pre-proceed" class="blade-btn blade-gold btn-xs">START DUEL</button>
      </div>
    `;
    bodyEl.querySelector("#btn-pre-proceed")?.addEventListener("click", () => {
      sfx.click();
      finish({ startingPlayer });
    });
    await wait(isSpectate ? 950 : 1250);
    finish({ startingPlayer });
  };

  const runCoinFlipAnimation = async (calledHeads) => {
    if (finished) return;
    const isHeads = Math.random() < 0.5;
    resultCoin = `<img class="match-result-coin" src="/assets/coin_${isHeads ? "heads" : "tails"}.png" alt="${isHeads ? "Heads" : "Tails"}">`;
    const playerWonToss = isSpectate ? isHeads : calledHeads === isHeads;
    const coinWinner = playerWonToss ? 0 : 1;
    const flipMs = isSpectate ? 860 : 1080;

    sfx.cardFlip?.();
    bodyEl.innerHTML = `
      <h2 class="match-pre-title">MILLENNIUM COIN TOSS</h2>
      <p class="match-pre-sub">${
        isSpectate
          ? `Tossing coin between ${escapeHtml(p0Name)} &amp; ${escapeHtml(p1Name)}...`
          : `You called <strong>${calledHeads ? "HEADS" : "TAILS"}</strong>`
      }</p>
      <div class="coin3d-wrap">
        <div class="coin3d" style="--end:${isHeads ? "0deg" : "180deg"}; --flip-ms:${flipMs}ms">
          <div class="coin-face coin-heads"><img src="/assets/coin_heads.png" alt="HEADS" /></div>
          <div class="coin-face coin-tails"><img src="/assets/coin_tails.png" alt="TAILS" /></div>
        </div>
      </div>
      <div class="chance-result ${playerWonToss ? "is-good" : "is-bad"}" style="--reveal-delay:${Math.round(flipMs * 0.92)}ms">
        ${isHeads ? "HEADS" : "TAILS"}
      </div>
    `;

    await wait(flipMs + 520);
    if (finished) return;

    root.querySelector(".match-pre-vs")?.remove();
    if (!isSpectate && coinWinner === 0) {
      sfx.packRip?.(false);
      showTurnChoiceButtons("YOU WON THE COIN TOSS!");
    } else {
      const winnerName = coinWinner === 0 ? p0Name : p1Name;
      await announceAutoTurnChoice(coinWinner, `${winnerName} WON THE COIN TOSS`);
    }
  };

  const promise = new Promise((resolve) => {
    resolveFn = resolve;

    if (chooserSide === 0 || chooserSide === 1) {
      // Game 2 / Game 3: Loser of previous game picks turn order
      if (!isSpectate && chooserSide === 0) {
        showTurnChoiceButtons(`GAME ${gameNumber} • CHOOSE TURN ORDER`);
      } else {
        const loserName = chooserSide === 0 ? p0Name : p1Name;
        announceAutoTurnChoice(chooserSide, `GAME ${gameNumber} • ${loserName} CHOOSES TURN ORDER`);
      }
      return;
    }

    // Game 1 or Draw 0-0: Coin Toss
    if (isSpectate) {
      runCoinFlipAnimation(true);
      return;
    }

    bodyEl.innerHTML = `
      <h2 class="match-pre-title is-gold">MILLENNIUM COIN TOSS</h2>
      <p class="match-pre-sub">Call Heads or Tails — the winner decides who goes First or Second.</p>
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

    bodyEl.querySelector("#btn-call-heads")?.addEventListener("click", () => {
      sfx.click();
      runCoinFlipAnimation(true);
    });
    bodyEl.querySelector("#btn-call-tails")?.addEventListener("click", () => {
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
          <div class="siding-card-grid" id="siding-main-grid"></div>
          <div class="siding-card-grid" id="siding-extra-grid" hidden></div>
        </section>

        <aside class="studio-deck-panel siding-side-col">
          <div class="deck-header-banner">SIDE DECK <strong><span id="ss-count"></span> / ${origCounts.side}</strong></div>
          <div class="deck-list-scroll" id="siding-side-grid"></div>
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
