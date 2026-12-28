// Auto Arena only. Track positions, never card identities or hidden information.
const smooth = t => {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
};

export class SpectatorCamera {
  constructor() {
    this.enabled = false;
    this.shot = null;
    this.x = this.z = this.push = 0;
  }

  setEnabled(active) {
    this.enabled = active;
    if (!active) this.shot = null;
  }

  summon(point, beatMs, delayMs, featured, now = performance.now()) {
    if (!this.enabled || !point || beatMs < 380) return;
    const duration = Math.max(600, beatMs - delayMs);
    this.shot = {
      start: now + Math.max(0, delayMs - 180), from: point, to: point,
      rise: Math.min(360, duration * .44), hold: duration * .76,
      strength: featured ? .205 : .14,
    };
  }

  attack(from, to, speed, now = performance.now()) {
    if (!this.enabled || !from || !to) return;
    // The card makes contact at 270ms. Start panning before the dash.
    const hit = Math.max(175, 270 * speed);
    this.shot = { start: now, from, to, rise: hit, hold: hit + 120, strength: .17 };
  }

  tick(now, dt) {
    let x = 0, z = 0, push = 0;
    const shot = this.shot;
    if (shot && now >= shot.start) {
      const age = now - shot.start;
      const pan = .24 + .5 * smooth(age / shot.rise);
      push = shot.strength * smooth(age / shot.rise) * (1 - smooth((age - shot.hold) / 420));
      x = (shot.from.x + (shot.to.x - shot.from.x) * pan + .35) * push * 1.55;
      z = (shot.from.z + (shot.to.z - shot.from.z) * pan - .45) * push * 1.45;
      if (age >= shot.hold + 420) this.shot = null;
    }
    // Blend consecutive shots without snapping back through the center.
    const blend = 1 - Math.exp(-dt * 15);
    this.x += (x - this.x) * blend;
    this.z += (z - this.z) * blend;
    this.push += (push - this.push) * blend;
  }
}
