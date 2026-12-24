/** The Deacons' asset register (Version 55): what the church owns, its condition, and repairs planned. */

export const CONDITIONS = ['Good', 'Fair', 'Needs repair', 'Damaged', 'Missing', 'Disposed'] as const;
export type Condition = (typeof CONDITIONS)[number];

export const CATEGORIES = [
  'Furniture',
  'Sound & media',
  'Instruments',
  'Communion ware',
  'Kitchen',
  'Cleaning',
  'Electrical',
  'Building',
  'Office',
  'Transport',
  'Other',
];

export type PlanStatus = 'planned' | 'requested' | 'done' | null;

export interface Asset {
  id: string;
  no: string;
  name: string;
  category: string | null;
  location: string | null;
  qty: number;
  condition: Condition;
  value: number;
  acquired: string | null;
  notes: string | null;
  /** Repair or replacement planned. */
  planAction: 'Repair' | 'Replace' | null;
  planCost: number;
  planNeededBy: string | null;
  planNote: string | null;
  planStatus: PlanStatus;
  requestId: string | null;
}

/** A stored condition as one of the known ones, whatever its capitals; Good when it is none. */
export const conditionOf = (v: unknown): Condition =>
  CONDITIONS.find(
    (c) =>
      c.toLowerCase() ===
      String(v ?? '')
        .trim()
        .toLowerCase(),
  ) ?? 'Good';

export const needsAttention = (a: Asset) =>
  a.condition === 'Needs repair' || a.condition === 'Damaged' || a.condition === 'Missing';

export function summary(assets: Asset[]) {
  const live = assets.filter((a) => a.condition !== 'Disposed');
  return {
    items: live.length,
    value: Math.round(live.reduce((t, a) => t + a.value * (a.qty || 1), 0) * 100) / 100,
    attention: assets.filter(needsAttention).length,
    planned: assets
      .filter((a) => a.planStatus === 'planned' || a.planStatus === 'requested')
      .reduce((t, a) => t + a.planCost, 0),
  };
}

export type AssetFilter = 'attention' | 'planned' | 'all' | 'disposed';
export const ASSET_FILTERS: Record<AssetFilter, (a: Asset) => boolean> = {
  attention: needsAttention,
  planned: (a) => a.planStatus === 'planned' || a.planStatus === 'requested',
  all: (a) => a.condition !== 'Disposed',
  disposed: (a) => a.condition === 'Disposed',
};

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
/** An item number made on the phone (works offline, never clashes): AST-7KQ4M. */
export function assetNumber(random: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < 5; i++) s += ALPHABET[Math.floor(random() * ALPHABET.length)];
  return `AST-${s}`;
}

const SMALL = new Set([
  'hire',
  'hiring',
  'rent',
  'buy',
  'purchase',
  'for',
  'the',
  'and',
  'with',
  'new',
  'more',
  'extra',
  'system',
]);
/** The words that say what a thing is ("Hire speakers ×2" → speaker), singular. */
const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !SMALL.has(w))
    .map((w) => w.replace(/(ies)$/, 'y').replace(/s$/, ''));
/** What the church already owns that is like what a card is for: usable items first. */
export function ownedLike(title: string, assets: readonly Asset[]): Asset[] {
  const want = words(title);
  if (!want.length) return [];
  return assets
    .filter((a) => a.condition !== 'Disposed' && a.condition !== 'Missing')
    .filter((a) => words(a.name).some((w) => want.includes(w)))
    .sort((a, b) => Number(needsAttention(a)) - Number(needsAttention(b)) || a.name.localeCompare(b.name))
    .slice(0, 4);
}
