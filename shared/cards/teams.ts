/** A team on a card: who leads it, who is on it, and what each may see and change. Part of the Planner (see shared/cards.ts). */
import type { Card } from './model.js';
import { namesOn } from './sort.js';
import { named, Tree } from './tree.js';

/** Someone on a card's team, and what they may do in that item (the card and those under it). */
export interface CardTeamMember {
  personId: string;
  name: string;
  see: 'own' | 'all';
  edit: 'none' | 'own' | 'all';
  money: boolean;
}
/** A team set on a card. Its lead: the one chosen, else the first person on the card. */
export interface CardTeam {
  leadId: string | null;
  members: CardTeamMember[];
}
export function teamFrom(v: unknown, nameOf: (id: string) => string): CardTeam | null {
  if (!v || typeof v !== 'object') return null;
  const t = v as { leadId?: unknown; members?: unknown };
  return {
    leadId: typeof t.leadId === 'string' && t.leadId ? t.leadId : null,
    members: (Array.isArray(t.members) ? t.members : [])
      .filter((m): m is Record<string, unknown> => !!m && typeof m === 'object' && typeof m.personId === 'string')
      .map((m) => ({
        personId: String(m.personId),
        name: nameOf(String(m.personId)) || String(m.name ?? ''),
        see: m.see === 'all' ? 'all' : 'own',
        edit: m.edit === 'all' ? 'all' : m.edit === 'none' ? 'none' : 'own',
        money: m.money === true,
      })),
  };
}
export interface Perm {
  see: boolean;
  edit: boolean;
  money: boolean;
  /** Leads the team this card follows. */
  lead: boolean;
}
export const FULL: Perm = { see: true, edit: true, money: true, lead: true };

/** The team a card follows: its own, or the nearest one above it. */
export function effectiveTeam(tree: Tree, id: string): { at: Card; team: CardTeam } | null {
  let c = tree.byId.get(id);
  while (c) {
    if (c.team) return { at: c, team: c.team };
    c = c.parentId ? tree.byId.get(c.parentId) : undefined;
  }
  return null;
}
/** Who leads a team: the one chosen, else the first person on its card (if on the roll). */
export function teamLeadId(e: { at: Card; team: CardTeam }): string | null {
  return e.team.leadId ?? named(e.at)[0]?.personId ?? null;
}
/**
 * Who may change a card besides the plan's keepers: its team's lead and those who edit everything.
 * Where no team was set up, the person responsible for the card, and for each card it sits in:
 * someone given "Order of service" to flesh out adds the items to it and keeps them.
 */
export function editIdsFor(tree: Tree, id: string): string[] {
  const e = effectiveTeam(tree, id);
  if (!e) {
    const out: string[] = [];
    for (let c = tree.byId.get(id); c; c = c.parentId ? tree.byId.get(c.parentId) : undefined) {
      const first = named(c)[0]?.personId;
      if (first && !out.includes(first)) out.push(first);
    }
    return out;
  }
  const lead = teamLeadId(e);
  return [
    ...new Set([...(lead ? [lead] : []), ...e.team.members.filter((m) => m.edit === 'all').map((m) => m.personId)]),
  ];
}
/** Named on the card (leading, helping, the person or guest it is). */
const onCard = (c: Card, personId: string) => namesOn(c).some((x) => x.personId === personId);
/**
 * What someone sees and changes card by card, as in the church's design: a team's lead,
 * everything in its item; a member, as the lead set for them; anyone else named on a card,
 * their own cards (those they are on, and the cards under those), without money.
 */
export function permFor(tree: Tree, personId: string): (id: string) => Perm {
  const memo = new Map<string, Perm>();
  const onPath = (id: string) => {
    let c = tree.byId.get(id);
    while (c) {
      if (onCard(c, personId)) return true;
      c = c.parentId ? tree.byId.get(c.parentId) : undefined;
    }
    return false;
  };
  return (id) => {
    const had = memo.get(id);
    if (had) return had;
    let r: Perm = { see: false, edit: false, money: false, lead: false };
    const e = effectiveTeam(tree, id);
    if (e && teamLeadId(e) === personId) r = { see: true, edit: true, money: true, lead: true };
    else {
      const listed = e?.team.members.find((m) => m.personId === personId);
      const m = listed ?? { see: 'own', edit: 'own', money: false };
      const mine = onPath(id);
      if (listed || mine) {
        const see = m.see === 'all' || mine;
        // Their own card to change is one they are named on (the rules check the same).
        const own = !!tree.byId.get(id) && onCard(tree.byId.get(id)!, personId);
        r = { see, edit: see && (m.edit === 'all' || (m.edit === 'own' && own)), money: m.money && see, lead: false };
      }
    }
    memo.set(id, r);
    return r;
  };
}
/** In words, for the person and for whoever set it. */
export function accessText(m: Pick<CardTeamMember, 'see' | 'edit' | 'money'>): string {
  return `sees ${m.see === 'all' ? 'everything in this item' : 'only the cards they are on'}; edits ${
    m.edit === 'all' ? 'everything in this item' : m.edit === 'own' ? 'only the cards they are on' : 'nothing'
  }; ${m.money ? 'can see money' : 'cannot see money'}`;
}
