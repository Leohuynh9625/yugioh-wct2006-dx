/**
 * Pure deterministic 2006 Master Rules Duel Engine.
 * Zero DOM dependencies — runs identically in browser UI and Node tests.
 */

import { getCardScript, FUSION_RECIPES } from "./card_scripts.js";

export const PHASES = ["DRAW", "STANDBY", "MAIN1", "BATTLE", "MAIN2", "END"];

let UID_SEQ = 1;
function nextUid() {
  return `c_${UID_SEQ++}`;
}

export class DuelEngine {
  constructor(options = {}) {
    this.autoResolvePrompts = Boolean(options.autoResolvePrompts);
    this.humanSide = options.humanSide ?? 0; // 0 = bottom player, -1 = AI vs AI
    this.chainMode = options.chainMode || "AUTO"; // AUTO | ON | OFF
    this.aiTrapDecider = options.aiTrapDecider || null;
    this.onEvent = options.onEvent || (() => {});

    this.turn = 1;
    this.turnPlayer = 0;
    this.phase = "MAIN1";
    this.winner = null;
    this.winReason = "";
    this.logs = [];

    this.pendingAttack = null;
    this.lastSummoned = null;
    this.pendingChainAction = null;
    this.negatePendingAction = false;
    this.forceEndBattlePhase = false;
    this.pendingChain = null;
    this.pendingDiscard = null;
    this.pendingDeckPick = null;
    this.pendingDeckQueue = [];
    this.pendingHandSet = null;
    this.pendingOption = null;
    this.pendingGravePick = null;
    this.pendingFieldPick = null;
    this.pendingReplay = null;
    this._deferredContinuations = [];
    this._phaseWindowChecked = "";

    this.players = [this._emptyPlayer(options.p0Name || "You"), this._emptyPlayer(options.p1Name || "CPU")];
  }

  hasActivePrompt() {
    return Boolean(
      this.pendingChain ||
        this.pendingDiscard ||
        this.pendingDeckPick ||
        this.pendingHandSet ||
        this.pendingOption ||
        this.pendingGravePick ||
        this.pendingFieldPick ||
        this.pendingReplay
    );
  }

  _enqueueDeferred(fn) {
    if (typeof fn === "function") this._deferredContinuations.push(fn);
  }

  _runOrDefer(fn) {
    if (typeof fn !== "function") return false;
    if (this.hasActivePrompt()) {
      this._deferredContinuations.push(fn);
      return true;
    }
    fn();
    return this.hasActivePrompt();
  }

  _drainDeferred() {
    while (this._deferredContinuations.length > 0 && !this.hasActivePrompt() && this.winner === null) {
      const fn = this._deferredContinuations.pop();
      try {
        fn();
      } catch (err) {
        console.error("[DuelEngine] Deferred continuation error:", err);
      }
    }
  }

  _emptyPlayer(name) {
    return {
      name,
      lp: 8000,
      deck: [],
      fusionDeck: [],
      hand: [],
      monsters: [null, null, null, null, null],
      backrow: [null, null, null, null, null],
      fieldSpell: null,
      graveyard: [],
      banished: [],
      summonedThisTurn: false,
      cannotSummonThisTurn: false,
      wabokuThisTurn: false,
      roarThisTurn: false,
      pendingPowerBondBurn: 0,
      reviveAtNextStandby: [],
      skipNextDraw: 0,
      cannotEnterBattleThisTurn: false,
      battlePhaseUsedThisTurn: false,
      freeTributes: 0,
      behemothRevivedThisDuel: false,
      pendingBehemothRevive: null,
    };
  }

  emit(type, data = {}) {
    this.onEvent({ type, ...data });
  }

  log(msg) {
    this.logs.push(`[T${this.turn} ${this.phase}] ${msg}`);
    if (this.logs.length > 200) this.logs.shift();
    this.emit("log", { message: msg });
  }

  playerName(side) {
    return this.players[side].name;
  }

  isHuman(side) {
    return this.humanSide === side && !this.autoResolvePrompts;
  }

  isMonsterCard(card) {
    if (!card) return false;
    const f = (card.frameType || "").toLowerCase();
    return ["normal", "effect", "fusion", "ritual", "token"].includes(f);
  }

  isSpellCard(card) {
    return (card?.frameType || "").toLowerCase() === "spell";
  }

  isTrapCard(card) {
    return (card?.frameType || "").toLowerCase() === "trap";
  }

  makeToken(name, atk, def, level, race, attribute) {
    return {
      id: 90000001,
      artId: 0,
      name,
      type: "Token",
      frameType: "token",
      desc: "Special Summoned Monster Token.",
      atk,
      def,
      level,
      race,
      attribute,
      isToken: true,
    };
  }

  shuffleDeck(side) {
    const d = this.players[side].deck;
    for (let i = d.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [d[i], d[j]] = [d[j], d[i]];
    }
  }

  startMatch(p0Main, p0Fusion, p1Main, p1Fusion, startingPlayer = 0) {
    this.players[0].deck = p0Main.map((c) => ({ ...c }));
    this.players[0].fusionDeck = (p0Fusion || []).map((c) => ({ ...c }));
    this.players[1].deck = p1Main.map((c) => ({ ...c }));
    this.players[1].fusionDeck = (p1Fusion || []).map((c) => ({ ...c }));

    this.shuffleDeck(0);
    this.shuffleDeck(1);

    this.drawCards(0, 5, true);
    this.drawCards(1, 5, true);

    this.turn = 1;
    this.turnPlayer = startingPlayer;
    this.log(`Duel Start! ${this.playerName(startingPlayer)} goes first.`);
    this._enterTurn();
  }

  loadPuzzleState(puzzle, resolveNameFn, resolveListFn) {
    this.winner = null;
    this.turn = 2; // Allow Battle Phase immediately on puzzle turn
    this.turnPlayer = 0;
    this.phase = "MAIN1";

    this.players[0] = this._emptyPlayer("You");
    this.players[1] = this._emptyPlayer("Puzzle Boss");
    this.players[0].lp = puzzle.playerLp ?? 8000;
    this.players[1].lp = puzzle.oppLp ?? 8000;

    this.players[0].hand = resolveListFn(puzzle.playerHandNames || []);
    this.players[0].deck = resolveListFn(puzzle.playerDeckNames || []);
    this.players[0].fusionDeck = resolveListFn(puzzle.playerFusionNames || []);
    this.players[0].graveyard = resolveListFn(puzzle.playerGraveNames || []);

    this.players[1].deck = resolveListFn(puzzle.oppDeckNames || []);
    this.players[1].graveyard = resolveListFn(puzzle.oppGraveNames || []);

    (puzzle.playerMonsters || []).forEach((m, i) => {
      const c = resolveNameFn(m.name);
      if (c && i < 5) {
        this.players[0].monsters[i] = this._createMonsterSlot(0, i, c, m.pos || "ATK", Boolean(m.faceDown), "SPECIAL");
        this.players[0].monsters[i].turnSummoned = 0;
      }
    });
    (puzzle.oppMonsters || []).forEach((m, i) => {
      const c = resolveNameFn(m.name);
      if (c && i < 5) {
        this.players[1].monsters[i] = this._createMonsterSlot(1, i, c, m.pos || "ATK", Boolean(m.faceDown), "SPECIAL");
        this.players[1].monsters[i].turnSummoned = 0;
      }
    });
    (puzzle.playerBackrow || []).forEach((s, i) => {
      const c = resolveNameFn(s.name);
      if (c && i < 5) {
        this.players[0].backrow[i] = this._createBackrowSlot(0, i, c, Boolean(s.faceDown));
        this.players[0].backrow[i].turnSet = 0;
      }
    });
    (puzzle.oppBackrow || []).forEach((s, i) => {
      const c = resolveNameFn(s.name);
      if (c && i < 5) {
        this.players[1].backrow[i] = this._createBackrowSlot(1, i, c, Boolean(s.faceDown));
        this.players[1].backrow[i].turnSet = 0;
      }
    });

    this.log(`Puzzle Loaded: ${puzzle.title}`);
    this.emit("phase", { phase: this.phase, turn: this.turn, turnPlayer: this.turnPlayer });
  }

  _createMonsterSlot(owner, zone, card, pos = "ATK", faceDown = false, summonType = "NORMAL") {
    return {
      uid: nextUid(),
      owner,
      zone,
      card: { ...card },
      pos,
      faceDown,
      summonType,
      turnSummoned: this.turn,
      attacksThisTurn: 0,
      posChangedThisTurn: false,
      cannotAttackThisTurn: false,
      usedIgnitionThisTurn: false,
      blsExtraAttackUsed: false,
      bonusAtk: 0,
      bonusDef: 0,
      tempBattleAtk: 0,
      tempTurnAtk: 0,
      tempTurnDef: 0,
      counters: 0,
      destroyAtEndPhase: false,
      returnAtEndPhaseTo: null,
      destroyedWithEquipUid: null,
      absorbedCard: null,
    };
  }

  _createBackrowSlot(owner, zone, card, faceDown = false) {
    return {
      uid: nextUid(),
      owner,
      zone,
      card: { ...card },
      faceDown,
      turnSet: this.turn,
      equippedTo: null,
      counters: 0,
      turnsRemaining: null,
    };
  }

  _enterTurn() {
    if (this.winner !== null) return;
    const tp = this.turnPlayer;
    const p = this.players[tp];
    this._phaseWindowChecked = "";
    p.summonedThisTurn = false;
    p.cannotSummonThisTurn = false;
    p.cannotEnterBattleThisTurn = false;
    p.battlePhaseUsedThisTurn = false;
    p.freeTributes = 0;
    this.players[0].wabokuThisTurn = false;
    this.players[1].wabokuThisTurn = false;
    this.players[0].roarThisTurn = false;
    this.players[1].roarThisTurn = false;

    // Reset per-turn flags on BOTH players' monsters so stolen/swapped monsters can attack cleanly
    for (const side of [0, 1]) {
      for (const m of this.getFieldMonsters(side)) {
        m.attacksThisTurn = 0;
        m.posChangedThisTurn = false;
        m.cannotAttackThisTurn = false;
        m.usedIgnitionThisTurn = false;
        m.blsExtraAttackUsed = false;
        m.tempBattleAtk = 0;
        m.tempTurnAtk = 0;
        m.tempTurnDef = 0;
      }
    }

    // Turn 1 Draw Phase (2006 rules: First player draws on Turn 1)
    this.phase = "DRAW";
    this.emit("turn", { turn: this.turn, turnPlayer: tp });
    this.emit("phase", { phase: this.phase, turn: this.turn, turnPlayer: tp });
    if (p.skipNextDraw > 0) {
      p.skipNextDraw--;
      this.log(`${p.name} skipped Draw Phase (Offerings to the Doomed).`);
    } else if (!this.drawCards(tp, 1)) {
      return;
    }

    // Standby Phase
    this.phase = "STANDBY";
    this.emit("phase", { phase: this.phase, turn: this.turn, turnPlayer: tp });
    this._runStandbyEffects(tp);
    if (this.winner !== null) return;

    // Advance to Main Phase 1
    this.phase = "MAIN1";
    this.emit("phase", { phase: this.phase, turn: this.turn, turnPlayer: tp });
  }

  _runStandbyEffects(tp) {
    const p = this.players[tp];
    if (p.pendingPowerBondBurn > 0) {
      const dmg = p.pendingPowerBondBurn;
      p.pendingPowerBondBurn = 0;
      this.inflictDamage(tp, dmg, "Power Bond Recoil");
    }

    // Treeborn Frog in GY
    for (let i = p.graveyard.length - 1; i >= 0; i--) {
      const sc = getCardScript(p.graveyard[i]);
      if (sc?.onStandby) sc.onStandby(this, tp, i);
    }

    // Revive Vampire Lord / Sacred Phoenix
    while (p.reviveAtNextStandby.length > 0 && this.getEmptyMonsterZones(tp).length > 0) {
      const card = p.reviveAtNextStandby.shift();
      const gIdx = p.graveyard.findIndex((c) => c.id === card.id);
      if (gIdx !== -1) p.graveyard.splice(gIdx, 1);
      const summoned = this.specialSummonCard(tp, card, "ATK", `${card.name} Revival`);
      if (summoned && card.name === "Sacred Phoenix of Nephthys") {
        for (const side of [0, 1]) {
          for (const s of [...this.getFieldBackrow(side)]) this.destroyCard(side, "backrow", s.zone, "Sacred Phoenix of Nephthys");
          if (this.players[side].fieldSpell) this.destroyFieldSpell(side, "Sacred Phoenix of Nephthys");
        }
      }
    }

    // Backrow Standby (Snatch Steal, Wave-Motion Cannon)
    for (const side of [0, 1]) {
      for (const s of this.getFieldBackrow(side)) {
        if (s.faceDown) continue;
        if (s.onStandby) s.onStandby(this, s);
        const sc = getCardScript(s.card);
        if (sc?.onStandby) sc.onStandby(this, s);
      }
    }
  }

  advancePhase() {
    if (this.winner !== null || this.hasActivePrompt()) return;
    const tp = this.turnPlayer;
    const opp = 1 - tp;

    if (this.phase === "MAIN1") {
      const goNext = () => {
        if (this.winner !== null || this.phase !== "MAIN1") return;
        if (this.turn === 1 || this.players[tp].cannotEnterBattleThisTurn) {
          this.phase = "END";
          this._runEndPhase();
        } else {
          this.phase = "BATTLE";
          this.players[tp].battlePhaseUsedThisTurn = true;
          this.emit("phase", { phase: this.phase, turn: this.turn, turnPlayer: tp });
        }
      };
      const wk = `T${this.turn}_MAIN1`;
      if (this._phaseWindowChecked !== wk) {
        this._phaseWindowChecked = wk;
        if (this._checkResponseWindow(opp, "onPhaseEnd", goNext)) return;
      }
      goNext();
      return;
    }
    if (this.phase === "BATTLE") {
      const goNext = () => {
        if (this.winner !== null || this.phase !== "BATTLE") return;
        this.phase = "MAIN2";
        this.emit("phase", { phase: this.phase, turn: this.turn, turnPlayer: tp });
      };
      const wk = `T${this.turn}_BATTLE`;
      if (this._phaseWindowChecked !== wk) {
        this._phaseWindowChecked = wk;
        if (this._checkResponseWindow(opp, "onPhaseEnd", goNext)) return;
      }
      goNext();
      return;
    }
    if (this.phase === "MAIN2") {
      const goNext = () => {
        if (this.winner !== null || this.phase !== "MAIN2") return;
        this.phase = "END";
        this._runEndPhase();
      };
      const wk = `T${this.turn}_MAIN2`;
      if (this._phaseWindowChecked !== wk) {
        this._phaseWindowChecked = wk;
        if (this._checkResponseWindow(opp, "onPhaseEnd", goNext)) return;
      }
      goNext();
      return;
    }
    if (this.phase === "END") {
      this._finishTurn();
    }
  }

  endTurn() {
    if (this.winner !== null || this.hasActivePrompt()) return;
    const tp = this.turnPlayer;
    const opp = 1 - tp;
    const goEnd = () => {
      if (this.winner !== null) return;
      this.phase = "END";
      this._runEndPhase();
    };
    const wk = `T${this.turn}_${this.phase}_END`;
    if (this.phase !== "END" && this._phaseWindowChecked !== wk) {
      this._phaseWindowChecked = wk;
      if (this._checkResponseWindow(opp, "onPhaseEnd", goEnd)) return;
    }
    goEnd();
  }

  _runEndPhase() {
    const tp = this.turnPlayer;
    this.emit("phase", { phase: "END", turn: this.turn, turnPlayer: tp });

    // End phase triggers (Limiter Removal, Change of Heart/Brain Control return, Horus LV up, Tsukuyomi, Temp stat cleanup)
    for (const side of [0, 1]) {
      for (const m of [...this.getFieldMonsters(side)]) {
        if (!this.players[side].monsters[m.zone]) continue;
        m.tempTurnAtk = 0;
        m.tempTurnDef = 0;
        const sc = getCardScript(m.card);
        if (sc?.onEndPhase && m.owner === tp && !m.faceDown) {
          sc.onEndPhase(this, { owner: side, zone: m.zone, slot: m });
        }
        if (!this.players[side].monsters[m.zone]) continue;
        if (m.destroyAtEndPhase) {
          this.destroyCard(side, "monsters", m.zone, "Limiter Removal");
        } else if (m.returnAtEndPhaseTo !== null && m.returnAtEndPhaseTo !== side) {
          const orig = m.returnAtEndPhaseTo;
          if (this.getEmptyMonsterZones(orig).length > 0) {
            this.takeControl(orig, side, m.zone, "Turn End Return");
          } else {
            this.sendToGraveFromField(side, "monsters", m.zone, "No zone to return");
          }
        }
      }
    }

    // Twin-Headed Behemoth End Phase revival (1000/1000, once per Duel)
    const tpPlayer = this.players[tp];
    if (tpPlayer.pendingBehemothRevive && !tpPlayer.behemothRevivedThisDuel && this.getEmptyMonsterZones(tp).length > 0) {
      const targetCard = tpPlayer.pendingBehemothRevive;
      const gIdx = tpPlayer.graveyard.findIndex((c) => c.name === targetCard.name);
      if (gIdx !== -1) {
        const [card] = tpPlayer.graveyard.splice(gIdx, 1);
        const revived = this.specialSummonCard(tp, card, "ATK", "Twin-Headed Behemoth");
        if (revived) {
          revived.bonusAtk = 1000 - (card.atk || 1500);
          revived.bonusDef = 1000 - (card.def || 1200);
          tpPlayer.behemothRevivedThisDuel = true;
        }
      }
    }
    tpPlayer.pendingBehemothRevive = null;

    // Swords of Revealing Light countdown
    const opp = 1 - tp;
    for (const s of [...this.getFieldBackrow(opp)]) {
      if (!s.faceDown && s.card.name === "Swords of Revealing Light" && s.turnsRemaining !== null) {
        s.turnsRemaining--;
        if (s.turnsRemaining <= 0) {
          this.destroyCard(opp, "backrow", s.zone, "Swords of Revealing Light Expired");
        }
      }
    }

    // 6-card Hand Limit
    const p = this.players[tp];
    if (p.hand.length > 6) {
      const excess = p.hand.length - 6;
      if (this.isHuman(tp)) {
        this.pendingDiscard = {
          owner: tp,
          count: excess,
          sourceName: "Hand Limit (6 Cards)",
          onDone: () => this._finishTurn(),
        };
        this.emit("discardPrompt", this.pendingDiscard);
        return;
      }
      this._autoDiscardWeakest(tp, excess, "Hand Limit");
    }

    this._finishTurn();
  }

  _finishTurn() {
    if (this.winner !== null) return;
    this.turn++;
    this.turnPlayer = 1 - this.turnPlayer;
    this._enterTurn();
  }

  // =========================================================================
  // ZONE & STAT HELPERS
  // =========================================================================
  getFieldMonsters(side) {
    return this.players[side].monsters.filter(Boolean);
  }

  getFieldBackrow(side) {
    return this.players[side].backrow.filter(Boolean);
  }

  getEmptyMonsterZones(side) {
    const out = [];
    for (let i = 0; i < 5; i++) if (!this.players[side].monsters[i]) out.push(i);
    return out;
  }

  getEmptyBackrowZones(side) {
    const out = [];
    for (let i = 0; i < 5; i++) if (!this.players[side].backrow[i]) out.push(i);
    return out;
  }

  isTrapsNegated(activatingSide = null) {
    for (const side of [0, 1]) {
      for (const m of this.getFieldMonsters(side)) {
        if (!m.faceDown) {
          const msc = getCardScript(m.card);
          if (msc?.negatesAllTraps) return true;
          if (activatingSide !== null && side !== activatingSide && this.phase === "BATTLE" && msc?.negatesOppTrapsInBattle) {
            return true;
          }
        }
      }
      for (const s of this.getFieldBackrow(side)) {
        if (!s.faceDown && getCardScript(s.card)?.negatesOtherTraps) return true;
      }
    }
    return false;
  }

  isMonsterUnaffectedByTraps(slot) {
    if (!slot || slot.faceDown) return false;
    return Boolean(getCardScript(slot.card)?.trapImmune);
  }

  isSpellsNegatedFor(side) {
    const opp = 1 - side;
    return this.getFieldMonsters(opp).some(
      (m) => !m.faceDown && getCardScript(m.card)?.negatesOppSpells
    );
  }

  isMonsterUnaffectedBySpells(slot) {
    if (!slot || slot.faceDown) return false;
    return Boolean(getCardScript(slot.card)?.spellImmune);
  }

  getStat(side, zone, stat) {
    const slot = this.players[side].monsters[zone];
    if (!slot) return 0;
    const base = stat === "atk" ? (slot.card.atk || 0) : (slot.card.def || 0);
    if (slot.faceDown && stat === "atk") return base;

    let total = base + (stat === "atk" ? slot.bonusAtk : slot.bonusDef);
    total += stat === "atk" ? (slot.tempTurnAtk || 0) : (slot.tempTurnDef || 0);
    if (stat === "atk") total += slot.tempBattleAtk || 0;

    // Own script statMod
    const sc = getCardScript(slot.card);
    if (sc?.statMod) {
      const mod = sc.statMod(this, slot);
      total += stat === "atk" ? (mod.atk || 0) : (mod.def || 0);
    }

    // Field aura monsters (Command Knight, etc.)
    for (const m of this.getFieldMonsters(side)) {
      if (m.faceDown) continue;
      const msc = getCardScript(m.card);
      if (msc?.auraMod) {
        const mod = msc.auraMod(this, m, slot.card);
        total += stat === "atk" ? (mod.atk || 0) : (mod.def || 0);
      }
    }

    // Equip Spells attached to this monster
    if (!this.isMonsterUnaffectedBySpells(slot)) {
      for (const sSide of [0, 1]) {
        for (const s of this.getFieldBackrow(sSide)) {
          if (!s.faceDown && s.equippedTo && s.equippedTo.uid === slot.uid) {
            const esc = getCardScript(s.card);
            if (esc?.statMod) {
              const mod = esc.statMod(this, s, side, slot);
              total += stat === "atk" ? (mod.atk || 0) : (mod.def || 0);
            }
          }
        }
      }

      // Field Spells (both sides affect matching monsters in 2006!)
      for (const fSide of [0, 1]) {
        const fs = this.players[fSide].fieldSpell;
        if (fs) {
          const fsc = getCardScript(fs.card);
          if (fsc?.fieldMod) {
            const mod = fsc.fieldMod(slot.card, side, fs);
            total += stat === "atk" ? (mod.atk || 0) : (mod.def || 0);
          }
        }
      }
    }

    return Math.max(0, total);
  }

  hasPiercing(side, zone) {
    const slot = this.players[side].monsters[zone];
    if (!slot || slot.faceDown) return false;
    if (getCardScript(slot.card)?.piercing) return true;
    // Enraged Battle Ox aura
    for (const m of this.getFieldMonsters(side)) {
      const msc = getCardScript(m.card);
      if (!m.faceDown && msc?.auraPiercing && msc.auraPiercing(slot.card)) return true;
    }
    // Equip Spells
    for (const sSide of [0, 1]) {
      for (const s of this.getFieldBackrow(sSide)) {
        if (!s.faceDown && s.equippedTo?.uid === slot.uid && getCardScript(s.card)?.piercing) return true;
      }
    }
    return false;
  }

  // =========================================================================
  // LIFE POINTS, DRAW, DISCARD, SEARCH
  // =========================================================================
  drawCards(side, count, silent = false) {
    const p = this.players[side];
    const drawn = [];
    for (let i = 0; i < count; i++) {
      if (p.deck.length === 0) {
        this._declareWin(1 - side, `${p.name} decked out!`);
        return false;
      }
      const c = p.deck.pop();
      p.hand.push(c);
      drawn.push(c);
    }
    if (!silent) {
      this.log(`${p.name} drew ${count} card(s).`);
      this.emit("draw", { side, count, cards: drawn });
    }
    return true;
  }

  inflictDamage(side, amount, sourceName = "") {
    if (amount <= 0 || this.winner !== null) return;
    this.players[side].lp = Math.max(0, this.players[side].lp - amount);
    this.log(`${this.playerName(side)} took ${amount} damage${sourceName ? ` (${sourceName})` : ""}! LP: ${this.players[side].lp}`);
    this.emit("damage", { side, amount, lp: this.players[side].lp, sourceName });
    if (this.players[side].lp <= 0) {
      this._declareWin(1 - side, `${this.playerName(side)}'s Life Points reached 0!`);
    }
  }

  payLp(side, amount, sourceName = "") {
    if (amount <= 0 || this.winner !== null) return;
    this.players[side].lp = Math.max(0, this.players[side].lp - amount);
    this.log(`${this.playerName(side)} paid ${amount} LP${sourceName ? ` (${sourceName})` : ""}.`);
    this.emit("damage", { side, amount, lp: this.players[side].lp, sourceName });
    if (this.players[side].lp <= 0) {
      this._declareWin(1 - side, `${this.playerName(side)}'s Life Points reached 0!`);
    }
  }

  healLp(side, amount, sourceName = "") {
    if (amount <= 0 || this.winner !== null) return;
    this.players[side].lp += amount;
    this.log(`${this.playerName(side)} gained ${amount} LP${sourceName ? ` (${sourceName})` : ""}. LP: ${this.players[side].lp}`);
    this.emit("heal", { side, amount, lp: this.players[side].lp, sourceName });
  }

  _declareWin(winnerSide, reason) {
    if (this.winner !== null) return;
    this.winner = winnerSide;
    this.winReason = reason;
    this.log(`VICTORY: ${this.playerName(winnerSide)} wins — ${reason}`);
    this.emit("gameOver", { winner: winnerSide, reason });
  }

  requestDiscard(side, count, sourceName) {
    const p = this.players[side];
    const actual = Math.min(count, p.hand.length);
    if (actual <= 0) return;
    if (this.isHuman(side)) {
      this.pendingDiscard = { owner: side, count: actual, sourceName };
      this.emit("discardPrompt", this.pendingDiscard);
    } else {
      this._autoDiscardWeakest(side, actual, sourceName);
    }
  }

  _onCardDiscardedToGrave(side, card, graveIdx, sourceName, byOpponent = false) {
    const sc = getCardScript(card);
    sc?.onSentFromHandToGrave?.(this, { owner: side, card, graveIndex: graveIdx, sourceName });
    if (byOpponent) {
      sc?.onSentFromHandOrDeckByOpp?.(this, { owner: side, card, graveIndex: graveIdx, sourceName });
    }
  }

  resolveDiscard(handIndices) {
    if (!this.pendingDiscard) return;
    const { owner, count, sourceName, onDone } = this.pendingDiscard;
    const p = this.players[owner];
    const unique = [...new Set(handIndices)].filter((i) => i >= 0 && i < p.hand.length).sort((a, b) => b - a);
    if (unique.length < Math.min(count, p.hand.length)) return;
    for (const idx of unique.slice(0, count)) {
      const [c] = p.hand.splice(idx, 1);
      p.graveyard.push(c);
      const gi = p.graveyard.length - 1;
      this.log(`${p.name} discarded ${c.name} (${sourceName}).`);
      this.emit("discard", { side: owner, card: c, sourceName, random: false });
      this._onCardDiscardedToGrave(owner, c, gi, sourceName, false);
    }
    this.pendingDiscard = null;
    if (onDone) onDone();
    this._drainDeferred();
  }

  _autoDiscardWeakest(side, count, sourceName) {
    const p = this.players[side];
    for (let k = 0; k < count && p.hand.length > 0; k++) {
      let dropIdx = 0;
      let lowestVal = 999999;
      p.hand.forEach((c, i) => {
        const val = this.isMonsterCard(c) ? (c.atk || 0) : 1400;
        if (val < lowestVal) {
          lowestVal = val;
          dropIdx = i;
        }
      });
      const [c] = p.hand.splice(dropIdx, 1);
      p.graveyard.push(c);
      const gi = p.graveyard.length - 1;
      this.log(`${p.name} discarded ${c.name} (${sourceName}).`);
      this.emit("discard", { side, card: c, sourceName, random: false });
      this._onCardDiscardedToGrave(side, c, gi, sourceName, false);
    }
  }

  discardRandom(side, count, sourceName, byOpponent = true) {
    const p = this.players[side];
    const out = [];
    for (let i = 0; i < count && p.hand.length > 0; i++) {
      const idx = Math.floor(Math.random() * p.hand.length);
      const [c] = p.hand.splice(idx, 1);
      p.graveyard.push(c);
      const gi = p.graveyard.length - 1;
      out.push(c);
      this.log(`${p.name} discarded ${c.name} (${sourceName}).`);
      this.emit("discard", { side, card: c, sourceName, random: true });
      this._onCardDiscardedToGrave(side, c, gi, sourceName, byOpponent);
    }
    return out;
  }

  promptOptionalSetSpellTrapFromHand(side, sourceName, freeingZone = -1) {
    const p = this.players[side];
    const hasEmptyBackrow = this.getEmptyBackrowZones(side).length > 0 || freeingZone >= 0;
    const candidates = p.hand
      .map((c, idx) => ({ handIndex: idx, card: c }))
      .filter(({ card }) => {
        if (!this.isSpellCard(card) && !this.isTrapCard(card)) return false;
        if ((card.race || "").toLowerCase() === "field") return true;
        return hasEmptyBackrow;
      });
    if (!candidates.length) return false;

    if (this.isHuman(side)) {
      this.pendingHandSet = { owner: side, sourceName, freeingZone, candidates };
      this.emit("handSetPrompt", this.pendingHandSet);
      return true;
    }

    // AI prefers setting a Trap or Quick-Play Spell
    const pref = candidates.find((x) => this.isTrapCard(x.card) || (x.card.race || "").toLowerCase() === "quick-play") || candidates[0];
    this._executeHandSetBypassPhase(side, pref.handIndex, freeingZone, sourceName);
    return true;
  }

  _executeHandSetBypassPhase(side, handIndex, freeingZone, sourceName) {
    const p = this.players[side];
    if (handIndex < 0 || handIndex >= p.hand.length) return false;
    const card = p.hand[handIndex];
    if (!card || (!this.isSpellCard(card) && !this.isTrapCard(card))) return false;
    if ((card.race || "").toLowerCase() === "field") {
      p.hand.splice(handIndex, 1);
      if (p.fieldSpell) this.destroyFieldSpell(side, `Replaced by ${sourceName}`);
      p.fieldSpell = this._createBackrowSlot(side, "FIELD", card, true);
      this.log(`${p.name} Set a Field Spell (${sourceName}).`);
      this.emit("set", { owner: side, zone: "FIELD", card, sourceName });
      return true;
    }
    let z = this.getEmptyBackrowZones(side)[0];
    if (z === undefined && freeingZone >= 0) z = freeingZone;
    if (z === undefined) return false;
    p.hand.splice(handIndex, 1);
    if (p.backrow[z]) {
      const prev = p.backrow[z];
      p.backrow[z] = null;
      p.graveyard.push(prev.card);
    }
    p.backrow[z] = this._createBackrowSlot(side, z, card, true);
    this.log(`${p.name} Set a Spell/Trap from hand (${sourceName}).`);
    this.emit("set", { owner: side, zone: z, card, sourceName });
    return true;
  }

  resolveHandSet(handIndex = null) {
    if (!this.pendingHandSet) return false;
    const { owner, sourceName, freeingZone } = this.pendingHandSet;
    this.pendingHandSet = null;
    if (handIndex !== null && handIndex !== undefined) {
      this._executeHandSetBypassPhase(owner, handIndex, freeingZone, sourceName);
    } else {
      this.log(`${this.playerName(owner)} skipped setting a card from hand (${sourceName}).`);
    }
    this._drainDeferred();
    return true;
  }

  promptOptionChoice(side, sourceCard, title, options, onPick) {
    if (!options?.length) return false;
    if (this.isHuman(side)) {
      this.pendingOption = { owner: side, sourceCard, title, options, onPick };
      this.emit("optionPrompt", this.pendingOption);
      return true;
    }
    if (onPick) onPick(options[0].id);
    return false;
  }

  resolveOptionPrompt(optionId = null) {
    if (!this.pendingOption) return false;
    const { options, onPick } = this.pendingOption;
    this.pendingOption = null;
    const chosen = options.find((o) => o.id === optionId)?.id || options[0]?.id;
    if (onPick && chosen) onPick(chosen);
    this._drainDeferred();
    return true;
  }

  promptGravePick(side, sourceCard, title, candidates, onPick) {
    if (!candidates?.length) return false;
    if (this.isHuman(side) && candidates.length > 1) {
      this.pendingGravePick = { owner: side, sourceCard, title, candidates, onPick };
      this.emit("gravePickPrompt", this.pendingGravePick);
      return true;
    }
    if (onPick) onPick(candidates[0]);
    return false;
  }

  resolveGravePick(indexOrTarget = 0) {
    if (!this.pendingGravePick) return false;
    const { candidates, onPick } = this.pendingGravePick;
    this.pendingGravePick = null;
    const picked = typeof indexOrTarget === "object"
      ? indexOrTarget
      : candidates[indexOrTarget] || candidates[0];
    if (onPick && picked) onPick(picked);
    this._drainDeferred();
    return true;
  }

  promptFieldTargetPick(side, sourceCard, title, candidates, onPick) {
    if (!candidates?.length) return false;
    if (this.isHuman(side) && candidates.length > 1) {
      this.pendingFieldPick = { owner: side, sourceCard, title, candidates, onPick };
      this.emit("fieldPickPrompt", this.pendingFieldPick);
      return true;
    }
    if (onPick) onPick(candidates[0]);
    return false;
  }

  resolveFieldTargetPick(picked = null) {
    if (!this.pendingFieldPick) return false;
    const { candidates, onPick } = this.pendingFieldPick;
    this.pendingFieldPick = null;
    const choice = picked || candidates[0];
    if (onPick && choice) onPick(choice);
    this._drainDeferred();
    return true;
  }

  _queueDeckPick(req) {
    if (this.pendingDeckPick) {
      this.pendingDeckQueue.push(req);
      return;
    }
    this.pendingDeckPick = req;
    this.emit("deckPickPrompt", req);
  }

  _buildDeckCandidates(deck, predicate) {
    const map = new Map();
    deck.forEach((c, idx) => {
      if (!predicate(c)) return;
      const existing = map.get(c.id);
      if (existing) existing.count++;
      else map.set(c.id, { card: c, count: 1, deckIndex: idx });
    });
    return [...map.values()].sort((a, b) => (b.card.atk ?? 0) - (a.card.atk ?? 0));
  }

  searchDeckToHand(side, predicate, sourceName, optional = false) {
    const p = this.players[side];
    const candidates = this._buildDeckCandidates(p.deck, predicate);
    if (!candidates.length) return null;

    if (this.isHuman(side)) {
      this._queueDeckPick({
        owner: side,
        mode: "TO_HAND",
        sourceName,
        optional,
        predicate,
        candidates,
      });
      return null;
    }

    const pick = candidates[0];
    const [card] = p.deck.splice(pick.deckIndex, 1);
    p.hand.push(card);
    this.shuffleDeck(side);
    this.log(`${p.name} searched ${card.name} with ${sourceName}!`);
    this.emit("deckSearch", { owner: side, card, mode: "TO_HAND", sourceName });
    return card;
  }

  searchDeckAndSpecialSummon(side, predicate, sourceName, pos = "ATK", faceDown = false, optional = true) {
    if (this.getEmptyMonsterZones(side).length === 0) return null;
    const p = this.players[side];
    const candidates = this._buildDeckCandidates(p.deck, predicate);
    if (!candidates.length) return null;

    if (this.isHuman(side)) {
      this._queueDeckPick({
        owner: side,
        mode: "SPECIAL_SUMMON",
        sourceName,
        pos,
        faceDown,
        optional,
        predicate,
        candidates,
      });
      return null;
    }

    const pick = candidates[0];
    const [card] = p.deck.splice(pick.deckIndex, 1);
    this.shuffleDeck(side);
    return this.specialSummonCard(side, card, pos, sourceName, faceDown, { fromDeck: true });
  }

  resolveDeckPick(cardId = null) {
    if (!this.pendingDeckPick) return false;
    const req = this.pendingDeckPick;
    this.pendingDeckPick = null;
    const p = this.players[req.owner];

    let chosenId = cardId;
    if (chosenId === null || chosenId === undefined) {
      if (!req.optional && req.candidates.length > 0) {
        chosenId = req.candidates[0].card.id;
      } else {
        this.log(`${p.name} skipped ${req.sourceName}'s Deck search effect.`);
        if (this.pendingDeckQueue.length) {
          const nextReq = this.pendingDeckQueue.shift();
          this.pendingDeckPick = nextReq;
          this.emit("deckPickPrompt", nextReq);
        } else {
          this._drainDeferred();
        }
        return true;
      }
    }

    const idx = p.deck.findIndex((c) => c.id === chosenId && req.predicate(c));
    if (idx === -1) return false;

    const [card] = p.deck.splice(idx, 1);
    this.shuffleDeck(req.owner);

    if (req.mode === "TO_HAND") {
      p.hand.push(card);
      this.log(`${p.name} added ${card.name} from Deck to Hand (${req.sourceName})!`);
      this.emit("deckSearch", { owner: req.owner, card, mode: "TO_HAND", sourceName: req.sourceName });
    } else if (this.getEmptyMonsterZones(req.owner).length > 0) {
      this.specialSummonCard(req.owner, card, req.pos, req.sourceName, req.faceDown, { fromDeck: true });
    }

    if (this.pendingDeckQueue.length) {
      const nextReq = this.pendingDeckQueue.shift();
      this.pendingDeckPick = nextReq;
      this.emit("deckPickPrompt", nextReq);
    } else {
      this._drainDeferred();
    }
    return true;
  }

  moveGraveToHand(side, graveIndex, sourceName) {
    const p = this.players[side];
    if (graveIndex < 0 || graveIndex >= p.graveyard.length) return null;
    const [c] = p.graveyard.splice(graveIndex, 1);
    p.hand.push(c);
    this.log(`${p.name} recovered ${c.name} from Graveyard (${sourceName}).`);
    return c;
  }

  // =========================================================================
  // SUMMONING, FUSION, DESTRUCTION, CONTROL
  // =========================================================================
  getRequiredTributes(side, card) {
    const sc = getCardScript(card);
    if (sc?.tributeCountOverride) return sc.tributeCountOverride(this, side, card);
    const lvl = card.level || 1;
    if (lvl <= 4) return 0;
    if (lvl <= 6) return 1;
    return 2;
  }

  canNormalSummonOrSet(side, handIndex) {
    if (this.winner !== null || this.turnPlayer !== side) return { ok: false, reason: "Not your turn" };
    if (this.phase !== "MAIN1" && this.phase !== "MAIN2") return { ok: false, reason: "Main Phase only" };
    const p = this.players[side];
    if (p.summonedThisTurn || p.cannotSummonThisTurn) return { ok: false, reason: "Already Normal Summoned" };
    const card = p.hand[handIndex];
    if (!this.isMonsterCard(card)) return { ok: false, reason: "Not a monster" };
    const sc = getCardScript(card);
    if (sc?.canNormalSummon && !sc.canNormalSummon(this, side)) {
      return { ok: false, reason: "Must be Special Summoned" };
    }
    const req = Math.max(0, this.getRequiredTributes(side, card) - (p.freeTributes || 0));
    const fieldMons = this.getFieldMonsters(side);
    // Double-tribute support (Kaiser Sea Horse for LIGHT)
    let tributePower = fieldMons.length;
    if (req === 2 && (card.attribute || "").toUpperCase() === "LIGHT") {
      if (fieldMons.some((m) => !m.faceDown && getCardScript(m.card)?.doubleTributeFor === "LIGHT")) {
        tributePower = Math.max(tributePower, 2);
      }
    }
    if (tributePower < req) return { ok: false, reason: `Needs ${req} Tribute(s)` };
    if (req === 0 && this.getEmptyMonsterZones(side).length === 0) return { ok: false, reason: "Monster Zones full" };
    return { ok: true, tributesRequired: req };
  }

  normalSummonOrSet(side, handIndex, isSet = false, tributeZones = []) {
    const check = this.canNormalSummonOrSet(side, handIndex);
    if (!check.ok) return false;

    const p = this.players[side];
    const card = p.hand[handIndex];
    const baseReq = this.getRequiredTributes(side, card);
    const usedFree = Math.min(baseReq, p.freeTributes || 0);
    if (usedFree > 0) p.freeTributes -= usedFree;
    const req = check.tributesRequired;
    const tributed = [];
    for (let f = 0; f < usedFree; f++) tributed.push({ name: "Soul Exchange Tribute" });
    let chosenZones = [];

    if (req > 0) {
      let chosen = [...new Set(tributeZones)].filter((z) => p.monsters[z] !== null);
      if (chosen.length === 0) {
        // Auto pick lowest ATK tributes
        const sorted = this.getFieldMonsters(side).sort(
          (a, b) => this.getStat(side, a.zone, "atk") - this.getStat(side, b.zone, "atk")
        );
        if (
          req === 2 &&
          (card.attribute || "").toUpperCase() === "LIGHT" &&
          sorted.some((m) => !m.faceDown && getCardScript(m.card)?.doubleTributeFor === "LIGHT")
        ) {
          const ksh = sorted.find((m) => !m.faceDown && getCardScript(m.card)?.doubleTributeFor === "LIGHT");
          chosen = [ksh.zone];
        } else {
          chosen = sorted.slice(0, req).map((m) => m.zone);
        }
      }
      chosenZones = [...chosen];
      for (const z of chosen) {
        const m = p.monsters[z];
        if (m) {
          tributed.push(m.card);
          this.sendToGraveFromField(side, "monsters", z, `Tribute for ${card.name}`);
        }
      }
    }

    const empty = this.getEmptyMonsterZones(side);
    if (!empty.length) return false;
    const targetZone = empty[0];
    p.hand.splice(handIndex, 1);
    p.summonedThisTurn = true;

    const pos = isSet ? "DEF" : "ATK";
    const slot = this._createMonsterSlot(side, targetZone, card, pos, isSet, "NORMAL");
    p.monsters[targetZone] = slot;

    this.log(`${p.name} ${isSet ? "Set" : "Normal Summoned"} ${isSet ? "a monster" : card.name}${tributed.length ? ` (Tributed ${tributed.map((t) => t.name).join(", ")})` : ""}.`);
    this.emit("summon", {
      owner: side,
      zone: targetZone,
      slot,
      card: slot.card,
      isSet,
      summonType: isSet ? "SET" : (tributed.length > 0 ? "TRIBUTE" : "NORMAL"),
      tributed,
      tributeZones: chosenZones,
    });

    if (!isSet) {
      const sc = getCardScript(card);
      if (sc?.onSummon) sc.onSummon(this, { owner: side, zone: targetZone, slot, summonType: "NORMAL", tributed });
      this.lastSummoned = { owner: side, zone: targetZone, summonType: "NORMAL", faceDown: false };
      this._checkResponseWindow(1 - side, "onSummon");
    }
    return true;
  }

  canSpecialSummonFromHand(side, handIndex) {
    if (this.winner !== null || this.turnPlayer !== side) return false;
    if (this.phase !== "MAIN1" && this.phase !== "MAIN2") return false;
    if (this.players[side].cannotSummonThisTurn) return false;
    const card = this.players[side].hand[handIndex];
    const sc = getCardScript(card);
    return Boolean(sc?.canSpecialSummonFromHand && sc.canSpecialSummonFromHand(this, side));
  }

  specialSummonFromHand(side, handIndex) {
    if (!this.canSpecialSummonFromHand(side, handIndex)) return false;
    const card = this.players[side].hand[handIndex];
    const sc = getCardScript(card);
    sc.specialSummonFromHand(this, side, handIndex);
    return true;
  }

  specialSummonCard(side, card, pos = "ATK", sourceName = "", faceDown = false, extra = {}) {
    const empty = this.getEmptyMonsterZones(side);
    if (!empty.length) return null;
    const z = empty[0];
    const slot = this._createMonsterSlot(side, z, card, pos, faceDown, "SPECIAL");
    this.players[side].monsters[z] = slot;

    if (extra.equipSlot) {
      const eqOwner = extra.equipOwner ?? side;
      const eqZone = extra.equipZone;
      if (this.players[eqOwner]?.backrow[eqZone] === extra.equipSlot) {
        extra.equipSlot.equippedTo = { owner: side, zone: z, uid: slot.uid };
        slot.destroyedWithEquipUid = extra.equipSlot.uid;
        this.emit("equip", {
          equipOwner: eqOwner,
          equipZone: eqZone,
          equipCard: extra.equipSlot.card,
          targetOwner: side,
          targetZone: z,
          targetCard: slot.card,
          targetUid: slot.uid,
        });
      }
    }

    const isFusion = card.frameType === "fusion" || ["Polymerization", "Power Bond", "Miracle Fusion"].includes(sourceName);
    this.log(`${this.playerName(side)} Special Summoned ${faceDown ? "a monster" : card.name}${sourceName ? ` (${sourceName})` : ""}!`);
    this.emit("summon", {
      owner: side,
      zone: z,
      slot,
      card: slot.card,
      isSet: faceDown,
      isSpecial: true,
      isFusion,
      fromDeck: Boolean(extra.fromDeck),
      materials: extra.materials || null,
      materialZones: extra.materialZones || [],
      summonType: faceDown ? "SET" : (isFusion ? "FUSION" : "SPECIAL"),
      sourceName,
    });

    if (!faceDown) {
      const sc = getCardScript(card);
      if (sc?.onSummon) sc.onSummon(this, { owner: side, zone: z, slot, summonType: "SPECIAL", tributed: [] });
      this.lastSummoned = { owner: side, zone: z, summonType: "SPECIAL", faceDown: false };
      const paused = this._checkResponseWindow(1 - side, "onSummon", () => this._pruneOrphanedEquips());
      if (!paused) this._pruneOrphanedEquips();
    }
    return slot;
  }

  specialSummonFromGrave(summonerSide, graveOwner, graveIndex, pos = "ATK", sourceName = "", extra = {}) {
    if (this.getEmptyMonsterZones(summonerSide).length === 0) return null;
    const g = this.players[graveOwner].graveyard;
    if (graveIndex < 0 || graveIndex >= g.length) return null;
    const [card] = g.splice(graveIndex, 1);
    return this.specialSummonCard(summonerSide, card, pos, sourceName, false, extra);
  }

  canFlipSummon(side, zone) {
    if (this.winner !== null || this.turnPlayer !== side) return false;
    if (this.phase !== "MAIN1" && this.phase !== "MAIN2") return false;
    const slot = this.players[side].monsters[zone];
    return Boolean(slot && slot.faceDown && slot.turnSummoned < this.turn);
  }

  flipSummon(side, zone) {
    if (!this.canFlipSummon(side, zone)) return false;
    const slot = this.players[side].monsters[zone];
    slot.faceDown = false;
    slot.pos = "ATK";
    slot.posChangedThisTurn = true;
    this.log(`${this.playerName(side)} Flip Summoned ${slot.card.name}!`);
    this.emit("flip", { owner: side, zone, slot, card: slot.card, reason: "FLIP_SUMMON" });
    this.triggerFlip(side, zone);
    const sc = getCardScript(slot.card);
    if (sc?.onSummon) sc.onSummon(this, { owner: side, zone, slot, summonType: "FLIP", tributed: [] });
    this.lastSummoned = { owner: side, zone, summonType: "FLIP", faceDown: false };
    this._checkResponseWindow(1 - side, "onSummon");
    return true;
  }

  triggerFlip(side, zone) {
    const slot = this.players[side].monsters[zone];
    if (!slot) return;
    const sc = getCardScript(slot.card);
    if (sc?.onFlip) sc.onFlip(this, { owner: side, zone, slot });
  }

  revealCard(owner, row, zone, card, sourceName = "") {
    if (!card) return;
    this.log(`${card.name} was revealed${sourceName ? ` (${sourceName})` : ""}!`);
    this.emit("reveal", { owner, row, zone, card, sourceName });
  }

  canChangePosition(side, zone) {
    if (this.winner !== null || this.turnPlayer !== side) return false;
    if (this.phase !== "MAIN1" && this.phase !== "MAIN2") return false;
    const slot = this.players[side].monsters[zone];
    if (!slot || slot.faceDown) return false;
    if (slot.turnSummoned >= this.turn || slot.posChangedThisTurn || slot.attacksThisTurn > 0) return false;
    return true;
  }

  changePosition(side, zone) {
    if (!this.canChangePosition(side, zone)) return false;
    const slot = this.players[side].monsters[zone];
    slot.pos = slot.pos === "ATK" ? "DEF" : "ATK";
    slot.posChangedThisTurn = true;
    this.log(`${this.playerName(side)} switched ${slot.card.name} to ${slot.pos} position.`);
    this.emit("position", { owner: side, zone, slot });
    return true;
  }

  canUseMonsterIgnition(side, zone) {
    if (this.winner !== null || this.turnPlayer !== side) return false;
    if (this.phase !== "MAIN1" && this.phase !== "MAIN2") return false;
    const slot = this.players[side].monsters[zone];
    if (!slot || slot.faceDown) return false;
    const sc = getCardScript(slot.card);
    return Boolean(sc?.canIgnition && sc.canIgnition(this, { owner: side, zone, slot }));
  }

  useMonsterIgnition(side, zone) {
    if (!this.canUseMonsterIgnition(side, zone)) return false;
    const slot = this.players[side].monsters[zone];
    const sc = getCardScript(slot.card);
    this.log(`${this.playerName(side)} activated ${slot.card.name}'s effect!`);
    sc.ignite(this, { owner: side, zone, slot });
    this.emit("activate", { owner: side, card: slot.card });
    return true;
  }

  // Fusion Helpers
  getLegalFusions(side, includeGrave = false, raceFilter = null, nameIncludes = null) {
    const p = this.players[side];
    const pool = [
      ...p.hand.map((c, idx) => ({ loc: "hand", idx, card: c })),
      ...this.getFieldMonsters(side).map((m) => ({ loc: "field", zone: m.zone, card: m.card })),
      ...(includeGrave ? p.graveyard.map((c, idx) => ({ loc: "grave", idx, card: c })) : []),
    ].filter((x) => this.isMonsterCard(x.card));

    const legal = [];
    for (let fi = 0; fi < p.fusionDeck.length; fi++) {
      const f = p.fusionDeck[fi];
      if (raceFilter && (f.race || "").toLowerCase() !== raceFilter) continue;
      if (nameIncludes && !f.name.toLowerCase().includes(nameIncludes)) continue;
      const recipe = FUSION_RECIPES[f.name];
      if (!recipe) continue;

      if (recipe.exact) {
        const used = new Set();
        let ok = true;
        for (const reqName of recipe.exact) {
          let found = pool.findIndex((x, i) => !used.has(i) && x.card.name === reqName);
          if (found === -1) {
            found = pool.findIndex((x, i) => !used.has(i) && x.card.name === "King of the Swamp");
          }
          if (found === -1) {
            ok = false;
            break;
          }
          used.add(found);
        }
        if (ok) legal.push({ fusionIndex: fi, fusion: f, materialIndices: [...used], pool });
      } else if (recipe.match) {
        const matching = [];
        pool.forEach((x, i) => {
          if (recipe.match(x.card)) matching.push(i);
        });
        if (matching.length >= recipe.minMaterials) {
          legal.push({
            fusionIndex: fi,
            fusion: f,
            materialIndices: matching.slice(0, recipe.minMaterials),
            pool,
          });
        }
      }
    }
    return legal;
  }

  executeFusion(side, includeGrave, preferBanish, sourceName, raceFilter = null, nameIncludes = null) {
    const legals = this.getLegalFusions(side, includeGrave, raceFilter, nameIncludes);
    if (!legals.length) return null;
    // Prefer highest ATK fusion monster
    legals.sort((a, b) => (b.fusion.atk || 0) - (a.fusion.atk || 0));
    const pick = legals[0];
    const p = this.players[side];

    // Remove materials (reverse order for hand/grave indices)
    const chosen = pick.materialIndices.map((idx) => pick.pool[idx]);
    const materialCards = chosen.map((m) => m.card);
    const handRem = chosen.filter((m) => m.loc === "hand").map((m) => m.idx).sort((a, b) => b - a);
    const graveRem = chosen.filter((m) => m.loc === "grave").map((m) => m.idx).sort((a, b) => b - a);
    const fieldRem = chosen.filter((m) => m.loc === "field").map((m) => m.zone);

    for (const z of fieldRem) {
      if (includeGrave) this.banishFieldCard(side, "monsters", z, sourceName);
      else this.sendToGraveFromField(side, "monsters", z, sourceName);
    }
    for (const hi of handRem) {
      const [c] = p.hand.splice(hi, 1);
      (includeGrave ? p.banished : p.graveyard).push(c);
    }
    for (const gi of graveRem) {
      const [c] = p.graveyard.splice(gi, 1);
      p.banished.push(c);
    }

    const [fusionCard] = p.fusionDeck.splice(pick.fusionIndex, 1);
    return this.specialSummonCard(side, fusionCard, "ATK", sourceName, false, {
      materials: materialCards,
      materialZones: fieldRem,
    });
  }

  // =========================================================================
  // SPELL / TRAP ACTIVATION & SETTING
  // =========================================================================
  canSetSpellTrap(side, handIndex) {
    if (this.winner !== null || this.turnPlayer !== side) return false;
    if (this.phase !== "MAIN1" && this.phase !== "MAIN2") return false;
    const card = this.players[side].hand[handIndex];
    if (!this.isSpellCard(card) && !this.isTrapCard(card)) return false;
    if ((card.race || "").toLowerCase() === "field") return true;
    return this.getEmptyBackrowZones(side).length > 0;
  }

  setSpellTrap(side, handIndex) {
    if (!this.canSetSpellTrap(side, handIndex)) return false;
    const p = this.players[side];
    const card = p.hand.splice(handIndex, 1)[0];
    if ((card.race || "").toLowerCase() === "field") {
      if (p.fieldSpell) this.destroyFieldSpell(side, "Replaced Field Spell");
      p.fieldSpell = this._createBackrowSlot(side, "FIELD", card, true);
      this.log(`${p.name} Set a Field Spell.`);
      this.emit("set", { owner: side, zone: "FIELD", card });
      return true;
    }
    const z = this.getEmptyBackrowZones(side)[0];
    p.backrow[z] = this._createBackrowSlot(side, z, card, true);
    this.log(`${p.name} Set a Spell/Trap card.`);
    this.emit("set", { owner: side, zone: z, card });
    return true;
  }

  canActivateFromHand(side, handIndex) {
    if (this.winner !== null || this.turnPlayer !== side) return { ok: false };
    const card = this.players[side].hand[handIndex];
    if (!this.isSpellCard(card)) return { ok: false };
    const isQuick = (card.race || "").toLowerCase() === "quick-play";
    if (!isQuick && this.phase !== "MAIN1" && this.phase !== "MAIN2") return { ok: false };
    if (isQuick && !["STANDBY", "MAIN1", "BATTLE", "MAIN2", "END"].includes(this.phase)) return { ok: false };
    if (this.isSpellsNegatedFor(side)) return { ok: false, reason: "Spells negated by Horus LV8" };
    const isField = (card.race || "").toLowerCase() === "field";
    if (!isField && this.getEmptyBackrowZones(side).length === 0) return { ok: false, reason: "Spell/Trap zones full" };

    const sc = getCardScript(card);
    if (!sc) return { ok: false, reason: "No effect trigger" };
    if (sc.canActivate && !sc.canActivate(this, side, { handIndex })) return { ok: false, reason: "Conditions not met" };
    const needsTarget = sc.needsTarget || sc.targetSide || null;
    if (needsTarget && this.getValidTargetsFor(side, needsTarget).length === 0) {
      return { ok: false, reason: "No valid targets" };
    }
    return { ok: true, needsTarget, needsCost: sc.needsCost || null, isField };
  }

  canChainQuickPlayFromHand(side, handIndex, trigger = "any") {
    if (this.winner !== null || this.turnPlayer !== side) return false;
    const card = this.players[side].hand[handIndex];
    if (!this.isSpellCard(card)) return false;
    const isQuick = (card.race || "").toLowerCase() === "quick-play";
    if (!isQuick) return false;
    if (this.isSpellsNegatedFor(side)) return false;
    if (this.getEmptyBackrowZones(side).length === 0) return false;

    const sc = getCardScript(card);
    if (!sc || sc.kind === "COUNTER") return false;
    if (trigger === "onPhaseEnd") {
      if (sc.trigger && sc.trigger !== "any") return false;
    } else if (trigger !== "any" && sc.trigger && sc.trigger !== "any" && sc.trigger !== trigger) {
      if (!(trigger === "onTrapActivate" && sc.trigger === "onSpellTrapActivate")) return false;
    }
    if (sc.needsCost === "DISCARD_1" && this.players[side].hand.length < 2) return false;
    const needsTarget = sc.needsTarget || sc.targetSide || null;
    if (needsTarget && this.getValidTargetsFor(side, needsTarget).length === 0) return false;
    return sc.canActivate ? sc.canActivate(this, side, { handIndex, isChain: true }) : true;
  }

  _isMonsterTargetProtected(targetingSide, monSlot) {
    if (!monSlot || monSlot.faceDown) return false;
    if ((monSlot.card.race || "").toLowerCase() === "dragon") {
      const lordOnField = [0, 1].some((s) =>
        this.getFieldMonsters(s).some((m) => !m.faceDown && getCardScript(m.card)?.protectsAllDragonsFromTargeting)
      );
      if (lordOnField) return true;
      const kingOnOppField = this.getFieldMonsters(1 - targetingSide).some(
        (m) => !m.faceDown && getCardScript(m.card)?.protectsOppDragonsFromTargeting
      );
      if (kingOnOppField && monSlot.owner !== targetingSide) return true;
    }
    return false;
  }

  getValidTargetsFor(side, targetKind) {
    const opp = 1 - side;
    const out = [];
    if (!targetKind) return out;

    const pushFieldMons = (s, filterFn) => {
      for (const m of this.getFieldMonsters(s)) {
        if (this._isMonsterTargetProtected(side, m)) continue;
        if (!filterFn || filterFn(m)) out.push({ owner: s, zone: m.zone, label: m.faceDown ? "Face-Down Monster" : m.card.name, slot: m });
      }
    };
    const pushBackrow = (s) => {
      for (const b of this.getFieldBackrow(s)) {
        out.push({ owner: s, zone: b.zone, label: b.faceDown ? "Face-Down S/T" : b.card.name, slot: b });
      }
      if (this.players[s].fieldSpell) {
        out.push({ owner: s, zone: "FIELD", label: this.players[s].fieldSpell.card.name, slot: this.players[s].fieldSpell });
      }
    };
    const pushGrave = (s, filterFn) => {
      this.players[s].graveyard.forEach((c, idx) => {
        if (!filterFn || filterFn(c)) out.push({ owner: s, graveIndex: idx, label: c.name, card: c });
      });
    };

    switch (targetKind) {
      case "OPP_MONSTER": pushFieldMons(opp); break;
      case "OWN_MONSTER": pushFieldMons(side); break;
      case "ANY_MONSTER": pushFieldMons(opp); pushFieldMons(side); break;
      case "OPP_FACEUP_MONSTER": pushFieldMons(opp, (m) => !m.faceDown); break;
      case "ANY_FACEUP_MONSTER": pushFieldMons(opp, (m) => !m.faceDown); pushFieldMons(side, (m) => !m.faceDown); break;
      case "ANY_FACEDOWN_MONSTER": pushFieldMons(opp, (m) => m.faceDown); pushFieldMons(side, (m) => m.faceDown); break;
      case "OPP_BACKROW": pushBackrow(opp); break;
      case "ANY_BACKROW": pushBackrow(opp); pushBackrow(side); break;
      case "OWN_GRAVE_MONSTER": pushGrave(side, (c) => this.isMonsterCard(c)); break;
      case "ANY_GRAVE_MONSTER": pushGrave(side, (c) => this.isMonsterCard(c)); pushGrave(opp, (c) => this.isMonsterCard(c)); break;
      case "OWN_GRAVE_ZOMBIE": pushGrave(side, (c) => this.isMonsterCard(c) && (c.race || "").toLowerCase() === "zombie"); break;
      case "OWN_GRAVE_WARRIOR": pushGrave(side, (c) => this.isMonsterCard(c) && (c.race || "").toLowerCase() === "warrior"); break;
    }
    return out;
  }

  _snapshotFaceUpTargetUid(target) {
    if (!target || target.graveIndex !== undefined || target.owner === undefined || target.zone === undefined || target.zone === "FIELD") {
      return null;
    }
    const m = this.players[target.owner]?.monsters[target.zone];
    if (m && !m.faceDown && getCardScript(m.card)?.destroyWhenTargeted) {
      return m.uid;
    }
    return null;
  }

  _resolveTargetedMonsterSelfDestruct(targetedUid) {
    if (!targetedUid) return;
    for (const s of [0, 1]) {
      const m = this.players[s].monsters.find((x) => x && x.uid === targetedUid);
      if (m && !m.faceDown && getCardScript(m.card)?.destroyWhenTargeted) {
        this.destroyCard(s, "monsters", m.zone, `${m.card.name}'s Effect`);
        return;
      }
    }
  }

  activateSpellFromHand(side, handIndex, target = null, discardIdx = null) {
    const check = this.canActivateFromHand(side, handIndex);
    if (!check.ok) return false;
    const p = this.players[side];
    const card = p.hand[handIndex];
    const sc = getCardScript(card);

    // Handle discard cost if needed
    if (sc.needsCost === "DISCARD_1") {
      let di = discardIdx;
      if (di === null || di === undefined || di === handIndex) {
        di = p.hand.findIndex((_, i) => i !== handIndex);
      }
      if (di === -1) return false;
      const discarded = p.hand[di];
      // Adjust handIndex if discardIdx was before it
      if (di < handIndex) handIndex--;
      p.hand.splice(di, 1);
      p.graveyard.push(discarded);
      const gi = p.graveyard.length - 1;
      this.log(`${p.name} discarded ${discarded.name} as cost.`);
      this._onCardDiscardedToGrave(side, discarded, gi, card.name, false);
    }

    // Resolve default target if AI/caller didn't supply one
    if (check.needsTarget && !target) {
      const valids = this.getValidTargetsFor(side, check.needsTarget);
      if (!valids.length) return false;
      target = this._pickSmartDefaultTarget(side, valids, check.needsTarget);
    }
    const targetedReaperUid = this._snapshotFaceUpTargetUid(target);

    p.hand.splice(handIndex, 1);

    if (check.isField) {
      if (p.fieldSpell) this.destroyFieldSpell(side, "Replaced Field Spell");
      const slot = this._createBackrowSlot(side, "FIELD", card, false);
      p.fieldSpell = slot;
      this.log(`${p.name} activated Field Spell: ${card.name}!`);
      this.emit("activate", { owner: side, card, zone: "FIELD" });

      this.pendingChainAction = { owner: side, card, zone: "FIELD", isTrap: false };
      this.negatePendingAction = false;
      const finishField = () => {
        const negated = this.negatePendingAction;
        this.pendingChainAction = null;
        if (negated) {
          this.log(`${card.name}'s activation was negated!`);
          if (p.fieldSpell === slot) this.destroyFieldSpell(side, "Negated");
        } else if (p.fieldSpell !== slot) {
          this.log(`${card.name} was destroyed before resolving!`);
        } else {
          if (sc.activate) sc.activate(this, { owner: side, zone: "FIELD", slot, target });
          this._notifySpellPlayed();
        }
        this._pruneOrphanedEquips();
      };
      const paused = this._checkResponseWindow(1 - side, "onSpellTrapActivate", finishField);
      if (!paused) finishField();
      return true;
    }

    const z = this.getEmptyBackrowZones(side)[0];
    const slot = this._createBackrowSlot(side, z, card, false);
    p.backrow[z] = slot;
    this.log(`${p.name} activated ${card.name}!`);
    this.emit("activate", { owner: side, card, zone: z });

    // Check counter chain (Solemn Judgment / MST / Dust Tornado)
    this.pendingChainAction = { owner: side, card, zone: z, isTrap: false };
    this.negatePendingAction = false;
    const finishSpell = () => {
      const negated = this.negatePendingAction;
      this.pendingChainAction = null;
      const stillOnField = p.backrow[z] === slot;
      const mustRemainToResolve = sc.kind === "EQUIP" || sc.kind === "CONT_SPELL";

      if (negated) {
        this.log(`${card.name}'s activation was negated!`);
        if (stillOnField) this.destroyCard(side, "backrow", z, "Negated");
      } else if (mustRemainToResolve && !stillOnField) {
        this.log(`${card.name} was destroyed before resolving!`);
      } else {
        if (sc.kind === "EQUIP" && target && target.owner !== undefined && target.zone !== undefined && !sc.activate) {
          this._attachEquip(side, z, slot, target.owner, target.zone);
        } else if (sc.activate) {
          sc.activate(this, { owner: side, zone: z, slot, target });
        }
        this._resolveTargetedMonsterSelfDestruct(targetedReaperUid);
        this._notifySpellPlayed();
        if (!mustRemainToResolve && p.backrow[z] === slot) {
          p.backrow[z] = null;
          p.graveyard.push(card);
        }
      }
      this._pruneOrphanedEquips();
    };

    const paused = this._checkResponseWindow(1 - side, "onSpellTrapActivate", finishSpell);
    if (!paused) finishSpell();
    return true;
  }

  canActivateSetBackrow(side, zone, trigger = "any") {
    const slot = this.players[side].backrow[zone];
    if (!slot || !slot.faceDown) return false;
    if (this.isTrapCard(slot.card)) {
      if (slot.turnSet >= this.turn) return false; // Traps cannot be activated the turn Set
      if (this.isTrapsNegated(side) && slot.card.name !== "Royal Decree") return false;
    } else if (this.isSpellCard(slot.card)) {
      if (this.isSpellsNegatedFor(side)) return false;
      const isQuick = (slot.card.race || "").toLowerCase() === "quick-play";
      if (isQuick && slot.turnSet >= this.turn) return false;
      if (!isQuick && (this.turnPlayer !== side || (this.phase !== "MAIN1" && this.phase !== "MAIN2"))) return false;
    }
    const sc = getCardScript(slot.card);
    if (!sc) return false;
    if (trigger === "onPhaseEnd") {
      if (sc.trigger && sc.trigger !== "any") return false;
    } else if (trigger !== "any" && sc.trigger && sc.trigger !== "any" && sc.trigger !== trigger) {
      if (!(trigger === "onTrapActivate" && sc.trigger === "onSpellTrapActivate")) return false;
    }
    if (sc.trigger === "onAttackDeclare" && trigger !== "onAttackDeclare") return false;
    if (sc.trigger === "onSummon" && trigger !== "onSummon") return false;
    if (sc.trigger === "onSpellTrapActivate" && trigger !== "onSpellTrapActivate" && trigger !== "onTrapActivate") return false;
    const needsTarget = sc.needsTarget || sc.targetSide || null;
    if (needsTarget && this.getValidTargetsFor(side, needsTarget).length === 0) return false;
    return sc.canActivate ? sc.canActivate(this, side, { zone, slot }) : true;
  }

  activateSetBackrow(side, zone, target = null, isChainResponse = false) {
    const slot = this.players[side].backrow[zone];
    if (!slot) return false;
    const sc = getCardScript(slot.card);
    if (!sc) return false;

    const needsTarget = sc.needsTarget || sc.targetSide || null;
    slot.faceDown = false;
    if (needsTarget && !target) {
      const valids = this.getValidTargetsFor(side, needsTarget);
      if (!valids.length) {
        slot.faceDown = true;
        return false;
      }
      target = this._pickSmartDefaultTarget(side, valids, needsTarget);
    }
    const targetedReaperUid = this._snapshotFaceUpTargetUid(target);

    const isTrap = this.isTrapCard(slot.card);
    this.log(`${this.playerName(side)} activated ${slot.card.name}!`);
    this.emit("activate", { owner: side, card: slot.card, zone, fromSet: true });

    const finishSet = () => {
      const negated = !isChainResponse && this.negatePendingAction;
      if (!isChainResponse) this.pendingChainAction = null;
      const stillOnField = this.players[side].backrow[zone] === slot;
      const mustRemainToResolve = sc.kind === "CONT_TRAP" || sc.kind === "CONT_SPELL" || sc.kind === "EQUIP";

      if (negated) {
        this.log(`${slot.card.name}'s activation was negated!`);
        if (stillOnField) this.destroyCard(side, "backrow", zone, "Negated");
      } else if (mustRemainToResolve && !stillOnField && !isChainResponse) {
        this.log(`${slot.card.name} was destroyed before resolving!`);
      } else {
        if (sc.kind === "EQUIP" && target && target.owner !== undefined && target.zone !== undefined && !sc.activate) {
          this._attachEquip(side, zone, slot, target.owner, target.zone);
        } else if (sc.activate) {
          sc.activate(this, { owner: side, zone, slot, target });
        }
        this._resolveTargetedMonsterSelfDestruct(targetedReaperUid);
        if (this.isSpellCard(slot.card)) this._notifySpellPlayed();

        if (!mustRemainToResolve && this.players[side].backrow[zone] === slot) {
          this.players[side].backrow[zone] = null;
          this.players[side].graveyard.push(slot.card);
        }
      }
      this._pruneOrphanedEquips();
    };

    if (isChainResponse) {
      finishSet();
    } else {
      this.pendingChainAction = { owner: side, card: slot.card, zone, isTrap };
      this.negatePendingAction = false;
      const paused = this._checkResponseWindow(1 - side, isTrap ? "onTrapActivate" : "onSpellTrapActivate", finishSet);
      if (!paused) finishSet();
    }
    return true;
  }

  _notifySpellPlayed() {
    for (const side of [0, 1]) {
      for (const m of this.getFieldMonsters(side)) {
        if (!m.faceDown) getCardScript(m.card)?.onAnySpell?.(this, m);
      }
    }
  }

  _pickSmartDefaultTarget(side, valids, kind) {
    if (kind.includes("GRAVE")) {
      return valids.slice().sort((a, b) => (b.card?.atk || 0) - (a.card?.atk || 0))[0];
    }
    if (kind.includes("BACKROW")) {
      if (this.pendingChainAction && this.pendingChainAction.owner !== side) {
        const chained = valids.find(
          (v) => v.owner === this.pendingChainAction.owner && v.zone === this.pendingChainAction.zone
        );
        if (chained) return chained;
      }
      const oppBr = valids.filter((v) => v.owner !== side);
      return oppBr[0] || valids[0];
    }
    const oppMons = valids.filter((v) => v.owner !== side);
    if (oppMons.length) {
      return oppMons.sort((a, b) => this.getStat(b.owner, b.zone, "atk") - this.getStat(a.owner, a.zone, "atk"))[0];
    }
    return valids[0];
  }

  // =========================================================================
  // DESTRUCTION, BANISH, BOUNCE, CONTROL SWAP
  // =========================================================================
  destroyCard(owner, row, zone, sourceName = "") {
    const slot = this.players[owner][row][zone];
    if (!slot) return false;
    const sc = getCardScript(slot.card);
    // Dark Magician of Chaos leaves field -> banished instead of GY
    if (row === "monsters" && !slot.faceDown && sc?.banishOnLeaveField) {
      return this.banishFieldCard(owner, row, zone, sourceName || slot.card.name);
    }
    const wasFaceDown = Boolean(slot.faceDown);
    const pos = slot.pos || "ATK";
    this.players[owner][row][zone] = null;
    if (!slot.card.isToken) this.players[owner].graveyard.push(slot.card);
    this.log(`${slot.card.name} was destroyed${sourceName ? ` by ${sourceName}` : ""}!`);
    this.emit("destroy", {
      owner,
      row,
      zone,
      card: slot.card,
      artId: slot.card.artId ?? slot.card.id ?? 0,
      wasFaceDown,
      pos,
      sourceName,
    });

    if (row === "monsters") {
      this._cleanupMonsterLeave(owner, slot);
      sc?.onSentFromFieldToGrave?.(this, { owner, zone, slot, card: slot.card, wasDestroyed: true });
      // Vampire Lord / Sacred Phoenix revival when destroyed by opponent card effect
      if (
        (slot.card.name === "Vampire Lord" || slot.card.name === "Sacred Phoenix of Nephthys") &&
        sourceName && !sourceName.includes("Battle")
      ) {
        this.players[owner].reviveAtNextStandby.push(slot.card);
        this.log(`${slot.card.name} will revive during ${this.playerName(owner)}'s next Standby Phase!`);
      }
    } else if (row === "backrow" && slot.equippedTo && slot.card.name && ["Premature Burial", "Call of the Haunted"].includes(slot.card.name)) {
      const eq = slot.equippedTo;
      const mon = this.players[eq.owner]?.monsters[eq.zone];
      if (mon && mon.uid === eq.uid) this.destroyCard(eq.owner, "monsters", eq.zone, slot.card.name);
    }
    return true;
  }

  sendToGraveFromField(owner, row, zone, reason = "") {
    const slot = this.players[owner][row][zone];
    if (!slot) return false;
    const sc = getCardScript(slot.card);
    if (row === "monsters" && !slot.faceDown && sc?.banishOnLeaveField && !reason.includes("Tribute")) {
      return this.banishFieldCard(owner, row, zone, reason || slot.card.name);
    }
    this.players[owner][row][zone] = null;
    if (!slot.card.isToken) this.players[owner].graveyard.push(slot.card);
    if (row === "monsters") {
      this._cleanupMonsterLeave(owner, slot);
      sc?.onSentFromFieldToGrave?.(this, { owner, zone, slot, card: slot.card, wasDestroyed: false });
    } else if (row === "backrow" && slot.equippedTo && slot.card.name === "Call of the Haunted") {
      const eq = slot.equippedTo;
      const mon = this.players[eq.owner]?.monsters[eq.zone];
      if (mon && mon.uid === eq.uid) this.destroyCard(eq.owner, "monsters", eq.zone, "Call of the Haunted");
    }
    return true;
  }

  banishFieldCard(owner, row, zone, sourceName = "") {
    const slot = this.players[owner][row][zone];
    if (!slot) return false;
    const wasFaceDown = Boolean(slot.faceDown);
    const pos = slot.pos || "ATK";
    this.players[owner][row][zone] = null;
    if (!slot.card.isToken) this.players[owner].banished.push(slot.card);
    this.log(`${slot.card.name} was banished${sourceName ? ` (${sourceName})` : ""}!`);
    this.emit("banish", {
      owner,
      row,
      zone,
      card: slot.card,
      artId: slot.card.artId ?? slot.card.id ?? 0,
      wasFaceDown,
      pos,
      sourceName,
    });
    if (row === "monsters") this._cleanupMonsterLeave(owner, slot);
    return true;
  }

  bounceMonsterToHand(owner, zone, sourceName = "") {
    const slot = this.players[owner].monsters[zone];
    if (!slot) return false;
    this.players[owner].monsters[zone] = null;
    if (!slot.card.isToken) this.players[owner].hand.push(slot.card);
    this.log(`${slot.card.name} returned to ${this.playerName(owner)}'s hand (${sourceName}).`);
    this._cleanupMonsterLeave(owner, slot);
    return true;
  }

  destroyFieldSpell(owner, sourceName = "") {
    const fs = this.players[owner].fieldSpell;
    if (!fs) return false;
    const wasFaceDown = Boolean(fs.faceDown);
    this.players[owner].fieldSpell = null;
    this.players[owner].graveyard.push(fs.card);
    this.log(`Field Spell ${fs.card.name} was destroyed (${sourceName}).`);
    this.emit("destroy", {
      owner,
      row: "field",
      zone: "FIELD",
      card: fs.card,
      artId: fs.card.artId ?? fs.card.id ?? 0,
      wasFaceDown,
      pos: "ATK",
      sourceName,
    });
    return true;
  }

  clearEquipsOn(owner, zone) {
    const slot = this.players[owner].monsters[zone];
    if (!slot) return;
    this._cleanupMonsterLeave(owner, slot);
  }

  _cleanupMonsterLeave(owner, monSlot) {
    for (const sSide of [0, 1]) {
      for (const s of this.getFieldBackrow(sSide)) {
        if (s.equippedTo && s.equippedTo.uid === monSlot.uid) {
          this.destroyCard(sSide, "backrow", s.zone, "Equipped monster left field");
        }
      }
    }
  }

  _attachEquip(equipOwner, equipZone, eqSlot, targetOwner, targetZone) {
    const mon = this.players[targetOwner]?.monsters[targetZone];
    if (!mon || !eqSlot) return false;
    eqSlot.equippedTo = { owner: targetOwner, zone: targetZone, uid: mon.uid };
    this.emit("equip", {
      equipOwner,
      equipZone,
      equipCard: eqSlot.card,
      targetOwner,
      targetZone,
      targetCard: mon.card,
      targetUid: mon.uid,
    });
    return true;
  }

  _pruneOrphanedEquips() {
    for (const sSide of [0, 1]) {
      for (const s of [...this.getFieldBackrow(sSide)]) {
        if (s.faceDown) continue;
        const sc = getCardScript(s.card);
        const isEquipLink = sc?.kind === "EQUIP" || ["Premature Burial", "Call of the Haunted"].includes(s.card.name);
        if (!isEquipLink) continue;
        const eq = s.equippedTo;
        const mon = eq ? this.players[eq.owner]?.monsters[eq.zone] : null;
        const missing = !eq || !mon || mon.uid !== eq.uid || (sc?.kind === "EQUIP" && mon.faceDown);
        if (missing) {
          this.destroyCard(sSide, "backrow", s.zone, "Equipped target lost");
        }
      }
    }
  }

  _syncEquipTargetsForUid(monUid, newOwner, newZone) {
    for (const sSide of [0, 1]) {
      for (const s of this.getFieldBackrow(sSide)) {
        if (s.equippedTo && s.equippedTo.uid === monUid) {
          s.equippedTo.owner = newOwner;
          s.equippedTo.zone = newZone;
        }
      }
    }
  }

  takeControl(newOwner, oldOwner, oldZone, sourceName = "") {
    const empty = this.getEmptyMonsterZones(newOwner);
    if (!empty.length) return null;
    const slot = this.players[oldOwner].monsters[oldZone];
    if (!slot) return null;
    this.players[oldOwner].monsters[oldZone] = null;
    const nz = empty[0];
    slot.owner = newOwner;
    slot.zone = nz;
    if (oldOwner !== newOwner && this.turnPlayer === newOwner) {
      slot.attacksThisTurn = 0;
      slot.posChangedThisTurn = false;
    }
    this.players[newOwner].monsters[nz] = slot;
    this._syncEquipTargetsForUid(slot.uid, newOwner, nz);
    this.log(`${this.playerName(newOwner)} took control of ${slot.card.name} (${sourceName})!`);
    this.emit("controlChange", {
      card: slot.card,
      uid: slot.uid,
      fromOwner: oldOwner,
      fromZone: oldZone,
      toOwner: newOwner,
      toZone: nz,
      pos: slot.pos,
      faceDown: slot.faceDown,
      sourceName,
    });
    return slot;
  }

  swapMonsters(sideA, zoneA, sideB, zoneB) {
    const slotA = this.players[sideA].monsters[zoneA];
    const slotB = this.players[sideB].monsters[zoneB];
    if (!slotA || !slotB) return false;
    slotA.owner = sideB;
    slotA.zone = zoneB;
    slotB.owner = sideA;
    slotB.zone = zoneA;
    if (this.turnPlayer === sideB) {
      slotA.attacksThisTurn = 0;
      slotA.posChangedThisTurn = false;
    }
    if (this.turnPlayer === sideA) {
      slotB.attacksThisTurn = 0;
      slotB.posChangedThisTurn = false;
    }
    this.players[sideA].monsters[zoneA] = slotB;
    this.players[sideB].monsters[zoneB] = slotA;
    this._syncEquipTargetsForUid(slotA.uid, sideB, zoneB);
    this._syncEquipTargetsForUid(slotB.uid, sideA, zoneA);
    this.log(`Creature Swap traded ${slotA.card.name} for ${slotB.card.name}!`);
    this.emit("controlChange", {
      card: slotA.card,
      uid: slotA.uid,
      fromOwner: sideA,
      fromZone: zoneA,
      toOwner: sideB,
      toZone: zoneB,
      pos: slotA.pos,
      faceDown: slotA.faceDown,
      sourceName: "Creature Swap",
    });
    this.emit("controlChange", {
      card: slotB.card,
      uid: slotB.uid,
      fromOwner: sideB,
      fromZone: zoneB,
      toOwner: sideA,
      toZone: zoneA,
      pos: slotB.pos,
      faceDown: slotB.faceDown,
      sourceName: "Creature Swap",
    });
    return true;
  }

  // =========================================================================
  // BATTLE PHASE & COMBAT RESOLUTION
  // =========================================================================
  _canSlotAttackIgnoringPhase(side, zone) {
    if (this.winner !== null || this.turnPlayer !== side || this.turn === 1) return false;
    const slot = this.players[side].monsters[zone];
    if (!slot || slot.faceDown || slot.pos !== "ATK" || slot.cannotAttackThisTurn) return false;

    const maxAtk = getCardScript(slot.card)?.maxAttacks || 1;
    if (slot.attacksThisTurn >= maxAtk) return false;

    // Swords of Revealing Light / Threatening Roar / Gravity Bind / Level Limit / Messenger
    const opp = 1 - side;
    if (this.players[opp].roarThisTurn) return false;
    for (const s of this.getFieldBackrow(opp)) {
      if (!s.faceDown && getCardScript(s.card)?.blocksEnemyAttacks) return false;
    }
    for (const sSide of [0, 1]) {
      for (const s of this.getFieldBackrow(sSide)) {
        if (s.faceDown) continue;
        const sc = getCardScript(s.card);
        if (sc?.blocksAttackLv4Plus && (slot.card.level || 1) >= 4) return false;
        if (sc?.blocksAttackOver1500 && this.getStat(side, zone, "atk") >= 1500) return false;
      }
    }
    return true;
  }

  canAttackWith(side, zone) {
    if (this.phase !== "BATTLE") return false;
    return this._canSlotAttackIgnoringPhase(side, zone);
  }

  _isAttackTargetBlocked(defenderSide, monSlot) {
    if (!monSlot || monSlot.faceDown) return false;
    const sc = getCardScript(monSlot.card);
    if (sc?.cannotBeAttackTarget && sc.cannotBeAttackTarget(this, monSlot)) return true;
    if ((monSlot.card.race || "").toLowerCase() === "warrior") {
      const hasMarauding = this.getFieldMonsters(defenderSide).some(
        (m) => !m.faceDown && m.uid !== monSlot.uid && getCardScript(m.card)?.protectsOtherWarriorsFromAttacks
      );
      if (hasMarauding) return true;
    }
    return false;
  }

  _computeAttackTargetsForSlot(attackerSide, attackerZone) {
    const opp = 1 - attackerSide;
    const allOppMons = this.getFieldMonsters(opp);
    const attackableOpp = allOppMons.filter((m) => !this._isAttackTargetBlocked(opp, m));
    const slot = this.players[attackerSide].monsters[attackerZone];
    if (!slot) return [];
    const directScript = getCardScript(slot.card)?.directAttack;
    if (allOppMons.length === 0 || directScript) {
      const targets = attackableOpp.map((m) => ({ type: "MONSTER", owner: opp, zone: m.zone, slot: m }));
      targets.push({ type: "DIRECT", owner: opp });
      return targets;
    }
    return attackableOpp.map((m) => ({ type: "MONSTER", owner: opp, zone: m.zone, slot: m }));
  }

  getValidAttackTargets(attackerSide, attackerZone) {
    if (!this.canAttackWith(attackerSide, attackerZone)) return [];
    return this._computeAttackTargetsForSlot(attackerSide, attackerZone);
  }

  _predictAttackLethal(attackerSide, attackerZone, defenderSide, targetZone) {
    const defPlayer = this.players[defenderSide];
    if (!defPlayer || defPlayer.wabokuThisTurn) return false;
    const aSlot = this.players[attackerSide].monsters[attackerZone];
    if (!aSlot) return false;
    const atkVal = this.getStat(attackerSide, attackerZone, "atk");

    if (targetZone === null) {
      return atkVal >= defPlayer.lp;
    }
    const dSlot = defPlayer.monsters[targetZone];
    if (!dSlot || dSlot.faceDown) return false;
    const waboku = defPlayer.wabokuThisTurn;
    const dImmune = Boolean(getCardScript(dSlot.card)?.battleImmune) || waboku;
    if (dSlot.pos === "ATK") {
      const defAtk = this.getStat(defenderSide, targetZone, "atk");
      return !dImmune && atkVal > defAtk && (atkVal - defAtk) >= defPlayer.lp;
    }
    const defDef = this.getStat(defenderSide, targetZone, "def");
    return !waboku && this.hasPiercing(attackerSide, attackerZone) && atkVal > defDef && (atkVal - defDef) >= defPlayer.lp;
  }

  _inflictBattleDamage(targetSide, amount, sourceName, attackerOwner, attackerCard) {
    if (amount > 0 && amount >= this.players[targetSide].lp && this.winner === null) {
      this.emit("finalBlowImpact", { attackerOwner, targetSide, attackerCard, amount });
    }
    this.inflictDamage(targetSide, amount, sourceName);
  }

  declareAttack(attackerSide, attackerZone, targetZone = null) {
    if (!this.canAttackWith(attackerSide, attackerZone)) return false;
    const opp = 1 - attackerSide;
    const oppMons = this.getFieldMonsters(opp);
    if (targetZone === null && oppMons.length > 0 && !getCardScript(this.players[attackerSide].monsters[attackerZone].card)?.directAttack) {
      return false;
    }
    if (targetZone !== null) {
      const defSlot = this.players[opp].monsters[targetZone];
      if (!defSlot || this._isAttackTargetBlocked(opp, defSlot)) return false;
    }

    const attSlot = this.players[attackerSide].monsters[attackerZone];
    attSlot.attacksThisTurn++;

    this.pendingAttack = {
      attackerOwner: attackerSide,
      attackerZone,
      attackerUid: attSlot.uid,
      defenderOwner: opp,
      defenderZone: targetZone,
      initialDefenderUid: targetZone !== null ? (this.players[opp].monsters[targetZone]?.uid || null) : null,
      initialOppMonsterUids: oppMons.map((m) => m.uid).join(","),
      isDirect: targetZone === null,
      isLethal: this._predictAttackLethal(attackerSide, attackerZone, opp, targetZone),
      attackerCard: attSlot.card,
      negated: false,
    };

    const targetLabel = targetZone === null ? `${this.playerName(opp)} directly` : (this.players[opp].monsters[targetZone].faceDown ? "Face-Down Monster" : this.players[opp].monsters[targetZone].card.name);
    this.log(`${attSlot.card.name} attacks ${targetLabel}!`);
    this.emit("attack", { ...this.pendingAttack });

    // Response window for attack traps (Mirror Force, Sakuretsu Armor, Call of the Haunted, etc.)
    const paused = this._checkResponseWindow(opp, "onAttackDeclare", () => this._resolvePendingAttack(false));
    if (!paused) {
      this._resolvePendingAttack(false);
    }
    return true;
  }

  negateAttack() {
    if (this.pendingAttack) {
      this.pendingAttack.negated = true;
      this.log("The attack was negated!");
    }
  }

  resolveBattleReplay(choice = null) {
    if (!this.pendingReplay) return false;
    const { attackerOwner, attackerZone, pendingAttack } = this.pendingReplay;
    this.pendingReplay = null;
    if (!choice || choice.cancel) {
      this.log(`${pendingAttack.attackerCard.name}'s attack was canceled during Battle Replay.`);
      this._drainDeferred();
      return true;
    }
    const dSide = pendingAttack.defenderOwner;
    const newTargetZone = choice.type === "DIRECT" ? null : choice.zone;
    pendingAttack.defenderZone = newTargetZone;
    pendingAttack.isDirect = newTargetZone === null;
    pendingAttack.initialOppMonsterUids = this.getFieldMonsters(dSide).map((m) => m.uid).join(",");
    pendingAttack.initialDefenderUid = newTargetZone !== null ? (this.players[dSide].monsters[newTargetZone]?.uid || null) : null;
    pendingAttack.isLethal = this._predictAttackLethal(attackerOwner, attackerZone, dSide, newTargetZone);

    this.pendingAttack = pendingAttack;
    const targetLabel = newTargetZone === null
      ? `${this.playerName(dSide)} directly`
      : (this.players[dSide].monsters[newTargetZone]?.faceDown ? "Face-Down Monster" : this.players[dSide].monsters[newTargetZone]?.card?.name || "Monster");
    this.log(`Battle Replay: ${pendingAttack.attackerCard.name} attacks ${targetLabel}!`);
    this.emit("attack", { ...this.pendingAttack });
    this._resolvePendingAttack(true);
    this._drainDeferred();
    return true;
  }

  _resolvePendingAttack(skipReplayCheck = false) {
    const att = this.pendingAttack;
    this.pendingAttack = null;
    if (!att || att.negated || this.winner !== null) {
      if (this.forceEndBattlePhase) {
        this.forceEndBattlePhase = false;
        if (this.phase === "BATTLE") this.advancePhase();
      }
      return;
    }

    const aSide = att.attackerOwner;
    const dSide = att.defenderOwner;
    const aSlot = this.players[aSide].monsters[att.attackerZone];
    if (!aSlot || aSlot.uid !== att.attackerUid || aSlot.faceDown || aSlot.pos !== "ATK") return;

    if (this.players[dSide].roarThisTurn) {
      this.log(`${aSlot.card.name}'s attack stopped by Threatening Roar.`);
      return;
    }
    for (const s of this.getFieldBackrow(dSide)) {
      if (!s.faceDown && getCardScript(s.card)?.blocksEnemyAttacks) {
        this.log(`${aSlot.card.name}'s attack stopped by ${s.card.name}.`);
        return;
      }
    }

    // Official 2006 Battle Replay Check: if opponent's monster lineup changed since attack declaration
    const currentOppUids = this.getFieldMonsters(dSide).map((m) => m.uid).join(",");
    const targetGone = att.defenderZone !== null && this.players[dSide].monsters[att.defenderZone]?.uid !== att.initialDefenderUid;
    const directBlocked = att.defenderZone === null && this.getFieldMonsters(dSide).length > 0 && !getCardScript(aSlot.card)?.directAttack;
    if (!skipReplayCheck && (currentOppUids !== att.initialOppMonsterUids || targetGone || directBlocked)) {
      const targets = this._computeAttackTargetsForSlot(aSide, att.attackerZone);
      this.log(`Battle Replay triggered for ${aSlot.card.name}!`);
      this.emit("battleReplay", { attackerOwner: aSide, attackerZone: att.attackerZone, attackerCard: aSlot.card });

      if (!targets.length) return;
      if (this.isHuman(aSide)) {
        this.pendingReplay = {
          attackerOwner: aSide,
          attackerZone: att.attackerZone,
          attackerCard: aSlot.card,
          attackerAtk: this.getStat(aSide, att.attackerZone, "atk"),
          targets,
          pendingAttack: att,
        };
        this.emit("replayPrompt", this.pendingReplay);
        return;
      }

      const myAtk = this.getStat(aSide, att.attackerZone, "atk");
      const directOpt = targets.find((t) => t.type === "DIRECT");
      let chosenReplay = null;
      if (directOpt && (this.getFieldMonsters(dSide).length === 0 || myAtk > 0)) {
        chosenReplay = directOpt;
      } else {
        let bestT = null;
        let bestScore = -1;
        for (const t of targets.filter((x) => x.type === "MONSTER")) {
          const m = t.slot;
          if (!m.faceDown && m.pos === "ATK") {
            const eAtk = this.getStat(dSide, m.zone, "atk");
            if (myAtk > eAtk && eAtk + 2000 > bestScore) {
              bestScore = eAtk + 2000;
              bestT = t;
            }
          } else if (!m.faceDown && m.pos === "DEF") {
            const eDef = this.getStat(dSide, m.zone, "def");
            if (myAtk > eDef && eDef + 1500 > bestScore) {
              bestScore = eDef + 1500;
              bestT = t;
            }
          } else if (m.faceDown && myAtk >= 1400 && bestScore < 500) {
            bestScore = 500;
            bestT = t;
          }
        }
        chosenReplay = bestT;
      }
      if (!chosenReplay) {
        this.log(`${this.playerName(aSide)} canceled ${aSlot.card.name}'s attack on Battle Replay.`);
        return;
      }
      att.defenderZone = chosenReplay.type === "DIRECT" ? null : chosenReplay.zone;
      att.isDirect = att.defenderZone === null;
      att.initialOppMonsterUids = currentOppUids;
      att.initialDefenderUid = att.defenderZone !== null ? (this.players[dSide].monsters[att.defenderZone]?.uid || null) : null;
      att.isLethal = this._predictAttackLethal(aSide, att.attackerZone, dSide, att.defenderZone);
      this.pendingAttack = att;
      this.log(`Battle Replay: ${aSlot.card.name} retargets!`);
      this.emit("attack", { ...this.pendingAttack });
      this._resolvePendingAttack(true);
      return;
    }

    // Direct Attack
    if (att.defenderZone === null) {
      let dmg = this.getStat(aSide, att.attackerZone, "atk");
      if (this.players[dSide].wabokuThisTurn) dmg = 0;
      if (dmg > 0) {
        this._inflictBattleDamage(dSide, dmg, aSlot.card.name, aSide, aSlot.card);
        getCardScript(aSlot.card)?.onBattleDamage?.(this, { owner: aSide, zone: att.attackerZone, slot: aSlot, isDirect: true, amount: dmg });
      }
      this._postBattleCleanup(aSide, att.attackerZone);
      return;
    }

    const dSlot = this.players[dSide].monsters[att.defenderZone];
    if (!dSlot) return;

    const aSc = getCardScript(aSlot.card);

    // Pre-flip destruction effects (Mystic Swordsman LV2 / LV4)
    if (dSlot.faceDown && aSc?.destroyFaceDownBeforeDamageCalc) {
      const destroyedCard = dSlot.card;
      this.destroyCard(dSide, "monsters", att.defenderZone, aSlot.card.name);
      aSc?.onBattleKill?.(this, { owner: aSide, zone: att.attackerZone, slot: aSlot, destroyedCard });
      this._postBattleCleanup(aSide, att.attackerZone);
      return;
    }

    // Flip face-down defender
    if (dSlot.faceDown) {
      dSlot.faceDown = false;
      this.log(`${dSlot.card.name} was flipped face-up!`);
      this.emit("flip", { owner: dSide, zone: att.defenderZone, slot: dSlot, card: dSlot.card, reason: "BATTLE_FLIP" });
      const dsc = getCardScript(dSlot.card);
      dsc?.onFlipInBattle?.(this, { owner: dSide, zone: att.defenderZone, slot: dSlot });
      if (!aSc?.negatesFlippedMonsters) {
        this.triggerFlip(dSide, att.defenderZone);
      }
    }

    if (!this.players[aSide].monsters[att.attackerZone] || !this.players[dSide].monsters[att.defenderZone]) {
      return;
    }

    // Drillroid destroys face-up Defense Monster before Damage Calc
    if (!dSlot.faceDown && dSlot.pos === "DEF" && aSc?.destroyDefenseBeforeDamageCalc) {
      const destroyedCard = dSlot.card;
      this.destroyCard(dSide, "monsters", att.defenderZone, aSlot.card.name);
      aSc?.onBattleKill?.(this, { owner: aSide, zone: att.attackerZone, slot: aSlot, destroyedCard });
      this._postBattleCleanup(aSide, att.attackerZone);
      return;
    }

    // Skyscraper / Steamroid / Injection Fairy Lily battle boost
    let extraAtk = 0;
    const fsA = this.players[aSide].fieldSpell;
    if (fsA) extraAtk += getCardScript(fsA.card)?.battleAtkBoost?.(this, aSlot, dSlot) || 0;
    if (aSc?.battleAtkMod) extraAtk += aSc.battleAtkMod(this, aSlot, true) || 0;
    const dBattleMod = getCardScript(dSlot.card)?.battleAtkMod?.(this, dSlot, false) || 0;
    if (aSc?.onBeforeDamageCalc) {
      const baseA = this.getStat(aSide, att.attackerZone, "atk") + extraAtk;
      const baseD = this.getStat(dSide, att.defenderZone, dSlot.pos === "ATK" ? "atk" : "def") + (dSlot.pos === "ATK" ? dBattleMod : 0);
      aSc.onBeforeDamageCalc(this, { owner: aSide, zone: att.attackerZone, slot: aSlot }, baseA > baseD);
    }

    const atkVal = Math.max(0, this.getStat(aSide, att.attackerZone, "atk") + extraAtk);
    const defVal = Math.max(0, this.getStat(dSide, att.defenderZone, dSlot.pos === "ATK" ? "atk" : "def") + (dSlot.pos === "ATK" ? dBattleMod : 0));
    const waboku = this.players[dSide].wabokuThisTurn;
    const dSc = getCardScript(dSlot.card);
    const aImmune = Boolean(aSc?.battleImmune) || (atkVal === defVal && Boolean(aSc?.indestructibleByEqualAtk));
    const dImmune = Boolean(dSc?.battleImmune) || waboku || (dSlot.pos === "ATK" && atkVal === defVal && Boolean(dSc?.indestructibleByEqualAtk));

    const destroyOrBanishBattleDefeated = (loseSide, loseZone, winSc, sourceLabel) => {
      if (winSc?.banishMonstersDestroyedInBattle) {
        this.banishFieldCard(loseSide, "monsters", loseZone, sourceLabel);
      } else {
        this.destroyCard(loseSide, "monsters", loseZone, sourceLabel);
      }
    };

    if (dSlot.pos === "ATK") {
      if (atkVal > defVal) {
        const dmg = waboku ? 0 : atkVal - defVal;
        if (dmg > 0) {
          this._inflictBattleDamage(dSide, dmg, `${aSlot.card.name} Battle`, aSide, aSlot.card);
          aSc?.onBattleDamage?.(this, { owner: aSide, zone: att.attackerZone, slot: aSlot, isDirect: false, amount: dmg });
        }
        if (!dImmune) {
          const destroyedCard = dSlot.card;
          destroyOrBanishBattleDefeated(dSide, att.defenderZone, aSc, `${aSlot.card.name} (Battle)`);
          dSc?.onDestroyedByBattle?.(this, { owner: dSide, zone: att.defenderZone, slot: dSlot }, aSide, att.attackerZone);
          aSc?.onBattleKill?.(this, { owner: aSide, zone: att.attackerZone, slot: aSlot, destroyedCard });
        }
      } else if (atkVal < defVal) {
        const dmg = defVal - atkVal;
        this._inflictBattleDamage(aSide, dmg, `${dSlot.card.name} Counter`, dSide, dSlot.card);
        if (!aImmune) {
          destroyOrBanishBattleDefeated(aSide, att.attackerZone, dSc, `${dSlot.card.name} (Battle)`);
          aSc?.onDestroyedByBattle?.(this, { owner: aSide, zone: att.attackerZone, slot: aSlot }, dSide, att.defenderZone);
        }
      } else {
        if (!aImmune) {
          destroyOrBanishBattleDefeated(aSide, att.attackerZone, dSc, "Mutual Battle");
          aSc?.onDestroyedByBattle?.(this, { owner: aSide, zone: att.attackerZone, slot: aSlot }, dSide, att.defenderZone);
        }
        if (!dImmune) {
          destroyOrBanishBattleDefeated(dSide, att.defenderZone, aSc, "Mutual Battle");
          dSc?.onDestroyedByBattle?.(this, { owner: dSide, zone: att.defenderZone, slot: dSlot }, aSide, att.attackerZone);
        }
      }
    } else {
      // Defender in DEF
      if (atkVal > defVal) {
        if (this.hasPiercing(aSide, att.attackerZone) && !waboku) {
          const pierce = atkVal - defVal;
          this._inflictBattleDamage(dSide, pierce, `${aSlot.card.name} Piercing`, aSide, aSlot.card);
          aSc?.onBattleDamage?.(this, { owner: aSide, zone: att.attackerZone, slot: aSlot, isDirect: false, amount: pierce });
        }
        if (!dImmune) {
          const destroyedCard = dSlot.card;
          destroyOrBanishBattleDefeated(dSide, att.defenderZone, aSc, `${aSlot.card.name} (Battle)`);
          dSc?.onDestroyedByBattle?.(this, { owner: dSide, zone: att.defenderZone, slot: dSlot }, aSide, att.attackerZone);
          aSc?.onBattleKill?.(this, { owner: aSide, zone: att.attackerZone, slot: aSlot, destroyedCard });
        }
      } else if (atkVal < defVal) {
        this.inflictDamage(aSide, defVal - atkVal, `${dSlot.card.name} Defense`);
      }
    }

    // D.D. Warrior Lady / Ryu Kokki / Wall of Illusion / Reflect Bounder post-battle effects
    if (this.players[aSide].monsters[att.attackerZone] && this.players[dSide].monsters[att.defenderZone]) {
      aSc?.onAfterBattle?.(this, { owner: aSide, zone: att.attackerZone, slot: aSlot }, dSide, att.defenderZone, true);
    }
    if (this.players[aSide].monsters[att.attackerZone] && this.players[dSide].monsters[att.defenderZone]) {
      dSc?.onAfterBattle?.(this, { owner: dSide, zone: att.defenderZone, slot: dSlot }, aSide, att.attackerZone, false);
    }

    this._postBattleCleanup(aSide, att.attackerZone);
  }

  _postBattleCleanup(aSide, attackerZone) {
    const slot = this.players[aSide].monsters[attackerZone];
    if (!slot) return;
    slot.tempBattleAtk = 0;
    if (getCardScript(slot.card)?.postBattleDefense && slot.pos === "ATK") {
      slot.pos = "DEF";
      this.log(`${slot.card.name} switched to Defense Position after attacking.`);
    }
  }

  // =========================================================================
  // RESPONSE WINDOWS & CHAIN MODAL
  // =========================================================================
  _checkResponseWindow(responderSide, trigger, onResume = null) {
    if (this.winner !== null) return false;
    const candidates = [];
    for (const s of this.getFieldBackrow(responderSide)) {
      if (this.canActivateSetBackrow(responderSide, s.zone, trigger)) {
        candidates.push({ source: "backrow", zone: s.zone, card: s.card, slot: s });
      }
    }
    if (this.turnPlayer === responderSide) {
      this.players[responderSide].hand.forEach((c, hi) => {
        if (this.canChainQuickPlayFromHand(responderSide, hi, trigger)) {
          candidates.push({ source: "hand", handIndex: hi, card: c, zone: null });
        }
      });
    }
    if (!candidates.length) return false;

    let triggerCard = null;
    let triggerText = "Opponent took an action!";
    if ((trigger === "onSpellTrapActivate" || trigger === "onTrapActivate") && this.pendingChainAction) {
      triggerCard = this.pendingChainAction.card;
      triggerText = `${this.playerName(this.pendingChainAction.owner)} activated ${triggerCard?.name || "a Spell/Trap"}!`;
    } else if (trigger === "onAttackDeclare" && this.pendingAttack) {
      const att = this.pendingAttack;
      const aSlot = this.players[att.attackerOwner]?.monsters[att.attackerZone];
      const dSlot = att.defenderZone !== null ? this.players[att.defenderOwner]?.monsters[att.defenderZone] : null;
      triggerCard = aSlot?.card || null;
      const aAtk = aSlot ? this.getStat(att.attackerOwner, att.attackerZone, "atk") : 0;
      const defName = dSlot ? (dSlot.faceDown ? "your Set Monster" : dSlot.card.name) : "you directly";
      triggerText = `${aSlot?.card?.name || "Monster"} (${aAtk} ATK) attacks ${defName}!`;
    } else if (trigger === "onSummon" && this.lastSummoned) {
      const ls = this.lastSummoned;
      const sSlot = this.players[ls.owner]?.monsters[ls.zone];
      triggerCard = sSlot?.card || null;
      const sAtk = sSlot ? this.getStat(ls.owner, ls.zone, "atk") : 0;
      triggerText = `${this.playerName(ls.owner)} Summoned ${sSlot?.card?.name || "a Monster"} (${sAtk} ATK)!`;
    } else if (trigger === "onPhaseEnd") {
      const phaseLabel = { MAIN1: "MAIN PHASE 1", BATTLE: "BATTLE PHASE", MAIN2: "MAIN PHASE 2" }[this.phase] || this.phase;
      triggerText = `${this.playerName(1 - responderSide)} is ending ${phaseLabel}!`;
    }

    if (this.isHuman(responderSide)) {
      if (this.chainMode === "OFF") return false;
      this.pendingChain = {
        responder: responderSide,
        trigger,
        triggerCard,
        triggerText,
        candidates,
        onResume,
      };
      this.emit("chainPrompt", this.pendingChain);
      return true;
    }

    // AI / Headless decision
    let chosen = null;
    if (this.aiTrapDecider) {
      chosen = this.aiTrapDecider(this, responderSide, trigger, candidates);
    } else if (this.autoResolvePrompts && candidates.length && trigger !== "onPhaseEnd") {
      chosen = candidates[0].zone !== null ? candidates[0].zone : candidates[0];
    }

    if (chosen !== null && chosen !== undefined) {
      const cand = typeof chosen === "object"
        ? chosen
        : candidates.find((c) => c.source === "backrow" && c.zone === chosen);
      if (cand) {
        this._executeChainCandidate(responderSide, cand, triggerCard, null);
      }
    }
    if (this.hasActivePrompt()) {
      this._enqueueDeferred(onResume);
      return true;
    }
    return false;
  }

  _executeChainCandidate(responder, cand, triggerCard, explicitTarget = null) {
    if (!cand) return;
    if (cand.source === "hand") {
      const p = this.players[responder];
      const hi = cand.handIndex;
      const card = p.hand[hi];
      const sc = getCardScript(card);
      if (!card || !sc) return;
      const z = this.getEmptyBackrowZones(responder)[0];
      if (z === undefined) return;

      const needsTarget = sc.needsTarget || sc.targetSide || null;
      let target = explicitTarget;
      if (needsTarget && !target) {
        const valids = this.getValidTargetsFor(responder, needsTarget);
        if (!valids.length) return;
        target = this._pickSmartDefaultTarget(responder, valids, needsTarget);
      }
      const targetedReaperUid = this._snapshotFaceUpTargetUid(target);

      this.emit("chainLink", {
        link1Card: triggerCard || null,
        link1Owner: 1 - responder,
        link2Card: card,
        link2Owner: responder,
        isCounterNegate: sc.kind === "COUNTER",
      });

      if (sc.needsCost === "DISCARD_1") {
        const di = p.hand.findIndex((_, idx) => idx !== hi);
        if (di === -1) return;
        const discarded = p.hand[di];
        p.hand.splice(di, 1);
        p.graveyard.push(discarded);
        const adjHi = di < hi ? hi - 1 : hi;
        p.hand.splice(adjHi, 1);
        this._onCardDiscardedToGrave(responder, discarded, p.graveyard.length - 1, card.name, false);
      } else {
        p.hand.splice(hi, 1);
      }

      const slot = this._createBackrowSlot(responder, z, card, false);
      p.backrow[z] = slot;
      this.log(`${p.name} chained ${card.name} from Hand!`);
      this.emit("activate", { owner: responder, card, zone: z, fromHandChain: true });
      sc.activate?.(this, { owner: responder, zone: z, slot, target });
      this._resolveTargetedMonsterSelfDestruct(targetedReaperUid);
      this._notifySpellPlayed();
      if (p.backrow[z] === slot) {
        p.backrow[z] = null;
        p.graveyard.push(card);
      }
      this._pruneOrphanedEquips();
      return;
    }

    const respCard = this.players[responder].backrow[cand.zone]?.card || cand.card || null;
    if (respCard) {
      this.emit("chainLink", {
        link1Card: triggerCard || null,
        link1Owner: 1 - responder,
        link2Card: respCard,
        link2Owner: responder,
        isCounterNegate: getCardScript(respCard)?.kind === "COUNTER",
      });
    }
    this.activateSetBackrow(responder, cand.zone, explicitTarget, true);
  }

  resolvePendingChain(chosen = null, explicitTarget = null) {
    if (!this.pendingChain) return;
    const { responder, triggerCard, candidates, onResume } = this.pendingChain;
    this.pendingChain = null;
    if (chosen !== null && chosen !== undefined) {
      const cand = typeof chosen === "object"
        ? chosen
        : candidates.find((c) => c.source !== "hand" && c.zone === chosen) || { source: "backrow", zone: chosen };
      this._executeChainCandidate(responder, cand, triggerCard, explicitTarget);
    }
    this._runOrDefer(onResume);
    this._drainDeferred();
  }
}
