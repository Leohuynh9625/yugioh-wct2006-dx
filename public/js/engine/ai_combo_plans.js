// Rank legal choices using the current board. Never retain a target across a
// chain: if a piece is lost, the next prompt must evaluate the remaining line.
const has = (cards, name) => cards?.some(c => c?.name === name);
const faceUp = (slots, name) => slots?.some(s => s && !s.faceDown && s.card?.name === name);
const angel = c => c?.frameType === "ritual" && c.name.startsWith("Cyber Angel ");
const rite = c => c?.name === "Machine Angel Ritual" || c?.name === "Machine Angel Absolute Ritual";
const fairyTarget = c => c?.race === "Fairy" && c.attribute === "LIGHT";
const arch = "Infernity Archfiend", necro = "Infernity Necromancer";
const launcher = "Infernity Launcher", mirage = "Infernity Mirage";
const revivable = c => c?.level > 0 && c.name.startsWith("Infernity ") && c.name !== mirage &&
  !["synchro", "fusion", "ritual"].includes(c.frameType);

function angelValue(card, action, own, board) {
  const name = card.name;
  if (action === "material") {
    // Only actual Tributes count. Absolute Ritual can also recycle GY cards.
    if (name === "Cyber Angel Benten" && own.deck?.some(fairyTarget)) return 3500;
    if (name === "Cyber Angel Idaten") {
      const alreadyRitual = own.monsters?.some(s => s && !s.faceDown && angel(s.card) && s.card !== card);
      return alreadyRitual || board?.maxOppAtk >= 2700 ? 3900 : 1900;
    }
    if (angel(card)) return -650;
  }
  if (action === "search" && !has(own.hand, name)) {
    if (rite(card) && own.hand.some(angel) && !own.hand.some(rite)) {
      // Machine Angel Ritual tolerates excess levels. Prefer the absolute
      // version when the graveyard alone can pay an exact level total.
      const sums = new Set([0]);
      for (const c of own.graveyard || []) {
        if (c.level > 0 && (c.race === "Fairy" || c.race === "Warrior")) {
          for (const sum of [...sums]) if (sum + c.level <= 12) sums.add(sum + c.level);
        }
      }
      const exact = own.hand.some(c => angel(c) && sums.has(c.level));
      return (name === "Machine Angel Absolute Ritual") === exact ? 2700 : 1000;
    }
    if (angel(card) && own.hand.some(rite)) {
      if (name === "Cyber Angel Benten" && own.hand.some(angel) && own.deck?.some(fairyTarget)) return 2200;
      if (name === "Cyber Angel Idaten" && has(own.hand, "Cyber Angel Benten")) return 2600;
      if (name === "Cyber Angel Dakini" && board?.oppCount) return 2000;
    }
  }
  return 0;
}

function roseHold(own, board) {
  const enemy = board.oppCount + board.oppStCount;
  if (!enemy || board.hasLethalOnBoard) return true;
  // A set Shoot can revive the destroyed dragon. A copy in hand can summon
  // a Rose Dragon once the field is clear.
  const recovery = own.backrow?.some(s => s?.faceDown && s.card?.name === "Basal Rose Shoot") ||
    has(own.hand, "Basal Rose Shoot") || has(own.hand, "Monster Reborn");
  const blocked = board.maxOppAtk > board.maxOwnAtk;
  const ownCost = board.ownCount + board.ownStCount - (recovery ? 1 : 0);
  if (enemy > ownCost) return false;
  if (blocked && enemy === ownCost) return false;
  return true;
}

function infernityValue(card, action, own, board) {
  const name = card.name;
  const empty = !own.hand.length;
  const grave = own.graveyard || [];
  const fieldLauncher = faceUp(own.backrow, launcher);
  const access = fieldLauncher || has(own.hand, launcher) || faceUp(own.monsters, necro) ||
    has(own.hand, necro) || has(own.hand, "Monster Reborn");
  if (action === "revive" && empty) {
    // With Archfiend still in the GY, Necromancer can produce both bodies.
    if (name === necro && has(grave, arch) && (board?.ownCount ?? 0) <= 3) return 3900;
    if (name === arch && own.deck?.some(c => c.name.startsWith("Infernity "))) return 3000;
    if (name === necro && grave.some(c => revivable(c) && c.name !== necro)) return 1600;
  }
  if (action === "mill" || action === "cost") {
    if (name === mirage) return -1600;
    if (name === launcher && !fieldLauncher && grave.some(revivable)) return -2400;
    if (name === "Infernity Sage" && (empty || (action === "cost" && own.hand.length === 1))) return 1700;
    if (access && !has(grave, arch) && name === arch) return 2800;
    if (has(grave, arch) && name === necro && !has(grave, necro) && (fieldLauncher || has(own.hand, launcher))) return 2200;
  }
  if (action === "search" && !has(own.hand, name)) {
    if (name === launcher && !fieldLauncher && grave.some(revivable)) return 4100;
    if (name === "Infernity Barrier" && own.monsters?.some(s => s && !s.faceDown && s.pos === "ATK" &&
      s.card?.name.startsWith("Infernity "))) return 2600;
    if (name === "Infernity Break" && grave.some(revivable)) return 1600;
  }
  if (action === "summon" && own.hand.length === 1) {
    if (name === mirage && grave.filter(revivable).length >= 2) return 2500;
    if (name === necro && has(grave, arch)) return 2200;
  }
  if (action === "activate" && name === launcher && empty && has(grave, arch)) return 1100;
  if (action === "set" && own.hand.length === 1 && (fieldLauncher || faceUp(own.monsters, necro)) &&
      grave.some(revivable) && name !== launcher) return 1300;
  return 0;
}

export function comboPlanValue(plan, card, action, own, board) {
  if (!plan?.families?.size || !card || !own) return 0;
  if (plan.families.has("cyberAngel")) {
    const bonus = angelValue(card, action, own, board);
    if (bonus) return bonus;
  }
  if (plan.families.has("blackRose")) {
    if (card.name === "Black Rose Dragon" && action === "special" && board &&
        board.oppCount + board.oppStCount >= 2 && !board.hasBoardLead && !board.hasLethalOnBoard) return 1400;
    if (card.name === "Basal Rose Shoot" && action === "search" && !has(own.hand, card.name) &&
        own.graveyard?.some(c => c.name.endsWith("Rose Dragon"))) return 2100;
  }
  return plan.families.has("infernity") ? infernityValue(card, action, own, board) : 0;
}

export function comboHold(plan, card, own, board, fromHand, mainPhase) {
  if (!plan?.families?.size || !card || !own || !board) return undefined;
  if (plan.families.has("blackRose") && card.name === "Black Rose Dragon" && !mainPhase)
    return roseHold(own, board);
  if (plan.families.has("infernity") && card.name === launcher && !fromHand && !own.hand.length) {
    const targets = (own.graveyard || []).filter(revivable);
    if (targets.length === 1 && targets[0].name === arch && !board.hasLethalOnBoard &&
        own.deck?.some(c => c.name.startsWith("Infernity "))) return false;
  }
  return undefined;
}
