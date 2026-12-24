/** Writing a card: the fields to store, and moving a card among the others. Part of the Planner (see shared/cards.ts). */
import { type Card, hasPeople } from './model.js';
import { normName } from './names.js';
import { costOf, named, Tree } from './tree.js';

/** What to write for a card: the task's fields, with the cost and who is on it kept in step. */
export function taskFields(c: Card): Record<string, unknown> {
  const people = hasPeople(c.type) ? c.people.filter((p) => normName(p.name) || p.personId) : [];
  const d: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(c.d))
    if (v !== undefined && v !== '' && k !== 'due' && !(k === 'start' && c.type === 'program')) d[k] = v;
  const cost = Math.round(costOf(c) * 100) / 100;
  return {
    title: c.title.trim().slice(0, 200),
    type: c.type,
    d,
    people: people.map((p) => ({
      id: p.id,
      personId: p.personId,
      name: p.name.slice(0, 120),
      confirmed: p.confirmed,
      needsT: p.needsT,
      tAmt: p.tAmt,
    })),
    // Who the card is theirs to tick and confirm: the people on it, or the person it is.
    whoIds: hasPeople(c.type)
      ? people.filter((p) => p.personId).map((p) => p.personId)
      : typeof c.d.personId === 'string' && c.d.personId
        ? [c.d.personId]
        : [],
    whoOthers: people.filter((p) => !p.personId).map((p) => p.name.slice(0, 120)),
    budget: cost > 0 ? cost : null,
    due: typeof c.due === 'string' && c.due ? c.due : null,
    time: c.time || null,
    started: c.started,
    confirmed: named(c).length > 0 && named(c).every((p) => p.confirmed === 'Yes'),
  };
}

/** The cards a card can be put inside, in tree order: not itself, nor anything already in it. */
export function moveTargets(tree: Tree, id: string): { card: Card; depth: number }[] {
  const inside = new Set([id, ...tree.walkRaw(id)]);
  return tree
    .walkRaw()
    .filter((k) => !inside.has(k))
    .map((k) => ({ card: tree.byId.get(k)!, depth: tree.path(k).length }));
}
/** Why a card has to stay where it is (its money was asked for with the card above it), or ''. */
export function moveBlocked(tree: Tree, id: string, parentId: string | null): string {
  if (!(tree.roll(id).cost > 0)) return '';
  const stay = new Set(parentId ? [parentId, ...tree.path(parentId).map((c) => c.id)] : []);
  const left = tree.path(id).find((c) => !stay.has(c.id) && (tree.treasury.requested[c.id] ?? 0) > 0);
  return left ? `The money asked for on “${left.title}” includes this card, so it stays inside it.` : '';
}
/**
 * Puts a card at a place (0 first) among the cards of a parent (null: the top level), and says
 * which cards change. Impossible moves (into itself) change nothing.
 */
export function placeCard(
  tree: Tree,
  id: string,
  parentId: string | null,
  at: number,
): { id: string; order: number; parentId: string | null }[] {
  const c = tree.byId.get(id);
  if (!c || (parentId && (!tree.byId.has(parentId) || parentId === id || tree.walkRaw(id).includes(parentId))))
    return [];
  const list = tree.kidsRaw(parentId ?? '').filter((k) => k !== id);
  list.splice(Math.max(0, Math.min(at, list.length)), 0, id);
  return list
    .map((k, i) => ({ id: k, order: (i + 1) * 10, parentId: k === id ? parentId : tree.byId.get(k)!.parentId }))
    .filter((x) => x.order !== tree.byId.get(x.id)!.order || x.parentId !== tree.byId.get(x.id)!.parentId);
}
