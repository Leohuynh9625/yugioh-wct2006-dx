/**
 * Universal Yu-Gi-Oh! Deck Importer & Exporter (.ydk, ydke://, plain-text lists).
 * Resolves deck passcodes locally without changing inventory or engine IDs.
 */

import { deckCode, releaseCodes } from "./card_codes.js";

export function normalizeCardName(str) {
  return String(str || "")
    .replace(/[’‘`]/g, "'")
    .replace(/[“”]/g, '"')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function cleanNameQuery(str) {
  return String(str || "")
    .replace(/[’‘`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

export function buildDeckResolver(cards, passcodeAliases = null) {
  const byId = new Map();
  const byArtId = new Map();
  const byNameLower = new Map();
  const byNameNorm = new Map();

  const indexName = (raw, card) => {
    if (!raw) return;
    const low = cleanNameQuery(raw).toLowerCase();
    if (low && !byNameLower.has(low)) byNameLower.set(low, card);
    const norm = normalizeCardName(raw);
    if (norm && !byNameNorm.has(norm)) byNameNorm.set(norm, card);
  };

  for (const c of cards || []) {
    if (!c || c.isToken || c.frameType === "token") continue;
    const idNum = Number(c.id || 0);
    if (idNum > 0 && !byId.has(idNum)) byId.set(idNum, c);

    const artNum = Number(c.artId || 0);
    if (artNum > 0 && !byArtId.has(artNum)) byArtId.set(artNum, c);

    indexName(c.name, c);
    indexName(c.romName, c);
  }

  for (const c of cards || []) {
    if (!c || c.isToken || c.frameType === "token") continue;
    indexName(c.altName, c);
    if (Array.isArray(c.altNames)) {
      for (const alt of c.altNames) indexName(alt, c);
    }
  }

  // Direct catalog IDs always win. Also support older saves exported before
  // an earlier updater replaced a temporary ID with its final passcode, plus
  // updater-synced beta_id / alternate-art passcode aliases.
  const aliases = new Map();
  for (const card of byId.values()) {
    const code = deckCode(card);
    if (code && !byId.has(code) && !byArtId.has(code)) {
      aliases.set(code, aliases.has(code) ? null : card);
    }
  }
  for (const [oldId, code, name] of releaseCodes) {
    const released = byId.get(code);
    if (released?.name === name && !byId.has(oldId) && !byArtId.has(oldId)) aliases.set(oldId, released);
  }
  if (passcodeAliases && typeof passcodeAliases === "object") {
    for (const [rawExt, rawTarget] of Object.entries(passcodeAliases)) {
      const extCode = Number(rawExt);
      const targetCode = Number(rawTarget);
      if (!Number.isFinite(extCode) || extCode <= 0 || !Number.isFinite(targetCode) || targetCode <= 0) continue;
      if (byId.has(extCode) || byArtId.has(extCode) || aliases.has(extCode)) continue;
      const target = byId.get(targetCode) || byArtId.get(targetCode) || aliases.get(targetCode);
      if (target) aliases.set(extCode, target);
    }
  }

  function resolveByName(rawName) {
    const cleaned = cleanNameQuery(rawName);
    if (!cleaned) return null;
    const byLow = byNameLower.get(cleaned.toLowerCase());
    if (byLow) return byLow;
    const norm = normalizeCardName(cleaned);
    if (norm && byNameNorm.has(norm)) return byNameNorm.get(norm);
    return null;
  }

  function resolveByCode(code, ocgCardsMap = null) {
    const num = Number(code);
    if (!Number.isFinite(num) || num <= 0) return null;
    if (byId.has(num)) return byId.get(num);
    if (byArtId.has(num)) return byArtId.get(num);
    if (aliases.get(num)) return aliases.get(num);
    if (ocgCardsMap) {
      const entry = ocgCardsMap[String(num)];
      if (entry) {
        if (entry.name) {
          const byN = resolveByName(entry.name);
          if (byN) return byN;
        }
        const alias = Number(entry.alias || 0);
        if (alias > 0) {
          const aliasEntry = ocgCardsMap[String(alias)];
          const sameCardName =
            !entry.name ||
            !aliasEntry?.name ||
            normalizeCardName(entry.name) === normalizeCardName(aliasEntry.name);
          if (sameCardName) {
            if (byId.has(alias)) return byId.get(alias);
            if (byArtId.has(alias)) return byArtId.get(alias);
            if (aliases.get(alias)) return aliases.get(alias);
          }
        }
      }
    }
    return null;
  }

  return { byId, byArtId, resolveByCode, resolveByName };
}

function decodeBase64Uint32Array(b64Chunk) {
  const clean = String(b64Chunk || "").trim().replace(/-/g, "+").replace(/_/g, "/");
  if (!clean) return [];
  const pad = clean.length % 4;
  const padded = pad ? clean + "=".repeat(4 - pad) : clean;
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const out = [];
  for (let off = 0; off + 4 <= bytes.length; off += 4) {
    const code = view.getUint32(off, true);
    if (code > 0) out.push(code);
  }
  return out;
}

export function decodeYdkeUri(uri) {
  const m = String(uri || "").match(/ydke:\/\/([^\s]+)/i);
  if (!m) return null;
  const parts = m[1].split("!");
  try {
    return {
      mainCodes: decodeBase64Uint32Array(parts[0] || ""),
      extraCodes: decodeBase64Uint32Array(parts[1] || ""),
      sideCodes: decodeBase64Uint32Array(parts[2] || ""),
    };
  } catch {
    return null;
  }
}

const SECTION_HEADER_RE =
  /^(?:main|extra|side)(?:\s*deck)?(?:\s*\(\d+\)|\s+\d+\s*(?:cards?)?)?\s*:?$|^(?:monsters?|spells?|traps?|fusion|synchro|xyz|link|pendulum|ritual)(?:\s+(?:cards?|monsters?|spells?|traps?))?(?:\s*\(\d+\)|\s+\d+)?\s*:?$|^total(?:\s+cards?)?\s*:?\s*\d*$|^[=\-_*]{3,}.*$/i;

const SIDE_HEADER_RE = /^(?:!side\b|side(?:\s*deck)?(?:\s*\(\d+\)|\s+\d+\s*(?:cards?)?)?\s*:?)$/i;
const MAIN_OR_EXTRA_HEADER_RE = /^(?:!main\b|#main\b|#extra\b|(?:main|extra)(?:\s*deck)?(?:\s*\(\d+\)|\s+\d+\s*(?:cards?)?)?\s*:?)$/i;

export function parseDeckInput(rawText, resolver, ocgCardsMap = null) {
  const raw = String(rawText || "").trim();
  const mainIds = [];
  const fusionIds = [];
  const sideIds = [];
  const copyCounts = new Map();
  const notFound = [];
  const notFoundSeen = new Set();
  const unresolvedCodes = [];
  const unresolvedSeen = new Set();

  let cappedCopies = 0;
  let trimmedMain = 0;
  let trimmedExtra = 0;
  let trimmedSide = 0;

  const pushCard = (card, qty = 1) => {
    const ft = (card.frameType || "").toLowerCase();
    const isExtra = Boolean(card.isExtra) || ["fusion", "synchro", "xyz", "link"].includes(ft);
    for (let i = 0; i < qty; i++) {
      const cur = copyCounts.get(card.id) || 0;
      if (cur >= 3) {
        cappedCopies++;
        continue;
      }
      if (isExtra) {
        if (fusionIds.length >= 15) {
          trimmedExtra++;
          continue;
        }
        fusionIds.push(card.id);
      } else {
        if (mainIds.length >= 60) {
          trimmedMain++;
          continue;
        }
        mainIds.push(card.id);
      }
      copyCounts.set(card.id, cur + 1);
    }
  };

  const pushSideCard = (card, qty = 1) => {
    for (let i = 0; i < qty; i++) {
      const cur = copyCounts.get(card.id) || 0;
      if (cur >= 3) {
        cappedCopies++;
        continue;
      }
      if (sideIds.length >= 15) {
        trimmedSide++;
        continue;
      }
      sideIds.push(card.id);
      copyCounts.set(card.id, cur + 1);
    }
  };

  const recordNotFound = (label, codeNum = null) => {
    const key = String(label).trim();
    if (key && !notFoundSeen.has(key)) {
      notFoundSeen.add(key);
      notFound.push(key);
    }
    if (codeNum && !unresolvedSeen.has(codeNum)) {
      unresolvedSeen.add(codeNum);
      unresolvedCodes.push(codeNum);
    }
  };

  const buildResult = (format) => ({
    format,
    mainIds,
    fusionIds,
    sideIds,
    mainCount: mainIds.length,
    extraCount: fusionIds.length,
    sideCount: sideIds.length,
    sideSkipped: trimmedSide,
    trimmedSide,
    notFound,
    unresolvedCodes,
    cappedCopies,
    trimmedMain,
    trimmedExtra,
  });

  if (!raw) {
    return buildResult("TEXT");
  }

  // 1. Check for YDKE URI
  const ydkeMatch = raw.match(/ydke:\/\/\S+/i);
  if (ydkeMatch) {
    const decoded = decodeYdkeUri(ydkeMatch[0]);
    if (decoded) {
      for (const code of [...decoded.mainCodes, ...decoded.extraCodes]) {
        const card = resolver.resolveByCode(code, ocgCardsMap);
        if (card) pushCard(card, 1);
        else recordNotFound(`#${code}`, code);
      }
      for (const code of decoded.sideCodes || []) {
        const card = resolver.resolveByCode(code, ocgCardsMap);
        if (card) pushSideCard(card, 1);
        else recordNotFound(`#${code}`, code);
      }
      return buildResult("YDKE");
    }
  }

  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const nonComment = lines.filter((l) => !l.startsWith("#") && !l.startsWith("!"));
  const codeLines = nonComment.filter((l) => /^\d{4,10}$/.test(l));
  const hasYdkMarkers = lines.some((l) => /^(#main|#extra|!side|#created by)/i.test(l));
  const isYdk = hasYdkMarkers || (nonComment.length > 0 && codeLines.length / nonComment.length >= 0.6);

  // 2. YDK Passcode Format
  if (isYdk) {
    let section = "main";
    for (const line of lines) {
      if (/^#main\b/i.test(line)) { section = "main"; continue; }
      if (/^#extra\b/i.test(line)) { section = "extra"; continue; }
      if (/^!side\b/i.test(line)) { section = "side"; continue; }
      if (line.startsWith("#") || line.startsWith("//")) continue;
      if (!/^\d{4,10}$/.test(line)) continue;
      const code = Number(line);
      const card = resolver.resolveByCode(code, ocgCardsMap);
      if (card) {
        if (section === "side") pushSideCard(card, 1);
        else pushCard(card, 1);
      } else {
        recordNotFound(`#${code}`, code);
      }
    }
    return buildResult("YDK");
  }

  // 3. Plain-Text Decklist Format
  let inSide = false;
  for (const rawLine of lines) {
    if (rawLine.startsWith("#") || rawLine.startsWith("//")) {
      if (/^#?(?:!side)\b/i.test(rawLine)) inSide = true;
      continue;
    }

    let line = rawLine
      .replace(/^[\u2022\u00b7\u25aa\-\*]+\s*/, "")
      .replace(/^\d{1,2}[.)]\s+(?=\d{1,2}\s*[x×\*]|[a-zA-Z])/, "")
      .trim();
    if (!line) continue;

    if (SIDE_HEADER_RE.test(line)) {
      inSide = true;
      continue;
    }
    if (MAIN_OR_EXTRA_HEADER_RE.test(line)) {
      inSide = false;
      continue;
    }
    if (SECTION_HEADER_RE.test(line)) {
      continue;
    }

    if (/^\d{4,10}$/.test(line)) {
      const code = Number(line);
      const card = resolver.resolveByCode(code, ocgCardsMap);
      if (card) {
        if (inSide) pushSideCard(card, 1);
        else pushCard(card, 1);
      } else {
        recordNotFound(`#${code}`, code);
      }
      continue;
    }

    let qty = 1;
    let namePart = line;

    const leadMult = line.match(/^(\d{1,2})\s*[x×\*]\s+(.+)$/i);
    const leadXFirst = !leadMult ? line.match(/^[x×]\s*(\d{1,2})\s+(.+)$/i) : null;
    const trailMult = (!leadMult && !leadXFirst) ? line.match(/^(.+?)\s+[x×\*]\s*(\d{1,2})$/i) : null;
    const trailParen = (!leadMult && !leadXFirst && !trailMult) ? line.match(/^(.+?)\s*\(\s*(\d{1,2})\s*\)$/) : null;

    if (leadMult) {
      qty = Math.max(1, Math.min(3, Number(leadMult[1])));
      namePart = leadMult[2];
    } else if (leadXFirst) {
      qty = Math.max(1, Math.min(3, Number(leadXFirst[1])));
      namePart = leadXFirst[2];
    } else if (trailMult) {
      qty = Math.max(1, Math.min(3, Number(trailMult[2])));
      namePart = trailMult[1];
    } else if (trailParen) {
      qty = Math.max(1, Math.min(3, Number(trailParen[2])));
      namePart = trailParen[1];
    } else {
      const bareLead = line.match(/^([1-3])\s+(.+)$/);
      if (bareLead && !resolver.resolveByName(line)) {
        qty = Number(bareLead[1]);
        namePart = bareLead[2];
      }
    }

    // Strip optional trailing inline set/code annotations if exact name misses
    let card = resolver.resolveByName(namePart);
    if (!card) {
      const stripped = namePart.replace(/\s+\[[A-Z0-9-]+\]$/i, "").trim();
      if (stripped !== namePart) card = resolver.resolveByName(stripped);
    }

    if (card) {
      if (inSide) pushSideCard(card, qty);
      else pushCard(card, qty);
    } else {
      recordNotFound(namePart);
    }
  }

  return buildResult("TEXT");
}

export function exportDeckToYdk(deck, byId) {
  const toCode = (id) => {
    const c = byId?.get(id);
    return deckCode(c) || id;
  };
  const lines = ["#created by Yu-Gi-Oh! WCT 2006 HD", "#main"];
  for (const id of deck?.mainIds || []) {
    lines.push(String(toCode(id)));
  }
  lines.push("#extra");
  for (const id of deck?.fusionIds || []) {
    lines.push(String(toCode(id)));
  }
  lines.push("!side");
  for (const id of deck?.sideIds || []) {
    lines.push(String(toCode(id)));
  }
  lines.push("");
  return lines.join("\n");
}
