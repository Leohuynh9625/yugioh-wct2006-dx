/**
 * True WebGL Three.js 3D Duel Arena for Yu-Gi-Oh! Ultimate Masters: WCT 2006 HD.
 * Renders the ancient stone playmat table, flickering corner braziers, glowing
 * Master Duel zone frames, physical 3D cards with official 813x1185 textures,
 * 3D deck stacks, summon light pillars, attack lunges, and raycast picking.
 */

import * as THREE from "../vendor/three.module.min.js";
import { FieldArt, fieldArtIds } from "./field_art.js";
import { cardArtUrl } from "./token_art.js";

const ZONE_W = 1.66;
const ZONE_H = 2.12;
const CARD_W = 1.40;
const CARD_H = 1.92;
const CARD_THICK = 0.036;

const FIELD_TINT_COLORS = {
  Umi: 0x0ea5e9,
  "A Legendary Ocean": 0x06b6d4,
  Yami: 0x9333ea,
  "Mystic Plasma Zone": 0x7e22ce,
  Mountain: 0xf59e0b,
  "Molten Destruction": 0xef4444,
  Sogen: 0x22c55e,
  "Gaia Power": 0xd97706,
  "Luminous Spark": 0xfef08a,
  Skyscraper: 0x38bdf8,
};

export function computeZoneCoords() {
  const coords = [];
  const xs = [-4.2, -2.1, 0, 2.1, 4.2];
  for (let i = 0; i < 5; i++) {
    coords.push({ side: 0, row: "monsters", zone: i, x: xs[i], z: 2.16 });
    coords.push({ side: 0, row: "backrow", zone: i, x: xs[i], z: 4.46, isPendZone: i === 0 || i === 4 });
    coords.push({ side: 1, row: "monsters", zone: i, x: -xs[i], z: -2.16 });
    coords.push({ side: 1, row: "backrow", zone: i, x: -xs[i], z: -4.46, isPendZone: i === 0 || i === 4 });
  }
  // Extra Monster Zones (EMZ Left: Player 0 seq 5 / Opp seq 6; EMZ Right: Player 0 seq 6 / Opp seq 5)
  coords.push({ side: 0, row: "monsters", zone: 5, x: -2.1, z: 0, isEmz: true, aliasKey: "1-monsters-6" });
  coords.push({ side: 0, row: "monsters", zone: 6, x: 2.1, z: 0, isEmz: true, aliasKey: "1-monsters-5" });

  // Utility zones
  coords.push({ side: 0, row: "field", zone: "FIELD", x: -6.45, z: 2.16 });
  coords.push({ side: 0, row: "extra", zone: "EXTRA", x: -6.45, z: 4.46 });
  coords.push({ side: 0, row: "gy", zone: "GY", x: 6.45, z: 2.16 });
  coords.push({ side: 0, row: "ban", zone: "BAN", x: 6.45, z: 0.52, small: true });
  coords.push({ side: 0, row: "deck", zone: "DECK", x: 6.45, z: 4.46 });

  coords.push({ side: 1, row: "field", zone: "FIELD", x: 6.45, z: -2.16 });
  coords.push({ side: 1, row: "extra", zone: "EXTRA", x: 6.45, z: -4.46 });
  coords.push({ side: 1, row: "gy", zone: "GY", x: -6.45, z: -2.16 });
  coords.push({ side: 1, row: "ban", zone: "BAN", x: -6.45, z: -0.52, small: true });
  coords.push({ side: 1, row: "deck", zone: "DECK", x: -6.45, z: -4.46 });
  return coords;
}

export class ThreeArena {
  constructor(container, callbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;
    this.disposed = false;
    this.ruleset = ["MR1", "MR2", "MR5"].includes(callbacks.ruleset) ? callbacks.ruleset : "MR5";
    this._defaultRimColor = 0x38bdf8;
    this._torchBase = 2.0;

    this.width = container.clientWidth || window.innerWidth;
    this.height = container.clientHeight || window.innerHeight;

    this.scene = new THREE.Scene();
    this.scene.background = null;

    this.camera = new THREE.PerspectiveCamera(40, this.width / this.height, 0.1, 100);
    this.baseCamPos = new THREE.Vector3(-0.35, 19.0, 15.8);
    this.camera.position.copy(this.baseCamPos);
    this.camera.lookAt(-0.35, 0, 0.35);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setSize(this.width, this.height);
    this.renderer.setPixelRatio(this._effectivePixelRatio());
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    this.maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.texLoader = new THREE.TextureLoader();
    this.texCache = new Map();
    this.cardBackTex = this._loadTexture("/assets/card_back.png");

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2(99, 99);
    this.pointerTarget = { x: 0, y: 0 };
    this.shakeAmount = 0;

    this.zoneMap = new Map(); // key -> { info, group, borderMat, fillMat, hitMesh }
    this.pickables = [];
    this.cardMeshes = new Map(); // key -> { mesh, targetPos, targetRotY, targetRotZ, lunge }
    this.deckShuffles = new Map();
    this.deckMeshes = new Map(); // `${side}-${row}` -> mesh
    this.fxObjects = [];
    this.pendingSpawnOrigin = null;
    this.pendingSummonKinds = new Map();
    this.pendingControlSlides = new Map();
    this.recentFlipUntil = new Map();
    this.recentDestroyUntil = new Map();
    this.pendingDeckSpawns = new Set();
    this.pendingBossSlams = new Map();
    this.equipTetherGroup = new THREE.Group();
    this.scene.add(this.equipTetherGroup);
    this.attackArcGroup = new THREE.Group();
    this.scene.add(this.attackArcGroup);
    this._activeAttack = null;
    this._equipLinks = [];
    this._lastHighlights = {};
    this.hoveredKey = null;

    this._buildLights();
    this._buildTable();
    this.fieldArt = new FieldArt(this.scene, url => this._loadTexture(url));
    this._buildZones();
    this._bindEvents();

    this.lastTime = performance.now();
    this._animate();
  }

  _loadTexture(url) {
    if (this.texCache.has(url)) return this.texCache.get(url);
    const tex = this.texLoader.load(
      url,
      (loaded) => {
        loaded.colorSpace = THREE.SRGBColorSpace;
        loaded.anisotropy = this.maxAniso;
        loaded.needsUpdate = true;
      },
      undefined,
      () => {
        // Keep cardBackTex as safe fallback if image fails
      }
    );
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAniso;
    this.texCache.set(url, tex);
    return tex;
  }

  _buildLights() {
    const hemi = new THREE.HemisphereLight(0x8ecae6, 0x0b1020, 1.05);
    this.scene.add(hemi);

    const dir = new THREE.DirectionalLight(0xe0f2fe, 1.35);
    dir.position.set(2.5, 16, 6);
    dir.castShadow = true;
    dir.shadow.mapSize.set(2048, 2048);
    dir.shadow.camera.left = -11;
    dir.shadow.camera.right = 11;
    dir.shadow.camera.top = 8;
    dir.shadow.camera.bottom = -8;
    this.scene.add(dir);

    this.rimLight = new THREE.DirectionalLight(0x38bdf8, 0.55);
    this.rimLight.position.set(0, 6, -12);
    this.scene.add(this.rimLight);

    // 4 Corner flickering torch lights
    this.torches = [];
    const corners = [
      [-8.2, 1.3, -4.9],
      [8.2, 1.3, -4.9],
      [-8.2, 1.3, 4.9],
      [8.2, 1.3, 4.9],
    ];
    for (const [x, y, z] of corners) {
      const pl = new THREE.PointLight(0xff9e2c, 2.2, 9, 1.6);
      pl.position.set(x, y, z);
      this.scene.add(pl);
      this.torches.push(pl);
    }
  }

  _buildTable() {
    const playmatTex = this._loadTexture("/assets/playmat_arena.png");
    const topMat = new THREE.MeshStandardMaterial({
      map: playmatTex,
      roughness: 0.65,
      metalness: 0.14,
    });
    const sideMat = new THREE.MeshStandardMaterial({
      color: 0x111728,
      roughness: 0.5,
      metalness: 0.5,
    });
    const tableGeo = new THREE.BoxGeometry(17.8, 0.5, 11.8);
    const table = new THREE.Mesh(tableGeo, [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]);
    table.position.set(0, -0.25, 0);
    table.receiveShadow = true;
    this.scene.add(table);

    // Brushed gold outer rim trim
    const rimGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(17.84, 0.52, 11.84));
    const rimMat = new THREE.LineBasicMaterial({ color: 0xd4af37, transparent: true, opacity: 0.55 });
    const rim = new THREE.LineSegments(rimGeo, rimMat);
    rim.position.set(0, -0.25, 0);
    this.scene.add(rim);
  }

  _buildZones() {
    const coords = computeZoneCoords();
    for (const info of coords) {
      const key = `${info.side}-${info.row}-${info.zone}`;
      const w = info.small ? 1.24 : ZONE_W;
      const h = info.small ? 1.02 : ZONE_H;
      const factionColor = info.side === 0 ? 0x00d8ff : 0xff3864;
      const baseColor = info.isEmz ? 0x38bdf8 : (info.row === "ban" ? 0xa855f7 : (info.isPendZone ? 0x10b981 : factionColor));

      const group = new THREE.Group();
      group.position.set(info.x, 0.008, info.z);

      const planeGeo = new THREE.PlaneGeometry(w, h);
      const fillMat = new THREE.MeshBasicMaterial({
        color: baseColor,
        transparent: true,
        opacity: info.isEmz ? 0.11 : 0.06,
        depthWrite: false,
      });
      const hitMesh = new THREE.Mesh(planeGeo, fillMat);
      hitMesh.rotation.x = -Math.PI / 2;
      hitMesh.userData.zoneKey = key;
      hitMesh.userData.zoneInfo = info;
      group.add(hitMesh);

      const borderGeo = new THREE.EdgesGeometry(new THREE.PlaneGeometry(w, h));
      const borderMat = new THREE.LineBasicMaterial({
        color: baseColor,
        transparent: true,
        opacity: info.isEmz ? 0.92 : 0.72,
      });
      const border = new THREE.LineSegments(borderGeo, borderMat);
      border.rotation.x = -Math.PI / 2;
      border.position.y = 0.004;
      group.add(border);

      if (info.isEmz) {
        const innerGeo = new THREE.EdgesGeometry(new THREE.PlaneGeometry(w * 0.84, h * 0.84));
        const innerMat = new THREE.LineBasicMaterial({ color: 0xf5c451, transparent: true, opacity: 0.75 });
        const inner = new THREE.LineSegments(innerGeo, innerMat);
        inner.rotation.x = -Math.PI / 2;
        inner.position.y = 0.005;
        group.add(inner);
      }

      this.scene.add(group);
      const zObj = { key, info, group, borderMat, fillMat, hitMesh, baseColor, factionColor, hiddenByRuleset: false };
      this.zoneMap.set(key, zObj);
      if (info.aliasKey) {
        this.zoneMap.set(info.aliasKey, zObj);
      }
      this.pickables.push(hitMesh);
    }
    this.setRuleset(this.ruleset);
  }

  setRuleset(nextRuleset = "MR5") {
    this.ruleset = ["MR1", "MR2", "MR5"].includes(nextRuleset) ? nextRuleset : "MR5";
    const showEmz = this.ruleset === "MR5";
    const showPendTint = this.ruleset === "MR5";
    this._defaultRimColor = this.ruleset === "MR1" ? 0xf59e0b : (this.ruleset === "MR2" ? 0x818cf8 : 0x38bdf8);
    this._torchBase = this.ruleset === "MR1" ? 2.35 : 2.0;
    if (this.rimLight) this.rimLight.color.setHex(this._defaultRimColor);

    this.pickables = [];
    for (const zObj of new Set(this.zoneMap.values())) {
      if (zObj.info.isEmz) {
        zObj.hiddenByRuleset = !showEmz;
        zObj.group.visible = showEmz;
      } else {
        zObj.hiddenByRuleset = false;
        zObj.group.visible = true;
      }
      if (zObj.info.isPendZone) {
        zObj.baseColor = showPendTint ? 0x10b981 : zObj.factionColor;
      }
      if (!zObj.hiddenByRuleset) {
        this.pickables.push(zObj.hitMesh);
      }
    }
    if (this.hoveredKey && this.zoneMap.get(this.hoveredKey)?.hiddenByRuleset) {
      this.hoveredKey = null;
    }
    this._refreshZoneAndTetherHighlights();
  }

  _effectivePixelRatio() {
    const uiScale = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ui-scale")) || 1;
    return Math.min(2.5, (window.devicePixelRatio || 1) * uiScale);
  }

  _bindEvents() {
    this._onResize = () => {
      if (this.disposed) return;
      this.width = this.container.clientWidth || window.innerWidth;
      this.height = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = this.width / this.height;
      this.camera.updateProjectionMatrix();
      this.renderer.setPixelRatio(this._effectivePixelRatio());
      this.renderer.setSize(this.width, this.height);
    };

    this._onMove = (ev) => {
      if (this.disposed) return;
      const r = this.renderer.domElement.getBoundingClientRect();
      this.pointer.x = ((ev.clientX - r.left) / r.width) * 2 - 1;
      this.pointer.y = -((ev.clientY - r.top) / r.height) * 2 + 1;
      this.pointerTarget.x = this.pointer.x;
      this.pointerTarget.y = this.pointer.y;

      this.raycaster.setFromCamera(this.pointer, this.camera);
      const targets = [
        ...Array.from(this.cardMeshes.values(), (e) => e.mesh),
        ...Array.from(this.deckMeshes.values()),
        ...this.pickables,
      ];
      const hits = this.raycaster.intersectObjects(targets, false);
      const hitInfo = hits[0]?.object?.userData?.zoneInfo || null;
      const hitKey = hits[0]?.object?.userData?.zoneKey || null;
      if (hitKey !== this.hoveredKey) {
        this.hoveredKey = hitKey;
        this._refreshZoneAndTetherHighlights();
        if (this.callbacks.onHoverZone) {
          this.callbacks.onHoverZone(hitKey ? (hitInfo || this.zoneMap.get(hitKey)?.info || null) : null);
        }
      }
      const isPrivateOppPile = Boolean(hitInfo && hitInfo.side === 1 && (hitInfo.row === "deck" || hitInfo.row === "extra"));
      this.renderer.domElement.style.cursor = (hitKey && !isPrivateOppPile) ? "pointer" : "default";
    };

    this._onLeave = () => {
      if (this.disposed) return;
      if (this.hoveredKey !== null) {
        this.hoveredKey = null;
        this._refreshZoneAndTetherHighlights();
      }
      this.callbacks.onHoverZone?.(null);
      this.renderer.domElement.style.cursor = "default";
    };

    this._onDown = (ev) => {
      if (this.disposed || ev.button !== 0) return;
      const info = this.pickZoneAtClient(ev.clientX, ev.clientY);
      if (info && this.callbacks.onZoneMouseDown) {
        this.callbacks.onZoneMouseDown(info, ev);
      }
    };

    this._onClick = (ev) => {
      if (this.disposed) return;
      const info = this.pickZoneAtClient(ev.clientX, ev.clientY);
      if (this.callbacks.onZoneClick) {
        this.callbacks.onZoneClick(info, ev);
      }
    };

    window.addEventListener("resize", this._onResize);
    this.renderer.domElement.addEventListener("mousemove", this._onMove);
    this.renderer.domElement.addEventListener("mouseleave", this._onLeave);
    this.renderer.domElement.addEventListener("mousedown", this._onDown);
    this.renderer.domElement.addEventListener("click", this._onClick);
  }

  pickZoneAtClient(clientX, clientY) {
    const r = this.renderer.domElement.getBoundingClientRect();
    if (clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) return null;
    const pt = new THREE.Vector2(
      ((clientX - r.left) / r.width) * 2 - 1,
      -((clientY - r.top) / r.height) * 2 + 1
    );
    this.raycaster.setFromCamera(pt, this.camera);
    const targets = [
      ...Array.from(this.cardMeshes.values(), (e) => e.mesh),
      ...Array.from(this.deckMeshes.values()),
      ...this.pickables,
    ];
    const hits = this.raycaster.intersectObjects(targets, false);
    return hits[0]?.object?.userData?.zoneInfo || null;
  }

  isZoneMeshVisible(side, row, zone) {
    const entry = this.cardMeshes.get(`${side}-${row}-${zone}`);
    return !entry || entry.mesh.visible;
  }

  getZoneScreenCenter(side, row, zone) {
    const key = `${side}-${row}-${zone}`;
    const zObj = this.zoneMap.get(key);
    if (!zObj) return null;
    const v = zObj.group.position.clone();
    v.y += 0.2;
    v.project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return {
      x: r.left + (v.x * 0.5 + 0.5) * r.width,
      y: r.top + (-v.y * 0.5 + 0.5) * r.height,
    };
  }

  getZoneLocalCenter(side, row, zone) {
    const key = `${side}-${row}-${zone}`;
    const zObj = this.zoneMap.get(key);
    if (!zObj) return null;
    const v = zObj.group.position.clone();
    v.y += 0.2;
    v.project(this.camera);
    const w = this.container.clientWidth || this.width || 1;
    const h = this.container.clientHeight || this.height || 1;
    return {
      x: (v.x * 0.5 + 0.5) * w,
      y: (-v.y * 0.5 + 0.5) * h,
    };
  }

  getTableFarEdgeLocal() {
    const w = this.container.clientWidth || this.width || 1;
    const h = this.container.clientHeight || this.height || 1;
    const cam = this.camera.clone();
    cam.position.copy(this.baseCamPos);
    cam.lookAt(-0.35, 0, 0.45);
    cam.updateMatrixWorld(true);
    const center = new THREE.Vector3(0, 0, -5.9).project(cam);
    const left = new THREE.Vector3(-8.9, 0, -5.9).project(cam);
    const right = new THREE.Vector3(8.9, 0, -5.9).project(cam);
    return {
      x: (center.x * 0.5 + 0.5) * w,
      y: (-center.y * 0.5 + 0.5) * h,
      leftX: (left.x * 0.5 + 0.5) * w,
      rightX: (right.x * 0.5 + 0.5) * w,
      spanW: ((right.x - left.x) * 0.5) * w,
      viewportW: w,
      viewportH: h,
    };
  }

  shake(amount = 0.25) {
    this.shakeAmount = Math.max(this.shakeAmount, amount);
  }

  screenToBoardWorld(clientX, clientY, planeY = 1.35) {
    const r = this.renderer.domElement.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const ndc = new THREE.Vector2(
      ((clientX - r.left) / r.width) * 2 - 1,
      -((clientY - r.top) / r.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -planeY);
    const out = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(plane, out) ? out : null;
  }

  setPendingSpawnOrigin(worldVec) {
    this.pendingSpawnOrigin = worldVec ? worldVec.clone() : null;
  }

  triggerDrawSlide(side, count = 1) {
    const zObj = this.zoneMap.get(`${side}-deck-DECK`);
    if (!zObj) return;
    const n = Math.min(3, Math.max(1, count));
    const startBase = zObj.group.position.clone().add(new THREE.Vector3(0, 0.28, 0));
    const endTarget = new THREE.Vector3(0, 1.45, side === 0 ? 7.2 : -6.9);

    for (let i = 0; i < n; i++) {
      const geo = new THREE.BoxGeometry(CARD_W * 0.92, 0.025, CARD_H * 0.92);
      const backMat = new THREE.MeshStandardMaterial({ map: this.cardBackTex, roughness: 0.4 });
      const edgeMat = new THREE.MeshStandardMaterial({ color: 0x3b2a14, roughness: 0.6 });
      const mesh = new THREE.Mesh(geo, [edgeMat, edgeMat, backMat, backMat, edgeMat, edgeMat]);
      mesh.position.copy(startBase);
      mesh.rotation.y = side === 0 ? 0 : Math.PI;
      this.scene.add(mesh);
      this.fxObjects.push({
        mesh,
        type: "drawSlide",
        life: 0.36 + i * 0.09,
        maxLife: 0.36,
        delay: i * 0.09,
        startPos: startBase.clone(),
        endPos: endTarget.clone().add(new THREE.Vector3((i - (n - 1) / 2) * 0.9, 0, 0)),
        side,
      });
    }
  }

  triggerTributeStream(side, fromZones = [], toZone = 0, colorHex = 0xf5c451) {
    const dst = this.zoneMap.get(`${side}-monsters-${toZone}`)?.group.position;
    if (!dst || !fromZones.length) return;
    for (const fz of fromZones) {
      const src = this.zoneMap.get(`${side}-monsters-${fz}`)?.group.position;
      if (!src) continue;

      const beamGeo = new THREE.CylinderGeometry(0.16, 0.36, 4.4, 16, 1, true);
      const beamMat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.42, side: THREE.DoubleSide });
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.set(src.x, 2.2, src.z);
      this.scene.add(beam);
      this.fxObjects.push({ mesh: beam, type: "pillar", life: 0.48, maxLife: 0.48 });

      const ringGeo = new THREE.RingGeometry(0.25, 0.48, 28);
      const ringMat = new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide, transparent: true, opacity: 0.95 });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(src.x, 0.05, src.z);
      this.scene.add(ring);
      this.fxObjects.push({ mesh: ring, type: "ring", life: 0.42, maxLife: 0.42, maxScale: 3.0 });

      const orbGeo = new THREE.SphereGeometry(0.24, 16, 16);
      const orbMat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.95 });
      const orb = new THREE.Mesh(orbGeo, orbMat);
      orb.position.set(src.x, 0.25, src.z);
      this.scene.add(orb);
      this.fxObjects.push({
        mesh: orb,
        type: "soulArc",
        life: 0.42,
        maxLife: 0.42,
        startPos: new THREE.Vector3(src.x, 0.25, src.z),
        endPos: new THREE.Vector3(dst.x, 1.55, dst.z),
        arcHeight: 2.0,
      });
    }
  }

  // The slot owns the only card mesh. Events can arrive before the next
  // board snapshot, so let _syncSlot adopt a provisional mesh by its art.
  _startCardLift(side, row, zone, card, { reveal, fromSet, durationMs }) {
    const key = `${side}-${row}-${zone}`;
    let entry = this.cardMeshes.get(key);
    const art = card.artId ?? card.id ?? 0;
    if (!entry || (entry.artId && entry.artId !== art)) {
      this.syncSingleSlot(side, row, zone, {
        uid: `tmp_lift_${key}`, card, faceDown: false, pos: "ATK",
      });
      entry = this.cardMeshes.get(key);
      if (!entry) return;
      entry.mesh.position.copy(entry.targetPos);
      entry.mesh.rotation.y = entry.targetRotY;
    }
    const mat = entry.mesh.userData.frontMat;
    if (art && !entry.artId) mat.map = this._loadTexture(cardArtUrl(art));
    const flip = fromSet || entry.wasFaceDown;
    if (!reveal) {
      entry.artId = art;
      entry.wasFaceDown = false;
      entry.targetRotZ = 0;
    }
    entry.lift = {
      reveal, flip, start: performance.now(),
      duration: Math.max(1, Math.min(durationMs, reveal ? 680 : 820)),
      origin: entry.mesh.position.clone(),
    };
  }

  _animateCardLift(entry, now) {
    const { reveal, flip, start, duration, origin } = entry.lift;
    const t = Math.min(1, Math.max(0, (now - start) / duration));
    const smooth = x => x * x * (3 - 2 * x);
    const rise = smooth(Math.min(1, t / 0.32));
    const settle = smooth(Math.max(0, (t - 0.66) / 0.34));
    const height = rise - settle;
    const m = entry.mesh;
    m.position.lerpVectors(origin, entry.targetPos, rise);
    m.position.y += height * (reveal ? 1.35 : 1.25);
    m.rotation.x = (reveal ? -0.35 : 1.05) * height;
    m.rotation.y = entry.targetRotY;
    m.rotation.z = (flip ? Math.PI * (1 - rise) : 0) + entry.targetRotZ * settle;
    m.scale.setScalar(entry.baseScale * (1 + height * 0.2));
    if (t === 1) {
      if (!entry.artId) m.userData.frontMat.map = this.cardBackTex;
      entry.lift = null;
    }
  }

  triggerSpellTrapStandup(side, zone, card, fromSet = false, durationMs = 820) {
    const row = zone === "FIELD" ? "field" : "backrow";
    const zObj = this.zoneMap.get(`${side}-${row}-${zone}`);
    if (!zObj || !card) return;
    const pos = zObj.group.position;
    const isTrap = (card.frameType || "").toLowerCase() === "trap";
    const accent = isTrap ? 0xdb2777 : 0x10b981;

    const ringGeo = new THREE.RingGeometry(0.32, 0.54, 32);
    const ringMat = new THREE.MeshBasicMaterial({ color: accent, side: THREE.DoubleSide, transparent: true, opacity: 0.95 });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pos.x, 0.05, pos.z);
    this.scene.add(ring);
    this.fxObjects.push({ mesh: ring, type: "ring", life: 0.65, maxLife: 0.65, maxScale: 3.2 });

    this._startCardLift(side, row, zone, card, { reveal: false, fromSet, durationMs });
  }

  triggerCardDestruction3D(side, row, zone, cardOrBanish = null, toBanished = false, extraDelay = 0, isDef = false) {
    let card = cardOrBanish;
    let banished = toBanished;
    if (typeof cardOrBanish === "boolean") {
      banished = cardOrBanish;
      card = null;
    }
    const rName = row === "field" ? "field" : row === "monsters" ? "monsters" : "backrow";
    const key = `${side}-${rName}-${zone}`;
    const zObj = this.zoneMap.get(key);
    if (!zObj) return;
    const pos = zObj.group.position;
    const rotY = (side === 0 ? 0 : Math.PI) + (isDef ? Math.PI / 2 : 0);

    // Delay destruction/banish slightly if this exact slot was just flipped/revealed in the same battle/step
    const flipUntil = this.recentFlipUntil.get(key) || 0;
    const remainingFlipSec = Math.max(0, (flipUntil - performance.now()) / 1000);
    const delaySec = Math.max(extraDelay, remainingFlipSec);
    this.recentDestroyUntil.set(key, performance.now() + (delaySec + 0.76) * 1000);

    // Transfer ownership to the departure effect. It disposes the mesh on exit.
    const departing = this._takeSlotMesh(key);
    if (departing) {
      const art = card?.artId ?? card?.id;
      departing.userData.frontMat.map = art ? this._loadTexture(cardArtUrl(art)) : this.cardBackTex;
      departing.userData.frontMat.emissiveIntensity = 0;
      departing.rotation.set(0, rotY, art ? 0 : Math.PI);
      departing.scale.setScalar(1);
      delete departing.userData.zoneKey;
      delete departing.userData.zoneInfo;
    }
    if (banished) {
      this._spawnBanishVortex(side, pos, card, delaySec, isDef, departing);
      return;
    }

    const artId = card?.artId ?? card?.id ?? 0;
    if (departing || artId || card) {
      const dyingMesh = departing || this._makeCardMesh(artId, !artId);
      dyingMesh.position.set(pos.x, 0.08, pos.z);
      dyingMesh.rotation.y = rotY;
      if (!artId) dyingMesh.rotation.z = Math.PI;
      if (!departing) this.scene.add(dyingMesh);
      this.fxObjects.push({
        mesh: dyingMesh,
        type: "dyingDestroy",
        life: 0.82 + delaySec,
        maxLife: 0.82,
        delay: delaySec,
        basePos: new THREE.Vector3(pos.x, 0.08, pos.z),
        shardsSpawned: false,
        side,
        pos,
      });
    }

    const crackRingGeo = new THREE.RingGeometry(0.32, 0.58, 32);
    const crackRingMat = new THREE.MeshBasicMaterial({ color: 0xff2e4c, side: THREE.DoubleSide, transparent: true, opacity: 0.95 });
    const crackRing = new THREE.Mesh(crackRingGeo, crackRingMat);
    crackRing.rotation.x = -Math.PI / 2;
    crackRing.position.set(pos.x, 0.05, pos.z);
    this.scene.add(crackRing);
    this.fxObjects.push({ mesh: crackRing, type: "ring", life: 0.65 + delaySec, maxLife: 0.65, delay: delaySec, maxScale: 3.4 });

    const shardColor = 0xef4444;
    const shardDelay = delaySec + 0.36;
    for (let i = 0; i < 14; i++) {
      const geo = new THREE.TetrahedronGeometry(0.14 + Math.random() * 0.1);
      const mat = new THREE.MeshStandardMaterial({
        color: i % 3 === 0 ? 0xf5c451 : shardColor,
        emissive: shardColor,
        emissiveIntensity: 0.55,
        roughness: 0.35,
      });
      const shard = new THREE.Mesh(geo, mat);
      shard.position.set(pos.x + (Math.random() - 0.5) * 0.8, 0.52, pos.z + (Math.random() - 0.5) * 0.8);
      this.scene.add(shard);
      const ang = (Math.PI * 2 * i) / 14 + Math.random() * 0.3;
      const spd = 2.6 + Math.random() * 3.0;
      this.fxObjects.push({
        mesh: shard,
        type: "shard3d",
        life: 0.58 + shardDelay,
        maxLife: 0.58,
        delay: shardDelay,
        vel: new THREE.Vector3(Math.cos(ang) * spd, 3.0 + Math.random() * 2.4, Math.sin(ang) * spd),
        rotVel: new THREE.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14),
      });
    }

    const dstZone = this.zoneMap.get(`${side}-gy-GY`);
    if (dstZone) {
      const orbGeo = new THREE.SphereGeometry(0.19, 14, 14);
      const orbMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.94 });
      const orb = new THREE.Mesh(orbGeo, orbMat);
      orb.position.set(pos.x, 0.45, pos.z);
      this.scene.add(orb);
      this.fxObjects.push({
        mesh: orb,
        type: "soulArc",
        life: 0.52 + shardDelay,
        maxLife: 0.52,
        delay: shardDelay,
        startPos: new THREE.Vector3(pos.x, 0.45, pos.z),
        endPos: new THREE.Vector3(dstZone.info.x, 0.25, dstZone.info.z),
        arcHeight: 2.1,
      });
    }
  }

  _spawnBanishVortex(side, pos, card, delaySec = 0, isDef = false, departing = null) {
    const discGeo = new THREE.RingGeometry(0.12, 1.05, 36);
    const discMat = new THREE.MeshBasicMaterial({ color: 0x9333ea, side: THREE.DoubleSide, transparent: true, opacity: 0.92 });
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(pos.x, 0.06, pos.z);
    this.scene.add(disc);
    this.fxObjects.push({ mesh: disc, type: "vortexRing", life: 0.96 + delaySec, maxLife: 0.96, delay: delaySec });

    const coreGeo = new THREE.CircleGeometry(0.45, 28);
    const coreMat = new THREE.MeshBasicMaterial({ color: 0x1e073b, side: THREE.DoubleSide, transparent: true, opacity: 0.92 });
    const core = new THREE.Mesh(coreGeo, coreMat);
    core.rotation.x = -Math.PI / 2;
    core.position.set(pos.x, 0.055, pos.z);
    this.scene.add(core);
    this.fxObjects.push({ mesh: core, type: "ring", life: 0.96 + delaySec, maxLife: 0.96, delay: delaySec, maxScale: 1.6 });

    const artId = card?.artId ?? card?.id ?? 0;
    const dyingMesh = departing || this._makeCardMesh(artId, !artId);
    dyingMesh.position.set(pos.x, 0.22, pos.z);
    dyingMesh.rotation.y = (side === 0 ? 0 : Math.PI) + (isDef ? Math.PI / 2 : 0);
    if (!artId) dyingMesh.rotation.z = Math.PI;
    if (!departing) this.scene.add(dyingMesh);
    this.fxObjects.push({
      mesh: dyingMesh,
      type: "dyingBanish",
      life: 0.92 + delaySec,
      maxLife: 0.92,
      delay: delaySec,
      basePos: new THREE.Vector3(pos.x, 0.22, pos.z),
      side,
    });

    const dstZone = this.zoneMap.get(`${side}-ban-BAN`);
    if (dstZone) {
      const orbGeo = new THREE.SphereGeometry(0.18, 14, 14);
      const orbMat = new THREE.MeshBasicMaterial({ color: 0xc084fc, transparent: true, opacity: 0.95 });
      const orb = new THREE.Mesh(orbGeo, orbMat);
      orb.position.set(pos.x, 0.55, pos.z);
      this.scene.add(orb);
      this.fxObjects.push({
        mesh: orb,
        type: "soulArc",
        life: 0.52 + delaySec + 0.42,
        maxLife: 0.52,
        delay: delaySec + 0.42,
        startPos: new THREE.Vector3(pos.x, 0.55, pos.z),
        endPos: new THREE.Vector3(dstZone.info.x, 0.22, dstZone.info.z),
        arcHeight: 2.3,
      });
    }
  }

  triggerFlipReveal3D(side, row, zone, card, wasFaceDown = true, opts = {}) {
    const { ringOnly = false, durationMs = 680 } = opts || {};
    const key = `${side}-${row}-${zone}`;
    const zObj = this.zoneMap.get(key);
    if (!zObj || !card) return;
    this.recentFlipUntil.set(key, performance.now() + 420);
    const pos = zObj.group.position;

    const ringGeo = new THREE.RingGeometry(0.28, 0.54, 32);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xfde047, side: THREE.DoubleSide, transparent: true, opacity: 0.95 });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pos.x, 0.06, pos.z);
    this.scene.add(ring);
    this.fxObjects.push({ mesh: ring, type: "ring", life: 0.62, maxLife: 0.62, maxScale: 3.1 });

    if (!ringOnly) this._startCardLift(side, row, zone, card, { reveal: true, fromSet: wasFaceDown, durationMs });
  }

  triggerControlMove3D(fromSide, fromZone, toSide, toZone) {
    const dstKey = `${toSide}-monsters-${toZone}`;
    this.pendingControlSlides.set(dstKey, { fromSide, fromZone });
    const srcObj = this.zoneMap.get(`${fromSide}-monsters-${fromZone}`);
    const dstObj = this.zoneMap.get(dstKey);
    if (srcObj && dstObj) {
      const orbGeo = new THREE.SphereGeometry(0.22, 14, 14);
      const orbMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.92 });
      const orb = new THREE.Mesh(orbGeo, orbMat);
      orb.position.set(srcObj.info.x, 0.45, srcObj.info.z);
      this.scene.add(orb);
      this.fxObjects.push({
        mesh: orb,
        type: "soulArc",
        life: 0.62,
        maxLife: 0.62,
        startPos: new THREE.Vector3(srcObj.info.x, 0.45, srcObj.info.z),
        endPos: new THREE.Vector3(dstObj.info.x, 0.35, dstObj.info.z),
        arcHeight: 1.8,
      });
    }
  }

  triggerSummonEffect(side, row, zone, colorHex = 0xf5c451, isBoss = false, summonKind = "NORMAL", fromDeck = false, cutInDelaySec = 0, skip3dFx = false) {
    const key = `${side}-${row}-${zone}`;
    const zObj = this.zoneMap.get(key);
    if (!zObj) return;
    if (summonKind === "SPECIAL" || summonKind === "FUSION") {
      this.pendingSummonKinds.set(key, summonKind);
    }
    if (fromDeck) {
      this.pendingDeckSpawns.add(key);
    }
    if (cutInDelaySec > 0) {
      this.pendingBossSlams.set(key, cutInDelaySec);
    }
    if (skip3dFx) return;
    const destroyUntil = this.recentDestroyUntil.get(key) || 0;
    const delaySec = Math.max(cutInDelaySec, Math.max(0, ((destroyUntil - performance.now()) / 1000) * 0.75));
    const pos = zObj.group.position;
    const isFusion = summonKind === "FUSION";
    const isSpecial = summonKind === "SPECIAL" || isFusion;

    const ringGeo = new THREE.RingGeometry(0.3, 0.56, 36);
    const ringMat = new THREE.MeshBasicMaterial({
      color: isFusion ? 0xa855f7 : (isSpecial ? 0x00e5ff : colorHex),
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pos.x, 0.045, pos.z);
    this.scene.add(ring);
    this.fxObjects.push({ mesh: ring, type: "ring", life: (isSpecial ? 0.82 : 0.58) + delaySec, maxLife: isSpecial ? 0.82 : 0.58, delay: delaySec, maxScale: isBoss ? 4.4 : (isSpecial ? 3.5 : 2.6) });

    if (isSpecial) {
      const portalGeo = new THREE.RingGeometry(0.55, 0.98, 36);
      const portalMat = new THREE.MeshBasicMaterial({
        color: isFusion ? 0xe879f9 : 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
      });
      const portal = new THREE.Mesh(portalGeo, portalMat);
      portal.rotation.x = -Math.PI / 2;
      portal.position.set(pos.x, 0.055, pos.z);
      this.scene.add(portal);
      this.fxObjects.push({ mesh: portal, type: "vortexRing", life: 0.85 + delaySec, maxLife: 0.85, delay: delaySec });

      const helixGeo = new THREE.CylinderGeometry(0.72, 0.92, 4.8, 24, 1, true);
      const helixMat = new THREE.MeshBasicMaterial({
        color: isFusion ? 0xa855f7 : 0x22d3ee,
        transparent: true,
        opacity: 0.36,
        side: THREE.DoubleSide,
      });
      const helix = new THREE.Mesh(helixGeo, helixMat);
      helix.position.set(pos.x, 2.4, pos.z);
      this.scene.add(helix);
      this.fxObjects.push({ mesh: helix, type: "pillar", life: 0.72 + delaySec, maxLife: 0.72, delay: delaySec });
    }

    if (isBoss) {
      const colGeo = new THREE.CylinderGeometry(0.7, 0.95, 7, 24, 1, true);
      const colMat = new THREE.MeshBasicMaterial({
        color: isFusion ? 0xc084fc : colorHex,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
      });
      const col = new THREE.Mesh(colGeo, colMat);
      col.position.set(pos.x, 3.5, pos.z);
      this.scene.add(col);
      this.fxObjects.push({ mesh: col, type: "pillar", life: 0.75 + delaySec, maxLife: 0.75, delay: delaySec });
      this.shake(0.26);
    }
  }

  triggerAttackLunge(attSide, attZone, defSide, defZone, opts = {}) {
    if (this._activeAttack) {
      this._activeAttack = null;
      this._refreshAttackIndicator3D();
      this._refreshZoneAndTetherHighlights();
    }
    const attKey = `${attSide}-monsters-${attZone}`;
    const cObj = this.cardMeshes.get(attKey);
    const isDirect = defZone === null;
    const isLethal = Boolean(opts.isLethal);
    const speedMul = Math.max(0.55, Math.min(1.5, opts.speedMul || 1));

    if (isDirect) {
      const toPos = new THREE.Vector3(
        cObj ? cObj.targetPos.x * 0.35 : 0,
        0.78,
        defSide === 1 ? -5.85 : 5.85
      );
      if (cObj) {
        cObj.lunge = {
          start: cObj.targetPos.clone(),
          target: toPos.clone(),
          t: 0,
          dur: 0.56 * speedMul,
          isDirect: true,
          isLethal,
          attSide,
          impactSpawned: false,
        };
        // Immediate launch ring beneath attacker to telegraph direct charge
        const launchGeo = new THREE.RingGeometry(0.32, 0.72, 32);
        const launchMat = new THREE.MeshBasicMaterial({
          color: attSide === 0 ? 0x38bdf8 : 0xff3b3b,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.92,
        });
        const launchRing = new THREE.Mesh(launchGeo, launchMat);
        launchRing.rotation.x = -Math.PI / 2;
        launchRing.position.set(cObj.targetPos.x, 0.08, cObj.targetPos.z);
        this.scene.add(launchRing);
        this.fxObjects.push({ mesh: launchRing, type: "ring", life: 0.32, maxLife: 0.32, maxScale: 2.8 });
      }
      return;
    }

    const toPos = this.zoneMap.get(`${defSide}-monsters-${defZone}`)?.group.position.clone() || new THREE.Vector3(0, 0.9, 0);

    if (cObj) {
      cObj.lunge = {
        start: cObj.targetPos.clone(),
        target: new THREE.Vector3(toPos.x, 0.95, toPos.z),
        t: 0,
        dur: 0.52 * speedMul,
        slashSpawned: false,
      };
    }

    // Impact ring + diagonal energy slash at target
    const ringGeo = new THREE.RingGeometry(0.25, 0.62, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xff3b3b,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(toPos.x, 0.06, toPos.z);
    this.scene.add(ring);
    this.fxObjects.push({ mesh: ring, type: "ring", life: 0.48, maxLife: 0.48, maxScale: 3.6 });

    const slashGeo = new THREE.PlaneGeometry(2.6, 0.26);
    const slashMat = new THREE.MeshBasicMaterial({ color: 0xfde047, side: THREE.DoubleSide, transparent: true, opacity: 0.95 });
    const slash = new THREE.Mesh(slashGeo, slashMat);
    slash.position.set(toPos.x, 0.55, toPos.z);
    slash.rotation.set(-Math.PI / 3, 0, Math.PI / 4);
    this.scene.add(slash);
    this.fxObjects.push({ mesh: slash, type: "slash", life: 0.34, maxLife: 0.34 });
  }

  /** Red rotating reticle + drop cone on a card that just became the target of an effect. */
  triggerTargetLock3D(side, row, zone) {
    const zObj = this.zoneMap.get(`${side}-${row}-${zone}`);
    if (!zObj) return;
    const pos = zObj.group.position;
    const reticle = new THREE.Mesh(
      new THREE.RingGeometry(0.78, 0.95, 4, 1),
      new THREE.MeshBasicMaterial({ color: 0xff2e4c, side: THREE.DoubleSide, transparent: true, opacity: 0.95 })
    );
    reticle.rotation.x = -Math.PI / 2;
    reticle.position.set(pos.x, 0.07, pos.z);
    this.scene.add(reticle);
    this.fxObjects.push({ mesh: reticle, type: "targetReticle", life: 1.25, maxLife: 1.25 });

    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.22, 0.5, 4),
      new THREE.MeshBasicMaterial({ color: 0xff2e4c, transparent: true, opacity: 0.95 })
    );
    cone.rotation.x = Math.PI;
    cone.position.set(pos.x, 1.9, pos.z);
    this.scene.add(cone);
    this.fxObjects.push({ mesh: cone, type: "targetCone", life: 1.25, maxLife: 1.25, baseY: 1.9 });
  }

  /** Counter gained/lost: small glowing orb drops in (gain) or bursts (loss) above the zone. */
  triggerCounterOrb3D(side, row, zone, colorHex = 0xa855f7, isGain = true) {
    const zObj = this.zoneMap.get(`${side}-${row}-${zone}`);
    if (!zObj) return;
    const pos = zObj.group.position;
    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(0.2, 16, 16),
      new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.95 })
    );
    if (isGain) {
      orb.position.set(pos.x, 2.4, pos.z);
      this.scene.add(orb);
      this.fxObjects.push({
        mesh: orb,
        type: "soulArc",
        life: 0.55,
        maxLife: 0.55,
        startPos: new THREE.Vector3(pos.x + 0.9, 2.4, pos.z - 0.6),
        endPos: new THREE.Vector3(pos.x, 0.3, pos.z),
        arcHeight: 0.8,
      });
    } else {
      orb.position.set(pos.x, 0.35, pos.z);
      this.scene.add(orb);
      this.fxObjects.push({ mesh: orb, type: "counterBurst", life: 0.5, maxLife: 0.5 });
    }
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.3, 0.46, 28),
      new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pos.x, 0.06, pos.z);
    this.scene.add(ring);
    this.fxObjects.push({ mesh: ring, type: "ring", life: 0.55 + (isGain ? 0.35 : 0), maxLife: 0.55, delay: isGain ? 0.35 : 0, maxScale: 2.4 });
  }

  // Split the whole deck, interleave small packets from both halves, then
  // square the edges. All packets share the stack's geometry and materials.
  triggerDeckShuffle3D(side, row = "deck", durationMs = 940) {
    const key = row === "extra" ? `${side}-extra-EXTRA` : `${side}-deck-DECK`;
    const stack = this.deckMeshes.get(key);
    if (!stack || stack.userData.count < 2) return 0;
    this._finishDeckShuffle(key);
    const count = Math.min(12, stack.userData.count);
    const group = new THREE.Group();
    group.position.set(stack.position.x, 0.01, stack.position.z);
    group.rotation.y = stack.rotation.y;
    for (let i = 0; i < count; i++) {
      const packet = new THREE.Mesh(stack.geometry, stack.material);
      packet.castShadow = packet.receiveShadow = true;
      packet.scale.y = 1 / count;
      group.add(packet);
    }
    this.scene.add(group);
    stack.visible = false;
    const animation = { stack, group, start: performance.now(), durationMs };
    this.deckShuffles.set(key, animation);
    this._poseDeckShuffle(animation, 0);
    return count;
  }

  _poseDeckShuffle({ group, stack }, t) {
    const smooth = v => {
      const x = Math.min(1, Math.max(0, v));
      return x * x * (3 - 2 * x);
    };
    const split = smooth((t - 0.05) / 0.23);
    const level = smooth((t - 0.28) / 0.09);
    const square = smooth((t - 0.81) / 0.14);
    const lift = smooth(t / 0.16) * (1 - smooth((t - 0.85) / 0.15));
    const packets = group.children;
    const n = packets.length;
    const h = stack.geometry.parameters.height / n;
    // Bottom packets release first, alternating sides. Separate the halves
    // horizontally before changing their relative vertical order.
    packets.forEach((packet, i) => {
      const half = i % 2;
      const dir = half ? 1 : -1;
      const rank = Math.floor(i / 2) + half * Math.ceil(n / 2);
      const release = 0.37 + 0.30 * i / (n - 1);
      const slide = smooth((t - release) / 0.14);
      const offset = (0.87 - 0.54 * slide - 0.33 * square) * split;
      const bend = Math.sin(Math.PI * slide);
      const y = h * (0.5 + rank + (i - rank) * level);
      packet.position.set(dir * offset, y + 0.32 * lift + 0.14 * half * split * (1 - level)
        + 0.15 * level * (1 - slide), dir * offset * 0.18);
      packet.rotation.y = dir * offset * 0.095;
      packet.rotation.z = dir * (0.09 * level * (1 - slide) + 0.035 * bend);
    });
  }

  _finishDeckShuffle(key) {
    const animation = this.deckShuffles.get(key);
    if (!animation) return;
    animation.stack.visible = true;
    this.scene.remove(animation.group);
    this.deckShuffles.delete(key);
  }

  triggerEquipAttach3D(eqSide, eqZone, monSide, monZone) {
    const eqObj = this.zoneMap.get(`${eqSide}-backrow-${eqZone}`);
    const monObj = this.zoneMap.get(`${monSide}-monsters-${monZone}`);
    if (!eqObj || !monObj) return;
    const src = eqObj.group.position;
    const dst = monObj.group.position;

    const eqRing = new THREE.Mesh(
      new THREE.RingGeometry(0.28, 0.52, 32),
      new THREE.MeshBasicMaterial({ color: 0x10b981, side: THREE.DoubleSide, transparent: true, opacity: 0.95 })
    );
    eqRing.rotation.x = -Math.PI / 2;
    eqRing.position.set(src.x, 0.055, src.z);
    this.scene.add(eqRing);
    this.fxObjects.push({ mesh: eqRing, type: "ring", life: 0.55, maxLife: 0.55, maxScale: 2.8 });

    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.95 })
    );
    orb.position.set(src.x, 0.32, src.z);
    this.scene.add(orb);
    this.fxObjects.push({
      mesh: orb,
      type: "soulArc",
      life: 0.48,
      maxLife: 0.48,
      startPos: new THREE.Vector3(src.x, 0.32, src.z),
      endPos: new THREE.Vector3(dst.x, 0.42, dst.z),
      arcHeight: 1.9,
    });

    const monRing = new THREE.Mesh(
      new THREE.RingGeometry(0.32, 0.62, 36),
      new THREE.MeshBasicMaterial({ color: 0xfde047, side: THREE.DoubleSide, transparent: true, opacity: 0.95 })
    );
    monRing.rotation.x = -Math.PI / 2;
    monRing.position.set(dst.x, 0.06, dst.z);
    this.scene.add(monRing);
    this.fxObjects.push({ mesh: monRing, type: "ring", life: 0.72, maxLife: 0.72, delay: 0.32, maxScale: 3.3 });

    const halo = new THREE.Mesh(
      new THREE.CylinderGeometry(0.66, 0.84, 3.6, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.38, side: THREE.DoubleSide })
    );
    halo.position.set(dst.x, 1.8, dst.z);
    this.scene.add(halo);
    this.fxObjects.push({ mesh: halo, type: "pillar", life: 0.65, maxLife: 0.65, delay: 0.32 });
  }

  _collectEquipLinks(engine) {
    const links = [];
    for (const side of [0, 1]) {
      for (const eq of engine.getFieldBackrow(side)) {
        if (eq.faceDown || !eq.equippedTo) continue;
        let foundSide = eq.equippedTo.owner;
        let foundZone = eq.equippedTo.zone;
        let mon = engine.players[foundSide]?.monsters[foundZone];
        if (!mon || mon.uid !== eq.equippedTo.uid) {
          for (const s of [0, 1]) {
            const idx = engine.players[s].monsters.findIndex((m) => m && m.uid === eq.equippedTo.uid);
            if (idx !== -1) {
              foundSide = s;
              foundZone = idx;
              mon = engine.players[s].monsters[idx];
              break;
            }
          }
        }
        if (mon && mon.uid === eq.equippedTo.uid) {
          links.push({
            eqKey: `${side}-backrow-${eq.zone}`,
            monKey: `${foundSide}-monsters-${foundZone}`,
          });
        }
      }
    }
    return links;
  }

  _refreshZoneAndTetherHighlights() {
    if (this.disposed) return;
    const { tributeZones = [], targetZones = [], attackTargetZones = [] } = this._lastHighlights || {};
    const linkedHighlightKeys = new Map();

    // Clear and rebuild 3D Bezier equip tether arcs
    while (this.equipTetherGroup.children.length) {
      const child = this.equipTetherGroup.children.pop();
      child.geometry?.dispose();
      child.material?.dispose();
    }

    for (const link of this._equipLinks) {
      const isFocused = this.hoveredKey === link.eqKey || this.hoveredKey === link.monKey;
      if (isFocused) {
        linkedHighlightKeys.set(link.eqKey, 0x10b981);
        linkedHighlightKeys.set(link.monKey, 0xfde047);
      }
      const p1 = this.zoneMap.get(link.eqKey)?.group.position;
      const p2 = this.zoneMap.get(link.monKey)?.group.position;
      if (!p1 || !p2) continue;

      const mid = new THREE.Vector3((p1.x + p2.x) / 2, isFocused ? 1.55 : 0.72, (p1.z + p2.z) / 2);
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(p1.x, 0.14, p1.z),
        mid,
        new THREE.Vector3(p2.x, 0.16, p2.z)
      );
      const tubeGeo = new THREE.TubeGeometry(curve, 22, isFocused ? 0.052 : 0.024, 8, false);
      const tubeMat = new THREE.MeshBasicMaterial({
        color: isFocused ? 0xfde047 : 0x34d399,
        transparent: true,
        opacity: isFocused ? 0.96 : 0.42,
      });
      this.equipTetherGroup.add(new THREE.Mesh(tubeGeo, tubeMat));
    }

    const aa = this._activeAttack;
    const atkKey = aa ? `${aa.attackerOwner}-monsters-${aa.attackerZone}` : null;
    const defKey = (aa && aa.defenderZone !== null) ? `${aa.defenderOwner}-monsters-${aa.defenderZone}` : null;

    const visitedObjs = new Set();
    for (const [key, zObj] of this.zoneMap.entries()) {
      if (visitedObjs.has(zObj)) continue;
      visitedObjs.add(zObj);
      if (zObj.hiddenByRuleset) continue;
      const { side, row, zone, isEmz, aliasKey } = zObj.info;
      let col = zObj.baseColor;
      let borderOp = isEmz ? 0.85 : 0.62;
      let fillOp = isEmz ? 0.1 : 0.05;

      if (key === this.hoveredKey || (aliasKey && aliasKey === this.hoveredKey)) {
        borderOp = 0.95;
        fillOp = 0.16;
      }
      const linkedCol = linkedHighlightKeys.get(key) ?? (aliasKey ? linkedHighlightKeys.get(aliasKey) : undefined);
      if (linkedCol !== undefined) {
        col = linkedCol;
        borderOp = 1;
        fillOp = 0.28;
      }
      const isDisabledZone = Boolean(this._disabledKeys && (this._disabledKeys.has(key) || (aliasKey && this._disabledKeys.has(aliasKey))));
      if (isDisabledZone) {
        col = 0x7f1d1d;
        borderOp = 0.95;
        fillOp = 0.42;
      }
      if (atkKey && (key === atkKey || (aliasKey && aliasKey === atkKey))) {
        col = 0xff6b2c;
        borderOp = 1;
        fillOp = 0.34;
      } else if (defKey && (key === defKey || (aliasKey && aliasKey === defKey))) {
        col = 0xff1e42;
        borderOp = 1;
        fillOp = 0.34;
      } else if (side === 0 && row === "monsters" && tributeZones.includes(zone)) {
        col = 0xf5c451;
        borderOp = 1;
        fillOp = 0.25;
      } else if (
        targetZones.some(
          (t) =>
            (t.owner === side && ((row === "monsters" && t.zone === zone) || (row === "backrow" && t.zone === zone) || (row === "field" && t.zone === "FIELD"))) ||
            (isEmz && row === "monsters" && t.row === "monsters" && t.owner === 1 && ((zone === 5 && t.zone === 6) || (zone === 6 && t.zone === 5)))
        )
      ) {
        col = 0x00e676;
        borderOp = 1;
        fillOp = 0.24;
      } else if (
        row === "monsters" &&
        ((side === 1 && attackTargetZones.includes(zone)) ||
          (isEmz && ((zone === 5 && attackTargetZones.includes(6)) || (zone === 6 && attackTargetZones.includes(5)))))
      ) {
        col = 0xff2e4c;
        borderOp = 1;
        fillOp = 0.28;
      }

      zObj.borderMat.color.setHex(col);
      zObj.borderMat.opacity = borderOp;
      zObj.fillMat.color.setHex(col);
      zObj.fillMat.opacity = fillOp;
    }
  }

  _refreshAttackIndicator3D() {
    while (this.attackArcGroup.children.length) {
      const child = this.attackArcGroup.children.pop();
      child.geometry?.dispose();
      child.material?.dispose();
    }
    const aa = this._activeAttack;
    if (!aa) return;
    const srcPos = this.zoneMap.get(`${aa.attackerOwner}-monsters-${aa.attackerZone}`)?.group.position;
    if (!srcPos) return;
    const dstPos = aa.defenderZone !== null
      ? (this.zoneMap.get(`${aa.defenderOwner}-monsters-${aa.defenderZone}`)?.group.position || new THREE.Vector3(0, 0.25, 0))
      : new THREE.Vector3(0, 0.25, aa.defenderOwner === 0 ? 5.6 : -5.6);

    // 1. Fiery aura ring under the attacking monster
    const srcRing = new THREE.Mesh(
      new THREE.RingGeometry(0.74, 1.02, 36),
      new THREE.MeshBasicMaterial({ color: 0xff6b2c, side: THREE.DoubleSide, transparent: true, opacity: 0.95 })
    );
    srcRing.rotation.x = -Math.PI / 2;
    srcRing.position.set(srcPos.x, 0.06, srcPos.z);
    srcRing.userData.isAttackRing = true;
    this.attackArcGroup.add(srcRing);

    // 2. Crimson target reticle ring if attacking a monster
    if (aa.defenderZone !== null) {
      const dstRing = new THREE.Mesh(
        new THREE.RingGeometry(0.72, 0.98, 36),
        new THREE.MeshBasicMaterial({ color: 0xff1e42, side: THREE.DoubleSide, transparent: true, opacity: 0.95 })
      );
      dstRing.rotation.x = -Math.PI / 2;
      dstRing.position.set(dstPos.x, 0.06, dstPos.z);
      dstRing.userData.isAttackRing = true;
      this.attackArcGroup.add(dstRing);
    }

    // 3. Elevated 3D attack arc + gold arrowhead from attacker to target
    const startPt = new THREE.Vector3(srcPos.x, 1.05, srcPos.z);
    const endPt = new THREE.Vector3(dstPos.x, 0.42, dstPos.z);
    const midPt = new THREE.Vector3((startPt.x + endPt.x) / 2, 2.55, (startPt.z + endPt.z) / 2);
    const curve = new THREE.QuadraticBezierCurve3(startPt, midPt, endPt);
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 28, 0.065, 10, false),
      new THREE.MeshBasicMaterial({ color: 0xff3b3b, transparent: true, opacity: 0.92 })
    );
    this.attackArcGroup.add(tube);

    const tangent = curve.getTangent(1).normalize();
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.56, 16),
      new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.98 })
    );
    cone.position.copy(endPt);
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent);
    this.attackArcGroup.add(cone);
  }

  _makeCardMesh(artId, hideFront = false) {
    const frontTex = (hideFront || !artId) ? this.cardBackTex : this._loadTexture(cardArtUrl(artId));
    const edgeMat = new THREE.MeshStandardMaterial({ color: 0x261d10, roughness: 0.45, metalness: 0.65 });
    const frontMat = new THREE.MeshStandardMaterial({ map: frontTex, roughness: 0.32, metalness: 0.08 });
    const backMat = new THREE.MeshStandardMaterial({ map: this.cardBackTex, roughness: 0.38, metalness: 0.12 });

    const geo = new THREE.BoxGeometry(CARD_W, CARD_THICK, CARD_H);
    const mesh = new THREE.Mesh(geo, [edgeMat, edgeMat, frontMat, backMat, edgeMat, edgeMat]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.rotation.order = "YXZ";
    mesh.userData.frontMat = frontMat;
    return mesh;
  }

  scheduleSummonDrop(side, zone, start, duration) {
    const entry = this.cardMeshes.get(`${side}-monsters-${zone}`);
    if (!entry) return;
    // Project the destination above the viewport at the same camera depth.
    // This keeps the drop aligned for both sides and every aspect ratio.
    this.camera.updateMatrixWorld();
    const origin = entry.targetPos.clone().project(this.camera);
    origin.y = 1.28;
    origin.unproject(this.camera);
    entry.drop = { origin, start, duration };
    entry.spawnDelay = 0;
    entry.mesh.visible = false;
    for (const m of entry.overlayMeshes || []) m.visible = false;
  }

  _animateSummonDrop(entry, now) {
    const { origin, start, duration } = entry.drop;
    const p = Math.min(1, (now - start) / duration);
    if (p < 0) return;
    const m = entry.mesh;
    m.visible = true;
    m.position.lerpVectors(origin, entry.targetPos, p * p);
    m.rotation.set(-0.32 * (1 - p), entry.targetRotY, entry.targetRotZ);
    m.scale.setScalar(entry.baseScale * (1 + 0.2 * (1 - p)));
    if (p === 1) {
      m.position.copy(entry.targetPos);
      for (const overlay of entry.overlayMeshes || []) overlay.visible = true;
      entry.drop = null;
    }
  }

  isSlotSpawnPending(side, row, zone) {
    const entry = this.cardMeshes.get(`${side}-${row}-${zone}`);
    return Boolean(entry?.drop || entry?.spawnDelay > 0);
  }

  removeCardMeshImmediate(side, row, zone, onlyIfUid = null) {
    const mesh = this._takeSlotMesh(`${side}-${row}-${zone}`, onlyIfUid);
    if (!mesh) return;
    this.scene.remove(mesh);
    mesh.geometry.dispose();
    for (const material of new Set(mesh.material)) material.dispose();
  }

  _takeSlotMesh(key, onlyIfUid = null) {
    const entry = this.cardMeshes.get(key);
    if (!entry) return;
    if (onlyIfUid !== null && entry.uid !== onlyIfUid) return;
    if (entry.overlayMeshes) {
      for (const om of entry.overlayMeshes) {
        this.scene.remove(om);
        om.geometry.dispose();
        om.material.forEach?.((m) => m.dispose?.());
      }
    }
    this.cardMeshes.delete(key);
    return entry.mesh;
  }

  syncSingleSlot(side, row, zone, slot, isMonster = (row === "monsters")) {
    if (this.disposed) return;
    if (!slot) {
      this.removeCardMeshImmediate(side, row, zone);
      return;
    }
    this._syncSlot(side, row, zone, slot, isMonster, null);
  }

  _syncSlot(side, row, zone, slot, isMonster, activeKeys = null) {
    if (!slot) return;
    const key = `${side}-${row}-${zone}`;
    if (activeKeys) activeKeys.add(key);
    const zObj = this.zoneMap.get(key);
    if (!zObj) return;

    const hideFront = Boolean(slot.faceDown && side === 1);
    const artId = hideFront ? 0 : (slot.card.artId ?? slot.card.id ?? 0);
    const baseYaw = side === 0 ? 0 : Math.PI;
    const defYaw = ((isMonster && slot.pos === "DEF") || row === "ban") ? Math.PI / 2 : 0;
    const baseScale = row === "ban" ? 0.62 : 1;
    let entry = this.cardMeshes.get(key);
    if (entry && entry.uid !== slot.uid && String(entry.uid).startsWith("tmp_") && entry.artId === artId && entry.wasFaceDown === slot.faceDown) {
      entry.uid = slot.uid;
    }
    if (entry && entry.uid === slot.uid && entry.wasFaceDown && !slot.faceDown) {
      entry.artId = artId;
      entry.mesh.userData.frontMat.map = artId ? this._loadTexture(cardArtUrl(artId)) : this.cardBackTex;
      if (!entry.lift) entry.mesh.position.y = 0.72;
    }
    if (!entry || entry.uid !== slot.uid) {
      if (entry) this.removeCardMeshImmediate(side, row, zone);
      const mesh = this._makeCardMesh(artId, hideFront);
      const ctrlSlide = this.pendingControlSlides.get(key);
      this.pendingControlSlides.delete(key);
      const sumKind = this.pendingSummonKinds.get(key);
      this.pendingSummonKinds.delete(key);
      const fromDeck = this.pendingDeckSpawns.has(key);
      this.pendingDeckSpawns.delete(key);
      const bossSlamDelay = this.pendingBossSlams.get(key) || 0;
      this.pendingBossSlams.delete(key);
      const destroyUntil = this.recentDestroyUntil.get(key) || 0;
      const destroyRemain = Math.max(0, (destroyUntil - performance.now()) / 1000);
      let spawnDelay = Math.max(bossSlamDelay, (isMonster && destroyRemain > 0.05) ? destroyRemain * 0.75 : 0);
      let initialSlide = null;

      if (ctrlSlide) {
        const oldObj = this.zoneMap.get(`${ctrlSlide.fromSide}-monsters-${ctrlSlide.fromZone}`);
        const oldX = oldObj ? oldObj.info.x : zObj.info.x;
        const oldZ = oldObj ? oldObj.info.z : -zObj.info.z;
        mesh.position.set(oldX, 0.95, oldZ);
        mesh.rotation.y = ctrlSlide.fromSide === 0 ? 0 : Math.PI;
        initialSlide = {
          start: new THREE.Vector3(oldX, 0.95, oldZ),
          end: new THREE.Vector3(zObj.info.x, 0.035, zObj.info.z),
          t: 0,
          dur: 0.72,
        };
      } else if (bossSlamDelay > 0) {
        mesh.position.set(zObj.info.x, 2.2, zObj.info.z);
        mesh.rotation.y = baseYaw + defYaw;
        mesh.scale.setScalar(1.0);
      } else if (fromDeck || spawnDelay > 0) {
        const deckObj = this.zoneMap.get(`${side}-deck-DECK`);
        if (deckObj) {
          mesh.position.set(deckObj.info.x, 1.35, deckObj.info.z);
        } else {
          mesh.position.set(zObj.info.x, 2.35, zObj.info.z);
        }
        mesh.scale.setScalar(0.55);
        mesh.rotation.y = (side === 0 ? 0 : Math.PI) + Math.PI * 2;
      } else if (sumKind === "SPECIAL" || sumKind === "FUSION") {
        mesh.position.set(zObj.info.x, 2.35, zObj.info.z);
        mesh.scale.setScalar(0.38);
        mesh.rotation.y = (side === 0 ? 0 : Math.PI) + Math.PI * 2;
      } else if (this.pendingSpawnOrigin && (row === "monsters" || row === "backrow" || row === "field")) {
        mesh.position.copy(this.pendingSpawnOrigin);
        this.pendingSpawnOrigin = null;
      } else {
        mesh.position.set(zObj.info.x, (row === "gy" || row === "ban") ? 0.35 : 2.1, zObj.info.z);
      }
      if (slot.faceDown) {
        mesh.rotation.z = Math.PI;
        if (!fromDeck && spawnDelay <= 0) {
          mesh.rotation.y = baseYaw + defYaw;
        }
      }
      if (row === "ban") {
        mesh.position.set(zObj.info.x, 0.35, zObj.info.z);
        mesh.scale.setScalar(baseScale);
        mesh.rotation.y = baseYaw + defYaw;
      }
      if (spawnDelay > 0) mesh.visible = false;
      this.scene.add(mesh);
      entry = {
        uid: slot.uid,
        artId,
        wasFaceDown: slot.faceDown,
        mesh,
        targetPos: new THREE.Vector3(zObj.info.x, 0.035, zObj.info.z),
        targetRotY: 0,
        targetRotZ: 0,
        baseScale,
        lunge: null,
        controlSlide: initialSlide,
        spawnDelay,
      };
      this.cardMeshes.set(key, entry);
    } else if (artId && !slot.faceDown && slot.card.isToken) {
      // A scan may arrive after the local illustration. Reuse the same mesh.
      entry.mesh.userData.frontMat.map = this._loadTexture(cardArtUrl(artId));
    }

    entry.mesh.userData.zoneKey = key;
    entry.mesh.userData.zoneInfo = { ...zObj.info, side, row, zone };
    entry.wasFaceDown = slot.faceDown;
    entry.baseScale = baseScale;
    const overlayCount = Math.min(3, slot.overlayCards?.length || 0);
    const cardY = 0.035 + overlayCount * 0.028;
    entry.targetPos.set(zObj.info.x, cardY, zObj.info.z);
    entry.targetRotY = baseYaw + defYaw;
    entry.targetRotZ = slot.faceDown ? Math.PI : 0;

    // Sync Xyz Overlay Material stack underneath the Xyz monster mesh
    if (isMonster && overlayCount !== (entry.overlayMeshes?.length || 0)) {
      if (entry.overlayMeshes) {
        for (const om of entry.overlayMeshes) {
          this.scene.remove(om);
          om.geometry.dispose();
          om.material.forEach?.((m) => m.dispose?.());
        }
      }
      entry.overlayMeshes = [];
      for (let oi = 0; oi < overlayCount; oi++) {
        const matGeo = new THREE.BoxGeometry(CARD_W * 0.96, 0.022, CARD_H * 0.96);
        const oSideMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35, metalness: 0.7 });
        const oTopMat = new THREE.MeshStandardMaterial({ map: this.cardBackTex, roughness: 0.45 });
        const oMesh = new THREE.Mesh(matGeo, [oSideMat, oSideMat, oTopMat, oTopMat, oSideMat, oSideMat]);
        const fan = (oi + 1) * 0.08;
        oMesh.position.set(zObj.info.x + fan, 0.016 + oi * 0.024, zObj.info.z + fan * 0.5);
        oMesh.rotation.y = baseYaw + 0.06 * (oi + 1);
        oMesh.visible = !entry.drop && !(entry.spawnDelay > 0);
        this.scene.add(oMesh);
        entry.overlayMeshes.push(oMesh);
      }
    }
  }

  syncState(engine, highlights = {}) {
    if (this.disposed) return;

    // The core resolves field collisions, including MR1/MR2 and AUTO upgrades.
    const fields = fieldArtIds(engine);
    if (fields) {
      this.fieldArt.sync(fields);
      const rim = this.rimLight.color;
      rim.setHex(this._defaultRimColor);
      let count = 0;
      fields.forEach((id, side) => {
        if (!id) return;
        const tint = FIELD_TINT_COLORS[engine.players[side].fieldSpell.card.name] ?? this._defaultRimColor;
        rim.lerp(new THREE.Color(tint), 1 / ++count);
      });
    }

    // 2. Highlight zone frames + live 3D Equip tethers + Active Attack Arc
    this._lastHighlights = highlights || {};
    this._activeAttack = engine.activeAttack || null;
    this._disabledKeys = new Set((engine.disabledZones || []).map((z) => `${z.owner}-${z.row}-${z.zone}`));
    this._equipLinks = this._collectEquipLinks(engine);
    this._refreshZoneAndTetherHighlights();
    this._refreshAttackIndicator3D();

    // 3. Sync Monsters, Backrow, Field, GY top card
    const activeKeys = new Set();
    const syncSlot = (side, row, zone, slot, isMonster) =>
      this._syncSlot(side, row, zone, slot, isMonster, activeKeys);

    for (const side of [0, 1]) {
      for (let z = 0; z < 7; z++) {
        syncSlot(side, "monsters", z, engine.players[side].monsters[z], true);
      }
      for (let z = 0; z < 5; z++) {
        syncSlot(side, "backrow", z, engine.players[side].backrow[z], false);
      }
      syncSlot(side, "field", "FIELD", engine.players[side].fieldSpell, false);

      const gy = engine.players[side].graveyard;
      if (gy.length) {
        const top = gy[gy.length - 1];
        syncSlot(side, "gy", "GY", { uid: `gy_${side}_${gy.length}_${top.id}`, card: top, faceDown: false, pos: "ATK" }, false);
      }

      const ban = engine.players[side].banished || [];
      if (ban.length) {
        const top = ban[ban.length - 1];
        const isFd = Boolean(top._banishedFaceDown);
        syncSlot(side, "ban", "BAN", {
          uid: `ban_${side}_${ban.length}_${top.id}_${isFd ? 1 : 0}`,
          card: top,
          faceDown: isFd,
          pos: "DEF",
        }, false);
      }
    }

    // Remove departed cards
    for (const [key, entry] of this.cardMeshes.entries()) {
      if (!activeKeys.has(key)) {
        this.scene.remove(entry.mesh);
        entry.mesh.geometry.dispose();
        if (Array.isArray(entry.mesh.material)) entry.mesh.material.forEach((m) => m.dispose());
        else entry.mesh.material.dispose();
        if (entry.overlayMeshes) {
          for (const om of entry.overlayMeshes) {
            this.scene.remove(om);
            om.geometry.dispose();
            om.material.forEach?.((m) => m.dispose?.());
          }
        }
        this.cardMeshes.delete(key);
      }
    }

    // 4. Sync 3D Deck & Extra Deck stacks
    for (const side of [0, 1]) {
      this._syncDeckStack(side, "deck", "DECK", engine.players[side].deck.length);
      this._syncDeckStack(side, "extra", "EXTRA", engine.players[side].fusionDeck.length);
    }
  }

  _syncDeckStack(side, row, zone, count) {
    const key = `${side}-${row}-${zone}`;
    const zObj = this.zoneMap.get(key);
    if (!zObj) return;
    let stack = this.deckMeshes.get(key);
    if (count <= 0) {
      if (stack) {
        this._finishDeckShuffle(key);
        this.scene.remove(stack);
        stack.geometry.dispose();
        for (const material of new Set(stack.material)) material.dispose();
        this.deckMeshes.delete(key);
      }
      return;
    }
    const h = Math.max(0.05, Math.min(0.45, count * 0.011));
    if (!stack || Math.abs(stack.userData.count - count) > 1) {
      if (stack) {
        this._finishDeckShuffle(key);
        this.scene.remove(stack);
        stack.geometry.dispose();
        for (const material of new Set(stack.material)) material.dispose();
      }
      const edgeMat = new THREE.MeshStandardMaterial({ color: 0xc29f58, roughness: 0.7 });
      const topMat = new THREE.MeshStandardMaterial({ map: this.cardBackTex, roughness: 0.4 });
      const geo = new THREE.BoxGeometry(CARD_W, h, CARD_H);
      stack = new THREE.Mesh(geo, [edgeMat, edgeMat, topMat, edgeMat, edgeMat, edgeMat]);
      stack.position.set(zObj.info.x, h / 2 + 0.01, zObj.info.z);
      stack.rotation.y = side === 0 ? 0 : Math.PI;
      stack.castShadow = true;
      stack.receiveShadow = true;
      stack.userData.count = count;
      stack.userData.zoneKey = key;
      stack.userData.zoneInfo = zObj.info;
      this.scene.add(stack);
      this.deckMeshes.set(key, stack);
    } else {
      stack.userData.count = count;
      stack.userData.zoneKey = key;
      stack.userData.zoneInfo = zObj.info;
    }
  }

  _animate() {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    this.fieldArt.tick(dt);

    // Subtle torch flicker
    this.torches.forEach((t, idx) => {
      t.intensity = (this._torchBase ?? 2.0) + Math.sin(now * 0.008 + idx * 1.7) * 0.35;
    });

    // Camera parallax + screen shake
    const px = this.pointerTarget.x * 0.28;
    const py = this.pointerTarget.y * 0.14;
    let sx = 0;
    let sy = 0;
    if (this.shakeAmount > 0.005) {
      sx = (Math.random() - 0.5) * this.shakeAmount;
      sy = (Math.random() - 0.5) * this.shakeAmount;
      this.shakeAmount *= 0.86;
    } else {
      this.shakeAmount = 0;
    }
    this.camera.position.x += (this.baseCamPos.x + px + sx - this.camera.position.x) * 0.08;
    this.camera.position.y += (this.baseCamPos.y + py + sy - this.camera.position.y) * 0.08;
    this.camera.lookAt(-0.35, 0, 0.45);

    // Pulse active attack rings/arc
    if (this.attackArcGroup.children.length) {
      const pulse = 1 + Math.sin(now * 0.01) * 0.1;
      for (const ch of this.attackArcGroup.children) {
        if (ch.userData.isAttackRing) ch.scale.set(pulse, pulse, 1);
      }
    }

    // Card mesh smooth interpolation + airborne active attack stance + 3-beat attack lunge
    const activeAtkKey = this._activeAttack
      ? `${this._activeAttack.attackerOwner}-monsters-${this._activeAttack.attackerZone}`
      : null;
    for (const [key, entry] of this.cardMeshes.entries()) {
      const m = entry.mesh;
      const isActiveAttacker = Boolean(activeAtkKey && key === activeAtkKey);
      if (entry.drop) {
        this._animateSummonDrop(entry, now);
        continue;
      }
      if (entry.spawnDelay && entry.spawnDelay > 0) {
        entry.spawnDelay -= dt;
        const show = entry.spawnDelay <= 0;
        m.visible = show;
        if (entry.overlayMeshes) {
          for (const om of entry.overlayMeshes) om.visible = show;
        }
        if (!show) continue;
      } else {
        m.visible = true;
        if (entry.overlayMeshes) {
          for (const om of entry.overlayMeshes) om.visible = true;
        }
      }
      if (entry.lift && !entry.lunge) {
        this._animateCardLift(entry, now);
        continue;
      }
      if (entry.lunge) {
        entry.lunge.t += dt;
        const p = Math.min(1, entry.lunge.t / entry.lunge.dur);
        const baseScale = entry.baseScale ?? 1;
        if (entry.lunge.isDirect) {
          const dirSign = entry.lunge.attSide === 0 ? 1 : -1;
          const coilPos = new THREE.Vector3(
            entry.lunge.start.x,
            1.55,
            entry.lunge.start.z + dirSign * 0.65
          );
          const flareHex = entry.lunge.attSide === 0 && !entry.lunge.isLethal ? 0x38bdf8 : 0xff3b1f;
          if (p < 0.28) {
            // Beat 1: Coiled Power-Up
            const k = p / 0.28;
            const e = 1 - (1 - k) * (1 - k);
            m.position.set(
              entry.lunge.start.x,
              0.035 + e * 1.52,
              entry.lunge.start.z + dirSign * 0.65 * e
            );
            m.rotation.x = -0.44 * dirSign * e;
            m.scale.setScalar(baseScale * (1 + 0.1 * e));
            if (m.userData.frontMat) {
              m.userData.frontMat.emissive.setHex(flareHex);
              m.userData.frontMat.emissiveIntensity = 0.2 + 0.35 * e;
            }
          } else if (p < 0.54) {
            // Beat 2: Explosive Dive-Strike
            const k = (p - 0.28) / 0.26;
            const e = k * k * (3 - 2 * k);
            m.position.lerpVectors(coilPos, entry.lunge.target, e);
            m.position.y = 1.55 * (1 - e) + entry.lunge.target.y * e;
            m.rotation.x = (-0.44 + e * 0.96) * dirSign;
            m.scale.setScalar(baseScale * (1.1 + Math.sin(e * Math.PI) * 0.14));
            if (m.userData.frontMat) {
              m.userData.frontMat.emissive.setHex(flareHex);
              m.userData.frontMat.emissiveIntensity = 0.55;
            }
            if (p >= 0.5 && !entry.lunge.impactSpawned) {
              entry.lunge.impactSpawned = true;
              const tgt = entry.lunge.target;
              const mainHex = entry.lunge.attSide === 0 && !entry.lunge.isLethal ? 0x38bdf8 : 0xff2e4c;
              const r1 = new THREE.Mesh(
                new THREE.RingGeometry(0.28, 0.72, 32),
                new THREE.MeshBasicMaterial({ color: mainHex, side: THREE.DoubleSide, transparent: true, opacity: 0.96 })
              );
              r1.rotation.x = -Math.PI / 2;
              r1.position.set(tgt.x, 0.08, tgt.z);
              this.scene.add(r1);
              this.fxObjects.push({ mesh: r1, type: "ring", life: 0.46, maxLife: 0.46, maxScale: entry.lunge.isLethal ? 5.2 : 4.2 });

              const r2 = new THREE.Mesh(
                new THREE.RingGeometry(0.2, 0.5, 32),
                new THREE.MeshBasicMaterial({ color: 0xfde047, side: THREE.DoubleSide, transparent: true, opacity: 0.95 })
              );
              r2.rotation.x = -Math.PI / 2;
              r2.position.set(tgt.x, 0.1, tgt.z);
              this.scene.add(r2);
              this.fxObjects.push({ mesh: r2, type: "ring", life: 0.34, maxLife: 0.34, maxScale: 2.8 });

              for (const [ang, col] of [[Math.PI / 4, 0xfef08a], [-Math.PI / 4, mainHex]]) {
                const sMesh = new THREE.Mesh(
                  new THREE.PlaneGeometry(3.2, 0.3),
                  new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide, transparent: true, opacity: 0.96 })
                );
                sMesh.position.set(tgt.x, 0.55, tgt.z);
                sMesh.rotation.set(-Math.PI / 3, 0, ang);
                this.scene.add(sMesh);
                this.fxObjects.push({ mesh: sMesh, type: "slash", life: 0.36, maxLife: 0.36 });
              }
              this.shake(entry.lunge.isLethal ? 0.42 : 0.24);
            }
          } else {
            // Beat 3: Crisp Return
            const k = (p - 0.54) / 0.46;
            const e = 1 - (1 - k) * (1 - k);
            m.position.lerpVectors(entry.lunge.target, entry.lunge.start, e);
            m.position.y = entry.lunge.target.y * (1 - e) + 0.035 * e;
            m.rotation.x = 0.52 * dirSign * (1 - e);
            m.scale.setScalar(baseScale * (1.1 - 0.1 * e));
            if (m.userData.frontMat) {
              m.userData.frontMat.emissiveIntensity = 0.55 * (1 - e);
            }
          }
          if (p >= 1) {
            m.rotation.x = 0;
            m.scale.setScalar(baseScale);
            if (m.userData.frontMat) m.userData.frontMat.emissiveIntensity = 0;
            entry.lunge = null;
          }
        } else {
          if (p < 0.25) {
            // Beat 1: Wind-up lift & tilt back
            const k = p / 0.25;
            m.position.y = 0.035 + k * 1.15;
            m.rotation.x = -0.28 * k;
          } else if (p < 0.58) {
            // Beat 2: Strike lunge
            const k = (p - 0.25) / 0.33;
            const ease = k * k * (3 - 2 * k);
            m.position.lerpVectors(entry.lunge.start, entry.lunge.target, ease);
            m.position.y = 1.18 - ease * 0.25;
            m.rotation.x = -0.28 + ease * 0.56;
          } else {
            // Beat 3: Smooth return
            const k = (p - 0.58) / 0.42;
            m.position.lerpVectors(entry.lunge.target, entry.lunge.start, k);
            m.position.y = 0.93 * (1 - k) + 0.035 * k;
            m.rotation.x = 0.28 * (1 - k);
          }
          if (p >= 1) {
            m.rotation.x = 0;
            entry.lunge = null;
          }
        }
      } else if (entry.controlSlide) {
        entry.controlSlide.t += dt;
        const p = Math.min(1, entry.controlSlide.t / entry.controlSlide.dur);
        const ease = p * p * (3 - 2 * p);
        m.position.lerpVectors(entry.controlSlide.start, entry.controlSlide.end, ease);
        m.position.y = 0.035 + Math.sin(p * Math.PI) * 1.45;
        m.rotation.x = -0.18 * Math.sin(p * Math.PI);
        if (p >= 1) {
          m.rotation.x = 0;
          entry.controlSlide = null;
        }
      } else if (isActiveAttacker) {
        const hoverPos = new THREE.Vector3(
          entry.targetPos.x,
          1.08 + Math.sin(now * 0.008) * 0.11,
          entry.targetPos.z
        );
        m.position.lerp(hoverPos, Math.min(1, dt * 11));
        const tiltX = this._activeAttack.attackerOwner === 0 ? -0.26 : 0.26;
        m.rotation.x += (tiltX - m.rotation.x) * Math.min(1, dt * 11);
        if (m.userData.frontMat) {
          m.userData.frontMat.emissive.setHex(0xff3b1f);
          m.userData.frontMat.emissiveIntensity = 0.26 + 0.22 * Math.abs(Math.sin(now * 0.01));
        }
      } else {
        m.position.lerp(entry.targetPos, Math.min(1, dt * 14));
        if (m.position.distanceTo(entry.targetPos) < 0.01) {
          m.position.copy(entry.targetPos);
        }
        m.rotation.x += (0 - m.rotation.x) * Math.min(1, dt * 14);
        if (m.userData.frontMat && m.userData.frontMat.emissiveIntensity !== 0) {
          m.userData.frontMat.emissiveIntensity = 0;
        }
      }
      const baseScale = entry.baseScale ?? 1;
      if (!entry.lunge || !entry.lunge.isDirect) {
        const targetScale = isActiveAttacker && !entry.lunge ? baseScale * 1.12 : baseScale;
        m.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), Math.min(1, dt * 12));
      }
      m.rotation.y += (entry.targetRotY - m.rotation.y) * Math.min(1, dt * 12);
      m.rotation.z += (entry.targetRotZ - m.rotation.z) * Math.min(1, dt * 12);
    }

    for (const [key, animation] of this.deckShuffles) {
      const t = (now - animation.start) / animation.durationMs;
      if (t >= 1) this._finishDeckShuffle(key);
      else this._poseDeckShuffle(animation, t);
    }

    // 3D Summon / Impact / Action FX
    for (let i = this.fxObjects.length - 1; i >= 0; i--) {
      const fx = this.fxObjects[i];
      fx.life -= dt;
      if (fx.life <= 0) {
        this.scene.remove(fx.mesh);
        fx.mesh.geometry.dispose();
        if (Array.isArray(fx.mesh.material)) fx.mesh.material.forEach((m) => m.dispose());
        else fx.mesh.material.dispose();
        this.fxObjects.splice(i, 1);
        continue;
      }
      if (fx.delay && fx.life > fx.maxLife) {
        fx.mesh.visible = false;
        continue;
      }
      fx.mesh.visible = true;
      const p = Math.min(1, Math.max(0, 1 - fx.life / fx.maxLife));
      if (fx.type === "ring") {
        const s = 1 + p * fx.maxScale;
        fx.mesh.scale.set(s, s, 1);
        fx.mesh.material.opacity = (1 - p) * 0.9;
      } else if (fx.type === "pillar") {
        const s = 1 - p * 0.5;
        fx.mesh.scale.set(s, 1, s);
        fx.mesh.material.opacity = (1 - p) * 0.45;
      } else if (fx.type === "slash") {
        const s = 0.6 + p * 1.4;
        fx.mesh.scale.set(s, 1 - p * 0.4, 1);
        fx.mesh.material.opacity = (1 - p) * 0.95;
      } else if (fx.type === "drawSlide") {
        fx.mesh.position.lerpVectors(fx.startPos, fx.endPos, p);
        fx.mesh.position.y += Math.sin(p * Math.PI) * 1.25;
        fx.mesh.rotation.x = -0.35 * p;
        fx.mesh.rotation.z = fx.side === 0 ? Math.PI * (1 - p) : Math.PI;
      } else if (fx.type === "soulArc") {
        fx.mesh.position.lerpVectors(fx.startPos, fx.endPos, p);
        fx.mesh.position.y += Math.sin(p * Math.PI) * (fx.arcHeight || 1.8);
        const s = 1 - p * 0.4;
        fx.mesh.scale.setScalar(s);
        fx.mesh.material.opacity = 1 - p * 0.35;
      } else if (fx.type === "dyingDestroy") {
        if (p < 0.46) {
          const shakeP = p / 0.46;
          fx.mesh.position.set(
            fx.basePos.x + Math.sin(shakeP * 38) * 0.14,
            fx.basePos.y + shakeP * 0.65,
            fx.basePos.z + Math.cos(shakeP * 30) * 0.08
          );
          fx.mesh.rotation.x = -0.25 * shakeP;
          if (fx.mesh.userData.frontMat) {
            fx.mesh.userData.frontMat.emissive.setHex(0xff1e42);
            fx.mesh.userData.frontMat.emissiveIntensity = 0.2 + 0.65 * Math.abs(Math.sin(shakeP * 16));
          }
        } else {
          const dropP = (p - 0.46) / 0.54;
          fx.mesh.scale.setScalar(Math.max(0.02, 1 - dropP * 1.15));
          fx.mesh.rotation.x += dt * 7;
          fx.mesh.rotation.y += dt * 9;
        }
      } else if (fx.type === "targetReticle") {
        fx.mesh.rotation.z += dt * 3.2;
        const pulse = 1 + Math.sin(p * Math.PI * 4) * 0.08;
        const s = (1.6 - Math.min(1, p * 3) * 0.6) * pulse;
        fx.mesh.scale.set(s, s, 1);
        fx.mesh.material.opacity = p > 0.75 ? (1 - p) / 0.25 : 0.95;
      } else if (fx.type === "targetCone") {
        fx.mesh.position.y = fx.baseY - Math.min(1, p * 3) * 0.7 + Math.sin(p * Math.PI * 6) * 0.06;
        fx.mesh.rotation.y += dt * 4;
        fx.mesh.material.opacity = p > 0.75 ? (1 - p) / 0.25 : 0.95;
      } else if (fx.type === "counterBurst") {
        const s = 1 + p * 2.4;
        fx.mesh.scale.setScalar(s);
        fx.mesh.position.y = 0.35 + p * 0.9;
        fx.mesh.material.opacity = (1 - p) * 0.9;
      } else if (fx.type === "vortexRing") {
        const s = 0.8 + Math.sin(p * Math.PI) * 1.4;
        fx.mesh.scale.set(s, s, 1);
        fx.mesh.rotation.z += dt * 6.5;
        fx.mesh.material.opacity = (1 - p) * 0.92;
      } else if (fx.type === "dyingBanish") {
        const ease = p * p;
        fx.mesh.position.set(
          fx.basePos.x,
          fx.basePos.y + Math.sin(p * Math.PI) * 1.05 - ease * 0.35,
          fx.basePos.z
        );
        fx.mesh.rotation.y += dt * (8 + p * 16);
        fx.mesh.rotation.x = p * 0.7;
        fx.mesh.scale.setScalar(Math.max(0.02, (1 - ease) * 1.05));
      } else if (fx.type === "shard3d") {
        fx.mesh.position.addScaledVector(fx.vel, dt);
        fx.vel.y -= 9.5 * dt;
        if (fx.mesh.position.y < 0.08) {
          fx.mesh.position.y = 0.08;
          fx.vel.y = Math.abs(fx.vel.y) * 0.42;
        }
        fx.mesh.rotation.x += fx.rotVel.x * dt;
        fx.mesh.rotation.y += fx.rotVel.y * dt;
        fx.mesh.rotation.z += fx.rotVel.z * dt;
        const s = Math.max(0.05, 1 - p * 0.85);
        fx.mesh.scale.setScalar(s);
      }
    }

    this.renderer.render(this.scene, this.camera);
    requestAnimationFrame(() => this._animate());
  }

  destroy() {
    this.disposed = true;
    window.removeEventListener("resize", this._onResize);
    if (this.renderer?.domElement) {
      this.renderer.domElement.removeEventListener("mousemove", this._onMove);
      this.renderer.domElement.removeEventListener("mouseleave", this._onLeave);
      this.renderer.domElement.removeEventListener("mousedown", this._onDown);
      this.renderer.domElement.removeEventListener("click", this._onClick);
    }
    for (const key of this.deckShuffles.keys()) this._finishDeckShuffle(key);
    for (const tex of this.texCache.values()) tex.dispose();
    this.scene.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}
