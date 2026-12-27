/**
 * Explicit 2006 Master Rules card scripts for 140+ iconic Monsters, Spells, Traps,
 * Equips, Field Spells, Flip Effects, and Fusions across Starter Decks, CPU Decks,
 * Duel Puzzles, and classic 2006 staples.
 */

import { inferFallbackScript } from "./auto_effect_parser.js";

function findBestTarget(list, scoreFn) {
  if (!list.length) return null;
  let best = list[0];
  let bestScore = scoreFn(best);
  for (let i = 1; i < list.length; i++) {
    const s = scoreFn(list[i]);
    if (s > bestScore) {
      bestScore = s;
      best = list[i];
    }
  }
  return best;
}

const SCRIPTS = {
  // =========================================================================
  // SPELLS — DRAW, SEARCH & HAND CONTROL
  // =========================================================================
  "Pot of Greed": {
    kind: "SPELL",
    canActivate: (e, o) => e.players[o].deck.length >= 2,
    activate: (e, ctx) => e.drawCards(ctx.owner, 2),
  },
  "Graceful Charity": {
    kind: "SPELL",
    canActivate: (e, o) => e.players[o].deck.length >= 3,
    activate: (e, ctx) => {
      e.drawCards(ctx.owner, 3);
      // Discard 2 weakest/excess cards (player chooses if human, AI picks smartly)
      e.requestDiscard(ctx.owner, 2, "Graceful Charity");
    },
  },
  "Pot of Avarice": {
    kind: "SPELL",
    canActivate: (e, o) =>
      e.players[o].graveyard.filter((c) => e.isMonsterCard(c)).length >= 5 &&
      e.players[o].deck.length >= 2,
    activate: (e, ctx) => {
      const p = e.players[ctx.owner];
      let returned = 0;
      for (let i = p.graveyard.length - 1; i >= 0 && returned < 5; i--) {
        if (e.isMonsterCard(p.graveyard[i])) {
          const [c] = p.graveyard.splice(i, 1);
          p.deck.push(c);
          returned++;
        }
      }
      e.shuffleDeck(ctx.owner);
      e.log(`${e.playerName(ctx.owner)} shuffled 5 monsters back and drew 2 cards.`);
      e.drawCards(ctx.owner, 2);
    },
  },
  "Upstart Goblin": {
    kind: "SPELL",
    canActivate: (e, o) => e.players[o].deck.length >= 1,
    activate: (e, ctx) => {
      e.drawCards(ctx.owner, 1);
      e.healLp(1 - ctx.owner, 1000, "Upstart Goblin");
    },
  },
  "Delinquent Duo": {
    kind: "SPELL",
    canActivate: (e, o) => e.players[o].lp > 1000 && e.players[1 - o].hand.length > 0,
    activate: (e, ctx) => {
      e.payLp(ctx.owner, 1000, "Delinquent Duo");
      e.discardRandom(1 - ctx.owner, 1, "Delinquent Duo");
      if (e.players[1 - ctx.owner].hand.length > 0) {
        e.discardRandom(1 - ctx.owner, 1, "Delinquent Duo");
      }
    },
  },
  "Reinforcement of the Army": {
    kind: "SPELL",
    canActivate: (e, o) =>
      e.players[o].deck.some(
        (c) => e.isMonsterCard(c) && (c.race || "").toLowerCase() === "warrior" && (c.level || 0) <= 4
      ),
    activate: (e, ctx) => {
      e.searchDeckToHand(
        ctx.owner,
        (c) => e.isMonsterCard(c) && (c.race || "").toLowerCase() === "warrior" && (c.level || 0) <= 4,
        "Reinforcement of the Army"
      );
    },
  },
  "The Warrior Returning Alive": {
    kind: "SPELL",
    needsTarget: "OWN_GRAVE_WARRIOR",
    canActivate: (e, o) =>
      e.players[o].graveyard.some((c) => e.isMonsterCard(c) && (c.race || "").toLowerCase() === "warrior"),
    activate: (e, ctx) => {
      if (ctx.target && typeof ctx.target.graveIndex === "number") {
        e.moveGraveToHand(ctx.owner, ctx.target.graveIndex, "The Warrior Returning Alive");
      }
    },
  },
  "The Flute of Summoning Dragon": {
    kind: "SPELL",
    canActivate: (e, o) =>
      e.getFieldMonsters(o).some((m) => m.card.name === "Lord of D.") &&
      e.getEmptyMonsterZones(o).length > 0 &&
      e.players[o].hand.some((c) => e.isMonsterCard(c) && (c.race || "").toLowerCase() === "dragon"),
    activate: (e, ctx) => {
      let count = 0;
      for (let i = e.players[ctx.owner].hand.length - 1; i >= 0 && count < 2; i--) {
        const c = e.players[ctx.owner].hand[i];
        if (e.isMonsterCard(c) && (c.race || "").toLowerCase() === "dragon" && e.getEmptyMonsterZones(ctx.owner).length > 0) {
          e.players[ctx.owner].hand.splice(i, 1);
          e.specialSummonCard(ctx.owner, c, "ATK", "The Flute of Summoning Dragon");
          count++;
        }
      }
    },
  },

  // =========================================================================
  // SPELLS — REMOVAL & CONTROL
  // =========================================================================
  "Mystical Space Typhoon": {
    kind: "QUICK",
    trigger: "any",
    needsTarget: "ANY_BACKROW",
    canActivate: (e, o, ctx) =>
      e.getFieldBackrow(1 - o).length > 0 ||
      Boolean(e.players[1 - o].fieldSpell) ||
      Boolean(e.players[o].fieldSpell) ||
      e.getFieldBackrow(o).some((s) => s.zone !== (ctx?.zone ?? -1)),
    activate: (e, ctx) => {
      if (ctx.target) {
        if (ctx.target.zone === "FIELD") {
          e.destroyFieldSpell(ctx.target.owner, "Mystical Space Typhoon");
        } else {
          e.destroyCard(ctx.target.owner, "backrow", ctx.target.zone, "Mystical Space Typhoon");
        }
      }
    },
  },
  "Heavy Storm": {
    kind: "SPELL",
    canActivate: (e) =>
      e.getFieldBackrow(0).length + e.getFieldBackrow(1).length > 0 ||
      e.players[0].fieldSpell ||
      e.players[1].fieldSpell,
    activate: (e, ctx) => {
      for (const side of [0, 1]) {
        for (const s of [...e.getFieldBackrow(side)]) {
          if (side === ctx.owner && s.zone === ctx.zone) continue;
          e.destroyCard(side, "backrow", s.zone, "Heavy Storm");
        }
        if (e.players[side].fieldSpell) e.destroyFieldSpell(side, "Heavy Storm");
      }
    },
  },
  "Dark Hole": {
    kind: "SPELL",
    canActivate: (e) => e.getFieldMonsters(0).length + e.getFieldMonsters(1).length > 0,
    activate: (e) => {
      for (const side of [0, 1]) {
        for (const m of [...e.getFieldMonsters(side)]) {
          e.destroyCard(side, "monsters", m.zone, "Dark Hole");
        }
      }
    },
  },
  "Raigeki": {
    kind: "SPELL",
    canActivate: (e, o) => e.getFieldMonsters(1 - o).length > 0,
    activate: (e, ctx) => {
      const opp = 1 - ctx.owner;
      for (const m of [...e.getFieldMonsters(opp)]) {
        e.destroyCard(opp, "monsters", m.zone, "Raigeki");
      }
    },
  },
  "Smashing Ground": {
    kind: "SPELL",
    canActivate: (e, o) => e.getFieldMonsters(1 - o).some((m) => !m.faceDown),
    activate: (e, ctx) => {
      const opp = 1 - ctx.owner;
      const faceUp = e.getFieldMonsters(opp).filter((m) => !m.faceDown);
      const target = findBestTarget(faceUp, (m) => e.getStat(opp, m.zone, "def"));
      if (target) e.destroyCard(opp, "monsters", target.zone, "Smashing Ground");
    },
  },
  "Fissure": {
    kind: "SPELL",
    canActivate: (e, o) => e.getFieldMonsters(1 - o).some((m) => !m.faceDown),
    activate: (e, ctx) => {
      const opp = 1 - ctx.owner;
      const faceUp = e.getFieldMonsters(opp).filter((m) => !m.faceDown);
      const target = findBestTarget(faceUp, (m) => -e.getStat(opp, m.zone, "atk"));
      if (target) e.destroyCard(opp, "monsters", target.zone, "Fissure");
    },
  },
  "Lightning Vortex": {
    kind: "SPELL",
    needsCost: "DISCARD_1",
    canActivate: (e, o, ctx) =>
      e.players[o].hand.some((_, idx) => idx !== (ctx?.handIndex ?? -1)) &&
      e.getFieldMonsters(1 - o).some((m) => !m.faceDown),
    activate: (e, ctx) => {
      const opp = 1 - ctx.owner;
      for (const m of [...e.getFieldMonsters(opp)]) {
        if (!m.faceDown) e.destroyCard(opp, "monsters", m.zone, "Lightning Vortex");
      }
    },
  },
  "Nobleman of Crossout": {
    kind: "SPELL",
    needsTarget: "ANY_FACEDOWN_MONSTER",
    canActivate: (e) =>
      e.getFieldMonsters(0).some((m) => m.faceDown) ||
      e.getFieldMonsters(1).some((m) => m.faceDown),
    activate: (e, ctx) => {
      if (ctx.target) {
        const slot = e.players[ctx.target.owner]?.monsters[ctx.target.zone];
        if (slot && slot.faceDown) e.revealCard(ctx.target.owner, "monsters", ctx.target.zone, slot.card, "Nobleman of Crossout");
        e.banishFieldCard(ctx.target.owner, "monsters", ctx.target.zone, "Nobleman of Crossout");
      }
    },
  },
  "Stamping Destruction": {
    kind: "SPELL",
    needsTarget: "ANY_BACKROW",
    canActivate: (e, o, ctx) =>
      e.getFieldMonsters(o).some((m) => !m.faceDown && (m.card.race || "").toLowerCase() === "dragon") &&
      (e.getFieldBackrow(1 - o).length > 0 || e.getFieldBackrow(o).some((s) => s.zone !== (ctx?.zone ?? -1))),
    activate: (e, ctx) => {
      if (ctx.target) {
        const targetOwner = ctx.target.owner;
        if (ctx.target.zone === "FIELD") e.destroyFieldSpell(targetOwner, "Stamping Destruction");
        else e.destroyCard(targetOwner, "backrow", ctx.target.zone, "Stamping Destruction");
        e.inflictDamage(targetOwner, 500, "Stamping Destruction");
      }
    },
  },
  "Dark Magic Attack": {
    kind: "SPELL",
    canActivate: (e, o) =>
      e.getFieldMonsters(o).some((m) => !m.faceDown && m.card.name === "Dark Magician") &&
      (e.getFieldBackrow(1 - o).length > 0 || !!e.players[1 - o].fieldSpell),
    activate: (e, ctx) => {
      const opp = 1 - ctx.owner;
      for (const s of [...e.getFieldBackrow(opp)]) e.destroyCard(opp, "backrow", s.zone, "Dark Magic Attack");
      if (e.players[opp].fieldSpell) e.destroyFieldSpell(opp, "Dark Magic Attack");
    },
  },
  "Thousand Knives": {
    kind: "SPELL",
    needsTarget: "OPP_MONSTER",
    canActivate: (e, o) =>
      e.getFieldMonsters(o).some((m) => !m.faceDown && m.card.name === "Dark Magician") &&
      e.getFieldMonsters(1 - o).length > 0,
    activate: (e, ctx) => {
      if (ctx.target) e.destroyCard(ctx.target.owner, "monsters", ctx.target.zone, "Thousand Knives");
    },
  },
  "Burst Stream of Destruction": {
    kind: "SPELL",
    canActivate: (e, o) =>
      e.getFieldMonsters(o).some((m) => !m.faceDown && m.card.name === "Blue-Eyes White Dragon") &&
      e.getFieldMonsters(1 - o).length > 0,
    activate: (e, ctx) => {
      const opp = 1 - ctx.owner;
      for (const m of [...e.getFieldMonsters(opp)]) e.destroyCard(opp, "monsters", m.zone, "Burst Stream of Destruction");
      for (const m of e.getFieldMonsters(ctx.owner)) {
        if (!m.faceDown && m.card.name === "Blue-Eyes White Dragon") m.cannotAttackThisTurn = true;
      }
    },
  },
  "Tribute to the Doomed": {
    kind: "SPELL",
    needsCost: "DISCARD_1",
    needsTarget: "ANY_MONSTER",
    canActivate: (e, o, ctx) =>
      e.players[o].hand.some((_, idx) => idx !== (ctx?.handIndex ?? -1)) &&
      e.getFieldMonsters(0).length + e.getFieldMonsters(1).length > 0,
    activate: (e, ctx) => {
      if (ctx.target) e.destroyCard(ctx.target.owner, "monsters", ctx.target.zone, "Tribute to the Doomed");
    },
  },

  // =========================================================================
  // SPELLS — REVIVAL, STEAL, POSITION & FUSION
  // =========================================================================
  "Monster Reborn": {
    kind: "SPELL",
    needsTarget: "ANY_GRAVE_MONSTER",
    canActivate: (e, o) =>
      e.getEmptyMonsterZones(o).length > 0 &&
      (e.players[0].graveyard.some((c) => e.isMonsterCard(c)) ||
        e.players[1].graveyard.some((c) => e.isMonsterCard(c))),
    activate: (e, ctx) => {
      if (ctx.target && typeof ctx.target.graveIndex === "number") {
        e.specialSummonFromGrave(ctx.owner, ctx.target.owner, ctx.target.graveIndex, "ATK", "Monster Reborn");
      }
    },
  },
  "Premature Burial": {
    kind: "EQUIP",
    needsTarget: "OWN_GRAVE_MONSTER",
    canActivate: (e, o) =>
      e.players[o].lp > 800 &&
      e.getEmptyMonsterZones(o).length > 0 &&
      e.players[o].graveyard.some((c) => e.isMonsterCard(c)),
    activate: (e, ctx) => {
      e.payLp(ctx.owner, 800, "Premature Burial");
      if (ctx.target && typeof ctx.target.graveIndex === "number") {
        const summoned = e.specialSummonFromGrave(ctx.owner, ctx.owner, ctx.target.graveIndex, "ATK", "Premature Burial", {
          equipSlot: ctx.slot,
          equipOwner: ctx.owner,
          equipZone: ctx.zone,
        });
        if (summoned && ctx.slot && e.players[ctx.owner].monsters[summoned.zone] === summoned && e.players[ctx.owner].backrow[ctx.zone] === ctx.slot) {
          ctx.slot.equippedTo = { owner: ctx.owner, zone: summoned.zone, uid: summoned.uid };
          summoned.destroyedWithEquipUid = ctx.slot.uid;
        }
      }
    },
  },
  "Book of Life": {
    kind: "SPELL",
    needsTarget: "OWN_GRAVE_ZOMBIE",
    canActivate: (e, o) =>
      e.getEmptyMonsterZones(o).length > 0 &&
      e.players[o].graveyard.some((c) => e.isMonsterCard(c) && (c.race || "").toLowerCase() === "zombie") &&
      e.players[1 - o].graveyard.some((c) => e.isMonsterCard(c)),
    activate: (e, ctx) => {
      if (ctx.target && typeof ctx.target.graveIndex === "number") {
        e.specialSummonFromGrave(ctx.owner, ctx.owner, ctx.target.graveIndex, "ATK", "Book of Life");
      }
      const opp = 1 - ctx.owner;
      const oppMonsters = e.players[opp].graveyard
        .map((c, idx) => ({ owner: opp, graveIndex: idx, card: c, label: c.name }))
        .filter((x) => e.isMonsterCard(x.card));
      if (!oppMonsters.length) return;
      if (e.isHuman(ctx.owner) && oppMonsters.length > 1) {
        e.promptGravePick(ctx.owner, ctx.slot.card, "Banish 1 monster from Opponent's Graveyard", oppMonsters, (picked) => {
          if (!picked) return;
          const g = e.players[opp].graveyard;
          if (picked.graveIndex >= 0 && picked.graveIndex < g.length) {
            const [rem] = g.splice(picked.graveIndex, 1);
            e.players[opp].banished.push(rem);
            e.log(`Book of Life banished ${rem.name} from ${e.playerName(opp)}'s Graveyard.`);
          }
        });
      } else {
        const idx = oppMonsters[0].graveIndex;
        const [rem] = e.players[opp].graveyard.splice(idx, 1);
        e.players[opp].banished.push(rem);
        e.log(`Book of Life banished ${rem.name} from ${e.playerName(opp)}'s Graveyard.`);
      }
    },
  },
  "Snatch Steal": {
    kind: "EQUIP",
    targetSide: "OPP_FACEUP_MONSTER",
    canActivate: (e, o) =>
      e.getEmptyMonsterZones(o).length > 0 &&
      e.getFieldMonsters(1 - o).some((m) => !m.faceDown),
    activate: (e, ctx) => {
      if (!ctx.target) return;
      const taken = e.takeControl(ctx.owner, ctx.target.owner, ctx.target.zone, "Snatch Steal");
      if (taken && ctx.slot) {
        ctx.slot.equippedTo = { owner: ctx.owner, zone: taken.zone, uid: taken.uid };
        e.emit("equip", {
          equipOwner: ctx.owner,
          equipZone: ctx.zone,
          equipCard: ctx.slot.card,
          targetOwner: ctx.owner,
          targetZone: taken.zone,
          targetCard: taken.card,
          targetUid: taken.uid,
        });
        ctx.slot.onStandby = (eng, slot) => {
          if (eng.turnPlayer === 1 - slot.owner) {
            eng.healLp(1 - slot.owner, 1000, "Snatch Steal");
          }
        };
      }
    },
  },
  "Change of Heart": {
    kind: "SPELL",
    needsTarget: "OPP_MONSTER",
    canActivate: (e, o) => e.getEmptyMonsterZones(o).length > 0 && e.getFieldMonsters(1 - o).length > 0,
    activate: (e, ctx) => {
      if (!ctx.target) return;
      const taken = e.takeControl(ctx.owner, ctx.target.owner, ctx.target.zone, "Change of Heart");
      if (taken) taken.returnAtEndPhaseTo = ctx.target.owner;
    },
  },
  "Brain Control": {
    kind: "SPELL",
    needsTarget: "OPP_FACEUP_MONSTER",
    canActivate: (e, o) =>
      e.players[o].lp > 800 &&
      e.getEmptyMonsterZones(o).length > 0 &&
      e.getFieldMonsters(1 - o).some((m) => !m.faceDown),
    activate: (e, ctx) => {
      e.payLp(ctx.owner, 800, "Brain Control");
      if (ctx.target) {
        const taken = e.takeControl(ctx.owner, ctx.target.owner, ctx.target.zone, "Brain Control");
        if (taken) taken.returnAtEndPhaseTo = ctx.target.owner;
      }
    },
  },
  "Creature Swap": {
    kind: "SPELL",
    canActivate: (e, o) => e.getFieldMonsters(o).length > 0 && e.getFieldMonsters(1 - o).length > 0,
    activate: (e, ctx) => {
      const p0 = e.getFieldMonsters(ctx.owner);
      const p1 = e.getFieldMonsters(1 - ctx.owner);
      if (!p0.length || !p1.length) return;
      const give = findBestTarget(p0, (m) => -e.getStat(ctx.owner, m.zone, "atk"));
      const take = findBestTarget(p1, (m) => e.getStat(1 - ctx.owner, m.zone, "atk"));
      e.swapMonsters(ctx.owner, give.zone, 1 - ctx.owner, take.zone);
    },
  },
  "Enemy Controller": {
    kind: "QUICK",
    trigger: "any",
    needsTarget: "OPP_FACEUP_MONSTER",
    canActivate: (e, o) => e.getFieldMonsters(1 - o).some((m) => !m.faceDown),
    activate: (e, ctx) => {
      if (!ctx.target) return;
      const m = e.players[ctx.target.owner]?.monsters[ctx.target.zone];
      if (!m || m.faceDown) return;
      const ownMons = e.getFieldMonsters(ctx.owner);
      const canSteal = ownMons.length > 0;
      const doPosSwap = () => {
        const cur = e.players[ctx.target.owner]?.monsters[ctx.target.zone];
        if (cur && !cur.faceDown) {
          cur.pos = cur.pos === "ATK" ? "DEF" : "ATK";
          e.log(`Enemy Controller switched ${cur.card.name} to ${cur.pos}!`);
        }
      };
      const doTributeSteal = (tribZone = null) => {
        const curOwn = e.getFieldMonsters(ctx.owner);
        const curTarg = e.players[ctx.target.owner]?.monsters[ctx.target.zone];
        if (!curOwn.length || !curTarg || curTarg.faceDown) return;
        const trib = tribZone !== null && e.players[ctx.owner].monsters[tribZone]
          ? e.players[ctx.owner].monsters[tribZone]
          : findBestTarget(curOwn, (x) => -e.getStat(ctx.owner, x.zone, "atk"));
        if (!trib) return;
        e.sendToGraveFromField(ctx.owner, "monsters", trib.zone, "Enemy Controller Tribute");
        const taken = e.takeControl(ctx.owner, ctx.target.owner, ctx.target.zone, "Enemy Controller");
        if (taken) taken.returnAtEndPhaseTo = ctx.target.owner;
      };

      if (canSteal && e.isHuman(ctx.owner)) {
        e.promptOptionChoice(
          ctx.owner,
          ctx.slot?.card || { name: "Enemy Controller" },
          `Enemy Controller — Target: ${m.card.name}`,
          [
            { id: "POS", label: `Change ${m.card.name} Battle Position` },
            { id: "STEAL", label: `Tribute 1 Monster -> Steal ${m.card.name} until End Phase` },
          ],
          (optId) => {
            if (optId === "STEAL") doTributeSteal();
            else doPosSwap();
          }
        );
      } else if (canSteal && ctx.mode === "STEAL") {
        doTributeSteal(ctx.tributeZone ?? null);
      } else {
        doPosSwap();
      }
    },
  },
  "Rush Recklessly": {
    kind: "QUICK",
    trigger: "any",
    needsTarget: "ANY_FACEUP_MONSTER",
    canActivate: (e) =>
      e.getFieldMonsters(0).some((m) => !m.faceDown) || e.getFieldMonsters(1).some((m) => !m.faceDown),
    activate: (e, ctx) => {
      if (!ctx.target) return;
      const m = e.players[ctx.target.owner]?.monsters[ctx.target.zone];
      if (m && !m.faceDown) {
        m.tempTurnAtk = (m.tempTurnAtk || 0) + 700;
        e.log(`Rush Recklessly boosted ${m.card.name} by +700 ATK until End Phase!`);
      }
    },
  },
  "The Reliable Guardian": {
    kind: "QUICK",
    trigger: "any",
    needsTarget: "ANY_FACEUP_MONSTER",
    canActivate: (e) =>
      e.getFieldMonsters(0).some((m) => !m.faceDown) || e.getFieldMonsters(1).some((m) => !m.faceDown),
    activate: (e, ctx) => {
      if (!ctx.target) return;
      const m = e.players[ctx.target.owner]?.monsters[ctx.target.zone];
      if (m && !m.faceDown) {
        m.tempTurnDef = (m.tempTurnDef || 0) + 700;
        e.log(`The Reliable Guardian boosted ${m.card.name} by +700 DEF until End Phase!`);
      }
    },
  },
  "Offerings to the Doomed": {
    kind: "QUICK",
    trigger: "any",
    needsTarget: "ANY_FACEUP_MONSTER",
    canActivate: (e) =>
      e.getFieldMonsters(0).some((m) => !m.faceDown) || e.getFieldMonsters(1).some((m) => !m.faceDown),
    activate: (e, ctx) => {
      if (ctx.target) {
        e.destroyCard(ctx.target.owner, "monsters", ctx.target.zone, "Offerings to the Doomed");
      }
      e.players[ctx.owner].skipNextDraw = (e.players[ctx.owner].skipNextDraw || 0) + 1;
      e.log(`${e.playerName(ctx.owner)} will skip their next Draw Phase (Offerings to the Doomed).`);
    },
  },
  "Poison of the Old Man": {
    kind: "QUICK",
    trigger: "any",
    canActivate: () => true,
    activate: (e, ctx) => {
      const opp = 1 - ctx.owner;
      if (e.isHuman(ctx.owner)) {
        e.promptOptionChoice(
          ctx.owner,
          ctx.slot?.card || { name: "Poison of the Old Man" },
          "Poison of the Old Man — Choose 1 Effect",
          [
            { id: "HEAL", label: "Gain 1200 Life Points" },
            { id: "BURN", label: "Inflict 800 Damage to Opponent" },
          ],
          (optId) => {
            if (optId === "BURN") e.inflictDamage(opp, 800, "Poison of the Old Man");
            else e.healLp(ctx.owner, 1200, "Poison of the Old Man");
          }
        );
      } else if (e.players[opp].lp <= 800) {
        e.inflictDamage(opp, 800, "Poison of the Old Man");
      } else {
        e.healLp(ctx.owner, 1200, "Poison of the Old Man");
      }
    },
  },
  "Spell Shattering Arrow": {
    kind: "QUICK",
    trigger: "any",
    canActivate: (e, o) =>
      e.getFieldBackrow(1 - o).some((s) => !s.faceDown && e.isSpellCard(s.card)) ||
      Boolean(e.players[1 - o].fieldSpell && !e.players[1 - o].fieldSpell.faceDown),
    activate: (e, ctx) => {
      const opp = 1 - ctx.owner;
      let count = 0;
      for (const s of [...e.getFieldBackrow(opp)]) {
        if (!s.faceDown && e.isSpellCard(s.card)) {
          e.destroyCard(opp, "backrow", s.zone, "Spell Shattering Arrow");
          count++;
        }
      }
      if (e.players[opp].fieldSpell && !e.players[opp].fieldSpell.faceDown) {
        e.destroyFieldSpell(opp, "Spell Shattering Arrow");
        count++;
      }
      if (count > 0) e.inflictDamage(opp, count * 500, "Spell Shattering Arrow");
    },
  },
  "Emergency Provisions": {
    kind: "QUICK",
    trigger: "any",
    canActivate: (e, o, ctx) =>
      e.getFieldBackrow(o).some((s) => s.zone !== (ctx?.zone ?? -1)) || Boolean(e.players[o].fieldSpell),
    activate: (e, ctx) => {
      let sent = 0;
      for (const s of [...e.getFieldBackrow(ctx.owner)]) {
        if (s.zone === ctx.zone) continue;
        if (e.sendToGraveFromField(ctx.owner, "backrow", s.zone, "Emergency Provisions")) sent++;
      }
      if (e.players[ctx.owner].fieldSpell) {
        e.destroyFieldSpell(ctx.owner, "Emergency Provisions");
        sent++;
      }
      if (sent > 0) e.healLp(ctx.owner, sent * 1000, "Emergency Provisions");
    },
  },
  "Reload": {
    kind: "QUICK",
    trigger: "any",
    canActivate: (e, o, ctx) =>
      e.players[o].hand.filter((_, i) => i !== (ctx?.handIndex ?? -1)).length > 0,
    activate: (e, ctx) => {
      const p = e.players[ctx.owner];
      const count = p.hand.length;
      if (count <= 0) return;
      while (p.hand.length) p.deck.push(p.hand.pop());
      e.shuffleDeck(ctx.owner);
      e.drawCards(ctx.owner, count);
    },
  },
  "Graceful Dice": {
    kind: "QUICK",
    trigger: "any",
    canActivate: (e, o) => e.getFieldMonsters(o).some((m) => !m.faceDown),
    activate: (e, ctx) => {
      const roll = Math.floor(Math.random() * 6) + 1;
      const boost = roll * 100;
      for (const m of e.getFieldMonsters(ctx.owner)) {
        if (!m.faceDown) {
          m.tempTurnAtk = (m.tempTurnAtk || 0) + boost;
          m.tempTurnDef = (m.tempTurnDef || 0) + boost;
        }
      }
      e.log(`Graceful Dice rolled a ${roll}! All your monsters gain +${boost} ATK/DEF until End Phase.`);
    },
  },
  "Pyramid Energy": {
    kind: "QUICK",
    trigger: "any",
    canActivate: (e, o) => e.getFieldMonsters(o).some((m) => !m.faceDown),
    activate: (e, ctx) => {
      for (const m of e.getFieldMonsters(ctx.owner)) {
        if (!m.faceDown) m.tempTurnAtk = (m.tempTurnAtk || 0) + 200;
      }
      e.log("Pyramid Energy granted your face-up monsters +200 ATK until End Phase!");
    },
  },
  "Mystik Wok": {
    kind: "QUICK",
    trigger: "any",
    needsTarget: "OWN_MONSTER",
    canActivate: (e, o) => e.getFieldMonsters(o).length > 0,
    activate: (e, ctx) => {
      if (!ctx.target) return;
      const m = e.players[ctx.owner]?.monsters[ctx.target.zone];
      if (!m) return;
      const gain = Math.max(e.getStat(ctx.owner, ctx.target.zone, "atk"), e.getStat(ctx.owner, ctx.target.zone, "def"));
      e.sendToGraveFromField(ctx.owner, "monsters", ctx.target.zone, "Mystik Wok");
      if (gain > 0) e.healLp(ctx.owner, gain, "Mystik Wok");
    },
  },
  "Order to Charge": {
    kind: "QUICK",
    trigger: "any",
    needsTarget: "OPP_MONSTER",
    canActivate: (e, o) =>
      e.getFieldMonsters(o).some((m) => !m.faceDown && (m.card.frameType || "").toLowerCase() === "normal") &&
      e.getFieldMonsters(1 - o).length > 0,
    activate: (e, ctx) => {
      const normalOwn = e.getFieldMonsters(ctx.owner).find((m) => !m.faceDown && (m.card.frameType || "").toLowerCase() === "normal");
      if (!normalOwn) return;
      e.sendToGraveFromField(ctx.owner, "monsters", normalOwn.zone, "Order to Charge");
      if (ctx.target) e.destroyCard(ctx.target.owner, "monsters", ctx.target.zone, "Order to Charge");
    },
  },
  "De-Fusion": {
    kind: "QUICK",
    trigger: "any",
    needsTarget: "ANY_FACEUP_MONSTER",
    canActivate: (e) =>
      [0, 1].some((s) => e.getFieldMonsters(s).some((m) => !m.faceDown && m.card.frameType === "fusion")),
    activate: (e, ctx) => {
      if (!ctx.target) return;
      const owner = ctx.target.owner;
      const m = e.players[owner]?.monsters[ctx.target.zone];
      if (!m || m.faceDown || m.card.frameType !== "fusion") return;
      e.players[owner].monsters[ctx.target.zone] = null;
      e.players[owner].fusionDeck.push(m.card);
      e._cleanupMonsterLeave(owner, m);
      e.log(`De-Fusion returned ${m.card.name} to the Fusion Deck!`);
    },
  },
  "Multiply": {
    kind: "QUICK",
    trigger: "any",
    canActivate: (e, o) => e.getFieldMonsters(o).some((m) => !m.faceDown && m.card.name === "Kuriboh"),
    activate: (e, ctx) => {
      const kuri = e.getFieldMonsters(ctx.owner).find((m) => !m.faceDown && m.card.name === "Kuriboh");
      if (!kuri) return;
      e.sendToGraveFromField(ctx.owner, "monsters", kuri.zone, "Multiply");
      const tokenCard = e.makeToken("Kuriboh Token", 300, 200, 1, "Fiend", "DARK");
      while (e.getEmptyMonsterZones(ctx.owner).length > 0) {
        e.specialSummonCard(ctx.owner, { ...tokenCard }, "DEF", "Multiply");
      }
    },
  },
  "The Flute of Summoning Kuriboh": {
    kind: "QUICK",
    trigger: "any",
    canActivate: (e, o) =>
      e.players[o].deck.some((c) => c.name === "Kuriboh" || c.name === "Winged Kuriboh"),
    activate: (e, ctx) => {
      const pred = (c) => c.name === "Kuriboh" || c.name === "Winged Kuriboh";
      if (e.getEmptyMonsterZones(ctx.owner).length > 0 && e.isHuman(ctx.owner)) {
        e.promptOptionChoice(
          ctx.owner,
          ctx.slot?.card || { name: "The Flute of Summoning Kuriboh" },
          "The Flute of Summoning Kuriboh",
          [
            { id: "HAND", label: "Add 1 Kuriboh / Winged Kuriboh to Hand" },
            { id: "SUMMON", label: "Special Summon 1 Kuriboh / Winged Kuriboh" },
          ],
          (optId) => {
            if (optId === "SUMMON") e.searchDeckAndSpecialSummon(ctx.owner, pred, "The Flute of Summoning Kuriboh", "ATK", false, false);
            else e.searchDeckToHand(ctx.owner, pred, "The Flute of Summoning Kuriboh", false);
          }
        );
      } else {
        e.searchDeckToHand(ctx.owner, pred, "The Flute of Summoning Kuriboh", false);
      }
    },
  },
  "Book of Moon": {
    kind: "QUICK",
    trigger: "any",
    needsTarget: "ANY_FACEUP_MONSTER",
    canActivate: (e) =>
      e.getFieldMonsters(0).some((m) => !m.faceDown) || e.getFieldMonsters(1).some((m) => !m.faceDown),
    activate: (e, ctx) => {
      if (!ctx.target) return;
      const m = e.players[ctx.target.owner].monsters[ctx.target.zone];
      if (m) {
        m.pos = "DEF";
        m.faceDown = true;
        e.clearEquipsOn(ctx.target.owner, ctx.target.zone);
        e.log(`Book of Moon flipped ${m.card.name} face-down!`);
        e.emit("flipDown", { owner: ctx.target.owner, zone: ctx.target.zone, card: m.card, sourceName: "Book of Moon" });
      }
    },
  },
  "Scapegoat": {
    kind: "QUICK",
    trigger: "any",
    canActivate: (e, o) =>
      !e.players[o].summonedThisTurn && e.getEmptyMonsterZones(o).length >= 1,
    activate: (e, ctx) => {
      const tokenCard = e.makeToken("Sheep Token", 0, 0, 1, "Beast", "EARTH");
      let n = 0;
      while (n < 4 && e.getEmptyMonsterZones(ctx.owner).length > 0) {
        e.specialSummonCard(ctx.owner, { ...tokenCard }, "DEF", "Scapegoat");
        n++;
      }
      e.players[ctx.owner].cannotSummonThisTurn = true;
    },
  },
  "Metamorphosis": {
    kind: "SPELL",
    needsTarget: "OWN_MONSTER",
    canActivate: (e, o) =>
      e.getFieldMonsters(o).some((m) =>
        e.players[o].fusionDeck.some((f) => (f.level || 0) === (m.card.level || 1))
      ),
    activate: (e, ctx) => {
      if (!ctx.target) return;
      const m = e.players[ctx.owner].monsters[ctx.target.zone];
      if (!m) return;
      const lvl = m.card.level || 1;
      const fIdx = e.players[ctx.owner].fusionDeck.findIndex((f) => (f.level || 0) === lvl);
      if (fIdx === -1) return;
      const matCard = m.card;
      const matZone = ctx.target.zone;
      e.sendToGraveFromField(ctx.owner, "monsters", ctx.target.zone, "Metamorphosis");
      const [fusion] = e.players[ctx.owner].fusionDeck.splice(fIdx, 1);
      e.specialSummonCard(ctx.owner, fusion, "ATK", "Metamorphosis", false, {
        materials: [matCard],
        materialZones: [matZone],
      });
    },
  },
  "Polymerization": {
    kind: "SPELL",
    canActivate: (e, o) => e.getLegalFusions(o, false).length > 0,
    activate: (e, ctx) => e.executeFusion(ctx.owner, false, false, "Polymerization"),
  },
  "Power Bond": {
    kind: "SPELL",
    canActivate: (e, o) => e.getLegalFusions(o, false, "machine").length > 0,
    activate: (e, ctx) => {
      const f = e.executeFusion(ctx.owner, false, false, "Power Bond", "machine");
      if (f) {
        f.bonusAtk = (f.bonusAtk || 0) + (f.card.atk || 0);
        e.players[ctx.owner].pendingPowerBondBurn = (e.players[ctx.owner].pendingPowerBondBurn || 0) + (f.card.atk || 0);
        e.log(`Power Bond doubled ${f.card.name}'s ATK to ${e.getStat(ctx.owner, f.zone, "atk")}!`);
      }
    },
  },
  "Miracle Fusion": {
    kind: "SPELL",
    canActivate: (e, o) => e.getLegalFusions(o, true, null, "elemental hero").length > 0,
    activate: (e, ctx) => e.executeFusion(ctx.owner, true, false, "Miracle Fusion", null, "elemental hero"),
  },
  "Limiter Removal": {
    kind: "QUICK",
    trigger: "any",
    canActivate: (e, o) =>
      e.getFieldMonsters(o).some((m) => !m.faceDown && (m.card.race || "").toLowerCase() === "machine"),
    activate: (e, ctx) => {
      for (const m of e.getFieldMonsters(ctx.owner)) {
        if (!m.faceDown && (m.card.race || "").toLowerCase() === "machine") {
          const curAtk = e.getStat(ctx.owner, m.zone, "atk");
          m.bonusAtk = (m.bonusAtk || 0) + curAtk;
          m.destroyAtEndPhase = true;
        }
      }
      e.log(`Limiter Removal DOUBLED the ATK of all Machines!`);
    },
  },
  "Magical Dimension": {
    kind: "QUICK",
    trigger: "any",
    canActivate: (e, o) =>
      e.getFieldMonsters(o).length > 0 &&
      e.players[o].hand.some((c) => e.isMonsterCard(c) && (c.race || "").toLowerCase() === "spellcaster"),
    activate: (e, ctx) => {
      const ownMons = e.getFieldMonsters(ctx.owner);
      if (!ownMons.length) return;
      const trib = findBestTarget(ownMons, (m) => -e.getStat(ctx.owner, m.zone, "atk"));
      e.sendToGraveFromField(ctx.owner, "monsters", trib.zone, "Magical Dimension");
      // Summon strongest Spellcaster from hand
      const hand = e.players[ctx.owner].hand;
      let bestIdx = -1;
      let bestAtk = -1;
      hand.forEach((c, idx) => {
        if (e.isMonsterCard(c) && (c.race || "").toLowerCase() === "spellcaster" && (c.atk || 0) > bestAtk) {
          bestAtk = c.atk || 0;
          bestIdx = idx;
        }
      });
      if (bestIdx !== -1) {
        const [sc] = hand.splice(bestIdx, 1);
        e.specialSummonCard(ctx.owner, sc, "ATK", "Magical Dimension");
      }
      const oppMons = e.getFieldMonsters(1 - ctx.owner);
      if (oppMons.length) {
        const target = findBestTarget(oppMons, (m) => e.getStat(1 - ctx.owner, m.zone, "atk"));
        e.destroyCard(1 - ctx.owner, "monsters", target.zone, "Magical Dimension");
      }
    },
  },
  "Swords of Revealing Light": {
    kind: "CONT_SPELL",
    canActivate: () => true,
    activate: (e, ctx) => {
      const opp = 1 - ctx.owner;
      for (const m of e.getFieldMonsters(opp)) {
        if (m.faceDown) {
          m.faceDown = false;
          e.revealCard(opp, "monsters", m.zone, m.card, "Swords of Revealing Light");
          e.triggerFlip(opp, m.zone);
        }
      }
      ctx.slot.turnsRemaining = 3;
      e.log("Swords of Revealing Light prevents opponent attacks for 3 turns!");
    },
    blocksEnemyAttacks: true,
  },
  "Messenger of Peace": {
    kind: "CONT_SPELL",
    canActivate: () => true,
    activate: () => {},
    blocksAttackOver1500: true,
  },
  "Level Limit - Area B": {
    kind: "CONT_SPELL",
    canActivate: () => true,
    activate: (e) => {
      for (const side of [0, 1]) {
        for (const m of e.getFieldMonsters(side)) {
          if (!m.faceDown && (m.card.level || 0) >= 4) m.pos = "DEF";
        }
      }
    },
    forceDefenseLv4Plus: true,
  },
  "Wave-Motion Cannon": {
    kind: "CONT_SPELL",
    canActivate: () => true,
    activate: (e, ctx) => {
      ctx.slot.counters = 0;
    },
    onStandby: (e, slot) => {
      if (e.turnPlayer === slot.owner) {
        slot.counters = (slot.counters || 0) + 1;
        e.log(`Wave-Motion Cannon charged to ${slot.counters} counter(s) (${slot.counters * 1000} burn).`);
      }
    },
    onIgnition: (e, ctx) => {
      const dmg = (ctx.slot.counters || 0) * 1000;
      e.sendToGraveFromField(ctx.owner, "backrow", ctx.zone, "Wave-Motion Cannon");
      if (dmg > 0) e.inflictDamage(1 - ctx.owner, dmg, "Wave-Motion Cannon");
    },
  },
  "Level Up!": {
    kind: "SPELL",
    canActivate: (e, o) =>
      e.getFieldMonsters(o).some((m) => !m.faceDown && m.card.name.includes("Horus") && !m.card.name.includes("LV8")),
    activate: (e, ctx) => {
      const horus = e.getFieldMonsters(ctx.owner).find((m) => !m.faceDown && m.card.name.includes("Horus") && !m.card.name.includes("LV8"));
      if (!horus) return;
      const nextName = horus.card.name.includes("LV4")
        ? "Horus the Black Flame Dragon LV6"
        : "Horus the Black Flame Dragon LV8";
      const nextIdx = e.players[ctx.owner].deck.findIndex((c) => c.name === nextName);
      const handIdx = e.players[ctx.owner].hand.findIndex((c) => c.name === nextName);
      let nextCard = null;
      if (handIdx !== -1) [nextCard] = e.players[ctx.owner].hand.splice(handIdx, 1);
      else if (nextIdx !== -1) {
        [nextCard] = e.players[ctx.owner].deck.splice(nextIdx, 1);
        e.shuffleDeck(ctx.owner);
      }
      if (nextCard) {
        e.sendToGraveFromField(ctx.owner, "monsters", horus.zone, "Level Up!");
        e.specialSummonCard(ctx.owner, nextCard, "ATK", "Level Up!");
      }
    },
  },

  // =========================================================================
  // EQUIP SPELLS
  // =========================================================================
  "Axe of Despair": {
    kind: "EQUIP",
    targetSide: "ANY_FACEUP_MONSTER",
    statMod: () => ({ atk: 1000, def: 0 }),
  },
  "Malevolent Nuzzler": {
    kind: "EQUIP",
    targetSide: "ANY_FACEUP_MONSTER",
    statMod: () => ({ atk: 700, def: 0 }),
  },
  "United We Stand": {
    kind: "EQUIP",
    targetSide: "ANY_FACEUP_MONSTER",
    statMod: (e, slot, monOwner) => {
      const count = e.getFieldMonsters(monOwner).filter((m) => !m.faceDown).length;
      return { atk: count * 800, def: count * 800 };
    },
  },
  "Mage Power": {
    kind: "EQUIP",
    targetSide: "ANY_FACEUP_MONSTER",
    statMod: (e, slot, monOwner) => {
      const count = e.getFieldBackrow(monOwner).length + (e.players[monOwner].fieldSpell ? 1 : 0);
      return { atk: count * 500, def: count * 500 };
    },
  },
  "Big Bang Shot": {
    kind: "EQUIP",
    targetSide: "ANY_FACEUP_MONSTER",
    statMod: () => ({ atk: 400, def: 0 }),
    piercing: true,
  },
  "Fairy Meteor Crush": {
    kind: "EQUIP",
    targetSide: "ANY_FACEUP_MONSTER",
    statMod: () => ({ atk: 0, def: 0 }),
    piercing: true,
  },
  "Megamorph": {
    kind: "EQUIP",
    targetSide: "ANY_FACEUP_MONSTER",
    statMod: (e, slot, monOwner, monSlot) => {
      const lpSelf = e.players[slot.owner].lp;
      const lpOpp = e.players[1 - slot.owner].lp;
      const base = monSlot.card.atk || 0;
      if (lpSelf < lpOpp) return { atk: base, def: 0 };
      if (lpSelf > lpOpp) return { atk: -Math.floor(base / 2), def: 0 };
      return { atk: 0, def: 0 };
    },
  },

  // =========================================================================
  // FIELD SPELLS
  // =========================================================================
  "Yami": {
    kind: "FIELD",
    fieldMod: (c) => {
      const r = (c.race || "").toLowerCase();
      if (r === "fiend" || r === "spellcaster") return { atk: 200, def: 200 };
      if (r === "fairy") return { atk: -200, def: -200 };
      return { atk: 0, def: 0 };
    },
  },
  "Mountain": {
    kind: "FIELD",
    fieldMod: (c) => {
      const r = (c.race || "").toLowerCase();
      if (r === "dragon" || r === "winged beast" || r === "thunder") return { atk: 200, def: 200 };
      return { atk: 0, def: 0 };
    },
  },
  "Sogen": {
    kind: "FIELD",
    fieldMod: (c) => {
      const r = (c.race || "").toLowerCase();
      if (r === "warrior" || r === "beast-warrior") return { atk: 200, def: 200 };
      return { atk: 0, def: 0 };
    },
  },
  "Umi": {
    kind: "FIELD",
    fieldMod: (c) => {
      const r = (c.race || "").toLowerCase();
      if (["fish", "sea serpent", "thunder", "aqua"].includes(r)) return { atk: 200, def: 200 };
      if (r === "machine" || r === "pyro") return { atk: -200, def: -200 };
      return { atk: 0, def: 0 };
    },
  },
  "A Legendary Ocean": {
    kind: "FIELD",
    fieldMod: (c) => ((c.attribute || "").toUpperCase() === "WATER" ? { atk: 200, def: 200 } : { atk: 0, def: 0 }),
  },
  "Mystic Plasma Zone": {
    kind: "FIELD",
    fieldMod: (c) => ((c.attribute || "").toUpperCase() === "DARK" ? { atk: 500, def: -400 } : { atk: 0, def: 0 }),
  },
  "Luminous Spark": {
    kind: "FIELD",
    fieldMod: (c) => ((c.attribute || "").toUpperCase() === "LIGHT" ? { atk: 500, def: -400 } : { atk: 0, def: 0 }),
  },
  "Molten Destruction": {
    kind: "FIELD",
    fieldMod: (c) => ((c.attribute || "").toUpperCase() === "FIRE" ? { atk: 500, def: -400 } : { atk: 0, def: 0 }),
  },
  "Gaia Power": {
    kind: "FIELD",
    fieldMod: (c) => ((c.attribute || "").toUpperCase() === "EARTH" ? { atk: 500, def: -400 } : { atk: 0, def: 0 }),
  },
  "Skyscraper": {
    kind: "FIELD",
    fieldMod: () => ({ atk: 0, def: 0 }),
    battleAtkBoost: (e, attacker, defender) => {
      if (attacker.card.name.includes("Elemental HERO") && attacker.card.atk < (defender ? defender.card.atk : 0)) {
        return 1000;
      }
      return 0;
    },
  },

  // =========================================================================
  // TRAPS
  // =========================================================================
  "Mirror Force": {
    kind: "TRAP",
    trigger: "onAttackDeclare",
    canActivate: (e, o) =>
      e.pendingAttack &&
      e.pendingAttack.attackerOwner !== o &&
      e.getFieldMonsters(1 - o).some((m) => m.pos === "ATK" && !m.faceDown),
    activate: (e, ctx) => {
      const opp = 1 - ctx.owner;
      for (const m of [...e.getFieldMonsters(opp)]) {
        if (m.pos === "ATK" && !m.faceDown) e.destroyCard(opp, "monsters", m.zone, "Mirror Force");
      }
      e.negateAttack();
    },
  },
  "Sakuretsu Armor": {
    kind: "TRAP",
    trigger: "onAttackDeclare",
    canActivate: (e, o) => e.pendingAttack && e.pendingAttack.attackerOwner !== o,
    activate: (e) => {
      const att = e.pendingAttack;
      if (!att) return;
      e.destroyCard(att.attackerOwner, "monsters", att.attackerZone, "Sakuretsu Armor");
      e.negateAttack();
    },
  },
  "Widespread Ruin": {
    kind: "TRAP",
    trigger: "onAttackDeclare",
    canActivate: (e, o) => e.pendingAttack && e.pendingAttack.attackerOwner !== o,
    activate: (e, ctx) => {
      const opp = 1 - ctx.owner;
      const atkList = e.getFieldMonsters(opp).filter((m) => m.pos === "ATK" && !m.faceDown);
      const target = findBestTarget(atkList, (m) => e.getStat(opp, m.zone, "atk"));
      if (target) e.destroyCard(opp, "monsters", target.zone, "Widespread Ruin");
      e.negateAttack();
    },
  },
  "Magic Cylinder": {
    kind: "TRAP",
    trigger: "onAttackDeclare",
    canActivate: (e, o) => e.pendingAttack && e.pendingAttack.attackerOwner !== o,
    activate: (e) => {
      const att = e.pendingAttack;
      if (!att) return;
      const dmg = e.getStat(att.attackerOwner, att.attackerZone, "atk");
      e.negateAttack();
      e.inflictDamage(att.attackerOwner, dmg, "Magic Cylinder");
    },
  },
  "Negate Attack": {
    kind: "COUNTER",
    trigger: "onAttackDeclare",
    canActivate: (e, o) => e.pendingAttack && e.pendingAttack.attackerOwner !== o,
    activate: (e) => {
      e.negateAttack();
      e.forceEndBattlePhase = true;
    },
  },
  "Enchanted Javelin": {
    kind: "TRAP",
    trigger: "onAttackDeclare",
    canActivate: (e, o) => e.pendingAttack && e.pendingAttack.attackerOwner !== o,
    activate: (e, ctx) => {
      const att = e.pendingAttack;
      if (!att) return;
      const heal = e.getStat(att.attackerOwner, att.attackerZone, "atk");
      e.healLp(ctx.owner, heal, "Enchanted Javelin");
    },
  },
  "Waboku": {
    kind: "TRAP",
    trigger: "any",
    canActivate: (e, o) => e.turnPlayer !== o,
    activate: (e, ctx) => {
      e.players[ctx.owner].wabokuThisTurn = true;
      e.log("Waboku protects monsters and Life Points from battle damage this turn!");
    },
  },
  "Threatening Roar": {
    kind: "TRAP",
    trigger: "any",
    canActivate: (e, o) => e.turnPlayer !== o && e.phase !== "END",
    activate: (e) => {
      e.players[1 - e.turnPlayer].roarThisTurn = true;
      if (e.pendingAttack) e.negateAttack();
      e.forceEndBattlePhase = true;
    },
  },
  "Torrential Tribute": {
    kind: "TRAP",
    trigger: "onSummon",
    canActivate: (e) =>
      e.lastSummoned &&
      e.getFieldMonsters(0).length + e.getFieldMonsters(1).length > 0,
    activate: (e) => {
      for (const side of [0, 1]) {
        for (const m of [...e.getFieldMonsters(side)]) {
          e.destroyCard(side, "monsters", m.zone, "Torrential Tribute");
        }
      }
    },
  },
  "Trap Hole": {
    kind: "TRAP",
    trigger: "onSummon",
    canActivate: (e, o) => {
      const ls = e.lastSummoned;
      if (!ls || ls.owner === o || ls.summonType === "SPECIAL" || ls.faceDown) return false;
      const m = e.players[ls.owner].monsters[ls.zone];
      return m && e.getStat(ls.owner, ls.zone, "atk") >= 1000;
    },
    activate: (e) => {
      const ls = e.lastSummoned;
      if (ls) e.destroyCard(ls.owner, "monsters", ls.zone, "Trap Hole");
    },
  },
  "Bottomless Trap Hole": {
    kind: "TRAP",
    trigger: "onSummon",
    canActivate: (e, o) => {
      const ls = e.lastSummoned;
      if (!ls || ls.owner === o || ls.faceDown) return false;
      const m = e.players[ls.owner].monsters[ls.zone];
      return m && e.getStat(ls.owner, ls.zone, "atk") >= 1500;
    },
    activate: (e) => {
      const ls = e.lastSummoned;
      if (ls) e.banishFieldCard(ls.owner, "monsters", ls.zone, "Bottomless Trap Hole");
    },
  },
  "Call of the Haunted": {
    kind: "CONT_TRAP",
    trigger: "any",
    needsTarget: "OWN_GRAVE_MONSTER",
    canActivate: (e, o) =>
      e.getEmptyMonsterZones(o).length > 0 &&
      e.players[o].graveyard.some((c) => e.isMonsterCard(c)),
    activate: (e, ctx) => {
      if (ctx.target && typeof ctx.target.graveIndex === "number") {
        const summoned = e.specialSummonFromGrave(ctx.owner, ctx.owner, ctx.target.graveIndex, "ATK", "Call of the Haunted", {
          equipSlot: ctx.slot,
          equipOwner: ctx.owner,
          equipZone: ctx.zone,
        });
        if (summoned && ctx.slot && e.players[ctx.owner].monsters[summoned.zone] === summoned && e.players[ctx.owner].backrow[ctx.zone] === ctx.slot) {
          ctx.slot.equippedTo = { owner: ctx.owner, zone: summoned.zone, uid: summoned.uid };
          summoned.destroyedWithEquipUid = ctx.slot.uid;
        }
      }
    },
  },
  "Ring of Destruction": {
    kind: "TRAP",
    trigger: "any",
    needsTarget: "ANY_FACEUP_MONSTER",
    canActivate: (e) =>
      e.getFieldMonsters(0).some((m) => !m.faceDown) || e.getFieldMonsters(1).some((m) => !m.faceDown),
    activate: (e, ctx) => {
      if (!ctx.target) return;
      const m = e.players[ctx.target.owner].monsters[ctx.target.zone];
      if (!m || m.faceDown) return;
      const dmg = e.getStat(ctx.target.owner, ctx.target.zone, "atk");
      e.destroyCard(ctx.target.owner, "monsters", ctx.target.zone, "Ring of Destruction");
      e.inflictDamage(0, dmg, "Ring of Destruction");
      e.inflictDamage(1, dmg, "Ring of Destruction");
    },
  },
  "Dust Tornado": {
    kind: "TRAP",
    trigger: "any",
    needsTarget: "OPP_BACKROW",
    canActivate: (e, o) => e.getFieldBackrow(1 - o).length > 0 || !!e.players[1 - o].fieldSpell,
    activate: (e, ctx) => {
      if (ctx.target) {
        if (ctx.target.zone === "FIELD") e.destroyFieldSpell(ctx.target.owner, "Dust Tornado");
        else e.destroyCard(ctx.target.owner, "backrow", ctx.target.zone, "Dust Tornado");
      }
      e.promptOptionalSetSpellTrapFromHand(ctx.owner, "Dust Tornado", ctx.zone);
    },
  },
  "Compulsory Evacuation Device": {
    kind: "TRAP",
    trigger: "any",
    needsTarget: "ANY_MONSTER",
    canActivate: (e) => e.getFieldMonsters(0).length + e.getFieldMonsters(1).length > 0,
    activate: (e, ctx) => {
      if (ctx.target) e.bounceMonsterToHand(ctx.target.owner, ctx.target.zone, "Compulsory Evacuation Device");
    },
  },
  "Ceasefire": {
    kind: "TRAP",
    trigger: "any",
    canActivate: (e) => e.getFieldMonsters(0).length + e.getFieldMonsters(1).length > 0,
    activate: (e, ctx) => {
      let effectCount = 0;
      for (const side of [0, 1]) {
        for (const m of e.getFieldMonsters(side)) {
          if (m.faceDown) {
            m.faceDown = false;
            e.revealCard(side, "monsters", m.zone, m.card, "Ceasefire");
          }
          if (m.card.frameType === "effect") effectCount++;
        }
      }
      if (effectCount > 0) e.inflictDamage(1 - ctx.owner, effectCount * 500, "Ceasefire");
    },
  },
  "Jar of Greed": {
    kind: "TRAP",
    trigger: "any",
    canActivate: (e, o) => e.players[o].deck.length >= 1,
    activate: (e, ctx) => e.drawCards(ctx.owner, 1),
  },
  "Gravity Bind": {
    kind: "CONT_TRAP",
    trigger: "any",
    canActivate: () => true,
    activate: () => {},
    blocksAttackLv4Plus: true,
  },
  "Royal Decree": {
    kind: "CONT_TRAP",
    trigger: "any",
    canActivate: () => true,
    activate: () => {},
    negatesOtherTraps: true,
  },
  "Solemn Judgment": {
    kind: "COUNTER",
    trigger: "onSpellTrapActivate",
    canActivate: (e, o) => e.players[o].lp >= 2 && !!e.pendingChainAction,
    activate: (e, ctx) => {
      const cost = Math.floor(e.players[ctx.owner].lp / 2);
      e.payLp(ctx.owner, cost, "Solemn Judgment");
      e.negatePendingAction = true;
    },
  },
  "Seven Tools of the Bandit": {
    kind: "COUNTER",
    trigger: "onTrapActivate",
    canActivate: (e, o) => e.players[o].lp > 1000 && !!e.pendingChainAction && e.pendingChainAction.isTrap,
    activate: (e, ctx) => {
      e.payLp(ctx.owner, 1000, "Seven Tools of the Bandit");
      e.negatePendingAction = true;
    },
  },

  // =========================================================================
  // MONSTERS — SPECIAL SUMMONS, IGNITIONS & CONTINUOUS
  // =========================================================================
  "Cyber Dragon": {
    canSpecialSummonFromHand: (e, o) =>
      e.getFieldMonsters(o).length === 0 &&
      e.getFieldMonsters(1 - o).length > 0 &&
      e.getEmptyMonsterZones(o).length > 0,
    specialSummonFromHand: (e, o, handIdx) => {
      const [c] = e.players[o].hand.splice(handIdx, 1);
      e.specialSummonCard(o, c, "ATK", "Cyber Dragon");
    },
  },
  "Proto-Cyber Dragon": {
    aliasName: "Cyber Dragon",
  },
  "Black Luster Soldier - Envoy of the Beginning": {
    canNormalSummon: () => false,
    canSpecialSummonFromHand: (e, o) => {
      const g = e.players[o].graveyard;
      const hasL = g.some((c) => e.isMonsterCard(c) && (c.attribute || "").toUpperCase() === "LIGHT");
      const hasD = g.some((c) => e.isMonsterCard(c) && (c.attribute || "").toUpperCase() === "DARK");
      return hasL && hasD && e.getEmptyMonsterZones(o).length > 0;
    },
    specialSummonFromHand: (e, o, handIdx) => {
      const g = e.players[o].graveyard;
      const pickLowest = (attr) => {
        let bestIdx = -1;
        let bestAtk = 999999;
        g.forEach((c, i) => {
          if (e.isMonsterCard(c) && (c.attribute || "").toUpperCase() === attr && (c.atk || 0) < bestAtk) {
            bestAtk = c.atk || 0;
            bestIdx = i;
          }
        });
        return bestIdx;
      };
      const li = pickLowest("LIGHT");
      if (li === -1) return;
      const [lc] = g.splice(li, 1);
      e.players[o].banished.push(lc);
      const di = pickLowest("DARK");
      if (di === -1) return;
      const [dc] = g.splice(di, 1);
      e.players[o].banished.push(dc);
      const [bls] = e.players[o].hand.splice(handIdx, 1);
      e.log(`Banished ${lc.name} (LIGHT) & ${dc.name} (DARK) to Special Summon BLS - Envoy!`);
      e.specialSummonCard(o, bls, "ATK", "Envoy Summon");
    },
    canIgnition: (e, ctx) => !ctx.slot.usedIgnitionThisTurn && e.getFieldMonsters(1 - ctx.owner).length > 0,
    ignite: (e, ctx) => {
      const opp = 1 - ctx.owner;
      const target = findBestTarget(e.getFieldMonsters(opp), (m) => e.getStat(opp, m.zone, "atk"));
      if (target) {
        ctx.slot.usedIgnitionThisTurn = true;
        ctx.slot.cannotAttackThisTurn = true;
        e.banishFieldCard(opp, "monsters", target.zone, "Black Luster Soldier - Envoy of the Beginning");
      }
    },
    onBattleKill: (e, ctx) => {
      if (!ctx.slot.blsExtraAttackUsed) {
        ctx.slot.blsExtraAttackUsed = true;
        ctx.slot.attacksThisTurn = Math.max(0, (ctx.slot.attacksThisTurn || 1) - 1);
        e.log("BLS - Envoy of the Beginning can make a second attack in a row!");
      }
    },
  },
  "Chaos Sorcerer": {
    canNormalSummon: () => false,
    canSpecialSummonFromHand: (e, o) => {
      const g = e.players[o].graveyard;
      const hasL = g.some((c) => e.isMonsterCard(c) && (c.attribute || "").toUpperCase() === "LIGHT");
      const hasD = g.some((c) => e.isMonsterCard(c) && (c.attribute || "").toUpperCase() === "DARK");
      return hasL && hasD && e.getEmptyMonsterZones(o).length > 0;
    },
    specialSummonFromHand: (e, o, handIdx) => {
      const g = e.players[o].graveyard;
      const popAttr = (attr) => {
        let bestIdx = -1;
        let bestAtk = 999999;
        g.forEach((c, i) => {
          if (e.isMonsterCard(c) && (c.attribute || "").toUpperCase() === attr && (c.atk || 0) < bestAtk) {
            bestAtk = c.atk || 0;
            bestIdx = i;
          }
        });
        if (bestIdx !== -1) {
          const [rem] = g.splice(bestIdx, 1);
          e.players[o].banished.push(rem);
        }
      };
      popAttr("LIGHT");
      popAttr("DARK");
      const [cs] = e.players[o].hand.splice(handIdx, 1);
      e.specialSummonCard(o, cs, "ATK", "Chaos Sorcerer");
    },
    canIgnition: (e, ctx) =>
      !ctx.slot.usedIgnitionThisTurn && e.getFieldMonsters(1 - ctx.owner).some((m) => !m.faceDown),
    ignite: (e, ctx) => {
      const opp = 1 - ctx.owner;
      const faceUp = e.getFieldMonsters(opp).filter((m) => !m.faceDown);
      const target = findBestTarget(faceUp, (m) => e.getStat(opp, m.zone, "atk"));
      if (target) {
        ctx.slot.usedIgnitionThisTurn = true;
        ctx.slot.cannotAttackThisTurn = true;
        e.banishFieldCard(opp, "monsters", target.zone, "Chaos Sorcerer");
      }
    },
  },
  "Red-Eyes Darkness Dragon": {
    canNormalSummon: () => false,
    canSpecialSummonFromHand: (e, o) =>
      e.getFieldMonsters(o).some((m) => !m.faceDown && m.card.name === "Red-Eyes Black Dragon"),
    specialSummonFromHand: (e, o, handIdx) => {
      const red = e.getFieldMonsters(o).find((m) => !m.faceDown && m.card.name === "Red-Eyes Black Dragon");
      if (!red) return;
      e.sendToGraveFromField(o, "monsters", red.zone, "Red-Eyes Darkness Dragon");
      const [card] = e.players[o].hand.splice(handIdx, 1);
      e.specialSummonCard(o, card, "ATK", "Red-Eyes Darkness Dragon");
    },
    statMod: (e, slot) => {
      const dragons = e.players[slot.owner].graveyard.filter(
        (c) => e.isMonsterCard(c) && (c.race || "").toLowerCase() === "dragon"
      ).length;
      return { atk: dragons * 300, def: 0 };
    },
  },
  "Swift Gaia the Fierce Knight": {
    tributeCountOverride: (e, o) => (e.players[o].hand.length === 1 ? 0 : 2),
  },
  "Kaiser Sea Horse": {
    doubleTributeFor: "LIGHT",
  },
  "Black Dragon's Chick": {
    canIgnition: (e, ctx) =>
      e.players[ctx.owner].hand.some((c) => c.name === "Red-Eyes Black Dragon"),
    ignite: (e, ctx) => {
      const idx = e.players[ctx.owner].hand.findIndex((c) => c.name === "Red-Eyes Black Dragon");
      if (idx === -1) return;
      e.sendToGraveFromField(ctx.owner, "monsters", ctx.zone, "Black Dragon's Chick");
      const [rebd] = e.players[ctx.owner].hand.splice(idx, 1);
      e.specialSummonCard(ctx.owner, rebd, "ATK", "Black Dragon's Chick");
    },
  },
  "Jinzo": {
    negatesAllTraps: true,
  },
  "Horus the Black Flame Dragon LV8": {
    negatesOppSpells: true,
  },
  "Horus the Black Flame Dragon LV6": {
    spellImmune: true,
    onBattleKill: (e, ctx) => {
      ctx.slot.horusReady = true;
    },
    onEndPhase: (e, ctx) => {
      if (ctx.slot.horusReady) {
        const idx = e.players[ctx.owner].deck.findIndex((c) => c.name === "Horus the Black Flame Dragon LV8");
        if (idx !== -1) {
          e.sendToGraveFromField(ctx.owner, "monsters", ctx.zone, "Horus LV6 Level Up");
          const [lv8] = e.players[ctx.owner].deck.splice(idx, 1);
          e.shuffleDeck(ctx.owner);
          e.specialSummonCard(ctx.owner, lv8, "ATK", "Horus LV6");
        }
      }
    },
  },
  "Horus the Black Flame Dragon LV4": {
    onBattleKill: (e, ctx) => {
      ctx.slot.horusReady = true;
    },
    onEndPhase: (e, ctx) => {
      if (ctx.slot.horusReady) {
        const idx = e.players[ctx.owner].deck.findIndex((c) => c.name === "Horus the Black Flame Dragon LV6");
        if (idx !== -1) {
          e.sendToGraveFromField(ctx.owner, "monsters", ctx.zone, "Horus LV4 Level Up");
          const [lv6] = e.players[ctx.owner].deck.splice(idx, 1);
          e.shuffleDeck(ctx.owner);
          e.specialSummonCard(ctx.owner, lv6, "ATK", "Horus LV4");
        }
      }
    },
  },
  "Breaker the Magical Warrior": {
    onSummon: (e, ctx) => {
      if (ctx.summonType === "NORMAL") {
        ctx.slot.counters = 1;
        e.log("Breaker the Magical Warrior gained 1 Spell Counter (1900 ATK)!");
      }
    },
    statMod: (e, slot) => ({ atk: (slot.counters || 0) * 300, def: 0 }),
    canIgnition: (e, ctx) =>
      (ctx.slot.counters || 0) > 0 &&
      (e.getFieldBackrow(1 - ctx.owner).length > 0 ||
        !!e.players[1 - ctx.owner].fieldSpell ||
        e.getFieldBackrow(ctx.owner).length > 0 ||
        !!e.players[ctx.owner].fieldSpell),
    ignite: (e, ctx) => {
      const opp = 1 - ctx.owner;
      const targets = e.getValidTargetsFor(ctx.owner, "ANY_BACKROW");
      if (!targets.length) return;
      if (e.isHuman(ctx.owner) && targets.length > 1) {
        e.promptFieldTargetPick(ctx.owner, ctx.slot.card, "Breaker: Destroy 1 Spell/Trap on the field", targets, (picked) => {
          if (!picked) return;
          ctx.slot.counters = Math.max(0, (ctx.slot.counters || 1) - 1);
          if (picked.zone === "FIELD") e.destroyFieldSpell(picked.owner, "Breaker the Magical Warrior");
          else e.destroyCard(picked.owner, "backrow", picked.zone, "Breaker the Magical Warrior");
        });
      } else {
        ctx.slot.counters = Math.max(0, (ctx.slot.counters || 1) - 1);
        const oppPick = targets.find((t) => t.owner === opp) || targets[0];
        if (oppPick.zone === "FIELD") e.destroyFieldSpell(oppPick.owner, "Breaker the Magical Warrior");
        else e.destroyCard(oppPick.owner, "backrow", oppPick.zone, "Breaker the Magical Warrior");
      }
    },
  },
  "Skilled Dark Magician": {
    statMod: (e, slot) => ({ atk: Math.min(3, slot.counters || 0) * 0, def: 0 }),
    onAnySpell: (e, slot) => {
      slot.counters = Math.min(3, (slot.counters || 0) + 1);
    },
    canIgnition: (e, ctx) =>
      (ctx.slot.counters || 0) >= 3 &&
      (e.players[ctx.owner].deck.some((c) => c.name === "Dark Magician") ||
        e.players[ctx.owner].hand.some((c) => c.name === "Dark Magician")),
    ignite: (e, ctx) => {
      const p = e.players[ctx.owner];
      let dm = null;
      const hi = p.hand.findIndex((c) => c.name === "Dark Magician");
      if (hi !== -1) [dm] = p.hand.splice(hi, 1);
      else {
        const di = p.deck.findIndex((c) => c.name === "Dark Magician");
        if (di !== -1) {
          [dm] = p.deck.splice(di, 1);
          e.shuffleDeck(ctx.owner);
        }
      }
      if (dm) {
        e.sendToGraveFromField(ctx.owner, "monsters", ctx.zone, "Skilled Dark Magician");
        e.specialSummonCard(ctx.owner, dm, "ATK", "Skilled Dark Magician");
      }
    },
  },
  "Zaborg the Thunder Monarch": {
    onSummon: (e, ctx) => {
      if (ctx.summonType === "NORMAL" && ctx.tributed?.length) {
        const opp = 1 - ctx.owner;
        const pool = e.getFieldMonsters(opp);
        const target = pool.length
          ? findBestTarget(pool, (m) => e.getStat(opp, m.zone, "atk"))
          : findBestTarget(e.getFieldMonsters(ctx.owner), (m) => -e.getStat(ctx.owner, m.zone, "atk"));
        if (target) e.destroyCard(target.owner, "monsters", target.zone, "Zaborg the Thunder Monarch");
      }
    },
  },
  "Mobius the Frost Monarch": {
    onSummon: (e, ctx) => {
      if (ctx.summonType === "NORMAL" && ctx.tributed?.length) {
        const opp = 1 - ctx.owner;
        let destroyed = 0;
        for (const s of [...e.getFieldBackrow(opp)]) {
          if (destroyed >= 2) break;
          e.destroyCard(opp, "backrow", s.zone, "Mobius the Frost Monarch");
          destroyed++;
        }
        if (destroyed < 2 && e.players[opp].fieldSpell) {
          e.destroyFieldSpell(opp, "Mobius the Frost Monarch");
        }
      }
    },
  },
  "Thestalos the Firestorm Monarch": {
    onSummon: (e, ctx) => {
      if (ctx.summonType === "NORMAL" && ctx.tributed?.length) {
        const discarded = e.discardRandom(1 - ctx.owner, 1, "Thestalos the Firestorm Monarch");
        if (discarded.length && e.isMonsterCard(discarded[0])) {
          e.inflictDamage(1 - ctx.owner, (discarded[0].level || 1) * 100, "Thestalos the Firestorm Monarch");
        }
      }
    },
  },
  "Dark Magician of Chaos": {
    banishMonstersDestroyedInBattle: true,
    banishOnLeaveField: true,
    onSummon: (e, ctx) => {
      const g = e.players[ctx.owner].graveyard;
      const spells = g
        .map((c, idx) => ({ owner: ctx.owner, graveIndex: idx, card: c, label: c.name }))
        .filter((x) => (x.card.frameType || "").toLowerCase() === "spell");
      if (!spells.length) return;
      if (e.isHuman(ctx.owner) && spells.length > 1) {
        e.promptGravePick(ctx.owner, ctx.slot.card, "Dark Magician of Chaos: Recover 1 Spell from GY", spells, (picked) => {
          if (picked && typeof picked.graveIndex === "number") {
            e.moveGraveToHand(ctx.owner, picked.graveIndex, "Dark Magician of Chaos");
          }
        });
      } else {
        e.moveGraveToHand(ctx.owner, spells[0].graveIndex, "Dark Magician of Chaos");
      }
    },
  },
  "Marauding Captain": {
    protectsOtherWarriorsFromAttacks: true,
    onSummon: (e, ctx) => {
      if (ctx.summonType === "NORMAL" && e.getEmptyMonsterZones(ctx.owner).length > 0) {
        const hand = e.players[ctx.owner].hand;
        let bestIdx = -1;
        let bestAtk = -1;
        hand.forEach((c, i) => {
          if (e.isMonsterCard(c) && (c.level || 0) <= 4 && (c.atk || 0) > bestAtk) {
            bestAtk = c.atk || 0;
            bestIdx = i;
          }
        });
        if (bestIdx !== -1) {
          const [c] = hand.splice(bestIdx, 1);
          e.specialSummonCard(ctx.owner, c, "ATK", "Marauding Captain");
        }
      }
    },
  },
  "Command Knight": {
    auraMod: (e, selfSlot, targetCard) =>
      (targetCard.race || "").toLowerCase() === "warrior" ? { atk: 400, def: 0 } : { atk: 0, def: 0 },
    cannotBeAttackTarget: (e, selfSlot) => e.getFieldMonsters(selfSlot.owner).length > 1,
  },
  "Blade Knight": {
    negatesFlippedMonsters: true,
    statMod: (e, slot) => ({
      atk: e.players[slot.owner].hand.length <= 1 ? 400 : 0,
      def: 0,
    }),
  },
  "Exiled Force": {
    canIgnition: (e, ctx) => e.getFieldMonsters(1 - ctx.owner).length > 0,
    ignite: (e, ctx) => {
      const opp = 1 - ctx.owner;
      const target = findBestTarget(e.getFieldMonsters(opp), (m) => e.getStat(opp, m.zone, "atk"));
      e.sendToGraveFromField(ctx.owner, "monsters", ctx.zone, "Exiled Force");
      if (target) e.destroyCard(opp, "monsters", target.zone, "Exiled Force");
    },
  },
  "Tribe-Infecting Virus": {
    canIgnition: (e, ctx) =>
      e.players[ctx.owner].hand.length > 0 && e.getFieldMonsters(1 - ctx.owner).length > 0,
    ignite: (e, ctx) => {
      e.discardRandom(ctx.owner, 1, "Tribe-Infecting Virus");
      const opp = 1 - ctx.owner;
      const oppMons = e.getFieldMonsters(opp).filter((m) => !m.faceDown);
      if (oppMons.length) {
        const race = oppMons[0].card.race;
        for (const side of [0, 1]) {
          for (const m of [...e.getFieldMonsters(side)]) {
            if (!m.faceDown && m.card.race === race) {
              e.destroyCard(side, "monsters", m.zone, `Tribe-Infecting Virus (${race})`);
            }
          }
        }
      }
    },
  },
  "Tsukuyomi": {
    onSummon: (e, ctx) => {
      if (ctx.summonType === "NORMAL" || ctx.summonType === "FLIP") {
        const opp = 1 - ctx.owner;
        const targets = e.getFieldMonsters(opp).filter((m) => !m.faceDown);
        if (targets.length) {
          const t = findBestTarget(targets, (m) => e.getStat(opp, m.zone, "atk"));
          t.pos = "DEF";
          t.faceDown = true;
          e.log(`Tsukuyomi flipped ${t.card.name} face-down!`);
        }
      }
    },
    onEndPhase: (e, ctx) => {
      e.bounceMonsterToHand(ctx.owner, ctx.zone, "Tsukuyomi Spirit Return");
    },
  },
  "Copycat": {
    onSummon: (e, ctx) => {
      const oppFaceUp = e.getFieldMonsters(1 - ctx.owner).filter((m) => !m.faceDown);
      if (oppFaceUp.length) {
        const best = findBestTarget(oppFaceUp, (m) => e.getStat(1 - ctx.owner, m.zone, "atk"));
        ctx.slot.bonusAtk = (best.card.atk || 0);
        ctx.slot.bonusDef = (best.card.def || 0);
        e.log(`Copycat copied ${best.card.name}'s ${ctx.slot.bonusAtk} ATK / ${ctx.slot.bonusDef} DEF!`);
      }
    },
  },
  "Dark Magician Girl": {
    statMod: (e) => {
      const dms = [0, 1].reduce(
        (acc, s) => acc + e.players[s].graveyard.filter((c) => c.name === "Dark Magician").length,
        0
      );
      return { atk: dms * 300, def: 0 };
    },
  },
  "Dark Paladin": {
    statMod: (e) => {
      const dragons = [0, 1].reduce(
        (acc, s) =>
          acc +
          e.getFieldMonsters(s).filter((m) => !m.faceDown && (m.card.race || "").toLowerCase() === "dragon").length +
          e.players[s].graveyard.filter((c) => (c.race || "").toLowerCase() === "dragon").length,
        0
      );
      return { atk: dragons * 500, def: 0 };
    },
  },
  "Vampire Lord": {
    onBattleDamage: (e, ctx) => {
      const opp = 1 - ctx.owner;
      if (e.players[opp].deck.length > 0) {
        const sent = e.players[opp].deck.pop();
        e.players[opp].graveyard.push(sent);
        e.log(`Vampire Lord milled ${sent.name} from ${e.playerName(opp)}'s Deck!`);
      }
    },
  },
  "Don Zaloog": {
    onBattleDamage: (e, ctx) => {
      const opp = 1 - ctx.owner;
      const hasHand = e.players[opp].hand.length > 0;
      const hasDeck = e.players[opp].deck.length > 0;
      if (!hasHand && !hasDeck) return;
      const doDiscard = () => e.discardRandom(opp, 1, "Don Zaloog");
      const doMill = () => {
        for (let i = 0; i < 2 && e.players[opp].deck.length > 0; i++) {
          const sent = e.players[opp].deck.pop();
          e.players[opp].graveyard.push(sent);
          e.log(`Don Zaloog milled ${sent.name} from ${e.playerName(opp)}'s Deck!`);
        }
      };
      if (hasHand && hasDeck && e.isHuman(ctx.owner)) {
        e.promptOptionChoice(
          ctx.owner,
          ctx.slot.card,
          "Don Zaloog Inflicted Battle Damage!",
          [
            { id: "DISCARD", label: "Discard 1 random card from opponent's hand" },
            { id: "MILL", label: "Send top 2 cards of opponent's Deck to GY" },
          ],
          (optId) => {
            if (optId === "MILL") doMill();
            else doDiscard();
          }
        );
      } else if (hasHand) {
        doDiscard();
      } else {
        doMill();
      }
    },
  },
  "Airknight Parshath": {
    piercing: true,
    onBattleDamage: (e, ctx) => e.drawCards(ctx.owner, 1),
  },
  "Elemental HERO Flame Wingman": {
    onBattleKill: (e, ctx) => {
      if (ctx.destroyedCard && ctx.destroyedCard.atk > 0) {
        e.inflictDamage(1 - ctx.owner, ctx.destroyedCard.atk, "Elemental HERO Flame Wingman");
      }
    },
  },
  "Elemental HERO Shining Flare Wingman": {
    statMod: (e, slot) => {
      const heroes = e.players[slot.owner].graveyard.filter((c) => c.name.includes("Elemental HERO")).length;
      return { atk: heroes * 300, def: 0 };
    },
    onBattleKill: (e, ctx) => {
      if (ctx.destroyedCard && ctx.destroyedCard.atk > 0) {
        e.inflictDamage(1 - ctx.owner, ctx.destroyedCard.atk, "Elemental HERO Shining Flare Wingman");
      }
    },
  },
  "Elemental HERO Thunder Giant": {
    canIgnition: (e, ctx) =>
      !ctx.slot.usedIgnitionThisTurn &&
      e.players[ctx.owner].hand.length > 0 &&
      e.getFieldMonsters(1 - ctx.owner).some((m) => !m.faceDown && (m.card.atk || 0) < e.getStat(ctx.owner, ctx.zone, "atk")),
    ignite: (e, ctx) => {
      e.discardRandom(ctx.owner, 1, "Elemental HERO Thunder Giant");
      ctx.slot.usedIgnitionThisTurn = true;
      const opp = 1 - ctx.owner;
      const myAtk = e.getStat(ctx.owner, ctx.zone, "atk");
      const targets = e.getFieldMonsters(opp).filter((m) => !m.faceDown && (m.card.atk || 0) < myAtk);
      if (targets.length) e.destroyCard(opp, "monsters", targets[0].zone, "Elemental HERO Thunder Giant");
    },
  },
  "Thousand-Eyes Restrict": {
    canIgnition: (e, ctx) =>
      !ctx.slot.absorbedCard && e.getFieldMonsters(1 - ctx.owner).length > 0,
    ignite: (e, ctx) => {
      const opp = 1 - ctx.owner;
      const target = findBestTarget(e.getFieldMonsters(opp), (m) => e.getStat(opp, m.zone, "atk"));
      if (target) {
        ctx.slot.absorbedCard = target.card;
        ctx.slot.bonusAtk = target.card.atk || 0;
        ctx.slot.bonusDef = target.card.def || 0;
        e.players[opp].monsters[target.zone] = null;
        e.log(`Thousand-Eyes Restrict absorbed ${target.card.name}!`);
      }
    },
  },
  "Cyber Twin Dragon": { maxAttacks: 2 },
  "Cyber End Dragon": { piercing: true },
  "Spear Dragon": { piercing: true, postBattleDefense: true },
  "Enraged Battle Ox": {
    piercing: true,
    auraPiercing: (c) => ["beast", "beast-warrior", "winged beast"].includes((c.race || "").toLowerCase()),
  },
  "Goblin Attack Force": { postBattleDefense: true },
  "Giant Orc": { postBattleDefense: true },
  "Spirit Reaper": {
    battleImmune: true,
    destroyWhenTargeted: true,
    onBattleDamage: (e, ctx) => {
      if (ctx.isDirect && ctx.amount > 0) {
        e.discardRandom(1 - ctx.owner, 1, "Spirit Reaper");
      }
    },
  },
  "Marshmallon": {
    battleImmune: true,
    onFlipInBattle: (e, ctx) => e.inflictDamage(1 - ctx.owner, 1000, "Marshmallon"),
  },
  "Injection Fairy Lily": {
    onBeforeDamageCalc: (e, ctx, isOwnStronger) => {
      if (e.players[ctx.owner].lp > 2000 && !isOwnStronger) {
        e.payLp(ctx.owner, 2000, "Injection Fairy Lily");
        ctx.slot.tempBattleAtk = 3000;
        e.log("Injection Fairy Lily paid 2000 LP for +3000 ATK!");
      }
    },
  },
  "D.D. Warrior Lady": {
    onAfterBattle: (e, ctx, otherOwner, otherZone) => {
      if (e.players[otherOwner].monsters[otherZone]) {
        e.banishFieldCard(otherOwner, "monsters", otherZone, "D.D. Warrior Lady");
        if (e.players[ctx.owner].monsters[ctx.zone]) {
          e.banishFieldCard(ctx.owner, "monsters", ctx.zone, "D.D. Warrior Lady");
        }
      }
    },
  },
  "D.D. Assailant": {
    onDestroyedByBattle: (e, ctx, attackerOwner, attackerZone) => {
      if (e.players[attackerOwner].monsters[attackerZone]) {
        e.banishFieldCard(attackerOwner, "monsters", attackerZone, "D.D. Assailant");
      }
    },
  },

  // =========================================================================
  // MONSTERS — FLIP & RECRUITER SEARCHERS
  // =========================================================================
  "Man-Eater Bug": {
    onFlip: (e, ctx) => {
      const opp = 1 - ctx.owner;
      const targets = e.getFieldMonsters(opp);
      const pool = targets.length ? targets : e.getFieldMonsters(ctx.owner);
      if (pool.length) {
        const pick = findBestTarget(pool, (m) => e.getStat(m.owner, m.zone, "atk"));
        e.destroyCard(pick.owner, "monsters", pick.zone, "Man-Eater Bug");
      }
    },
  },
  "Old Vindictive Magician": {
    onFlip: (e, ctx) => {
      const opp = 1 - ctx.owner;
      const targets = e.getFieldMonsters(opp);
      if (targets.length) {
        const pick = findBestTarget(targets, (m) => e.getStat(opp, m.zone, "atk"));
        e.destroyCard(opp, "monsters", pick.zone, "Old Vindictive Magician");
      }
    },
  },
  "Magician of Faith": {
    onFlip: (e, ctx) => {
      const g = e.players[ctx.owner].graveyard;
      const spells = g
        .map((c, idx) => ({ owner: ctx.owner, graveIndex: idx, card: c, label: c.name }))
        .filter((x) => (x.card.frameType || "").toLowerCase() === "spell");
      if (!spells.length) return;
      if (e.isHuman(ctx.owner) && spells.length > 1) {
        e.promptGravePick(ctx.owner, ctx.slot.card, "Magician of Faith: Add 1 Spell from GY to Hand", spells, (picked) => {
          if (picked && typeof picked.graveIndex === "number") {
            e.moveGraveToHand(ctx.owner, picked.graveIndex, "Magician of Faith");
          }
        });
      } else {
        e.moveGraveToHand(ctx.owner, spells[0].graveIndex, "Magician of Faith");
      }
    },
  },
  "Mask of Darkness": {
    onFlip: (e, ctx) => {
      const g = e.players[ctx.owner].graveyard;
      const traps = g
        .map((c, idx) => ({ owner: ctx.owner, graveIndex: idx, card: c, label: c.name }))
        .filter((x) => (x.card.frameType || "").toLowerCase() === "trap");
      if (!traps.length) return;
      if (e.isHuman(ctx.owner) && traps.length > 1) {
        e.promptGravePick(ctx.owner, ctx.slot.card, "Mask of Darkness: Add 1 Trap from GY to Hand", traps, (picked) => {
          if (picked && typeof picked.graveIndex === "number") {
            e.moveGraveToHand(ctx.owner, picked.graveIndex, "Mask of Darkness");
          }
        });
      } else {
        e.moveGraveToHand(ctx.owner, traps[0].graveIndex, "Mask of Darkness");
      }
    },
  },
  "Night Assailant": {
    onFlip: (e, ctx) => {
      const opp = 1 - ctx.owner;
      const targets = e.getFieldMonsters(opp);
      if (targets.length) {
        const pick = findBestTarget(targets, (m) => e.getStat(opp, m.zone, "atk"));
        e.destroyCard(opp, "monsters", pick.zone, "Night Assailant");
      }
    },
    onSentFromHandToGrave: (e, ctx) => {
      const g = e.players[ctx.owner].graveyard;
      const flips = g
        .map((c, idx) => ({ owner: ctx.owner, graveIndex: idx, card: c, label: c.name }))
        .filter((x) => x.card.id !== ctx.card?.id && (x.card.desc || "").toLowerCase().includes("flip:"));
      if (flips.length) e.moveGraveToHand(ctx.owner, flips[0].graveIndex, "Night Assailant");
    },
  },
  "Slate Warrior": {
    onFlip: (e, ctx) => {
      ctx.slot.bonusAtk = (ctx.slot.bonusAtk || 0) + 500;
      ctx.slot.bonusDef = (ctx.slot.bonusDef || 0) + 500;
      e.log("Slate Warrior gained +500 ATK/DEF (FLIP)!");
    },
    onDestroyedByBattle: (e, ctx, attackerOwner, attackerZone) => {
      const att = e.players[attackerOwner]?.monsters[attackerZone];
      if (att) {
        att.bonusAtk = (att.bonusAtk || 0) - 500;
        att.bonusDef = (att.bonusDef || 0) - 500;
        e.log(`${att.card.name} lost 500 ATK/DEF due to Slate Warrior!`);
      }
    },
  },
  "Ryu Kokki": {
    onAfterBattle: (e, ctx, otherOwner, otherZone) => {
      const other = e.players[otherOwner]?.monsters[otherZone];
      if (!other) return;
      const race = (other.card.race || "").toLowerCase();
      if (race === "warrior" || race === "spellcaster") {
        e.destroyCard(otherOwner, "monsters", otherZone, "Ryu Kokki");
      }
    },
  },
  "Despair from the Dark": {
    onSentFromHandOrDeckByOpp: (e, ctx) => {
      if (e.getEmptyMonsterZones(ctx.owner).length > 0 && typeof ctx.graveIndex === "number") {
        e.specialSummonFromGrave(ctx.owner, ctx.owner, ctx.graveIndex, "ATK", "Despair from the Dark");
      }
    },
  },
  "Kycoo the Ghost Destroyer": {
    onBattleDamage: (e, ctx) => {
      const opp = 1 - ctx.owner;
      const oppG = e.players[opp].graveyard;
      let banished = 0;
      for (let i = oppG.length - 1; i >= 0 && banished < 2; i--) {
        if (e.isMonsterCard(oppG[i])) {
          const [rem] = oppG.splice(i, 1);
          e.players[opp].banished.push(rem);
          banished++;
          e.log(`Kycoo banished ${rem.name} from ${e.playerName(opp)}'s Graveyard!`);
        }
      }
    },
  },
  "Lord of D.": {
    protectsAllDragonsFromTargeting: true,
  },
  "King Dragun": {
    protectsOppDragonsFromTargeting: true,
    canIgnition: (e, ctx) =>
      !ctx.slot.usedIgnitionThisTurn &&
      e.getEmptyMonsterZones(ctx.owner).length > 0 &&
      e.players[ctx.owner].hand.some((c) => e.isMonsterCard(c) && (c.race || "").toLowerCase() === "dragon"),
    ignite: (e, ctx) => {
      const hand = e.players[ctx.owner].hand;
      let bestIdx = -1;
      let bestAtk = -1;
      hand.forEach((c, i) => {
        if (e.isMonsterCard(c) && (c.race || "").toLowerCase() === "dragon" && (c.atk || 0) > bestAtk) {
          bestAtk = c.atk || 0;
          bestIdx = i;
        }
      });
      if (bestIdx !== -1) {
        ctx.slot.usedIgnitionThisTurn = true;
        const [d] = hand.splice(bestIdx, 1);
        e.specialSummonCard(ctx.owner, d, "ATK", "King Dragun");
      }
    },
  },
  "Mirage Dragon": {
    negatesOppTrapsInBattle: true,
  },
  "Wall of Illusion": {
    onAfterBattle: (e, ctx, otherOwner, otherZone) => {
      if (e.players[otherOwner]?.monsters[otherZone]) {
        e.bounceMonsterToHand(otherOwner, otherZone, "Wall of Illusion");
      }
    },
  },
  "Kaiser Glider": {
    indestructibleByEqualAtk: true,
    onSentFromFieldToGrave: (e, ctx) => {
      const all = [...e.getFieldMonsters(1 - ctx.owner), ...e.getFieldMonsters(ctx.owner)];
      if (all.length) {
        const pick = findBestTarget(all, (m) => e.getStat(m.owner, m.zone, "atk"));
        e.bounceMonsterToHand(pick.owner, pick.zone, "Kaiser Glider");
      }
    },
  },
  "Reflect Bounder": {
    onAfterBattle: (e, ctx, otherOwner, otherZone, wasAttacker) => {
      if (!wasAttacker && ctx.slot?.pos === "ATK" && e.players[otherOwner]?.monsters[otherZone]) {
        const atkDmg = e.getStat(otherOwner, otherZone, "atk");
        e.inflictDamage(otherOwner, atkDmg, "Reflect Bounder");
        if (e.players[ctx.owner]?.monsters[ctx.zone]) {
          e.destroyCard(ctx.owner, "monsters", ctx.zone, "Reflect Bounder");
        }
      }
    },
  },
  "Mystic Swordsman LV2": {
    destroyFaceDownBeforeDamageCalc: true,
    onBattleKill: (e, ctx) => {
      ctx.slot.lvUpReady = "Mystic Swordsman LV4";
    },
    onEndPhase: (e, ctx) => {
      if (ctx.slot.lvUpReady) {
        const idx = e.players[ctx.owner].deck.findIndex((c) => c.name === ctx.slot.lvUpReady);
        if (idx !== -1) {
          e.sendToGraveFromField(ctx.owner, "monsters", ctx.zone, "Mystic Swordsman LV2");
          const [lv4] = e.players[ctx.owner].deck.splice(idx, 1);
          e.shuffleDeck(ctx.owner);
          e.specialSummonCard(ctx.owner, lv4, "ATK", "Mystic Swordsman LV2");
        }
      }
    },
  },
  "Mystic Swordsman LV4": {
    destroyFaceDownBeforeDamageCalc: true,
  },
  "Elemental HERO Bladedge": {
    piercing: true,
  },
  "Elemental HERO Wildheart": {
    trapImmune: true,
  },
  "Steamroid": {
    battleAtkMod: (e, self, isAttacking) => (isAttacking ? 500 : -500),
  },
  "Drillroid": {
    destroyDefenseBeforeDamageCalc: true,
  },
  "Sinister Serpent": {
    onStandby: (e, owner, graveIdx) => {
      if (e.turnPlayer === owner) {
        e.moveGraveToHand(owner, graveIdx, "Sinister Serpent");
      }
    },
  },
  "Asura Priest": {
    maxAttacks: 5,
    onEndPhase: (e, ctx) => {
      e.bounceMonsterToHand(ctx.owner, ctx.zone, "Asura Priest Spirit Return");
    },
  },
  "Soul Exchange": {
    kind: "SPELL",
    needsTarget: "OPP_MONSTER",
    canActivate: (e, o) => e.getFieldMonsters(1 - o).length > 0 && e.phase === "MAIN1" && !e.players[o].battlePhaseUsedThisTurn,
    activate: (e, ctx) => {
      if (!ctx.target) return;
      const m = e.players[ctx.target.owner]?.monsters[ctx.target.zone];
      if (!m) return;
      e.sendToGraveFromField(ctx.target.owner, "monsters", ctx.target.zone, "Soul Exchange");
      e.players[ctx.owner].cannotEnterBattleThisTurn = true;
      e.players[ctx.owner].freeTributes = (e.players[ctx.owner].freeTributes || 0) + 1;
      e.log("Soul Exchange sacrificed an opponent's monster as Tribute credit (Battle Phase skipped this turn)!");
    },
  },
  "Dekoichi the Battlechanted Locomotive": {
    onFlip: (e, ctx) => e.drawCards(ctx.owner, 1),
  },
  "Morphing Jar": {
    onFlip: (e) => {
      for (const side of [0, 1]) {
        while (e.players[side].hand.length) {
          e.players[side].graveyard.push(e.players[side].hand.pop());
        }
        e.drawCards(side, 5);
      }
      e.log("Morphing Jar discarded both hands and drew 5 cards each!");
    },
  },
  "Cyber Jar": {
    onFlip: (e) => {
      for (const side of [0, 1]) {
        for (const m of [...e.getFieldMonsters(side)]) e.destroyCard(side, "monsters", m.zone, "Cyber Jar");
      }
      for (const side of [0, 1]) {
        for (let i = 0; i < 5 && e.players[side].deck.length; i++) {
          const c = e.players[side].deck.pop();
          if (e.isMonsterCard(c) && (c.level || 0) <= 4 && e.getEmptyMonsterZones(side).length > 0) {
            e.specialSummonCard(side, c, "ATK", "Cyber Jar");
          } else {
            e.players[side].hand.push(c);
          }
        }
      }
    },
  },
  "Penguin Soldier": {
    onFlip: (e, ctx) => {
      const opp = 1 - ctx.owner;
      const oppMons = [...e.getFieldMonsters(opp)];
      for (let i = 0; i < Math.min(2, oppMons.length); i++) {
        e.bounceMonsterToHand(opp, oppMons[i].zone, "Penguin Soldier");
      }
    },
  },
  "Sangan": {
    onSentFromFieldToGrave: (e, ctx) => {
      e.searchDeckToHand(
        ctx.owner,
        (c) => e.isMonsterCard(c) && (c.atk ?? 9999) <= 1500,
        "Sangan"
      );
    },
  },
  "Witch of the Black Forest": {
    onSentFromFieldToGrave: (e, ctx) => {
      e.searchDeckToHand(
        ctx.owner,
        (c) => e.isMonsterCard(c) && (c.def ?? 9999) <= 1500,
        "Witch of the Black Forest"
      );
    },
  },
  "Pyramid Turtle": {
    onDestroyedByBattle: (e, ctx) => {
      e.searchDeckAndSpecialSummon(
        ctx.owner,
        (c) => e.isMonsterCard(c) && (c.race || "").toLowerCase() === "zombie" && (c.def ?? 9999) <= 2000,
        "Pyramid Turtle"
      );
    },
  },
  "Mystic Tomato": {
    onDestroyedByBattle: (e, ctx) => {
      e.searchDeckAndSpecialSummon(
        ctx.owner,
        (c) => e.isMonsterCard(c) && (c.attribute || "").toUpperCase() === "DARK" && (c.atk ?? 9999) <= 1500,
        "Mystic Tomato"
      );
    },
  },
  "Shining Angel": {
    onDestroyedByBattle: (e, ctx) => {
      e.searchDeckAndSpecialSummon(
        ctx.owner,
        (c) => e.isMonsterCard(c) && (c.attribute || "").toUpperCase() === "LIGHT" && (c.atk ?? 9999) <= 1500,
        "Shining Angel"
      );
    },
  },
  "Giant Rat": {
    onDestroyedByBattle: (e, ctx) => {
      e.searchDeckAndSpecialSummon(
        ctx.owner,
        (c) => e.isMonsterCard(c) && (c.attribute || "").toUpperCase() === "EARTH" && (c.atk ?? 9999) <= 1500,
        "Giant Rat"
      );
    },
  },
  "Masked Dragon": {
    onDestroyedByBattle: (e, ctx) => {
      e.searchDeckAndSpecialSummon(
        ctx.owner,
        (c) => e.isMonsterCard(c) && (c.race || "").toLowerCase() === "dragon" && (c.atk ?? 9999) <= 1500,
        "Masked Dragon"
      );
    },
  },
  "Apprentice Magician": {
    onDestroyedByBattle: (e, ctx) => {
      e.searchDeckAndSpecialSummon(
        ctx.owner,
        (c) => e.isMonsterCard(c) && (c.race || "").toLowerCase() === "spellcaster" && (c.level || 99) <= 2,
        "Apprentice Magician",
        "DEF",
        true
      );
    },
  },
  "Treeborn Frog": {
    onStandby: (e, owner, graveIdx) => {
      if (
        e.turnPlayer === owner &&
        e.getFieldBackrow(owner).length === 0 &&
        !e.players[owner].fieldSpell &&
        e.getEmptyMonsterZones(owner).length > 0
      ) {
        e.specialSummonFromGrave(owner, owner, graveIdx, "ATK", "Treeborn Frog");
      }
    },
  },
  "Twin-Headed Behemoth": {
    onSentFromFieldToGrave: (e, ctx) => {
      if (!e.players[ctx.owner].behemothRevivedThisDuel && ctx.wasDestroyed) {
        e.players[ctx.owner].pendingBehemothRevive = ctx.card;
      }
    },
  },
  "Kuriboh": {
    handTrapNegateBattleDamage: true,
  },
  "Winged Kuriboh": {
    onDestroyedByBattle: (e, ctx) => {
      e.players[ctx.owner].wabokuThisTurn = true;
      e.log("Winged Kuriboh reduces all further battle damage you take this turn to 0!");
    },
  },
};

const SCRIPT_CACHE = new Map();

export function getCardScript(card) {
  if (!card) return null;
  if (SCRIPT_CACHE.has(card.id)) return SCRIPT_CACHE.get(card.id);
  const direct = SCRIPTS[card.name] || SCRIPTS[card.romName] || inferFallbackScript(card);
  SCRIPT_CACHE.set(card.id, direct || null);
  return direct || null;
}

export const FUSION_RECIPES = {
  "Cyber Twin Dragon": { minMaterials: 2, match: (c) => ["Cyber Dragon", "Proto-Cyber Dragon", "King of the Swamp"].includes(c.name) },
  "Cyber End Dragon": { minMaterials: 3, match: (c) => ["Cyber Dragon", "Proto-Cyber Dragon", "King of the Swamp"].includes(c.name) },
  "Elemental HERO Flame Wingman": { minMaterials: 2, exact: ["Elemental HERO Avian", "Elemental HERO Burstinatrix"] },
  "Elemental HERO Thunder Giant": { minMaterials: 2, exact: ["Elemental HERO Sparkman", "Elemental HERO Clayman"] },
  "Elemental HERO Mudballman": { minMaterials: 2, exact: ["Elemental HERO Bubbleman", "Elemental HERO Clayman"] },
  "Elemental HERO Rampart Blaster": { minMaterials: 2, exact: ["Elemental HERO Burstinatrix", "Elemental HERO Clayman"] },
  "Elemental HERO Shining Flare Wingman": { minMaterials: 2, exact: ["Elemental HERO Flame Wingman", "Elemental HERO Sparkman"] },
  "Dark Paladin": { minMaterials: 2, exact: ["Dark Magician", "Buster Blader"] },
  "King Dragun": { minMaterials: 2, exact: ["Lord of D.", "Divine Dragon Ragnarok"] },
  "Blue-Eyes Ultimate Dragon": { minMaterials: 3, match: (c) => ["Blue-Eyes White Dragon", "King of the Swamp"].includes(c.name) },
};
