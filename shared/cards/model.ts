/** The card itself: its types and their details, the people on it, and how a stored task is read as a card. Part of the Planner (see shared/cards.ts). */
import type { PlanTask } from '../planner.js';
import { type CardTeam, teamFrom } from './teams.js';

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
export const NEEDS_OWNER = new Set<CardType>(['hire', 'purchase', 'works', 'advertising', 'refreshments', 'permit']);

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
