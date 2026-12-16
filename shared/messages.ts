/** After a service: thank those who came, or check on members who did not (Version 55's Messages). */
import { callName } from './duplicates.js';

export type Audience = 'came' | 'missed';

export const CHURCH = 'HMMI';

export const TEMPLATES: Record<Audience, string> = {
  came: 'Dear {name}, thank you for worshipping with us at the {service} today. God bless you and see you next week! – {church}',
  missed:
    'Dear {name}, we missed you at the {service} today. We hope all is well with you, and we are praying for you. – {church}',
};

/** The message for one person: {name} is their first name, {service} the service, {church} the church. */
export function fill(template: string, fullName: string, service: string, church = CHURCH): string {
  const first = callName(fullName) || 'friend';
  return template
    .replace(/\{name\}/g, first)
    .replace(/\{service\}/g, service)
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
