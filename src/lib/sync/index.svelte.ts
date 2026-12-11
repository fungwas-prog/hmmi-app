/**
 * One sync engine per signed-in session. The header's dot reads its counts.
 */
import { connection } from '../connection.svelte';
import { getDb } from '../firebase';
import { DexieOutbox } from './dexie-store';
import { SyncEngine } from './engine';
import { MemoryOutbox } from './outbox';

let engine: SyncEngine | null = null;
let engineUid: string | null = null;

/** A stable id for this browser or phone, kept until sign-out. */
function deviceId(): string {
  const key = 'hmmi:device';
  let id = localStorage.getItem(key);
  if (!id) {
    id = `web-${crypto.randomUUID().slice(0, 8)}`;
    localStorage.setItem(key, id);
  }
  return id;
}

export async function syncFor(uid: string): Promise<SyncEngine> {
  if (engine && engineUid === uid) return engine;
  const db = await getDb();
  let store;
  try {
    store = new DexieOutbox(uid);
    await store.list(['pending']);
  } catch {
    // Private browsing without IndexedDB: keep changes in memory for this visit.
    store = new MemoryOutbox();
  }
  engine = new SyncEngine({ db, store, uid, device: deviceId() });
  engineUid = uid;
  engine.onCounts(({ pending, attention }) => {
    connection.pending = pending;
    connection.sync = attention > 0 ? 'attention' : pending > 0 ? 'waiting' : 'synced';
  });
  await engine.resume();
  return engine;
}
