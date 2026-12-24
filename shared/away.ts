/** When people have said they are away ("I'm away", kept under away/<personId>), read by any page. */
export interface Away {
  from: string;
  to: string;
}
const TIME = /^(\d{4}-\d\d-\d\d)\/(\d{4}-\d\d-\d\d)$/;

/** A person's times away, from their record (the first in from/to, any others in `also`). */
export function awayTimes(doc: { from?: unknown; to?: unknown; also?: unknown } | undefined): Away[] {
  if (!doc) return [];
  const out: Away[] = [];
  if (typeof doc.from === 'string' && typeof doc.to === 'string') out.push({ from: doc.from, to: doc.to });
  for (const x of Array.isArray(doc.also) ? doc.also : []) {
    const m = TIME.exec(String(x));
    if (m) out.push({ from: m[1]!, to: m[2]! });
  }
  return out;
}
/** The time away that covers a day (undefined when they are here). */
export const awayOn = (times: readonly Away[] | undefined, date: string | null | undefined): Away | undefined =>
  date ? times?.find((t) => t.from <= date && date <= t.to) : undefined;
/** The time away that touches any day from `from` to `to` (a week of the Register). */
export const awayIn = (times: readonly Away[] | undefined, from: string, to: string): Away | undefined =>
  times?.find((t) => t.from <= to && t.to >= from);
