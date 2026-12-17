// How the Planner's parts move between each other.
export interface Nav {
  isOpen(key: string): boolean;
  toggle(key: string): void;
  /** A card's details page (no card: the event or project itself). */
  details(planId: string, cardId: string | null): void;
  /** The blockers under a card (or the whole plan). */
  blockers(planId: string, cardId: string | null): void;
  /** Every card a person is on. */
  who(name: string): void;
}

import type { Tree } from '../../../shared/cards';
import type { PlanDoc } from '../../../shared/planner';
import type { Access } from '../../lib/data/cards.svelte';
/** A plan with its cards and what this person may do there. */
export interface Entry {
  plan: PlanDoc;
  tree: Tree;
  access: Access;
}
