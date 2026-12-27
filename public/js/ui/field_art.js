import * as THREE from "../vendor/three.module.min.js";
import { cardArtUrl } from "./token_art.js";

// Only the final public field state may change the scenery. During a chain
// a newly placed Field Spell can still have its activation negated.
export function fieldArtIds(engine) {
  if (engine._activeChains?.length) return null;
  return engine.players.map(({ fieldSpell: slot }) =>
    slot && !slot.faceDown ? slot.card?.artId || slot.card?.id || 0 : 0
  );
}

// Use the scan textures already owned and disposed by ThreeArena. The plane
// sits between stone (y=0) and zone hit meshes (y=.008), outside pickables.
export class FieldArt {
  constructor(scene, loadTexture) {
    this.loadTexture = loadTexture;
    this.slots = [0, 1].map(() => ({ id: 0, texture: null, progress: 0 }));
    this.reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
    this.uniforms = {
      playerMap: { value: null }, opponentMap: { value: null },
      strength: { value: new THREE.Vector2() }, split: { value: 0 },
      time: { value: 0 }, motion: { value: 1 },
    };
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false,
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        varying vec2 vUv;
        uniform sampler2D playerMap, opponentMap;
        uniform vec2 strength;
        uniform float split, time, motion;

        // The art window of a normal Spell scan, inset past the printed frame.
        // vUv.y = 0 faces the player, 1 faces the opponent.
        vec2 artUV(float side) {
          float center = mix(.5, .25 + .5 * side, split);
          float y = (vUv.y - center) * mix(.464, .76, split);
          return vec2(.5 + (vUv.x - .5) * .73, .552 + clamp(y, -.232, .232));
        }
        float reveal(float progress, vec2 origin) {
          float d = length((vUv - origin) * vec2(1., .66));
          return mix(progress, smoothstep(d, d + .24, progress * 1.32), motion);
        }
        void main() {
          float seam = smoothstep(.435, .565, vUv.y);
          float a = reveal(strength.x, vec2(.138,.317)) * mix(1., 1.-seam, split);
          float b = reveal(strength.y, vec2(.862,.683)) * mix(1., seam, split);
          vec3 color = vec3(0.);
          if (a > 0.) color += texture2D(playerMap, artUV(0.)).rgb * a;
          if (b > 0.) color += texture2D(opponentMap, artUV(1.)).rgb * b;
          color /= max(.001, a+b);
          // Soften bright illustrations without washing out dark artwork.
          color = color / (.68 + color) * .82;
          float wave = sin(vUv.x * 10. + vUv.y * 6. - time * .8);
          color *= .88 + motion * .055 * wave;
          vec2 edge = min(vUv, 1. - vUv);
          float border = smoothstep(.0, .085, min(edge.x, edge.y));
          gl_FragColor = vec4(color, .76 * border * min(1., a+b));
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(17.76, 11.76), material);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.y = .004;
    this.mesh.renderOrder = -10;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  sync(ids) {
    ids.forEach((id, side) => {
      const slot = this.slots[side];
      if (slot.id === id) return;
      slot.id = id;
      slot.texture = id ? this.loadTexture(cardArtUrl(id)) : null;
    });
  }

  tick(dt) {
    const [p, o] = this.slots;
    if (!this.mesh.visible && !p.id && !o.id) return;
    const u = this.uniforms;
    const reduced = this.reduced?.matches;
    for (let side = 0; side < 2; side++) {
      const slot = this.slots[side];
      const map = side ? u.opponentMap : u.playerMap;
      const img = slot.texture?.image;
      // The portable server returns a 420x612 placeholder on missing scans.
      const ready = img?.width > 0 && img.height > 0 && !(img.width === 420 && img.height === 612);
      if (map.value !== slot.texture || !ready) {
        slot.progress = Math.max(0, slot.progress - dt / .32);
        if (!slot.progress) map.value = ready ? slot.texture : null;
      }
      if (ready && map.value === slot.texture) {
        slot.progress = Math.min(1, slot.progress + dt / (reduced ? .16 : .85));
      }
    }
    u.strength.value.set(p.progress, o.progress);
    // Reserve both halves if two different fields are in play, even while
    // a scan is missing. Identical fields share one continuous illustration.
    const target = p.id && o.id && p.id !== o.id ? 1 : 0;
    u.split.value += THREE.MathUtils.clamp(target - u.split.value, -dt * 3, dt * 3);
    u.motion.value = reduced ? 0 : 1;
    u.time.value += dt;
    this.mesh.visible = p.progress > 0 || o.progress > 0;
  }
}
