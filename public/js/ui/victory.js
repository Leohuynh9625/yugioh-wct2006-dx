const clamp = n => Math.max(0, Math.min(1, n));
const ease = n => 1 - (1 - clamp(n)) ** 3;

export function victoryLabels({ champion, tournament, spectate, atem, special, game, puzzle, bo3, subtitle }) {
  const takeover = atem && !spectate && !tournament;
  if (game) return { royal: true, badge: `GAME ${game} WON`, detail: subtitle };
  const badge = champion ? "WORLD CHAMPION" : takeover || spectate ? "EXHIBITION WIN"
    : special ? "SPECIAL WIN" : puzzle ? "PUZZLE CLEAR" : tournament || bo3 ? "MATCH WIN" : "DUEL WIN";
  const detail = champion ? "CHAMPIONSHIP TROPHY EARNED"
    : takeover ? "PHARAOH ATEM TAKEOVER" : subtitle;
  return { royal: true, badge, detail };
}

export function resultLabels({ draw, atemFailed, atem, game, spectate, tournament, bo3, puzzle, subtitle }) {
  const kind = draw ? "draw" : atemFailed ? "fall" : "defeat";
  const badge = game ? `GAME ${game} ${draw ? "DRAW" : "LOST"}`
    : spectate || atemFailed || atem ? (draw ? "EXHIBITION DRAW" : "EXHIBITION LOSS")
    : draw ? "STALEMATE" : puzzle ? "PUZZLE FAILED"
    : tournament || bo3 ? "MATCH LOST" : "DUEL LOST";
  return { royal: false, kind, badge, detail: atemFailed || atem ? "PHARAOH ATEM TAKEOVER" : subtitle };
}

// Sprite width and centre of the blank nameplate in local canvas units.
const layouts = {
  start:  { width: 1070, plate: 163, text: 423 },
  defeat: { width: 1300, plate: 163, text: 460, light: "#dbbbff" },
  draw:   { width: 1310, plate: 163, text: 490 },
};

function glow(c, x, y, w, h, color) {
  c.save();
  c.translate(x, y);
  c.scale(w, h);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, color);
  g.addColorStop(1, "transparent");
  c.fillStyle = g;
  c.fillRect(-1, -1, 2, 2);
  c.restore();
}

// Mirror the reveal around the centre and use its edge for the sparks.
function reveal(c, buffer, image, width, height, progress, time, sparks, theme) {
  const p = clamp(progress);
  const x = -width/2, y = -height/2;
  if (!p) return;
  if (p === 1) {
    c.drawImage(image, x, y, width, height);
    return;
  }
  const front = (width/2+340) * (.65*p + .35*p*p*(3-2*p))
    - 170;
  const tilt = .11;
  const edge = v => front - tilt*v + 12*Math.sin(v*.042-time*11) + 6*Math.cos(v*.11+time*14)
    + 3*Math.cos(v*.28+time*22);
  const sides = [-1, 1];
  buffer.clearRect(-720,-260,1440,520);
  buffer.drawImage(image, x, y, width, height);
  for (const sign of sides) {
    buffer.save();
    buffer.scale(sign, 1);
    buffer.beginPath();
    buffer.rect(0,-260,720,520);
    buffer.clip();
    buffer.transform(1,0,-tilt,1,front,0);
    const mask = buffer.createLinearGradient(-40,0,60,0);
    mask.addColorStop(0,"transparent");
    mask.addColorStop(1,"black");
    const light = buffer.createLinearGradient(-136,0,44,0);
    light.addColorStop(0,"transparent");
    light.addColorStop(.47,theme?.light ?? "#ffc64c99");
    light.addColorStop(.68,"#ffffeb");
    light.addColorStop(1,"transparent");
    // Batch the glow and erase passes to avoid changing blend mode per strip.
    for (const erase of [false,true]) {
      buffer.globalCompositeOperation = erase ? "destination-out" : "source-atop";
      buffer.fillStyle = erase ? mask : light;
      for (let v=y; v<-y; v+=3) {
        const dx = edge(v) + tilt*v - front;
        buffer.save();
        buffer.translate(dx,v);
        buffer.fillRect(erase ? -40 : -136,0,erase ? 1900 : 180,3);
        buffer.restore();
      }
    }
    buffer.restore();
  }
  c.drawImage(buffer.canvas, -720, -260);
  if (!sparks) return;
  const strength = .72*clamp(p*7)*clamp((1-p)*6);
  for (const sign of sides) {
    c.save();
    c.scale(sign,1);
    const cy = 0;
    c.translate(0,cy);
    c.globalCompositeOperation = "lighter";
    c.globalAlpha = strength;
    glow(c,front,0,155,199,theme?.light ?? "#ffb23173");
    const beam = c.createLinearGradient(0,-140,0,140);
    beam.addColorStop(0,"transparent");
    beam.addColorStop(.5,theme?.light ?? "#ffe496");
    beam.addColorStop(1,"transparent");
    c.strokeStyle = beam;
    for (let k=0; k<10; k++) {
      c.beginPath();
      for (let v=-140; v<=140; v+=3) {
        c.lineTo(edge(v+cy)-4*k+Math.sin(v*.035+time*8+k*.35)*(5+k*1.9),v);
      }
      c.lineWidth = k%3 ? 1.25 : 2.8;
      c.globalAlpha = strength*(1-k/10)*.84;
      c.stroke();
    }
    for (let j=0; j<95; j++) {
      const age = (j*.618+time*1.9)%1;
      const v = Math.sin(j*41.2)*(85+age*90)-age*55;
      const u = edge(v+cy)-age*(56+135*(1+Math.cos(j*53)));
      c.globalAlpha = strength*(1-age);
      c.strokeStyle = j%3 ? theme?.light ?? "#ff9f32" : "#fffadd";
      c.lineWidth = .65+j%4*.4;
      c.beginPath();
      c.moveTo(u,v);
      c.lineTo(u-3-j%13,v+Math.sin(j)*3);
      c.stroke();
    }
    c.restore();
  }
}

function seal(c, t, eclipse) {
  glow(c,0,-160,600,290,eclipse ? "#b89aff88" : "#ffab4977");
  c.save();
  c.rotate(t*.08);
  c.strokeStyle = "#f8c37866";
  for (let i=0; i<120; i++) {
    c.rotate(Math.PI/60);
    c.fillStyle = "#f8c37866";
    c.fillRect(0,-249,i%5 ? 1 : 3,i%5 ? -8 : -20);
  }
  for (const radius of [231,244,270]) {
    c.beginPath();
    c.arc(0,0,radius,0,Math.PI*2);
    c.stroke();
  }
  c.restore();
  c.strokeStyle = "#c58d4355";
  c.stroke(new Path2D("M-370 -190L0 264L370 -190Z M-344 -178L0 243L344 -178Z"));
}

function result(c, opts, t, layout, scale, plate) {
  const appear = ease((t-(layout ? .63 : 1.24))/.48);
  if (!appear) return;
  const { badge, detail } = opts.victory;
  c.globalAlpha *= appear;
  c.save();
  c.translate(0,(1-appear)*24+8);
  if (!layout && plate.naturalWidth) {
    // Sample the ornament strip without its transparent vertical margins.
    c.drawImage(plate,0,410,1586,160,-510,109,1040,88);
  }
  function label(text, y, size, spacing, maxWidth, color) {
    c.textAlign = "center";
    c.font = '700 ' + size + 'px "WCT Chakra Petch", "Chakra Petch", sans-serif';
    c.letterSpacing = spacing+"px";
    c.fillStyle = color;
    c.fillText(text,spacing/2,y,maxWidth);
  }
  label(badge,layout ? layout.plate + 3 : 164,33,layout ? 3 : 4,layout?.text ?? 404,"#fff1b6");
  c.shadowColor = "#000";
  c.shadowBlur = 5;
  label((detail || opts.subtitle || "").replace(/^-\s*|\s*-$/g,""),228,Math.max(25,13/scale),2.5,1120,"#ffdc98");
  c.restore();
  const parts = [];
  if (opts.totalDp != null) parts.push("+"+Math.round(opts.totalDp*ease((t-1.25)/.62)).toLocaleString()+" DP");
  if (opts.walletDp != null) parts.push("WALLET "+opts.walletDp.toLocaleString()+" DP");
  label(parts.join("   ·   "),302,Math.max(21,12/scale),1.4,1080,"#fff3d7");
}

export function createVictoryRenderer() {
  const images = {};
  for (const key of [...Object.keys(layouts),"royal","wing","plate"]) {
    const img = images[key] = new Image();
    img.src = "/assets/victory/"+key+".png";
  }
  document.fonts.load('700 25px "WCT Chakra Petch"').catch(() => {});
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let buffer;
  return (c, opts, elapsed, w, h, dpr) => {
    const { kind } = opts.victory;
    const key = kind === "fall" ? "defeat" : kind;
    const layout = layouts[key];
    const title = layout ? images[key] : images.royal;
    // Keep the legacy title from flashing while the first intro sprite loads.
    if (key === "start" && !title.complete && elapsed < .4) {
      c.clearRect(0,0,c.canvas.width,c.canvas.height);
      return true;
    }
    if (!title.naturalWidth || (!layout && !images.wing.naturalWidth)) return false;
    if (!buffer) {
      const canvas = document.createElement("canvas");
      canvas.width = 1440;
      canvas.height = 520;
      buffer = canvas.getContext("2d");
      buffer.translate(720,260);
    }
    const t = reduced.matches ? 2 : elapsed;
    // Leave the side panels visible. Keep the action row below the DP line.
    const scale = Math.min(w/2280,h/1180);
    c.save();
    c.setTransform(dpr,0,0,dpr,0,0);
    c.clearRect(0,0,w,h);
    c.globalAlpha = ease(t/.48);
    if (key === "start" && !reduced.matches) c.globalAlpha *= clamp((1.85-t)/.24);
    c.fillStyle = "#030316aa";
    c.fillRect(0,0,w,h);
    c.translate(w*.5,h*.45);
    c.scale(scale,scale);
    const eclipse = key === "defeat";
    glow(c,0,-20,840,420,eclipse ? "#7753a577" : "#62388360");
    c.save();
    if (layout) c.scale(1.22,1.22);
    seal(c,t,eclipse);
    c.restore();
    if (layout) {
      const height = layout.width * title.naturalHeight / title.naturalWidth;
      c.save();
      c.translate(0,layout.plate - height * (key === "start" ? .4 : .41));
      reveal(c,buffer,title,layout.width,height,t/1.04,t,true,layout);
      c.restore();
    } else {
      c.save();
      c.translate(0,-185);
      reveal(c,buffer,images.wing,868,270,t/.83,t,false);
      c.restore();
      reveal(c,buffer,title,1220,388,(t-.39)/1.16,t,true);
    }
    result(c,opts,t,layout,scale,images.plate);
    c.restore();
    return true;
  };
}
