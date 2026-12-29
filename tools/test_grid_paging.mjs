import assert from "node:assert/strict";
import { bindGridPaging } from "../public/js/ui/grid_paging.js";

let now = 0;
const original = globalThis.performance;
globalThis.performance = { now: () => now };

function setup(options) {
  let page = 0;
  const grid = {
    clientHeight: 400, scrollHeight: 1000, scrollTop: 0,
    addEventListener(type, fn) { assert.equal(type, "wheel"); this.handle = fn; },
  };
  bindGridPaging(grid, step => {
    if (page + step < 0 || page + step > 2) return false;
    page += step;
    grid.scrollHeight = page === 2 ? 300 : 1000;
    return true;
  }, options);
  function wheel(deltaY, delay = 400, props = {}) {
    now += delay;
    let prevented = false;
    grid.handle({ deltaY, deltaX: 0, preventDefault() { prevented = true; }, ...props });
    grid.scrollTop = Math.min(grid.scrollTop, Math.max(0, grid.scrollHeight - grid.clientHeight));
    return [page, grid.scrollTop, prevented];
  }
  return { grid, wheel };
}

try {
  const { grid, wheel } = setup();
  assert.deepEqual(wheel(-100), [0, 0, true]);
  grid.scrollTop = 450;
  assert.deepEqual(wheel(200), [0, 450, false]);
  grid.scrollTop = 600;
  assert.deepEqual(wheel(5, 15), [0, 600, true]);
  assert.deepEqual(wheel(100), [1, 0, true]);
  assert.deepEqual(wheel(-100), [0, 600, true]);
  assert.deepEqual(wheel(100), [1, 0, true]);
  grid.scrollTop = 599.6;
  assert.deepEqual(wheel(100), [2, 0, true]);
  assert.deepEqual(wheel(100), [2, 0, true]);
  assert.deepEqual(wheel(-100), [1, 600, true]);

  let blocked = true, shifted = false;
  const deck = setup({ fixed: true, blocked: () => blocked, onShiftWheel: () => shifted = true });
  assert.equal(deck.wheel(100)[0], 0);
  blocked = false;
  for (const props of [{ ctrlKey: true }, { shiftKey: true }, { deltaX: 200 }])
    assert.deepEqual(deck.wheel(100, 400, props), [0, 0, false]);
  assert.ok(shifted);
  assert.equal(deck.wheel(100)[0], 1);
  for (let n = 0; n < 25; n++) assert.equal(deck.wheel(10, 20)[0], 1);
  assert.equal(deck.wheel(100)[0], 2);
  assert.equal(deck.wheel(-100)[0], 1);
  console.log("Grid paging tests passed");
} finally {
  globalThis.performance = original;
}
