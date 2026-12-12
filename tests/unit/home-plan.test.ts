import { describe, expect, it } from 'vitest';
import { hhmm, planHome } from '../../functions/src/home';

describe('Home tabs from the Sheet', () => {
  const sheet = {
    SERVICE_NOTES: [
      {
        Note_ID: 'NT-1',
        Date: new Date('2026-02-14T00:00:00Z'),
        Service: 'Sabbath Service',
        Sermon_Title: "Hearing God's voice",
        Preacher: 'Apostle Phiri',
        Readings: 'John 10:27',
        Leaders_Only: 'False',
      },
      { Note_ID: 'NT-2', Date: null, Service: 'Sabbath Service' },
    ],
    SCHEDULING: [
      {
        Event_ID: 'ev1',
        Event_Title: 'Prayer & Fasting',
        Date: new Date('2026-04-03T00:00:00Z'),
        Start_Time: new Date('1899-12-30T06:00:00Z'),
        End_Date: new Date('2026-04-06T00:00:00Z'),
        End_Time: '16:30:00',
        Location: 'Mukuba',
      },
    ],
    ANNOUNCEMENTS: [{ Ann_ID: 'AN-1', Title: 'Women monthly meeting', Status: 'Approved', Show_From: '2026-11-29' }],
    DB_DEPARTMENTS: [{ Dept_ID: 'DPT-1', Dept_Name: 'Church Board' }],
    ROSTER_VOLUNTEERS: [
      { Roster_ID: 'ROS-1', Member_ID: 'MEM-1', Dept_ID: 'DPT-1', Role: 'Chair', Status: 'Active' },
      { Roster_ID: 'ROS-2', Member_ID: 'MEM-404', Dept_ID: 'DPT-1' },
    ],
  };
  const plan = planHome(sheet, new Set(['MEM-1']));

  it('keys service notes by service, as attendance is', () => {
    expect([...plan.serviceNotes.keys()]).toEqual(['2026-02-14~sabbath-service']);
    expect(plan.serviceNotes.get('2026-02-14~sabbath-service')).toMatchObject({
      sermonTitle: "Hearing God's voice",
      leadersOnly: false,
    });
  });

  it('reads events with their times, announcements as published, and the roster', () => {
    expect(plan.events.get('ev1')).toMatchObject({
      date: '2026-04-03',
      startTime: '06:00',
      endDate: '2026-04-06',
      endTime: '16:30',
    });
    expect(plan.announcements.get('AN-1')).toMatchObject({ status: 'published', showFrom: '2026-11-29' });
    expect(plan.roster.get('ROS-1')).toMatchObject({ personId: 'MEM-1', deptId: 'DPT-1', role: 'Chair', active: true });
    expect(plan.roster.has('ROS-2')).toBe(false);
    expect(plan.skipped).toHaveLength(2);
    expect(hhmm('6:05')).toBe('06:05');
  });
});
