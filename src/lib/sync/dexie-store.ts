import Dexie, { type Table } from 'dexie';
import type { Op, OpState, OutboxStore } from './outbox';

/**
 * The outbox on the phone, in IndexedDB. One database per account, named
 * hmmi-outbox-<uid>; sign-out deletes it with the rest of the person's data.
 */
export class DexieOutbox implements OutboxStore {
  private db: Dexie & { ops: Table<Op, string> };

  constructor(uid: string) {
    this.db = new Dexie(`hmmi-outbox-${uid}`) as Dexie & { ops: Table<Op, string> };
    this.db.version(1).stores({ ops: '&opId, state, createdAt' });
  }

  async put(op: Op) {
    await this.db.ops.put(op);
  }
  get(opId: string) {
    return this.db.ops.get(opId);
  }
  async list(states?: OpState[]) {
    const ops = states ? await this.db.ops.where('state').anyOf(states).toArray() : await this.db.ops.toArray();
    return ops.sort((a, b) => a.createdAt - b.createdAt);
  }
  async delete(opIds: string[]) {
    await this.db.ops.bulkDelete(opIds);
  }
}
