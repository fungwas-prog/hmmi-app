/* eslint-disable svelte/prefer-svelte-reactivity -- maps here are built fresh and replaced whole, never changed in place, or are not shown on screen. */
// The Planner's data: the plans this person may see, each plan's cards (its tasks), and the
// people on the roll (names and phones). Changes go through the outbox, so they are kept
// with no signal and sent when it returns. See shared/cards.ts.
import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  query,
  where,
  type Firestore,
  type Query,
  type Unsubscribe,
} from 'firebase/firestore';
import type { SyncEngine } from '../sync/engine';
import {
  Tree,
  cardFrom,
  doorJobs,
  editIdsFor,
  freshCopy,
  hasPeople,
  isCardType,
  normName,
  placeCard,
  qtyFromTitle,
  taskFields,
  type Card,
  type CardTeam,
  type CardType,
} from '../../../shared/cards';
import { rightsFor, seesPart, type PlanDoc, type PlanTask, type TeamMember } from '../../../shared/planner';
import { isElder, isTreasurer, type Role } from '../../../shared/roles';
import { churchDate, churchTime } from '../../../shared/attendance';
import { conditionOf, type Asset } from '../../../shared/assets';
import { refreshProject } from '../projects';
import { refreshTreasury, routing } from '../treasury';
import { notifyOthers } from '../push';
import { requestNumber } from '../../../shared/expenses';
import { totalsFrom, type Totals } from '../../../shared/projects';
import { syncPlanActivity } from '../planActivity';
import { planActivityId } from '../../../shared/activities';

const s = (v: unknown) => (typeof v === 'string' && v ? v : null);
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

function toPlan(id: string, d: Record<string, unknown>): PlanDoc {
  const show = (d.show ?? {}) as Record<string, string>;
  const vis = (v: string | undefined, dflt: 'everyone' | 'team') => (v === 'everyone' || v === 'team' ? v : dflt);
  return {
    id,
    kind: d.kind === 'project' ? 'project' : 'event',
    fund: s(d.fund),
    title: String(d.title ?? ''),
    date: String(d.date ?? ''),
    startTime: s(d.startTime),
    endTime: s(d.endTime),
    location: s(d.location),
    description: s(d.description),
    team: s(d.team),
    status: String(d.status ?? 'planning'),
    open: d.open === true,
    show: {
      programme: vis(show.programme, 'everyone'),
      tasks: vis(show.tasks, 'team'),
      budget: vis(show.budget, 'team'),
    },
    members: (d.members as Record<string, TeamMember> | undefined) ?? {},
  };
}

export interface Access {
  /** Sees the cards at all. */
  see: boolean;
  /** Adds, changes and removes cards. */
  edit: boolean;
  /** Sees costs and payments. */
  money: boolean;
  /** Runs the program on the night (ticks and notes on program items). */
  program: boolean;
  /** Changes the event or project itself, and its team. */
  details: boolean;
  team: boolean;
  lead: boolean;
  /** On the plan with no role there: access is card by card (see permFor in shared/cards.ts). */
  limited: boolean;
}

export class CardsData {
  plans = $state<PlanDoc[]>([]);
  ready = $state(false);
  /** Cards of each plan, as stored (tasks) and as cards. */
  tasks = $state<Record<string, (PlanTask & Record<string, unknown>)[]>>({});
  loaded = $state<Record<string, boolean>>({});
  /** Asked of the Treasury and paid, card by card, for each plan whose money one may see. */
  money = $state<Record<string, Totals>>({});
  roll = $state<Map<string, { name: string; phone: string | null }>>(new Map());
  /** What the church owns (the Deacons' list), for those who may see it: asked for when a card needs it. */
  assets = $state<Asset[]>([]);
  private askedAssets = false;
  wantAssets() {
    if (this.askedAssets) return;
    this.askedAssets = true;
    getDocs(collection(this.db, 'assets'))
      .then((snap) => {
        this.assets = snap.docs.map(
          (d) =>
            ({
              id: d.id,
              name: String(d.get('name') ?? ''),
              qty: Number(d.get('qty')) || 1,
              condition: conditionOf(d.get('condition')),
              location: (d.get('location') as string) || null,
            }) as Asset,
        );
      })
      .catch(() => {});
  }
  /** Who serves in each department (Roles), to offer first for a card that is that department's. */
  depts = $state<{ name: string; ids: string[] }[]>([]);
  private loadDepts() {
    Promise.all([getDocs(collection(this.db, 'departments')), getDocs(collection(this.db, 'roster'))])
      .then(([d, r]) => {
        const today = churchDate(Date.now());
        this.depts = d.docs
          .map((x) => ({
            name: String(x.get('name') ?? ''),
            ids: [
              ...new Set(
                r.docs
                  .filter(
                    (e) =>
                      e.get('deptId') === x.id &&
                      e.get('active') !== false &&
                      !(e.get('end') && e.get('end') < today) &&
                      !/^ex/i.test(String(e.get('role') ?? '')),
                  )
                  .map((e) => String(e.get('personId'))),
              ),
            ],
          }))
          .filter((x) => x.name && x.ids.length);
      })
      .catch(() => {});
  }
  /** The department a card belongs to, by its name or that of a card it sits in ("Ushers", "Choir practice"). */
  deptFor(tree: Tree, c: Card): { name: string; ids: string[] } | null {
    const titles = [c, ...tree.path(c.id).reverse()].map((x) => x.title.toLowerCase());
    for (const t of titles)
      for (const d of this.depts) {
        const key = d.name.toLowerCase().replace(/s$/, '');
        if (key.length >= 4 && t.includes(key)) return d;
      }
    return null;
  }
  /** Who has said they will be away, and when (by person). */
  away = $state<Record<string, { from: string; to: string }[]>>({});
  /** Looking at the planner as someone else sees it (for whoever manages it). */
  as = $state<{ id: string; name: string } | null>(null);
  /** The person whose access applies: oneself, or whoever is being viewed as. */
  get me() {
    return this.as?.id ?? this.personId;
  }
  private byQuery: Record<string, PlanDoc[]> = {};
  private stops: Unsubscribe[] = [];
  private planStops = new Map<string, Unsubscribe>();
  private moneyStops = new Map<string, Unsubscribe>();
  private recent = new Map<string, { change: Record<string, unknown>; at: number; waiting: number }>();
  private settle = new Map<string, ReturnType<typeof setTimeout>>();
  /** Cards added here that the church's copy has not shown yet (dropped after a while if it never does). */
  private fresh = new Map<string, { task: PlanTask & Record<string, unknown>; at: number }>();
  /** When a card of each plan was last changed here. */
  private patched = new Map<string, number>();
  readonly elder: boolean;

  constructor(
    private db: Firestore,
    private sync: SyncEngine,
    readonly uid: string,
    readonly roles: Role[],
    readonly personId: string,
    readonly myName: string,
    /** Only the cards, without the money (Home's reminders). */
    private light = false,
  ) {
    this.elder = isElder(roles);
    const col = collection(db, 'plans');
    const qs: Record<string, Query> = this.elder
      ? { all: col }
      : {
          mine: query(col, where('memberIds', 'array-contains', personId)),
          open: query(col, where('open', '==', true)),
          ...(isTreasurer(roles) ? { projects: query(col, where('kind', '==', 'project')) } : {}),
        };
    for (const [k, q] of Object.entries(qs))
      this.stops.push(
        onSnapshot(
          q,
          (snap) => {
            this.byQuery[k] = snap.docs.map((d) => toPlan(d.id, d.data()));
            this.plans = [
              ...new Map(
                Object.values(this.byQuery)
                  .flat()
                  .map((p) => [p.id, p]),
              ).values(),
            ];
            this.ready = true;
            this.follow();
          },
          () => (this.ready = true),
        ),
      );
    if (!light) this.loadDepts();
    if (!light)
      this.stops.push(
        onSnapshot(
          collection(db, 'away'),
          (snap) =>
            (this.away = Object.fromEntries(
              snap.docs.map((d) => [
                d.id,
                [
                  { from: String(d.get('from') ?? ''), to: String(d.get('to') ?? '') },
                  // Other times away, each written "first day/last day".
                  ...(Array.isArray(d.get('also')) ? (d.get('also') as unknown[]) : [])
                    .map((x) => /^(\d{4}-\d\d-\d\d)\/(\d{4}-\d\d-\d\d)$/.exec(String(x)))
                    .filter((m): m is RegExpExecArray => !!m)
                    .map((m) => ({ from: m[1]!, to: m[2]! })),
                ],
              ]),
            )),
          () => {},
        ),
      );
    this.stops.push(
      onSnapshot(
        collection(db, 'people'),
        (snap) =>
          (this.roll = new Map(
            snap.docs
              .filter((d) => !d.get('mergedInto'))
              .map((d) => [d.id, { name: String(d.get('name') ?? ''), phone: s(d.get('phone')) }]),
          )),
        () => {},
      ),
    );
  }

  /** The cards of each plan this person may see, kept live. */
  private follow() {
    const want = new Set(this.plans.filter((p) => this.access(p).see).map((p) => p.id));
    for (const [id, stop] of this.planStops)
      if (!want.has(id)) {
        stop();
        this.planStops.delete(id);
      }
    for (const p of this.plans)
      if (!this.light && want.has(p.id) && this.access(p).money && !this.moneyStops.has(p.id)) {
        this.moneyStops.set(
          p.id,
          onSnapshot(
            doc(this.db, `plans/${p.id}/money/totals`),
            (d) => (this.money = { ...this.money, [p.id]: totalsFrom(d.data()) }),
            () => {},
          ),
        );
        // Brought up to date when the planner is opened (a payment made elsewhere).
        void refreshProject(p.id);
      }
    for (const id of want)
      if (!this.planStops.has(id))
        this.planStops.set(
          id,
          onSnapshot(
            collection(this.db, `plans/${id}/tasks`),
            (snap) => {
              const rows = snap.docs.map((d) => ({ id: d.id, x: d.data() }));
              const show = () => {
                let held = false;
                // A card just added here and not yet in what arrived stays on screen.
                const have = new Set(rows.map((r) => r.id));
                const waiting: (PlanTask & Record<string, unknown>)[] = [];
                for (const [key, f] of this.fresh) {
                  if (!key.startsWith(`${id}/`)) continue;
                  if (have.has(f.task.id) || Date.now() - f.at > 20000) this.fresh.delete(key);
                  else waiting.push(f.task);
                }
                this.tasks = {
                  ...this.tasks,
                  [id]: rows
                    .map(({ id: taskId, x }) => {
                      const mine = this.stillRecent(`${id}/${taskId}`);
                      if (Object.keys(mine).length) held = true;
                      return {
                        ...x,
                        id: taskId,
                        title: String(x.title ?? ''),
                        due: s(x.due),
                        done: x.done === true,
                        whoIds: list(x.whoIds),
                        whoOthers: list(x.whoOthers).concat(!x.whoOthers && s(x.who) ? [String(x.who)] : []),
                        parentId: s(x.parentId),
                        order: Number(x.order ?? 0),
                        budget: typeof x.budget === 'number' ? x.budget : null,
                        spent: typeof x.spent === 'number' ? x.spent : null,
                        time: s(x.time),
                        notes: s(x.notes),
                        doneTime: s(x.doneTime),
                        role: x.role === 'programme' ? 'programme' : null,
                        ...mine,
                      } as PlanTask & Record<string, unknown>;
                    })
                    .concat(waiting),
                };
                this.loaded = { ...this.loaded, [id]: true };
                return held;
              };
              // My own change of a moment ago is shown over what arrives (its echo may be an
              // older one). Once that moment has passed, what the church holds is shown: so a
              // change someone else made just after mine is not hidden until the next one.
              const got = Date.now();
              const again = (first = false) => {
                clearTimeout(this.settle.get(id));
                // (Nothing has arrived since my last change here: it stays as I left it.)
                if (!first && (this.patched.get(id) ?? 0) > got)
                  return void this.settle.set(id, setTimeout(again, 4200));
                if (show()) this.settle.set(id, setTimeout(again, 4200));
              };
              again(true);
            },
            () => (this.loaded = { ...this.loaded, [id]: true }),
          ),
        );
  }

  access(p: PlanDoc): Access {
    // Viewing as someone else: as a member of the church with their place on this plan.
    const elder = this.elder && !this.as;
    const r = rightsFor(p, this.me, elder);
    const treasury = !this.as && p.kind === 'project' && isTreasurer(this.roles);
    const limited = !elder && !treasury && this.me in p.members && (p.members[this.me]?.rights ?? []).length === 0;
    return {
      see: seesPart(p, 'tasks', this.me, elder) || treasury,
      edit: r.has('tasks') || r.has('lead'),
      money: seesPart(p, 'budget', this.me, elder) || treasury,
      program: r.has('programme') || r.has('tasks') || r.has('lead'),
      details: r.has('details') || r.has('lead'),
      team: r.has('team') || r.has('lead'),
      lead: r.has('lead'),
      limited,
    };
  }
  /** The plan's cards as this person is shown them. */
  treeFor(p: PlanDoc): Tree {
    const t = this.tree(p);
    return this.access(p).limited ? t.gated(this.me) : t;
  }
  nameOf = (id: string) => this.roll.get(id)?.name ?? '';
  phoneOf = (id: string | null) => (id ? (this.roll.get(id)?.phone ?? null) : null);
  /** The roll by name, for names that belong to one person only. */
  private rollNames: { roll: unknown; map: Map<string, string> } | null = null;
  private rollByName(): Map<string, string> {
    if (this.rollNames?.roll === this.roll) return this.rollNames.map;
    const seen = new Map<string, string | null>();
    for (const [id, p] of this.roll) {
      const k = normName(p.name);
      if (k) seen.set(k, seen.has(k) ? null : id);
    }
    const map = new Map([...seen].filter((e): e is [string, string] => !!e[1]));
    this.rollNames = { roll: this.roll, map };
    return map;
  }
  /** Someone's phone: by who they are on the roll, else by their name there. */
  phoneFor = (name: string, personId: string | null) =>
    this.phoneOf(personId) ??
    this.phoneOf([...this.roll.entries()].find(([, p]) => normName(p.name) === normName(name))?.[0] ?? null);

  /** A plan's cards as a tree (the programme branch's items are program items). */
  tree(p: PlanDoc): Tree {
    const raw = this.tasks[p.id] ?? [];
    const byId = new Map(raw.map((t) => [t.id, t]));
    const inProg = (t: PlanTask) => {
      let x: PlanTask | undefined = t.parentId ? byId.get(t.parentId) : undefined;
      while (x) {
        if (x.role === 'programme') return true;
        x = x.parentId ? byId.get(x.parentId) : undefined;
      }
      return false;
    };
    const m = this.money[p.id];
    // A person card whose name is someone on the roll is that person (their phone, their own card).
    const byName = this.rollByName();
    const linked = (c: Card): Card => {
      if (hasPeople(c.type) || c.d.personId) return c;
      const hit = byName.get(normName(c.title));
      return hit ? { ...c, d: { ...c.d, personId: hit } } : c;
    };
    return new Tree(
      raw.map((t) => linked(cardFrom(t, inProg(t), this.nameOf))),
      this.access(p).money,
      m ? { requested: m.requested, paidLine: m.paidLine } : undefined,
      p.kind === 'event' ? { start: p.startTime, end: p.endTime } : undefined,
    );
  }

  /** Saves what changed on a card. */
  async save(p: PlanDoc, before: Card, after: Card, label?: string, extra: Record<string, unknown> = {}) {
    const a = taskFields(before);
    const b = taskFields(after);
    const change: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(b)) if (JSON.stringify(v) !== JSON.stringify(a[k])) change[k] = v;
    // A detail taken off the card: the write merges into what is stored, so say it is gone
    // (left out, it would stay and come back).
    if ('d' in change) {
      const gone = Object.keys(a.d as object).filter((k) => !(k in (b.d as object)));
      if (gone.length) change.d = { ...(b.d as object), ...Object.fromEntries(gone.map((k) => [k, null])) };
    }
    if (after.notes !== before.notes) change.notes = after.notes?.slice(0, 500) || null;
    if (after.paid !== before.paid) change.spent = after.paid > 0 ? after.paid : null;
    if (after.done !== before.done) {
      change.done = after.done;
      change.doneTime = after.done ? churchTime(Date.now()) : null;
      change.doneAt = after.done ? churchDate(Date.now()) : null;
    }
    if (after.parentId !== before.parentId) change.parentId = after.parentId;
    if (after.order !== before.order) change.order = after.order;
    // A new cost on an item the Elders had approved goes back to waiting.
    if ('budget' in change && before.status === 'approved') {
      change.status = 'proposed';
      change.decidedBy = null;
    }
    Object.assign(change, extra);
    if (!Object.keys(change).length) return;
    this.patchLocal(p.id, after.id, change);
    await this.put({
      path: `plans/${p.id}/tasks/${after.id}`,
      data: change,
      merge: true,
      label: label ?? `${p.title}: ${after.title}`,
    });
    // The first person on a card leads its team unless a lead was chosen, and without a team is
    // the one who may change the card and those in it: kept in step when that person changes.
    if (!after.team?.leadId && before.people[0]?.personId !== after.people[0]?.personId)
      await this.syncEditors(p, after.id);
  }

  /**
   * Sets (or removes) the team on a card. The cards under it follow it, so each is told who
   * may change it; and everyone on the team is put on the plan, so that they can open it.
   */
  async saveTeam(p: PlanDoc, id: string, team: CardTeam | null) {
    const data = team
      ? {
          leadId: team.leadId,
          members: team.members.map((m) => ({ ...m, name: (this.nameOf(m.personId) || m.name).slice(0, 120) })),
        }
      : null;
    this.patchLocal(p.id, id, { team: data });
    await this.put({
      path: `plans/${p.id}/tasks/${id}`,
      data: { team: data },
      merge: true,
      label: `${p.title}: team`,
    });
    await this.syncEditors(p, id);
    if (!team) return;
    const tree = this.tree(p);
    const lead = tree.byId.get(id) ? editIdsFor(tree, id)[0] : null;
    const people = [...new Set([...(lead ? [lead] : []), ...team.members.map((m) => m.personId)])];
    await this.letSee(p, people, 'Card team');
  }
  /** Puts people on the event with no role of their own there: they see and keep only their own cards. */
  async letSee(p: PlanDoc, people: string[], role = 'Helper') {
    const missing = people.filter((pid) => !(pid in p.members));
    if (!missing.length) return;
    const members = {
      ...p.members,
      ...Object.fromEntries(missing.map((pid) => [pid, { name: this.nameOf(pid).slice(0, 120), role, rights: [] }])),
    };
    await this.put({
      path: `plans/${p.id}`,
      data: { members, memberIds: Object.keys(members) },
      merge: true,
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: `Team: ${p.title}`,
    });
  }
  /**
   * Puts right who may change each card of a plan (for cards made before a rule about it
   * changed). Run for someone who keeps the plan, once each time they open the Planner.
   */
  private healed = new Set<string>();
  async healEditors(p: PlanDoc) {
    if (this.healed.has(p.id)) return;
    this.healed.add(p.id);
    for (const k of this.tree(p).kidsRaw('')) await this.syncEditors(p, k);
  }
  /** Tells a card and the cards that follow its team who may change them. */
  private async syncEditors(p: PlanDoc, id: string) {
    const tree = this.tree(p);
    for (const k of [id, ...tree.walkRaw(id)]) {
      const c = tree.byId.get(k);
      if (!c) continue;
      const want = editIdsFor(tree, k);
      if (JSON.stringify(want) === JSON.stringify(c.editIds)) continue;
      this.patchLocal(p.id, k, { editIds: want });
      await this.put({
        path: `plans/${p.id}/tasks/${k}`,
        data: { editIds: want },
        merge: true,
        label: `${p.title}: who may change ${c.title}`,
      });
    }
  }
  /**
   * Sends a change. One to a card shown here already (patchLocal) stays on screen until it has
   * been handed over, however long the phone takes, and for a moment after.
   */
  private async put(input: Parameters<SyncEngine['submit']>[0]) {
    try {
      return await this.sync.submit(input);
    } finally {
      const m = /^plans\/([^/]+)\/tasks\/([^/]+)$/.exec(input.path);
      const r = m ? this.recent.get(`${m[1]}/${m[2]}`) : undefined;
      if (r && r.waiting > 0) {
        r.waiting--;
        r.at = Date.now();
      }
    }
  }
  private stillRecent(key: string): Record<string, unknown> {
    const r = this.recent.get(key);
    if (!r) return {};
    if (r.waiting > 0) return r.change;
    if (Date.now() - r.at > 4000) {
      this.recent.delete(key);
      return {};
    }
    return r.change;
  }
  /** Shown at once, before the server has it. */
  private patchLocal(planId: string, id: string, change: Record<string, unknown>) {
    // Kept for a few seconds, so that the server's echo of an earlier change does not undo it on screen.
    const key = `${planId}/${id}`;
    this.patched.set(planId, Date.now());
    const was = this.recent.get(key);
    this.recent.set(key, {
      change: { ...(was?.change ?? {}), ...change },
      at: Date.now(),
      waiting: (was?.waiting ?? 0) + 1,
    });
    const cur = this.tasks[planId];
    if (!cur) return;
    this.tasks = {
      ...this.tasks,
      [planId]: cur.map((t) => (t.id === id ? ({ ...t, ...change } as PlanTask & Record<string, unknown>) : t)),
    };
  }

  async add(
    p: PlanDoc,
    parentId: string | null,
    title: string,
    type: CardType,
    extra: Partial<Card> = {},
    /** The card it comes straight after, among those of its parent (left out: at the end). */
    afterId?: string,
  ) {
    const tree = this.tree(p);
    const sibs = tree.kids(parentId ?? '');
    let order = sibs.length ? (tree.byId.get(sibs[sibs.length - 1]!)!.order || 0) + 10 : 10;
    const at = afterId ? sibs.indexOf(afterId) : -1;
    if (at >= 0 && at < sibs.length - 1) {
      // Between it and the one that follows.
      const a = tree.byId.get(sibs[at]!)!.order || 0;
      const b = tree.byId.get(sibs[at + 1]!)!.order || 0;
      order = b > a ? (a + b) / 2 : a + 0.5;
    }
    const id = crypto.randomUUID().replaceAll('-', '').slice(0, 16);
    const c: Card = {
      id,
      parentId,
      order,
      title,
      type,
      d: {},
      people: [],
      done: false,
      started: false,
      notes: null,
      paid: 0,
      due: null,
      time: null,
      doneTime: null,
      transport: false,
      role: null,
      requestId: null,
      budget: null,
      status: null,
      team: null,
      editIds: parentId ? editIdsFor(tree, parentId) : [],
      ...extra,
    };
    order = c.order;
    // “Bulbs ×10”: ten of them (shown on the card, to change if it is not so).
    const count = type === 'purchase' && !c.d.qty ? qtyFromTitle(title) : null;
    if (count) c.d = { ...c.d, qty: count };
    const data = {
      ...taskFields(c),
      done: c.done,
      parentId,
      order,
      notes: null,
      status: 'proposed',
      ...(c.editIds.length ? { editIds: c.editIds } : {}),
    };
    const fresh = { ...data, id } as unknown as PlanTask & Record<string, unknown>;
    this.tasks = { ...this.tasks, [p.id]: [...(this.tasks[p.id] ?? []), fresh] };
    // Kept on screen until the church's copy has it (what arrives meanwhile does not know of it yet).
    this.patched.set(p.id, Date.now());
    this.fresh.set(`${p.id}/${id}`, { task: fresh, at: Date.now() });
    this.loaded = { ...this.loaded, [p.id]: true };
    await this.put({ path: `plans/${p.id}/tasks/${id}`, data, label: `${p.title}: ${title}` });
    return id;
  }

  /** Moves a card (with everything inside it) to a place among the cards of a parent. */
  async move(p: PlanDoc, id: string, parentId: string | null, at: number) {
    const tree = this.tree(p);
    const c = tree.byId.get(id);
    const changes = placeCard(tree, id, parentId, at).map((x) => {
      const change: Record<string, unknown> = { order: x.order };
      if (x.id === id && x.parentId !== c!.parentId) {
        change.parentId = x.parentId;
        // A card from before cards had types took its type from where it was: it keeps it.
        const raw = this.tasks[p.id]?.find((t) => t.id === id);
        if (!isCardType(raw?.type)) Object.assign(change, { type: c!.type, d: c!.d });
      }
      return { id: x.id, change };
    });
    // All shown at once, then sent.
    for (const x of changes) this.patchLocal(p.id, x.id, x.change);
    for (const x of changes)
      await this.put({
        path: `plans/${p.id}/tasks/${x.id}`,
        data: x.change,
        merge: true,
        label: `${p.title}: move ${c!.title}`,
      });
    // In another item, that item's team may change it (and the old one's may not).
    if (changes.some((x) => 'parentId' in x.change)) await this.syncEditors(p, id);
  }

  /** Removes a card and every card under it. */
  async remove(p: PlanDoc, id: string) {
    const tree = this.tree(p);
    const ids = [id, ...tree.walkRaw(id)];
    this.tasks = { ...this.tasks, [p.id]: (this.tasks[p.id] ?? []).filter((t) => !ids.includes(t.id)) };
    this.patched.set(p.id, Date.now());
    for (const x of ids) this.fresh.delete(`${p.id}/${x}`);
    for (const x of ids)
      await this.put({
        path: `plans/${p.id}/tasks/${x}`,
        data: {},
        delete: true,
        label: `Remove from ${p.title}`,
      });
  }

  /** The event or project itself. */
  async savePlan(p: PlanDoc, change: Partial<PlanDoc>) {
    if ('date' in change && !change.date) (change as Record<string, unknown>).date = null;
    await this.put({
      path: `plans/${p.id}`,
      data: change,
      merge: true,
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: `Plan: ${change.title ?? p.title}`,
    });
    const next = { ...p, ...change };
    // A cancelled event leaves Home and Check-In; put back on, it returns.
    if (next.kind === 'event' && next.status === 'cancelled') {
      if (this.elder)
        await this.put({
          path: `activities/${planActivityId(p.id)}`,
          data: {},
          delete: true,
          label: `Cancelled: ${p.title}`,
        });
    } else if (next.kind === 'event') {
      // (Its Check-In entry is written afresh: who has which job is told again.)
      delete this.toldJobs[p.id];
      await syncPlanActivity(this.sync, {
        id: p.id,
        kind: next.kind,
        title: next.title,
        date: next.date,
        startTime: next.startTime,
        endTime: next.endTime,
      });
    }
  }

  /** A new event or project, led by the person who starts it (or the lead chosen). */
  async startPlan(f: {
    kind: 'event' | 'project';
    title: string;
    date: string;
    location: string;
    leadId: string | null;
  }) {
    const id = crypto.randomUUID().slice(0, 12);
    const leadId = f.leadId ?? this.personId;
    await this.put({
      path: `plans/${id}`,
      data: {
        kind: f.kind,
        fund: f.kind === 'project' ? 'Building Fund' : null,
        title: f.title.trim().slice(0, 120),
        date: f.date || null,
        startTime: null,
        endTime: null,
        location: f.location.trim() || null,
        description: null,
        team: null,
        status: 'planning',
        open: false,
        show: { programme: 'everyone', tasks: 'team', budget: 'team' },
        members: leadId
          ? { [leadId]: { name: this.nameOf(leadId).slice(0, 120), role: 'Project lead', rights: ['lead'] } }
          : {},
        memberIds: leadId ? [leadId] : [],
      },
      byFields: ['createdBy', 'updatedBy'],
      stamp: ['createdAt', 'updatedAt'],
      label: `Plan: ${f.title.trim()}`,
    });
    if (f.kind === 'event' && f.date)
      await syncPlanActivity(this.sync, {
        id,
        kind: 'event',
        title: f.title,
        date: f.date,
        startTime: null,
        endTime: null,
      });
    return id;
  }

  /**
   * Tells Check-In who has which job at an event (job names only), from two weeks before it:
   * kept on the event's Check-In entry by whoever keeps the event, whenever it has changed.
   */
  private toldJobs: Record<string, string> = {};
  async tellDoor(p: PlanDoc) {
    if (p.kind !== 'event' || !p.date || !this.access(p).details || this.as) return;
    const today = churchDate(Date.now());
    const day = (d: string, n: number) =>
      new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
    // From two weeks before (jobs are given out days ahead, by someone with the Planner open) to the day after.
    if (p.date < day(today, -1) || p.date > day(today, 14)) return;
    const jobs = doorJobs(this.tree(p));
    const now = JSON.stringify(jobs);
    if (this.toldJobs[p.id] === now) return;
    this.toldJobs[p.id] = now;
    await syncPlanActivity(this.sync, {
      id: p.id,
      kind: 'event',
      title: p.title,
      date: p.date,
      startTime: p.startTime,
      endTime: p.endTime,
      jobs,
    });
  }

  /** Takes a place on a card that asks for more people: only adds this person to it. */
  async take(p: PlanDoc, c: Card) {
    if (!this.personId || c.people.some((x) => x.personId === this.personId)) return;
    const after: Card = {
      ...c,
      people: [
        ...c.people,
        {
          id: `r-${this.personId}`,
          personId: this.personId,
          name: this.nameOf(this.personId) || this.myName,
          confirmed: 'Yes',
          needsT: false,
          tAmt: null,
        },
      ],
    };
    const f = taskFields(after);
    const change = { people: f.people, whoIds: f.whoIds, confirmed: f.confirmed };
    this.patchLocal(p.id, c.id, change);
    await this.put({
      path: `plans/${p.id}/tasks/${c.id}`,
      data: change,
      merge: true,
      label: `${p.title}: a place on ${c.title}`,
    });
  }

  /** Whether this person has said they are away on that day. */
  awayOn = (personId: string | null, date: string | null) =>
    !!personId && !!date && (this.away[personId] ?? []).some((a) => a.from <= date && date <= a.to);
  /** Says when I am away: every time still to come (none: I am not away). */
  async setAway(times: { from: string; to: string }[]) {
    if (!this.personId) return;
    const path = `away/${this.personId}`;
    const list = times
      .filter((t) => t.from && t.to && t.from <= t.to)
      .sort((a, b) => a.from.localeCompare(b.from))
      .slice(0, 6);
    if (!list.length) {
      const { [this.personId]: _gone, ...rest } = this.away;
      this.away = rest;
      return void (await this.put({ path, data: {}, delete: true, label: 'Away dates removed' }));
    }
    this.away = { ...this.away, [this.personId]: list };
    await this.put({
      path,
      data: {
        name: (this.nameOf(this.personId) || this.myName).slice(0, 120),
        from: list[0]!.from,
        to: list[0]!.to,
        also: list.slice(1).map((t) => `${t.from}/${t.to}`),
      },
      byFields: ['updatedBy'],
      stamp: ['updatedAt'],
      label: 'Away dates',
    });
  }

  /** Gives back a place taken on a card that asks for people: only takes this person off it. */
  async leave(p: PlanDoc, c: Card) {
    if (!c.people.some((x) => x.personId === this.personId)) return;
    const after: Card = { ...c, people: c.people.filter((x) => x.personId !== this.personId) };
    const f = taskFields(after);
    const change = { people: f.people, whoIds: f.whoIds, confirmed: f.confirmed };
    this.patchLocal(p.id, c.id, change);
    await this.put({
      path: `plans/${p.id}/tasks/${c.id}`,
      data: change,
      merge: true,
      label: `${p.title}: gave back a place on ${c.title}`,
    });
  }

  /**
   * The same event or project again, for a new date: its cards with nothing done, said or paid,
   * their dates moved by as many days, and what was learned last time kept. Returns its id.
   */
  async copyPlan(p: PlanDoc, tree: Tree, f: { title: string; date: string }) {
    const id = crypto.randomUUID().slice(0, 12);
    const day = (d: string) => Date.parse(`${d}T12:00:00Z`);
    const days = p.date && f.date ? Math.round((day(f.date) - day(p.date)) / 86400000) : 0;
    const title = f.title.trim().slice(0, 120);
    await this.put({
      path: `plans/${id}`,
      data: {
        kind: p.kind,
        fund: p.fund ?? null,
        title,
        date: f.date || null,
        startTime: p.startTime,
        endTime: p.endTime,
        location: p.location,
        description: p.description,
        team: p.team ?? null,
        status: 'planning',
        open: false,
        show: p.show,
        members: p.members,
        memberIds: Object.keys(p.members),
      },
      byFields: ['createdBy', 'updatedBy'],
      stamp: ['createdAt', 'updatedAt'],
      label: `Plan: ${title}`,
    });
    const ids = Object.fromEntries(tree.cards.map((c) => [c.id, crypto.randomUUID().replaceAll('-', '').slice(0, 16)]));
    for (const old of tree.cards) {
      const c = freshCopy(old, days);
      await this.put({
        path: `plans/${id}/tasks/${ids[old.id]}`,
        data: {
          ...taskFields(c),
          done: c.done,
          parentId: c.parentId ? (ids[c.parentId] ?? null) : null,
          order: c.order,
          notes: c.notes,
          status: 'proposed',
          ...(c.role ? { role: c.role } : {}),
          ...(c.transport ? { transport: true } : {}),
          ...(c.team ? { team: c.team } : {}),
          ...(c.editIds.length ? { editIds: c.editIds } : {}),
        },
        label: `${title}: ${c.title}`,
      });
    }
    if (p.kind === 'event' && f.date)
      await syncPlanActivity(this.sync, {
        id,
        kind: 'event',
        title,
        date: f.date,
        startTime: p.startTime,
        endTime: p.endTime,
      });
    return id;
  }

  /**
   * Asks the Treasury for what is owed on a card (with the cards under it). The request goes
   * through Approvals like any other; once paid, the card shows it.
   */
  async request(p: PlanDoc, tree: Tree, id: string, amount: number) {
    const c = tree.byId.get(id)!;
    const date = churchDate(Date.now());
    const rid = requestNumber(date);
    const under = tree.kids(id).length > 0;
    const purpose = `${p.title}: ${c.title}${under ? ' and the cards under it' : ''}`.slice(0, 200);
    await this.put({
      path: `expenseRequests/${rid}`,
      data: {
        purpose,
        amount,
        neededBy: null,
        department: 'Planner',
        fund: p.kind === 'project' ? p.fund : null,
        requesterName: (this.myName || this.nameOf(this.personId) || 'A church member').slice(0, 120),
        date,
        planId: p.id,
        budgetLineId: id,
        lineAmount: amount,
        fromTask: true,
        ...(await routing(amount, 'Other', this.roles)),
        status: 'submitted',
      },
      byFields: ['requestedBy'],
      stamp: ['createdAt'],
      label: `Request ${rid}: ${c.title}`,
    });
    await this.put({
      path: `plans/${p.id}/tasks/${id}`,
      data: { requestId: rid },
      merge: true,
      label: `${p.title}: ${c.title} asked of the Treasury`,
    });
    notifyOthers('expense', rid);
    void refreshTreasury();
    void refreshProject(p.id, `expenseRequests/${rid}`);
    return rid;
  }

  close() {
    this.moneyStops.forEach((x) => x());
    this.stops.forEach((x) => x());
    this.planStops.forEach((x) => x());
    this.planStops.clear();
    this.settle.forEach((t) => clearTimeout(t));
  }
}
