import Dexie, { type Table } from 'dexie';
import { CONTENT_DB_PREFIX } from '../auth';

/**
 * Hymns, tunes and Bible books kept on the phone. Not personal data, so this
 * database survives sign-out (its name starts with CONTENT_DB_PREFIX).
 */
export interface StoredFile {
  key: string;
  data: string | ArrayBuffer;
  version: string;
  bytes: number;
  savedAt: number;
}

class ContentDb extends Dexie {
  files!: Table<StoredFile, string>;
  constructor() {
    super(`${CONTENT_DB_PREFIX}v1`);
    this.version(1).stores({ files: '&key' });
  }
}

let db: ContentDb | null = null;
const open = () => (db ??= new ContentDb());

export const contentStore = {
  get: (key: string) => open().files.get(key),
  async put(key: string, data: string | ArrayBuffer, version: string) {
    const bytes = typeof data === 'string' ? data.length : data.byteLength;
    await open().files.put({ key, data, version, bytes, savedAt: Date.now() });
  },
  /** Which of these keys are already on the phone. */
  async which(keys: string[]): Promise<Set<string>> {
    const found = await open().files.where('key').anyOf(keys).primaryKeys();
    return new Set(found);
  },
  /** How many files and bytes are stored under a key prefix, e.g. "tune:". */
  async usage(prefix: string) {
    let count = 0;
    let bytes = 0;
    await open()
      .files.where('key')
      .startsWith(prefix)
      .each((f) => {
        count++;
        bytes += f.bytes;
      });
    return { count, bytes };
  },
};
