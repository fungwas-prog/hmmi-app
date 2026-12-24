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
