/**
 * Requests for church money. Anyone with a church role (or a part in a plan) raises one;
 * it is approved by the church's rules (shared/approvals.ts): small or routine requests go
 * straight to the Treasury, a Treasurer's request needs another Treasurer, anything else
 * the set number of Elders. Declining says why. The Treasury pays an approved request.
 * Nothing is approved or paid before the money is there, and nothing is deleted.
 */
import { mayApprove, maySend, waitingText, type Route } from './approvals.js';
import { isTreasurer, type Role } from './roles.js';

export type RequestStatus = 'submitted' | 'approved' | 'paid' | 'rejected';

export const STATUS_LABEL: Record<RequestStatus, string> = {
  submitted: 'Waiting for approval',
  approved: 'Approved · to pay',
  paid: 'Paid',
  rejected: 'Declined',
};

export interface ExpenseRequest {
  id: string;
  purpose: string;
  amount: number;
  neededBy: string | null;
  /** The department or person it is for (on behalf of). */
  department: string | null;
  fund: string | null;
  /** The kind of expense: one of the routine ones, or Other. */
  category: string;
  requestedBy: string;
  requesterName: string;
  /** Church date the request was made. */
  date: string;
  status: RequestStatus;
  route: Route;
  need: number;
  approverIds: string[];
  approverNames: string[];
  declineName: string | null;
  declineNote: string | null;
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

export type Step = 'approve' | 'decline' | 'send' | 'pay';

/** The steps this person may take on a request now (none on their own request). */
export function stepsFor(r: ExpenseRequest, uid: string, roles: readonly Role[]): Step[] {
  if (r.requestedBy === uid) return [];
  if (mayApprove(r, uid, roles)) return ['approve', 'decline'];
  if (maySend(r, roles)) return ['send', 'decline'];
  if (r.status === 'approved' && isTreasurer(roles)) return ['pay'];
  return [];
}

/** Who the request is waiting for, in words. */
export function waitingFor(r: ExpenseRequest): string | null {
  if (r.status === 'submitted') return waitingText(r);
  if (r.status === 'approved') return 'Waiting for the Treasury to pay it.';
  return null;
}

export type Filter = 'open' | 'paid' | 'rejected' | 'all';
export const FILTERS: Record<Filter, (r: ExpenseRequest) => boolean> = {
  open: (r) => r.status === 'submitted' || r.status === 'approved',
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
