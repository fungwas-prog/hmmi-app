/** Small choices the Treasurer makes again and again, kept on this phone (as in Version 55). */
const KEY = 'hmmi:finance';

interface Remembered {
  fund?: string;
  method?: string;
  by?: string;
  /** Funds usually given as a whole family (often tithes). */
  familyFunds?: string[];
}

export function recall(): Remembered {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Remembered;
  } catch {
    return {};
  }
}

export function remember(change: Remembered) {
  localStorage.setItem(KEY, JSON.stringify({ ...recall(), ...change }));
}

/** The service held on this day, as the default for a new entry. */
export function serviceFor(meetings: { name: string; days: number[] }[], date: string): string {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return meetings.find((m) => m.days.includes(day))?.name ?? meetings[0]?.name ?? '';
}

/** A WhatsApp link to a Zambian phone number (097…, +26097…), or null. */
export function whatsAppTo(phone: string | null, text: string): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length < 9) return null;
  return `https://wa.me/260${digits.slice(-9)}?text=${encodeURIComponent(text)}`;
}
