/**
 * Finance, as Version 55 records it: receipts (one person's or one family's giving)
 * and collections (the counted offering). In 2.0 an entry is never deleted: it waits
 * for a second Treasurer, who approves it or voids it (with a reason). An Elder, or someone
 * named as counting or verifying a collection, may confirm it too.
 */

import { isElder, isTreasurer, type Role } from './roles.js';

export const METHODS = ['Cash', 'Mobile Money', 'Bank Transfer', 'Cheque'] as const;
export type Method = (typeof METHODS)[number];

export interface Fund {
  name: string;
  type: string;
  description?: string | null;
  active: boolean;
}

/** Version 55's categories, used until config/finance is loaded. */
export const DEFAULT_FUNDS: Fund[] = [
  'Tithes',
  'General Offering',
  'Thanksgiving',
  'Building Fund',
  'Mission & Evangelism',
  'Pledges',
  'Welfare Fund',
  'Special Projects',
  'Donations',
  'Harvest',
].map((name) => ({ name, type: 'Income', active: true }));

/** Funds a receipt or collection can go to: active income, without the opening balance. */
export function incomeFunds(funds: Fund[]): string[] {
  return funds.filter((f) => f.active && /income/i.test(f.type) && !/opening balance/i.test(f.name)).map((f) => f.name);
}

export type Status = 'pending' | 'approved' | 'rejected';

export interface Entry {
  id: string;
  kind: 'receipt' | 'collection';
  /** Church date, YYYY-MM-DD. */
  date: string;
  fund: string;
  amount: number;
  method: string;
  reference: string | null;
  service: string | null;
  note: string | null;
  // Receipts
  personId: string | null;
  giverName: string | null;
  familyId: string | null;
  asFamily: boolean;
  // Collections
  countedBy: string | null;
  verifiedBy: string | null;
  /** The same two on the roll, when they are on it: either may confirm the amount. */
  countedById?: string | null;
  verifiedById?: string | null;
  /** The project (a plan of kind 'project') the gift is for, if any. */
  planId?: string | null;
  // Review
  status: Status;
  createdBy: string;
  reviewedBy: string | null;
  reviewNote: string | null;
  /** Who confirmed it, when it was an Elder or a witness. */
  reviewedName?: string | null;
  reviewedAs?: ConfirmsAs | null;
}

export type ConfirmsAs = 'treasurer' | 'elder' | 'witness';

/** An entry waiting to be confirmed, as someone outside the Treasury sees it: never who gave. */
export interface ToConfirm {
  id: string;
  kind: Entry['kind'];
  date: string;
  fund: string;
  amount: number;
  method: string;
  service: string | null;
  countedBy: string | null;
  verifiedBy: string | null;
  /** Entries that look the same: perhaps it was entered twice. */
  twins: string[];
  /** Those of them already confirmed. */
  confirmed: string[];
  /** The service it is put right to when confirmed, if the one written is not held that day. */
  serviceFix: string | null;
}

/**
 * How this person may confirm an entry, if at all: as a second Treasurer, an Elder, or a
 * witness (named as counting or verifying the collection). Never what they recorded.
 */
export function confirmsAs(
  e: { kind?: unknown; createdBy?: unknown; countedById?: unknown; verifiedById?: unknown },
  me: { uid: string; personId: string; roles: readonly Role[] },
  recorderPersonId = '',
): ConfirmsAs | null {
  if (e.createdBy === me.uid || (recorderPersonId && recorderPersonId === me.personId)) return null;
  if (isTreasurer(me.roles)) return 'treasurer';
  if (isElder(me.roles)) return 'elder';
  if (e.kind === 'collection' && me.personId && [e.countedById, e.verifiedById].includes(me.personId)) return 'witness';
  return null;
}

type Alike = { id: string } & { [k in 'kind' | 'date' | 'fund' | 'amount' | 'status']?: unknown } & {
  [k in 'method' | 'service' | 'reference' | 'personId' | 'giverName' | 'familyId' | 'planId']?: unknown;
};
/** Other entries (not voided) the same as this one in every way that matters: perhaps entered twice. */
export function twinsOf(e: Alike, all: readonly Alike[]): string[] {
  const key = (x: Alike) =>
    JSON.stringify([
      x.kind,
      x.date,
      x.fund,
      x.amount,
      ...[x.method, x.service, x.reference, x.personId, x.giverName, x.familyId, x.planId].map((v) => v || null),
    ]);
  const k = key(e);
  return all.filter((x) => x.id !== e.id && x.status !== 'rejected' && key(x) === k).map((x) => x.id);
}

type Counted = {
  [k in 'id' | 'createdBy' | 'countedBy' | 'verifiedBy' | 'separate']?: unknown;
};
/**
 * Whether two entries that look the same (twinsOf) are one amount recorded by two people:
 * different accounts, the same two names on a collection, and nobody said it is different
 * money. The second then counts as the approval of the first (functions/src/doubles.ts).
 */
export function isSecondCount(a: Counted, b: Counted): boolean {
  const names = (e: Counted) =>
    [e.countedBy, e.verifiedBy]
      .map((n) =>
        String(n ?? '')
          .trim()
          .toLowerCase(),
      )
      .sort()
      .join('|');
  return (
    !!a.createdBy && !!b.createdBy && a.createdBy !== b.createdBy && !a.separate && !b.separate && names(a) === names(b)
  );
}

/** Kwacha, as Version 55 shows it: K 1,234.50. */
export function kwacha(n: number): string {
  return `K ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Parses an amount typed in kwacha ("1,200.50"): a number above 0 with at most 2 decimals, or null. */
export function parseAmount(text: string): number | null {
  const t = text.replace(/[,\s]/g, '').replace(/^K/i, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return n > 0 && n < 100_000_000 ? n : null;
}

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // no 0/O, 1/I: written on envelopes

/**
 * A receipt or collection number made on the phone, so it works offline and two
 * phones never clash: R2026-7KQ4M (receipt) or C2026-… (collection).
 */
export function entryNumber(kind: Entry['kind'], date: string, random: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < 5; i++) code += ALPHABET[Math.floor(random() * ALPHABET.length)];
  return `${kind === 'receipt' ? 'R' : 'C'}${date.slice(0, 4)}-${code}`;
}

/** Entries that count in totals: everything not voided. */
export const counts = (e: Entry) => e.status !== 'rejected';
const isTithe = (fund: string) => /tithe/i.test(fund);

export interface WeekSummary {
  income: number;
  tithes: number;
  receipts: number;
  collections: number;
  waiting: number;
  byFund: { fund: string; receipts: number; collections: number }[];
}

/** Totals for a set of entries (one week, for example). Voided entries are left out. */
export function summarize(entries: Entry[]): WeekSummary {
  const by = new Map<string, { receipts: number; collections: number }>();
  let receipts = 0;
  let collections = 0;
  let tithes = 0;
  let waiting = 0;
  for (const e of entries) {
    if (e.status === 'pending') waiting++;
    if (!counts(e)) continue;
    const row = by.get(e.fund) ?? { receipts: 0, collections: 0 };
    if (e.kind === 'receipt') {
      row.receipts += e.amount;
      receipts += e.amount;
    } else {
      row.collections += e.amount;
      collections += e.amount;
    }
    if (isTithe(e.fund)) tithes += e.amount;
    by.set(e.fund, row);
  }
  const byFund = [...by]
    .map(([fund, r]) => ({ fund, ...r }))
    .sort((a, b) => b.receipts + b.collections - (a.receipts + a.collections) || a.fund.localeCompare(b.fund));
  return { income: round(receipts + collections), tithes: round(tithes), receipts, collections, waiting, byFund };
}

const round = (n: number) => Math.round(n * 100) / 100;

export interface GiverTotal {
  key: string;
  name: string;
  isFamily: boolean;
  tithes: number;
  other: number;
  receipts: number;
}

/**
 * A year's receipts per giver: a family that gives together is one line; others
 * are by person (or by the name typed, for visitors). Largest first.
 */
export function givingByGiver(
  entries: Entry[],
  names: { person: (id: string) => string | undefined; family: (id: string) => string | undefined },
): GiverTotal[] {
  const rows = new Map<string, GiverTotal>();
  for (const e of entries) {
    if (e.kind !== 'receipt' || !counts(e)) continue;
    const key =
      e.asFamily && e.familyId
        ? `F:${e.familyId}`
        : e.personId
          ? `M:${e.personId}`
          : `N:${(e.giverName ?? '').toLowerCase()}`;
    const name =
      e.asFamily && e.familyId
        ? (names.family(e.familyId) ?? e.giverName ?? '—')
        : e.personId
          ? (names.person(e.personId) ?? e.giverName ?? '—')
          : e.giverName || '—';
    const row = rows.get(key) ?? { key, name, isFamily: e.asFamily, tithes: 0, other: 0, receipts: 0 };
    if (isTithe(e.fund)) row.tithes += e.amount;
    else row.other += e.amount;
    row.receipts++;
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => b.tithes + b.other - (a.tithes + a.other) || a.name.localeCompare(b.name));
}

/** The text of a receipt, for sending on WhatsApp (as Version 55 words it). */
export function receiptText(e: Entry, who: string, church = 'HMMI'): string {
  const d = new Date(`${e.date}T12:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return (
    `${church} receipt ${e.id}: received ${kwacha(e.amount)} (${e.fund}) from ${who}${e.asFamily ? ' (family)' : ''}` +
    ` on ${d} by ${e.method}${e.reference ? `, ref ${e.reference}` : ''}. Thank you. God bless you.`
  );
}
