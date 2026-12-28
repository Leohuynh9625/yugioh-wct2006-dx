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

  return function enterGame() {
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
  };
}
