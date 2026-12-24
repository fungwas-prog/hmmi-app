import { cardLink, withLink } from '../../shared/cards';
import { APP_URL } from '../../shared/messages';
import { testCopy } from './invite';

/**
 * A message with a link that opens the app at this event, or at this card of it. (On the test
 * copy the link stays on the test copy.)
 */
export const linked = (text: string, planId: string, cardId?: string | null) =>
  withLink(text, cardLink(planId, cardId, testCopy ? location.origin : APP_URL));
