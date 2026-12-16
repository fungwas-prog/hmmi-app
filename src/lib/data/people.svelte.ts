/* eslint-disable svelte/prefer-svelte-reactivity -- maps here are built fresh and replaced whole on each snapshot. */
/**
 * People and families for the People screen. The roll and the families list
 * stay live; a person's details and portrait are read when their page opens.
 */
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import type { FamilyRole, Status } from '../../../shared/people';
import { emptyDetails, type PersonDetails } from '../../screens/checkin/actions';
import { rollUsable } from './roll';

export interface RollEntry {
  id: string;
  name: string;
  /** How the church addresses them (Bana Ruth, Sr Mirriam), '' if not given. */
  knownAs: string;
  kind: 'member' | 'visitor';
  status: Status;
  familyId: string | null;
  familyRole: FamilyRole | null;
  phone: string | null;
  gender: 'Male' | 'Female' | null;
  /** The family tree: father, mother and spouses (ids on the roll). */
  fatherId: string | null;
  motherId: string | null;
  spouseIds: string[];
}

export interface Family {
  id: string;
  name: string;
}

export interface HistoryEntry {
  field: string;
  from: unknown;
  to: unknown;
  by: string;
  at: number;
}

export function rollFrom(id: string, d: Record<string, unknown>): RollEntry {
  return {
    id,
    name: String(d.name ?? ''),
    knownAs: typeof d.knownAs === 'string' ? d.knownAs : '',
    kind: d.kind === 'visitor' ? 'visitor' : 'member',
    status: (d.status as Status) ?? 'active',
    familyId: (d.familyId as string) ?? null,
    familyRole: (d.familyRole as FamilyRole) ?? null,
    phone: (d.phone as string) ?? null,
    gender: (d.gender as 'Male' | 'Female') ?? null,
    fatherId: (d.fatherId as string) ?? null,
    motherId: (d.motherId as string) ?? null,
    spouseIds: Array.isArray(d.spouseIds) ? (d.spouseIds as string[]) : [],
  };
}

export class PeopleData {
  people = $state<RollEntry[]>([]);
  families = $state<Map<string, Family>>(new Map());
  /** Pairs an Elder said are different people (Elders only). */
  dismissed = $state<Set<string>>(new Set());
  ready = $state(false);
  private stops: Unsubscribe[] = [];

  constructor(readonly db: Firestore) {}

  start() {
    this.stops.push(
      onSnapshot(collection(this.db, 'people'), { includeMetadataChanges: true }, (snap) => {
        if (!rollUsable(snap)) return;
        this.people = snap.docs
          .filter((d) => !d.get('mergedInto'))
          .map((d) => rollFrom(d.id, d.data()))
          .sort((a, b) => a.name.localeCompare(b.name));
        this.ready = true;
      }),
      onSnapshot(collection(this.db, 'families'), (snap) => {
        this.families = new Map(snap.docs.map((d) => [d.id, { id: d.id, name: String(d.get('name') ?? '') }]));
      }),
    );
  }

  /** Elders only: the pairs already reviewed as different people. */
  watchDismissed() {
    this.stops.push(
      onSnapshot(
        collection(this.db, 'mergeDismissed'),
        (snap) => {
          this.dismissed = new Set(snap.docs.map((d) => d.id));
        },
        () => {},
      ),
    );
  }

  stop() {
    for (const s of this.stops) s();
    this.stops = [];
  }

  /** A person's details, from the server when online, else from the phone's copy. */
  async details(personId: string): Promise<PersonDetails> {
    const out = emptyDetails();
    const [profile, photo] = await Promise.all([
      getDoc(doc(this.db, 'people', personId, 'private', 'profile')).catch(() => null),
      getDoc(doc(this.db, 'people', personId, 'photo', 'portrait')).catch(() => null),
    ]);
    const p = profile?.data() ?? {};
    for (const key of [
      'middleName',
      'email',
      'address',
      'birthDate',
      'occupation',
      'employer',
      'qualifications',
      'comingFrom',
      'homeChurch',
    ] as const)
      out[key] = (p[key] as string) ?? '';
    out.staying = p.staying ?? null;
    out.baptized = p.baptized ?? null;
    out.wantsBaptism = p.wantsBaptism === true;
    out.portrait = (photo?.get('dataUrl') as string) ?? '';
    return out;
  }

  /** The latest changes to a person (Elders only). */
  async history(personId: string, max = 30): Promise<HistoryEntry[]> {
    const snap = await getDocs(
      query(collection(this.db, 'people', personId, 'history'), orderBy('at', 'desc'), limit(max)),
    );
    return snap.docs.map((d) => ({
      field: d.get('field'),
      from: d.get('from'),
      to: d.get('to'),
      by: d.get('by'),
      at: d.get('at')?.toMillis?.() ?? 0,
    }));
  }
}
