// Standalone preview. No game bootstrap, profile access or persistence.
const $ = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const opponents = [
  ["Yami Yugi", "VI", "Dark Magician", "Apex", "Red-Eyes Dark Dragoon", 37818794],
  ["Seto Kaiba", "VI", "Blue-Eyes Chaos", "Juggernaut", "Blue-Eyes Chaos MAX Dragon", 55410871],
  ["Yusei Fudo", "V", "Synchron", "Virtuoso", "Stardust Dragon", 44508094],
  ["Akiza Izinski", "V", "Plant Synchro", "Virtuoso", "Black Rose Dragon", 73580471]
];
const slug = name => name.toLowerCase().replaceAll(" ", "-");
let index = 0;
let timer;
function notify(text) {
  clearTimeout(timer);
  $("#message").textContent = text;
  $("#message").hidden = false;
  timer = setTimeout(() => $("#message").hidden = true, 2600);
}
function openDialog(title, body, label, confirm, inspect = false) {
  const dialog = $("dialog");
  $("#subject").textContent = title;
  $("#description").textContent = body;
  $('dialog [value="ok"]').textContent = label;
  $("#large-card").hidden = !inspect;
  if (inspect) {
    $("#large-card").src = $("#card img").src;
    $("#large-card").alt = title;
  }
  dialog.returnValue = "";
  dialog.onclose = () => { if (dialog.returnValue === "ok") confirm?.(); };
  dialog.showModal();
}
function toggle(button, enabled) {
  button.setAttribute("aria-checked", String(enabled));
  if (button.id === "fx") {
    document.body.classList.toggle("quiet", !enabled);
    if (!enabled) document.getAnimations().forEach(animation => animation.cancel());
  } else {
    $("#hint").hidden = !enabled;
    $("#card").title = enabled ? "Inspect " + $("#ace").textContent : "";
  }
}
const isOn = button => button.getAttribute("aria-checked") === "true";
all(".ds-switch").forEach(button => button.onclick = () => toggle(button, !isOn(button)));
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
toggle($("#fx"), !reduced.matches);
reduced.onchange = () => toggle($("#fx"), !reduced.matches);
const token = key => getComputedStyle(document.documentElement).getPropertyValue("--" + key).trim();
function play(element, frames, duration) {
  if (isOn($("#fx"))) element.animate(frames, {duration:parseFloat(token(duration)), easing:"ease-out"});
}
function choose(i) {
  index = (i + opponents.length) % opponents.length;
  const [name, tier, deck, profile, ace, artId] = opponents[index];
  $("#duelist").textContent = name;
  $("#tier").textContent = "Tier " + tier + "  /  " + profile;
  $("#deck").textContent = deck + "  ·  " + (tier === "VI" ? "4,000" : "2,500") + " DP reward";
  $("#figure").src = "assets/avatars/standee/" + slug(name) + ".png";
  $("#ace").textContent = ace;
  const image = $("#card img");
  image.onerror = () => { image.onerror = null; image.src = "assets/card_back.png"; };
  image.src = location.protocol === "file:" ? `../cache/full/${artId}.jpg` : `/api/art/full/${artId}`;
  $(".pager span").textContent = (index + 1) + " / " + opponents.length;
  for (const group of ["#faces", "#roster"]) {
    all(group + " button").forEach((button, n) => button.setAttribute("aria-pressed", String(n === index)));
  }
  toggle($("#tips"), isOn($("#tips")));
  play($("#figure"), [{opacity:0,transform:"translateX(18px)"},{opacity:1,transform:"none"}], "reveal");
}
opponents.forEach(([name], i) => {
  for (const group of ["#faces", "#roster"]) {
    const button = document.createElement("button");
    button.setAttribute("aria-label", name);
    button.title = name;
    button.innerHTML = '<img alt="" src="assets/avatars/104/' + slug(name) + '.png">' + (group === "#roster" ? name : "");
    button.onclick = () => choose(i);
    $(group).append(button);
  }
});
choose(0);
$(".pager button").onclick = () => choose(index - 1);
$(".pager button:last-child").onclick = () => choose(index + 1);
$("#menu").onclick = () => openDialog("Preview menu","Browse the controls used in this screen.","COMPONENTS", () => location.hash = "components");
$("#challenge").onclick = $("#modal").onclick = () => openDialog("Challenge " + opponents[index][0] + "?",
  $("#rule").textContent + " · " + $("#deck").textContent + ". This preview won’t start a duel or spend DP.", "CONFIRM", () => notify("Challenge confirmed · Preview only"));
$("#info").onclick = () => openDialog(opponents[index][2], "Key card · " + opponents[index][4] + ". AI profile · " + opponents[index][3] + ".", "CLOSE");
$("#card").onclick = () => openDialog(opponents[index][4], "Key card in " + opponents[index][0] + "’s " + opponents[index][2] + " deck.", "CLOSE", null, true);
$("#primary").onclick = () => notify("Selection confirmed");
$("#secondary").onclick = () => notify("Selection canceled");
$("#notice").onclick = () => notify("Deck saved · Preview only");
const count = () => $("#count").textContent = $("#name").value.length + " / 24 characters";
$("#name").oninput = count;
count();
$("#danger").onclick = () => openDialog("Reset preview?", "Restore the sample opponent, format, effects and input fields.", "RESET", () => {
  $("#name").value = "";
  count();
  $("#rule").textContent = $("#formats button").textContent;
  toggle($("#tips"), true);
  toggle($("#fx"), !reduced.matches);
  choose(0);
  notify("Preview reset");
});
function formats(open) {
  $("#formats").hidden = !open;
  $("#rule").setAttribute("aria-expanded", String(open));
}
$("#rule").onclick = () => formats($("#formats").hidden);
all("#formats button").forEach(option => option.onclick = () => {
  $("#rule").textContent = option.textContent;
  formats(false);
  $("#rule").focus();
});
for (const event of ["click","focusin"]) document.addEventListener(event, e => {
  if (!e.target.closest(".choice")) formats(false);
});
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && !$("#formats").hidden) { formats(false); $("#rule").focus(); }
});
for (const [key, label] of [["bg-deep","Midnight"],["surface","Panel"],["gold","Ancient gold"],["cyan","Focus"],["crimson","Danger"],["emerald","Success"]]) {
  const color = token(key);
  const button = document.createElement("button");
  button.className = "swatch";
  button.innerHTML = '<i style="background:' + color + '"></i>' + label + '<code>' + color.toUpperCase() + '</code>';
  button.title = "Copy --" + key;
  button.onclick = async () => {
    try { await navigator.clipboard.writeText(color); notify("Copied " + color); }
    catch { window.prompt("Copy the color value", color); }
  };
  $("#palette").append(button);
}
for (let n = 1; n <= 6; n++) {
  const size = token("step-" + n);
  $("#steps").insertAdjacentHTML("beforeend", '<span><i style="width:' + size + '"></i>' + parseInt(size) + '</span>');
}
$("#fonts").textContent = "When the game fonts are unavailable, titles use Georgia and controls and body text use Segoe UI.";
for (const [label,duration,frames] of [
  ["Button press","press",[{scale:1},{scale:.72},{scale:1}]],
  ["Panel reveal","reveal",[{opacity:0,translate:"0 15px"},{opacity:1,translate:"0 0"}]],
  ["Light sweep","sweep",[{translate:"0 0"},{translate:"100px 0",filter:"brightness(2)"},{translate:"0 0"}]]
]) {
  const button = document.createElement("button");
  button.className = "sample";
  button.innerHTML = "<i></i>" + label + "<span>" + token(duration) + " · Replay</span>";
  button.onclick = () => isOn($("#fx")) ? play(button.firstChild, frames, duration) : notify("Turn on Effects to preview motion");
  $("#samples").append(button);
}
function syncNav() {
  const current = all("main section").filter(section => section.getBoundingClientRect().top <= 110).pop();
  const end = innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
  const active = end ? (location.hash === "#foundations" && $("#foundations").getBoundingClientRect().top >= 70 ? "foundations" : "motion") : current?.id;
  all("nav a").forEach(a => {
    if (a.hash === "#" + active) a.setAttribute("aria-current", "location");
    else a.removeAttribute("aria-current");
  });
}
window.addEventListener("hashchange", syncNav);
window.addEventListener("scroll", syncNav, {passive:true});
window.addEventListener("resize", syncNav);
syncNav();
