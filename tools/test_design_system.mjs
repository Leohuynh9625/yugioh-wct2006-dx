import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

import { VALID_CARD_SIZES } from "../public/js/ui/card_render.js";
import * as uiKit from "../public/js/ui/ui_kit.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function walkFiles(dir, exts, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "vendor" || entry.name === "assets") continue;
      walkFiles(full, exts, out);
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

// 1. Core Design System artifacts & AGENTS.md contract exist
{
  const required = [
    "DESIGN.md",
    "AGENTS.md",
    "public/css/design_system.css",
    "public/js/ui/ui_kit.js",
    "public/ui-kit.html",
    "public/js/ui_kit_page.js",
  ];
  for (const rel of required) {
    assert.ok(fs.existsSync(path.join(rootDir, rel)), `Missing required Design System file: ${rel}`);
  }
  const agentsText = fs.readFileSync(path.join(rootDir, "AGENTS.md"), "utf8");
  assert.ok(agentsText.includes("DESIGN.md"), "AGENTS.md must reference DESIGN.md");
  assert.ok(agentsText.includes("ui_kit.js"), "AGENTS.md must reference ui_kit.js");
  assert.ok(agentsText.includes("test_design_system.mjs"), "AGENTS.md must list test_design_system.mjs");
  console.log("[PASS] 1. Core Design System files & AGENTS.md contract verified");
}

// 2. HTML entrypoints load design_system.css & Title Menu links DX · UI KIT
{
  for (const htmlRel of ["public/index.html", "public/ui-kit.html"]) {
    const html = fs.readFileSync(path.join(rootDir, htmlRel), "utf8");
    assert.ok(html.includes('/css/design_system.css'), `${htmlRel} must load /css/design_system.css`);
  }
  const mainJs = fs.readFileSync(path.join(rootDir, "public/js/main.js"), "utf8");
  assert.ok(mainJs.includes('href="/ui-kit.html"'), "Title Menu must expose DX · UI KIT link (/ui-kit.html)");
  console.log("[PASS] 2. index.html, ui-kit.html stylesheet wiring & DX · UI KIT entry verified");
}

// 3. ui_kit.js exports cleanly in Node.js (zero top-level DOM crashes) & VALID_CARD_SIZES contract
{
  assert.deepEqual([...VALID_CARD_SIZES], ["hand", "grid", "showcase"]);
  for (const fn of ["openGameModal", "openConfirmModal", "openEquipDeckModal", "createDeckStripRow", "closeAllGameModals"]) {
    assert.equal(typeof uiKit[fn], "function", `ui_kit.js must export ${fn}()`);
  }
  console.log("[PASS] 3. ui_kit.js exports & VALID_CARD_SIZES contract verified");
}

// 4. Static audit across public/ HTML & JS:
//    - Zero native <select> elements
//    - Every createHdCard(..., { size: "..." }) literal uses VALID_CARD_SIZES
//    - Zero raw game-modal templates bypassing ui_kit.js
{
  const jsFiles = walkFiles(path.join(rootDir, "public/js"), [".js"]);
  const htmlFiles = walkFiles(path.join(rootDir, "public"), [".html"]);

  for (const file of [...htmlFiles, ...jsFiles]) {
    const rel = path.relative(rootDir, file).replace(/\\/g, "/");
    const src = fs.readFileSync(file, "utf8");
    const codeOnly = file.endsWith(".js")
      ? src.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "")
      : src;

    // Zero native <select> chrome
    assert.ok(!/<select[\s>]/i.test(codeOnly), `Forbidden native <select> element found in ${rel}`);

    // Valid createHdCard size literals
    if (file.endsWith(".js")) {
      const cardCallRe = /createHdCard\s*\([^)]*\{[^}]*\bsize\s*:\s*["'`]([^"'`]+)["'`]/gs;
      for (const m of codeOnly.matchAll(cardCallRe)) {
        const sizeVal = m[1];
        assert.ok(
          VALID_CARD_SIZES.includes(sizeVal),
          `Invalid createHdCard size "${sizeVal}" in ${rel} (allowed: ${VALID_CARD_SIZES.join(", ")})`,
        );
      }

      // Zero raw .game-modal templates outside ui_kit.js
      if (rel !== "public/js/ui/ui_kit.js") {
        assert.ok(
          !/<(?:div|section)\s+class=["'`][^"'`]*\bgame-modal\b/i.test(codeOnly),
          `Raw .game-modal HTML bypass found in ${rel} — use openGameModal() / openConfirmModal() from ui_kit.js`,
        );
      }
    }
  }
  console.log(`[PASS] 4. Audited ${htmlFiles.length} HTML & ${jsFiles.length} JS files (0 <select>, 100% valid card sizes, 0 raw .game-modal bypasses)`);
}

console.log("ALL DESIGN SYSTEM GUARD TESTS PASSED!");
