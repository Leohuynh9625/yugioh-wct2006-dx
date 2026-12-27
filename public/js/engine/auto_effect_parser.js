/**
 * Pattern-based fallback effect interpreter for WCT 2006 cards opened from packs
 * that do not have a bespoke entry in card_scripts.js.
 */

export function inferFallbackScript(card) {
  if (!card || !card.desc) return null;
  const text = card.desc;
  const lower = text.toLowerCase();
  const frame = (card.frameType || "").toLowerCase();
  const isMonster = ["normal", "effect", "fusion", "ritual", "token"].includes(frame);

  if (frame === "normal" || frame === "token") return null;

  // Monster continuous/battle traits
  if (isMonster) {
    const script = {};

    // Piercing battle damage
    if (lower.includes("inflict piercing battle damage") || lower.includes("difference as battle damage")) {
      script.piercing = true;
    }

    // Cannot be destroyed by battle
    if (lower.includes("cannot be destroyed by battle")) {
      script.battleImmune = true;
    }

    // Can attack directly
    if (lower.includes("can attack your opponent directly") || lower.includes("attack your opponent's life points directly")) {
      script.directAttack = true;
    }

    // Can make a second attack
    if (lower.includes("can make a second attack") || lower.includes("attack twice")) {
      script.maxAttacks = 2;
    }

    // Flip effect parsing
    if (lower.includes("flip:")) {
      const mDraw = lower.match(/draw (\d+) card/);
      const mBurn = lower.match(/inflict (\d+) damage/);
      const mHeal = lower.match(/(?:gain|increase your life points by) (\d+) life points?/);
      const mDestMon = lower.includes("destroy") && lower.includes("monster");
      const mDestST = lower.includes("destroy") && (lower.includes("spell") || lower.includes("trap"));

      script.onFlip = (engine, ctx) => {
        const opp = 1 - ctx.owner;
        if (mDraw) engine.drawCards(ctx.owner, Math.min(3, parseInt(mDraw[1], 10)));
        if (mBurn) engine.inflictDamage(opp, parseInt(mBurn[1], 10), card.name);
        if (mHeal) engine.healLp(ctx.owner, parseInt(mHeal[1], 10), card.name);
        if (mDestMon) {
          const targets = engine.getFieldMonsters(opp);
          if (targets.length) {
            const pick = targets[0];
            engine.destroyCard(opp, "monsters", pick.zone, `${card.name} (FLIP)`);
          }
        }
        if (mDestST) {
          const targets = engine.getFieldBackrow(opp);
          if (targets.length) {
            engine.destroyCard(opp, "backrow", targets[0].zone, `${card.name} (FLIP)`);
          }
        }
      };
    }

    // Ignition / On-Summon simple effects
    const mDmgOnSummon = lower.match(/when this card is (?:normal )?summoned.*inflict (\d+) damage/);
    if (mDmgOnSummon) {
      const dmg = parseInt(mDmgOnSummon[1], 10);
      script.onSummon = (engine, ctx) => {
        engine.inflictDamage(1 - ctx.owner, dmg, card.name);
      };
    }

    return Object.keys(script).length ? script : null;
  }

  // Spell / Trap fallback
  const isEquip = (card.race || "").toLowerCase() === "equip" || lower.includes("equip only to");
  const isField = (card.race || "").toLowerCase() === "field";
  const isCont = (card.race || "").toLowerCase() === "continuous";
  const isQuick = (card.race || "").toLowerCase() === "quick-play";
  const spellKind = isQuick ? "QUICK" : "SPELL";

  if (isEquip) {
    const mAtk = lower.match(/(?:gains?|increases? atk by) (\d+) atk/);
    const mDef = lower.match(/(\d+) def/);
    const atkBoost = mAtk ? parseInt(mAtk[1], 10) : 500;
    const defBoost = mDef ? parseInt(mDef[1], 10) : (lower.includes("atk and def") ? atkBoost : 0);
    return {
      kind: "EQUIP",
      targetSide: "ANY_FACEUP_MONSTER",
      statMod: () => ({ atk: atkBoost, def: defBoost }),
      piercing: lower.includes("piercing") || lower.includes("difference as battle damage"),
    };
  }

  if (isField) {
    const mBoost = lower.match(/(?:gain|increases? the atk)[^\d]*(\d+)/);
    const atkVal = mBoost ? Math.min(500, parseInt(mBoost[1], 10)) : 200;
    const races = ["dragon", "warrior", "spellcaster", "zombie", "fiend", "machine", "beast", "fairy", "aqua", "pyro", "thunder", "rock", "winged beast", "insect", "dinosaur", "sea serpent", "reptile"];
    const matchedRaces = races.filter((r) => lower.includes(r));
    return {
      kind: "FIELD",
      fieldMod: (monCard) => {
        if (!matchedRaces.length || matchedRaces.includes((monCard.race || "").toLowerCase())) {
          return { atk: atkVal, def: atkVal };
        }
        return { atk: 0, def: 0 };
      },
    };
  }

  // Burn / Heal / Draw / Destroy Spells & Traps
  const mDraw = lower.match(/draw (\d+) card/);
  const mBurn = lower.match(/inflict (\d+) damage/);
  const mHeal = lower.match(/(?:gain|increase your life points by) (\d+)/);
  const destroysAllMon = lower.includes("destroy all monsters");
  const destroysAllST = lower.includes("destroy all spell and trap");
  const destroysOneMon = lower.includes("destroy") && lower.includes("1") && lower.includes("monster");
  const destroysOneST = lower.includes("destroy") && (lower.includes("spell") || lower.includes("trap"));

  if (frame === "trap" && !isCont) {
    if (lower.includes("when an opponent's monster declares an attack")) {
      return {
        kind: "TRAP",
        trigger: "onAttackDeclare",
        canActivate: (engine, owner) => engine.pendingAttack && engine.pendingAttack.attackerOwner !== owner,
        activate: (engine, ctx) => {
          const att = engine.pendingAttack;
          if (!att) return;
          if (lower.includes("negate the attack")) {
            engine.negateAttack();
          }
          if (destroysOneMon || lower.includes("destroy the attacking monster")) {
            engine.destroyCard(att.attackerOwner, "monsters", att.attackerZone, card.name);
            engine.negateAttack();
          }
          if (mBurn) engine.inflictDamage(att.attackerOwner, parseInt(mBurn[1], 10), card.name);
        },
      };
    }
    if (mDraw || mBurn || mHeal) {
      return {
        kind: "TRAP",
        trigger: "any",
        canActivate: () => true,
        activate: (engine, ctx) => {
          if (mDraw) engine.drawCards(ctx.owner, Math.min(2, parseInt(mDraw[1], 10)));
          if (mBurn) engine.inflictDamage(1 - ctx.owner, parseInt(mBurn[1], 10), card.name);
          if (mHeal) engine.healLp(ctx.owner, parseInt(mHeal[1], 10), card.name);
        },
      };
    }
  }

  if (frame === "spell" && !isCont) {
    if (destroysAllMon) {
      return {
        kind: spellKind,
        ...(isQuick ? { trigger: "any" } : {}),
        canActivate: (engine, owner) => engine.getFieldMonsters(1 - owner).length > 0,
        activate: (engine, ctx) => {
          const opp = 1 - ctx.owner;
          for (const m of [...engine.getFieldMonsters(opp)]) {
            engine.destroyCard(opp, "monsters", m.zone, card.name);
          }
        },
      };
    }
    if (destroysAllST) {
      return {
        kind: spellKind,
        ...(isQuick ? { trigger: "any" } : {}),
        canActivate: (engine, owner) => engine.getFieldBackrow(1 - owner).length > 0,
        activate: (engine, ctx) => {
          const opp = 1 - ctx.owner;
          for (const s of [...engine.getFieldBackrow(opp)]) {
            engine.destroyCard(opp, "backrow", s.zone, card.name);
          }
        },
      };
    }
    if (destroysOneMon) {
      return {
        kind: spellKind,
        ...(isQuick ? { trigger: "any" } : {}),
        needsTarget: "OPP_MONSTER",
        canActivate: (engine, owner) => engine.getFieldMonsters(1 - owner).length > 0,
        activate: (engine, ctx) => {
          if (ctx.target) engine.destroyCard(ctx.target.owner, "monsters", ctx.target.zone, card.name);
        },
      };
    }
    if (destroysOneST) {
      return {
        kind: spellKind,
        ...(isQuick ? { trigger: "any" } : {}),
        needsTarget: "ANY_BACKROW",
        canActivate: (engine, owner, ctx) =>
          engine.getFieldBackrow(1 - owner).length > 0 ||
          engine.getFieldBackrow(owner).some((s) => s.zone !== (ctx?.zone ?? -1)) ||
          Boolean(engine.players[1 - owner].fieldSpell),
        activate: (engine, ctx) => {
          if (ctx.target) {
            if (ctx.target.zone === "FIELD") engine.destroyFieldSpell(ctx.target.owner, card.name);
            else engine.destroyCard(ctx.target.owner, "backrow", ctx.target.zone, card.name);
          }
        },
      };
    }
    if (mDraw || mBurn || mHeal) {
      return {
        kind: spellKind,
        ...(isQuick ? { trigger: "any" } : {}),
        canActivate: () => true,
        activate: (engine, ctx) => {
          if (mDraw) engine.drawCards(ctx.owner, Math.min(2, parseInt(mDraw[1], 10)));
          if (mBurn) engine.inflictDamage(1 - ctx.owner, parseInt(mBurn[1], 10), card.name);
          if (mHeal) engine.healLp(ctx.owner, parseInt(mHeal[1], 10), card.name);
        },
      };
    }
    // Generic Quick-Play Spells (stat boost / position swap / shuffle / recovery fallback)
    if (isQuick) {
      const mGainAtk = lower.match(/gains?\s+(\d+)\s+atk/);
      const mGainDef = lower.match(/gains?\s+(\d+)\s+def/);
      if (mGainAtk || mGainDef) {
        const dAtk = mGainAtk ? parseInt(mGainAtk[1], 10) : 0;
        const dDef = mGainDef ? parseInt(mGainDef[1], 10) : 0;
        return {
          kind: "QUICK",
          trigger: "any",
          needsTarget: "ANY_FACEUP_MONSTER",
          canActivate: (engine) =>
            engine.getFieldMonsters(0).some((m) => !m.faceDown) || engine.getFieldMonsters(1).some((m) => !m.faceDown),
          activate: (engine, ctx) => {
            if (!ctx.target) return;
            const m = engine.players[ctx.target.owner]?.monsters[ctx.target.zone];
            if (m && !m.faceDown) {
              m.tempTurnAtk = (m.tempTurnAtk || 0) + dAtk;
              m.tempTurnDef = (m.tempTurnDef || 0) + dDef;
              engine.log(`${m.card.name} gained +${dAtk} ATK / +${dDef} DEF until End Phase (${card.name})!`);
            }
          },
        };
      }
      if (lower.includes("battle position")) {
        return {
          kind: "QUICK",
          trigger: "any",
          needsTarget: "ANY_FACEUP_MONSTER",
          canActivate: (engine) =>
            engine.getFieldMonsters(0).some((m) => !m.faceDown) || engine.getFieldMonsters(1).some((m) => !m.faceDown),
          activate: (engine, ctx) => {
            if (!ctx.target) return;
            const m = engine.players[ctx.target.owner]?.monsters[ctx.target.zone];
            if (m && !m.faceDown) {
              m.pos = m.pos === "ATK" ? "DEF" : "ATK";
              engine.log(`${card.name} switched ${m.card.name} to ${m.pos}!`);
            }
          },
        };
      }
    }
  }

  return null;
}
