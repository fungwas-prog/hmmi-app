/** Who hears about what (push notifications). Pure, so it is tested without a phone. */
import type { Role } from './roles.js';

export type PushKind = 'announcement' | 'expense' | 'care' | 'money';

export interface PushPlan {
  /** One notice per record and step. */
  step: string;
  title: string;
  body: string;
  /** The screen it opens. */
  tab: 'home' | 'expenses' | 'care' | 'planner';
  uids: string[];
  roles: Role[];
  everyone: boolean;
  /** Never the person who did it. */
  except: string[];
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const clip = (s: string, n = 120) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const kwacha = (n: unknown) =>
  `K ${Number(n || 0).toLocaleString('en-ZM', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const TREASURY: Role[] = ['treasurer', 'admin'];
const ELDERS: Role[] = ['elder', 'admin'];

export function pushPlan(kind: PushKind, id: string, d: Record<string, unknown>): PushPlan[] {
  const base = { uids: [] as string[], roles: [] as Role[], everyone: false, except: [] as string[] };
  if (kind === 'announcement') {
    if (d.status !== 'published') return [];
    return [
      {
        ...base,
        step: 'published',
        title: `📢 ${clip(str(d.title), 80)}`,
        body: clip(str(d.body)),
        tab: 'home',
        everyone: true,
        except: [str(d.updatedBy)],
      },
    ];
  }
  if (kind === 'expense') {
    const what = `${clip(str(d.purpose), 80)} · ${kwacha(d.amount)}`;
    const asker = str(d.requestedBy);
    const mine = (title: string, by: string): PushPlan => ({
      ...base,
      step: `${String(d.status)}-requester`,
      title,
      body: what,
      tab: 'expenses',
      uids: [asker],
      except: [by],
    });
    const ids = Array.isArray(d.approverIds) ? (d.approverIds as unknown[]).map(String) : [];
    const last = ids.at(-1) ?? '';
    const route = str(d.route);
    switch (d.status) {
      case 'submitted':
        // A new request, or one more Elder's approval with more still needed: to those who decide it.
        return [
          {
            ...base,
            step: `submitted-${ids.length}`,
            title: route === 'direct' ? '💵 Request for the Treasury' : '💵 Request to approve',
            body: `${what} · ${str(d.requesterName)}`,
            tab: 'expenses',
            roles: route === 'elders' ? ELDERS : TREASURY,
            except: [asker, ...ids],
          },
        ];
      case 'approved':
        return [
          {
            ...base,
            step: 'approved',
            title: '💵 Approved: ready to pay',
            body: what,
            tab: 'expenses',
            roles: TREASURY,
            except: [asker, last],
          },
          mine('✓ Your request was approved', last),
        ];
      case 'paid':
        return [mine('💵 Your request was paid', str(d.paidBy))];
      case 'rejected':
        return [mine('✗ Your request was declined', str(d.declineBy))];
      default:
        return [];
    }
  }
  if (kind === 'money') {
    // Money received, to those who may confirm it: Elders, Treasurers and the witnesses. Who gave is not said.
    if (d.status !== 'pending') return [];
    const from = d.kind === 'collection' ? str(d.service) || 'Collection' : str(d.fund) || 'Receipt';
    return [
      {
        ...base,
        step: 'recorded',
        title: '💵 Money received, to confirm',
        body: `${kwacha(d.amount)} · ${clip(from, 60)}`,
        tab: 'expenses',
        roles: ['treasurer', 'elder', 'admin'],
        uids: Array.isArray(d.witnessUids) ? (d.witnessUids as unknown[]).map(String) : [],
        except: [str(d.createdBy)],
      },
    ];
  }
  // A new care request, to the team that handles it (confidential prayer: Elders only).
  if (d.status && d.status !== 'open') return [];
  const k = str(d.kind);
  const roles: Role[] =
    k === 'prayer'
      ? d.private === true
        ? ELDERS
        : [...ELDERS, 'care']
      : k === 'help'
        ? [...ELDERS, 'care', 'deacon']
        : [...ELDERS, 'care'];
  const title =
    { prayer: '🙏 New prayer request', help: '🤝 Someone needs help', visit: '🏠 A visit is asked for' }[k] ??
    '🙏 New care request';
  return [
    {
      ...base,
      step: 'new',
      title,
      body:
        d.private === true
          ? 'Confidential: open the app to read it.'
          : `${str(d.name) || 'A member'}: ${clip(str(d.body))}`,
      tab: 'care',
      roles,
      except: [str(d.by)],
    },
  ];
}

/** Asking someone on an event's cards whether they are coming. */
export function askPush(event: string, date: string): Pick<PushPlan, 'title' | 'body' | 'tab'> {
  const day = /^\d{4}-\d\d-\d\d$/.test(date)
    ? new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        timeZone: 'UTC',
      })
    : '';
  return {
    title: 'Will you be there?',
    body: `${clip(event, 80)}${day ? `, ${day}` : ''}. You are on the plan: tap to see your jobs and answer.`,
    tab: 'planner',
  };
}
