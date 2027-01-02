/**
 * Cell meetings as the screens use them (see shared/cells.ts): the cells this person may see
 * (an Elder: all; otherwise the one they lead or belong to), each cell's meetings for its
 * leaders and the Elders, and the changes, which go through the outbox so they work offline.
 */
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  cellFields,
  lessonFields,
  lessonWeek,
  toCell,
  toLesson,
  toMeeting,
  type Cell,
  type CellLesson,
  type CellMeeting,
} from '../../../shared/cells';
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

  // ---- The week's lesson.
  /** The lessons this person may see: this week's for a member; the latest, and those ahead, for those who lead. */
  lessons = $state<CellLesson[]>([]);
  leaderNotes = $state<Record<string, string>>({});
  private lessonsFor = '';
  /** Follows the lessons (called once the cells are known, so it is known who leads one). */
  watchLessons(today: string) {
    const leads = this.elder || this.cells.some((c) => c.leaders.some((l) => l.id === this.personId));
    const key = `${leads}|${lessonWeek(today)}`;
    if (this.lessonsFor === key) return;
    this.lessonsFor = key;
    this.lessonStops.forEach((s) => s());
    this.lessonStops = [];
    const col = collection(this.db, 'cellLessons');
    if (leads) {
      this.lessonStops.push(
        onSnapshot(
          query(col, orderBy('week', 'desc'), limit(12)),
          (snap) => {
            this.lessons = snap.docs.map((d) => toLesson(d.id, d.data()));
            for (const l of this.lessons.slice(0, 4)) this.notesOf(l.week);
          },
          () => {},
        ),
      );
    } else {
      // (A member asks for this week's by name: the weeks ahead are not theirs to read yet.)
      this.lessonStops.push(
        onSnapshot(
          doc(this.db, 'cellLessons', lessonWeek(today)),
          (d) => (this.lessons = d.exists() ? [toLesson(d.id, d.data())] : []),
          () => {},
        ),
      );
    }
  }
  private lessonStops: Unsubscribe[] = [];
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- never shown: which notes are being followed
  private noteStops = new Map<string, Unsubscribe>();
  private notesOf(week: string) {
    if (this.noteStops.has(week)) return;
    this.noteStops.set(
      week,
      onSnapshot(
        doc(this.db, `cellLessons/${week}/leader/notes`),
        (d) => (this.leaderNotes = { ...this.leaderNotes, [week]: String(d.get('notes') ?? '') }),
        () => {},
      ),
    );
  }
  async saveLesson(l: CellLesson, notes: string) {
    this.lessons = [l, ...this.lessons.filter((x) => x.week !== l.week)].sort((a, b) => b.week.localeCompare(a.week));
    this.leaderNotes = { ...this.leaderNotes, [l.week]: notes };
    await this.sync.submit({
      path: `cellLessons/${l.week}`,
      data: lessonFields(l),
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: `Cell lesson: ${l.title}`,
    });
    await this.sync.submit({
      path: `cellLessons/${l.week}/leader/notes`,
      data: { notes: notes.trim().slice(0, 6000) },
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: `Cell lesson: notes for moderators`,
    });
  }
  async removeLesson(l: CellLesson) {
    this.lessons = this.lessons.filter((x) => x.week !== l.week);
    await this.sync.submit({
      path: `cellLessons/${l.week}/leader/notes`,
      data: {},
      delete: true,
      label: 'Cell lesson notes removed',
    });
    await this.sync.submit({
      path: `cellLessons/${l.week}`,
      data: {},
      delete: true,
      label: `Cell lesson removed: ${l.title}`,
    });
  }

  /** Who leads a cell is kept where the database can look it up (for the lessons). */
  async saveLeaders(c: Cell, before: readonly string[]) {
    for (const l of c.leaders)
      await this.sync.submit({
        path: `cellLeaders/${l.id}`,
        data: { cellId: c.id },
        byFields: ['updatedBy'],
        stamp: ['updatedAt'],
        label: `${l.name} leads ${c.name}`,
      });
    for (const id of before) {
      const still =
        c.leaders.some((l) => l.id === id) ||
        this.cells.some((x) => x.id !== c.id && x.leaders.some((l) => l.id === id));
      if (!still)
        await this.sync.submit({
          path: `cellLeaders/${id}`,
          data: {},
          delete: true,
          label: `No longer leads ${c.name}`,
        });
    }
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
    for (const s of [...this.stops, ...this.watching.values(), ...this.lessonStops, ...this.noteStops.values()]) s();
    this.stops = [];
    this.watching.clear();
  }
}
