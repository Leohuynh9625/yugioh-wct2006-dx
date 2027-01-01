import { bgm, sfx } from "../audio.js";
import { ARENA_MODES, arenaMode } from "./arena_theme.js";
import { openGameModal } from "./ui_kit.js";

const musicLevels = [0, 0.25, 0.45, 0.7, 1];
const sfxLevels = [0, 0.25, 0.45, 0.65, 1];

function options(label, attribute, values, selected, format) {
  return `<div class="game-tab-strip" role="group" aria-label="${label}">
    ${values.map(value => `<button type="button" class="gtab ${value === selected ? "active" : ""}"
      ${attribute}="${value}" aria-pressed="${value === selected}">${format(value)}</button>`).join("")}
  </div>`;
}

export function arenaControls(settings) {
  return options("Duel arena", "data-arena-mode", ARENA_MODES, arenaMode(settings?.arenaMode), value => value);
}

export function musicControls(settings) {
  const volume = settings?.duelBgm === false ? 0 : settings?.musicVolume ?? 0.45;
  return volumeControls("Background music", "data-bgmvol", musicLevels, volume);
}

export function sfxControls(settings) {
  return volumeControls("Sound effects", "data-sfxvol", sfxLevels, settings?.sfxVolume ?? 0.65);
}

function zoneOutlineControls(settings) {
  const show = settings?.showZoneOutlines !== false;
  return options("Card zone frames", "data-zone-outlines", [true, false], show, value => value ? "SHOW" : "HIDE");
}

function volumeControls(label, attribute, volumes, volume) {
  const selected = volumes.reduce((a, b) => Math.abs(volume - a) <= Math.abs(volume - b) ? a : b);
  return options(label, attribute, volumes, selected, value => value ? value * 100 + "%" : "OFF");
}

export function bindDuelSettings(root, profile, saveProfile, onArenaChange, onZoneOutlinesChange) {
  for (const btn of root.querySelectorAll("[data-arena-mode], [data-zone-outlines], [data-bgmvol], [data-sfxvol]")) {
    btn.addEventListener("click", async () => {
      const settings = profile.settings ??= {};
      if (btn.dataset.arenaMode) {
        settings.arenaMode = btn.dataset.arenaMode;
        onArenaChange?.(settings.arenaMode);
      } else if (btn.dataset.zoneOutlines !== undefined) {
        settings.showZoneOutlines = btn.dataset.zoneOutlines === "true";
        onZoneOutlinesChange?.(settings.showZoneOutlines);
      } else if (btn.dataset.sfxvol !== undefined) {
        settings.sfxVolume = Number(btn.dataset.sfxvol);
        sfx.setVolume(settings.sfxVolume);
      } else {
        const volume = Number(btn.dataset.bgmvol);
        settings.duelBgm = volume > 0;
        if (settings.duelBgm) {
          settings.musicVolume = volume;
          bgm.setVolume(volume);
        }
        bgm.setEnabled(settings.duelBgm);
      }
      for (const option of btn.parentElement.querySelectorAll("button")) {
        option.classList.toggle("active", option === btn);
        option.setAttribute("aria-pressed", String(option === btn));
      }
      sfx.click();
      await saveProfile();
    });
  }
}

export function openDuelSettings(profile, saveProfile, onArenaChange, onZoneOutlinesChange) {
  const modal = openGameModal({
    title: "Duel Settings",
    extraClass: "duel-settings",
    append: true,
    closeOnBackdrop: true,
    bodyHtml: `<div class="dx-modal-scroll">
      <div class="setting-row setting-row-col">
        <h4>DUEL ARENA</h4>
        ${arenaControls(profile.settings)}
        <p>Auto follows the opponent and your motion settings. Animated uses video when available.</p>
      </div>
      <div class="setting-row setting-row-col">
        <h4>CARD ZONE FRAMES</h4>
        ${zoneOutlineControls(profile.settings)}
        <p>Show or hide resting card slot outlines on the 3D board.</p>
      </div>
      <div class="setting-row setting-row-col">
        <h4>BACKGROUND MUSIC</h4>
        ${musicControls(profile.settings)}
      </div>
      <div class="setting-row setting-row-col">
        <h4>SOUND EFFECTS (SFX)</h4>
        ${sfxControls(profile.settings)}
        ${sfx.muted ? "<p>Game audio is muted.</p>" : ""}
      </div>
    </div>`,
    footerHtml: '<button type="button" class="blade-btn blade-gold">DONE</button>',
  });
  bindDuelSettings(modal.dialog, profile, saveProfile, onArenaChange, onZoneOutlinesChange);
  const done = modal.dialog.querySelector(".modal-footer button");
  done.addEventListener("click", () => modal.close());
  done.focus({ preventScroll: true });
  return modal;
}
