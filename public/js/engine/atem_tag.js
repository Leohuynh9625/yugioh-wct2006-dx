/**
 * Pharaoh Atem TAG Takeover Engine
 * - Scope gating (hidden in Duel Puzzles, Glitch Boss, and Yami Yugi Tier VI Ceremonial Duel)
 * - Crisis Awakening detection (DSoD style)
 * - Finite Millennium Aura (Grit protects up to ATEM_MAX_FATAL_ROUNDS distinct lethal turns)
 *   Once exhausted or hopelessly deadlocked, the Millennium Puzzle shatters and fatal damage lands!
 * - True Yugi Comeback Escalation (no cheap fake Exodia auto-win):
 *     1) Deck-First + Destiny Draw (stacks best answer already in player's Deck)
 *     2) Yugi Signature Backup Package (board wipes + Red-Eyes Fusion -> Red-Eyes Dark Dragoon
 *        + BLS - Envoy / Mahad / iconic power spells to win cleanly in 1-3 turns)
 *     3) Puzzle Shatter (ATEM.active = false) -> genuine defeat with "Even Pharaoh Atem can't save you!"
 */

export const ATEM_MAX_FATAL_ROUNDS = 3;

export const ATEM_EXODIA_CODES = [33396948, 7902349, 70903634, 44519536, 8124921];

export const ATEM_DRAGOON_PACKAGE = Object.freeze({
  fusionSpell: 6172122, // Red-Eyes Fusion
  bossFusion: 37818794, // Red-Eyes Dark Dragoon
  matDarkMagician: 46986414, // Dark Magician (canonical OCG code)
  matRedEyes: 74677422, // Red-Eyes Black Dragon (canonical OCG code)
});

export const ATEM_MIRACLE_CODES = [
  // Exodia pieces (preloaded only in case player's OWN real deck runs Exodia)
  33396948, 7902349, 70903634, 44519536, 8124921,
  // Defense handtraps (finite Millennium Shield)
  19665973, // Battle Fader
  18964575, // Swift Scarecrow
  // Signature Yugi / Atem 1-card comeback package: Red-Eyes Fusion -> Red-Eyes Dark Dragoon
  6172122,  // Red-Eyes Fusion
  37818794, // Red-Eyes Dark Dragoon
  46986414, 46986420, // Dark Magician (canonical + alt art)
  74677422, 74677427, // Red-Eyes Black Dragon (canonical + alt art)
  // Iconic Yugi follow-ups & modern board breakers
  72989439, // Black Luster Soldier - Envoy of the Beginning
  71703785, // Palladium Oracle Mahad
  10000080, // The Winged Dragon of Ra - Sphere Mode
  102380,   // Lava Golem
  55063751, // Gameciel, the Sea Turtle Kaiju
  54693926, // Dark Ruler No More
  12580477, // Raigeki
  14532163, // Lightning Storm
  18144507, 18144506, // Harpie's Feather Duster (+ script alias)
  55144522, // Pot of Greed
  79571449, // Graceful Charity
  83764719, 83764718, // Monster Reborn (+ script alias)
  4031928,  // Change of Heart
  45986603, // Snatch Steal
  53129443, // Dark Hole
  24299458, // Forbidden Droplet
  82385847, // Dinowrestler Pankratops
  56747793, // United We Stand
  10000020, // Slifer the Sky Dragon
  10000000, // Obelisk the Tormentor
];

const DESTINY_BOARD_SWEEP_NAMES = new Set([
  "Raigeki",
  "Dark Hole",
  "Harpie's Feather Duster",
  "Heavy Storm",
  "Lightning Storm",
  "Mirror Force",
  "Torrential Tribute",
  "Evenly Matched",
  "Black Rose Dragon",
  "Judgment Dragon",
]);

const DESTINY_UTILITY_NAMES = new Set([
  "Red-Eyes Fusion",
  "Pot of Greed",
  "Graceful Charity",
  "Monster Reborn",
  "Change of Heart",
  "Snatch Steal",
  "Premature Burial",
  "Call of the Haunted",
  "Brain Control",
  "Dark Ruler No More",
  "Forbidden Droplet",
  "Mystical Space Typhoon",
  "Twin Twisters",
  "Cosmic Cyclone",
  "Book of Moon",
  "Solemn Judgment",
]);

function buildAtemMillenniumHookLua(coreP0 = 0, maxFatalRounds = ATEM_MAX_FATAL_ROUNDS) {
  const cp0 = coreP0 === 1 ? 1 : 0;
  const cp1 = 1 - cp0;
  return `
local ATEM_TP = ${cp0}
local ATEM_OPP = ${cp1}
ATEM = ATEM or {}
ATEM.active = true
ATEM.broken = false
ATEM.maxFatalSaves = ${maxFatalRounds}
ATEM.fatalSaves = ATEM.fatalSaves or 0
ATEM.lastFatalTurn = ATEM.lastFatalTurn or -1
ATEM.dragoonInjected = ATEM.dragoonInjected or false
ATEM.pendingDraw = ATEM.pendingDraw or nil
ATEM.pendingCmd = ATEM.pendingCmd or nil
ATEM.effects = ATEM.effects or {}

function ATEM.shatter()
  ATEM.active = false
  ATEM.broken = true
  ATEM.pendingDraw = nil
  ATEM.pendingCmd = nil
  for _, eff in ipairs(ATEM.effects) do
    if eff then eff:Reset() end
  end
  ATEM.effects = {}
  ATEM.installed = false
end

local function atemConsumeFatalSave()
  if not ATEM.active then return false end
  local curTurn = Duel.GetTurnCount()
  if curTurn == ATEM.lastFatalTurn then
    return true
  end
  if ATEM.fatalSaves >= ATEM.maxFatalSaves then
    ATEM.shatter()
    return false
  end
  ATEM.fatalSaves = ATEM.fatalSaves + 1
  ATEM.lastFatalTurn = curTurn
  return true
end

local function atemInjectDragoonPackage()
  if ATEM.dragoonInjected then return end
  ATEM.dragoonInjected = true
  -- Ensure Red-Eyes Dark Dragoon is in Extra Deck
  if not Duel.IsExistingMatchingCard(Card.IsCode, ATEM_TP, LOCATION_EXTRA + LOCATION_MZONE + LOCATION_GRAVE, 0, 1, nil, ${ATEM_DRAGOON_PACKAGE.bossFusion}) then
    local cBoss = Duel.CreateToken(ATEM_TP, ${ATEM_DRAGOON_PACKAGE.bossFusion})
    Duel.SendtoDeck(cBoss, ATEM_TP, SEQ_DECKTOP, REASON_RULE)
  end
  -- Ensure Dark Magician is in Deck/Hand (never shuffle away pending top card if called after)
  if not Duel.IsExistingMatchingCard(Card.IsCode, ATEM_TP, LOCATION_DECK + LOCATION_HAND, 0, 1, nil, ${ATEM_DRAGOON_PACKAGE.matDarkMagician}) then
    local cDm = Duel.CreateToken(ATEM_TP, ${ATEM_DRAGOON_PACKAGE.matDarkMagician})
    Duel.SendtoDeck(cDm, ATEM_TP, SEQ_DECKBOTTOM, REASON_RULE)
  end
  -- Ensure Red-Eyes Black Dragon is in Deck/Hand
  if not Duel.IsExistingMatchingCard(Card.IsCode, ATEM_TP, LOCATION_DECK + LOCATION_HAND, 0, 1, nil, ${ATEM_DRAGOON_PACKAGE.matRedEyes}) then
    local cRe = Duel.CreateToken(ATEM_TP, ${ATEM_DRAGOON_PACKAGE.matRedEyes})
    Duel.SendtoDeck(cRe, ATEM_TP, SEQ_DECKBOTTOM, REASON_RULE)
  end
end

if not ATEM.installed then
  ATEM.installed = true

  -- 1. Finite Grit (Effect Damage cannot drop P0 below 100 LP until maxFatalSaves exhausted)
  local eDmg = Effect.GlobalEffect()
  eDmg:SetType(EFFECT_TYPE_FIELD)
  eDmg:SetCode(EFFECT_CHANGE_DAMAGE)
  eDmg:SetProperty(EFFECT_FLAG_PLAYER_TARGET)
  eDmg:SetTargetRange(1, 0)
  eDmg:SetValue(function(e, re, val, r, rp, rc)
    if not ATEM.active then return val end
    if (r & REASON_BATTLE) ~= 0 then return val end
    local lp = Duel.GetLP(ATEM_TP)
    if val >= lp then
      if atemConsumeFatalSave() then
        return math.max(0, lp - 100)
      end
      return val
    end
    return val
  end)
  Duel.RegisterEffect(eDmg, ATEM_TP)

  -- 2. Finite Grit (Battle Damage cannot drop P0 below 100 LP until maxFatalSaves exhausted)
  local eBat = Effect.GlobalEffect()
  eBat:SetType(EFFECT_TYPE_FIELD + EFFECT_TYPE_CONTINUOUS)
  eBat:SetCode(EVENT_PRE_BATTLE_DAMAGE)
  eBat:SetCondition(function(e, tp, eg, ep, ev, re, r, rp)
    return ATEM.active and ep == ATEM_TP and ev >= Duel.GetLP(ATEM_TP)
  end)
  eBat:SetOperation(function(e, tp, eg, ep, ev, re, r, rp)
    if not atemConsumeFatalSave() then return end
    local lp = Duel.GetLP(ATEM_TP)
    Duel.ChangeBattleDamage(ATEM_TP, math.max(0, lp - 100))
  end)
  Duel.RegisterEffect(eBat, ATEM_TP)

  -- 3. Cannot-Lose Safeguards (active ONLY while Millennium Aura holds)
  local eNoLp = Effect.GlobalEffect()
  eNoLp:SetType(EFFECT_TYPE_FIELD)
  eNoLp:SetCode(EFFECT_CANNOT_LOSE_LP)
  eNoLp:SetProperty(EFFECT_FLAG_PLAYER_TARGET)
  eNoLp:SetTargetRange(1, 0)
  eNoLp:SetCondition(function(e) return ATEM.active end)
  eNoLp:SetValue(1)
  Duel.RegisterEffect(eNoLp, ATEM_TP)

  local eNoDeck = Effect.GlobalEffect()
  eNoDeck:SetType(EFFECT_TYPE_FIELD)
  eNoDeck:SetCode(EFFECT_CANNOT_LOSE_DECK)
  eNoDeck:SetProperty(EFFECT_FLAG_PLAYER_TARGET)
  eNoDeck:SetTargetRange(1, 0)
  eNoDeck:SetCondition(function(e) return ATEM.active end)
  eNoDeck:SetValue(1)
  Duel.RegisterEffect(eNoDeck, ATEM_TP)

  local eNoEff = Effect.GlobalEffect()
  eNoEff:SetType(EFFECT_TYPE_FIELD)
  eNoEff:SetCode(EFFECT_CANNOT_LOSE_EFFECT)
  eNoEff:SetProperty(EFFECT_FLAG_PLAYER_TARGET)
  eNoEff:SetTargetRange(1, 0)
  eNoEff:SetCondition(function(e) return ATEM.active end)
  eNoEff:SetValue(1)
  Duel.RegisterEffect(eNoEff, ATEM_TP)

  ATEM.effects = { eDmg, eBat, eNoLp, eNoDeck, eNoEff }

  -- 4. Continuous PREDRAW hook for Destiny Draw / Yugi Shining Draw / Anti Deck-out
  local ePreDraw = Effect.GlobalEffect()
  ePreDraw:SetType(EFFECT_TYPE_FIELD + EFFECT_TYPE_CONTINUOUS)
  ePreDraw:SetCode(EVENT_PREDRAW)
  ePreDraw:SetCondition(function(e, tp, eg, ep, ev, re, r, rp)
    return ATEM.active and Duel.GetTurnPlayer() == ATEM_TP
  end)
  ePreDraw:SetOperation(function(e, tp, eg, ep, ev, re, r, rp)
    local cmd = ATEM.pendingDraw
    ATEM.pendingDraw = nil
    if cmd and cmd.mode == "DESTINY" and cmd.code then
      local g = Duel.GetMatchingGroup(Card.IsCode, ATEM_TP, LOCATION_DECK, 0, nil, cmd.code)
      if #g > 0 then
        Duel.MoveSequence(g:GetFirst(), SEQ_DECKTOP)
        return
      end
    end
    if cmd and cmd.mode == "SHINING" and cmd.code then
      if cmd.injectDragoon then
        atemInjectDragoonPackage()
      end
      local c = Duel.CreateToken(ATEM_TP, cmd.code)
      Duel.SendtoDeck(c, ATEM_TP, SEQ_DECKTOP, REASON_RULE)
      return
    end
    if Duel.GetFieldGroupCount(ATEM_TP, LOCATION_DECK, 0) <= 1 then
      local c = Duel.CreateToken(ATEM_TP, 71703785)
      Duel.SendtoDeck(c, ATEM_TP, SEQ_DECKTOP, REASON_RULE)
    end
  end)
  Duel.RegisterEffect(ePreDraw, ATEM_TP)
  table.insert(ATEM.effects, ePreDraw)

  -- 5. Continuous ADJUST hook for mid-turn Defense Handtrap or Aura Shatter
  local eAdj = Effect.GlobalEffect()
  eAdj:SetType(EFFECT_TYPE_FIELD + EFFECT_TYPE_CONTINUOUS)
  eAdj:SetCode(EVENT_ADJUST)
  eAdj:SetCondition(function(e, tp, eg, ep, ev, re, r, rp)
    return ATEM.active and ATEM.pendingCmd ~= nil
  end)
  eAdj:SetOperation(function(e, tp, eg, ep, ev, re, r, rp)
    local cmd = ATEM.pendingCmd
    ATEM.pendingCmd = nil
    if cmd.mode == "ADD_HAND" and cmd.code then
      if not Duel.IsExistingMatchingCard(Card.IsCode, ATEM_TP, LOCATION_HAND, 0, 1, nil, cmd.code) then
        local c = Duel.CreateToken(ATEM_TP, cmd.code)
        Duel.SendtoHand(c, ATEM_TP, REASON_RULE)
      end
    elseif cmd.mode == "SHATTER" then
      ATEM.shatter()
      if Duel.GetLP(ATEM_TP) <= 0 then Duel.Win(ATEM_OPP, 0x1) end
    end
  end)
  Duel.RegisterEffect(eAdj, ATEM_TP)
  table.insert(ATEM.effects, eAdj)
end
`;
}

export function isAtemTagAllowed(mode, cpuOpponent) {
  if (mode === "puzzle" || mode === "spectate" || !cpuOpponent) return false;
  if (cpuOpponent.isGlitchBoss) return false;
  if (cpuOpponent.id === "cpu_t6_yami_yugi" || cpuOpponent.avatarId === "yami-yugi") return false;
  return true;
}

export function checkAtemAwakening(engine) {
  if (!engine || engine.winner !== null) return { awakened: false, reason: "" };
  const p0 = engine.players?.[0];
  const p1 = engine.players?.[1];
  if (!p0 || !p1) return { awakened: false, reason: "" };

  const p0Lp = Number(p0.lp ?? 8000);
  const p0DeckCount = Array.isArray(p0.deck) ? p0.deck.length : 0;

  let oppTotalAtk = 0;
  let maxOppAtk = 0;
  (p1.monsters || []).forEach((m, z) => {
    if (!m || m.faceDown) return;
    const atk = Math.max(0, Number(engine.getStat?.(1, z, "atk") ?? m.card?.atk ?? 0));
    const canAttack = !m.pos || m.pos === "ATK" || m.card?.frameType === "link";
    if (canAttack) oppTotalAtk += atk;
    if (atk > maxOppAtk) maxOppAtk = atk;
  });

  if (p0Lp <= 4000) return { awakened: true, reason: "LP CRITICAL" };
  if (oppTotalAtk >= p0Lp && oppTotalAtk > 0) return { awakened: true, reason: "LETHAL THREAT" };
  if (maxOppAtk >= 2500) return { awakened: true, reason: "BOSS MONSTER" };
  if (p0DeckCount <= 3) return { awakened: true, reason: "DECK CRITICAL" };
  return { awakened: false, reason: "" };
}

export class AtemTagController {
  constructor(engine, { onSkillBanner, maxFatalRounds = ATEM_MAX_FATAL_ROUNDS } = {}) {
    this.engine = engine;
    this.onSkillBanner = onSkillBanner || (() => {});
    this.maxFatalRounds = Math.max(1, Number(maxFatalRounds) || ATEM_MAX_FATAL_ROUNDS);
    this.active = false;
    this.broken = false;
    this.brokenReason = "";
    this.hookInstalled = false;
    this.activatedTurn = 0;
    this.atemTurnsTaken = 0;
    this.lastP0TurnSeen = 0;
    this.lastOppLpAtP0Turn = 8000;
    this.stalledTurns = 0;
    this.fatalSaves = 0;
    this.dragoonPackageUsed = false;
    this.usedShiningCodes = new Set();
    this.usedDefenseCodes = new Set();
    this.queuedDrawMeta = null;
    this.prevP0Lp = 8000;
    this.cmdSeq = 0;
    this._gritAnnouncedTurn = -1;
  }

  _coreP0() {
    return this.engine?.toCoreSide ? this.engine.toCoreSide(0) : 0;
  }

  _runLua(tag, luaCode) {
    if (!this.engine?.handle || !this.engine?.lib?.loadScript) return false;
    return this.engine.lib.loadScript(this.engine.handle, `${tag}_${++this.cmdSeq}.lua`, luaCode);
  }

  _emitBanner(title, subtitle, card = null) {
    try {
      this.onSkillBanner({ title, subtitle, card });
    } catch (_) {}
  }

  activate() {
    if (this.active || this.broken || !this.engine?.handle) return false;
    this.active = true;
    this.activatedTurn = this.engine.turn;
    this.lastP0TurnSeen = this.engine.turnPlayer === 0 ? this.engine.turn : 0;
    this.lastOppLpAtP0Turn = this.engine.players[1].lp;
    this.prevP0Lp = this.engine.players[0].lp;
    this.engine.atemActive = true;

    const hookLua = buildAtemMillenniumHookLua(this._coreP0(), this.maxFatalRounds);
    this.hookInstalled = this._runLua("atem_millennium", hookLua);
    this.maybeQueueDefenseHandtrap();
    this.refreshPendingDraw();
    return this.hookInstalled;
  }

  shatterAura(reason = "FATE OVERWHELMED") {
    if (this.broken) return false;
    this.broken = true;
    this.brokenReason = reason;
    this.active = false;
    this.queuedDrawMeta = null;
    if (this.engine) this.engine.atemActive = false;
    const cp0 = this._coreP0();
    this._runLua(
      "atem_shatter",
      `if ATEM and ATEM.shatter then ATEM.shatter(); if Duel.GetLP(${cp0}) <= 0 then Duel.Win(${1 - cp0}, 0x1) end end`
    );
    this._emitBanner(
      "MILLENNIUM PUZZLE SHATTERS",
      "Even Pharaoh Atem can't save you!"
    );
    return true;
  }

  _boardSnapshot() {
    const p0 = this.engine.players[0];
    const p1 = this.engine.players[1];
    const ownMons = (p0.monsters || []).filter(Boolean);
    const oppMons = [];
    let oppTotalAtk = 0;
    let maxOppAtk = 0;
    let oppHighAtkCount = 0;

    (p1.monsters || []).forEach((m, z) => {
      if (!m) return;
      const atk = m.faceDown ? 0 : Math.max(0, Number(this.engine.getStat?.(1, z, "atk") ?? m.card?.atk ?? 0));
      oppMons.push({ slot: m, zone: z, atk });
      if (!m.faceDown) {
        const canAttack = !m.pos || m.pos === "ATK" || m.card?.frameType === "link";
        if (canAttack) oppTotalAtk += atk;
        if (atk > maxOppAtk) maxOppAtk = atk;
        if (atk >= 2500) oppHighAtkCount++;
      }
    });

    const oppBackrow = (p1.backrow || []).filter(Boolean);
    const ownHandIds = new Set((p0.hand || []).map((c) => Number(c.id)));
    const ownGy = p0.graveyard || [];
    const hasLightInGy = ownGy.some((c) => this.engine.isMonsterCard(c) && (c.attribute || "").toUpperCase() === "LIGHT");
    const hasDarkInGy = ownGy.some((c) => this.engine.isMonsterCard(c) && (c.attribute || "").toUpperCase() === "DARK");
    const hasDragoonOnField = ownMons.some((m) => m && !m.faceDown && Number(m.card?.id) === ATEM_DRAGOON_PACKAGE.bossFusion);
    return {
      p0, p1, ownMons, oppMons, oppTotalAtk, maxOppAtk, oppHighAtkCount, oppBackrow, ownHandIds,
      hasLightAndDarkInGy: hasLightInGy && hasDarkInGy,
      hasDragoonOnField,
    };
  }

  maybeQueueDefenseHandtrap() {
    if (!this.active || this.broken || this.engine.winner !== null) return false;
    const { p0, ownMons, oppMons, oppTotalAtk, ownHandIds } = this._boardSnapshot();
    const immediateDanger =
      this.engine.turnPlayer === 1 || this.engine.phase === "MAIN2" || this.engine.phase === "END";
    const lethalOrExposed =
      oppTotalAtk >= p0.lp || (oppMons.length > 0 && ownMons.length === 0 && p0.lp <= 4000);
    if (!immediateDanger || !lethalOrExposed) return false;
    if (ownHandIds.has(19665973) || ownHandIds.has(18964575)) return false;

    const candidate = !this.usedDefenseCodes.has(19665973)
      ? 19665973
      : (!this.usedDefenseCodes.has(18964575) ? 18964575 : null);
    if (!candidate) return false;

    this.usedDefenseCodes.add(candidate);
    const card = this.engine.runtime?.toWctCard?.(candidate) || null;
    this._runLua("atem_def", `ATEM.pendingCmd = { mode = "ADD_HAND", code = ${candidate} }`);
    this._emitBanner(
      "MILLENNIUM SHIELD",
      card ? `Guard conjured: ${card.name}` : "Pharaoh conjures a defensive guard!",
      card
    );
    return true;
  }

  _pickBestDeckCard() {
    const { p0, p1, ownMons, oppMons, maxOppAtk, oppBackrow, ownHandIds } = this._boardSnapshot();
    const deck = p0.deck || [];
    if (!deck.length) return null;

    const hasStrongGyMon = [...(p0.graveyard || []), ...(p1.graveyard || [])].some(
      (c) => this.engine.isMonsterCard(c) && (c.atk || 0) >= 1800
    );

    let best = null;
    for (const card of deck) {
      if (!card) continue;
      const name = card.name || "";
      const ft = (card.frameType || "").toLowerCase();
      let score = 0;

      if (DESTINY_BOARD_SWEEP_NAMES.has(name)) {
        if ((name === "Harpie's Feather Duster" || name === "Heavy Storm") && oppBackrow.length >= 1) {
          score = 920 + oppBackrow.length * 80;
        } else if (oppMons.length >= 1) {
          score = 950 + oppMons.length * 70;
        } else {
          score = 300;
        }
      } else if (DESTINY_UTILITY_NAMES.has(name)) {
        if (name === "Red-Eyes Fusion") {
          score = 910;
        } else if (name === "Monster Reborn" || name === "Premature Burial" || name === "Call of the Haunted") {
          score = hasStrongGyMon ? 820 : 220;
        } else if (name === "Change of Heart" || name === "Snatch Steal" || name === "Brain Control") {
          score = oppMons.length >= 1 ? 860 : 200;
        } else if (name === "Dark Ruler No More" || name === "Forbidden Droplet") {
          score = oppMons.length >= 1 ? 840 : 180;
        } else if (name === "Pot of Greed" || name === "Graceful Charity") {
          score = 780;
        } else if (oppBackrow.length >= 1) {
          score = 520;
        }
      } else if (this.engine.isMonsterCard(card) && ft !== "ritual") {
        const lv = Number(card.level || 4);
        const atk = Number(card.atk || 0);
        const playable = lv <= 4 || (lv <= 6 && ownMons.length >= 1) || (lv >= 7 && ownMons.length >= 2);
        if (playable) {
          if (oppMons.length === 0 && atk >= 1700) {
            score = 520 + Math.min(400, atk / 10);
          } else if (atk > maxOppAtk && maxOppAtk > 0) {
            score = 620 + Math.min(350, (atk - maxOppAtk) / 5);
          } else if (atk >= 1800) {
            score = 380;
          }
        }
      }

      if (ownHandIds.has(Number(card.id))) score -= 120;
      if (score > (best?.score ?? -Infinity)) {
        best = { card, score };
      }
    }
    return best;
  }

  _pickShiningCard() {
    const {
      p0, p1, ownMons, oppMons, maxOppAtk, oppHighAtkCount, oppBackrow,
      ownHandIds, hasLightAndDarkInGy, hasDragoonOnField,
    } = this._boardSnapshot();
    const ownBackrowCount = (p0.backrow || []).filter(Boolean).length + (p0.fieldSpell ? 1 : 0);
    const ownFieldEmpty = ownMons.length === 0 && ownBackrowCount === 0;
    const maxOwnAtk = Math.max(
      0,
      ...(p0.monsters || []).map((m, z) =>
        m && !m.faceDown ? Number(this.engine.getStat?.(0, z, "atk") ?? m.card?.atk ?? 0) : 0
      )
    );
    const hasStrongGyMon = [...(p0.graveyard || []), ...(p1.graveyard || [])].some(
      (c) => this.engine.isMonsterCard(c) && (c.atk || 0) >= 1800
    );

    const priority = [];

    // 1. Massive board-breakers when overwhelmed so Yugi's combo resolves cleanly
    if (oppMons.length >= 3) {
      priority.push(10000080); // Ra - Sphere Mode
      priority.push(12580477); // Raigeki
    }
    if (oppHighAtkCount >= 2 && ownMons.length === 0) {
      priority.push(102380);   // Lava Golem
      priority.push(12580477); // Raigeki
      priority.push(54693926); // Dark Ruler No More
    }
    if (oppBackrow.length >= 2) {
      priority.push(18144507); // Harpie's Feather Duster
      if (ownFieldEmpty) priority.push(14532163); // Lightning Storm
    }

    // 2. Signature Yugi Backup: 1-card Red-Eyes Fusion -> Red-Eyes Dark Dragoon!
    // Brings out untargetable/indestructible omni-negate boss that burns & wins in 2-3 turns.
    if (!hasDragoonOnField && !this.usedShiningCodes.has(ATEM_DRAGOON_PACKAGE.fusionSpell)) {
      priority.push(ATEM_DRAGOON_PACKAGE.fusionSpell);
    }

    // 3. Targeted removal / board control
    if (oppMons.length >= 1) {
      if (ownFieldEmpty && oppMons.some((m) => !m.slot.faceDown && m.slot.pos === "ATK")) {
        priority.push(14532163); // Lightning Storm
      }
      priority.push(12580477); // Raigeki
      if (maxOppAtk >= maxOwnAtk && oppMons.some((m) => !m.slot.faceDown)) {
        priority.push(4031928);  // Change of Heart
        priority.push(45986603); // Snatch Steal
      }
      if (maxOppAtk >= 2400 && ownMons.length > 0 && maxOwnAtk >= 2200) {
        priority.push(55063751); // Gameciel Kaiju (only when we can beat 2200 ATK)
      }
      if (oppMons.length > ownMons.length) {
        priority.push(53129443); // Dark Hole
        priority.push(82385847); // Dinowrestler Pankratops
      }
      priority.push(24299458); // Forbidden Droplet
    }

    // 4. Iconic Yugi follow-ups & finishers (close cleanly in 2-3 turns)
    if (hasLightAndDarkInGy) {
      priority.push(72989439); // Black Luster Soldier - Envoy of the Beginning
    }
    if (ownMons.length >= 3) {
      priority.push(10000000); // Obelisk the Tormentor
      priority.push(10000020); // Slifer the Sky Dragon
    }
    if (ownMons.length === 0 || maxOwnAtk < 2400) {
      priority.push(71703785); // Palladium Oracle Mahad
      if (hasStrongGyMon) priority.push(83764719); // Monster Reborn
    }
    if (ownMons.length >= 1) {
      priority.push(56747793); // United We Stand (push lethal damage!)
    }
    if (hasStrongGyMon) priority.push(83764719); // Monster Reborn
    if (oppBackrow.length >= 1) priority.push(18144507); // Duster
    priority.push(
      55144522, // Pot of Greed
      79571449, // Graceful Charity
      71703785, // Mahad
      4031928,  // Change of Heart
      12580477, // Raigeki
      83764719  // Monster Reborn
    );

    let chosen = priority.find((code) => !ownHandIds.has(code) && !this.usedShiningCodes.has(code));
    if (!chosen) chosen = priority.find((code) => !ownHandIds.has(code));
    if (!chosen) chosen = 71703785; // Final honest beater fallback (never infinite Exodia!)
    return {
      code: chosen,
      injectDragoon: chosen === ATEM_DRAGOON_PACKAGE.fusionSpell && !this.dragoonPackageUsed,
    };
  }

  _updateTurnCounters() {
    if (this.engine.turnPlayer === 0 && this.engine.turn !== this.lastP0TurnSeen) {
      this.lastP0TurnSeen = this.engine.turn;
      this.atemTurnsTaken++;
      const oppLp = this.engine.players[1].lp;
      if (oppLp >= this.lastOppLpAtP0Turn) {
        this.stalledTurns++;
      } else {
        this.stalledTurns = 0;
      }
      this.lastOppLpAtP0Turn = oppLp;
    }
  }

  _hasRealExodiaInDeck() {
    const deck = this.engine.players[0]?.deck || [];
    const hand = this.engine.players[0]?.hand || [];
    const all = new Set([...deck, ...hand].map((c) => Number(c?.id)));
    return ATEM_EXODIA_CODES.every((code) => all.has(code));
  }

  refreshPendingDraw() {
    if (!this.active || this.broken || this.engine.winner !== null || !this.engine.handle) return;
    this._updateTurnCounters();

    const { p0, oppMons, ownMons, hasDragoonOnField } = this._boardSnapshot();
    const isGenuineDeadlock =
      this.atemTurnsTaken >= 18 ||
      this.engine.turn >= 35 ||
      (this.stalledTurns >= 8 && !(hasDragoonOnField && oppMons.length === 0));

    if (isGenuineDeadlock) {
      this.shatterAura("STALLED_DEADLOCK");
      return;
    }

    // If the player's own deck genuinely runs Exodia, let Destiny Draw assemble it naturally.
    if (this._hasRealExodiaInDeck()) {
      const nextPiece = ATEM_EXODIA_CODES.find((code) => p0.deck.some((c) => Number(c?.id) === code));
      if (nextPiece) {
        this.queuedDrawMeta = { mode: "DESTINY", code: nextPiece };
        this._runLua("atem_draw", `ATEM.pendingDraw = { mode = "DESTINY", code = ${nextPiece} }`);
        return;
      }
    }

    const bestDeck = this._pickBestDeckCard();
    const deckHasGoodAnswer = Boolean(bestDeck && bestDeck.score >= 450);
    const shouldStayOnDeck =
      deckHasGoodAnswer &&
      p0.deck.length > 1 &&
      (this.atemTurnsTaken < 2 || (ownMons.length > oppMons.length && this.stalledTurns === 0));

    if (shouldStayOnDeck) {
      const code = Number(bestDeck.card.id);
      this.queuedDrawMeta = { mode: "DESTINY", code };
      this._runLua("atem_draw", `ATEM.pendingDraw = { mode = "DESTINY", code = ${code} }`);
      return;
    }

    const { code: shiningCode, injectDragoon } = this._pickShiningCard();
    this.queuedDrawMeta = { mode: "SHINING", code: shiningCode, injectDragoon };
    this._runLua(
      "atem_draw",
      `ATEM.pendingDraw = { mode = "SHINING", code = ${shiningCode}, injectDragoon = ${injectDragoon ? "true" : "false"} }`
    );
  }

  beforeAiStep(prompt) {
    if (!this.active || this.broken || this.engine.winner !== null || !prompt || prompt.player !== 0) return;
    this._updateTurnCounters();

    const { oppMons, hasDragoonOnField } = this._boardSnapshot();
    const isGenuineDeadlock =
      this.atemTurnsTaken >= 18 ||
      this.engine.turn >= 35 ||
      (this.stalledTurns >= 8 && !(hasDragoonOnField && oppMons.length === 0));
    if (isGenuineDeadlock) {
      this.shatterAura("STALLED_DEADLOCK");
    }
  }

  afterStep() {
    if (!this.active || this.broken || this.engine.winner !== null) return;
    if (this.engine.turnPlayer === 1) {
      this.maybeQueueDefenseHandtrap();
      this.refreshPendingDraw();
    } else if (this.engine.phase === "END") {
      this.refreshPendingDraw();
    }
  }

  handleEngineEvent(ev) {
    if (!ev) return;
    if (this.active && !this.broken && ev.type === "damage" && ev.side === 0 && !ev.isCost) {
      const lpNow = Number(ev.lp ?? this.engine.players[0].lp);
      if (lpNow <= 0) {
        this.fatalSaves = this.maxFatalRounds;
        this.broken = true;
        this.brokenReason = "FATAL_EXHAUSTED";
        this.active = false;
        this.queuedDrawMeta = null;
        if (this.engine) this.engine.atemActive = false;
        const cp0 = this._coreP0();
        this._runLua(
          "atem_shatter",
          `if ATEM and ATEM.shatter then ATEM.shatter(); if Duel.GetLP(${cp0}) <= 0 then Duel.Win(${1 - cp0}, 0x1) end end`
        );
        this._emitBanner(
          "MILLENNIUM PUZZLE SHATTERS",
          "Even Pharaoh Atem can't save you!"
        );
        this.prevP0Lp = 0;
        return;
      }
      const savedFromLethal = lpNow === 100 && (this.prevP0Lp > 100 || ev.amount === 0);
      if (savedFromLethal && this._gritAnnouncedTurn !== this.engine.turn) {
        this._gritAnnouncedTurn = this.engine.turn;
        this.fatalSaves++;
        const isLast = this.fatalSaves >= this.maxFatalRounds;
        this._emitBanner(
          isLast
            ? `MILLENNIUM GUARD // LAST STAND (${this.fatalSaves}/${this.maxFatalRounds})`
            : `MILLENNIUM GUARD // GRIT (${this.fatalSaves}/${this.maxFatalRounds})`,
          isLast
            ? "The Millennium Puzzle can't take another fatal blow!"
            : "Pharaoh endures the fatal blow at 100 LP!"
        );
      }
      this.prevP0Lp = lpNow;
      return;
    }
    if (this.active && !this.broken && ev.type === "attack" && ev.side === 1 && ev.direct) {
      const lpNow = Number(this.engine.players?.[0]?.lp ?? 8000);
      if (lpNow === 100 && this._gritAnnouncedTurn !== this.engine.turn) {
        this._gritAnnouncedTurn = this.engine.turn;
        this.fatalSaves++;
        const isLast = this.fatalSaves >= this.maxFatalRounds;
        this._emitBanner(
          isLast
            ? `MILLENNIUM GUARD // LAST STAND (${this.fatalSaves}/${this.maxFatalRounds})`
            : `MILLENNIUM GUARD // GRIT (${this.fatalSaves}/${this.maxFatalRounds})`,
          isLast
            ? "The Millennium Puzzle can't take another fatal blow!"
            : "Pharaoh endures the fatal blow at 100 LP!"
        );
      }
      return;
    }
    if (ev.type === "heal" && ev.side === 0) {
      this.prevP0Lp = Number(ev.lp ?? this.engine.players[0].lp);
      return;
    }
    if (!this.active || this.broken) return;
    if (ev.type === "draw" && ev.side === 0 && this.queuedDrawMeta && Array.isArray(ev.cards) && ev.cards.length) {
      const meta = this.queuedDrawMeta;
      const matched = ev.cards.find((c) => Number(c?.id) === Number(meta.code)) || ev.cards[0];
      if (meta.mode === "SHINING") {
        this.usedShiningCodes.add(Number(meta.code));
        if (meta.injectDragoon) this.dragoonPackageUsed = true;
        this._emitBanner(
          meta.injectDragoon ? "SHINING DRAW // DRAGOON BOND" : "SHINING DRAW",
          matched ? `Miracle drawn: ${matched.name}` : "Miracle card forged by Millennium Puzzle!",
          matched
        );
      } else if (meta.mode === "DESTINY") {
        this._emitBanner(
          "DESTINY DRAW",
          matched ? `From your Deck: ${matched.name}` : "Drawn from your Deck by Heart of the Cards!",
          matched
        );
      }
      this.queuedDrawMeta = null;
    }
  }
}
