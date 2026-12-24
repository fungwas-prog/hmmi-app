<script lang="ts">
  /**
   * What the rest of the app knows about a person, gathered on their page: where they serve,
   * how often they have come lately, when they are away, their birthday, their Planner jobs
   * and their last care visit. Read only; never their giving, nor what a visit was about.
   */
  import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
  import { addDays, churchDate } from '../../../shared/attendance';
  import { awayTimes } from '../../../shared/away';
  import { shortDate } from '../../../shared/cards';
  import { isActivePlan } from '../../../shared/planner';
  import { getDb } from '../../lib/firebase';

  let { personId, elder }: { personId: string; elder: boolean } = $props();

  const today = churchDate(Date.now());
  const MONTHS = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];
  type Line = { label: string; text: string };

  /** Each piece on its own: one that cannot be read (no access, no signal) is simply left out. */
  async function gather(): Promise<Line[]> {
    const db = await getDb();
    const tryFor = async (f: () => Promise<Line | null>) => f().catch(() => null);
    const lines = await Promise.all([
      tryFor(async () => {
        const [r, d] = await Promise.all([
          getDocs(query(collection(db, 'roster'), where('personId', '==', personId))),
          getDocs(collection(db, 'departments')),
        ]);
        const dept = new Map(d.docs.map((x) => [x.id, String(x.get('name') ?? '')]));
        const now = r.docs
          .filter((x) => x.get('active') !== false && !(x.get('end') && x.get('end') < today))
          .map((x) => `${x.get('role')} · ${dept.get(x.get('deptId')) ?? ''}`);
        return now.length ? { label: 'Serves as', text: now.join('; ') } : null;
      }),
      tryFor(async () => {
        const snap = await getDocs(query(collection(db, 'attendance'), where('personId', '==', personId)));
        const since = addDays(today, -56);
        const came = snap.docs
          .filter((x) => x.get('state') === 'present')
          .map((x) => String(x.get('serviceDate') ?? ''))
          .sort();
        const lately = new Set(came.filter((x) => x >= since)).size;
        const last = came.at(-1);
        return {
          label: 'Attendance',
          text: last
            ? `Here on ${lately} ${lately === 1 ? 'day' : 'days'} in the last 8 weeks; last on ${shortDate(last)}`
            : 'No check-in on record',
        };
      }),
      tryFor(async () => {
        const times = awayTimes((await getDoc(doc(db, 'away', personId))).data()).filter((t) => t.to >= today);
        return times.length
          ? { label: 'Away', text: times.map((t) => `${shortDate(t.from)} to ${shortDate(t.to)}`).join(', ') }
          : null;
      }),
      tryFor(async () => {
        const md = String((await getDoc(doc(db, 'birthdays', personId))).get('md') ?? '');
        const m = /^(\d\d)-(\d\d)$/.exec(md);
        return m ? { label: 'Birthday', text: `${Number(m[2])} ${MONTHS[Number(m[1]) - 1]}` } : null;
      }),
      // An Elder sees every event and project: their cards in those now running.
      tryFor(async () => {
        if (!elder) return null;
        const plans = (await getDocs(collection(db, 'plans'))).docs.filter(
          (p) =>
            p.get('status') !== 'cancelled' &&
            isActivePlan({ kind: p.get('kind') ?? 'event', date: p.get('date') ?? '', status: p.get('status') }, today),
        );
        const jobs: string[] = [];
        for (const p of plans) {
          const mine = await getDocs(
            query(collection(db, `plans/${p.id}/tasks`), where('whoIds', 'array-contains', personId)),
          );
          for (const t of mine.docs) if (t.get('done') !== true) jobs.push(`${t.get('title')} (${p.get('title')})`);
        }
        return jobs.length
          ? {
              label: 'Planner jobs',
              text: jobs.slice(0, 6).join('; ') + (jobs.length > 6 ? `; and ${jobs.length - 6} more` : ''),
            }
          : null;
      }),
      // The care team's visits: when the last one was, never what was said.
      tryFor(async () => {
        if (!elder) return null;
        const snap = await getDocs(query(collection(db, 'careVisits'), where('personId', '==', personId)));
        const done = snap.docs
          .filter((v) => v.get('status') === 'done')
          .map((v) => String(v.get('doneDate') ?? v.get('date') ?? ''))
          .sort();
        const planned = snap.docs
          .filter((v) => v.get('status') === 'planned')
          .map((v) => String(v.get('date') ?? ''))
          .sort();
        const text = [
          done.length ? `last on ${shortDate(done.at(-1))}` : '',
          planned.length ? `one planned for ${shortDate(planned[0])}` : '',
        ]
          .filter(Boolean)
          .join('; ');
        return text ? { label: 'Care visits', text: text[0]!.toUpperCase() + text.slice(1) } : null;
      }),
    ]);
    return lines.filter((l): l is Line => !!l);
  }
  const found = gather();
</script>

<details class="about" open data-testid="person-about">
  <summary>In the app</summary>
  {#await found}
    <p class="muted" aria-busy="true">Looking…</p>
  {:then lines}
    <dl>
      {#each lines as l (l.label)}
        <div>
          <dt>{l.label}</dt>
          <dd>{l.text}</dd>
        </div>
      {/each}
    </dl>
    <p class="hint">Gathered from the Register, Roles, Care and the Planner. Giving is not shown here.</p>
  {/await}
</details>

<style>
  .about {
    border: 1px solid var(--c-border);
    border-radius: var(--radius);
    padding: 0.5rem 0.75rem;
  }
  .about > summary {
    cursor: pointer;
    font-weight: 600;
    min-height: 40px;
    display: flex;
    align-items: center;
  }
  dl {
    margin: 0.25rem 0 0;
    display: grid;
    gap: 0.35rem;
  }
  dl div {
    display: grid;
    grid-template-columns: 7.5rem minmax(0, 1fr);
    gap: 0.5rem;
  }
  dt {
    color: var(--c-muted);
    font-size: var(--text-sm);
  }
  dd {
    margin: 0;
  }
  .hint,
  .muted {
    margin: 0.5rem 0 0;
    color: var(--c-muted);
    font-size: var(--text-sm);
  }
</style>
