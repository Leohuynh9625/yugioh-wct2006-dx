export function gameHeader(screen, title, dp, backLabel = "MENU") {
  const balance = screen === "arena" ? "EXHIBITION • 0 DP" : `
    <span class="vault-coin" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="currentColor">
        <path fill-rule="evenodd" d="M1 11Q12 0 23 11Q12 22 1 11M5 11Q12 4 19 11Q12 18 5 11"/>
        <circle cx="12" cy="11" r="3.2"/>
        <path d="M10 15h4l-2 6z"/>
      </svg>
    </span>
    <span><span${screen === "shop" ? ' id="shop-dp"' : ""}>${dp.toLocaleString()}</span> DP</span>`;

  const backAria = `Back to ${String(backLabel || "MENU").toLowerCase()}`;
  return `
    <header class="game-top-bar" aria-label="${title}" title="${title}">
      <button type="button" class="vault-menu" id="${screen}-btn-back" aria-label="${backAria}" title="${backAria}">
        <svg aria-hidden="true" viewBox="0 0 24 36" fill="currentColor">
          <path d="M18 1L2 18l16 17 4-2L8 18 22 3z"/>
        </svg>
        ${backLabel}
      </button>
      <div class="dp-crest">${balance}</div>
    </header>`;
}
