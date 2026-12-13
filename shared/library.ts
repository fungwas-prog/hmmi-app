/** The Library's sermon notes: every service's notes, newest first, searchable. */

export interface SermonNote {
  id: string;
  date: string;
  service: string;
  sermonTitle: string | null;
  preacher: string | null;
  readings: string | null;
  prayerPoints: string | null;
  notes: string | null;
  leadersOnly: boolean;
}

/** Notes with something to read, newest first, matching every word of the search. */
export function searchNotes(notes: SermonNote[], q: string, today: string): SermonNote[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return notes
    .filter((n) => n.date <= today && (n.sermonTitle || n.preacher || n.readings || n.prayerPoints || n.notes))
    .filter((n) => {
      if (!words.length) return true;
      const text = [n.sermonTitle, n.preacher, n.readings, n.prayerPoints, n.notes, n.service, n.date]
        .join(' ')
        .toLowerCase();
      return words.every((w) => text.includes(w));
    })
    .sort((a, b) => b.date.localeCompare(a.date) || a.service.localeCompare(b.service));
}
