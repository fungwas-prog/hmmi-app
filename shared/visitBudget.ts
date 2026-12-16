/**
 * What a care visit needs. Money (transport, a funeral contribution, anything else,
 * line by line) goes to the Treasury as one expense request; things that are not
 * money (a hamper, chairs, a tent) go to the Deacons as a help request.
 */
import { kwacha } from './finance.js';

export type MoneyKind = 'transport' | 'funeral' | 'other';
export const MONEY_KINDS: Record<MoneyKind, string> = {
  transport: 'Transport',
  funeral: 'Funeral contribution',
  other: 'Other',
};

export interface MoneyLine {
  kind: MoneyKind;
  /** What it is for: needed for 'other', optional otherwise. */
  note: string;
  amount: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export const moneyTotal = (lines: readonly MoneyLine[]) => round2(lines.reduce((t, l) => t + l.amount, 0));

/** "Transport", "Other: food hamper", "Funeral contribution (family of the late …)". */
export function lineLabel(l: Pick<MoneyLine, 'kind' | 'note'>): string {
  const note = l.note.trim();
  if (l.kind === 'other') return note || 'Other';
  return note ? `${MONEY_KINDS[l.kind]} (${note})` : MONEY_KINDS[l.kind];
}

/** What is wrong with the lines, or null: each has an amount; 'other' says what it is. */
export function checkLines(lines: readonly MoneyLine[]): string | null {
  if (lines.length > 10) return 'At most 10 lines';
  for (const l of lines) {
    if (!(l.amount > 0)) return 'Enter an amount for each line';
    if (l.kind === 'other' && !l.note.trim()) return 'Say what “Other” is for';
  }
  return null;
}

/** The expense request's purpose: who, why, and each line (at most 200 characters). */
export function visitPurpose(name: string, lines: readonly MoneyLine[]): string {
  const head = `Care visit to ${name}`;
  const parts = lines.map((l) => `${lineLabel(l)} ${kwacha(l.amount)}`);
  const full = `${head}: ${parts.join('; ')}`;
  if (full.length <= 200) return full;
  return `${head}: ${lines.map((l) => lineLabel(l)).join(', ')}`.slice(0, 197) + '…';
}
