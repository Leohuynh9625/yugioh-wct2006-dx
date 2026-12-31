/**
 * Yu-Gi-Oh! WCT 2006 HD — Duel Start & End-Game FX Overlay Module
 * Zero-dependency WebGL2 3D Embers + 2D Tension-Release Typography
 *
 * Usage:
 *   const fx = new YugiohDuelFX(document.getElementById('duel-stage'));
 *   fx.playVictory({ dpBase: 800, dpBonus: 450, totalDp: 1250, walletDp: 35550 });
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.YugiohDuelFX = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOutCubic = (t) => 1 - Math.pow(1 - clamp01(t), 3);
  const easeInCubic = (t) => clamp01(t) * clamp01(t) * clamp01(t);
  const easeOutExpo = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
  const easeOutBack = (t) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    const x = clamp01(t) - 1;
    return 1 + c3 * x * x * x + c1 * x * x;
  };

  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const M4 = {
    ident() { return new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]); },
    perspective(fovRad, aspect, near, far) {
      const f = 1.0 / Math.tan(fovRad * 0.5);
      const nf = 1.0 / (near - far);
      return new Float32Array([
        f / aspect, 0, 0, 0,
        0, f, 0, 0,
        0, 0, (far + near) * nf, -1,
        0, 0, 2 * far * near * nf, 0,
      ]);
    },
    mul(a, b) {
      const out = new Float32Array(16);
      for (let c = 0; c < 4; c++) {
        const b0 = b[c*4], b1 = b[c*4+1], b2 = b[c*4+2], b3 = b[c*4+3];
        out[c*4]   = a[0]*b0 + a[4]*b1 + a[8]*b2  + a[12]*b3;
        out[c*4+1] = a[1]*b0 + a[5]*b1 + a[9]*b2  + a[13]*b3;
        out[c*4+2] = a[2]*b0 + a[6]*b1 + a[10]*b2 + a[14]*b3;
        out[c*4+3] = a[3]*b0 + a[7]*b1 + a[11]*b2 + a[15]*b3;
      }
      return out;
    },
    translate(m, x, y, z) { return M4.mul(m, new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, x,y,z,1])); },
    scale(m, x, y, z) { return M4.mul(m, new Float32Array([x,0,0,0, 0,y,0,0, 0,0,z,0, 0,0,0,1])); },
    rotX(m, a) { const c = Math.cos(a), s = Math.sin(a); return M4.mul(m, new Float32Array([1,0,0,0, 0,c,s,0, 0,-s,c,0, 0,0,0,1])); },
    rotY(m, a) { const c = Math.cos(a), s = Math.sin(a); return M4.mul(m, new Float32Array([c,0,-s,0, 0,1,0,0, s,0,c,0, 0,0,0,1])); },
    rotZ(m, a) { const c = Math.cos(a), s = Math.sin(a); return M4.mul(m, new Float32Array([c,s,0,0, -s,c,0,0, 0,0,1,0, 0,0,0,1])); },
    normalMat3(m) {
      const a00 = m[0], a01 = m[1], a02 = m[2];
      const a10 = m[4], a11 = m[5], a12 = m[6];
      const a20 = m[8], a21 = m[9], a22 = m[10];
      const b01 = a22 * a11 - a12 * a21;
      const b11 = -a22 * a10 + a12 * a20;
      const b21 = a21 * a10 - a11 * a20;
      let det = a00 * b01 + a01 * b11 + a02 * b21;
      if (Math.abs(det) < 1e-6) return new Float32Array([1,0,0, 0,1,0, 0,0,1]);
      det = 1.0 / det;
      return new Float32Array([
        b01 * det, b11 * det, b21 * det,
        (-a22 * a01 + a02 * a21) * det, (a22 * a00 - a02 * a20) * det, (-a21 * a00 + a01 * a20) * det,
        (a12 * a01 - a02 * a11) * det, (-a12 * a00 + a02 * a10) * det, (a11 * a00 - a01 * a10) * det,
      ]);
    }
  };

  function createAudioFX(getSfxOutput) {
    let output = null;
    let ac = null;
    let noiseBuffer = null;
    let enabled = true;

    function buildContext() {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!ac) {
        try {
          output = getSfxOutput?.();
          if (getSfxOutput && !output) return null;
          ac = output ? output.context : new AudioCtx();
          output ??= ac.destination;
          const len = ac.sampleRate * 1.4;
          noiseBuffer = ac.createBuffer(1, len, ac.sampleRate);
          const data = noiseBuffer.getChannelData(0);
          for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        } catch {
          return null;
        }
      }
      if (ac.state === 'suspended') ac.resume().catch(() => {});
      return ac;
    }

    function ensure() {
      if (!enabled) return null;
      const ctxA = buildContext();
      return ctxA && ctxA.state === 'running' ? ctxA : null;
    }

    function tone(freq, dur, type = 'sine', vol = 0.12, delay = 0, endFreq = null) {
      const ctxA = ensure();
      if (!ctxA) return;
      const t0 = ctxA.currentTime + delay;
      const osc = ctxA.createOscillator();
      const gain = ctxA.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (endFreq !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(vol, t0 + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain);
      gain.connect(output);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    }

    function noiseBurst(dur, freq, q, vol, delay = 0) {
      const ctxA = ensure();
      if (!ctxA || !noiseBuffer) return;
      const t0 = ctxA.currentTime + delay;
      const src = ctxA.createBufferSource();
      src.buffer = noiseBuffer;
      const filter = ctxA.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(freq, t0);
      filter.Q.value = q;
      const gain = ctxA.createGain();
      gain.gain.setValueAtTime(vol, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(output);
      src.start(t0);
      src.stop(t0 + dur + 0.02);
    }

    return {
      get enabled() { return enabled; },
      set enabled(v) { enabled = v; },
      unlock() { if (enabled) buildContext(); },
      tensionRiser(dur = 0.36) {
        tone(140, dur, 'sawtooth', 0.075, 0, 820);
        tone(70, dur * 0.6, 'triangle', 0.14, 0, 110);
        noiseBurst(dur, 1200, 1.8, 0.09, 0);
      },
      kanjiThud() {
        tone(95, 0.24, 'triangle', 0.24, 0, 36);
        noiseBurst(0.14, 520, 0.9, 0.14, 0);
      },
      typoBassDrop() {
        tone(130, 0.38, 'triangle', 0.3, 0, 32);
        tone(68, 0.44, 'sine', 0.28, 0, 26);
        tone(940, 0.16, 'sawtooth', 0.075, 0, 2800);
        noiseBurst(0.34, 2400, 0.8, 0.2, 0);
      },
      summonBuild(kind) {
        if (kind === 'RITUAL') {
          tone(220, 0.45, 'sine', 0.09, 0, 440);
          tone(330, 0.45, 'triangle', 0.07, 0.05, 660);
        } else if (kind === 'FUSION') {
          tone(190, 0.5, 'sawtooth', 0.06, 0, 760);
          noiseBurst(0.45, 1400, 1.5, 0.08, 0);
        } else if (kind === 'SYNCHRO') {
          [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.16, 'sine', 0.08, i * 0.08));
        } else {
          tone(110, 0.5, 'triangle', 0.12, 0, 320);
          noiseBurst(0.48, 900, 2.0, 0.09, 0);
        }
      },
      cutInSlice() {
        tone(440, 0.22, 'sawtooth', 0.08, 0, 1760);
        tone(110, 0.28, 'triangle', 0.22, 0.02, 42);
        noiseBurst(0.24, 2600, 1.2, 0.16, 0);
        tone(587.33, 0.4, 'sine', 0.09, 0.08);
        tone(880, 0.45, 'triangle', 0.08, 0.14);
      },
      summonSlam(quick = false) {
        if (quick) {
          tone(125, 0.09, 'triangle', 0.085, 0, 52);
          noiseBurst(0.08, 650, 0.8, 0.04, 0);
          return;
        }
        tone(120, 0.36, 'triangle', 0.28, 0, 38);
        noiseBurst(0.32, 2200, 1.0, 0.22, 0);
      },
      impactShatter(heavy = false) {
        tone(heavy ? 115 : 160, 0.58, 'triangle', 0.28, 0, 32);
        tone(62, 0.45, 'sine', 0.22, 0, 28);
        noiseBurst(0.56, heavy ? 1100 : 2300, 0.9, 0.26, 0);
      },
      victoryFanfare() {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
          tone(f, idx === 3 ? 0.9 : 0.2, 'triangle', 0.12, idx * 0.085);
          tone(f * 0.5, idx === 3 ? 0.9 : 0.2, 'sawtooth', 0.045, idx * 0.085);
        });
      },
      defeatChord() {
        [293.66, 261.63, 220.0, 146.83].forEach((f, idx) => {
          tone(f, 0.55, 'sawtooth', 0.06, idx * 0.12, f * 0.95);
        });
      },
      drawClash() {
        tone(920, 0.45, 'sawtooth', 0.08, 0, 240);
        tone(440, 0.55, 'triangle', 0.12, 0.02, 440);
        noiseBurst(0.35, 2600, 1.0, 0.18, 0);
      },
      obliterateChord() {
        this.typoBassDrop();
        [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
          tone(f, 1.0, 'sine', 0.085, i * 0.025);
        });
      }
    };
  }

  const SCENARIOS = {
    DUEL_START: {
      jp: '決闘',
      title: 'DUEL START',
      subtitle: '- EGYPTIAN ARENA · TURN 1 -',
      slashColor: '#fde047',
      slashColor2: '#ef233c',
      jpGrad: ['#ff2a44', '#dc2626', '#7f1d1d'],
      enGradMid: '#fef3c7',
      enGradBot: '#fde68a',
      accentHex: '#fef3c7',
    },
    RITUAL: {
      summonKind: 'RITUAL',
      slashColor: '#38bdf8',
      slashColor2: '#fb7185',
      accentHex: '#7dd3fc',
    },
    FUSION: {
      summonKind: 'FUSION',
      slashColor: '#fb923c',
      slashColor2: '#38bdf8',
      accentHex: '#fed7aa',
    },
    SYNCHRO: {
      summonKind: 'SYNCHRO',
      slashColor: '#2dd4bf',
      slashColor2: '#ffffff',
      accentHex: '#99f6e4',
    },
    XYZ: {
      summonKind: 'XYZ',
      slashColor: '#facc15',
      slashColor2: '#4ade80',
      accentHex: '#fde047',
    },
    LINK: { summonKind: 'LINK', slashColor: '#2194ff', slashColor2: '#54faff', accentHex: '#afedff' },
    PENDULUM: { summonKind: 'PENDULUM', slashColor: '#24ffc1', slashColor2: '#ff4765', accentHex: '#b4ffe7' },
    SPECIAL_SUMMON: { summonKind: 'SPECIAL', slashColor: '#50d3ff', slashColor2: '#ffeb9a', accentHex: '#c6f6ff' },
    BOSS_SUMMON: {
      summonKind: 'RITUAL',
      slashColor: '#38bdf8',
      slashColor2: '#fb7185',
      accentHex: '#fde047',
    },
    QUICK_SUMMON: {
      slashColor: '#38bdf8',
      accentHex: '#7dd3fc',
    },
    VICTORY: {
      jp: '勝利',
      title: 'VICTORY',
      subtitle: '- OPPONENT LP REDUCED TO 0 -',
      slashColor: '#fde047',
      slashColor2: '#ef233c',
      jpGrad: ['#ff2a44', '#dc2626', '#7f1d1d'],
      enGradMid: '#fef3c7',
      enGradBot: '#fde047',
      accentHex: '#fde68a',
    },
    DEFEAT: {
      jp: '敗北',
      title: 'DEFEAT',
      subtitle: '- YOUR LP REDUCED TO 0 -',
      slashColor: '#ef233c',
      slashColor2: '#fb7185',
      jpGrad: ['#ff2a44', '#b91c1c', '#450a0a'],
      enGradMid: '#f5ebe0',
      enGradBot: '#cbd5e1',
      accentHex: '#f5ebe0',
    },
    ATEM_FALL: {
      jp: '終焉',
      title: 'DEFEAT',
      kicker: "EVEN PHARAOH ATEM CAN'T SAVE YOU!",
      subtitle: '- THE MILLENNIUM PUZZLE SHATTERS -',
      slashColor: '#fbbf24',
      slashColor2: '#ef233c',
      jpGrad: ['#ff2a44', '#b91c1c', '#450a0a'],
      enGradMid: '#fef3c7',
      enGradBot: '#ef4444',
      accentHex: '#fde047',
    },
    DRAW: {
      jp: '引分',
      title: 'DRAW',
      subtitle: '- DOUBLE KO · MUTUAL ANNIHILATION -',
      slashColor: '#38bdf8',
      slashColor2: '#ef233c',
      jpGrad: ['#ff2a44', '#b91c1c', '#7f1d1d'],
      enGradMid: '#f8fafc',
      enGradBot: '#bae6fd',
      accentHex: '#bae6fd',
    },
    SPECIAL: {
      jp: '特殊勝利',
      title: 'VICTORY',
      kicker: 'SPECIAL CONDITION',
      subtitle: '- EXODIA · FORBIDDEN SEAL COMPLETE -',
      slashColor: '#fef08a',
      slashColor2: '#ef233c',
      jpGrad: ['#ff2a44', '#dc2626', '#7f1d1d'],
      enGradMid: '#fef9c3',
      enGradBot: '#facc15',
      accentHex: '#fef08a',
    },
  };

  // Seconds from the same start timestamp as the board mesh.
  const summonTiming = Object.freeze({
    reveal: 0.48, windup: 1.24, launch: 1.41, exit: 1.68,
    drop: 1.75, impact: 2.03, end: 2.40,
  });

  class YugiohDuelFX {
    get summonTiming() { return summonTiming; }
    constructor(container, options = {}) {
      this.container = container;
      this.options = Object.assign({
        sfx: true,
        slowMo: false,
        zIndex: 900,
      }, options);

      this.audio = createAudioFX(this.options.getSfxOutput);
      this.audio.enabled = !!this.options.sfx;
      this.slowMo = !!this.options.slowMo;

      this.rootEl = document.createElement('div');
      this.rootEl.style.cssText = `position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:${this.options.zIndex};display:none;`;

      this.glCanvas = document.createElement('canvas');
      this.glCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;';
      this.hudCanvas = document.createElement('canvas');
      this.hudCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;';

      this.rootEl.appendChild(this.glCanvas);
      this.rootEl.appendChild(this.hudCanvas);
      this.container.appendChild(this.rootEl);

      this.hud = this.hudCanvas.getContext('2d');
      this.gl = this.glCanvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: false });

      this.BUF_W = 1024;
      this.BUF_H = 420;
      this.jpBuf = document.createElement('canvas');
      this.jpBuf.width = this.BUF_W;
      this.jpBuf.height = this.BUF_H;
      this.jpCtx = this.jpBuf.getContext('2d');

      this.enBuf = document.createElement('canvas');
      this.enBuf.width = this.BUF_W;
      this.enBuf.height = this.BUF_H;
      this.enCtx = this.enBuf.getContext('2d');

      this.width = 1024;
      this.height = 575;
      this.dpr = 1;
      this.rafId = 0;
      this.running = false;
      this.elapsed = 0;
      this.lastTs = 0;
      this.runSeed = 101;
      this.smoothMouseX = 0;
      this.smoothMouseY = 0;
      this.targetMouseX = 0;
      this.targetMouseY = 0;

      this._onMouseMove = (e) => {
        const r = this.rootEl.getBoundingClientRect();
        if (!r.width || !r.height) return;
        this.targetMouseX = ((e.clientX - r.left) / r.width) * 2 - 1;
        this.targetMouseY = ((e.clientY - r.top) / r.height) * 2 - 1;
      };
      window.addEventListener('mousemove', this._onMouseMove);

      this._ro = new ResizeObserver(() => this._resize());
      this._ro.observe(this.container);
      this._resize();
      this._initGL();
    }

    _resize() {
      const rect = this.container.getBoundingClientRect();
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = Math.max(320, rect.width || 1024);
      this.height = Math.max(180, rect.height || 575);
      this.glCanvas.width = Math.round(this.width * this.dpr);
      this.glCanvas.height = Math.round(this.height * this.dpr);
      this.hudCanvas.width = Math.round(this.width * this.dpr);
      this.hudCanvas.height = Math.round(this.height * this.dpr);
      if (this.gl) this.gl.viewport(0, 0, this.glCanvas.width, this.glCanvas.height);
    }

    _initGL() {
      const gl = this.gl;
      if (!gl) return;

      const compile = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        return s;
      };
      const prog = (vs, fs) => {
        const p = gl.createProgram();
        gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
        gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
        gl.linkProgram(p);
        return p;
      };

      const MESH_VS = `#version 300 es
        layout(location = 0) in vec3 aPos;
        layout(location = 1) in vec3 aNorm;
        uniform mat4 uMvp;
        uniform mat4 uModel;
        uniform mat3 uNormalMat;
        out vec3 vWorldPos;
        out vec3 vNormal;
        void main() {
          vec4 wp = uModel * vec4(aPos, 1.0);
          vWorldPos = wp.xyz;
          vNormal = normalize(uNormalMat * aNorm);
          gl_Position = uMvp * vec4(aPos, 1.0);
        }
      `;
      const MESH_FS = `#version 300 es
        precision highp float;
        in vec3 vWorldPos;
        in vec3 vNormal;
        out vec4 fragColor;
        uniform vec3 uCamPos;
        uniform vec3 uBaseColor;
        uniform vec3 uSpecColor;
        uniform vec3 uEmissive;
        void main() {
          vec3 N = normalize(vNormal);
          vec3 V = normalize(uCamPos - vWorldPos);
          vec3 L1 = normalize(vec3(-0.6, 0.85, 0.9));
          vec3 L2 = normalize(vec3(0.85, -0.35, 0.65));
          float diff1 = max(dot(N, L1), 0.0);
          float diff2 = max(dot(N, L2), 0.0);
          float spec1 = pow(max(dot(N, normalize(L1 + V)), 0.0), 96.0);
          float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
          vec3 lit = uBaseColor * (0.3 + diff1 * 0.95 + diff2 * 0.4) + uSpecColor * spec1 * 1.6 + mix(uSpecColor, vec3(1.0), 0.4) * fresnel * 0.72 + uEmissive;
          fragColor = vec4(clamp(lit, 0.0, 1.0), 1.0);
        }
      `;
      const PART_VS = `#version 300 es
        layout(location = 0) in vec3 aPos;
        layout(location = 1) in float aSize;
        layout(location = 2) in vec4 aColor;
        uniform mat4 uVP;
        uniform float uPointScale;
        out vec4 vColor;
        void main() {
          vec4 clip = uVP * vec4(aPos, 1.0);
          gl_Position = clip;
          gl_PointSize = clamp((aSize * uPointScale) / max(clip.w, 0.2), 1.5, 42.0);
          vColor = aColor;
        }
      `;
      const PART_FS = `#version 300 es
        precision highp float;
        in vec4 vColor;
        out vec4 fragColor;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float r2 = dot(p, p);
          if (r2 > 0.25) discard;
          float glow = exp(-r2 * 16.0);
          fragColor = vec4(vColor.rgb * glow, vColor.a * glow);
        }
      `;

      this.meshProg = prog(MESH_VS, MESH_FS);
      this.partProg = prog(PART_VS, PART_FS);

      const v = [];
      const pushTri = (a, b, c) => {
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
        const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const len = Math.hypot(nx, ny, nz) || 1;
        nx /= len; ny /= len; nz /= len;
        v.push(a[0],a[1],a[2],nx,ny,nz, b[0],b[1],b[2],nx,ny,nz, c[0],c[1],c[2],nx,ny,nz);
      };
      const t = [0, 0.14, 0], b = [0, -0.14, 0];
      const p0 = [0, 0.02, 0.07], p1 = [0.09, -0.02, 0], p2 = [0, 0.01, -0.06], p3 = [-0.08, 0.03, 0];
      pushTri(p0, p1, t); pushTri(p1, p2, t); pushTri(p2, p3, t); pushTri(p3, p0, t);
      pushTri(p1, p0, b); pushTri(p2, p1, b); pushTri(p3, p2, b); pushTri(p0, p3, b);

      this.shardCount = v.length / 6;
      this.shardVAO = gl.createVertexArray();
      const sb = gl.createBuffer();
      gl.bindVertexArray(this.shardVAO);
      gl.bindBuffer(gl.ARRAY_BUFFER, sb);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
      gl.bindVertexArray(null);

      this.MAX_PARTS = 180;
      this.partData = new Float32Array(this.MAX_PARTS * 8);
      this.partVAO = gl.createVertexArray();
      this.partVBO = gl.createBuffer();
      gl.bindVertexArray(this.partVAO);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.partVBO);
      gl.bufferData(gl.ARRAY_BUFFER, this.partData.byteLength, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 32, 12);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16);
      gl.bindVertexArray(null);

      this.meshU = {
        uMvp: gl.getUniformLocation(this.meshProg, 'uMvp'),
        uModel: gl.getUniformLocation(this.meshProg, 'uModel'),
        uNormalMat: gl.getUniformLocation(this.meshProg, 'uNormalMat'),
        uCamPos: gl.getUniformLocation(this.meshProg, 'uCamPos'),
        uBaseColor: gl.getUniformLocation(this.meshProg, 'uBaseColor'),
        uSpecColor: gl.getUniformLocation(this.meshProg, 'uSpecColor'),
        uEmissive: gl.getUniformLocation(this.meshProg, 'uEmissive'),
      };
      this.partU = {
        uVP: gl.getUniformLocation(this.partProg, 'uVP'),
        uPointScale: gl.getUniformLocation(this.partProg, 'uPointScale'),
      };
    }

    _rebuildTypoBuffers(spec, seed) {
      const W = this.BUF_W, H = this.BUF_H;
      const cx = W * 0.5, cy = H * 0.5;
      const drawSplatters = (c, col, s, cnt) => {
        const rng = mulberry32(s);
        c.save();
        c.fillStyle = col;
        for (let i = 0; i < cnt; i++) {
          const x = W * 0.1 + rng() * W * 0.8;
          const y = H * 0.12 + rng() * H * 0.76;
          const r = 1.4 + rng() * 4.8;
          c.globalAlpha = 0.48 + rng() * 0.5;
          c.beginPath();
          c.ellipse(x, y, r * (0.8 + rng() * 1.4), r * 0.7, -0.3 + rng() * 0.6, 0, Math.PI * 2);
          c.fill();
        }
        c.restore();
      };

      // Under Layer: Massive Bold Crimson Kanji (for Duel Start & End-Game modes)
      if (!spec.jp) return;
      const jc = this.jpCtx;
      jc.clearRect(0, 0, W, H);
      jc.save();
      jc.translate(cx, cy);
      jc.rotate(-0.075);
      jc.transform(1, 0, -0.32, 1, 0, 0);
      const jpSize = spec.jp.length > 3 ? 190 : 235;
      jc.font = `900 ${jpSize}px "Yu Gothic UI", "Meiryo", "MS PGothic", sans-serif`;
      jc.textAlign = 'center';
      jc.textBaseline = 'middle';
      jc.lineJoin = 'round';
      jc.letterSpacing = `${spec.jp.length > 3 ? -12 : -18}px`;

      jc.lineWidth = 18;
      jc.strokeStyle = '#06080e';
      jc.strokeText(spec.jp, 0, 0);

      const jpG = jc.createLinearGradient(0, -jpSize * 0.5, 0, jpSize * 0.5);
      jpG.addColorStop(0.0, spec.jpGrad[0]);
      jpG.addColorStop(0.6, spec.jpGrad[1]);
      jpG.addColorStop(1.0, spec.jpGrad[2]);
      jc.lineWidth = 7;
      jc.strokeStyle = jpG;
      jc.strokeText(spec.jp, 0, 0);
      jc.fillStyle = jpG;
      jc.fillText(spec.jp, 0, 0);
      jc.restore();
      drawSplatters(jc, spec.jpGrad[0], seed + 4, 24);

      // Top Layer: Centered English Typo (-1.5px kerning)
      const ec = this.enCtx;
      ec.clearRect(0, 0, W, H);
      ec.save();
      ec.translate(cx, cy);
      ec.rotate(-0.075);
      ec.transform(1, 0, -0.32, 1, 0, 0);
      const enSize = spec.title.length > 8 ? 82 : 96;
      ec.font = `900 italic ${enSize}px Impact, "Arial Black", "Segoe UI Black", sans-serif`;
      ec.textAlign = 'center';
      ec.textBaseline = 'middle';
      ec.lineJoin = 'round';
      ec.letterSpacing = '-1.5px';

      ec.lineWidth = 10;
      ec.strokeStyle = '#05070d';
      ec.strokeText(spec.title, 0, 0);

      const enG = ec.createLinearGradient(0, -enSize * 0.45, 0, enSize * 0.45);
      enG.addColorStop(0.0, '#ffffff');
      enG.addColorStop(0.55, spec.enGradMid);
      enG.addColorStop(1.0, spec.enGradBot);
      ec.fillStyle = enG;
      ec.fillText(spec.title, 0, 0);
      ec.restore();
      drawSplatters(ec, spec.enGradMid, seed + 14, 16);
    }

    setSlowMo(v) { this.slowMo = !!v; }
    setSfx(v) { this.audio.enabled = !!v; }

    playDuelStart(opts = {}) { return this._play('DUEL_START', opts); }
    /**
     * Summon animation:
     * - level >= 5 (default if omitted): Master Duel 3-beat Summon (RITUAL | FUSION | SYNCHRO | XYZ)
     * - level < 5: Fast, clean Zone Drop with gentle landing dust (no blast)
     */
    playSummon(opts = {}) {
      const lv = opts.level !== undefined ? Number(opts.level) : 5;
      if (lv >= 5) {
        const artSrc = opts.artworkUrl || (opts.cardId ? `cache/full/${opts.cardId}.jpg` : null);
        this._artImg = null;
        if (artSrc) {
          const img = new Image();
          img.onload = () => { if (this.opts === opts) this._artImg = img; };
          img.src = artSrc;
        }
        const rawType = (opts.type || 'RITUAL').toUpperCase();
        const mode = rawType === 'SPECIAL' ? 'SPECIAL_SUMMON' : rawType;
        const kind = SCENARIOS[mode]?.summonKind ? mode : 'RITUAL';
        return this._play(kind, opts);
      }
      return this._play('QUICK_SUMMON', opts);
    }
    playVictory(opts = {}) { return this._play('VICTORY', opts); }
    playDefeat(opts = {}) { return this._play('DEFEAT', opts); }
    playAtemFall(opts = {}) { return this._play('ATEM_FALL', opts); }
    playDraw(opts = {}) { return this._play('DRAW', opts); }
    playSpecialWin(opts = {}) { return this._play('SPECIAL', opts); }

    stop() {
      this.running = false;
      if (this.rafId) cancelAnimationFrame(this.rafId);
      this.rafId = 0;
      this.rootEl.style.display = 'none';
    }

    destroy() {
      this.stop();
      window.removeEventListener('mousemove', this._onMouseMove);
      this._ro.disconnect();
      this.rootEl.remove();
    }

    _play(mode, opts) {
      this.audio.unlock();
      this.mode = mode;
      this.opts = opts || {};
      this.elapsed = 0;
      this.lastTs = 0;
      this.runSeed += 19;
      this.running = true;
      this.rootEl.style.display = 'block';
      this._resize();

      const spec = SCENARIOS[mode];
      this._rebuildTypoBuffers(spec, this.runSeed);

      const rng = mulberry32(this.runSeed + 51);
      const noEmbers = mode === 'DUEL_START' || mode === 'QUICK_SUMMON' || Boolean(spec.summonKind);
      this.embers = Array.from({ length: noEmbers ? 0 : 180 }, () => ({
        x: (rng() - 0.5) * 6.8,
        y: (rng() - 0.5) * 3.8,
        z: (rng() - 0.5) * 3.8,
        vy: 0.28 + rng() * 0.65,
        phase: rng() * Math.PI * 2,
        size: mode === 'DUEL_START' ? (8 + rng() * 14) : (12 + rng() * 22),
        color: mode === 'ATEM_FALL'
          ? (rng() > 0.4 ? [1.0, 0.78, 0.22] : [0.98, 0.2, 0.22])
          : mode === 'DEFEAT'
          ? (rng() > 0.35 ? [1.0, 0.25, 0.22] : [0.55, 0.62, 0.72])
          : mode === 'DRAW'
          ? (rng() > 0.5 ? [0.22, 0.85, 1.0] : [1.0, 0.32, 0.35])
          : (rng() > 0.22 ? [1.0, 0.86, 0.38] : [0.32, 0.88, 1.0]),
      }));

      this.shards = [];
      this.pyro = Array.from({ length: 76 }, () => ({
        ang: rng() * Math.PI * 2,
        spd: 220 + rng() * 680,
        len: 14 + rng() * 34,
        thick: 1.2 + rng() * 2.2,
        col: rng() > 0.4 ? spec.slashColor : (rng() > 0.5 ? '#ffffff' : spec.slashColor2),
        delay: rng() * 0.05,
      }));
      this.speedLines = Array.from({ length: 36 }, (_, i) => ({
        ang: (i / 36) * Math.PI * 2 + (rng() - 0.5) * 0.08,
        r0: 95 + rng() * 75,
        r1: 280 + rng() * 280,
        w: 1.0 + rng() * 2.4,
      }));
      this.slashShards = Array.from({ length: 32 }, () => ({
        x: (rng() - 0.5) * 420,
        y: (rng() - 0.5) * 120,
        w: 20 + rng() * 68,
        h: 3 + rng() * 8,
        vx: (rng() > 0.5 ? 1 : -1) * (280 + rng() * 620),
        wire: rng() > 0.38,
        delay: rng() * 0.08,
      }));

      this.cutInStreaks = Array.from({ length: 24 }, () => ({
        y: (rng() - 0.5) * 200,
        x0: rng(),
        len: 60 + rng() * 180,
        spd: 1.4 + rng() * 2.2,
        a: 0.2 + rng() * 0.45,
        h: 1 + rng() * 2.2,
      }));
      this.xyzStars = Array.from({ length: 28 }, (_, i) => ({
        ang: (i / 28) * Math.PI * 2 + rng() * 0.35,
        dist0: 90 + rng() * 145,
        r: 2.0 + rng() * 3.2,
      }));
      this.triggers = { build: false, tension: false, kanji: false, drop: false, shards: false, fanfare: false, done: false };
      if (!this.rafId) this.rafId = requestAnimationFrame((ts) => this._loop(ts));
    }

    _spawnShards() {
      const rng = mulberry32(this.runSeed + 88);
      for (let i = 0; i < 84; i++) {
        const a = rng() * Math.PI * 2;
        const spd = 1.1 + rng() * 3.6;
        const col = this.mode === 'ATEM_FALL'
          ? (rng() > 0.42 ? [1.0, 0.78, 0.2] : [0.9, 0.16, 0.2])
          : this.mode === 'DEFEAT'
          ? (rng() > 0.35 ? [0.9, 0.16, 0.2] : [0.24, 0.28, 0.36])
          : this.mode === 'DRAW'
          ? (rng() > 0.5 ? [0.22, 0.85, 1.0] : [0.98, 0.25, 0.32])
          : (rng() > 0.35 ? [1.0, 0.82, 0.24] : [0.32, 0.88, 1.0]);
        this.shards.push({
          x: (rng() - 0.5) * 0.3,
          y: (rng() - 0.5) * 0.2,
          z: (rng() - 0.5) * 0.25,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd + ((this.mode === 'DEFEAT' || this.mode === 'ATEM_FALL') ? 0.45 : 0.95),
          vz: 1.0 + rng() * 3.4,
          rx: rng() * Math.PI * 2, ry: rng() * Math.PI * 2, rz: rng() * Math.PI * 2,
          vrx: (rng() - 0.5) * 14, vry: (rng() - 0.5) * 14, vrz: (rng() - 0.5) * 14,
          scale: 0.65 + rng() * 1.35,
          color: col,
          life: 1.0,
          decay: 0.42 + rng() * 0.38,
        });
      }
    }

    _loop(ts) {
      if (!this.running) { this.rafId = 0; return; }
      if (!this.lastTs) this.lastTs = ts;
      let dt = (ts - this.lastTs) / 1000;
      this.lastTs = ts;
      if (dt > 0.05) dt = 0.05;
      const scaledDt = this.slowMo ? dt * 0.5 : dt;
      // Never leave the cut-in onscreen over a landed mesh after a slow frame.
      this.elapsed = this.opts.summonStartedAt != null
        ? Math.max(0, ts - this.opts.summonStartedAt) / 1000
        : this.elapsed + scaledDt;
      this._render(scaledDt);
      this.rafId = requestAnimationFrame((t) => this._loop(t));
    }

    _render(dt) {
      const spec = SCENARIOS[this.mode];
      const isStart = this.mode === 'DUEL_START';
      const isBoss = Boolean(spec.summonKind);
      const isQuick = this.mode === 'QUICK_SUMMON';
      const tTension = isStart ? 0.06 : 0.08;
      const tDrop = isStart ? 0.44 : 0.48;
      const tEn = tDrop + 0.14;

      this.smoothMouseX += (this.targetMouseX - this.smoothMouseX) * Math.min(1, dt * 8);
      this.smoothMouseY += (this.targetMouseY - this.smoothMouseY) * Math.min(1, dt * 8);

      if (isBoss) {
        if (!this.triggers.build && this.elapsed >= 0.02) {
          this.triggers.build = true;
          this.audio.summonBuild(spec.summonKind || 'RITUAL');
        }
        if (!this.triggers.tension && this.elapsed >= summonTiming.reveal) {
          this.triggers.tension = true;
          this.audio.cutInSlice();
        }
        if (!this.triggers.kanji && this.elapsed >= summonTiming.impact) {
          this.triggers.kanji = true;
          this.audio.summonSlam(false);
        }
        if (!this.triggers.done && this.elapsed >= summonTiming.end) {
          this.triggers.done = true;
          this.stop();
          if (typeof this.opts.onComplete === 'function') this.opts.onComplete();
          return;
        }
      } else if (isQuick) {
        if (!this.triggers.kanji && this.elapsed >= 0.14) {
          this.triggers.kanji = true;
          this.audio.summonSlam(true);
        }
        if (!this.triggers.done && this.elapsed >= 0.65) {
          this.triggers.done = true;
          this.stop();
          if (typeof this.opts.onComplete === 'function') this.opts.onComplete();
          return;
        }
      } else {
        if (!this.triggers.tension && this.elapsed >= tTension) {
          this.triggers.tension = true;
          this.audio.tensionRiser(tDrop - tTension);
        }
        if (!this.triggers.kanji && this.elapsed >= tDrop) {
          this.triggers.kanji = true;
          this.audio.kanjiThud();
        }
        if (!this.triggers.drop && this.elapsed >= tEn) {
          this.triggers.drop = true;
          this.audio.typoBassDrop();
          if (!isStart) {
            if (this.mode === 'SPECIAL') this.audio.obliterateChord();
            else if (this.mode === 'DRAW') this.audio.drawClash();
            else this.audio.impactShatter(this.mode === 'DEFEAT' || this.mode === 'ATEM_FALL');
          }
        }
        if (!this.triggers.fanfare && this.elapsed >= tEn + 0.22) {
          this.triggers.fanfare = true;
          if (this.mode === 'VICTORY') this.audio.victoryFanfare();
          else if (this.mode === 'DEFEAT' || this.mode === 'ATEM_FALL') this.audio.defeatChord();
        }
        if (isStart && !this.triggers.done && this.elapsed >= 1.85) {
          this.triggers.done = true;
          this.stop();
          if (typeof this.opts.onComplete === 'function') this.opts.onComplete();
          return;
        }
      }

      // Keep the scenario audio above. A missing sprite falls back to the legacy HUD.
      if (this.opts.victory && this.options.renderVictory?.(
        this.hud, this.opts, this.elapsed, this.width, this.height, this.dpr
      )) return;

      // Render WebGL2 3D Shards & Embers over transparent canvas
      const gl = this.gl;
      if (gl) {
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        const proj = M4.perspective((42 * Math.PI) / 180, this.width / this.height, 0.1, 30.0);
        let view = M4.ident();
        view = M4.translate(view, 0, 0, -4.2);
        view = M4.rotX(view, this.smoothMouseY * 0.11);
        view = M4.rotY(view, this.smoothMouseX * 0.19);
        const vp = M4.mul(proj, view);
        const camPos = [-Math.sin(this.smoothMouseX * 0.19) * 4.2, Math.sin(this.smoothMouseY * 0.11) * 4.2, 4.2];

        gl.enable(gl.DEPTH_TEST);
        gl.useProgram(this.meshProg);
        gl.bindVertexArray(this.shardVAO);
        for (let i = this.shards.length - 1; i >= 0; i--) {
          const s = this.shards[i];
          s.vy -= ((this.mode === 'DEFEAT' || this.mode === 'ATEM_FALL') ? 2.4 : 1.5) * dt;
          s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
          s.rx += s.vrx * dt; s.ry += s.vry * dt; s.rz += s.vrz * dt;
          s.life -= s.decay * dt;
          if (s.life <= 0 || s.z > 3.5) { this.shards.splice(i, 1); continue; }
          let m = M4.translate(M4.ident(), s.x, s.y, s.z);
          m = M4.rotX(m, s.rx); m = M4.rotY(m, s.ry); m = M4.rotZ(m, s.rz);
          const sc = s.scale * clamp01(s.life * 1.6);
          m = M4.scale(m, sc, sc, sc);
          gl.uniformMatrix4fv(this.meshU.uMvp, false, M4.mul(vp, m));
          gl.uniformMatrix4fv(this.meshU.uModel, false, m);
          gl.uniformMatrix3fv(this.meshU.uNormalMat, false, M4.normalMat3(m));
          gl.uniform3fv(this.meshU.uCamPos, camPos);
          gl.uniform3fv(this.meshU.uBaseColor, s.color);
          gl.uniform3fv(this.meshU.uSpecColor, [1, 1, 1]);
          gl.uniform3fv(this.meshU.uEmissive, [s.color[0] * 0.4, s.color[1] * 0.4, s.color[2] * 0.4]);
          gl.drawArrays(gl.TRIANGLES, 0, this.shardCount);
        }

        const eAlpha = this.elapsed >= tDrop ? easeOutCubic(clamp01((this.elapsed - tDrop) / 0.4)) : 0.25;
        let count = 0;
        for (let i = 0; i < this.embers.length; i++) {
          const p = this.embers[i];
          p.y += p.vy * dt * ((this.mode === 'DEFEAT' || this.mode === 'ATEM_FALL') ? -0.75 : 1.15);
          if (p.y > 1.9) p.y = -1.9;
          if (p.y < -1.9) p.y = 1.9;
          const idx = count * 8;
          this.partData[idx] = p.x + Math.sin(this.elapsed * 1.6 + p.phase) * 0.14;
          this.partData[idx + 1] = p.y;
          this.partData[idx + 2] = p.z;
          this.partData[idx + 3] = p.size;
          this.partData[idx + 4] = p.color[0];
          this.partData[idx + 5] = p.color[1];
          this.partData[idx + 6] = p.color[2];
          this.partData[idx + 7] = eAlpha * (0.5 + 0.5 * Math.sin(this.elapsed * 3.0 + p.phase));
          count++;
        }
        if (count > 0) {
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
          gl.depthMask(false);
          gl.useProgram(this.partProg);
          gl.uniformMatrix4fv(this.partU.uVP, false, vp);
          gl.uniform1f(this.partU.uPointScale, this.glCanvas.height * 0.28);
          gl.bindVertexArray(this.partVAO);
          gl.bindBuffer(gl.ARRAY_BUFFER, this.partVBO);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.partData.subarray(0, count * 8));
          gl.drawArrays(gl.POINTS, 0, count);
          gl.depthMask(true);
          gl.disable(gl.BLEND);
        }
      }

      // Render 2D Tension-Release Typography HUD
      const hud = this.hud;
      const w = this.width, h = this.height;
      const su = (px) => (px / 1024) * w;
      const sy = (py) => (py / 575) * h;
      const cx = w * 0.5 + this.smoothMouseX * su(8);
      const cy = h * 0.46 + this.smoothMouseY * sy(5);

      hud.save();
      hud.scale(this.dpr, this.dpr);
      hud.clearRect(0, 0, w, h);

      // Contrast scrim & cinema letterbox bars for End-Game modes
      if (!isStart && !isBoss && !isQuick) {
        const dimP = this.elapsed < tDrop
          ? lerp(0.25, 0.72, easeInCubic(clamp01(this.elapsed / tDrop)))
          : lerp(0.72, 0.58, easeOutCubic(clamp01((this.elapsed - tDrop) / 0.45)));
        hud.fillStyle = (this.mode === 'DEFEAT' || this.mode === 'ATEM_FALL')
          ? `rgba(18, 4, 9, ${dimP})`
          : `rgba(4, 7, 15, ${dimP})`;
        hud.fillRect(0, 0, w, h);

        let barRatio = 0.058;
        if (this.elapsed < tDrop) barRatio = lerp(0.03, 0.088, easeInCubic(clamp01(this.elapsed / tDrop)));
        else barRatio = lerp(0.088, 0.058, easeOutExpo(clamp01((this.elapsed - tDrop) / 0.35)));
        const barH = h * barRatio;
        hud.fillStyle = 'rgba(3, 5, 11, 0.97)';
        hud.fillRect(0, 0, w, barH);
        hud.fillRect(0, h - barH, w, barH);
      }

      const drawW = su(820), drawH = su(336);
      if (isBoss) {
        const zx = (this.opts.zoneX !== undefined ? this.opts.zoneX : 0.374) * w;
        const zy = (this.opts.zoneY !== undefined ? this.opts.zoneY : 0.586) * h;
        const { reveal: tCutInStart, windup: tCutInEnd, launch, exit, impact: tZoneLand } = summonTiming;
        const kind = spec.summonKind || 'RITUAL';
        const auraMap = {
          RITUAL: { rgb: '56, 189, 248', hot: '#38bdf8', rim: '#bae6fd' },
          FUSION: { rgb: '251, 146, 60', hot: '#fb923c', rim: '#fed7aa' },
          SYNCHRO: { rgb: '45, 212, 191', hot: '#2dd4bf', rim: '#ccfbf1' },
          LINK: { rgb: '33, 148, 255', hot: '#2194ff', rim: '#54faff' },
          PENDULUM: { rgb: '36, 255, 193', hot: '#24ffc1', rim: '#ff4765' },
          SPECIAL: { rgb: '80, 211, 255', hot: '#50d3ff', rim: '#ffeb9a' },
          XYZ: { rgb: '250, 204, 21', hot: '#fde047', rim: '#fef08a' },
        };
        const aura = auraMap[kind] || auraMap.RITUAL;

        // BEAT 1: Board Summon Lead-In (0.00 -> 0.62s)
        if (!this.opts.fieldGate && this.elapsed <= 0.62) {
          const p = clamp01(this.elapsed / 0.52);
          const fadeOut = this.elapsed > 0.48 ? clamp01(1 - (this.elapsed - 0.48) / 0.14) : 1;

          if (kind === 'RITUAL') {
            const rad = su(118 * easeOutExpo(p));
            hud.save();
            hud.translate(cx, cy);
            hud.scale(1, 0.48);
            hud.rotate(this.elapsed * 2.4);
            hud.globalCompositeOperation = 'lighter';
            hud.globalAlpha = fadeOut * 0.92;
            hud.strokeStyle = '#38bdf8';
            hud.shadowColor = '#38bdf8';
            hud.shadowBlur = su(16);
            hud.lineWidth = su(3);
            hud.beginPath(); hud.arc(0, 0, rad, 0, Math.PI * 2); hud.stroke();
            hud.beginPath(); hud.setLineDash([su(10), su(7)]); hud.arc(0, 0, rad * 0.8, 0, Math.PI * 2); hud.stroke();
            hud.setLineDash([]);
            for (let k = 0; k < 2; k++) {
              hud.beginPath();
              for (let i = 0; i <= 3; i++) {
                const a = ((i % 3) * 2 * Math.PI) / 3 + (k * Math.PI) / 3;
                const px = Math.cos(a) * rad * 0.78, py = Math.sin(a) * rad * 0.78;
                if (i === 0) hud.moveTo(px, py); else hud.lineTo(px, py);
              }
              hud.stroke();
            }
            for (let f = 0; f < 6; f++) {
              const fa = (f / 6) * Math.PI * 2;
              const fx = Math.cos(fa) * rad * 0.95, fy = Math.sin(fa) * rad * 0.95;
              const fg = hud.createRadialGradient(fx, fy, 1, fx, fy, su(18));
              fg.addColorStop(0, '#ffffff');
              fg.addColorStop(0.4, '#fb7185');
              fg.addColorStop(1, 'rgba(244,63,94,0)');
              hud.fillStyle = fg;
              hud.beginPath(); hud.arc(fx, fy, su(18), 0, Math.PI * 2); hud.fill();
            }
            hud.restore();
          } else if (kind === 'FUSION') {
            hud.save();
            hud.translate(cx, cy);
            hud.scale(1, 0.56);
            hud.globalCompositeOperation = 'lighter';
            hud.globalAlpha = fadeOut * 0.95;
            for (let arm = 0; arm < 2; arm++) {
              const baseA = arm * Math.PI + this.elapsed * 7.5;
              hud.strokeStyle = arm === 0 ? '#fb923c' : '#38bdf8';
              hud.shadowColor = hud.strokeStyle;
              hud.shadowBlur = su(18);
              hud.lineWidth = su(14 * (1 - p * 0.35));
              hud.lineCap = 'round';
              hud.beginPath();
              for (let s = 0; s <= 18; s++) {
                const st = s / 18;
                const r = lerp(su(175 * (1 - p * 0.55)), su(12), st);
                const a = baseA + st * Math.PI * 1.4;
                const x = Math.cos(a) * r, y = Math.sin(a) * r;
                if (s === 0) hud.moveTo(x, y); else hud.lineTo(x, y);
              }
              hud.stroke();
            }
            hud.restore();
          } else if (kind === 'SYNCHRO') {
            hud.save();
            hud.translate(cx, cy);
            hud.scale(1, 0.55);
            hud.globalCompositeOperation = 'lighter';
            hud.globalAlpha = fadeOut * 0.95;
            for (let rIdx = 0; rIdx < 3; rIdx++) {
              const rp = clamp01((this.elapsed - rIdx * 0.08) / 0.38);
              if (rp <= 0) continue;
              const rad = su(30 + rp * 135);
              hud.strokeStyle = rIdx === 1 ? '#2dd4bf' : '#ffffff';
              hud.shadowColor = '#2dd4bf';
              hud.shadowBlur = su(16);
              hud.lineWidth = su(rIdx === 1 ? 10 : 4);
              if (rIdx === 1) hud.setLineDash([su(16), su(8)]);
              else hud.setLineDash([]);
              hud.beginPath(); hud.arc(0, 0, rad, 0, Math.PI * 2); hud.stroke();
            }
            hud.setLineDash([]);
            hud.restore();
          } else {
            hud.save();
            hud.translate(cx, cy);
            hud.globalCompositeOperation = 'lighter';
            hud.globalAlpha = fadeOut;
            const coreR = su(28 + p * 26);
            const cg = hud.createRadialGradient(0, 0, 1, 0, 0, coreR);
            cg.addColorStop(0, '#ffffff');
            cg.addColorStop(0.45, '#4ade80');
            cg.addColorStop(1, 'rgba(0,0,0,0)');
            hud.fillStyle = cg;
            hud.beginPath(); hud.arc(0, 0, coreR, 0, Math.PI * 2); hud.fill();

            this.xyzStars.forEach((st) => {
              const dist = lerp(su(st.dist0), 0, easeInCubic(p));
              const a = st.ang + p * 4.5;
              const sxPos = Math.cos(a) * dist;
              const syPos = Math.sin(a) * dist * 0.56;
              hud.fillStyle = '#fde047';
              hud.beginPath(); hud.arc(sxPos, syPos, su(st.r), 0, Math.PI * 2); hud.fill();
            });
            hud.restore();
          }
        }

        // The HUD card exits completely. Only the board mesh performs the drop.
        if (this.elapsed >= tCutInStart && this.elapsed < exit) {
          const dtC = this.elapsed - tCutInStart;
          const wipeDur = 0.32;
          const holdDur = tCutInEnd - tCutInStart;
          const fullH = sy(335);
          const fullW = fullH * (813 / 1185);
          const curX = cx;
          let curY = cy;
          let cardW = fullW;
          let cardH = fullH;
          let cardAlpha = 1;

          if (this.elapsed < tCutInEnd) {
            const inP = clamp01(dtC / wipeDur);
            const sc = lerp(0.86, 1.0, easeOutBack(Math.min(1, inP * 1.15)));
            cardW = fullW * sc;
            cardH = fullH * sc;
            cardAlpha = clamp01(inP / 0.14);
          } else {
            const load = clamp01((this.elapsed - tCutInEnd) / (launch - tCutInEnd));
            const pull = load * load * (3 - 2 * load);
            const fly = clamp01((this.elapsed - launch) / (exit - launch));
            const travel = fly * fly;
            const sc = 1 - 0.045 * pull + 0.08 * travel;
            cardW = fullW * sc;
            cardH = fullH * sc;
            curY = lerp(cy + h * 0.062 * pull, -fullH * 0.65, travel);
          }

          // 3-pass silky Gaussian rectangular card-hugging aura
          if (cardAlpha > 0.02) {
            const auraFade = this.elapsed < tCutInStart + 0.12
              ? clamp01(dtC / 0.12)
              : clamp01((exit - this.elapsed) / (exit - launch));
            const pulse = 1 + Math.sin(this.elapsed * 8.5) * 0.045;
            const rx = -cardW * 0.5;
            const ry = -cardH * 0.5;
            const rr = Math.max(4, cardW * 0.03);

            hud.save();
            hud.translate(curX, curY);
            hud.globalCompositeOperation = 'lighter';

            hud.globalAlpha = auraFade * 0.34;
            hud.shadowColor = `rgba(${aura.rgb}, 0.95)`;
            hud.shadowBlur = su(74) * pulse;
            hud.fillStyle = `rgba(${aura.rgb}, 0.85)`;
            hud.beginPath(); hud.roundRect(rx, ry, cardW, cardH, rr); hud.fill();

            hud.globalAlpha = auraFade * 0.48;
            hud.shadowColor = aura.hot;
            hud.shadowBlur = su(42) * pulse;
            hud.fillStyle = aura.hot;
            hud.beginPath(); hud.roundRect(rx, ry, cardW, cardH, rr); hud.fill();

            hud.globalAlpha = auraFade * 0.72;
            hud.shadowColor = aura.rim;
            hud.shadowBlur = su(16) * pulse;
            hud.strokeStyle = aura.rim;
            hud.lineWidth = su(2.4);
            hud.beginPath(); hud.roundRect(rx, ry, cardW, cardH, rr); hud.stroke();
            hud.restore();
          }

          if (cardAlpha > 0.01) {
            const x0 = curX - cardW * 0.5;
            const y0 = curY - cardH * 0.5;
            const radius = Math.max(3, cardW * 0.025);

            hud.save();
            hud.globalAlpha = cardAlpha;
            hud.beginPath();
            hud.roundRect(x0, y0, cardW, cardH, radius);
            hud.clip();

            if (dtC < wipeDur) {
              const wipeP = easeOutCubic(clamp01(dtC / wipeDur));
              const angle = -0.38;
              const sweepDist = lerp(-cardH * 0.78, cardH * 0.78, wipeP);

              // Unrevealed opaque dark silhouette + subtle static dust points
              hud.fillStyle = 'rgba(8, 10, 16, 0.99)';
              hud.fillRect(x0, y0, cardW, cardH);
              for (let di = 0; di < 24; di++) {
                const du = ((Math.sin(di * 12.9898) * 43758.5453) % 1 + 1) % 1;
                const dv = ((Math.sin(di * 78.233) * 19341.123) % 1 + 1) % 1;
                hud.fillStyle = `rgba(${aura.rgb}, ${0.35 + (di % 5) * 0.09})`;
                hud.beginPath();
                hud.arc(x0 + du * cardW, y0 + dv * cardH, su(1.1 + (di % 3) * 0.55), 0, Math.PI * 2);
                hud.fill();
              }

              // Clipped full 813x1185 card above the diagonal seam
              if (this._artImg) {
                hud.save();
                hud.translate(curX, curY);
                hud.rotate(angle);
                hud.beginPath();
                hud.rect(-cardW * 1.4, -cardH * 1.4, cardW * 2.8, cardH * 1.4 + sweepDist);
                hud.clip();
                hud.rotate(-angle);
                hud.translate(-curX, -curY);
                hud.drawImage(this._artImg, x0, y0, cardW, cardH);
                hud.restore();
              }

              // White-hot diagonal laser reveal seam
              hud.save();
              hud.translate(curX, curY);
              hud.rotate(angle);
              hud.globalCompositeOperation = 'lighter';
              const beamGrad = hud.createLinearGradient(0, sweepDist - su(22), 0, sweepDist + su(16));
              beamGrad.addColorStop(0, `rgba(${aura.rgb}, 0)`);
              beamGrad.addColorStop(0.45, `rgba(${aura.rgb}, 0.75)`);
              beamGrad.addColorStop(0.62, 'rgba(255, 255, 255, 0.98)');
              beamGrad.addColorStop(0.75, `rgba(${aura.rgb}, 0.65)`);
              beamGrad.addColorStop(1, `rgba(${aura.rgb}, 0)`);
              hud.fillStyle = beamGrad;
              hud.fillRect(-cardW * 1.2, sweepDist - su(22), cardW * 2.4, su(38));

              hud.strokeStyle = '#ffffff';
              hud.shadowColor = aura.hot;
              hud.shadowBlur = su(14);
              hud.lineWidth = su(2.5);
              hud.beginPath();
              hud.moveTo(-cardW * 1.2, sweepDist);
              hud.lineTo(cardW * 1.2, sweepDist);
              hud.stroke();
              hud.restore();
            } else {
              if (this._artImg) {
                hud.drawImage(this._artImg, x0, y0, cardW, cardH);
              } else {
                hud.fillStyle = 'rgba(10, 18, 36, 0.96)';
                hud.fillRect(x0, y0, cardW, cardH);
              }

              if (this.elapsed < tCutInEnd) {
                const gP = clamp01((dtC - wipeDur) / Math.max(0.05, holdDur - wipeDur));
                const gx = lerp(-cardW * 0.9, cardW * 1.5, easeOutCubic(gP));
                hud.save();
                hud.translate(curX, curY);
                hud.rotate(-0.45);
                hud.globalCompositeOperation = 'lighter';
                const gloss = hud.createLinearGradient(gx - su(36), 0, gx + su(36), 0);
                gloss.addColorStop(0, 'rgba(255,255,255,0)');
                gloss.addColorStop(0.5, 'rgba(255,255,255,0.34)');
                gloss.addColorStop(1, 'rgba(255,255,255,0)');
                hud.fillStyle = gloss;
                hud.fillRect(gx - su(36), -cardH, su(72), cardH * 2);
                hud.restore();
              }
            }
            hud.restore();
          }

        }
        if (this.elapsed >= tZoneLand) {
          const rT = clamp01((this.elapsed - tZoneLand) / 0.36);
          hud.save();
          hud.translate(zx, zy);
          hud.scale(1, 0.46);
          hud.globalCompositeOperation = 'lighter';
          hud.globalAlpha = (1 - rT) * 0.92;
          hud.strokeStyle = aura.rim;
          hud.shadowColor = aura.hot;
          hud.shadowBlur = su(12);
          hud.lineWidth = su(2.5);
          hud.beginPath(); hud.arc(0, 0, su(26 + rT * 58), 0, Math.PI * 2); hud.stroke();
          hud.restore();
        }
      } else if (isQuick) {
        const zx = (this.opts.zoneX !== undefined ? this.opts.zoneX : 0.374) * w;
        const zy = (this.opts.zoneY !== undefined ? this.opts.zoneY : 0.586) * h;
        const tDrop = 0.14;
        // The 3D mesh already represents the card on quick summons.
        if (this.elapsed >= tDrop) {
          const dT = clamp01((this.elapsed - tDrop) / 0.45);
          const easeD = easeOutCubic(dT);
          hud.save();
          hud.translate(zx, zy + sy(4));
          for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2 + 0.25;
            const dist = su(16 + easeD * 34);
            const px = Math.cos(a) * dist, py = Math.sin(a) * dist * 0.44;
            const rad = su((7 + (i % 3) * 3) * (0.65 + easeD * 0.75));
            const g = hud.createRadialGradient(px, py, 0, px, py, rad);
            g.addColorStop(0, `rgba(232, 216, 185, ${(1 - dT) * 0.34})`);
            g.addColorStop(1, 'rgba(232, 216, 185, 0)');
            hud.fillStyle = g;
            hud.beginPath(); hud.arc(px, py, rad, 0, Math.PI * 2); hud.fill();
          }
          hud.restore();
        }
      } else if (this.elapsed >= tTension && this.elapsed < tDrop) {
        const p = clamp01((this.elapsed - tTension) / (tDrop - tTension));
        const pull = easeInCubic(p);
        hud.save();
        hud.translate(cx, cy);
        hud.globalCompositeOperation = 'lighter';
        hud.globalAlpha = p * 0.55;
        hud.strokeStyle = spec.slashColor;
        this.speedLines.forEach((ln) => {
          const rOut = su(lerp(360, 42, pull)), rIn = su(lerp(240, 12, pull));
          hud.lineWidth = su(ln.w * (0.6 + p * 0.8));
          hud.beginPath();
          hud.moveTo(Math.cos(ln.ang) * rOut, Math.sin(ln.ang) * rOut * 0.65);
          hud.lineTo(Math.cos(ln.ang) * rIn, Math.sin(ln.ang) * rIn * 0.65);
          hud.stroke();
        });
        hud.globalCompositeOperation = 'source-over';
        const s = lerp(2.15, 1.55, pull);
        hud.scale(s, s);
        hud.globalAlpha = p * 0.28;
        hud.drawImage(this.jpBuf, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
        hud.restore();
      } else if (this.elapsed >= tDrop) {
        const dtO = this.elapsed - tDrop;
        const outP = isStart && dtO > 0.96 ? clamp01((dtO - 0.96) / 0.36) : 0.0;
        const jpInP = easeOutBack(clamp01(dtO / 0.22));
        const jpScale = lerp(1.75, 1.0, jpInP) * (outP > 0 ? lerp(1.0, 1.16, outP) : 1.0);
        const jpAlpha = (outP > 0 ? clamp01(1 - outP * 1.35) : clamp01(dtO / 0.08)) * 0.99;

        if (jpAlpha > 0.01) {
          hud.save();
          hud.translate(cx - this.smoothMouseX * su(7), cy - this.smoothMouseY * sy(4));
          hud.scale(jpScale, jpScale);
          hud.globalAlpha = jpAlpha;
          hud.shadowColor = 'rgba(0,0,0,0.9)';
          hud.shadowBlur = su(16);
          hud.drawImage(this.jpBuf, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
          hud.restore();
        }

        const dtEn = dtO - 0.14;
        if (dtEn >= 0) {
          if (dtEn < 0.6) {
            const sp = dtEn / 0.6;
            hud.save();
            hud.translate(cx, cy);
            hud.globalCompositeOperation = 'lighter';
            this.pyro.forEach((pk) => {
              const t = clamp01((dtEn - pk.delay) / 0.55);
              if (t <= 0 || t >= 1) return;
              const dist = easeOutExpo(t) * su(pk.spd * 0.54);
              hud.globalAlpha = (1 - t) * 0.95;
              hud.strokeStyle = pk.col;
              hud.lineWidth = su(pk.thick);
              hud.beginPath();
              hud.moveTo(Math.cos(pk.ang) * Math.max(0, dist - su(pk.len)), Math.sin(pk.ang) * Math.max(0, dist - su(pk.len)) * 0.72);
              hud.lineTo(Math.cos(pk.ang) * dist, Math.sin(pk.ang) * dist * 0.72);
              hud.stroke();
            });
            hud.restore();
          }

          const enInP = easeOutExpo(clamp01(dtEn / 0.2));
          const enScale = lerp(1.85, 1.0, enInP) * (outP > 0 ? lerp(1.0, 1.2, outP) : 1.0);
          const enAlpha = outP > 0 ? clamp01(1 - outP * 1.45) : clamp01(dtEn / 0.08);
          if (enAlpha > 0.01) {
            hud.save();
            hud.translate(cx + this.smoothMouseX * su(7), cy + this.smoothMouseY * sy(4));
            hud.scale(enScale, enScale);
            hud.globalAlpha = enAlpha;
            hud.shadowColor = 'rgba(0,0,0,0.94)';
            hud.shadowBlur = su(12);
            hud.drawImage(this.enBuf, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
            hud.restore();
          }

          if (!isStart) {
            if (this.mode === 'ATEM_FALL' && spec.kicker) {
              const kickP = easeOutCubic(clamp01((dtO - 0.22) / 0.28));
              if (kickP > 0) {
                hud.save();
                hud.globalAlpha = kickP * 0.98;
                hud.font = `900 italic ${su(24)}px Impact, "Arial Black", "Segoe UI Black", sans-serif`;
                hud.textAlign = 'center';
                hud.textBaseline = 'middle';
                hud.letterSpacing = `${su(1.4)}px`;
                hud.lineWidth = su(5.5);
                hud.strokeStyle = '#06080f';
                hud.strokeText(spec.kicker, cx, cy - su(92));
                const kGrad = hud.createLinearGradient(0, cy - su(106), 0, cy - su(78));
                kGrad.addColorStop(0.0, '#fef9c3');
                kGrad.addColorStop(0.55, '#fbbf24');
                kGrad.addColorStop(1.0, '#ef4444');
                hud.fillStyle = kGrad;
                hud.fillText(spec.kicker, cx, cy - su(92));
                hud.restore();
              }
            }
            const sub = this.opts.subtitle || spec.subtitle;
            const subP = easeOutCubic(clamp01((dtO - 0.34) / 0.3));
            if (subP > 0) {
              hud.save();
              hud.globalAlpha = subP * 0.96;
              hud.font = `900 ${su(13)}px "Arial Black", Impact, system-ui, sans-serif`;
              hud.textAlign = 'center';
              hud.textBaseline = 'middle';
              hud.letterSpacing = `${su(1.2)}px`;
              hud.lineWidth = su(3.8);
              hud.strokeStyle = '#06080f';
              hud.strokeText(sub, cx, cy + su(96));
              hud.fillStyle = '#f5ebe0';
              hud.fillText(sub, cx, cy + su(96));
              hud.restore();
            }

            if (this.opts.totalDp !== undefined || this.opts.walletDp !== undefined) {
              const footP = easeOutCubic(clamp01((dtO - 0.44) / 0.4));
              const countP = easeOutCubic(clamp01((dtO - 0.48) / 0.62));
              const parts = [];
              if (this.opts.totalDp !== undefined) parts.push(`+${Math.round(this.opts.totalDp * countP).toLocaleString()} DP`);
              if (this.opts.walletDp !== undefined) parts.push(`WALLET ${Math.round(this.opts.walletDp).toLocaleString()} DP`);
              if (footP > 0 && parts.length) {
                hud.save();
                hud.globalAlpha = footP * 0.92;
                hud.font = `700 ${su(11)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
                hud.textAlign = 'center';
                hud.textBaseline = 'middle';
                hud.fillStyle = '#f5ebe0';
                hud.shadowColor = 'rgba(0,0,0,0.95)';
                hud.shadowBlur = 8;
                hud.fillText(parts.join('  ·  '), w * 0.5, h * 0.87);
                hud.restore();
              }
            }
          }
        }
      }

      hud.restore();
    }
  }

  return YugiohDuelFX;
}));
