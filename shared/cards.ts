/**
 * The Planner as cards (the design the church drew up): everything is a card, and cards sit
 * inside other cards. Each card has a type (a program item, a person, a hire, a purchase,
 * building work, …) and its details ask only for what that type needs. A card shows what is
 * still missing ("blockers") and rolls up what is committed, paid and still owed, in kwacha.
 *
 * An event or project is a plan (plans/{id}); its cards are the plan's tasks
 * (plans/{id}/tasks/{taskId}), so plans already loaded keep everything they had. A card's
 * cost is kept in `budget` and what has been paid in `spent`, which the server's summaries
 * already add up.
 */
import type { PlanTask } from './planner.js';

export type CardType =
  | 'general'
  | 'program'
  | 'person'
  | 'hire'
  | 'purchase'
  | 'works'
  | 'advertising'
  | 'speaker'
  | 'refreshments'
  | 'permit';

export type FieldKind = 'date' | 'time' | 'contact' | 'check' | 'text' | 'select' | 'money' | 'tel' | 'pct';
export interface Field {
  k: string;
  l: string;
  t: FieldKind;
  /** The blocker shown while it is empty (or not `ok`). */
  req?: string;
  /** The value that clears the blocker. */
  ok?: string;
  o?: string[];
  ph?: string;
  /** Shown only when this checkbox is ticked. */
  showIf?: string;
  /** Asked before the day (with the required fields) though it never blocks. */
  top?: boolean;
}
export type Values = Record<string, string | number | boolean | undefined>;

const YN = ['', 'Yes', 'No', 'Awaiting reply'];
export const CONFIRM = YN;

export const num = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) && x > 0 ? x : 0;
};

export const CARD_TYPES: Record<
  CardType,
  { label: string; pay: boolean; fields: Field[]; cost: (d: Values) => number }
> = {
  general: {
    label: 'General',
    pay: true,
    // A plain card's cost is typed in (the price of what it stands for).
    cost: (d) => num(d.cost),
    fields: [
      { k: 'due', l: 'Due date', t: 'date', top: true },
      { k: 'cost', l: 'Cost (K)', t: 'money', top: true },
    ],
  },
  program: {
    label: 'Programme item',
    pay: true,
    cost: () => 0,
    fields: [
      { k: 'start', l: 'Start time', t: 'time', req: 'No start time' },
      { k: 'end', l: 'End time', t: 'time', req: 'No end time' },
      { k: 'standIn', l: 'Stand-in if absent', t: 'contact', ph: 'Br. Shadreck' },
      { k: 'guest', l: 'Speaker or guest', t: 'contact', ph: 'Name of the guest' },
      { k: 'translator', l: 'Translator needed', t: 'check' },
      { k: 'language', l: 'Language', t: 'text', ph: 'Kaonde', showIf: 'translator' },
    ],
  },
  person: {
    label: 'Person',
    pay: true,
    cost: (d) => (d.needsT ? num(d.tAmt) : 0),
    fields: [
      { k: 'confirmed', l: 'Attendance confirmed', t: 'select', o: YN, req: 'Unconfirmed', ok: 'Yes' },
      { k: 'needsT', l: 'Needs transport money', t: 'check', top: true },
      { k: 'tAmt', l: 'Transport amount (K)', t: 'money', req: 'No transport amount', showIf: 'needsT' },
      { k: 'phone', l: 'Phone number', t: 'tel', ph: '0977 000 000' },
      { k: 'duty', l: 'Duty or post', t: 'text', ph: 'Main door' },
      { k: 'shiftStart', l: 'Shift start', t: 'time' },
      { k: 'shiftEnd', l: 'Shift end', t: 'time' },
      { k: 'meal', l: 'Meal needed', t: 'check' },
    ],
  },
  hire: {
    label: 'Hire',
    pay: true,
    cost: (d) => num(d.hireAmt) + num(d.fuel) + num(d.transport),
    fields: [
      { k: 'hireAmt', l: 'Hire amount (K)', t: 'money', req: 'No hire amount' },
      { k: 'useDay', l: 'Day of use', t: 'date', req: 'No day of use' },
      { k: 'fuel', l: 'Fuel (K)', t: 'money' },
      { k: 'transport', l: 'Transport (K)', t: 'money' },
      { k: 'supplier', l: 'Supplier', t: 'contact', ph: 'Hire company' },
      { k: 'phone', l: 'Supplier phone', t: 'tel', ph: '0977 000 000' },
      { k: 'due', l: 'Book by', t: 'date' },
      { k: 'collectDay', l: 'Collection day', t: 'date' },
      { k: 'returnDay', l: 'Return day', t: 'date' },
    ],
  },
  purchase: {
    label: 'Purchase or printing',
    pay: true,
    cost: (d) => num(d.qty) * num(d.unit),
    fields: [
      { k: 'qty', l: 'Quantity', t: 'money', req: 'No quantity' },
      { k: 'unit', l: 'Unit price (K)', t: 'money', req: 'No unit price' },
      { k: 'due', l: 'Due date', t: 'date', req: 'No due date' },
      { k: 'supplier', l: 'Supplier', t: 'contact', ph: 'Printer or shop' },
      { k: 'phone', l: 'Supplier phone', t: 'tel', ph: '0977 000 000' },
      { k: 'designOk', l: 'Design approved', t: 'check' },
      { k: 'collected', l: 'Collected', t: 'check' },
    ],
  },
  works: {
    label: 'Building work',
    pay: true,
    cost: (d) => num(d.labour),
    fields: [
      { k: 'budget', l: 'Budget ceiling (K)', t: 'money', req: 'No budget' },
      { k: 'finishD', l: 'Target finish', t: 'date', req: 'No finish date' },
      { k: 'labour', l: 'Labour cost (K)', t: 'money' },
      { k: 'contractor', l: 'Contractor', t: 'contact', ph: 'Name' },
      { k: 'phone', l: 'Contractor phone', t: 'tel', ph: '0977 000 000' },
      { k: 'startD', l: 'Start date', t: 'date' },
      { k: 'pct', l: 'Percent complete', t: 'pct' },
    ],
  },
  advertising: {
    label: 'Advertising',
    pay: true,
    cost: (d) => num(d.cost),
    fields: [
      {
        k: 'channel',
        l: 'Channel',
        t: 'select',
        o: ['', 'Church announcement', 'WhatsApp', 'Radio', 'Facebook', 'Poster', 'Other'],
        req: 'No channel',
      },
      { k: 'goDate', l: 'Date going out', t: 'date', req: 'No date' },
      { k: 'audience', l: 'Audience', t: 'text', ph: 'Sister congregations' },
      { k: 'cost', l: 'Cost (K)', t: 'money' },
      { k: 'sent', l: 'Sent out', t: 'check' },
    ],
  },
  speaker: {
    label: 'Speaker or guest',
    pay: true,
    cost: (d) => num(d.honorarium) + (d.needsT ? num(d.transport) : 0) + (d.needsAccom ? num(d.accom) : 0),
    fields: [
      { k: 'confirmed', l: 'Attendance confirmed', t: 'select', o: YN, req: 'Unconfirmed', ok: 'Yes' },
      { k: 'topic', l: 'Topic', t: 'text', ph: 'Topic of the message', req: 'No topic' },
      { k: 'needsT', l: 'Needs transport money', t: 'check', top: true },
      { k: 'transport', l: 'Transport amount (K)', t: 'money', req: 'No transport amount', showIf: 'needsT' },
      { k: 'origin', l: 'Church or town', t: 'text', ph: 'Solwezi Central' },
      { k: 'phone', l: 'Phone number', t: 'tel', ph: '0977 000 000' },
      { k: 'honorarium', l: 'Honorarium (K)', t: 'money' },
      { k: 'needsAccom', l: 'Needs accommodation', t: 'check' },
      { k: 'accom', l: 'Accommodation cost (K)', t: 'money', showIf: 'needsAccom' },
      { k: 'host', l: 'Host or lodge name', t: 'text', ph: 'Family hosting the guest', showIf: 'needsAccom' },
    ],
  },
  refreshments: {
    label: 'Refreshments',
    pay: true,
    cost: (d) => num(d.people) * num(d.perHead),
    fields: [
      { k: 'people', l: 'Number of people', t: 'money', req: 'No headcount' },
      { k: 'perHead', l: 'Cost per head (K)', t: 'money', req: 'No cost per head' },
      { k: 'menu', l: 'Menu', t: 'text', ph: 'Tea, bread and eggs' },
      { k: 'cook', l: 'Cook or supplier', t: 'contact', ph: 'Name' },
      { k: 'serveTime', l: 'Serving time', t: 'time' },
    ],
  },
  permit: {
    label: 'Permit or approval',
    pay: true,
    cost: (d) => num(d.fee),
    fields: [
      { k: 'authority', l: 'Authority', t: 'text', ph: 'Police, council or venue', req: 'No authority' },
      {
        k: 'pstatus',
        l: 'Approval status',
        t: 'select',
        o: ['', 'Not submitted', 'Pending', 'Approved'],
        req: 'Not approved',
        ok: 'Approved',
      },
      { k: 'submitted', l: 'Submitted date', t: 'date' },
      { k: 'due', l: 'Needed by', t: 'date' },
      { k: 'fee', l: 'Fee (K)', t: 'money' },
      { k: 'ref', l: 'Reference number', t: 'text', ph: 'Letter or receipt number' },
    ],
  },
};
export const TYPE_KEYS = Object.keys(CARD_TYPES) as CardType[];
export const isCardType = (v: unknown): v is CardType => typeof v === 'string' && v in CARD_TYPES;
/** Cards that take people (a person or a speaker card is the person). */
export const hasPeople = (t: CardType) => t !== 'person' && t !== 'speaker';
/** Types that need someone responsible before they are ready. */
const NEEDS_OWNER = new Set<CardType>(['hire', 'purchase', 'works', 'advertising', 'refreshments', 'permit']);

/** Someone on a card: on the roll (personId) or a name typed in; the first leads. */
export interface CardPerson {
  id: string;
  personId: string | null;
  name: string;
  confirmed: string;
  needsT: boolean;
  tAmt: number | null;
}

/** A card as the screens use it: the plan's task with its type, values and people. */
export interface Card {
  id: string;
  parentId: string | null;
  order: number;
  title: string;
  type: CardType;
  d: Values;
  people: CardPerson[];
  done: boolean;
  started: boolean;
  notes: string | null;
  /** Paid so far (the task's `spent`). */
  paid: number;
  /** The task's own due date and start time (kept where they were). */
  due: string | null;
  time: string | null;
  doneTime: string | null;
  transport: boolean;
  role: 'programme' | null;
  requestId: string | null;
  /** A team set on this card (the cards under it follow it), or none. */
  team: CardTeam | null;
  /** Who may change this card besides the plan's keepers: its team's lead and full editors. */
  editIds: string[];
  /** What the server already has, to know what changed. */
  budget: number | null;
  status: string | null;
}

/** Field values live in `d`, except the due date and a program item's start (kept on the task). */
export function value(c: Pick<Card, 'd' | 'due' | 'time' | 'type'>, k: string): string | number | boolean | undefined {
  if (k === 'due') return c.due ?? undefined;
  if (k === 'start' && c.type === 'program') return c.time ?? undefined;
  return c.d[k];
}

/** A task, read as a card. Tasks from before the cards get a type from where they sit. */
export function cardFrom(
  t: PlanTask & Record<string, unknown>,
  inProgramme: boolean,
  nameOf: (personId: string) => string = () => '',
): Card {
  const raw = (t.d && typeof t.d === 'object' ? t.d : {}) as Record<string, unknown>;
  // (A detail that was taken off is stored as null: to the screens it is simply not there.)
  const d: Values = {};
  for (const [k, v] of Object.entries(raw)) if (v !== null) d[k] = v as Values[string];
  const type: CardType = isCardType(t.type) ? t.type : inProgramme ? 'program' : 'general';
  // A plain item with a price: its price is its cost.
  if (!isCardType(t.type) && type === 'general' && (t.budget ?? 0) > 0) d.cost = t.budget!;
  // A person or guest card is that person: on the roll when they were chosen from it.
  if (!hasPeople(type) && !d.personId && t.whoIds[0]) d.personId = t.whoIds[0];
  let people: CardPerson[] = Array.isArray(t.people)
    ? (t.people as unknown[])
        .filter((p): p is CardPerson => !!p && typeof p === 'object')
        .map((p) => person({ ...p, name: p.personId ? nameOf(p.personId) || p.name : p.name }))
    : [];
  if (!Array.isArray(t.people)) {
    people = [
      ...t.whoIds.map((id, i) =>
        person({ id: `r-${id}`, personId: id, name: nameOf(id), confirmed: i === 0 && t.confirmed ? 'Yes' : '' }),
      ),
      ...t.whoOthers.map((n, i) =>
        person({
          id: `o-${i}`,
          personId: null,
          name: n,
          confirmed: !t.whoIds.length && i === 0 && t.confirmed ? 'Yes' : '',
        }),
      ),
    ];
  }
  return {
    id: t.id,
    parentId: t.parentId ?? null,
    order: t.order ?? 0,
    title: t.title,
    type,
    d,
    people,
    done: t.done,
    started: t.started === true,
    notes: t.notes ?? null,
    paid: num(t.spent),
    due: t.due,
    time: t.time ?? null,
    doneTime: t.doneTime ?? null,
    transport: t.transport === true,
    role: t.role === 'programme' ? 'programme' : null,
    requestId: t.requestId ?? null,
    team: teamFrom(t.team, nameOf),
    editIds: Array.isArray(t.editIds) ? (t.editIds as unknown[]).filter((x): x is string => typeof x === 'string') : [],
    budget: t.budget ?? null,
    status: (t.status as string | undefined) ?? null,
  };
}
function person(p: Partial<CardPerson>): CardPerson {
  return {
    id: String(p.id ?? Math.random().toString(36).slice(2, 10)),
    personId: typeof p.personId === 'string' && p.personId ? p.personId : null,
    name: String(p.name ?? ''),
    confirmed: YN.includes(String(p.confirmed ?? '')) ? String(p.confirmed ?? '') : '',
    needsT: p.needsT === true,
    tAmt: typeof p.tAmt === 'number' && p.tAmt >= 0 ? p.tAmt : null,
  };
}

// ---- Teams and access -------------------------------------------------------------------

/** Someone on a card's team, and what they may do in that item (the card and those under it). */
export interface CardTeamMember {
  personId: string;
  name: string;
  see: 'own' | 'all';
  edit: 'none' | 'own' | 'all';
  money: boolean;
}
/** A team set on a card. Its lead: the one chosen, else the first person on the card. */
export interface CardTeam {
  leadId: string | null;
  members: CardTeamMember[];
}
function teamFrom(v: unknown, nameOf: (id: string) => string): CardTeam | null {
  if (!v || typeof v !== 'object') return null;
  const t = v as { leadId?: unknown; members?: unknown };
  return {
    leadId: typeof t.leadId === 'string' && t.leadId ? t.leadId : null,
    members: (Array.isArray(t.members) ? t.members : [])
      .filter((m): m is Record<string, unknown> => !!m && typeof m === 'object' && typeof m.personId === 'string')
      .map((m) => ({
        personId: String(m.personId),
        name: nameOf(String(m.personId)) || String(m.name ?? ''),
        see: m.see === 'all' ? 'all' : 'own',
        edit: m.edit === 'all' ? 'all' : m.edit === 'none' ? 'none' : 'own',
        money: m.money === true,
      })),
  };
}
export interface Perm {
  see: boolean;
  edit: boolean;
  money: boolean;
  /** Leads the team this card follows. */
  lead: boolean;
}
export const FULL: Perm = { see: true, edit: true, money: true, lead: true };

/** The team a card follows: its own, or the nearest one above it. */
export function effectiveTeam(tree: Tree, id: string): { at: Card; team: CardTeam } | null {
  let c = tree.byId.get(id);
  while (c) {
    if (c.team) return { at: c, team: c.team };
    c = c.parentId ? tree.byId.get(c.parentId) : undefined;
  }
  return null;
}
/** Who leads a team: the one chosen, else the first person on its card (if on the roll). */
export function teamLeadId(e: { at: Card; team: CardTeam }): string | null {
  return e.team.leadId ?? named(e.at)[0]?.personId ?? null;
}
/**
 * Who may change a card besides the plan's keepers: its team's lead and those who edit everything.
 * Where no team was set up, the person responsible for the card, and for each card it sits in:
 * someone given "Order of service" to flesh out adds the items to it and keeps them.
 */
export function editIdsFor(tree: Tree, id: string): string[] {
  const e = effectiveTeam(tree, id);
  if (!e) {
    const out: string[] = [];
    for (let c = tree.byId.get(id); c; c = c.parentId ? tree.byId.get(c.parentId) : undefined) {
      const first = named(c)[0]?.personId;
      if (first && !out.includes(first)) out.push(first);
    }
    return out;
  }
  const lead = teamLeadId(e);
  return [
    ...new Set([...(lead ? [lead] : []), ...e.team.members.filter((m) => m.edit === 'all').map((m) => m.personId)]),
  ];
}
/** Named on the card (leading, helping, the person or guest it is). */
const onCard = (c: Card, personId: string) => namesOn(c).some((x) => x.personId === personId);
/**
 * What someone sees and changes card by card, as in the church's design: a team's lead,
 * everything in its item; a member, as the lead set for them; anyone else named on a card,
 * their own cards (those they are on, and the cards under those), without money.
 */
export function permFor(tree: Tree, personId: string): (id: string) => Perm {
  const memo = new Map<string, Perm>();
  const onPath = (id: string) => {
    let c = tree.byId.get(id);
    while (c) {
      if (onCard(c, personId)) return true;
      c = c.parentId ? tree.byId.get(c.parentId) : undefined;
    }
    return false;
  };
  return (id) => {
    const had = memo.get(id);
    if (had) return had;
    let r: Perm = { see: false, edit: false, money: false, lead: false };
    const e = effectiveTeam(tree, id);
    if (e && teamLeadId(e) === personId) r = { see: true, edit: true, money: true, lead: true };
    else {
      const listed = e?.team.members.find((m) => m.personId === personId);
      const m = listed ?? { see: 'own', edit: 'own', money: false };
      const mine = onPath(id);
      if (listed || mine) {
        const see = m.see === 'all' || mine;
        // Their own card to change is one they are named on (the rules check the same).
        const own = !!tree.byId.get(id) && onCard(tree.byId.get(id)!, personId);
        r = { see, edit: see && (m.edit === 'all' || (m.edit === 'own' && own)), money: m.money && see, lead: false };
      }
    }
    memo.set(id, r);
    return r;
  };
}
/** In words, for the person and for whoever set it. */
export function accessText(m: Pick<CardTeamMember, 'see' | 'edit' | 'money'>): string {
  return `sees ${m.see === 'all' ? 'everything in this item' : 'only the cards they are on'}; edits ${
    m.edit === 'all' ? 'everything in this item' : m.edit === 'own' ? 'only the cards they are on' : 'nothing'
  }; ${m.money ? 'can see money' : 'cannot see money'}`;
}

// ---- Names ----------------------------------------------------------------------------------

const TITLES =
  'br|bro|brother|sr|sis|sister|ps|pastor|elder|dcn|deacon|mr|mrs|ms|ap|apostle|rev|reverend|bishop|dr|evang|evangelist|prophet|bana|bashi';
/** A name to compare: no title, no dots, lower case ("Sr. Bwalya Mumbi" → "bwalya mumbi"). */
export function normName(s: string | null | undefined): string {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[.()]/g, ' ')
    .replace(new RegExp(`^\\s*(${TITLES})\\s+`), '')
    .replace(/\s+/g, ' ')
    .trim();
}
/** Shorter forms of a name, longest first, to fit beside a title ("Br. Joel Ngwira" → "Br. Ngwira" → "Joel"). */
export function nameForms(name: string): string[] {
  const tk = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!tk.length) return [];
  const hasT = tk.length > 1 && new RegExp(`^(${TITLES})\\.?$`, 'i').test(tk[0]!);
  const title = hasT ? tk[0]! : '';
  const rest = hasT ? tk.slice(1) : tk;
  const forms = [tk.join(' ')];
  if (title && rest.length > 1) {
    forms.push(rest.join(' '));
    forms.push(`${title} ${rest[rest.length - 1]}`);
  }
  if (rest.length > 1) forms.push(rest[0]!);
  return [...new Set(forms)].sort((a, b) => b.length - a.length);
}
export function firstName(name: string): string {
  const f = nameForms(name);
  return f.length ? f[f.length - 1]! : name;
}

/** The type a new card's name suggests ('' when it says nothing). */
export function guessType(title: string): CardType | '' {
  const t = title.toLowerCase();
  if (!t.trim()) return '';
  if (/translator|usher|security|guard|\bbr\.|\bsr\.|\bsis\b|\bbro\b/.test(t)) return 'person';
  if (/permit|clearance|approval|licen/.test(t)) return 'permit';
  if (/refreshment|catering|food|meal|tea\b|lunch|supper|breakfast/.test(t)) return 'refreshments';
  if (/speaker|guest|preacher|pastor|\bps\./.test(t)) return 'speaker';
  if (/advert|radio|announce|whatsapp|facebook|poster/.test(t)) return 'advertising';
  if (/flyer|banner|print|cement|paint|block|material|buy|purchase/.test(t)) return 'purchase';
  if (/sound|light|hire|genset|generator|equipment|tent|chair|speaker system|\bpa\b/.test(t)) return 'hire';
  if (/build|construct|labour|plaster|roof|foundation|excavat/.test(t)) return 'works';
  if (/prayer|remarks|worship|sermon|service|praise|offering|testimon|motivation/.test(t)) return 'program';
  return '';
}

// ---- The tree -------------------------------------------------------------------------------

/** The cards of one plan, with the tree worked out once. */
export class Tree {
  readonly byId = new Map<string, Card>();
  private kidsOf = new Map<string, string[]>();
  private memo = new Map<string, unknown>();
  constructor(
    readonly cards: readonly Card[],
    /** May this person see money on this plan. */
    readonly money = true,
    /** Asked of the Treasury and paid by it, card by card (kept by the server). */
    readonly treasury: { requested: Record<string, number>; paidLine: Record<string, number> } = {
      requested: {},
      paidLine: {},
    },
    /** When the event starts and ends: for the first and last programme items. */
    readonly hours: { start: string | null; end: string | null } = { start: null, end: null },
  ) {
    for (const c of cards) this.byId.set(c.id, c);
    for (const c of cards) {
      // A card whose parent has gone sits at the top.
      const p = c.parentId && this.byId.has(c.parentId) ? c.parentId : '';
      const list = this.kidsOf.get(p) ?? [];
      list.push(c.id);
      this.kidsOf.set(p, list);
    }
    for (const list of this.kidsOf.values())
      list.sort((a, b) => this.byId.get(a)!.order - this.byId.get(b)!.order || a.localeCompare(b));
  }
  private once<T>(key: string, f: () => T): T {
    if (!this.memo.has(key)) this.memo.set(key, f());
    return this.memo.get(key) as T;
  }
  /** The cards inside a card (only those this person is shown, when access is by card). */
  kids(id: string | ''): string[] {
    const all = this.kidsOf.get(id) ?? [];
    return this.gate ? all.filter((k) => this.shown(k)) : all;
  }
  /** Every card inside, whoever is looking (to remove a branch, or to work out a team). */
  kidsRaw(id: string | ''): string[] {
    return this.kidsOf.get(id) ?? [];
  }
  walkRaw(from: string | '' = ''): string[] {
    const out: string[] = [];
    const go = (p: string) =>
      this.kidsRaw(p).forEach((k) => {
        out.push(k);
        go(k);
      });
    go(from);
    return out;
  }
  /**
   * Access card by card, for someone on the plan with no role of their own there: what
   * they see, change and whether they see money (see permFor). Unset: everything.
   */
  private gate: ((id: string) => Perm) | null = null;
  gated(personId: string): this {
    this.gate = permFor(this, personId);
    this.memo.clear();
    return this;
  }
  perm(id: string): Perm {
    return this.gate ? this.gate(id) : FULL;
  }
  /** Shown in the tree: seen, or on the way to a card that is. */
  shown(id: string): boolean {
    if (!this.gate) return true;
    return this.once(`shown:${id}`, () => this.gate!(id).see || this.kidsRaw(id).some((k) => this.shown(k)));
  }
  /** Every card in the order it shows, top to bottom. */
  walk(from: string | '' = ''): string[] {
    const out: string[] = [];
    const go = (p: string) =>
      this.kids(p).forEach((k) => {
        out.push(k);
        go(k);
      });
    go(from);
    return out;
  }
  path(id: string): Card[] {
    const out: Card[] = [];
    let p = this.byId.get(id)?.parentId;
    while (p && this.byId.has(p)) {
      out.unshift(this.byId.get(p)!);
      p = this.byId.get(p)!.parentId;
    }
    return out;
  }
  /** The latest date among the cards under this one (a parent's due date follows them). */
  derivedDue(id: string): string {
    return this.once(`due:${id}`, () => {
      let m = '';
      for (const k of this.walk(id)) {
        const c = this.byId.get(k)!;
        for (const f of ['due', 'finishD', 'useDay', 'returnDay', 'goDate']) {
          const v = String(value(c, f) ?? '');
          if (/^\d{4}-\d\d-\d\d$/.test(v) && v > m) m = v;
        }
      }
      return m;
    });
  }
  /**
   * A programme item's start and end. Those not typed in follow from the items beside it: one
   * starts when the one before it ends, and ends when the next one starts.
   */
  times(c: Card): { start: string; end: string } {
    const parent = c.parentId && this.byId.has(c.parentId) ? c.parentId : '';
    return (
      this.once(`times:${parent}`, () => {
        const items = this.kidsRaw(parent)
          .map((k) => this.byId.get(k)!)
          .filter((x) => x.type === 'program');
        // The event's own hours, when this is the whole of its programme.
        const whole = items.length === this.cards.filter((x) => x.type === 'program').length;
        return programTimes(items, whole ? this.hours : { start: null, end: null });
      }).get(c.id) ?? { start: c.time ?? '', end: String(c.d.end ?? '') }
    );
  }
  valueOf(c: Card, k: string) {
    if (c.type === 'program' && (k === 'start' || k === 'end')) return this.times(c)[k] || undefined;
    if (k === DUE_KEY[c.type] && this.kids(c.id).length) return this.derivedDue(c.id) || value(c, k);
    return value(c, k);
  }
  blockers(c: Card): string[] {
    return this.once(`bl:${c.id}`, () => (this.perm(c.id).see ? blockers(c, this) : []));
  }
  /** Whether this person sees money on this card. */
  moneyOn(id: string) {
    return this.money && this.perm(id).money;
  }
  cost(c: Card) {
    return this.moneyOn(c.id) ? costOf(c) : 0;
  }
  /** Paid on the card: entered on it, and paid by the Treasury against it. */
  paid(c: Card) {
    return this.moneyOn(c.id) ? c.paid + this.paidByTreasury(c.id) : 0;
  }
  paidByTreasury(id: string) {
    return this.treasury.paidLine[id] ?? 0;
  }
  /** Asked of the Treasury for this card and not yet paid. */
  openRequest(id: string) {
    return Math.max(0, (this.treasury.requested[id] ?? 0) - (this.treasury.paidLine[id] ?? 0));
  }
  /** Asked and not yet paid for this card and the cards under it. */
  requestedBelow(id: string) {
    return [id, ...this.walk(id)].reduce((a, k) => a + this.openRequest(k), 0);
  }
  /** A card above this one whose request already covers it. */
  coveredBy(id: string): Card | null {
    let p = this.byId.get(id)?.parentId;
    while (p && this.byId.has(p)) {
      if (this.openRequest(p) > 0) return this.byId.get(p)!;
      p = this.byId.get(p)!.parentId;
    }
    return null;
  }
  /** What is owed on the card (and under it) that nobody has asked the Treasury for yet. */
  unrequested(id: string) {
    if (this.coveredBy(id)) return 0;
    return Math.max(0, Math.round((this.roll(id).bal - this.requestedBelow(id)) * 100) / 100);
  }
  roll(id: string): Roll {
    return this.once(`roll:${id}`, () => {
      const c = this.byId.get(id)!;
      const ks = this.kids(id);
      const cost = this.cost(c);
      const paid = this.paid(c);
      const r: Roll = {
        cost,
        paid,
        bal: Math.max(cost - paid, 0),
        own: this.blockers(c).length,
        below: 0,
        total: ks.length ? 0 : 1,
        done: !ks.length && c.done ? 1 : 0,
      };
      for (const k of ks) {
        const s = this.roll(k);
        r.cost += s.cost;
        r.paid += s.paid;
        r.bal += s.bal;
        r.below += s.own + s.below;
        r.total += s.total;
        r.done += s.done;
      }
      return r;
    });
  }
  /** The whole plan added up. */
  total(): Roll {
    return this.kids('').reduce<Roll>(
      (t, k) => {
        const r = this.roll(k);
        return {
          cost: t.cost + r.cost,
          paid: t.paid + r.paid,
          bal: t.bal + r.bal,
          own: t.own + r.own,
          below: t.below + r.below,
          total: t.total + r.total,
          done: t.done + r.done,
        };
      },
      { cost: 0, paid: 0, bal: 0, own: 0, below: 0, total: 0, done: 0 },
    );
  }
}
export interface Roll {
  cost: number;
  paid: number;
  bal: number;
  own: number;
  below: number;
  total: number;
  done: number;
}
const DUE_KEY: Partial<Record<CardType, string>> = { general: 'due', works: 'finishD', purchase: 'due', permit: 'due' };

/** People on the card with a name. */
export const named = (c: Card) => (hasPeople(c.type) ? c.people.filter((p) => normName(p.name)) : []);
/** Program items always ask each person to confirm; other cards when "needed on the day". */
export const attendOn = (c: Card) => c.type === 'program' || c.d.attend === true;
/** Transport money for the people on the card. */
const peopleCost = (c: Card) => (attendOn(c) ? named(c).reduce((s, p) => s + (p.needsT ? num(p.tAmt) : 0), 0) : 0);
export const costOf = (c: Card) => CARD_TYPES[c.type].cost(c.d) + peopleCost(c);
const visible = (c: Card, f: Field) => !f.showIf || !!c.d[f.showIf];
export const fieldShown = visible;
const confTag = (v: string) => (v === 'No' ? 'Declined' : v === 'Awaiting reply' ? 'Awaiting reply' : 'Unconfirmed');

/** Money and arrangements need someone; so does a plain job nobody is on, itself or above it. */
function needsOwner(c: Card, tree?: Tree): boolean {
  if (NEEDS_OWNER.has(c.type)) return true;
  if (c.type !== 'general' || !tree || tree.kidsRaw(c.id).length) return false;
  return !tree.path(c.id).some((p) => named(p).length > 0);
}

/** What is still missing on a card (none once it is done). */
export function blockers(c: Card, tree?: Tree): string[] {
  if (c.done) return [];
  const out: string[] = [];
  // Whoever has it says it is stuck: the first thing to know.
  if (c.d.stuck) out.push('Stuck');
  for (const f of CARD_TYPES[c.type].fields) {
    if (!f.req || !visible(c, f)) continue;
    const v = tree ? tree.valueOf(c, f.k) : value(c, f.k);
    if (v === undefined || v === null || v === '') out.push(f.req);
    else if (f.ok && v !== f.ok) out.push(f.k === 'confirmed' ? confTag(String(v)) : f.req);
  }
  if (hasPeople(c.type)) {
    const P = named(c);
    const lead = c.type === 'program' ? 'Needs a leader' : needsOwner(c, tree) ? 'Needs someone' : '';
    if (!P.length) {
      if (lead) out.push(lead);
    } else if (attendOn(c)) {
      if (P.length === 1) {
        if (P[0]!.confirmed !== 'Yes') out.push(confTag(P[0]!.confirmed));
      } else {
        const yes = P.filter((p) => p.confirmed === 'Yes').length;
        const no = P.filter((p) => p.confirmed === 'No').length;
        if (no) out.push(`${no} declined`);
        if (yes < P.length) out.push(`${yes} of ${P.length} confirmed`);
      }
      if (P.some((p) => p.needsT && !num(p.tAmt))) out.push('No transport amount');
    } else {
      // Not asked to be there, but asked to take it on: a "No" leaves the job without them.
      const no = P.filter((p) => p.confirmed === 'No').length;
      if (no) out.push(P.length === 1 ? 'Declined' : `${no} declined`);
    }
  }
  return out;
}
/** Blockers of one kind together ("2 of 3 confirmed" and "1 of 2 confirmed" are one kind). */
export const blockKind = (b: string) =>
  / of \d+ confirmed$/.test(b) ? 'Not all confirmed' : / declined$/.test(b) ? 'Declined' : b;

// ---- What to sort out, as jobs ----------------------------------------------------------------

export type Job = 'stuck' | 'who' | 'confirm' | 'declined' | 'price' | 'when' | 'other';
/** The jobs, in the order to do them, and how many cards each is waiting on. */
export const JOBS: { key: Job; one: string; many: string }[] = [
  { key: 'stuck', one: 'is stuck', many: 'are stuck' },
  { key: 'who', one: 'needs someone', many: 'need someone' },
  { key: 'declined', one: 'said no', many: 'said no' },
  { key: 'confirm', one: 'to confirm', many: 'to confirm' },
  { key: 'price', one: 'needs a price or amount', many: 'need a price or amount' },
  { key: 'when', one: 'needs a date or time', many: 'need a date or time' },
  { key: 'other', one: 'needs another detail', many: 'need another detail' },
];
const PRICE = new Set([
  'No quantity',
  'No unit price',
  'No hire amount',
  'No transport amount',
  'No headcount',
  'No cost per head',
  'No budget',
]);
const WHEN = new Set(['No start time', 'No end time', 'No day of use', 'No due date', 'No finish date', 'No date']);
/** The job a missing thing belongs to. */
export function jobOf(b: string): Job {
  const k = blockKind(b);
  if (k === 'Stuck') return 'stuck';
  if (k === 'Needs someone' || k === 'Needs a leader') return 'who';
  if (k === 'Declined') return 'declined';
  if (k === 'Unconfirmed' || k === 'Awaiting reply' || k === 'Not all confirmed') return 'confirm';
  return PRICE.has(k) ? 'price' : WHEN.has(k) ? 'when' : 'other';
}
/** How many of something, from the name of what is bought: "Bulbs ×10" → 10. */
export function qtyFromTitle(title: string): number | null {
  const all = [...title.matchAll(/(?:^|[\s(])[×x*]\s?(\d{1,5})(?![\d.]|\s?(?:mm|cm|m|kg|g|l|ml|w|v)\b)/gi)];
  const n = all.length === 1 ? Number(all[0]![1]) : 0;
  return n > 0 ? n : null;
}
/** The dates that matter on a card now: not one only taken from the cards under it, nor one already met. */
export function liveDates(c: Card, tree: Tree): CardDate[] {
  if (c.done) return [];
  const met = c.type === 'advertising' ? !!c.d.sent : c.type === 'purchase' ? !!c.d.collected : false;
  const below = tree.kids(c.id).length ? tree.derivedDue(c.id) : '';
  const label = CARD_TYPES[c.type].fields.find((f) => f.k === DUE_KEY[c.type])?.l;
  return cardDates(c, tree).filter((x) => x.own || (!met && !(below && x.label === label)));
}
/** "Due today", "Due tomorrow" or "Due in 2 days" for a deadline that is close ('' otherwise). */
export function dueSoon(c: Card, tree: Tree, today: string): string {
  const x = liveDates(c, tree).find((d) => !d.own && d.label !== 'Start date' && d.date >= today);
  if (!x) return '';
  const days = Math.round((Date.parse(`${x.date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86400000);
  return days === 0 ? 'Due today' : days === 1 ? 'Due tomorrow' : days === 2 ? 'Due in 2 days' : '';
}
/** A deadline that has gone by with the card not done ('' when none has). */
export function overdueSince(c: Card, tree: Tree, today: string): string {
  return liveDates(c, tree).find((x) => !x.own && x.label !== 'Start date' && x.date < today)?.date ?? '';
}
export interface State {
  text: string;
  tone: '' | 'ok' | 'warn' | 'bad';
}
/** The one thing worth saying about a card in a list, the most pressing first. */
export function stateOf(c: Card, tree: Tree, today: string): State {
  const r = tree.roll(c.id);
  const owed: State = { text: `Balance ${kwachaShort(r.bal)}`, tone: 'bad' };
  if (!tree.kids(c.id).length) {
    if (c.done) return r.bal > 0 ? owed : { text: 'Done', tone: 'ok' };
    if (overdueSince(c, tree, today)) return { text: 'Overdue', tone: 'bad' };
    const bl = tree.blockers(c);
    const no = bl.find((b) => jobOf(b) === 'declined' || jobOf(b) === 'stuck');
    if (no) return { text: no, tone: 'bad' };
    const soon = dueSoon(c, tree, today);
    if (soon) return { text: soon + (bl.length ? ` +${bl.length}` : ''), tone: 'warn' };
    if (bl.length) return { text: bl[0]! + (bl.length > 1 ? ` +${bl.length - 1}` : ''), tone: 'warn' };
    if (r.bal > 0) return owed;
    return c.type === 'general' ? { text: 'To do', tone: '' } : { text: 'Ready', tone: 'ok' };
  }
  if (r.total > 0 && r.done === r.total) return r.bal > 0 ? owed : { text: 'All done', tone: 'ok' };
  return summary(
    [c.id, ...tree.walk(c.id)].map((k) => tree.byId.get(k)!),
    tree,
    today,
    r,
  );
}
/** The same for a whole event or project. */
export function planState(tree: Tree, today: string): State | null {
  const r = tree.total();
  if (!r.total) return null;
  if (r.done === r.total && r.bal <= 0) return { text: 'All done', tone: 'ok' };
  return summary(
    tree.walk().map((k) => tree.byId.get(k)!),
    tree,
    today,
    r,
  );
}
function summary(cards: Card[], tree: Tree, today: string, r: Roll): State {
  const seen = cards.filter((c) => tree.perm(c.id).see);
  const late = seen.filter((c) => overdueSince(c, tree, today)).length;
  if (late) return { text: `${late} overdue`, tone: 'bad' };
  const sort = seen.filter((c) => tree.blockers(c).length).length;
  // (Each card inside says what it is missing: the count is said quietly.)
  if (sort) return { text: `${sort} to sort out`, tone: '' };
  if (r.bal > 0) return { text: `Balance ${kwachaShort(r.bal)}`, tone: 'bad' };
  const todo = seen.filter((c) => c.type === 'general' && !c.done && !tree.kids(c.id).length).length;
  return todo ? { text: `${todo} to do`, tone: '' } : { text: 'Ready', tone: 'ok' };
}

export const kwachaShort = (v: number) => `K${Math.round(v).toLocaleString('en')}`;
const span = (a: unknown, b: unknown) => (a || b ? `${a || '?'}–${b || '?'}` : '');
export function shortDate(s: unknown): string {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(s ?? ''));
  return m
    ? new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, 12)).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      })
    : '';
}

/** The short line under a card's name: the facts worth seeing without opening it. */
export function facts(c: Card, tree: Tree, nameShown: boolean): string[] {
  const d = c.d;
  const money = tree.moneyOn(c.id);
  let f: unknown[];
  switch (c.type) {
    case 'program':
      f = [span(tree.times(c).start, tree.times(c).end), d.translator ? d.language || 'Translator' : ''];
      break;
    case 'person':
      f = [d.duty, span(d.shiftStart, d.shiftEnd), d.meal ? 'Meal' : ''];
      break;
    case 'hire':
      f = [d.useDay ? `Use ${shortDate(d.useDay)}` : '', d.supplier];
      break;
    case 'purchase':
      f = [
        num(d.qty) ? `${num(d.qty)}${num(d.unit) && money ? ` × ${kwachaShort(num(d.unit))}` : ''}` : '',
        d.designOk ? 'Design approved' : '',
        d.collected ? 'Collected' : '',
      ];
      break;
    case 'works':
      f = [
        num(d.budget) && money ? `Ceiling ${kwachaShort(num(d.budget))}` : '',
        d.contractor,
        num(d.pct) ? `${Math.round(num(d.pct))}% built` : '',
      ];
      break;
    case 'advertising':
      f = [d.channel, shortDate(d.goDate), d.sent ? 'Sent out' : ''];
      break;
    case 'speaker':
      f = [d.origin, d.topic];
      break;
    case 'refreshments':
      f = [num(d.people) ? `${num(d.people)} people` : '', d.serveTime];
      break;
    case 'permit':
      f = [d.authority, d.pstatus];
      break;
    default: {
      const due = tree.valueOf(c, 'due');
      f = [due ? `Due ${shortDate(due)}` : ''];
    }
  }
  const P = named(c);
  if (P.length) {
    if (nameShown) {
      if (P.length > 1) f.push(`+${P.length - 1} helping`);
    } else f.unshift(P.length === 1 ? P[0]!.name : `${P[0]!.name} + ${P.length - 1}`);
  }
  const open = placesLeft(c);
  if (open) f.push(`${open} ${open === 1 ? 'place' : 'places'} open`);
  const list = listOf(c);
  if (list.length) f.push(`${list.filter((i) => i.done).length}/${list.length} ticked`);
  const cost = tree.cost(c);
  if (cost > 0) f.push(kwachaShort(cost));
  return f.filter((x): x is string => typeof x === 'string' && !!x);
}

/** Who is on a card, and as what. */
export function namesOn(c: Card): { name: string; key: string; role: string; personId: string | null }[] {
  const out: { name: string; key: string; role: string; personId: string | null }[] = [];
  const seen = new Set<string>();
  const add = (name: unknown, role: string, personId: string | null = null) => {
    const k = normName(String(name ?? ''));
    if (!k || seen.has(k)) return;
    seen.add(k);
    out.push({ name: String(name).trim(), key: k, role, personId });
  };
  named(c).forEach((p, i) =>
    add(p.name, i === 0 ? (c.type === 'program' ? 'Leading' : 'Responsible') : 'Helping', p.personId),
  );
  if (c.type === 'program') add(c.d.standIn, 'Stand-in');
  if (c.type === 'person') add(c.title, String(c.d.duty || 'Rota'), (c.d.personId as string) || null);
  if (c.type === 'speaker') add(c.title, 'Guest', (c.d.personId as string) || null);
  return out;
}

/** Transport needed on a card, and how much. */
export function transportOf(c: Card, money = true): { needed: boolean; amount: number } {
  const d = c.d;
  let r = { needed: c.transport, amount: 0 };
  if (c.type === 'person') r = { needed: r.needed || !!d.needsT, amount: d.needsT ? num(d.tAmt) : 0 };
  else if (c.type === 'speaker') r = { needed: r.needed || !!d.needsT, amount: d.needsT ? num(d.transport) : 0 };
  else if (c.type === 'hire') {
    const a = num(d.fuel) + num(d.transport);
    r = { needed: r.needed || a > 0, amount: a };
  }
  if (attendOn(c) && named(c).some((p) => p.needsT)) {
    r.needed = true;
    r.amount += peopleCost(c);
  }
  if (!money) r.amount = 0;
  return r;
}

// ---- Reminders ------------------------------------------------------------------------------

const ISO = /^\d{4}-\d\d-\d\d$/;
export interface CardDate {
  date: string;
  label: string;
  own?: boolean;
}
/** Every date on a card worth a reminder (the one set by hand first). */
export function cardDates(c: Card, tree: Tree): CardDate[] {
  const out: CardDate[] = [];
  if (ISO.test(String(c.d.remindOn ?? '')))
    out.push({ date: String(c.d.remindOn), label: String(c.d.remindNote ?? '').trim() || 'Reminder', own: true });
  for (const f of CARD_TYPES[c.type].fields) {
    const v = String(tree.valueOf(c, f.k) ?? '');
    if (f.t === 'date' && f.k !== 'submitted' && visible(c, f) && ISO.test(v)) out.push({ date: v, label: f.l });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
export type Bucket = 'overdue' | 'today' | 'week' | 'later';
export function bucketOf(date: string, today: string, weekOn: string): Bucket {
  return date < today ? 'overdue' : date === today ? 'today' : date <= weekOn ? 'week' : 'later';
}
/** The reminder message for WhatsApp or SMS. */
export function nudgeText(card: Card, plan: string, x: CardDate | null, name: string): string {
  let t = `Hello ${firstName(name)}. Reminder: ${card.title} (${plan})`;
  if (x) {
    t += `, ${x.own ? '' : `${x.label.toLowerCase()} `}${longDate(x.date)}`;
    if (x.own && x.label !== 'Reminder') t += `. ${x.label}`;
  }
  return `${t.replace(/[.]+$/, '')}.`;
}
export function longDate(s: string): string {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s);
  return m
    ? new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, 12)).toLocaleDateString('en-GB', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      })
    : '';
}
/** A Zambian number as international digits for WhatsApp ("0977…" → "260977…"). */
export function waNumber(p: string | null | undefined): string {
  let d = String(p ?? '').replace(/\D/g, '');
  if (d.length === 10 && d[0] === '0') d = `260${d.slice(1)}`;
  return d.length >= 9 ? d : '';
}

// ---- The program ----------------------------------------------------------------------------

export const minutesOf = (t: unknown): number | null => {
  const m = /^(\d\d):(\d\d)$/.exec(String(t ?? ''));
  return m ? +m[1]! * 60 + +m[2]! : null;
};
export function addMinutes(t: string, m: number): string {
  const s = minutesOf(t);
  if (s === null) return '';
  const x = (((s + Math.round(m)) % 1440) + 1440) % 1440;
  return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
}
/** An item's minutes: from its start and end, or as set. */
export function duration(c: Pick<Card, 'time' | 'd'>): number {
  const a = minutesOf(c.time);
  const b = minutesOf(c.d.end);
  if (a !== null && b !== null) return (b - a + 1440) % 1440;
  return num(c.d.mins);
}
/** Start and end of items listed in order (see Tree.times). A gap is left where nothing says. */
export function programTimes(
  items: readonly Card[],
  hours: { start: string | null; end: string | null },
): Map<string, { start: string; end: string }> {
  const at = items.map((c, i) => ({
    id: c.id,
    start: c.time || (i === 0 ? (hours.start ?? '') : ''),
    end: String(c.d.end ?? ''),
    mins: num(c.d.mins),
  }));
  const close = (x: (typeof at)[number]) => {
    if (!x.end && x.start && x.mins) x.end = addMinutes(x.start, x.mins);
  };
  at.forEach((x, i) => {
    if (!x.start && i) x.start = at[i - 1]!.end;
    close(x);
  });
  const starts = at.map((x) => minutesOf(x.start));
  // An overnight programme runs on past midnight.
  const night = starts.some((s) => s !== null && s >= 1080) && starts.some((s) => s !== null && s < 360);
  const place = (t: string) => {
    const m = minutesOf(t)!;
    return night && m < 720 ? m + 1440 : m;
  };
  at.forEach((x, i) => {
    if (x.end || !x.start) return;
    // The item written after it has no start: when this one ends cannot be told.
    if (at[i + 1] && !at[i + 1]!.start) return;
    const next = at
      .filter((y) => y.start && place(y.start) > place(x.start))
      .sort((a, b) => place(a.start) - place(b.start))[0];
    x.end = next?.start ?? (hours.end && hours.end !== x.start ? hours.end : '');
  });
  return new Map(at.map((x) => [x.id, { start: x.start, end: x.end }]));
}
export const hoursMinutes = (m: number) => {
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h ? `${h} h${r ? ` ${r} min` : ''}` : `${r} min`;
};
export interface ProgramItem {
  id: string;
  title: string;
  time: string;
  mins: number;
  start: number | null;
  by: string;
  subs: string[];
  done: boolean;
  doneAt: string;
  note: string;
  started: number;
  /** How long it really took on the night, in minutes (0 when not timed). */
  took: number;
}
/** The plan's program items in time order (an overnight program runs on past midnight). */
export function program(tree: Tree): {
  items: ProgramItem[];
  teams: { title: string; lead: string; members: { name: string; extra: string }[] }[];
  total: number;
} {
  const order = tree.walk();
  const items = order
    .map((id, ix) => [tree.byId.get(id)!, ix] as const)
    .filter(([c]) => c.type === 'program')
    .map(([c, ix]) => {
      const P = named(c);
      const subs: string[] = [];
      if (P.length > 1)
        subs.push(
          `With ${P.slice(1)
            .map((p) => p.name)
            .join(', ')}`,
        );
      if (c.d.guest) subs.push(`Guest: ${c.d.guest}`);
      if (c.d.translator) subs.push(`Translation${c.d.language ? `: ${c.d.language}` : ''}`);
      if (c.d.standIn) subs.push(`Stand-in: ${c.d.standIn}`);
      const { start, end } = tree.times(c);
      return {
        ix,
        id: c.id,
        title: c.title,
        time: start ? (end ? `${start} – ${end}` : start) : '',
        mins: duration({ time: start, d: { end, mins: c.d.mins } }),
        start: minutesOf(start),
        by: P[0]?.name ?? '',
        subs,
        done: c.done,
        doneAt: c.doneTime ?? '',
        note: String(c.d.runNote ?? ''),
        started: num(c.d.startedAt),
        took: num(c.d.took),
      };
    });
  const night =
    items.some((i) => i.start !== null && i.start >= 1080) && items.some((i) => i.start !== null && i.start < 360);
  const key = (i: (typeof items)[number]) =>
    i.start === null ? 1e9 : night && i.start < 720 ? i.start + 1440 : i.start;
  items.sort((a, b) => key(a) - key(b) || a.ix - b.ix);
  const teams = order
    .map((id) => tree.byId.get(id)!)
    .filter((c) => c.type !== 'person' && tree.kids(c.id).some((k) => tree.byId.get(k)!.type === 'person'))
    .map((c) => ({
      title: c.title,
      lead: named(c)[0]?.name ?? '',
      members: tree
        .kids(c.id)
        .map((k) => tree.byId.get(k)!)
        .filter((m) => m.type === 'person')
        .map((m) => ({
          name: m.title,
          extra: [m.d.duty, span(m.d.shiftStart, m.d.shiftEnd)].filter(Boolean).join(', '),
        })),
    }));
  return {
    items: items.map(({ ix: _ix, ...i }) => i),
    teams,
    total: items.reduce((a, i) => a + i.mins, 0),
  };
}

// ---- Asking people whether they are coming ----------------------------------------------------

/** What this person answered on a card about coming; null when the card does not ask them. */
export function answerOf(c: Card, personId: string): string | null {
  if (!hasPeople(c.type)) return c.d.personId === personId ? String(c.d.confirmed ?? '') : null;
  const p = attendOn(c) ? c.people.find((x) => x.personId === personId) : undefined;
  return p ? p.confirmed : null;
}

/** What this person said about taking a card on (not about being there); null when it is not theirs to say. */
export function takeOf(c: Card, personId: string): string | null {
  // Only where whoever keeps the card asked for an answer first (most jobs are agreed face to face).
  if (!hasPeople(c.type) || attendOn(c) || c.d.askFirst !== true) return null;
  return c.people.find((x) => x.personId === personId)?.confirmed ?? null;
}

// ---- Who has a job at an event, for those at the door -----------------------------------------

/** Each person on the roll with a card still to do, and what it is (job names only, never costs). */
export function doorJobs(tree: Tree): Record<string, string> {
  const by: Record<string, string[]> = {};
  for (const id of tree.walk()) {
    const c = tree.byId.get(id)!;
    if (c.done) continue;
    for (const x of namesOn(c)) {
      if (!x.personId || x.role === 'Stand-in') continue;
      const what = hasPeople(c.type) ? c.title : (tree.path(id).at(-1)?.title ?? c.title);
      const mine = (by[x.personId] ??= []);
      if (!mine.includes(what)) mine.push(what);
    }
  }
  return Object.fromEntries(
    Object.entries(by)
      .slice(0, 80)
      .map(([k, v]) => [k, v.join('; ').slice(0, 80)]),
  );
}

// ---- Places people can take on a card ("we need 4 to cook") -----------------------------------

/** How many more people the card asks for (0 when it asks for none, or is full or done). */
export function placesLeft(c: Card): number {
  if (c.done || !hasPeople(c.type)) return 0;
  // (Someone on the roll counts even where their name cannot be read by the person looking.)
  const on = c.people.filter((p) => p.personId || normName(p.name)).length;
  return Math.max(0, Math.floor(num(c.d.need)) - on);
}
/** A message to pass round: what is needed, when, and how to take a place. */
export function wantedText(c: Card, plan: { title: string; date: string | null }, left: number): string {
  return [
    `We need ${left} more ${left === 1 ? 'person' : 'people'} for ${c.title} at ${plan.title}${
      plan.date ? ` (${longDate(plan.date)})` : ''
    }.`,
    'To take a place: open the HMMI app, go to Planner, and tap “Take a place” under Help wanted. Or reply to this message. – HMMI',
  ].join('\n');
}

// ---- A short list inside a card (things to pack, steps to take) -------------------------------

export interface ListItem {
  t: string;
  done: boolean;
}
/** The card's list: kept as lines of text, "[x] " before one that is ticked. */
export function listOf(c: Pick<Card, 'd'>): ListItem[] {
  return String(c.d.list ?? '')
    .split('\n')
    .map((l) => ({ done: l.startsWith('[x] '), t: l.replace(/^\[[x ]\] /, '').trim() }))
    .filter((i) => i.t);
}
export const listText = (items: ListItem[]) =>
  items
    .filter((i) => i.t.trim())
    .slice(0, 40)
    .map((i) => `${i.done ? '[x]' : '[ ]'} ${i.t.trim().slice(0, 120)}`)
    .join('\n');

// ---- Checking how each person's jobs are going ------------------------------------------------

export interface Owner {
  key: string;
  name: string;
  personId: string | null;
  jobs: { id: string; title: string; due: string; late: boolean; stuck: boolean }[];
}
/** Everyone with a card still to do, and their cards (the soonest first). */
export function owners(tree: Tree, today: string): Owner[] {
  const by = new Map<string, Owner>();
  for (const id of tree.walk()) {
    const c = tree.byId.get(id)!;
    if (c.done || !tree.perm(id).see) continue;
    for (const x of namesOn(c)) {
      if (x.role === 'Stand-in' || x.role === 'Helping') continue;
      // A speaker or person card not yet given to anyone ("Guest speaker") is nobody to ask.
      if (!hasPeople(c.type) && !x.personId && !c.d.phone) continue;
      const key = x.personId ?? x.key;
      const o = by.get(key) ?? { key, name: x.name, personId: x.personId, jobs: [] };
      const late = overdueSince(c, tree, today);
      o.jobs.push({
        id,
        title: hasPeople(c.type) ? c.title : (tree.path(id).at(-1)?.title ?? c.title),
        due: late || (liveDates(c, tree).find((d) => !d.own && d.date >= today)?.date ?? ''),
        late: !!late,
        stuck: !!c.d.stuck,
      });
      by.set(key, o);
    }
  }
  return [...by.values()]
    .map((o) => ({ ...o, jobs: o.jobs.sort((a, b) => (a.due || '9').localeCompare(b.due || '9')) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
/** One message asking how a person's jobs are going. */
export function checkText(o: Pick<Owner, 'name' | 'jobs'>, plan: { title: string; date: string | null }): string {
  return [
    `Hello ${firstName(o.name)}. A quick check on your ${o.jobs.length === 1 ? 'job' : 'jobs'} for ${plan.title}${
      plan.date ? ` (${longDate(plan.date)})` : ''
    }:`,
    ...o.jobs.map((j) => `• ${j.title}${j.due ? `, ${j.late ? 'was due' : 'due'} ${longDate(j.due)}` : ''}`),
    '',
    'Is it on track? Please reply “On track”, or “Stuck” and what is in the way. – HMMI',
  ].join('\n');
}

// ---- Copying an event for next time -----------------------------------------------------------

const ONCE = ['startedAt', 'took', 'runNote', 'stuck', 'stuckNote', 'sent', 'collected', 'confirmed', 'designOk'];
/** A card as it starts again in a copy: nothing done, said or paid; its dates moved by `days`. */
export function freshCopy(c: Card, days: number): Card {
  const move = (v: unknown) => (typeof v === 'string' && ISO.test(v) ? shiftDate(v, days) : v);
  const d: Values = {};
  for (const [k, v] of Object.entries(c.d)) if (!ONCE.includes(k)) d[k] = move(v) as Values[string];
  if (d.list) d.list = listText(listOf({ d }).map((i) => ({ ...i, done: false })));
  // What was learned stays as it was written, marked as from last time.
  const review = !!c.d.review;
  if (review) d.last = true;
  return {
    ...c,
    d,
    people: c.people.map((p) => ({ ...p, confirmed: '' })),
    done: review,
    started: false,
    doneTime: null,
    paid: 0,
    due: c.due ? shiftDate(c.due, days) : null,
    requestId: null,
    status: null,
  };
}
function shiftDate(d: string, days: number): string {
  return new Date(Date.parse(`${d}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
}

/** One of a person's own cards, as Home and the morning reminder show it. */
export interface MyJob {
  title: string;
  plan: string;
  /** Asked whether they will be there, and not yet answered. */
  ask: boolean;
  /** A date that has gone by ('' when none has). */
  late: string;
  /** Its next date, or the event's. */
  next: string;
}
export function jobsOf(
  tree: Tree,
  plan: { title: string; kind: string; date: string },
  personId: string,
  today: string,
): MyJob[] {
  return tree.cards
    .filter((c) => !c.done && tree.perm(c.id).see && namesOn(c).some((x) => x.personId === personId))
    .map((c) => {
      const said = answerOf(c, personId);
      return {
        title: hasPeople(c.type) ? c.title : (tree.path(c.id).at(-1)?.title ?? c.title),
        plan: plan.title,
        ask: said === '' || said === 'Awaiting reply',
        late: overdueSince(c, tree, today),
        next: liveDates(c, tree).find((x) => x.date >= today)?.date ?? (plan.kind === 'event' ? plan.date : ''),
      };
    });
}

export interface AskJob {
  id: string;
  /** What they are down for, with its time. */
  text: string;
  /** What they said; null when the card does not ask. */
  said: string | null;
}
export interface Ask {
  key: string;
  name: string;
  personId: string | null;
  jobs: AskJob[];
  /** Cards they have not yet said yes or no to. */
  open: number;
}
/** Everyone on the cards of an event who is asked to be there, with all their jobs together. */
export function asks(tree: Tree): Ask[] {
  const by = new Map<string, Ask>();
  // Typed by name on one card and chosen from the roll on another: the same person.
  const ids = new Map(
    tree.cards.flatMap((c) => namesOn(c).flatMap((x) => (x.personId ? [[x.key, x.personId] as const] : []))),
  );
  for (const id of tree.walk()) {
    const c = tree.byId.get(id)!;
    if (c.done || !tree.perm(id).see) continue;
    const up = tree.path(id).at(-1)?.title ?? '';
    for (const x of namesOn(c)) {
      // The person taking it if the first is away is not asked to be there for it.
      if (x.role === 'Stand-in') continue;
      const own = !hasPeople(c.type);
      const said = own
        ? String(c.d.confirmed ?? '')
        : attendOn(c)
          ? (named(c).find((p) => normName(p.name) === x.key)?.confirmed ?? '')
          : null;
      const t = c.type === 'program' ? tree.times(c) : { start: String(c.d.shiftStart ?? ''), end: '' };
      const what = own ? [up, c.d.duty || c.d.topic].filter(Boolean).join(': ') || x.role : c.title;
      const personId = x.personId ?? ids.get(x.key) ?? null;
      const key = personId ?? x.key;
      const a = by.get(key) ?? { key, name: x.name, personId, jobs: [], open: 0 };
      a.jobs.push({
        id,
        said,
        text: [what, t.start && (t.end ? `${t.start}–${t.end}` : t.start), x.role === 'Helping' ? 'helping' : '']
          .filter(Boolean)
          .join(', '),
      });
      if (said === '' || said === 'Awaiting reply') a.open++;
      by.set(key, a);
    }
  }
  return [...by.values()]
    .filter((a) => a.jobs.some((j) => j.said !== null))
    .sort((a, b) => a.name.localeCompare(b.name));
}
/** One message for all of a person's jobs. */
export function askText(
  a: Pick<Ask, 'name' | 'jobs'>,
  plan: { title: string; date: string; startTime: string | null; location: string | null },
): string {
  const day = /^\d{4}-\d\d-\d\d$/.test(plan.date)
    ? new Date(`${plan.date}T12:00:00Z`).toLocaleDateString('en-GB', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        timeZone: 'UTC',
      })
    : '';
  const when = [day && `on ${day}`, plan.startTime && `at ${plan.startTime}`].filter(Boolean).join(' ');
  return [
    `Hello ${firstName(a.name)}. You are down to help with ${plan.title}${when ? ` ${when}` : ''}${plan.location ? ` (${plan.location})` : ''}:`,
    ...a.jobs.map((j) => `• ${j.text}`),
    '',
    'Will you be there? Please reply Yes or No. – HMMI',
  ].join('\n');
}

/** What to write for a card: the task's fields, with the cost and who is on it kept in step. */
export function taskFields(c: Card): Record<string, unknown> {
  const people = hasPeople(c.type) ? c.people.filter((p) => normName(p.name) || p.personId) : [];
  const d: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(c.d))
    if (v !== undefined && v !== '' && k !== 'due' && !(k === 'start' && c.type === 'program')) d[k] = v;
  const cost = Math.round(costOf(c) * 100) / 100;
  return {
    title: c.title.trim().slice(0, 200),
    type: c.type,
    d,
    people: people.map((p) => ({
      id: p.id,
      personId: p.personId,
      name: p.name.slice(0, 120),
      confirmed: p.confirmed,
      needsT: p.needsT,
      tAmt: p.tAmt,
    })),
    // Who the card is theirs to tick and confirm: the people on it, or the person it is.
    whoIds: hasPeople(c.type)
      ? people.filter((p) => p.personId).map((p) => p.personId)
      : typeof c.d.personId === 'string' && c.d.personId
        ? [c.d.personId]
        : [],
    whoOthers: people.filter((p) => !p.personId).map((p) => p.name.slice(0, 120)),
    budget: cost > 0 ? cost : null,
    due: typeof c.due === 'string' && c.due ? c.due : null,
    time: c.time || null,
    started: c.started,
    confirmed: named(c).length > 0 && named(c).every((p) => p.confirmed === 'Yes'),
  };
}

/** The cards a card can be put inside, in tree order: not itself, nor anything already in it. */
export function moveTargets(tree: Tree, id: string): { card: Card; depth: number }[] {
  const inside = new Set([id, ...tree.walkRaw(id)]);
  return tree
    .walkRaw()
    .filter((k) => !inside.has(k))
    .map((k) => ({ card: tree.byId.get(k)!, depth: tree.path(k).length }));
}
/** Why a card has to stay where it is (its money was asked for with the card above it), or ''. */
export function moveBlocked(tree: Tree, id: string, parentId: string | null): string {
  if (!(tree.roll(id).cost > 0)) return '';
  const stay = new Set(parentId ? [parentId, ...tree.path(parentId).map((c) => c.id)] : []);
  const left = tree.path(id).find((c) => !stay.has(c.id) && (tree.treasury.requested[c.id] ?? 0) > 0);
  return left ? `The money asked for on “${left.title}” includes this card, so it stays inside it.` : '';
}
/**
 * Puts a card at a place (0 first) among the cards of a parent (null: the top level), and says
 * which cards change. Impossible moves (into itself) change nothing.
 */
export function placeCard(
  tree: Tree,
  id: string,
  parentId: string | null,
  at: number,
): { id: string; order: number; parentId: string | null }[] {
  const c = tree.byId.get(id);
  if (!c || (parentId && (!tree.byId.has(parentId) || parentId === id || tree.walkRaw(id).includes(parentId))))
    return [];
  const list = tree.kidsRaw(parentId ?? '').filter((k) => k !== id);
  list.splice(Math.max(0, Math.min(at, list.length)), 0, id);
  return list
    .map((k, i) => ({ id: k, order: (i + 1) * 10, parentId: k === id ? parentId : tree.byId.get(k)!.parentId }))
    .filter((x) => x.order !== tree.byId.get(x.id)!.order || x.parentId !== tree.byId.get(x.id)!.parentId);
}
