/** After a service: thank those who came, or check on members who did not (Version 55's Messages). */

export type Audience = 'came' | 'missed';

export const CHURCH = 'HMMI';

export const TEMPLATES: Record<Audience, string> = {
  came: 'Dear {name}, thank you for worshipping with us at the {service} today. God bless you and see you next week! – {church}',
  missed:
    'Dear {name}, we missed you at the {service} today. We hope all is well with you, and we are praying for you. – {church}',
};

/** The message for one person: {name} is their first name, {service} the service, {church} the church. */
export function fill(template: string, fullName: string, service: string, church = CHURCH): string {
  const first = fullName.trim().split(/\s+/)[0] || 'friend';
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

/** The church's Gmail, which sends the app's emails (its app password is the GMAIL_APP_PASSWORD secret). */
export const CHURCH_EMAIL = 'heavenlymessengersministries@gmail.com';

export interface EmailRequest {
  serviceId: string;
  serviceName: string;
  audience: Audience;
  template: string;
  personIds: string[];
}

/** Checks a request to email a service's list; null when it is not one. */
export function parseEmailRequest(v: unknown): EmailRequest | null {
  const r = (v ?? {}) as Record<string, unknown>;
  const ok =
    typeof r.serviceId === 'string' &&
    /^\d{4}-\d{2}-\d{2}~[a-z0-9-]{1,48}$/.test(r.serviceId) &&
    typeof r.serviceName === 'string' &&
    r.serviceName.length > 0 &&
    r.serviceName.length <= 80 &&
    (r.audience === 'came' || r.audience === 'missed') &&
    typeof r.template === 'string' &&
    r.template.trim().length > 0 &&
    r.template.length <= 1000 &&
    Array.isArray(r.personIds) &&
    r.personIds.length > 0 &&
    r.personIds.length <= 400 &&
    r.personIds.every((p) => typeof p === 'string' && /^[\w-]{1,64}$/.test(p));
  if (!ok) return null;
  return {
    serviceId: r.serviceId as string,
    serviceName: r.serviceName as string,
    audience: r.audience as Audience,
    template: r.template as string,
    personIds: [...new Set(r.personIds as string[])],
  };
}

/** A plain email address, as people type them. */
export const isEmail = (s: unknown): s is string =>
  typeof s === 'string' && /^[^\s@<>,;]+@[^\s@<>,;]+\.[a-z]{2,}$/i.test(s.trim());
