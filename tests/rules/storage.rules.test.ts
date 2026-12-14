/** Storage rules: Library files are for the church; Elders upload, within size and type limits. */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { getBytes, ref, uploadBytes } from 'firebase/storage';

let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-hmmi-rules',
    storage: { host: '127.0.0.1', port: 9199, rules: readFileSync('storage.rules', 'utf8') },
  });
});
afterAll(async () => env?.cleanup());

const as = (uid: string, roles: string[]) => env.authenticatedContext(uid, { roles, personId: `p-${uid}` }).storage();
const bytes = (n: number) => new Uint8Array(n);

describe('Library files', () => {
  it('lets Elders upload recordings and documents; everyone signed in to the church opens them', async () => {
    const elder = as('elder', ['member', 'elder']);
    await assertSucceeds(uploadBytes(ref(elder, 'library/r1/sermon.mp3'), bytes(1000), { contentType: 'audio/mpeg' }));
    await assertSucceeds(
      uploadBytes(ref(elder, 'library/d1/minutes.pdf'), bytes(1000), { contentType: 'application/pdf' }),
    );
    await assertSucceeds(getBytes(ref(as('ann', ['member']), 'library/r1/sermon.mp3')));
    await assertFails(getBytes(ref(env.unauthenticatedContext().storage(), 'library/r1/sermon.mp3')));
    await assertFails(getBytes(ref(env.authenticatedContext('nobody', {}).storage(), 'library/r1/sermon.mp3')));
  });

  it('refuses uploads by others, other file types, oversized documents, and other places', async () => {
    const elder = as('elder', ['member', 'elder']);
    await assertFails(
      uploadBytes(ref(as('usher', ['member', 'usher']), 'library/r2/x.mp3'), bytes(10), { contentType: 'audio/mpeg' }),
    );
    await assertFails(
      uploadBytes(ref(elder, 'library/r3/run.exe'), bytes(10), { contentType: 'application/x-msdownload' }),
    );
    await assertFails(
      uploadBytes(ref(elder, 'library/d2/big.pdf'), bytes(31 * 1024 * 1024), { contentType: 'application/pdf' }),
    );
    await assertFails(uploadBytes(ref(elder, 'elsewhere/x.pdf'), bytes(10), { contentType: 'application/pdf' }));
  });
});
