/**
 * Full-screen Canvas 2D VFX Overlay for WCT 2006 HD:
 * - Hearthstone-style glowing Bezier Targeting Arrow
 * - Summon Light Pillars & Shockwave Rings
 * - Attribute Attack Beams / Slashes
 * - Polygon Card Shatter Shards
 * - Floating Damage / Heal Numbers
 * - Arena Camera Shake
 */

const ATTR_COLORS = {
  LIGHT: "#fde047",
  DARK: "#c084fc",
  FIRE: "#fb7185",
  WATER: "#38bdf8",
  EARTH: "#f59e0b",
  WIND: "#34d399",
  DIVINE: "#facc15",
  DEFAULT: "#f5c451",
};

class VfxEngine {
  constructor() {
    this.canvas = null;
    this.ctx = null;
    this.particles = [];
    this.rings = [];
    this.beams = [];
    this.floatTexts = [];
    this.shards = [];
    this.slashes = [];
    this.arrow = null;
    this.raf = null;
    this.lastTime = 0;
  }

  init() {
    this.canvas = document.getElementById("vfx-canvas");
    if (!this.canvas) return;
    this.ctx = this.canvas.getContext("2d");
    this.resize();
    window.addEventListener("resize", () => this.resize());
    this.lastTime = performance.now();
    const loop = (now) => {
      const dt = Math.min(0.05, (now - this.lastTime) / 1000);
      this.lastTime = now;
      this.render(dt, now);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  resize() {
    if (!this.canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.floor(window.innerWidth * dpr);
    this.canvas.height = Math.floor(window.innerHeight * dpr);
    this.canvas.style.width = `${window.innerWidth}px`;
    this.canvas.style.height = `${window.innerHeight}px`;
    if (this.ctx) this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  setArrow(fromX, fromY, toX, toY, color = "#ef4444") {
    this.arrow = { fromX, fromY, toX, toY, color };
  }

  clearArrow() {
    this.arrow = null;
  }

  shakeScreen(heavy = false) {
    const root = document.getElementById("screen-root");
    if (!root) return;
    root.classList.remove("shake-light", "shake-heavy");
    void root.offsetWidth;
    root.classList.add(heavy ? "shake-heavy" : "shake-light");
    setTimeout(() => root.classList.remove("shake-light", "shake-heavy"), 420);
  }

  summonBurst(el, attr = "LIGHT", isBoss = false) {
    const pos = this._centerOf(el);
    if (!pos) return;
    const color = ATTR_COLORS[(attr || "").toUpperCase()] || ATTR_COLORS.DEFAULT;
    this.rings.push({ x: pos.x, y: pos.y, r: 8, maxR: isBoss ? 120 : 72, color, life: 0.45, maxLife: 0.45 });
    const count = isBoss ? 34 : 18;
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.3;
      const spd = (isBoss ? 190 : 120) * (0.4 + Math.random() * 0.8);
      this.particles.push({
        x: pos.x,
        y: pos.y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - (isBoss ? 60 : 20),
        size: isBoss ? 4.5 : 3,
        color,
        life: 0.55 + Math.random() * 0.25,
        maxLife: 0.8,
      });
    }
    if (isBoss) this.shakeScreen(false);
  }

  attackSlash(fromEl, toEl, attr = "FIRE") {
    const p1 = this._centerOf(fromEl);
    const p2 = this._centerOf(toEl);
    if (!p1 || !p2) return;
    const color = ATTR_COLORS[(attr || "").toUpperCase()] || "#ef4444";
    this.beams.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, color, life: 0.28, maxLife: 0.28 });
    this.rings.push({ x: p2.x, y: p2.y, r: 10, maxR: 88, color, life: 0.35, maxLife: 0.35 });
    for (let i = 0; i < 20; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 80 + Math.random() * 200;
      this.particles.push({
        x: p2.x,
        y: p2.y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 3.5,
        color,
        life: 0.45,
        maxLife: 0.45,
      });
    }
  }

  shatterAt(el, color = "#94a3b8") {
    const pos = this._centerOf(el);
    if (!pos) return;
    this.rings.push({ x: pos.x, y: pos.y, r: 6, maxR: 80, color: "#ef4444", life: 0.35, maxLife: 0.35 });
    for (let i = 0; i < 16; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 90 + Math.random() * 190;
      this.shards.push({
        x: pos.x + (Math.random() - 0.5) * 30,
        y: pos.y + (Math.random() - 0.5) * 40,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 40,
        rot: Math.random() * Math.PI,
        vrot: (Math.random() - 0.5) * 10,
        size: 6 + Math.random() * 8,
        color,
        life: 0.6,
        maxLife: 0.6,
      });
    }
  }

  diagonalSlash(x, y, color = "#38bdf8", scale = 1) {
    this.slashes.push({ x, y, color, scale, life: 0.42, maxLife: 0.42 });
    this.rings.push({ x, y, r: 10, maxR: 115 * scale, color, life: 0.4, maxLife: 0.4 });
    for (let i = 0; i < 24; i++) {
      const ang = (Math.PI * 2 * i) / 24 + Math.random() * 0.2;
      const spd = (140 + Math.random() * 240) * scale;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 35,
        size: 3.5 * scale,
        color: i % 3 === 0 ? "#ffffff" : color,
        life: 0.46,
        maxLife: 0.46,
      });
    }
  }

  floatingNumber(elOrPt, text, color = "#ef4444", scale = 1) {
    const pos =
      elOrPt && typeof elOrPt.x === "number" && typeof elOrPt.y === "number"
        ? elOrPt
        : this._centerOf(elOrPt) || { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    this.floatTexts.push({
      x: pos.x,
      y: pos.y - 10,
      text,
      color,
      scale,
      life: 1.15,
      maxLife: 1.15,
    });
  }

  _centerOf(el) {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return null;
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  render(dt, now) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    // Rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const rg = this.rings[i];
      rg.life -= dt;
      if (rg.life <= 0) {
        this.rings.splice(i, 1);
        continue;
      }
      const p = 1 - rg.life / rg.maxLife;
      const radius = rg.r + (rg.maxR - rg.r) * p;
      ctx.save();
      ctx.globalAlpha = 1 - p;
      ctx.strokeStyle = rg.color;
      ctx.lineWidth = 4 * (1 - p) + 1;
      ctx.beginPath();
      ctx.arc(rg.x, rg.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Beams
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.beams.splice(i, 1);
        continue;
      }
      const alpha = b.life / b.maxLife;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = b.color;
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 18;
      ctx.lineWidth = 8 * alpha;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 3 * alpha;
      ctx.stroke();
      ctx.restore();
    }

    // Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 120 * dt;
      ctx.save();
      ctx.globalAlpha = pt.life / pt.maxLife;
      ctx.fillStyle = pt.color;
      ctx.shadowColor = pt.color;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Shards
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const sh = this.shards[i];
      sh.life -= dt;
      if (sh.life <= 0) {
        this.shards.splice(i, 1);
        continue;
      }
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      sh.vy += 260 * dt;
      sh.rot += sh.vrot * dt;
      ctx.save();
      ctx.globalAlpha = sh.life / sh.maxLife;
      ctx.translate(sh.x, sh.y);
      ctx.rotate(sh.rot);
      ctx.fillStyle = sh.color;
      ctx.beginPath();
      ctx.moveTo(-sh.size, -sh.size * 0.5);
      ctx.lineTo(sh.size, 0);
      ctx.lineTo(-sh.size * 0.3, sh.size);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Master Duel Energy Vector Targeting Lance + Rotating Target Reticle
    if (this.arrow) {
      const { fromX, fromY, toX, toY, color } = this.arrow;
      const lanceCol = color === "#ef4444" ? "#00e5ff" : color;
      const midX = (fromX + toX) / 2;
      const midY = Math.min(fromY, toY) - 65;
      ctx.save();
      ctx.strokeStyle = lanceCol;
      ctx.shadowColor = lanceCol;
      ctx.shadowBlur = 18;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(fromX, fromY);
      ctx.quadraticCurveTo(midX, midY, toX, toY);
      ctx.stroke();

      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.5;
      ctx.setLineDash([14, 10]);
      ctx.lineDashOffset = -(now * 0.08);
      ctx.stroke();

      // Rotating segmented reticle at target point
      ctx.translate(toX, toY);
      ctx.save();
      ctx.rotate(now * 0.004);
      ctx.setLineDash([12, 8]);
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Arrowhead
      const ang = Math.atan2(toY - midY, toX - midX);
      ctx.setLineDash([]);
      ctx.fillStyle = "#ffffff";
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(-14, -10);
      ctx.lineTo(-7, 0);
      ctx.lineTo(-14, 10);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Diagonal Anime Attack Slashes
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const sl = this.slashes[i];
      sl.life -= dt;
      if (sl.life <= 0) {
        this.slashes.splice(i, 1);
        continue;
      }
      const p = 1 - sl.life / sl.maxLife;
      const len = 95 * sl.scale * (0.4 + p * 0.9);
      ctx.save();
      ctx.translate(sl.x, sl.y);
      ctx.rotate(-Math.PI / 4);
      ctx.globalAlpha = 1 - p;
      ctx.fillStyle = sl.color;
      ctx.shadowColor = sl.color;
      ctx.shadowBlur = 22;
      ctx.beginPath();
      ctx.moveTo(-len, 0);
      ctx.quadraticCurveTo(0, -14 * (1 - p) * sl.scale, len, 0);
      ctx.quadraticCurveTo(0, 14 * (1 - p) * sl.scale, -len, 0);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.moveTo(-len * 0.85, 0);
      ctx.quadraticCurveTo(0, -5 * (1 - p) * sl.scale, len * 0.85, 0);
      ctx.quadraticCurveTo(0, 5 * (1 - p) * sl.scale, -len * 0.85, 0);
      ctx.fill();
      ctx.restore();
    }

    // Floating Damage / Heal Text
    for (let i = this.floatTexts.length - 1; i >= 0; i--) {
      const ft = this.floatTexts[i];
      ft.life -= dt;
      if (ft.life <= 0) {
        this.floatTexts.splice(i, 1);
        continue;
      }
      ft.y -= 44 * dt;
      const px = Math.round(28 * (ft.scale || 1));
      ctx.save();
      ctx.globalAlpha = Math.min(1, (ft.life / ft.maxLife) * 1.45);
      ctx.font = `italic 900 ${px}px 'Chakra Petch', sans-serif`;
      ctx.textAlign = "center";
      ctx.strokeStyle = "#040711";
      ctx.lineWidth = 6;
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }
}

export const vfx = new VfxEngine();
