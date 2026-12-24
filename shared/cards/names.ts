/** Names: telling the same person apart from another, however the name was typed, and guessing a card’s type from its name. Part of the Planner (see shared/cards.ts). */
import type { CardType } from './model.js';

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
