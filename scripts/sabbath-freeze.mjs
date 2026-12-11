#!/usr/bin/env node
/**
 * Sabbath freeze: no releases to Live from Friday 18:00 until Saturday 21:00,
 * church local time. Exits 1 during the freeze so the deploy job stops.
 *
 *   CHURCH_TZ=Europe/London node scripts/sabbath-freeze.mjs
 *
 * CHURCH_TZ must be set (a GitHub repository variable): with no time zone the
 * check cannot know when the Sabbath is, so it refuses.
 */

/** @returns {{ day: number, minutes: number }} weekday (0 = Sunday) and minutes since midnight in tz */
function localTime(date, tz) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  return { day, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

export function inSabbathFreeze(date, tz) {
  const { day, minutes } = localTime(date, tz);
  if (day === 5) return minutes >= 18 * 60;
  if (day === 6) return minutes < 21 * 60;
  return false;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const tz = process.env.CHURCH_TZ;
  if (!tz) {
    console.error('CHURCH_TZ is not set. Set it as a repository variable, for example Europe/London.');
    process.exit(1);
  }
  if (process.env.OVERRIDE_SABBATH_FREEZE === 'true') {
    console.log('Sabbath freeze overridden for an emergency fix.');
  } else if (inSabbathFreeze(new Date(), tz)) {
    console.error(`Sabbath freeze (${tz}): no releases to Live from Friday 18:00 until Saturday 21:00.`);
    process.exit(1);
  } else {
    console.log(`Not in the Sabbath freeze (${tz}).`);
  }
}
