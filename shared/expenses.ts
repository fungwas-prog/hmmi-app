/**
 * Expense requests, as in Version 55: anyone with a church role asks for money; the
 * Treasurer recommends (or rejects); an Elder approves (or rejects); the Treasurer marks
 * it paid when the money is handed over. A rejection must say why. Nothing is deleted.
 * 2.0 adds: you cannot review your own request, and the Treasurer who recommended
 * cannot also be the Elder who approves.
 */
import { isElder, isTreasurer, type Role } from './roles.js';

export type RequestStatus = 'submitted' | 'reviewed' | 'approved' | 'paid' | 'rejected';

export const STATUS_LABEL: Record<RequestStatus, string> = {
  submitted: 'Awaiting Treasurer',
  reviewed: 'Awaiting Elder',
  approved: 'Approved · to pay',
  paid: 'Paid',
  rejected: 'Rejected',
};

export interface ExpenseRequest {
  id: string;
  purpose: string;
  amount: number;
  neededBy: string | null;
  department: string | null;
  fund: string | null;
  requestedBy: string;
  requesterName: string;
  /** Church date the request was made. */
  date: string;
  status: RequestStatus;
  treasurerBy: string | null;
  treasurerName: string | null;
  treasurerNote: string | null;
  elderBy: string | null;
  elderName: string | null;
  elderNote: string | null;
  paidBy: string | null;
  paidName: string | null;
  paidDate: string | null;
  paidMethod: string | null;
  paidRef: string | null;
  /** Asked against a plan's budget line (from the Planner). */
  planId?: string | null;
  budgetLineId?: string | null;
  /** The line's approved amount when asked. */
  lineAmount?: number | null;
}

export type Step = 'recommend' | 'reject-treasurer' | 'approve' | 'reject-elder' | 'pay';

/** The steps this person may take on a request now (none for their own request). */
export function stepsFor(r: ExpenseRequest, uid: string, roles: readonly Role[]): Step[] {
  if (r.requestedBy === uid) return [];
  if (r.status === 'submitted' && isTreasurer(roles)) return ['recommend', 'reject-treasurer'];
  if (r.status === 'reviewed' && isElder(roles) && r.treasurerBy !== uid) return ['approve', 'reject-elder'];
  if (r.status === 'approved' && isTreasurer(roles)) return ['pay'];
  return [];
}

/** Who the request is waiting for, in words. */
export function waitingFor(r: ExpenseRequest): string | null {
  if (r.status === 'submitted') return 'the Treasurer';
  if (r.status === 'reviewed') return 'an Elder (not the Treasurer who recommended it)';
  if (r.status === 'approved') return 'the Treasurer to pay it';
  return null;
}

export type Filter = 'open' | 'paid' | 'rejected' | 'all';
export const FILTERS: Record<Filter, (r: ExpenseRequest) => boolean> = {
  open: (r) => r.status === 'submitted' || r.status === 'reviewed' || r.status === 'approved',
  paid: (r) => r.status === 'paid',
  rejected: (r) => r.status === 'rejected',
  all: () => true,
};

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/** A request number made on the phone, so it works offline: REQ-2026-7KQ4M. */
export function requestNumber(date: string, random: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < 5; i++) code += ALPHABET[Math.floor(random() * ALPHABET.length)];
  return `REQ-${date.slice(0, 4)}-${code}`;
}

/** Expense categories from the finance funds. */
export function expenseFunds(funds: { name: string; type: string; active: boolean }[]): string[] {
  return funds.filter((f) => f.active && /expense/i.test(f.type)).map((f) => f.name);
}
