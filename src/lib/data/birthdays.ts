/** Keeps a person's day-and-month birthday (for Home) in step with their date of birth. */
import { monthDay } from '../../../shared/birthdays';
import type { SyncEngine } from '../sync/engine';

export async function saveBirthday(sync: SyncEngine, personId: string, name: string, birthDate: string | null) {
  const md = monthDay(birthDate);
  if (!md || !name.trim()) return;
  await sync.submit({
    path: `birthdays/${personId}`,
    data: { name: name.trim().slice(0, 120), md },
    byFields: ['updatedBy'],
    stamp: ['updatedAt'],
    label: `Birthday of ${name.trim()}`,
  });
}
