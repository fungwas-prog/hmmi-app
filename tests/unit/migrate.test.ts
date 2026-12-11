import { describe, expect, it } from 'vitest';
import { familyRole, gender, meeting, planMigration, status, totals, ymd } from '../../functions/src/migrate';

// Made-up rows in Version 55's shape; no real church data in the repository.
const sheet = {
  REF_FAMILIES: [{ Family_ID: 'FAM1', Family_Name: 'Mwale family', Home_Address: 'Plot 12, Area 3' }],
  DB_MEMBERS: [
    {
      Member_ID: 'MEM1',
      Family_ID: 'FAM1',
      'First Name': 'Joseph',
      'Last Name': 'Mwale',
      Status: 'Active',
      Phone: '0977000111',
      Email: 'Joseph@Example.com',
      Gender: 'M',
      DOB: new Date(Date.UTC(1980, 4, 2)),
      Family_Role: 'Head',
      Date_Joined: '03/01/2020',
    },
    {
      Member_ID: 'MEM2',
      Family_ID: 'FAM1',
      'First Name': 'Ruth',
      'Last Name': 'Mwale',
      Status: 'Active',
      Gender: 'female',
      Family_Role: 'Dependant',
      Date_Joined: new Date(Date.UTC(2021, 0, 1)),
    },
    { Member_ID: 'MEM3', 'First Name': 'Chipo', Status: 'Visitor', Address: 'Kabwe' },
    { Member_ID: 'MEM4', 'First Name': '', Status: 'Active' },
  ],
  REF_SERVICES: [
    { Service_Name: 'Sabbath Service', Meeting_Day: 'Saturday' },
    { Service_Name: 'Holy Communion', Meeting_Day: 'First Saturday' },
    { Service_Name: 'Choir Meeting', Meeting_Day: null },
  ],
  LOG_ATTENDANCE: [
    {
      Log_ID: 'a1',
      Timestamp: new Date('2026-12-05T07:30:00Z'),
      Date: new Date(Date.UTC(2026, 11, 5)),
      Service: 'Sabbath Service',
      Member_ID: 'MEM1',
    },
    {
      Log_ID: 'a2',
      Timestamp: new Date('2026-12-05T07:31:00Z'),
      Date: new Date(Date.UTC(2026, 11, 5)),
      Service: 'Sabbath Service',
      Member_ID: 'MEM1',
    },
    { Log_ID: 'a3', Date: new Date(Date.UTC(2026, 11, 5)), Service: 'Elders Board', Member_ID: 'MEM3' },
    { Log_ID: 'a4', Date: new Date(Date.UTC(2026, 11, 5)), Service: 'Sabbath Service', Member_ID: 'NOBODY' },
  ],
  LOG_PASTORAL: [
    {
      Log_ID: 'p1',
      Date: new Date(Date.UTC(2026, 11, 5)),
      Member_ID: 'MEM2',
      Interaction_Type: 'Out of town',
      Notes: 'Reported at Sabbath Service — visiting family in Ndola',
    },
    {
      Log_ID: 'p2',
      Date: new Date(Date.UTC(2026, 11, 5)),
      Member_ID: 'MEM1',
      Interaction_Type: 'Sick',
      Notes: 'Reported at Sabbath Service',
    },
    {
      Log_ID: 'p3',
      Date: new Date(Date.UTC(2026, 11, 5)),
      Member_ID: 'MEM3',
      Interaction_Type: 'Home visit',
      Notes: 'Prayed together',
    },
  ],
  DB_DEPARTMENTS: [
    { Dept_ID: 'D1', Dept_Name: 'Ushers' },
    { Dept_ID: 'D2', Dept_Name: 'Finance' },
    { Dept_ID: 'D3', Dept_Name: 'Elders' },
  ],
  ROSTER_VOLUNTEERS: [
    { Member_ID: 'MEM1', Dept_ID: 'D1', Role: 'Member', Status: 'Active' },
    { Member_ID: 'MEM1', Dept_ID: 'D3', Role: 'Member', Status: 'Active', End_Date: new Date(Date.UTC(2026, 0, 1)) },
  ],
  FIN_CATEGORIES: [{ Category: 'Tithe', Type: 'Income', Active: 'Yes' }],
};

describe('cell readers', () => {
  it('reads dates, genders, family roles and status as Version 55 wrote them', () => {
    expect(ymd('03/01/2020')).toBe('2020-01-03');
    expect(ymd(new Date(Date.UTC(2026, 11, 5)))).toBe('2026-12-05');
    expect(ymd('')).toBeNull();
    expect([gender('F'), gender('male'), gender('')]).toEqual(['Female', 'Male', null]);
    expect([familyRole('Dependant'), familyRole('None')]).toEqual(['dependant', null]);
    expect(status('Visitor')).toEqual({ kind: 'visitor', status: 'active' });
    expect(meeting('Holy Communion', 'First Saturday')).toEqual({
      name: 'Holy Communion',
      slug: 'holy-communion',
      days: [6],
      label: '1st',
    });
    expect(meeting('Choir Meeting', null).days).toEqual([]);
  });
});

describe('planMigration', () => {
  const plan = planMigration(sheet, '2026-12-11');

  it('keeps ids and splits roll from personal details', () => {
    expect(plan.people.get('MEM1')).toEqual({
      roll: {
        name: 'Joseph Mwale',
        kind: 'member',
        status: 'active',
        familyId: 'FAM1',
        familyRole: 'head',
        phone: '0977000111',
        gender: 'Male',
      },
      profile: {
        email: 'joseph@example.com',
        address: 'Plot 12, Area 3',
        birthDate: '1980-05-02',
        joined: '2020-01-03',
        middleName: null,
        occupation: null,
      },
    });
    expect(plan.people.get('MEM2')!.roll.familyRole).toBe('dependant');
    expect(plan.people.get('MEM3')!.roll.kind).toBe('visitor');
    expect(plan.report.skipped).toContain('MEM4: no name');
  });

  it('collapses duplicate check-ins, skips unknown members and adds unlisted meetings', () => {
    expect(plan.report.duplicatesCollapsed).toBe(1);
    expect(plan.report.skipped.some((s) => s.includes('a4'))).toBe(true);
    expect(plan.meetings.map((m) => m.name)).toContain('Elders Board');
  });

  it('turns away marks into attendance, with the note, and lets present win', () => {
    const ruth = plan.attendance.get('2026-12-05~sabbath-service_MEM2')!;
    expect(ruth).toMatchObject({ state: 'away', reason: 'Out of town', note: 'visiting family in Ndola' });
    expect(plan.attendance.get('2026-12-05~sabbath-service_MEM1')!.state).toBe('present');
    expect(totals(plan).attendance).toBe(3);
  });

  it('gives current roster roles to people with an email, and only current ones', () => {
    expect(plan.access.get('joseph@example.com')).toEqual({
      personId: 'MEM1',
      familyId: 'FAM1',
      roles: ['member', 'usher'],
    });
    expect(plan.access.size).toBe(1);
  });

  it('carries the finance funds', () => {
    expect(plan.funds).toEqual([{ name: 'Tithe', type: 'Income', description: null, active: true }]);
  });
});
