/**
 * Care requests: the team's (by the kinds it handles) and the person's own.
 * Asking and every step go through the outbox, so they work offline.
 */
import { collection, onSnapshot, query, where, type Firestore, type Unsubscribe } from 'firebase/firestore';
import type { SyncEngine } from '../sync/engine';
import { notifyOthers } from '../push';
import { kindsHandled, type CareKind, type CareRequest, type CareStatus } from '../../../shared/care';
import { isCare, isElder, type Role } from '../../../shared/roles';

const s = (v: unknown) => (typeof v === 'string' && v ? v : null);

export function toRequest(id: string, d: Record<string, unknown>): CareRequest {
  const k = d.kind === 'help' || d.kind === 'visit' ? d.kind : 'prayer';
  const st = d.status === 'inprogress' || d.status === 'done' ? d.status : 'open';
  const at = d.createdAt as { toMillis?: () => number } | undefined;
  return {
    id,
    personId: String(d.personId ?? ''),
    name: s(d.name),
    kind: k,
    body: String(d.body ?? ''),
    private: d.private === true,
    by: String(d.by ?? ''),
    createdAt: at?.toMillis?.() ?? Date.now(),
    status: st,
    takenBy: s(d.takenBy),
    takenName: s(d.takenName),
    doneNote: s(d.doneNote),
  };
}

export class CareData {
  team = $state<CareRequest[]>([]);
  mine = $state<CareRequest[]>([]);
  readonly kinds: CareKind[];
  private stops: Unsubscribe[] = [];

  constructor(
    db: Firestore,
    private readonly sync: SyncEngine,
    readonly uid: string,
    roles: readonly Role[],
    private readonly personId: string,
    readonly myName: () => string,
    /** Settles once the person's name is known. */
    private readonly named: Promise<void> = Promise.resolve(),
  ) {
    this.kinds = kindsHandled(roles);
    const col = collection(db, 'careRequests');
    const sorted = (list: CareRequest[]) => list.sort((a, b) => b.createdAt - a.createdAt);
    // Each query matches what the rules let this person read.
    const teamQ = isElder(roles)
      ? col
      : isCare(roles)
        ? query(col, where('private', '==', false))
        : this.kinds.length
          ? query(col, where('private', '==', false), where('kind', '==', 'help'))
          : null;
    if (teamQ)
      this.stops.push(
        onSnapshot(
          teamQ,
          (snap) => (this.team = sorted(snap.docs.map((d) => toRequest(d.id, d.data())))),
          () => {},
        ),
      );
    this.stops.push(
      onSnapshot(
        query(col, where('by', '==', uid)),
        (snap) => (this.mine = sorted(snap.docs.map((d) => toRequest(d.id, d.data())))),
        () => {},
      ),
    );
  }

  async ask(kind: CareKind, body: string, confidential: boolean) {
    // Wait (briefly, in case of no signal) for the name on the member record.
    await Promise.race([this.named, new Promise((ok) => setTimeout(ok, 4000))]);
    const id = crypto.randomUUID();
    await this.sync.submit({
      path: `careRequests/${id}`,
      data: {
        personId: this.personId,
        name: this.myName().slice(0, 120) || null,
        kind,
        body: body.trim().slice(0, 2000),
        private: kind === 'prayer' && confidential,
      },
      byFields: ['by'],
      stamp: ['createdAt'],
      label: `Ask for ${kind}`,
    });
    notifyOthers('care', id);
  }

  async step(r: CareRequest, status: CareStatus, note = '') {
    await Promise.race([this.named, new Promise((ok) => setTimeout(ok, 4000))]);
    const data: Record<string, unknown> = { status };
    if (status === 'inprogress') data.takenName = this.myName().slice(0, 120) || null;
    if (status === 'done') data.doneNote = note.trim().slice(0, 500) || null;
    await this.sync.submit({
      path: `careRequests/${r.id}`,
      data,
      merge: true,
      byFields: status === 'inprogress' ? ['takenBy'] : [],
      stamp: ['updatedAt'],
      label: `Care request: ${status}`,
    });
  }

  close() {
    for (const s of this.stops) s();
    this.stops = [];
  }
}
