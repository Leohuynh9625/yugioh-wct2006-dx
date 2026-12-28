export function damageShake(amount) {
  return amount > 0 ? .075 + .44 * Math.sqrt(Math.min(amount, 4500) / 4500) : 0;
}

export function shieldMarkup() {
  return `<svg viewBox="0 0 120 132" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="display:block;width:100%;filter:drop-shadow(0 0 7px #20ccff)">
    <path d="M60 6 110 25V57Q108 99 60 126Q12 99 10 57V25Z" fill="#0d579ab3" stroke="#adfaff" stroke-width="3"/>
    <path d="M60 15 101 31V57Q98 95 60 116Q22 95 19 57V31Z" fill="#27e7ff42" stroke="#54eaff" stroke-width="2"/>
    <path d="M60 16 100 32 60 55 20 32ZM60 55V115Q98 93 100 57V32Z" fill="#b5fcff52"/>
    <path d="M60 35 78 62 60 89 42 62Z" fill="#082851" stroke="#b8ffff" stroke-width="2"/>
    <path d="M60 47 69 62 60 77 51 62Z" fill="#eeffff"/>
  </svg>`;
}

export function protectMonster(viewport, x, y, duration) {
  const el = document.createElement("div");
  el.innerHTML = shieldMarkup();
  el.style.cssText = `position:absolute;pointer-events:none;z-index:42;width:clamp(60px,8vw,124px);left:${x}px;top:${y}px;translate:-50% -50%`;
  viewport.append(el);
  const animation = el.animate([
    {transform:"scale(.42)",opacity:0},
    {transform:"scale(1.1)",opacity:1,offset:.16,filter:"brightness(1.9)"},
    {transform:"scale(.95)",opacity:1,offset:.34,filter:"brightness(1)"},
    {transform:"scale(1)",opacity:.95,offset:.68},
    {transform:"scale(1.2)",opacity:0}
  ], duration);
  animation.onfinish = animation.oncancel = () => el.remove();
}

export function lpEnergy(fill, digits, heal, duration) {
  if (!fill) return;
  fill.style.transition = "none"; // requestAnimationFrame already interpolates the meter.
  const color = heal ? "#20f5a2" : "#ff284a";
  const dark = heal ? "#008c68" : "#a60028";
  const track = fill.parentElement;
  const edge = heal ? "right" : "left";
  const timing = {duration:duration+140,easing:"ease-out"};
  // Keep the bright front attached to the live meter as its width changes.
  fill.animate([
    {background:`linear-gradient(to right,${dark},${color} 84%,white)`,offset:0},
    {background:`linear-gradient(to right,${dark},${color} 94%,white)`,offset:.78},
    {background:getComputedStyle(fill).backgroundImage}
  ],timing);
  digits?.animate([{color:"white",textShadow:"0 0 22px "+color},
    {color, textShadow:"0 0 10px "+color,offset:.55},{}],timing);
  const light = document.createElement("i");
  light.style.cssText = `pointer-events:none;position:absolute;inset:0;z-index:4;background:linear-gradient(to ${edge},transparent 25%,${color}99 48%,#ffffffce 51%,transparent 60%);mix-blend-mode:screen`;
  track.append(light);
  const drift = heal ? 1 : -1;
  const sweep = light.animate([{transform:`translateX(${-60*drift}%)`},{transform:`translateX(${60*drift}%)`}],timing);
  sweep.onfinish = sweep.oncancel = () => light.remove();
}
