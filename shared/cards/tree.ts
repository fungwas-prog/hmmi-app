/** The cards of a plan as a tree: what sits inside what, and what rolls up (cost, paid, what is missing). Part of the Planner (see shared/cards.ts). */
import { type Card, CARD_TYPES, type CardType, type Field, hasPeople, NEEDS_OWNER, num, value } from './model.js';
import { normName } from './names.js';
import { programTimes } from './program.js';
import { FULL, type Perm, permFor } from './teams.js';

/** The cards of one plan, with the tree worked out once. */
export class Tree {
  readonly byId = new Map<string, Card>();
  private kidsOf = new Map<string, string[]>();
  private memo = new Map<string, unknown>();
  constructor(
    readonly cards: readonly Card[],
    /** May this person see money on this plan. */
    readonly money = true,
    /** Asked of the Treasury and paid by it, card by card (kept by the server). */
    readonly treasury: { requested: Record<string, number>; paidLine: Record<string, number> } = {
      requested: {},
      paidLine: {},
    },
    /** When the event starts and ends: for the first and last programme items. */
    readonly hours: { start: string | null; end: string | null } = { start: null, end: null },
  ) {
    for (const c of cards) this.byId.set(c.id, c);
    for (const c of cards) {
      // A card whose parent has gone sits at the top.
      const p = c.parentId && this.byId.has(c.parentId) ? c.parentId : '';
      const list = this.kidsOf.get(p) ?? [];
      list.push(c.id);
      this.kidsOf.set(p, list);
    }
    for (const list of this.kidsOf.values())
      list.sort((a, b) => this.byId.get(a)!.order - this.byId.get(b)!.order || a.localeCompare(b));
  }
  private once<T>(key: string, f: () => T): T {
    if (!this.memo.has(key)) this.memo.set(key, f());
    return this.memo.get(key) as T;
  }
  /** The cards inside a card (only those this person is shown, when access is by card). */
  kids(id: string | ''): string[] {
    const all = this.kidsOf.get(id) ?? [];
    return this.gate ? all.filter((k) => this.shown(k)) : all;
  }
  /** Every card inside, whoever is looking (to remove a branch, or to work out a team). */
  kidsRaw(id: string | ''): string[] {
    return this.kidsOf.get(id) ?? [];
  }
  walkRaw(from: string | '' = ''): string[] {
    const out: string[] = [];
    const go = (p: string) =>
      this.kidsRaw(p).forEach((k) => {
        out.push(k);
        go(k);
      });
    go(from);
    return out;
  }
  /**
   * Access card by card, for someone on the plan with no role of their own there: what
   * they see, change and whether they see money (see permFor). Unset: everything.
   */
  private gate: ((id: string) => Perm) | null = null;
  gated(personId: string): this {
    this.gate = permFor(this, personId);
    this.memo.clear();
    return this;
  }
  perm(id: string): Perm {
    return this.gate ? this.gate(id) : FULL;
  }
  /** Shown in the tree: seen, or on the way to a card that is. */
  shown(id: string): boolean {
    if (!this.gate) return true;
    return this.once(`shown:${id}`, () => this.gate!(id).see || this.kidsRaw(id).some((k) => this.shown(k)));
  }
  /** Every card in the order it shows, top to bottom. */
  walk(from: string | '' = ''): string[] {
    const out: string[] = [];
    const go = (p: string) =>
      this.kids(p).forEach((k) => {
        out.push(k);
        go(k);
      });
    go(from);
    return out;
  }
  path(id: string): Card[] {
    const out: Card[] = [];
    let p = this.byId.get(id)?.parentId;
    while (p && this.byId.has(p)) {
      out.unshift(this.byId.get(p)!);
      p = this.byId.get(p)!.parentId;
    }
    return out;
  }
  /** The latest date among the cards under this one (a parent's due date follows them). */
  derivedDue(id: string): string {
    return this.once(`due:${id}`, () => {
      let m = '';
      for (const k of this.walk(id)) {
        const c = this.byId.get(k)!;
        for (const f of ['due', 'finishD', 'useDay', 'returnDay', 'goDate']) {
          const v = String(value(c, f) ?? '');
          if (/^\d{4}-\d\d-\d\d$/.test(v) && v > m) m = v;
        }
      }
      return m;
    });
  }
  /**
   * A programme item's start and end. Those not typed in follow from the items beside it: one
   * starts when the one before it ends, and ends when the next one starts.
   */
  times(c: Card): { start: string; end: string } {
    const parent = c.parentId && this.byId.has(c.parentId) ? c.parentId : '';
    return (
      this.once(`times:${parent}`, () => {
        const items = this.kidsRaw(parent)
          .map((k) => this.byId.get(k)!)
          .filter((x) => x.type === 'program');
        // The event's own hours, when this is the whole of its programme.
        const whole = items.length === this.cards.filter((x) => x.type === 'program').length;
        return programTimes(items, whole ? this.hours : { start: null, end: null });
      }).get(c.id) ?? { start: c.time ?? '', end: String(c.d.end ?? '') }
    );
  }
  valueOf(c: Card, k: string) {
    if (c.type === 'program' && (k === 'start' || k === 'end')) return this.times(c)[k] || undefined;
    if (k === DUE_KEY[c.type] && this.kids(c.id).length) return this.derivedDue(c.id) || value(c, k);
    return value(c, k);
  }
  blockers(c: Card): string[] {
    return this.once(`bl:${c.id}`, () => (this.perm(c.id).see ? blockers(c, this) : []));
  }
  /** Whether this person sees money on this card. */
  moneyOn(id: string) {
    return this.money && this.perm(id).money;
  }
  cost(c: Card) {
    return this.moneyOn(c.id) ? costOf(c) : 0;
  }
  /** Paid on the card: entered on it, and paid by the Treasury against it. */
  paid(c: Card) {
    return this.moneyOn(c.id) ? c.paid + this.paidByTreasury(c.id) : 0;
  }
  paidByTreasury(id: string) {
    return this.treasury.paidLine[id] ?? 0;
  }
  /** Asked of the Treasury for this card and not yet paid. */
  openRequest(id: string) {
    return Math.max(0, (this.treasury.requested[id] ?? 0) - (this.treasury.paidLine[id] ?? 0));
  }
  /** Asked and not yet paid for this card and the cards under it. */
  requestedBelow(id: string) {
    return [id, ...this.walk(id)].reduce((a, k) => a + this.openRequest(k), 0);
  }
  /** A card above this one whose request already covers it. */
  coveredBy(id: string): Card | null {
    let p = this.byId.get(id)?.parentId;
    while (p && this.byId.has(p)) {
      if (this.openRequest(p) > 0) return this.byId.get(p)!;
      p = this.byId.get(p)!.parentId;
    }
    return null;
  }
  /** What is owed on the card (and under it) that nobody has asked the Treasury for yet. */
  unrequested(id: string) {
    if (this.coveredBy(id)) return 0;
    return Math.max(0, Math.round((this.roll(id).bal - this.requestedBelow(id)) * 100) / 100);
  }
  roll(id: string): Roll {
    return this.once(`roll:${id}`, () => {
      const c = this.byId.get(id)!;
      const ks = this.kids(id);
      const cost = this.cost(c);
      const paid = this.paid(c);
      const r: Roll = {
        cost,
        paid,
        bal: Math.max(cost - paid, 0),
        own: this.blockers(c).length,
        below: 0,
        total: ks.length ? 0 : 1,
        done: !ks.length && c.done ? 1 : 0,
      };
      for (const k of ks) {
        const s = this.roll(k);
        r.cost += s.cost;
        r.paid += s.paid;
        r.bal += s.bal;
        r.below += s.own + s.below;
        r.total += s.total;
        r.done += s.done;
      }
      return r;
    });
  }
  /** The whole plan added up. */
  total(): Roll {
    return this.kids('').reduce<Roll>(
      (t, k) => {
        const r = this.roll(k);
        return {
          cost: t.cost + r.cost,
          paid: t.paid + r.paid,
          bal: t.bal + r.bal,
          own: t.own + r.own,
          below: t.below + r.below,
          total: t.total + r.total,
          done: t.done + r.done,
        };
      },
      { cost: 0, paid: 0, bal: 0, own: 0, below: 0, total: 0, done: 0 },
    );
  }
}
export interface Roll {
  cost: number;
  paid: number;
  bal: number;
  own: number;
  below: number;
  total: number;
  done: number;
}
export const DUE_KEY: Partial<Record<CardType, string>> = {
  general: 'due',
  works: 'finishD',
  purchase: 'due',
  permit: 'due',
};

/** People on the card with a name. */
export const named = (c: Card) => (hasPeople(c.type) ? c.people.filter((p) => normName(p.name)) : []);
/** Program items always ask each person to confirm; other cards when "needed on the day". */
export const attendOn = (c: Card) => c.type === 'program' || c.d.attend === true;
/** Transport money for the people on the card. */
export const peopleCost = (c: Card) =>
  attendOn(c) ? named(c).reduce((s, p) => s + (p.needsT ? num(p.tAmt) : 0), 0) : 0;
export const costOf = (c: Card) => CARD_TYPES[c.type].cost(c.d) + peopleCost(c);
export const visible = (c: Card, f: Field) => !f.showIf || !!c.d[f.showIf];
export const fieldShown = visible;
const confTag = (v: string) => (v === 'No' ? 'Declined' : v === 'Awaiting reply' ? 'Awaiting reply' : 'Unconfirmed');

/** Money and arrangements need someone; so does a plain job nobody is on, itself or above it. */
function needsOwner(c: Card, tree?: Tree): boolean {
  if (NEEDS_OWNER.has(c.type)) return true;
  if (c.type !== 'general' || !tree || tree.kidsRaw(c.id).length) return false;
  return !tree.path(c.id).some((p) => named(p).length > 0);
}

/** What is still missing on a card (none once it is done). */
export function blockers(c: Card, tree?: Tree): string[] {
  if (c.done) return [];
  const out: string[] = [];
  // Whoever has it says it is stuck: the first thing to know.
  if (c.d.stuck) out.push('Stuck');
  for (const f of CARD_TYPES[c.type].fields) {
    if (!f.req || !visible(c, f)) continue;
    const v = tree ? tree.valueOf(c, f.k) : value(c, f.k);
    if (v === undefined || v === null || v === '') out.push(f.req);
    else if (f.ok && v !== f.ok) out.push(f.k === 'confirmed' ? confTag(String(v)) : f.req);
  }
  if (hasPeople(c.type)) {
    const P = named(c);
    const lead = c.type === 'program' ? 'Needs a leader' : needsOwner(c, tree) ? 'Needs someone' : '';
    if (!P.length) {
      if (lead) out.push(lead);
    } else if (attendOn(c)) {
      if (P.length === 1) {
        if (P[0]!.confirmed !== 'Yes') out.push(confTag(P[0]!.confirmed));
      } else {
        const yes = P.filter((p) => p.confirmed === 'Yes').length;
        const no = P.filter((p) => p.confirmed === 'No').length;
        if (no) out.push(`${no} declined`);
        if (yes < P.length) out.push(`${yes} of ${P.length} confirmed`);
      }
      if (P.some((p) => p.needsT && !num(p.tAmt))) out.push('No transport amount');
    } else {
      // Not asked to be there, but asked to take it on: a "No" leaves the job without them.
      const no = P.filter((p) => p.confirmed === 'No').length;
      if (no) out.push(P.length === 1 ? 'Declined' : `${no} declined`);
    }
  }
  return out;
}
/** Blockers of one kind together ("2 of 3 confirmed" and "1 of 2 confirmed" are one kind). */
export const blockKind = (b: string) =>
  / of \d+ confirmed$/.test(b) ? 'Not all confirmed' : / declined$/.test(b) ? 'Declined' : b;
