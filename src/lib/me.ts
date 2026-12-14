// The signed-in person's name as the church knows it (their roll record), for
// "by …" lines; the Google account's name until it is read.
import { getDb } from './firebase';

const cache = new Map<string, string>();

export async function myName(personId: string, fallback: string): Promise<string> {
  if (cache.has(personId)) return cache.get(personId)!;
  try {
    const [{ doc, getDoc }, db] = await Promise.all([import('firebase/firestore'), getDb()]);
    const name = String((await getDoc(doc(db, 'people', personId))).get('name') ?? '') || fallback;
    cache.set(personId, name);
    return name;
  } catch {
    return fallback;
  }
}
