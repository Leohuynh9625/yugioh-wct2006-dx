import { analyzeDeck } from "../engine/ai_deck_plan.js";
import { analyzeArena } from "../engine/arena_strategy.js";
import { resolveMatchRuleset } from "../engine/boss_profiles.js";
import { escapeHtml as esc } from "./card_render.js";
import { openGameModal } from "./ui_kit.js";

const storeKey = "wct.arena.openings.v3";
const cache = new Map();
try {
  const saved = JSON.parse(localStorage.getItem(storeKey) || "[]");
  for (const [key, sample] of saved.slice(-40)) {
    if (
      sample?.sides?.length === 2 &&
      sample.sides.every((s) => Array.isArray(s?.line)) &&
      Array.isArray(sample.transitions) &&
      Array.isArray(sample.openers) &&
      [...sample.openers, ...sample.transitions].every(
        (o) => o && Number.isFinite(o.good) && Number.isFinite(o.count),
      )
    ) {
      cache.set(key, sample);
    }
  }
} catch {
  /* Storage is optional in a portable WebView. */
}

function remember(key, sample) {
  cache.set(key, sample);
  while (cache.size > 40) cache.delete(cache.keys().next().value);
  try {
    localStorage.setItem(storeKey, JSON.stringify([...cache]));
  } catch {
    /* Keep session cache. */
  }
}

export function arenaReports(slots, ctx) {
  const resolve = (ids) =>
    (ids || [])
      .map((id) => ctx.byId.get(Number(id)))
      .filter(Boolean)
      .sort((a, b) => a.id - b.id);
  const decks = slots.map((s) => ({ main: resolve(s.mainIds), extra: resolve(s.fusionIds) }));
  const cards = (i) => decks[i].main.concat(decks[i].extra);
  const { effectiveRuleset: ruleset } = resolveMatchRuleset({
    mode: "spectate",
    requestedMode: ctx.profile.settings?.ruleset || "AUTO",
    playerSpec: { tier: 6 },
    cpuOpponent: { tier: 6 },
    playerCards: cards(0),
    oppCards: cards(1),
  });
  const ids = (list) => list.map((c) => c.id);
  return decks.map(({ main, extra }, i) => {
    const key = JSON.stringify([ruleset, ctx.updateMeta?.updatedAt, ids(main), ids(extra)]);
    const plan = analyzeDeck(main, extra);
    const analysis = analyzeArena(plan, main, extra);
    return { name: slots[i].name, key, main, extra, ruleset, analysis, sample: cache.get(key) };
  });
}

function sampleHtml(report) {
  if (!report.sample)
    return report.failed
      ? "Opening trials unavailable. Deck analysis is still active."
      : "Simulating mirror openings… You can start the duel now.";
  return report.sample.sides
    .map((s, i) => {
      const avg = (n) => (s.count ? (n / s.count).toFixed(1) : "—");
      return (
        "<p><b>" +
        (i ? "Going second" : "Going first") +
        "</b> · " +
        Number(s.count) +
        " hands · " +
        avg(s.bodies) +
        " monsters · " +
        avg(s.damage) +
        " net LP lost by opponent</p>" +
        (s.line.length ? "<div>" + esc(s.line.join(" → ")) + "</div>" : "")
      );
    })
    .join("");
}

export function mountArenaReports(root, reports) {
  const modal = document.getElementById("modal-root");
  let active,
    timer,
    worker,
    stopped = false;
  function show(i) {
    const report = reports[i],
      a = report.analysis;
    const modalApi = openGameModal({
      modalRoot: modal,
      tag: `${i === 0 ? "YOU" : "OPPS"} • DECK ANALYSIS • ${report.ruleset}`,
      tagTone: "cyan",
      title: report.name || "Deck",
      size: "md",
      extraClass: "arena-analysis",
      closeOnBackdrop: true,
      onCancel: (api) => {
        api.close();
        active = null;
      },
      bodyHtml: `
        <div class="dx-modal-scroll">
          <strong>${esc(a.goal)} · ${a.preferSecond ? "Favors going second" : "No second-turn preference"}</strong>
          <div class="arena-bars">${a.rank.map((k) => `<div>${k}<span><i style="width:${a.scores[k]}%"></i></span>${a.scores[k]}</div>`).join("")}</div>
          <p>Scores reflect card effects and synergy, not win rates.</p>
          <h4>Potential routes</h4>
          ${
            a.routes
              .slice(0, 3)
              .map((line) => `<div>${esc(line.join(" → "))}</div>`)
              .join("") || "No direct search routes found."
          }
          <h4>Mirror trials · opening averages &amp; sample plays</h4>
          <div id="arena-trials"></div>
        </div>
      `,
      footerHtml: `<button type="button" id="btn-arena-rep-close" class="blade-btn blade-gold btn-xs">CLOSE</button>`,
    });
    if (!modalApi) return;
    active = modalApi.dialog.querySelector("#arena-trials");
    active.dataset.slot = i;
    active.innerHTML = sampleHtml(report);
    modalApi.dialog.querySelector("#btn-arena-rep-close").onclick = () => modalApi.cancel();
  }
  function refresh() {
    reports.forEach((r, i) => {
      const btn = root.querySelector("#arena-report-" + i);
      btn.onclick = () => show(i);
      btn.textContent = r.analysis.style.toUpperCase() + " · ANALYSIS " + (r.sample || r.failed ? "›" : "…");
      if (active?.isConnected && +active.dataset.slot === i) active.innerHTML = sampleHtml(r);
    });
  }
  const queue = [...new Map(reports.filter((r) => !r.sample).map((r) => [r.key, r])).values()];
  function next() {
    const r = queue.shift();
    if (!r || stopped) return;
    let finished = false;
    function finish(result, error) {
      if (stopped || finished) return;
      finished = true;
      clearTimeout(timer);
      worker?.terminate();
      if (result) remember(r.key, result);
      else console.warn("Arena trials:", error);
      for (const report of reports)
        if (report.key === r.key) {
          report.sample = result;
          report.failed = !result;
        }
      refresh();
      next();
    }
    if (r.main.length < 20) {
      finish(null, "Incomplete deck");
      return;
    }
    try {
      worker = new Worker(new URL("../engine/arena_worker.js", import.meta.url), { type: "module" });
      worker.onmessage = (e) => finish(e.data.result, e.data.error);
      worker.onerror = (e) => finish(null, e.message);
      timer = setTimeout(() => finish(null, "Time limit"), 20000);
      worker.postMessage({ main: r.main, extra: r.extra, ruleset: r.ruleset });
    } catch (e) {
      finish(null, e);
    }
  }
  refresh();
  next();
  return () => {
    stopped = true;
    clearTimeout(timer);
    worker?.terminate();
    if (active?.isConnected) modal.innerHTML = "";
  };
}
