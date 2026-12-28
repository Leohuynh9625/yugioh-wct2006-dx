import assert from "node:assert/strict";
import { SpectatorCamera } from "../public/js/ui/spectator_camera.js";

for (const fps of [30, 60, 144]) for (const side of [1, -1]) {
  const from = { x: 4 * side, z: 1.8 * side };
  const to = { x: -4 * side, z: -1.8 * side };
  const cam = new SpectatorCamera();
  const advance = (start, ms) => {
    for (let i = 1; i <= Math.round(fps * ms / 1000); i++) {
      cam.tick(start + i * 1000 / fps, 1 / fps);
      assert.ok(cam.push >= 0 && cam.push <= .206);
      assert.ok(Math.abs(cam.x) < 1.5 && Math.abs(cam.z) < 1.9);
    }
  };
  cam.attack(from, to, 1, 0);
  cam.summon(from, 950, 0, true, 0);
  assert.equal(cam.shot, null);
  cam.setEnabled(true);
  cam.summon(from, 300, 0, false, 0);
  assert.equal(cam.shot, null);
  cam.summon(from, 1950, 1100, true, 0);
  advance(0, 900);
  assert.equal(cam.push, 0);
  advance(900, 500);
  assert.ok(cam.push > .18 && cam.x * side > 0 && cam.z * side > 0);
  cam.setEnabled(false);
  advance(1400, 700);
  assert.ok(cam.push < .001);
  cam.setEnabled(true);
  for (const speed of [.65, 1, 1.35]) {
    for (const target of [to, { x: 0, z: -5.85 * side }]) {
      cam.attack(from, target, speed, 0);
      advance(0, 270 * speed + 75);
      assert.ok(cam.push > .12 && cam.z * side < 0);
      advance(270 * speed + 75, 1300);
      assert.equal(cam.shot, null);
      assert.ok(cam.push < .001);
    }
  }
}
console.log("PASS DX spectator camera, both sides, direct attacks, pause, delayed summons, 3 speeds and 3 frame rates");
