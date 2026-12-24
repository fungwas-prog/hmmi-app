// What the duty rota is suggested from: the department lists, and who served before.
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { suggestRota, type PastRota } from '../../shared/rota';
import { awayOn } from '../../shared/away';
import { loadAway } from './data/away';
import { getDb } from './firebase';

/** Names for the duties not yet set, for this service (see shared/rota.ts). */
export async function lookUpRota(date: string, meeting: string, set: Record<string, string>) {
  const db = await getDb();
  const [rotas, preached, depts, roster, people] = await Promise.all([
    getDocs(query(collection(db, 'duties'), where('date', '<', date), orderBy('date', 'desc'), limit(40))),
    getDocs(query(collection(db, 'serviceNotes'), where('date', '<', date), orderBy('date', 'desc'), limit(40))),
    getDocs(collection(db, 'departments')),
    getDocs(query(collection(db, 'roster'), where('active', '==', true))),
    getDocs(collection(db, 'people')),
  ]);
  const past = new Map<string, PastRota>();
  for (const d of rotas.docs)
    if (d.get('meeting') === meeting) past.set(d.get('date'), { date: d.get('date'), duties: { ...d.get('duties') } });
  // Who preached is in the service notes too.
  for (const d of preached.docs) {
    const who = String(d.get('preacher') ?? '').trim();
    if (d.get('service') !== meeting || !who) continue;
    const r: PastRota = past.get(d.get('date')) ?? { date: d.get('date'), duties: {} };
    r.duties.Preacher ??= who;
    past.set(r.date, r);
  }
  const name = new Map(people.docs.map((p) => [p.id, String(p.get('name') ?? '')]));
  const dept = new Map(depts.docs.map((d) => [d.id, String(d.get('name') ?? '')]));
  const lists: Record<string, string[]> = {};
  const away = await loadAway();
  for (const r of roster.docs) {
    // Someone who has said they are away that day is not suggested.
    if (awayOn(away[r.get('personId')], date)) continue;
    const n = name.get(r.get('personId'));
    // Those on every department because of their office are not on its rota.
    if (n && !/^ex/i.test(String(r.get('role') ?? ''))) (lists[dept.get(r.get('deptId')) ?? ''] ??= []).push(n);
  }
  return suggestRota([...past.values()], lists, set);
}

/** The church's departments, and those this person serves in themselves. */
export async function departmentsFor(personId: string): Promise<{ all: string[]; mine: string[] }> {
  const db = await getDb();
  const [d, r] = await Promise.all([
    getDocs(collection(db, 'departments')),
    getDocs(query(collection(db, 'roster'), where('personId', '==', personId))),
  ]);
  const names = new Map(d.docs.map((x) => [x.id, String(x.get('name') ?? '')]));
  const mine = r.docs
    .filter((x) => x.get('active') !== false && !/^ex/i.test(String(x.get('role') ?? '')))
    .map((x) => names.get(x.get('deptId')) ?? '');
  return { all: [...names.values()].filter(Boolean).sort(), mine: [...new Set(mine)].filter(Boolean) };
}
