// Install the title controls immediately while the card data and WASM load.
export function prepareIntro(intro) {
  const cover = intro.querySelector(".intro-cover");
  const note = intro.querySelector(".intro-letter");
  const enter = intro.querySelector(".intro-enter");
  const copy = note.querySelector(".intro-copy");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  cover.focus({preventScroll:true});
  cover.addEventListener("click", () => {
    cover.hidden = true;
    note.hidden = false;
    intro.classList.add("is-reading");
    (enter.disabled ? copy : enter).focus({preventScroll:true});
  }, {once:true});

  const onKey = event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) {
      if (event.repeat && event.key === "Enter") event.preventDefault();
      return;
    }
    if (!cover.hidden && ["Enter"," "].includes(event.key)) {
      event.preventDefault();
      cover.click();
    } else if (event.key === "Enter" && !event.target.closest("a") && !note.hidden) {
      event.preventDefault();
      enter.click();
    }
  };
  intro.addEventListener("keydown", onKey);

  return {
    setProgress(percent, stage = "Loading Sanctuary") {
      const clamped = Math.max(0, Math.min(100, Math.round(percent)));
      const wrap = intro.querySelector(".intro-progress-wrap");
      const fills = intro.querySelectorAll(".intro-progress-fill");
      const pct = intro.querySelector(".intro-progress-pct");
      const lbl = intro.querySelector(".intro-progress-stage");
      for (const fill of fills) fill.style.width = `${clamped}%`;
      if (pct) pct.textContent = `${clamped}%`;
      if (lbl && stage) lbl.textContent = stage;
      if (wrap) wrap.classList.toggle("is-done", clamped >= 100);
      const coverBar = intro.querySelector(".intro-cover-progress");
      if (coverBar) coverBar.classList.toggle("is-done", clamped >= 100);
    },
    ready() {
      this.setProgress(100, "Ready");
      enter.disabled = false;
      enter.textContent = "Continue";
      return new Promise(resolve => {
        enter.addEventListener("click", async () => {
          enter.disabled = true;
          intro.removeEventListener("keydown", onKey);
          if (!reduced.matches) {
            intro.animate([{opacity:1},{opacity:0}], {duration:230,fill:"forwards"});
            await new Promise(done => setTimeout(done, 235));
          }
          resolve();
        }, {once:true});
      });
    },
  };
}
