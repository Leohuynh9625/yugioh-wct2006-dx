const clamp = n => Math.max(0, Math.min(1, n));
const ease = n => 1 - (1 - clamp(n)) ** 3;

export function victoryLabels({ champion, tournament, spectate, atem, special, tier, puzzle, bo3, subtitle }) {
  const takeover = atem && !spectate && !tournament;
  const royal = champion || takeover || special || (!spectate && !tournament && tier === 6);
  const badge = champion ? "WORLD CHAMPION" : takeover || spectate ? "EXHIBITION WIN"
    : special ? "SPECIAL WIN" : puzzle ? "PUZZLE CLEAR" : tournament || bo3 ? "MATCH WIN" : "DUEL WIN";
  const detail = champion ? "CHAMPIONSHIP TROPHY EARNED"
    : takeover ? "PHARAOH ATEM TAKEOVER" : subtitle;
  return { royal, badge, detail };
}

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

// Mask each sprite independently. Mirror the gold wave around the centre
// and sweep the red wave diagonally, using the same edge for the sparks.
function reveal(c, buffer, image, width, height, progress, royal, time, sparks) {
  const p = clamp(progress);
  const x = -width/2, y = -height/2;
  if (!p) return;
  if (p === 1) {
    c.drawImage(image, x, y, width, height);
    return;
  }
  const front = (royal ? width/2+340 : width+440) * (.65*p + .35*p*p*(3-2*p))
    - (royal ? 170 : width/2+220);
  const tilt = royal ? .11 : .54;
  const edge = v => front - tilt*v + 12*Math.sin(v*.042-time*11) + 6*Math.cos(v*.11+time*14)
    + 3*Math.cos(v*.28+time*22);
  const sides = royal ? [-1, 1] : [1];
  buffer.clearRect(-720,-260,1440,520);
  buffer.drawImage(image, x, y, width, height);
  for (const sign of sides) {
    buffer.save();
    buffer.scale(sign, 1);
    if (royal) {
      buffer.beginPath();
      buffer.rect(0,-260,720,520);
      buffer.clip();
    }
    buffer.transform(1,0,-tilt,1,front,0);
    const mask = buffer.createLinearGradient(-40,0,60,0);
    mask.addColorStop(0,"transparent");
    mask.addColorStop(1,"black");
    const light = buffer.createLinearGradient(-136,0,44,0);
    light.addColorStop(0,"transparent");
    light.addColorStop(.47,royal ? "#ffc64c99" : "#ff6700aa");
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
    const cy = royal ? 0 : -front*.1;
    c.translate(0,cy);
    c.globalCompositeOperation = "lighter";
    c.globalAlpha = strength;
    glow(c,front,0,155,199,royal ? "#ffb23173" : "#ff490078");
    const beam = c.createLinearGradient(0,-140,0,140);
    beam.addColorStop(0,"transparent");
    beam.addColorStop(.5,"#ffe496");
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
      c.strokeStyle = j%3 ? "#ff9f32" : "#fffadd";
      c.lineWidth = .65+j%4*.4;
      c.beginPath();
      c.moveTo(u,v);
      c.lineTo(u-3-j%13,v+Math.sin(j)*3);
      c.stroke();
    }
    c.restore();
  }
}

function seal(c, t) {
  glow(c,0,-160,600,290,"#ffab4977");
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

function result(c, opts, t, royal, scale) {
  const appear = ease((t-(royal ? 1.24 : .97))/.48);
  if (!appear) return;
  const { badge, detail } = opts.victory;
  c.globalAlpha = appear;
  c.save();
  c.translate(0,(1-appear)*24+(royal ? 8 : 19));
  const metal = c.createLinearGradient(0,124,0,183);
  ["#fff3be","#c38331","#754017","#ffe69c"].forEach((v,i) => metal.addColorStop(i/3,v));
  for (const sign of [-1,1]) {
    c.save();
    c.scale(sign,1);
    c.fillStyle = metal;
    c.fill(new Path2D("M266 153L296 150L505 153L296 156Z"));
    c.restore();
  }
  for (let i=0; i<2; i++) {
    c.save();
    c.translate(0,153);
    c.scale(1-i*.024,1-i*.18);
    c.fillStyle = i ? (royal ? "#472614" : "#680d13") : metal;
    c.fill(new Path2D("M-264 0L-232 -30H232L264 0L232 30H-232Z"));
    c.restore();
  }
  glow(c,0,151,213,32,royal ? "#ffb44544" : "#ff562355");
  c.fillStyle = metal;
  for (const sign of [-1,1]) {
    c.save();
    c.scale(sign,1);
    c.fill(new Path2D("M208 153L233 129L257 153L233 177Z"));
    c.restore();
  }
  function label(text, y, size, spacing, maxWidth, color) {
    c.textAlign = "center";
    c.font = '700 ' + size + 'px "WCT Chakra Petch", "Chakra Petch", sans-serif';
    c.letterSpacing = spacing+"px";
    c.fillStyle = color;
    c.fillText(text,spacing/2,y,maxWidth);
  }
  label(badge,164,33,4,404,"#fff1b6");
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
  for (const key of ["impact","slash","royal","wing"]) {
    const img = images[key] = new Image();
    img.src = "/assets/victory/"+key+".png";
  }
  document.fonts.load('700 25px "WCT Chakra Petch"').catch(() => {});
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let buffer;
  return (c, opts, elapsed, w, h, dpr) => {
    const {royal} = opts.victory;
    const title = royal ? images.royal : images.impact;
    const art = royal ? images.wing : images.slash;
    if (![title,art].every(img => img.complete && img.naturalWidth)) return false;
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
    c.fillStyle = "#030316aa";
    c.fillRect(0,0,w,h);
    c.translate(w*.5,h*.45);
    c.scale(scale,scale);
    glow(c,0,-20,840,420,royal ? "#62388360" : "#57062288");
    if (royal) seal(c,t);
    c.save();
    c.translate(0,royal ? -185 : -53);
    if (!royal) c.globalAlpha *= .78;
    reveal(c,buffer,art,royal ? 868 : 1436,royal ? 270 : 504,t/.83,royal,t,false);
    c.restore();
    c.save();
    if (!royal) c.translate(0,-52);
    reveal(c,buffer,title,royal ? 1220 : 1150,royal ? 388 : 368,
      royal ? (t-.39)/1.16 : (t-.24)/1.04,royal,t,true);
    c.restore();
    result(c,opts,t,royal,scale);
    c.restore();
    return true;
  };
}
