/** After a service: thank those who came, or check on members who did not (Version 55's Messages). */
import { callName } from './duplicates.js';

export type Audience = 'came' | 'missed' | 'birthday';

export const CHURCH = 'HMMI';

export const TEMPLATES: Record<Audience, string> = {
  came: 'Dear {name}, thank you for worshipping with us at the {service} {day}. God bless you and see you next week! – {church}',
  missed:
    'Dear {name}, we missed you at the {service} {day}. We hope all is well with you, and we are praying for you. – {church}',
  birthday:
    'Happy birthday, {name}! May the Lord bless you and keep you in the year ahead. With love from your church family. – {church}',
};

/** Whose birthday falls in the seven days from `today` (md is "MM-DD"), the soonest first. */
export function birthdaysSoon<T extends { md: string }>(all: readonly T[], today: string): (T & { date: string })[] {
  const out: (T & { date: string })[] = [];
  for (let i = 0; i < 7; i++) {
    const date = new Date(Date.parse(`${today}T12:00:00Z`) + i * 86400000).toISOString().slice(0, 10);
    for (const b of all) if (b.md === date.slice(5)) out.push({ ...b, date });
  }
  return out;
}

/** The message for one person: {name} is their first name, {service} the service, {day} "today" or "on Saturday". */
export function fill(template: string, fullName: string, service: string, day = 'today', church = CHURCH): string {
  const first = callName(fullName) || 'friend';
  return template
    .replace(/\{name\}/g, first)
    .replace(/\{service\}/g, service)
    .replace(/\{day\}/g, day)
    .replace(/\{church\}/g, church);
}

/** One message to one person for one service: sending twice is the same record. */
export const messageId = (serviceId: string, personId: string, channel = 'whatsapp') =>
  `${serviceId}_${personId}_${channel}`;

/** A WhatsApp link to a Zambian phone number, with the message ready; null without a number. */
export function whatsApp(phone: string | null, text: string): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length < 9) return null;
  return `https://wa.me/260${digits.slice(-9)}?text=${encodeURIComponent(text)}`;
}

/** "today", "on Saturday" within the last week, or "on 5 December". */
export function dayWords(date: string, today: string): string {
  if (date === today) return 'today';
  const d = new Date(`${date}T12:00:00Z`);
  const ago = (Date.parse(`${today}T12:00:00Z`) - d.getTime()) / 86_400_000;
  return ago > 0 && ago < 7
    ? `on ${d.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })}`
    : `on ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })}`;
}

/** Whether a record still needs a phone number (a child in a family is reached through the parents). */
export const needsPhone = (p: { phone: string | null; familyRole?: string | null }) =>
  p.familyRole !== 'child' && !whatsApp(p.phone, '');

export const APP_URL = 'https://hmmi-activity-book.web.app';

/** The invitation to the app: the link and the steps, for the account the church has for them. */
export function inviteText(fullName: string, email: string, url = APP_URL): string {
  return [
    `Dear ${callName(fullName) || 'friend'}, you are invited to the ${CHURCH} church app: Bible, hymns, church news and more.`,
    '',
    `1. Open ${url} on your phone.`,
    `2. Tap "Sign in with Google" and choose ${email}`,
    '3. To keep it on your phone, open the browser menu and tap "Add to Home screen" (iPhone: Share, then "Add to Home Screen").',
    '',
    `If it does not open for you, reply here and we will help. – ${CHURCH}`,
  ].join('\n');
}

/** WhatsApp with the invitation ready: to their number, or to pick them from the contacts when we have none. */
export const inviteLink = (fullName: string, phone: string | null, email: string, url = APP_URL) => {
  const text = inviteText(fullName, email, url);
  return whatsApp(phone, text) ?? `https://wa.me/?text=${encodeURIComponent(text)}`;
};

// ---- A thank-you that fits the person and the gathering ---------------------------------------

/** What sort of gathering it was, which changes what one is thanked for. */
export type Gathering = 'service' | 'overnight' | 'work' | 'event';

/** Told from its name (and its hours): a night of prayer, a day of work at church, or another event. */
export function gatheringOf(
  name: string,
  opts: { regular?: boolean; startTime?: string | null; endTime?: string | null } = {},
): Gathering {
  if (opts.regular) return 'service';
  const n = name.toLowerCase();
  if (/overnight|all[- ]?night|cross[- ]?over|vigil|watch[- ]?night/.test(n)) return 'overnight';
  if (opts.startTime && opts.endTime && opts.endTime < opts.startTime) return 'overnight';
  if (/clean|work|piling|brick|paint|build|repair|slash|dig|plant|sweep|fix|renovat|construct|labou?r/.test(n))
    return 'work';
  return 'event';
}

/** What is known of one person at this gathering. */
export interface ThanksFacts {
  /** Their record's id (the wording is chosen by it, so two people do not get the same words). */
  id: string;
  name: string;
  /** Not a member of the church. */
  visitor: boolean;
  /** No earlier attendance on record. */
  firstTime: boolean;
  /** Whole weeks since they were last here, when it is three or more; else 0. */
  weeksAway: number;
  /** The job they had at it ("Sound desk"), or ''. */
  job: string;
}
export interface ThanksContext {
  service: string;
  /** "today", "on Saturday" (see dayWords). */
  day: string;
  kind: Gathering;
  /** The next regular meeting, to be invited to: "Sabbath Service on Saturday"; '' for none. */
  next: string;
  church?: string;
}

const OPEN: Record<Gathering, string[]> = {
  service: [
    'thank you for worshipping with us at the {service} {day}.',
    'it was good to worship with you at the {service} {day}.',
    'thank you for being with us at the {service} {day}.',
  ],
  overnight: [
    'thank you for watching and praying through the night with us at the {service}.',
    'thank you for staying through the night with us at the {service}.',
  ],
  work: [
    'thank you for giving your time and strength at the {service} {day}.',
    'thank you for coming to help at the {service} {day}. The work went further because you were there.',
  ],
  event: [
    'thank you for joining us at the {service} {day}.',
    'it was good to have you with us at the {service} {day}.',
  ],
};

/** A number from a text, the same every time (to choose a wording). */
function pick(seed: string, n: number): number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return n ? h % n : 0;
}

/** Why this person's message reads as it does, for whoever is sending it ('' for the usual one). */
export function thanksWhy(f: ThanksFacts): string {
  const why: string[] = [];
  if (f.visitor && f.firstTime) why.push('First visit');
  else if (f.visitor) why.push('Visitor, here before');
  else if (f.firstTime) why.push('First time on record');
  else if (f.weeksAway >= 3) why.push(`Back after ${f.weeksAway} weeks`);
  if (f.job) why.push(`Served: ${f.job}`);
  return why.join(' · ');
}

/**
 * The thank-you for one person: what they came to, a line for what is particular to them (a
 * first visit, back after a while, a job they did), and an invitation to the next meeting.
 */
export function thanks(f: ThanksFacts, c: ThanksContext): string {
  const first = callName(f.name) || 'friend';
  const seed = `${f.id}|${c.service}`;
  const lines = OPEN[c.kind];
  const open = lines[pick(seed, lines.length)]!.replace('{service}', c.service).replace(
    ' {day}',
    c.day ? ` ${c.day}` : '',
  );
  const own: string[] = [];
  if (f.visitor && f.firstTime)
    own.push('It was a joy to have you with us for the first time. You are welcome any time: this is your home too.');
  else if (f.visitor) own.push('It is a joy to see you with us again.');
  else if (f.weeksAway >= 3) own.push('It was so good to see you again; we have missed you.');
  if (f.job) own.push(`Thank you as well for serving: ${f.job}.`);
  const close = c.next
    ? [`We look forward to seeing you at the ${c.next}.`, `See you at the ${c.next}.`][pick(`${seed}|n`, 2)]!
    : '';
  return [`Dear ${first}, ${open}`, ...own, close, `God bless you. – ${c.church ?? CHURCH}`].filter(Boolean).join(' ');
}

/** Until when ushers may send thank-you messages (a time in ms), or 0: from the settings record. */
export function usherMessagesUntil(until: unknown, now: number): number {
  const ms =
    until && typeof (until as { toMillis?: unknown }).toMillis === 'function'
      ? (until as { toMillis(): number }).toMillis()
      : typeof until === 'number'
        ? until
        : 0;
  return ms > now ? ms : 0;
}
