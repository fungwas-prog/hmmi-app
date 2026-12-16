/**
 * The sync engine: sends outbox operations to Firestore and records how each ends.
 *
 * Rules every write follows (blueprint, "Four rules for every write"):
 *  - The phone writes first; the screen updates from Firestore's local cache at once.
 *  - Ids are made where the data is born (attendance: serviceId_personId).
 *  - Every write carries opId, device and tapAt; the database keeps the latest tap.
 *  - Nothing is lost silently: a refused write ends as superseded, referred or attention.
 */
import {
  deleteDoc,
  doc,
  getDocFromServer,
  serverTimestamp,
  setDoc,
  Timestamp,
  type Firestore,
  type FirestoreError,
} from 'firebase/firestore';
import type { Op, OpState, OutboxStore } from './outbox';

export interface SubmitInput {
  path: string;
  data: Record<string, unknown>;
  label: string;
  merge?: boolean;
  stamp?: string[];
  byFields?: string[];
  referTo?: string;
  /** Remove the record instead (data is ignored). */
  delete?: boolean;
  /** Defaults to now; tests pass their own to stage races between ushers. */
  tapAt?: number;
}

export interface SyncCounts {
  pending: number;
  attention: number;
}

export interface SyncEngineOptions {
  db: Firestore;
  store: OutboxStore;
  /** The signed-in account. */
  uid: string;
  /** A stable id for this phone or browser. */
  device: string;
  now?: () => number;
  newId?: () => string;
  /** Finished operations are kept this long for the history list, then pruned. */
  keepDoneMs?: number;
}

/** Codes Firestore uses when the database refuses a write (rather than when it cannot be reached). */
const REFUSED = new Set([
  'permission-denied',
  'failed-precondition',
  'invalid-argument',
  'not-found',
  'already-exists',
]);

export class SyncEngine {
  private listeners = new Set<(c: SyncCounts) => void>();
  private inFlight = new Map<string, Promise<OpState>>();
  private readonly now: () => number;
  private readonly newId: () => string;

  constructor(private readonly opts: SyncEngineOptions) {
    this.now = opts.now ?? Date.now;
    this.newId = opts.newId ?? (() => crypto.randomUUID());
  }

  /** Records a change and starts sending it. Returns at once; the screen updates from the local cache. */
  async submit(input: SubmitInput): Promise<Op> {
    const tapAt = input.tapAt ?? this.now();
    const op: Op = {
      opId: this.newId(),
      path: input.path,
      // A plain copy: callers may pass reactive (proxied) objects, which IndexedDB cannot store.
      data: JSON.parse(JSON.stringify(input.data)) as Record<string, unknown>,
      merge: input.merge ?? false,
      stamp: input.stamp ?? [],
      byFields: input.byFields ?? [],
      tapAt,
      label: input.label,
      referTo: input.referTo,
      ...(input.delete ? { delete: true } : {}),
      state: 'pending',
      createdAt: this.now(),
      attempts: 0,
    };
    await this.opts.store.put(op);
    void this.send(op);
    await this.emit();
    return op;
  }

  /** Re-sends everything still pending, e.g. after the app was closed before the database answered. */
  async resume(): Promise<void> {
    for (const op of await this.opts.store.list(['pending'])) void this.send(op);
    await this.prune();
  }

  /** Sends an operation from the Needs attention list again. */
  async retry(opId: string): Promise<OpState | undefined> {
    const op = await this.opts.store.get(opId);
    if (!op || op.state !== 'attention') return op?.state;
    op.state = 'pending';
    op.problem = undefined;
    await this.opts.store.put(op);
    await this.emit();
    return this.send(op);
  }

  /** Removes an operation from the Needs attention list; it stays recorded as discarded. */
  async discard(opId: string): Promise<void> {
    const op = await this.opts.store.get(opId);
    if (!op || op.state !== 'attention') return;
    await this.finish(op, 'discarded');
  }

  /** Resolves when every operation sent so far has an answer. Used by tests and before sign-out. */
  async settled(): Promise<void> {
    while (this.inFlight.size > 0) await Promise.all(this.inFlight.values());
  }

  list(states?: OpState[]) {
    return this.opts.store.list(states);
  }

  onCounts(fn: (c: SyncCounts) => void): () => void {
    this.listeners.add(fn);
    void this.emit();
    return () => this.listeners.delete(fn);
  }

  private send(op: Op): Promise<OpState> {
    const existing = this.inFlight.get(op.opId);
    if (existing) return existing;
    const run = this.write(op).finally(() => this.inFlight.delete(op.opId));
    this.inFlight.set(op.opId, run);
    return run;
  }

  private document(op: Op): Record<string, unknown> {
    const out: Record<string, unknown> = { ...op.data };
    for (const f of op.stamp) out[f] = serverTimestamp();
    for (const f of op.byFields) out[f] = this.opts.uid;
    out.opId = op.opId;
    out.device = this.opts.device;
    out.tapAt = Timestamp.fromMillis(op.tapAt);
    return out;
  }

  private async write(op: Op): Promise<OpState> {
    op.attempts += 1;
    await this.opts.store.put(op);
    try {
      // Resolves only when the database confirms; while offline it waits in Firestore's own queue.
      if (op.delete) await deleteDoc(doc(this.opts.db, op.path));
      else await setDoc(doc(this.opts.db, op.path), this.document(op), { merge: op.merge });
      return this.finish(op, 'done');
    } catch (e) {
      const err = e as FirestoreError;
      if (!REFUSED.has(err.code)) return this.finish(op, 'attention', `Could not send (${err.code}). Tap Retry.`);
      return this.refused(op);
    }
  }

  /** Works out why the database refused an operation, from what the database now holds. */
  private async refused(op: Op): Promise<OpState> {
    try {
      const current = await getDocFromServer(doc(this.opts.db, op.path));
      // A removal of something already gone: done.
      if (op.delete && !current.exists()) return this.finish(op, 'done');
      // A retry of a change that did get through (the reply was lost): nothing more to do.
      if (current.get('opId') === op.opId) return this.finish(op, 'done');
      const theirs = current.get('tapAt') as Timestamp | undefined;
      if (theirs && theirs.toMillis() > op.tapAt) return this.finish(op, 'superseded');
    } catch {
      // Cannot read it (no permission, or offline again): fall through to referral or attention.
    }
    if (op.referTo) {
      try {
        await setDoc(doc(this.opts.db, `${op.referTo}/${op.opId}`), {
          path: op.path,
          data: op.data,
          label: op.label,
          by: this.opts.uid,
          device: this.opts.device,
          tapAt: Timestamp.fromMillis(op.tapAt),
          createdAt: serverTimestamp(),
        });
        return this.finish(op, 'referred');
      } catch {
        // Fall through.
      }
    }
    return this.finish(op, 'attention', 'The database did not accept this change. Check it, then Retry or Discard.');
  }

  private async finish(op: Op, state: OpState, problem?: string): Promise<OpState> {
    op.state = state;
    op.problem = problem;
    op.finishedAt = this.now();
    await this.opts.store.put(op);
    await this.emit();
    return state;
  }

  private async prune() {
    const keep = this.opts.keepDoneMs ?? 7 * 86_400_000;
    const old = (await this.opts.store.list(['done', 'superseded', 'referred', 'discarded'])).filter(
      (o) => (o.finishedAt ?? o.createdAt) < this.now() - keep,
    );
    await this.opts.store.delete(old.map((o) => o.opId));
  }

  private async emit() {
    if (this.listeners.size === 0) return;
    const ops = await this.opts.store.list(['pending', 'attention']);
    const counts = {
      pending: ops.filter((o) => o.state === 'pending').length,
      attention: ops.filter((o) => o.state === 'attention').length,
    };
    for (const fn of this.listeners) fn(counts);
  }
}
