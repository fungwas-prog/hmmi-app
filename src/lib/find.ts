/** What the app-wide search reads: the roll and money by number. Rules decide what may be read. */
import { collection, doc, getDoc, getDocs, getDocsFromCache } from 'firebase/firestore';
import { getDb } from './firebase';
import { kwacha } from '../../shared/finance';
import { moneyNumbers } from '../../shared/find';
import { onRoll } from '../../shared/people';

export interface FoundPerson {
  id: string;
  name: string;
  knownAs: string;
  phone: string | null;
}
export async function rollForSearch(): Promise<FoundPerson[]> {
  const col = collection(await getDb(), 'people');
  // The phone's copy is quick, once it holds the whole roll (see roll.ts).
  const full = localStorage.getItem('hmmi:roll-synced') === '1';
  const snap = full ? await getDocsFromCache(col).catch(() => getDocs(col)) : await getDocs(col);
  return snap.docs
    .filter((d) => !d.get('mergedInto') && onRoll(d.get('status')))
    .map((d) => ({
      id: d.id,
      name: String(d.get('name') ?? ''),
      knownAs: String(d.get('knownAs') ?? ''),
      phone: (d.get('phone') as string) || null,
    }));
}

export interface FoundMoney {
  id: string;
  kind: 'receipt' | 'request';
  date: string;
  text: string;
}
/** The receipt, collection or money request of that number, if this person may open it. */
export async function findMoney(text: string, today: string, treasurer: boolean): Promise<FoundMoney[]> {
  const n = moneyNumbers(text, today);
  if (!n.receipts.length && !n.requests.length) return [];
  const db = await getDb();
  const read = async (path: string, id: string, kind: FoundMoney['kind']): Promise<FoundMoney | null> => {
    // Not there, or not theirs to see: the same answer.
    const d = await getDoc(doc(db, path, id)).catch(() => null);
    if (!d?.exists()) return null;
    const what = kind === 'receipt' ? String(d.get('fund') ?? '') : String(d.get('purpose') ?? '');
    return { id, kind, date: String(d.get('date') ?? ''), text: `${kwacha(Number(d.get('amount') ?? 0))} · ${what}` };
  };
  const all = await Promise.all([
    ...(treasurer ? n.receipts.map((id) => read('contributions', id, 'receipt')) : []),
    ...n.requests.map((id) => read('expenseRequests', id, 'request')),
  ]);
  return all.filter((x): x is FoundMoney => !!x);
}
