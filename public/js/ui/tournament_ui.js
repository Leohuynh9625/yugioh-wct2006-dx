/**
 * 32-Duelist World Championship Tournament Mode (5-Round Bo3 Knockout Bracket).
 * Pure bracket/seeding/simulation logic is exported separately for headless testing.
 */

import { gameHeader } from "./game_header.js";
import { sfx } from "../audio.js";
import { resolveCardByName, resolveNamesToCards, resolveDeckCoverCard } from "../data/presets.js";
import { inferBossNativeEra, formatRulesetShort } from "../engine/boss_profiles.js";
import { artCropUrl, createGlitchAvatarHtml, createHdCard, escapeHtml } from "./card_render.js";
import { recoverBossPortrait } from "./token_art.js";
import { openConfirmModal, openEquipDeckModal } from "./ui_kit.js";

export const TOURNAMENT_ROUNDS = Object.freeze([
  Object.freeze({ index: 0, name: "ROUND OF 32", short: "R32", matchCount: 16, elimDp: 150 }),
  Object.freeze({ index: 1, name: "ROUND OF 16", short: "R16", matchCount: 8, elimDp: 500 }),
  Object.freeze({ index: 2, name: "QUARTERFINALS", short: "QF", matchCount: 4, elimDp: 1200 }),
  Object.freeze({ index: 3, name: "SEMIFINALS", short: "SF", matchCount: 2, elimDp: 2500 }),
  Object.freeze({ index: 4, name: "GRAND FINALS", short: "FINAL", matchCount: 1, elimDp: 3500, champDp: 6000 }),
]);

const TROPHY_SVG = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v4a6 6 0 0 1-12 0V3zm0 2H3v2a3 3 0 0 0 3 3m12-5h3v2a3 3 0 0 1-3 3M12 13v4m-4 4h8m-6-4h4l1 4H9l1-4z"/></svg>`;

function shuffleInPlace(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function toEntrantFromBoss(boss, customGlitch) {
  const isGlitchCustom = Boolean(boss.isGlitchBoss && customGlitch?.mainIds?.length >= 20);
  return {
    id: boss.id,
    isPlayer: false,
    name: isGlitchCustom && customGlitch.name ? `GLITCH // ${customGlitch.name}` : boss.name,
    title: boss.title || "Challenger",
    tier: Number(boss.tier || 3),
    bossProfile: boss.bossProfile || "Standard",
    avatarId: boss.isGlitchBoss ? null : (boss.avatarId || null),
    avatarCardName: boss.avatarCardName || "Kuriboh",
    alternateArtName: boss.alternateArtName || null,
    portraitOnly: Boolean(boss.portraitOnly),
    isGlitchBoss: Boolean(boss.isGlitchBoss),
  };
}

/**
 * Generates a fresh 32-Duelist Seeded Knockout Tournament (1 Player + 31 distinct Bosses).
 * Top Seeds (Tier 6/5) are distributed across 8 separated octants so difficulty escalates naturally
 * from Round of 32 -> Round of 16 -> Quarterfinals -> Semifinals -> Grand Finals.
 */
export function createSeededTournament32({
  playerName = "WCT Challenger",
  lockedDeck,
  cpuOpponents = [],
  glitchBossDeck = null,
  rng = Math.random,
} = {}) {
  const hasCustomGlitch = Boolean(glitchBossDeck?.mainIds?.length >= 20);
  const eligible = cpuOpponents.filter((c) => !c.isGlitchBoss || hasCustomGlitch);

  const byTier = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
  for (const b of eligible) {
    const t = Math.max(1, Math.min(6, Number(b.tier || 3)));
    byTier[t].push(b);
  }
  for (const t of [1, 2, 3, 4, 5, 6]) shuffleInPlace(byTier[t], rng);

  const pickedIds = new Set();
  const pullFrom = (tiers, count) => {
    const out = [];
    for (const t of tiers) {
      for (const b of byTier[t]) {
        if (out.length >= count) break;
        if (!pickedIds.has(b.id)) {
          pickedIds.add(b.id);
          out.push(b);
        }
      }
      if (out.length >= count) break;
    }
    return out;
  };

  // 8 Top Seeds (Tier 6 prioritized), 8 High-Mid Seeds (Tier 4-5), 15 Challengers (Tier 1-3)
  const topSeeds = pullFrom([6, 5, 4, 3, 2, 1], 8);
  const midSeeds = pullFrom([5, 4, 3, 6, 2, 1], 8);
  const lowSeeds = pullFrom([1, 2, 3, 4, 5, 6], 15);
  shuffleInPlace(topSeeds, rng);
  shuffleInPlace(midSeeds, rng);
  shuffleInPlace(lowSeeds, rng);

  // Ensure Player's Round 1 opponent (slot 1) is a Tier 1-2 challenger when available
  const r1Idx = lowSeeds.findIndex((b) => Number(b.tier || 3) <= 2);
  if (r1Idx > 0) {
    [lowSeeds[0], lowSeeds[r1Idx]] = [lowSeeds[r1Idx], lowSeeds[0]];
  }

  const slots = new Array(32).fill(null);
  slots[0] = {
    id: "__player__",
    isPlayer: true,
    name: playerName || "WCT Challenger",
    title: "Challenger",
    tier: 0,
    bossProfile: "Player",
    avatarId: null,
  };

  // Separated octants for the 8 Top Seeds (player is in octant 0 slot 0, so octant 0 top seed sits at slot 3 -> R16/QF clash!)
  const topSlots = [3, 7, 11, 15, 19, 23, 27, 31];
  const midSlots = [2, 5, 9, 13, 17, 21, 25, 29];
  const lowSlots = [1, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30];

  topSlots.forEach((slotIdx, i) => {
    if (topSeeds[i]) slots[slotIdx] = toEntrantFromBoss(topSeeds[i], glitchBossDeck);
  });
  midSlots.forEach((slotIdx, i) => {
    if (midSeeds[i]) slots[slotIdx] = toEntrantFromBoss(midSeeds[i], glitchBossDeck);
  });
  lowSlots.forEach((slotIdx, i) => {
    if (lowSeeds[i]) slots[slotIdx] = toEntrantFromBoss(lowSeeds[i], glitchBossDeck);
  });

  // Fallback fill if pool was somehow smaller
  const remaining = eligible.filter((b) => !pickedIds.has(b.id));
  for (let i = 0; i < 32; i++) {
    if (!slots[i] && remaining.length) {
      slots[i] = toEntrantFromBoss(remaining.shift(), glitchBossDeck);
    }
  }

  const rounds = TOURNAMENT_ROUNDS.map((r) =>
    Array.from({ length: r.matchCount }, (_, mIdx) => ({
      round: r.index,
      matchIndex: mIdx,
      a: r.index === 0 ? slots[mIdx * 2].id : null,
      b: r.index === 0 ? slots[mIdx * 2 + 1].id : null,
      score: null, // [winsA, winsB]
      winnerId: null,
    })),
  );

  const entrants = {};
  for (const s of slots) {
    if (s) entrants[s.id] = s;
  }

  return {
    id: `wct_cup_${Date.now()}`,
    createdAt: new Date().toISOString(),
    status: "active", // "active" | "champion" | "eliminated"
    currentRound: 0,
    championId: null,
    eliminatedRound: null,
    rewardClaimedDp: 0,
    lockedDeck: {
      id: lockedDeck.id || "custom",
      name: lockedDeck.name || "Tournament Deck",
      mainIds: [...(lockedDeck.mainIds || [])],
      fusionIds: [...(lockedDeck.fusionIds || [])],
      sideIds: [...(lockedDeck.sideIds || [])],
      coverCardId: lockedDeck.coverCardId || null,
      coverCardName: lockedDeck.coverCardName || null,
      deckSkin: lockedDeck.deckSkin ?? null,
      deckCardSkins: lockedDeck.deckCardSkins ? { ...lockedDeck.deckCardSkins } : {},
    },
    entrants,
    rounds,
  };
}

/**
 * Simulates an AI-vs-AI Bo3 match in the bracket with tier-weighted realistic scores (2-0 or 2-1).
 */
export function simulateAiBracketMatch(entA, entB, rng = Math.random) {
  const tierA = Number(entA?.tier || 3);
  const tierB = Number(entB?.tier || 3);
  const profBonus = (p) =>
    p === "Apex" ? 0.06 : p === "Virtuoso" ? 0.03 : p === "Sentinel" ? 0.02 : p === "Juggernaut" ? 0.02 : 0;

  let pA = 0.5 + (tierA - tierB) * 0.11 + (profBonus(entA?.bossProfile) - profBonus(entB?.bossProfile));
  pA = Math.max(0.14, Math.min(0.86, pA));

  let winsA = 0;
  let winsB = 0;
  while (winsA < 2 && winsB < 2) {
    if (rng() < pA) winsA++;
    else winsB++;
  }
  return {
    winnerId: winsA > winsB ? entA.id : entB.id,
    score: [winsA, winsB],
  };
}

export function findPlayerCurrentMatch(tourney) {
  if (!tourney || tourney.status !== "active") return null;
  const roundList = tourney.rounds?.[tourney.currentRound];
  if (!roundList) return null;
  return roundList.find((m) => m.a === "__player__" || m.b === "__player__") || null;
}

/**
 * Advances the tournament after the player completes their current Bo3 match.
 * Auto-resolves all remaining AI-vs-AI matches in the round (and remaining rounds if eliminated).
 * Returns { rewardDp, becameChampion, eliminated, championId }.
 */
export function advanceTournamentRound(tourney, playerResult, rng = Math.random) {
  if (!tourney || tourney.status !== "active") {
    return { rewardDp: 0, becameChampion: false, eliminated: false, championId: tourney?.championId || null };
  }

  const rIdx = tourney.currentRound;
  const roundInfo = TOURNAMENT_ROUNDS[rIdx];
  const roundMatches = tourney.rounds[rIdx];
  const playerMatch = roundMatches.find((m) => m.a === "__player__" || m.b === "__player__");
  if (!playerMatch) {
    return { rewardDp: 0, becameChampion: false, eliminated: false, championId: tourney.championId };
  }

  const playerIsA = playerMatch.a === "__player__";
  const oppId = playerIsA ? playerMatch.b : playerMatch.a;
  const rawScore = Array.isArray(playerResult?.score) ? playerResult.score : playerResult?.won ? [2, 0] : [0, 2];
  const pWins = Number(rawScore[0] || 0);
  const oWins = Number(rawScore[1] || 0);
  const won = Boolean(playerResult?.won);

  playerMatch.score = playerIsA
    ? [won ? Math.max(2, pWins) : pWins, won ? oWins : Math.max(2, oWins)]
    : [won ? oWins : Math.max(2, oWins), won ? Math.max(2, pWins) : pWins];
  playerMatch.winnerId = won ? "__player__" : oppId;

  // Resolve all AI-vs-AI matches in this round
  const resolveRemainingRound = (roundIndex) => {
    const matches = tourney.rounds[roundIndex];
    for (const m of matches) {
      if (m.winnerId) continue;
      const eA = tourney.entrants[m.a];
      const eB = tourney.entrants[m.b];
      if (!eA && eB) {
        m.winnerId = eB.id;
        m.score = [0, 2];
      } else if (eA && !eB) {
        m.winnerId = eA.id;
        m.score = [2, 0];
      } else if (eA && eB) {
        const res = simulateAiBracketMatch(eA, eB, rng);
        m.winnerId = res.winnerId;
        m.score = res.score;
      }
    }
    // Populate next round pairings
    if (roundIndex + 1 < tourney.rounds.length) {
      const nextMatches = tourney.rounds[roundIndex + 1];
      for (let i = 0; i < nextMatches.length; i++) {
        nextMatches[i].a = matches[i * 2].winnerId;
        nextMatches[i].b = matches[i * 2 + 1].winnerId;
      }
    }
  };

  resolveRemainingRound(rIdx);

  if (won) {
    if (rIdx >= TOURNAMENT_ROUNDS.length - 1) {
      tourney.status = "champion";
      tourney.championId = "__player__";
      const rewardDp = roundInfo.champDp || 6000;
      tourney.rewardClaimedDp = rewardDp;
      return { rewardDp, becameChampion: true, eliminated: false, championId: "__player__" };
    }
    tourney.currentRound = rIdx + 1;
    return { rewardDp: 0, becameChampion: false, eliminated: false, championId: null };
  }

  // Eliminated: simulate the remaining rounds so the full bracket crowns a Champion
  tourney.status = "eliminated";
  tourney.eliminatedRound = rIdx;
  for (let rr = rIdx + 1; rr < tourney.rounds.length; rr++) {
    resolveRemainingRound(rr);
  }
  tourney.championId = tourney.rounds[TOURNAMENT_ROUNDS.length - 1][0].winnerId;
  const rewardDp = roundInfo.elimDp || 150;
  tourney.rewardClaimedDp = rewardDp;
  return { rewardDp, becameChampion: false, eliminated: true, championId: tourney.championId };
}

function resolveFullBossFromEntrant(entrant, cpuOpponents, glitchBossDeck) {
  const base = cpuOpponents.find((c) => c.id === entrant?.id) || cpuOpponents[0];
  if (base?.isGlitchBoss && glitchBossDeck?.mainIds?.length >= 20) {
    return {
      ...base,
      name: glitchBossDeck.name ? `GLITCH // ${glitchBossDeck.name}` : base.name,
      mainIds: [...glitchBossDeck.mainIds],
      fusionIds: [...(glitchBossDeck.fusionIds || [])],
      sideIds: [...(glitchBossDeck.sideIds || [])],
    };
  }
  return base;
}

export function renderTournamentScreen(root, ctx) {
  const { profile, byId, byName, cpuOpponents, saveProfile, notify, onBack, navigate, getActiveDeck } = ctx;
  const activeRuleset = formatRulesetShort(profile.settings?.ruleset || "AUTO");

  const renderLobby = () => {
    const deck = getActiveDeck();
    const aceCard =
      resolveDeckCoverCard(deck, byId, byName, null) ||
      byId.get(deck.mainIds?.[0]) ||
      ctx.cards[0];
    const mainLen = deck.mainIds?.length || 0;
    const extraLen = deck.fusionIds?.length || 0;
    const sideLen = deck.sideIds?.length || 0;
    const deckLegal = mainLen >= 40 && mainLen <= 60;

    root.innerHTML = `
      <div class="vault-screen-bg tournament-screen tourney-lobby">
        ${gameHeader("tourney", `WORLD CHAMPIONSHIP • 32-DUELIST TOURNAMENT`, profile.dp)}

        <div class="tourney-lobby-stage">
          <div class="tourney-lobby-layout">
            <section class="tourney-lobby-info">
              <div class="slab-tag">WORLD CHAMPIONSHIP</div>
              <div class="slab-inner info-inner">
                <div class="info-hero">
                  <img class="cup-emblem" src="/assets/tournament_crest.png" alt="">
                  <h1 class="tourney-lobby-title">Knockout Cup</h1>
                  <p class="cup-format">32 Duelists <span class="dot">•</span> 5 rounds <span class="dot">•</span> Best of 3</p>
                </div>
                <div class="cup-prize">
                  <span class="cup-prize-label">Champion</span>
                  <strong class="cup-prize-amount">${TOURNAMENT_ROUNDS[4].champDp.toLocaleString("en-US")}<small>DP</small></strong>
                  <span class="cup-prize-plus">+ ${TROPHY_SVG} Trophy</span>
                </div>
                <div class="cup-payout-block">
                  <div class="cup-caption">Payout if eliminated (DP)</div>
                  <ol class="cup-route">
                    ${TOURNAMENT_ROUNDS.map(round => `<li title="${round.name}"><span>${round.short}</span><b>${round.elimDp.toLocaleString("en-US")}</b></li>`).join("")}
                  </ol>
                </div>
                <p class="cup-rules">${escapeHtml(activeRuleset)} <span class="dot">•</span> Coin toss <span class="dot">•</span> No Atem assist</p>
                <div class="tourney-trophy-strip">
                  <div class="tts-stat"><span>TITLES</span><strong>${TROPHY_SVG} ${profile.tournamentsWon || 0}</strong></div>
                  <div class="tts-stat"><span>BEST FINISH</span><strong>${
                    profile.tournamentsWon > 0
                      ? "CHAMPION"
                      : profile.tournamentBestRound
                        ? TOURNAMENT_ROUNDS[Math.min(4, profile.tournamentBestRound)]?.name || "—"
                        : "UNRANKED"
                  }</strong></div>
                </div>
              </div>
            </section>

            <aside class="tourney-lobby-deck">
              <div class="slab-tag">DECK REGISTRATION</div>
              <div class="slab-inner deck-inner">
                <div class="tourney-deck-stage" id="tourney-lobby-card"></div>
                <div class="deck-meta">
                  <div class="tdb-name-wrap"><div class="tdb-name" title="${escapeHtml(deck.name)}">${escapeHtml(deck.name)}</div></div>
                  <div class="tdb-counts">
                    <span>MAIN <strong class="${deckLegal ? "" : "count-bad"}">${mainLen}</strong></span>
                    <span>EXTRA <strong>${extraLen}</strong></span>
                    <span>SIDE <strong>${sideLen}</strong>/15</span>
                  </div>
                  <div class="tdb-side-tip ${deckLegal ? "" : "is-invalid"}">
                    ${deckLegal ? "Deck locks on entry. " + (sideLen ? "Side between games." : "Side Deck optional.") : "Main Deck must contain 40–60 cards."}
                  </div>
                </div>
                <div class="tdb-actions">
                  <button type="button" id="btn-tourney-enter" class="blade-btn blade-gold" ${deckLegal ? "" : "disabled"}>
                    ENTER TOURNAMENT
                  </button>
                  <div class="tdb-sub-actions">
                    <button type="button" id="btn-tourney-swap" class="blade-btn blade-dark">
                      CHANGE DECK
                    </button>
                    <button type="button" id="btn-tourney-studio" class="blade-btn blade-dark">
                      DECK STUDIO
                    </button>
                  </div>
                </div>
              </div>
            </aside>
          </div>
        </div>
      </div>
    `;

    const cardHost = root.querySelector("#tourney-lobby-card");
    if (cardHost && aceCard) {
      cardHost.appendChild(createHdCard(aceCard, { size: "showcase", tilt: true }));
    }

    root.querySelector("#tourney-btn-back")?.addEventListener("click", () => {
      sfx.click();
      onBack();
    });
    root.querySelector("#btn-tourney-studio")?.addEventListener("click", () => {
      sfx.click();
      navigate("deck", { returnTo: "tournament", backLabel: "TOURNAMENT" });
    });
    root.querySelector("#btn-tourney-swap")?.addEventListener("click", () => {
      sfx.click();
      openEquipDeckModal({
        profile,
        byId,
        byName,
        activeDeckId: deck.id,
        tag: "EQUIP TOURNAMENT DECK",
        title: "CHOOSE YOUR CHAMPIONSHIP DECK",
        onPick: async ({ id, name, isDraft }) => {
          profile.activeDeckId = id;
          await saveProfile();
          if (isDraft) {
            sfx.click();
            notify(`"${name}" has under 40 Main cards — opening Deck Studio to finish it.`, "info");
            navigate("deck", { returnTo: "tournament", backLabel: "TOURNAMENT" });
            return;
          }
          sfx.activateSpell();
          renderLobby();
          notify(`Equipped "${name}" for Tournament!`, "success");
        },
      });
    });
    root.querySelector("#btn-tourney-enter")?.addEventListener("click", async () => {
      if (!deckLegal) {
        notify("Your equipped deck must have 40–60 Main Deck cards to enter.", "error");
        return;
      }
      sfx.activateSpell();
      profile.activeTournament = createSeededTournament32({
        playerName: profile.duelistName || "WCT Challenger",
        lockedDeck: deck,
        cpuOpponents,
        glitchBossDeck: profile.glitchBossDeck || null,
      });
      await saveProfile();
      notify("Bracket drawn! 32 Duelists locked in — Round of 32 begins!", "success");
      renderBracket();
    });
  };

  const renderBracket = () => {
    const tourney = profile.activeTournament;
    if (!tourney) {
      renderLobby();
      return;
    }

    const playerMatch = findPlayerCurrentMatch(tourney);
    const curRoundInfo = TOURNAMENT_ROUNDS[Math.min(4, tourney.currentRound || 0)];
    let activeWing = tourney.currentRound >= 2 || tourney.status !== "active" ? "finals" : "wingA";
    let scoutedId =
      playerMatch
        ? (playerMatch.a === "__player__" ? playerMatch.b : playerMatch.a)
        : (tourney.championId && tourney.championId !== "__player__" ? tourney.championId : Object.keys(tourney.entrants).find((k) => k !== "__player__"));

    const entrantAvatarHtml = (ent) => {
      if (!ent) return `<span class="tb-av tb-av-empty">?</span>`;
      if (ent.isPlayer) return `<img class="tb-av" src="/assets/avatars/pepe-player.png" alt="${escapeHtml(ent.name)}" />`;
      if (ent.isGlitchBoss) return `<span class="tb-av tb-av-glitch">${createGlitchAvatarHtml()}</span>`;
      if (ent.avatarId) return `<img class="tb-av" src="/assets/avatars/104/${escapeHtml(ent.avatarId)}.png" alt="${escapeHtml(ent.name)}" />`;
      const card = resolveCardByName(byName, ent.avatarCardName);
      return `<img class="tb-av" src="${artCropUrl(card)}" alt="${escapeHtml(ent.name)}" />`;
    };

    const renderMatchCard = (m, finalTitle = "") => {
      const eA = m.a ? tourney.entrants[m.a] : null;
      const eB = m.b ? tourney.entrants[m.b] : null;
      const isPlayerMatch = m.a === "__player__" || m.b === "__player__";
      const isCurrentFocus = playerMatch && playerMatch.round === m.round && playerMatch.matchIndex === m.matchIndex;
      const rowHtml = (ent, slotIdx) => {
        if (!ent) {
          return `<div class="tb-row is-tbd"><span class="tb-av tb-av-empty">?</span><span class="tb-name">TBD</span><span class="tb-score">-</span></div>`;
        }
        const won = m.winnerId && m.winnerId === ent.id;
        const lost = m.winnerId && m.winnerId !== ent.id;
        const scoreVal = Array.isArray(m.score) ? m.score[slotIdx] : "-";
        return `
          <div class="tb-row ${ent.isPlayer ? "is-player" : ""} ${won ? "is-win" : ""} ${lost ? "is-loss" : ""}" data-scout="${escapeHtml(ent.id)}">
            ${entrantAvatarHtml(ent)}
            <span class="tb-name" title="${escapeHtml(ent.name)}">${escapeHtml(ent.name)}</span>
            ${ent.tier ? `<span class="tb-tier">T${ent.tier}</span>` : `<span class="tb-tier is-you">YOU</span>`}
            <span class="tb-score">${scoreVal}</span>
          </div>
        `;
      };
      return `
        <div class="tb-slot ${isPlayerMatch && (!m.winnerId || m.winnerId === "__player__") ? "on-route" : ""}">
          <div class="tb-match ${finalTitle ? "is-final" : ""} ${isPlayerMatch ? "has-player" : ""} ${isCurrentFocus ? "is-live-match" : ""}">
            ${finalTitle ? `<div class="tb-final-title">${finalTitle}</div>` : ""}
            <div class="${finalTitle ? "tb-final-rows" : "tb-match-inner"}">
              ${rowHtml(eA, 0)}
              ${rowHtml(eB, 1)}
            </div>
          </div>
        </div>
      `;
    };

    const crest = '<img class="tb-crest" src="/assets/tournament_crest.png" alt="">';
    const buildWingColumnsHtml = (wing) => {
      if (wing !== "finals") {
        const a = wing === "wingA";
        const label = a ? "A" : "B";
        const rounds = tourney.rounds.slice(0, 4).map(matches => {
          const half = matches.length / 2;
          return a ? matches.slice(0, half) : matches.slice(half);
        });
        const remaining = 16 - rounds.flat().filter(m => m.winnerId).length;
        const winner = tourney.entrants[rounds[3][0].winnerId];
        const titles = ["ROUND OF 32", "ROUND OF 16", "QUARTERFINALS", "SEMIFINAL"];
        return rounds.map((matches, i) => `
          <div class="tb-col ${i === 3 ? "tb-col-final" : ""}">
            <div class="tb-col-title">${titles[i]} ${label}</div>
            <div class="tb-col-list">
              ${i === 3 ? crest : ""}
              ${matches.map(m => renderMatchCard(m)).join("")}
              ${i === 3 ? `<div class="tb-status">
                <strong>WING ${label} &bull; ${winner ? "WINNER" : "STATUS"}</strong>
                <span>${winner ? escapeHtml(winner.name) : remaining + " / 16 DUELISTS REMAIN"}</span>
                <small>${winner ? "GRAND FINALIST" : "BEST OF 3 &bull; SINGLE ELIMINATION"}</small>
              </div>` : ""}
            </div>
          </div>`).join("");
      }
      // Championship Stage: Left QF(A) -> SF(A) -> GRAND FINALS TROPHY <- SF(B) <- Right QF(B)
      const qfA = tourney.rounds[2].slice(0, 2);
      const sfA = tourney.rounds[3].slice(0, 1);
      const finalM = tourney.rounds[4][0];
      const sfB = tourney.rounds[3].slice(1, 2);
      const qfB = tourney.rounds[2].slice(2, 4);
      const champ = tourney.championId ? tourney.entrants[tourney.championId] : null;
      return `
        <div class="tb-col"><div class="tb-col-title">QUARTERFINALS A</div><div class="tb-col-list">${qfA.map(m => renderMatchCard(m)).join("")}</div></div>
        <div class="tb-col"><div class="tb-col-title">SEMIFINAL A</div><div class="tb-col-list">${sfA.map(m => renderMatchCard(m)).join("")}</div></div>
        <div class="tb-col tb-col-final">
          <div class="tb-col-title is-gold">${TROPHY_SVG} GRAND FINALS</div>
          <div class="tb-col-list">
            ${crest}
            ${renderMatchCard(finalM, "CHAMPIONSHIP")}
            ${
              champ
                ? `<div class="tb-champ-banner ${champ.isPlayer ? "is-you" : ""}">
                     <span>${TROPHY_SVG} TOURNAMENT CHAMPION</span>
                     <strong>${escapeHtml(champ.name)}</strong>
                   </div>`
                : `<div class="tb-champ-pending">Best of 3 &bull; 6,000 DP Prize</div>`
            }
          </div>
        </div>
        <div class="tb-col"><div class="tb-col-title">SEMIFINAL B</div><div class="tb-col-list">${sfB.map(m => renderMatchCard(m)).join("")}</div></div>
        <div class="tb-col"><div class="tb-col-title">QUARTERFINALS B</div><div class="tb-col-list">${qfB.map(m => renderMatchCard(m)).join("")}</div></div>
      `;
    };

    const ld = tourney.lockedDeck;
    root.innerHTML = `
      <div class="vault-screen-bg tournament-screen tourney-bracket">
        ${gameHeader("tourney", `WORLD CHAMPIONSHIP • ${tourney.status === "active" ? curRoundInfo.name : tourney.status.toUpperCase()}`, profile.dp)}

        <div class="tourney-bracket-shell">
          <section class="tourney-bracket-main">
            <div class="bracket-hero-bar">
              <div class="ribbon-wrap">
                <img src="/assets/shared/modal/ribbon.png" alt="">
                <span class="ribbon-text">${tourney.status === "active" ? curRoundInfo.name : "FINAL STANDINGS"}</span>
              </div>
              <div class="tourney-locked-pill" title="Deck locked for the entire tournament · ${escapeHtml(ld.name)}">
                LOCKED: <strong>${escapeHtml(ld.name)}</strong> (${ld.mainIds.length}/${ld.fusionIds.length}/${(ld.sideIds || []).length})
              </div>
            </div>
            <div class="bracket-subbar">
              <div class="tab-strip" id="tourney-wing-tabs">
                <button type="button" class="wing-tab ${activeWing === "wingA" ? "active" : ""}" data-wing="wingA">WING A (16)</button>
                <button type="button" class="wing-tab ${activeWing === "finals" ? "active" : ""}" data-wing="finals">FINALS STAGE (TOP 8)</button>
                <button type="button" class="wing-tab ${activeWing === "wingB" ? "active" : ""}" data-wing="wingB">WING B (16)</button>
              </div>
              <div class="subbar-meta">PRIZE: <strong>${TOURNAMENT_ROUNDS[4].champDp.toLocaleString("en-US")} DP</strong> &bull; BEST OF 3</div>
            </div>
            <div class="tourney-tree" id="tourney-tree"></div>
          </section>

          <aside class="tourney-scout-panel" id="tourney-scout-panel"></aside>
        </div>
      </div>
    `;

    const treeEl = root.querySelector("#tourney-tree");
    const scoutEl = root.querySelector("#tourney-scout-panel");

    const renderScout = () => {
      const nextOppId = playerMatch ? (playerMatch.a === "__player__" ? playerMatch.b : playerMatch.a) : null;
      const targetId = scoutedId && tourney.entrants[scoutedId] && scoutedId !== "__player__" ? scoutedId : nextOppId;
      const ent = targetId ? tourney.entrants[targetId] : null;
      const boss = ent ? resolveFullBossFromEntrant(ent, cpuOpponents, profile.glitchBossDeck) : null;
      const avCard = boss ? resolveCardByName(byName, boss.avatarCardName) : null;
      const altCard = boss?.alternateArtName ? resolveCardByName(byName, boss.alternateArtName) : null;
      const bossCards = boss
        ? (Array.isArray(boss.mainIds)
            ? [...boss.mainIds, ...(boss.fusionIds || [])].map((id) => byId.get(id)).filter(Boolean)
            : [...resolveNamesToCards(byName, boss.mainNames || []), ...resolveNamesToCards(byName, boss.fusionNames || [])])
        : [];
      const bossEra = boss ? inferBossNativeEra(boss, bossCards) : "MR5";
      const isNextOpp = Boolean(nextOppId && targetId === nextOppId);

      const portraitHtml = !ent
        ? ""
        : ent.isGlitchBoss
          ? createGlitchAvatarHtml()
          : ent.avatarId && !ent.portraitOnly
            ? `<img class="tourney-standee" src="/assets/avatars/standee/${escapeHtml(ent.avatarId)}.png" alt="${escapeHtml(ent.name)}" />`
            : ent.avatarId
              ? `<img class="tourney-portrait" src="/assets/avatars/400/${escapeHtml(ent.avatarId)}.png" alt="${escapeHtml(ent.name)}" />`
              : `<img class="tourney-portrait" src="${artCropUrl(avCard)}" alt="${escapeHtml(ent.name)}" />`;

      const statusBanner =
        tourney.status === "champion"
          ? `<div class="tourney-result-box is-champ">
               <div class="trb-title">${TROPHY_SVG} WORLD CHAMPION!</div>
               <p>You conquered all 5 Bo3 rounds and earned <strong>+${(tourney.rewardClaimedDp || 6000).toLocaleString()} DP</strong> + 1 Trophy!</p>
             </div>`
          : tourney.status === "eliminated"
            ? `<div class="tourney-result-box is-elim">
                 <div class="trb-title">ELIMINATED IN ${escapeHtml(TOURNAMENT_ROUNDS[tourney.eliminatedRound || 0]?.name || "TOURNAMENT")}</div>
                 <p>Placement payout: <strong>+${(tourney.rewardClaimedDp || 150).toLocaleString()} DP</strong>. Champion: <strong>${escapeHtml(tourney.entrants[tourney.championId]?.name || "—")}</strong>.</p>
               </div>`
            : "";

      scoutEl.innerHTML = `
        <div class="pillar-top">
          <div class="pillar-top-hdr">${isNextOpp ? `NEXT OPPONENT • ${escapeHtml(curRoundInfo.name)}` : "TOURNAMENT SCOUT"}</div>
          <div class="pillar-portrait-slot">${portraitHtml}</div>
          <img class="pillar-top-frame" src="/assets/tournament/scout-pillar-top.png" alt="">
        </div>
        <div class="pillar-mid">
          ${statusBanner}
          ${ent ? `
            <div class="scout-badges">
              <span class="s-pill era">${escapeHtml(bossEra)}</span>
              <span class="s-pill">TIER ${ent.tier}</span>
              <span class="s-pill">${escapeHtml(ent.bossProfile || "Standard")}</span>
            </div>
            <h3 class="scout-name">${escapeHtml(ent.name)}</h3>
            <p class="scout-title">${escapeHtml(ent.title || "")}</p>
            <p class="scout-fog">Decklist hidden under tournament rules.</p>
          ` : ""}
          ${tourney.status === "active" && nextOppId && !isNextOpp ? '<button type="button" class="blade-btn blade-dark" id="btn-tourney-return">BACK TO MATCH</button>' : ""}
        </div>
        <div class="pillar-bot">
          ${
            tourney.status === "active" && nextOppId
              ? `<button type="button" id="btn-tourney-play" class="blade-btn blade-gold">
                   ${isNextOpp ? "START MATCH · BO3" : `PLAY VS ${escapeHtml(tourney.entrants[nextOppId].name)}`}
                 </button>
                 <button type="button" id="btn-tourney-abandon" class="blade-btn blade-danger btn-xs">
                   ABANDON TOURNAMENT
                 </button>`
              : `<button type="button" id="btn-tourney-new" class="blade-btn blade-gold">
                   START NEW CHAMPIONSHIP
                 </button>`
          }
        </div>
      `;

      scoutEl.querySelector("#btn-tourney-return")?.addEventListener("click", () => {
        scoutedId = nextOppId;
        root.querySelector(`[data-wing="${tourney.currentRound >= 2 ? "finals" : "wingA"}"]`).click();
        renderScout();
        scoutEl.querySelector("#btn-tourney-play")?.focus();
      });
      const standee = scoutEl.querySelector(".tourney-standee");
      if (standee && ent?.avatarId) {
        standee.onerror = () => {
          standee.outerHTML = `<img class="tourney-portrait" src="/assets/avatars/400/${escapeHtml(ent.avatarId)}.png" alt="${escapeHtml(ent.name)}" />`;
        };
      } else if (ent && !ent.avatarId && !ent.isGlitchBoss) {
        const img = scoutEl.querySelector(".tourney-portrait");
        if (img) recoverBossPortrait(img, avCard, altCard);
      }

      scoutEl.querySelector("#btn-tourney-play")?.addEventListener("click", () => {
        const oppEntrant = tourney.entrants[nextOppId];
        const oppBoss = resolveFullBossFromEntrant(oppEntrant, cpuOpponents, profile.glitchBossDeck);
        if (!oppBoss) return;
        sfx.click();
        navigate("duel", {
          mode: "cpu",
          isTournament: true,
          matchFormat: "bo3",
          tournamentRoundLabel: curRoundInfo.name,
          playerDeck: tourney.lockedDeck,
          cpuOpponent: oppBoss,
          returnTo: "tournament",
          onTournamentMatchEnd: async (matchRes) => {
            const outcome = advanceTournamentRound(tourney, matchRes);
            if (outcome.becameChampion) {
              profile.tournamentsWon = (profile.tournamentsWon || 0) + 1;
              profile.tournamentBestRound = 4;
              profile.wins = (profile.wins || 0) + 1;
              profile.dp = (profile.dp || 0) + outcome.rewardDp;
            } else if (outcome.eliminated) {
              profile.tournamentBestRound = Math.max(profile.tournamentBestRound || 0, tourney.eliminatedRound || 0);
              profile.losses = (profile.losses || 0) + 1;
              profile.dp = (profile.dp || 0) + outcome.rewardDp;
            } else {
              profile.tournamentBestRound = Math.max(profile.tournamentBestRound || 0, tourney.currentRound || 0);
              profile.wins = (profile.wins || 0) + 1;
            }
            await saveProfile();
            return outcome;
          },
        });
      });

      scoutEl.querySelector("#btn-tourney-abandon")?.addEventListener("click", () => {
        sfx.click();
        openConfirmModal({
          tag: "ABANDON TOURNAMENT",
          tagTone: "danger",
          title: "FORFEIT CURRENT CHAMPIONSHIP?",
          descHtml: "Your current bracket progress will be cleared so you can register a fresh deck and start a new 32-Duelist Cup.",
          size: "sm",
          actions: [
            {
              id: "btn-ab-yes",
              label: "ABANDON",
              variant: "danger",
              onClick: async (api) => {
                sfx.click();
                api.close({ restoreFocus: false });
                profile.activeTournament = null;
                await saveProfile();
                notify("Tournament abandoned.", "info");
                renderLobby();
              },
            },
            { id: "btn-ab-no", label: "CANCEL", variant: "dark" },
          ],
        });
      });

      scoutEl.querySelector("#btn-tourney-new")?.addEventListener("click", async () => {
        sfx.click();
        profile.activeTournament = null;
        await saveProfile();
        renderLobby();
      });
    };

    const renderWing = () => {
      treeEl.className = `tourney-tree is-${activeWing}`;
      treeEl.innerHTML = buildWingColumnsHtml(activeWing);
      treeEl.querySelector(".is-live-match")?.scrollIntoView({ block: "nearest", inline: "nearest" });
      treeEl.querySelectorAll("[data-scout]").forEach((row) => {
        if (row.dataset.scout === "__player__") return;
        row.tabIndex = 0;
        row.setAttribute("role", "button");
        row.setAttribute("aria-pressed", String(row.dataset.scout === scoutedId));
        row.addEventListener("keydown", event => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            row.click();
          }
        });
        row.addEventListener("click", () => {
          const id = row.dataset.scout;
          if (!id || id === "__player__") return;
          sfx.click();
          scoutedId = id;
          treeEl.querySelectorAll("[aria-pressed]").forEach(item => {
            item.setAttribute("aria-pressed", String(item.dataset.scout === id));
          });
          renderScout();
        });
      });
    };

    root.querySelector("#tourney-btn-back")?.addEventListener("click", () => {
      sfx.click();
      onBack();
    });
    root.querySelectorAll("#tourney-wing-tabs [data-wing]").forEach((btn) => {
      btn.addEventListener("click", () => {
        sfx.click();
        activeWing = btn.dataset.wing;
        root.querySelectorAll("#tourney-wing-tabs [data-wing]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        renderWing();
      });
    });

    renderWing();
    renderScout();
  };

  if (profile.activeTournament) renderBracket();
  else renderLobby();
}
