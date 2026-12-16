/** The Library's sermon notes: every service's notes, newest first, searchable. */

export interface SermonNote {
  id: string;
  date: string;
  service: string;
  sermonTitle: string | null;
  preacher: string | null;
  readings: string | null;
  /** The message in a sentence or two (optional). */
  bigIdea?: string | null;
  /** What to take home, one per line (optional). */
  takeaways?: string | null;
  prayerPoints: string | null;
  notes: string | null;
  leadersOnly: boolean;
}

/** Notes with something to read, newest first, matching every word of the search. */
export function searchNotes(notes: SermonNote[], q: string, today: string): SermonNote[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return notes
    .filter(
      (n) =>
        n.date <= today &&
        (n.sermonTitle || n.preacher || n.readings || n.bigIdea || n.takeaways || n.prayerPoints || n.notes),
    )
    .filter((n) => {
      if (!words.length) return true;
      const text = [
        n.sermonTitle,
        n.preacher,
        n.readings,
        n.bigIdea,
        n.takeaways,
        n.prayerPoints,
        n.notes,
        n.service,
        n.date,
      ]
        .join(' ')
        .toLowerCase();
      return words.every((w) => text.includes(w));
    })
    .sort((a, b) => b.date.localeCompare(a.date) || a.service.localeCompare(b.service));
}

/** A YouTube link as a privacy-friendly player address; null for other sites (opened as a link). */
export function videoEmbed(url: string): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^(www|m)\./, '');
    let id: string | null = null;
    if (host === 'youtu.be') id = u.pathname.slice(1);
    else if (host === 'youtube.com')
      id = u.searchParams.get('v') ?? u.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/)?.[1] ?? null;
    return id && /^[\w-]{6,20}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null;
  } catch {
    return null;
  }
}

/** Video links the Library accepts: YouTube, Facebook and Google Drive. */
export function isVideoLink(url: string): boolean {
  try {
    const u = new URL(url.trim());
    return (
      u.protocol === 'https:' &&
      /(^|\.)(youtube\.com|youtu\.be|facebook\.com|fb\.watch|drive\.google\.com)$/.test(u.hostname)
    );
  } catch {
    return false;
  }
}

/** The days of a month: "2026-12" -> ["2026-12-01", …, "2026-12-31"]. */
export function monthDays(month: string): string[] {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

/** A reading plan typed one line per day from the 1st: the days with a reading. */
export function planFromLines(month: string, text: string): { date: string; scripture: string }[] {
  const days = monthDays(month);
  return text
    .split('\n')
    .slice(0, days.length)
    .map((line, i) => ({ date: days[i]!, scripture: line.trim().slice(0, 200) }))
    .filter((d) => d.scripture);
}

/** The month before or after: addMonth("2026-12", 1) = "2027-01". */
export function addMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
