// Shared packs are documented in public/assets/arenas/README.md.
export const ARENA_MODES = ["AUTO", "CLASSIC", "STATIC", "ANIMATED"];
export const ARENA_PACKS = [
  {
    id: "glitch",
    bosses: ["cpu_t6_glitch_phantom"],
    portrait: "portrait-frame.jpg",
    mask: "portrait-mask.svg",
    frame: "board-frame.jpg",
    // Sample inside the metal rails, away from the green opening.
    frameInset: [178 / 2496, 25 / 1664],
    rim: [0x22ebff, 0xd04aff],
  },
  {
    id: "shadow",
    bosses: [
      "cpu_t4_yubel",
      "cpu_t1_panik",
      "cpu_t1_bonz",
      "cpu_t1_rebecca_hawkins",
      "cpu_vampire",
      "cpu_t2_leon_von_schroeder",
      "cpu_t3_sora_perse",
      "cpu_t6_quattro",
    ],
    // Sample inside the iron/obsidian rails of the 2136x1424 PNG (derived from 2496x1664).
    frameInset: [185 / 2496, 31 / 1664],
    rim: [0x7c9cff, 0xb855ff],
  },
  {
    id: "egypt",
    bosses: [
      "cpu_t4_ishizu_ishtar",
      "cpu_t2_odion",
      "cpu_t4_solomon_muto",
      "cpu_t5_trey",
      "cpu_t2_paradox_brothers",
      "cpu_t3_jim_crocodile_cook",
    ],
    // Sample inside the sandstone/gold rails of the 2136x1424 PNG (derived from 2496x1664).
    frameInset: [185 / 2496, 31 / 1664],
    rim: [0x2dd4bf, 0xe5b84b],
  },
  {
    id: "inferno",
    bosses: [
      "cpu_t3_axel_brodie",
      "cpu_t6_soulburner",
      "cpu_t5_jack",
      "cpu_t5_kalin_kessler",
      "cpu_t2_joey",
    ],
    // Sample inside the volcanic iron/bronze rails of the 2136x1424 PNG (derived from 2496x1664).
    frameInset: [185 / 2496, 31 / 1664],
    rim: [0xf97316, 0xf59e0b],
  },
  {
    id: "dragon",
    bosses: [
      "cpu_dragonmaster",
      "cpu_t6_blue_eyes_chaos",
      "cpu_t1_mokuba_kaiba",
      "cpu_t3_jesse_anderson",
      "cpu_t5_yugo",
    ],
    // Sample inside the frost-silver/marble rails of the 2136x1424 PNG (derived from 2496x1664).
    frameInset: [186 / 2496, 31 / 1664],
    rim: [0x7dd3fc, 0x2563eb],
  },
  {
    id: "ocean",
    bosses: [
      "cpu_t1_mako",
      "cpu_t4_dartz",
      "cpu_t5_shark",
      "cpu_t2_bastion_misawa",
    ],
    // Sample inside the sea-bronze/aquamarine marble rails of the 2136x1424 PNG (derived from 2496x1664).
    frameInset: [185 / 2496, 31 / 1664],
    rim: [0x22d3ee, 0x1d4ed8],
  },
  {
    id: "cyber_factory",
    bosses: [
      "cpu_cyber",
      "cpu_t6_cyber_infinity",
      "cpu_t3_crowler",
      "cpu_t3_keith",
      "cpu_t1_tristan_taylor",
      "cpu_t1_syrus_truesdale",
      "cpu_t2_alister",
      "cpu_t5_anna_kaboom",
      "cpu_t6_aporia",
    ],
    // Sample inside the wider machined-steel/brass capacitor rails of cyber_factory board-frame.
    frameInset: [412 / 2496, 33 / 1664],
    rim: [0x38bdf8, 0xf59e0b],
  },
  {
    id: "forest",
    bosses: [
      "cpu_kuriboh",
      "cpu_t1_weevil",
      "cpu_t1_rex",
      "cpu_t1_chumley_huffington",
      "cpu_t3_tyranno_hassleberry",
      "cpu_t5_akiza_izinski",
      "cpu_t6_yuri",
      "cpu_t6_spectre",
    ],
    frameInset: [185 / 2496, 31 / 1664],
    rim: [0x4ade80, 0xd97706],
  },
  {
    id: "celestial",
    bosses: [
      "cpu_t1_tea_gardner",
      "cpu_t1_serenity_wheeler",
      "cpu_t2_mai",
      "cpu_t3_alexis_rhodes",
      "cpu_t3_zigfried_von_schroeder",
      "cpu_t4_noah_kaiba",
      "cpu_t4_sartorius_kumar",
      "cpu_t4_adrian_gecko",
    ],
    frameInset: [185 / 2496, 31 / 1664],
    rim: [0xfef08a, 0x93c5fd],
  },
  {
    id: "colosseum",
    bosses: [
      "cpu_hero",
      "cpu_t3_jaden",
      "cpu_t4_aster",
      "cpu_t3_rafael",
      "cpu_t3_chazz_princeton",
      "cpu_t5_shay_obsidian",
      "cpu_t6_the_gore",
    ],
    frameInset: [185 / 2496, 30 / 1664],
    rim: [0xef4444, 0xfbbf24],
  },
  {
    id: "arcane",
    bosses: [
      "cpu_darkmagus",
      "cpu_t2_arkana",
      "cpu_copycat",
      "cpu_t1_duke_devlin",
      "cpu_t2_johnny_steps",
      "cpu_t4_yugi_muto",
    ],
    frameInset: [185 / 2496, 31 / 1664],
    rim: [0xa78bfa, 0x38bdf8],
  },
  {
    id: "neo_city",
    bosses: [
      "cpu_playmaker_link",
      "cpu_t6_firewall_singularity",
      "cpu_t5_revolver",
      "cpu_t6_ghost_gal",
      "cpu_t5_blue_angel",
      "cpu_t5_crow_hogan",
      "cpu_t2_espa_roba",
      "cpu_yusei_synchro",
    ],
    frameInset: [186 / 2496, 32 / 1664],
    rim: [0x06b6d4, 0xf43f5e],
  },
  {
    id: "cosmic",
    bosses: [
      "cpu_t5_kite",
      "cpu_t6_cosmic_quasar",
      "cpu_yuma_xyz",
      "cpu_yuya_pendulum",
      "cpu_t6_z_one",
      "cpu_t3_celina",
    ],
    // Sample inside the wider astral-brass/obsidian orbital rails of cosmic board-frame.
    frameInset: [413 / 2496, 80 / 1664],
    rim: [0x818cf8, 0xc084fc],
  },
  {
    id: "shadow_realm",
    bosses: [
      "cpu_t2_pegasus",
      "cpu_t4_bakura",
      "cpu_t2_lumis_umbra",
      "cpu_t2_strings",
      "cpu_t4_kagemaru",
      "cpu_goat",
      "cpu_sangan",
    ],
    // Sample inside the obsidian/gold eye-rune rails of shadow_realm board-frame.
    frameInset: [246 / 2496, 34 / 1664],
    rim: [0xa855f7, 0xd97706],
  },
  {
    id: "divine_apocalypse",
    bosses: [
      "cpu_t4_marik",
      "cpu_t4_marik_ishtar",
      "cpu_horus",
      "cpu_monarchs",
    ],
    // Sample inside the solar-gold/lightning rails of divine_apocalypse board-frame.
    frameInset: [186 / 2496, 86 / 1664],
    rim: [0xf59e0b, 0x3b82f6],
  },
  {
    id: "eternal_throne",
    bosses: [
      "cpu_chaos",
      "cpu_t6_master_of_chaos",
      "cpu_t6_emperor_eclipse",
      "cpu_t6_declan_akaba",
    ],
    // Sample inside the obsidian/sovereign-gold rails of eternal_throne board-frame.
    frameInset: [186 / 2496, 33 / 1664],
    rim: [0xfde68a, 0xdc2626],
  },
];

export function arenaMode(value) {
  return ARENA_MODES.includes(value) ? value : "AUTO";
}

export function resolveArenaTheme(opponent, duelMode, preference, packs = ARENA_PACKS) {
  const mode = arenaMode(preference);
  if (!opponent || duelMode === "puzzle" || mode === "CLASSIC") return null;
  const bossId = opponent.isGlitchBoss ? "cpu_t6_glitch_phantom" : opponent.bossId || opponent.id;
  const pack = packs.find(p => p.bosses.includes(bossId));
  if (!pack) return null;
  const file = name => name ? "/assets/arenas/" + pack.id + "/" + name : null;
  const { background = "background.jpg", video = "loop.mp4", portrait = "portrait-frame.png",
    frame = "board-frame.png", surface = "board-surface.jpg" } = pack;
  return {
    id: pack.id, mode, background: file(background),
    video: mode === "STATIC" ? null : file(video),
    portrait: file(portrait), mask: file(pack.mask),
    frame: file(frame), surface: file(surface),
    frameInset: pack.frameInset ?? [162 / 2136, 30 / 1416],
    rim: pack.rim ?? [0x80ddff, 0x80ddff],
  };
}

export function mountArenaTheme(viewport, theme) {
  if (!theme) return null;
  viewport.dataset.arena = theme.id;
  const url = file => 'url("' + file + '")';
  if (theme.background) viewport.style.setProperty("--arena-backdrop", url(theme.background) + " center top / cover no-repeat");
  if (theme.portrait) viewport.style.setProperty("--arena-portrait", url(theme.portrait));
  if (theme.mask) viewport.style.setProperty("--arena-mask", url(theme.mask));
  if (!theme.video) return null;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const video = document.createElement("video");
  video.className = "arena-backdrop-video";
  video.preload = "auto";
  video.muted = video.loop = video.playsInline = true;
  video.disablePictureInPicture = true;
  video.setAttribute("aria-hidden", "true");
  viewport.prepend(video);

  // Glitch is already smooth. For the other packs, let the board's animation
  // clock blend the decoded frames instead of presenting each jump at 24 Hz.
  let canvas, context, lastPaint;
  let active = false;
  if (theme.id !== "glitch") {
    canvas = document.createElement("canvas");
    context = canvas.getContext("2d", { alpha: false });
    if (context) {
      canvas.className = video.className;
      canvas.setAttribute("aria-hidden", "true");
      viewport.prepend(canvas);
    }
  }
  function paint(now) {
    if (!active || !context || video.readyState < 2 || !video.videoWidth) return;
    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      lastPaint = undefined;
    }
    // A time-based weight keeps the smoothing consistent across refresh rates.
    context.globalAlpha = lastPaint == null ? 1 : 1 - Math.exp(-Math.min(now-lastPaint, 45)/92);
    context.drawImage(video, 0, 0);
    if (lastPaint == null) canvas.classList.add("is-playing");
    lastPaint = now;
  }
  const showStill = () => {
    active = false;
    lastPaint = undefined;
    canvas?.classList.remove("is-playing");
    video.classList.remove("is-playing");
  };
  function syncPlayback() {
    if (document.hidden || (theme.mode === "AUTO" && motion.matches)) {
      video.pause();
      showStill();
      return;
    }
    // Refresh cached arena files when the installed loop set changes.
    if (!video.src) video.src = theme.video.endsWith("/loop.mp4") ? theme.video + "?v=source24-1" : theme.video;
    video.play().catch(showStill);
  }
  video.onplaying = () => {
    if (document.hidden || (theme.mode === "AUTO" && motion.matches)) return;
    active = true;
    if (!context) video.classList.add("is-playing");
  };
  video.onerror = showStill;
  document.addEventListener("visibilitychange", syncPlayback);
  motion.addEventListener("change", syncPlayback);
  syncPlayback();
  function stop() {
    showStill();
    video.onplaying = video.onerror = null;
    document.removeEventListener("visibilitychange", syncPlayback);
    motion.removeEventListener("change", syncPlayback);
    video.pause();
    video.removeAttribute("src");
    video.load();
    video.remove();
    canvas?.remove();
  }
  stop.paint = paint;
  return stop;
}
