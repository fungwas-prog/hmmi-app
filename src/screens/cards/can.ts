// What the person looking may do with a card, in one place (the rules check the same).
import type { Card, Tree } from '../../../shared/cards';
import type { PlanDoc } from '../../../shared/planner';
import type { Access, CardsData } from '../../lib/data/cards.svelte';

export interface Can {
  /** Changes everything on it: keeps the plan, or this item's team. */
  full: boolean;
  /** Named on it (and on the event's team). */
  mine: boolean;
  /** Fills in its details. */
  edit: boolean;
  /** Sees its costs. */
  money: boolean;
  tick: boolean;
}
export function can(data: CardsData, plan: PlanDoc, tree: Tree, access: Access, c: Card): Can {
  const named = c.people.some((p) => p.personId === data.me) || (!!data.me && c.d.personId === data.me);
  const mine = c.people.some((p) => p.personId === data.me) && data.me in plan.members;
  const full = access.edit || c.editIds.includes(data.me);
  return {
    full,
    mine,
    edit: full || (access.limited ? tree.perm(c.id).edit : mine),
    money: access.money && tree.moneyOn(c.id),
    tick: full || (access.limited ? tree.perm(c.id).edit : named) || (access.program && c.type === 'program'),
  };
}
