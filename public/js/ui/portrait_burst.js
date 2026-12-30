export function portraitBurstDuration(speed) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return 530;
  return speed === "fast" ? 1800 : speed === "slow" ? 3800 : 3150;
}

// [wall time, simulated time]. Hold the first fracture, then let debris
// drift through the middle of the shot before gravity takes over.
const burstClock = [
  [0, 0], [.04, .075], [.075, .075], [.14, .19], [.20, .245],
  [.62, .37], [.70, .415], [.80, .54], [.90, .745], [1, 1],
];

function burstFrames(frame) {
  const frames = [];
  for (let i = 1; i < burstClock.length; i++) {
    const [start, from] = burstClock[i-1];
    const [end, to] = burstClock[i];
    const steps = Math.max(1, Math.ceil((to-from)*32));
    for (let j = 0; j < steps; j++) {
      frames.push({offset:start+(end-start)*j/steps, ...frame(from+(to-from)*j/steps)});
    }
  }
  frames.push({offset:1, ...frame(1)});
  return frames;
}

// Intersect the portrait rectangle with each seed's perpendicular bisectors.
// Neighbouring pieces share the same fracture line.
function fracture(seeds, seed) {
  const [x, y] = seed;
  let poly = [[0,0], [1,0], [1,1], [0,1]];
  for (const other of seeds) {
    if (other === seed) continue;
    const [u, v] = other;
    const distance = ([a,b]) => (a-(u+x)/2)*(u-x) + (b-(v+y)/2)*(v-y);
    const next = [];
    poly.forEach((p, i) => {
      const q = poly[(i+1) % poly.length];
      const a = distance(p), b = distance(q);
      if (a <= 0) next.push(p);
      if ((a <= 0) !== (b <= 0)) {
        const t = a/(a-b);
        next.push([p[0]+t*(q[0]-p[0]), p[1]+t*(q[1]-p[1])]);
      }
    });
    poly = next;
  }
  return poly;
}

function portraitTargets(view, side) {
  const badge = view.querySelector(side ? "#opp-portrait-drop .hud-hex" : ".player-hud .hud-hex");
  const boss = side === 1 ? view.querySelector("#opp-boss-standee") : null;
  return {badge, source:boss?.offsetWidth ? boss : badge};
}

// Draw the charge above the board while the intact portrait reacts to damage.
export function chargePortrait(view, side, duration) {
  const {source} = portraitTargets(view, side);
  if (!source?.offsetWidth || source.style.visibility === "hidden") return;
  const rect = source.getBoundingClientRect(), bounds = view.getBoundingClientRect();
  const scale = bounds.width / view.offsetWidth;
  const radius = Math.max(65, rect.height*.62/scale);
  const cloud = document.createElement("div");
  cloud.className = "portrait-charge";
  cloud.setAttribute("aria-hidden", "true");
  Object.assign(cloud.style, {
    position:"absolute", pointerEvents:"none", zIndex:121, width:"0", height:"0",
    left:(rect.left+rect.width/2-bounds.left)/scale+"px",
    top:(rect.top+rect.height/2-bounds.top)/scale+"px",
  });
  view.append(cloud);
  function mote(size, background) {
    const el = document.createElement("div");
    Object.assign(el.style, {position:"absolute", width:size+"px", height:size+"px",
      left:-size/2+"px", top:-size/2+"px", background, borderRadius:"50%"});
    cloud.append(el);
    return el;
  }
  for (let i=0; i<58; i++) {
    const dust = i>=14;
    const angle = i*137.5;
    const delay = Math.random()*duration*.38;
    const reach = radius*(dust ? 1.1+Math.random() : .65+Math.random()*.48);
    const el = dust
      ? mote(1.5+Math.random()*3, i%2 ? "#fff4bc" : "#eddbff")
      : mote(radius*(.84+Math.random()*.66), "radial-gradient(#231931cf, #533b6899 31%, #cb8efa33 52%, transparent 70%)");
    if (dust) el.style.boxShadow = "0 0 6px 2px " + (i%2 ? "#ff9837" : "#b77aff");
    el.animate([
      {transform:`rotate(${angle}deg) translateX(${reach}px) scale(.5)`, opacity:0},
      {transform:`rotate(${angle+27}deg) translateX(${reach*.76}px) scale(1)`, opacity:1, offset:.46},
      {transform:`rotate(${angle+78}deg) translateX(0) scale(${dust ? "7,.35" : ".55"})`, opacity:0},
    ], {delay, duration:duration-delay, easing:"ease-in", fill:"both"});
  }
  const core = mote(radius*2.3, "radial-gradient(white 4%, #fff5b7 10%, #ffab49ad 21%, #ae68ef80 38%, transparent 68%)");
  core.animate([
    {transform:"scale(.05)", opacity:0},
    {transform:"scale(.52)", opacity:.8, offset:.64},
    {transform:"scale(.38)", opacity:1, offset:.88},
    {transform:"scale(1.12)", opacity:1},
  ], {duration, fill:"forwards"}).onfinish = () => cloud.remove();
}

export function burstPortrait(view, side, duration) {
  const {badge, source} = portraitTargets(view, side);
  if (!source?.offsetWidth || source.style.visibility === "hidden") return;
  if (duration <= 530) {
    for (const portrait of new Set([source, badge])) {
      portrait?.animate([{opacity:1}, {opacity:0}], {duration, fill:"forwards"});
    }
    return;
  }

  const rect = source.getBoundingClientRect(), bounds = view.getBoundingClientRect();
  const scale = bounds.width / view.offsetWidth;
  const w = rect.width / scale, h = rect.height / scale;
  const span = Math.min(view.offsetWidth, view.offsetHeight * 1.65);
  const centerX = view.offsetWidth/2 - (rect.left-bounds.left)/scale;
  const centerY = view.offsetHeight/2 - (rect.top-bounds.top)/scale;
  const lens = Math.max(600, span*.86);
  const layer = document.createElement("div");
  layer.className = "portrait-burst";
  layer.setAttribute("aria-hidden", "true");
  Object.assign(layer.style, {
    position:"absolute", pointerEvents:"none", zIndex:120, width:w+"px", height:h+"px",
    left:(rect.left-bounds.left)/scale+"px", top:(rect.top-bounds.top)/scale+"px",
    perspective:lens+"px", perspectiveOrigin:centerX+"px "+centerY+"px",
    "--edge":getComputedStyle(source).getPropertyValue("--edge"),
  });
  view.append(layer);
  const rand = Math.random;
  function particle(css) {
    const el = document.createElement("div");
    el.style.cssText = "position:absolute;pointer-events:none;" + css;
    layer.append(el);
    return el;
  }
  const smoke = particle("inset:-36%;border-radius:50%;background:radial-gradient(#080715 6%,#291c2dd9 28%,#66414770 45%,transparent 69%)");
  smoke.animate([
    {transform:"scale(.4)", opacity:0},
    {transform:"scale(1)", opacity:1, offset:.18},
    {transform:"translateY(-12%) scale(1.16)", opacity:0},
  ], duration).onfinish = () => layer.remove();

  // Clone the live frame too, so foil trim, transparent art and Glitch layers
  // break along the same edges without reading pixels from a canvas.
  const seeds = Array.from({length:20}, (_,i) => [
    (i%5 + .12 + rand()*.76)/5, (Math.floor(i/5) + .1 + rand()*.8)/4,
  ]);
  // Send six central fragments close to the lens, in separate directions.
  const flybys = [6, 7, 8, 13, 12, 11];
  for (const [index, seed] of seeds.entries()) {
    const [x,y] = seed;
    const near = flybys.indexOf(index);
    const shard = particle("inset:0;transform-style:preserve-3d");
    shard.style.transformOrigin = x*100+"% "+y*100+"%";
    const polygon = fracture(seeds, seed);
    const thickness = Math.max(6, Math.min(12, Math.min(w,h)*.055));
    const face = source.cloneNode(true);
    face.removeAttribute("id");
    face.querySelectorAll("[id]").forEach(el => el.removeAttribute("id"));
    face.classList.remove("is-lp-hit","is-lp-heavy","is-target","is-hovered");
    Object.assign(face.style, {position:"absolute", inset:"0", width:"100%", height:"100%",
      transform:"none", transition:"none", filter:"none", clipPath:"polygon(" + polygon.map(([a,b]) => a*100 + "% " + b*100 + "%").join(",") + ")"});
    const back = face.cloneNode(true);
    back.style.transform = `translateZ(-${thickness}px)`;
    back.style.filter = "brightness(.72) saturate(.8)";
    shard.append(back);
    // Join each pair of matching front and back edges with a solid side wall.
    polygon.forEach(([a,b], i) => {
      const [c,d] = polygon[(i+1)%polygon.length];
      const dx = (c-a)*w, dy = (d-b)*h;
      const rim = document.createElement("div");
      Object.assign(rim.style, {
        position:"absolute", left:a*w+"px", top:b*h+"px",
        width:Math.hypot(dx,dy)+"px", height:thickness+"px", transformOrigin:"0 0",
        transform:`rotateZ(${Math.atan2(dy,dx)}rad) rotateX(-90deg)`,
        background:"linear-gradient(#fff3ba, #c8873d 16%, #654131 24%, #372434 77%, #9a6237 92%, #ffd98b)",
      });
      shard.append(rim);
    });
    shard.append(face);
    const angle = (near >= 0 ? (near-2)*Math.PI/3 + Math.PI/6 : Math.atan2(y-.5,x-.5)) + (rand()-.5)*.32;
    const depth = near >= 0 ? .91 : .32+rand()*.32;
    const lifetime = near >= 0 ? .68+near*.055 : .76+rand()*.24;
    const spin = (rand()-.5)*580, tumble = (index%2 ? -1 : 1)*(95+rand()*370);
    const pitch = (rand()-.5)*290;
    const reach = near >= 0 ? .17 : (1-depth)*.94;
    const dx = Math.cos(angle)*view.offsetWidth*reach;
    const dy = Math.sin(angle)*view.offsetHeight*reach;
    const frames = burstFrames(time => {
      const t = Math.min(1,time/lifetime);
      const travel = .72*t + .28*(1-(1-t)**6);
      // Aim past the optical centre. Projection accelerates the final exit
      // while the arc pulls the pieces inward from either end of the board.
      const z = depth*(near >= 0 ? travel : t);
      const aim = near >= 0 ? 1-(1-t)**2 : t;
      const px = (centerX-x*w)*aim + dx*travel;
      const py = (centerY-y*h)*aim + dy*travel - span*.18*t*(1-t);
      const size = 1 + (near >= 0 && !side ? 1.6*travel : 0);
      return {
        transform:`translate3d(${px}px,${py}px,${z*lens}px) rotateZ(${spin*travel}deg) rotateX(${pitch*t}deg) rotateY(${tumble*t}deg) scale3d(${size},${size},${size})`,
      };
    });
    shard.animate(frames, {duration, fill:"forwards"});
  }
  source.style.visibility = "hidden";
  if (badge && badge !== source) badge.style.visibility = "hidden";

  for (let i=0; i<52; i++) {
    const angle = rand()*360, reach = span*(.05+rand()*.24);
    const color = i%3 ? "#ffd07b" : "#bf9aff";
    const spark = particle(`left:50%;top:50%;width:${2+rand()*5}px;height:3px;background:white;box-shadow:0 0 6px 2px ${color}`);
    const lifetime = .2+rand()*.56;
    spark.animate(burstFrames(time => {
      const t = Math.min(1,time/lifetime);
      return {
        transform:`rotate(${angle}deg) translateX(${reach*t*(2-t)}px) scaleX(${4-3.6*t})`,
        opacity:1-t,
      };
    }), {duration, fill:"forwards"});
  }
  const flash = particle("inset:-85%;background:radial-gradient(white 5%,#fff4da 15%,#ffba70aa 26%,#c592ff66 38%,transparent 65%)");
  flash.animate([{transform:"scale(.25)",opacity:1},{transform:"scale(.85)",opacity:1,offset:.22},
    {transform:"scale(1.3)",opacity:0}], {duration:duration*.17,fill:"forwards"});
}
