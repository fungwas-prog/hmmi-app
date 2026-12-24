/** Links that open the app at one event or one card, for messages. Part of the Planner (see shared/cards.ts). */
import { APP_URL } from '../messages.js';

/** What an id looks like (nothing else is taken from a link). */
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The address that opens the app at this event, or at this card of it. */
export function cardLink(planId: string, cardId?: string | null, origin: string = APP_URL): string {
  const q = new URLSearchParams({ tab: 'planner', plan: planId });
  if (cardId) q.set('card', cardId);
  return `${origin}/?${q}`;
}

/** A message with the link on a line of its own at the end. */
export const withLink = (text: string, link: string) => `${text}\nOpen it in the app: ${link}`;

/** The event and card a link asks for: only from a link to the Planner, and only what looks like an id. */
export function linkTarget(search: string): { plan: string; card: string | null } | null {
  const q = new URLSearchParams(search);
  const plan = q.get('plan') ?? '';
  const card = q.get('card') ?? '';
  if (q.get('tab') !== 'planner' || !ID.test(plan)) return null;
  return { plan, card: ID.test(card) ? card : null };
}
