/**
 * The outbox: every change an usher makes, kept on the phone until the
 * database has answered for it.
 *
 * Firestore has its own offline queue, but when a queued write is refused on
 * reconnect it drops the write and quietly rolls the screen back. That is
 * Version 55's worst flaw (finding 1) in a new form. So every write goes
 * through here too, and each one ends in a recorded state: nothing is lost
 * without a trace.
 */

export type OpState =
  /** Saved on the phone; not yet confirmed by the database. */
  | 'pending'
  /** Confirmed by the database. */
  | 'done'
  /** Refused because another usher's later tap on the same record won. Nothing to do. */
  | 'superseded'
  /** Too late for the usher to change; sent to the Conflicts list for an Elder. */
  | 'referred'
  /** Refused for another reason. Shown on the Needs attention list until retried or discarded. */
  | 'attention'
  /** Discarded by the usher from the Needs attention list. */
  | 'discarded';

export interface Op {
  /** Made on the phone; also stored on the record, so the database can tell repeats apart. */
  opId: string;
  /** Document path, e.g. attendance/2026-12-12-sabbath_p-ann. */
  path: string;
  /** Fields to write, as plain JSON. */
  data: Record<string, unknown>;
  /** Merge into an existing record (true) or replace it (false). */
  merge: boolean;
  /** Fields to stamp with the server's time when the write lands. */
  stamp: string[];
  /** Fields to fill with the signed-in account's uid. */
  byFields: string[];
  /** When the usher tapped, in milliseconds. Later taps win. */
  tapAt: number;
  /** Plain-English description for the Needs attention list, e.g. "Check in Ann Phiri". */
  label: string;
  /** Where to send this change if the database refuses it as too late (an Elder reviews it there). */
  referTo?: string;
  /** Remove the record instead of writing it (works offline like any change). */
  delete?: boolean;
  state: OpState;
  createdAt: number;
  finishedAt?: number;
  /** Why it needs attention, in plain English. */
  problem?: string;
  attempts: number;
}

export interface OutboxStore {
  put(op: Op): Promise<void>;
  get(opId: string): Promise<Op | undefined>;
  list(states?: OpState[]): Promise<Op[]>;
  delete(opIds: string[]): Promise<void>;
}

/** In-memory store, for tests and for pages that cannot open IndexedDB. */
export class MemoryOutbox implements OutboxStore {
  private ops = new Map<string, Op>();
  async put(op: Op) {
    this.ops.set(op.opId, structuredClone(op));
  }
  async get(opId: string) {
    const op = this.ops.get(opId);
    return op && structuredClone(op);
  }
  async list(states?: OpState[]) {
    return [...this.ops.values()]
      .filter((o) => !states || states.includes(o.state))
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((o) => structuredClone(o));
  }
  async delete(opIds: string[]) {
    for (const id of opIds) this.ops.delete(id);
  }
}
