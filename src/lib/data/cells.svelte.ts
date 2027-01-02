/**
 * Cell meetings as the screens use them (see shared/cells.ts): the cells this person may see
 * (an Elder: all; otherwise the one they lead or belong to), each cell's meetings for its
 * leaders and the Elders, and the changes, which go through the outbox so they work offline.
 */
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import { cellFields, toCell, toMeeting, type Cell, type CellMeeting } from '../../../shared/cells';
import type { SyncEngine } from '../sync/engine';

export class CellsData {
  cells = $state<Cell[]>([]);
  ready = $state(false);
  /** Each cell's latest meetings (newest first), once asked for. */
  meetings = $state<Record<string, CellMeeting[]>>({});
  private stops: Unsubscribe[] = [];
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- never shown: only what is being followed
  private watching = new Map<string, Unsubscribe>();
  private parts: Record<string, Cell[]> = {};
  /**
   * What was just changed on this phone is shown, and built on, for a few seconds: what the
   * database sends meanwhile may be from before the change (each save writes the whole
   * record, so a save made from an older copy would undo the one before it).
   */
  private static HOLD = 4000;
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- never shown: what is laid over the lists
  private mine = new Map<string, { at: number; cell?: Cell; gone?: boolean; meeting?: CellMeeting }>();
  private got: Record<string, CellMeeting[]> = {};
  private again: ReturnType<typeof setTimeout> | undefined;

  private held(key: string) {
    const x = this.mine.get(key);
    return x && Date.now() - x.at < CellsData.HOLD ? x : undefined;
  }
  private later() {
    clearTimeout(this.again);
    this.again = setTimeout(() => this.show(), CellsData.HOLD + 100);
  }
  /** The lists as they are shown: what the database holds, with this phone's latest changes over it. */
  private show() {
    const all: Record<string, Cell> = {};
    for (const list of Object.values(this.parts)) for (const c of list) all[c.id] = c;
    let holding = false;
    for (const [key, x] of this.mine) {
      if (!this.held(key)) continue;
      holding = true;
      if (x.gone) delete all[key];
      else if (x.cell) all[key] = x.cell;
    }
    this.cells = Object.values(all).sort((a, b) => a.name.localeCompare(b.name));
    const meetings: Record<string, CellMeeting[]> = {};
    for (const [cellId, list] of Object.entries(this.got)) {
      const byDate: Record<string, CellMeeting> = {};
      for (const m of list) byDate[m.date] = m;
      for (const [key, x] of this.mine)
        if (x.meeting && key.startsWith(`${cellId}/`) && this.held(key)) byDate[x.meeting.date] = x.meeting;
      meetings[cellId] = Object.values(byDate).sort((a, b) => b.date.localeCompare(a.date));
    }
    this.meetings = meetings;
    if (holding) this.later();
  }

  constructor(
    private db: Firestore,
    private sync: SyncEngine,
    readonly personId: string,
    readonly elder: boolean,
  ) {
    const take = (key: string) => (snap: { docs: { id: string; data(): Record<string, unknown> }[] }) => {
      this.parts[key] = snap.docs.map((d) => toCell(d.id, d.data()));
      this.show();
      this.ready = true;
    };
    const fail = () => (this.ready = true);
    const col = collection(db, 'cells');
    if (elder) this.stops.push(onSnapshot(col, take('all'), fail));
    else if (personId) {
      this.stops.push(
        onSnapshot(query(col, where('leaderIds', 'array-contains', personId)), take('lead'), fail),
        onSnapshot(query(col, where('memberIds', 'array-contains', personId)), take('mine'), fail),
      );
    } else this.ready = true;
  }

  /** Whether this person keeps the cell (its moderator or assistant, or an Elder). */
  keeps(c: Cell): boolean {
    return this.elder || c.leaders.some((l) => l.id === this.personId);
  }

  /** Starts following a cell's meetings (for those who keep it). */
  watch(c: Cell) {
    if (this.watching.has(c.id) || !this.keeps(c)) return;
    this.watching.set(
      c.id,
      onSnapshot(
        query(collection(this.db, `cells/${c.id}/meetings`), orderBy('date', 'desc'), limit(26)),
        (snap) => {
          this.got[c.id] = snap.docs.map((d) => toMeeting(d.id, d.data()));
          this.show();
        },
        () => {
          this.got[c.id] ??= [];
          this.show();
        },
      ),
    );
  }

  newId(): string {
    return crypto.randomUUID().replaceAll('-', '').slice(0, 16);
  }

  async saveCell(c: Cell) {
    this.mine.set(c.id, { at: Date.now(), cell: c });
    this.show();
    await this.sync.submit({
      path: `cells/${c.id}`,
      data: cellFields(c),
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: `Cell: ${c.name}`,
    });
  }

  async removeCell(c: Cell) {
    this.mine.set(c.id, { at: Date.now(), gone: true });
    this.show();
    await this.sync.submit({ path: `cells/${c.id}`, data: {}, delete: true, label: `Cell removed: ${c.name}` });
  }

  async saveMeeting(c: Cell, m: CellMeeting) {
    this.got[c.id] ??= [];
    this.mine.set(`${c.id}/${m.date}`, { at: Date.now(), meeting: m });
    this.show();
    await this.sync.submit({
      path: `cells/${c.id}/meetings/${m.date}`,
      data: {
        date: m.date,
        host: m.host.trim().slice(0, 120),
        place: m.place.trim().slice(0, 200),
        present: m.present,
        visitors: m.visitors.slice(0, 40),
        prayer: m.prayer.trim().slice(0, 1500),
        note: m.note.trim().slice(0, 800),
        reported: m.reported,
      },
      byFields: ['by'],
      stamp: ['updatedAt'],
      label: `${c.name}: meeting of ${m.date}`,
    });
  }

  close() {
    clearTimeout(this.again);
    for (const s of [...this.stops, ...this.watching.values()]) s();
    this.stops = [];
    this.watching.clear();
  }
}
