import { describe, expect, it } from 'vitest';
import {
  behind,
  cellFields,
  lastMeetingDate,
  meetingLine,
  missedInARow,
  nextHost,
  nextMeetingDate,
  toCell,
  toMeeting,
  upcoming,
  type CellMeeting,
} from '../../shared/cells';

const meeting = (date: string, present: string[], host = ''): CellMeeting => ({
  date,
  host,
  place: '',
  present,
  visitors: [],
  prayer: '',
  note: '',
  reported: false,
});

describe('cell meetings', () => {
  // 2027-01-07 is a Thursday.
  it('finds the day it meets next, and the day it last met', () => {
    expect(nextMeetingDate(4, '2027-01-04')).toBe('2027-01-07');
    expect(nextMeetingDate(4, '2027-01-07')).toBe('2027-01-07');
    expect(nextMeetingDate(4, '2027-01-08')).toBe('2027-01-14');
    expect(lastMeetingDate(4, '2027-01-07')).toBe('2027-01-07');
    expect(lastMeetingDate(4, '2027-01-09')).toBe('2027-01-07');
    expect(lastMeetingDate(4, '2027-01-06')).toBe('2026-12-31');
  });
  it('takes the homes in turn', () => {
    const homes = ['The Banda home', 'The Zulu home', 'The Phiri home'];
    expect(nextHost(homes, '')).toBe('The Banda home');
    expect(nextHost(homes, 'the banda home')).toBe('The Zulu home');
    expect(nextHost(homes, 'The Phiri home')).toBe('The Banda home');
    expect(nextHost(homes, 'Somewhere else')).toBe('The Banda home');
    expect(nextHost([], 'x')).toBe('');
  });
  it('says where the next meeting is: what the moderator said while it is ahead, else the next home in turn', () => {
    const cell = toCell('c1', {
      name: 'Kyawama',
      day: 4,
      time: '18:00',
      hosts: ['The Banda home', 'The Zulu home'],
      members: [{ id: 'p1', name: 'Ann Banda' }],
      leaders: [{ id: 'p1', name: 'Ann Banda', role: 'Moderator' }],
      next: { date: '2027-01-07', host: 'The Zulu home', place: 'Plot 12' },
    });
    expect(upcoming(cell, [], '2027-01-05')).toEqual({ date: '2027-01-07', host: 'The Zulu home', place: 'Plot 12' });
    // Once that day has gone: the next Thursday, at the home after the one it last met at.
    expect(upcoming(cell, [meeting('2027-01-07', ['p1'], 'The Zulu home')], '2027-01-08')).toEqual({
      date: '2027-01-14',
      host: 'The Banda home',
      place: '',
    });
  });
  it('counts meetings missed in a row, and says when a cell has fallen behind', () => {
    const ms = [meeting('2027-01-07', ['a']), meeting('2026-12-31', ['a']), meeting('2026-12-24', ['a', 'b'])];
    expect(missedInARow(ms, 'a')).toBe(0);
    expect(missedInARow(ms, 'b')).toBe(2);
    expect(missedInARow(ms, 'c')).toBe(3);
    const cell = toCell('c1', { name: 'K', day: 4 });
    expect(behind(cell, ms, '2027-01-10')).toBe(false);
    expect(behind(cell, ms, '2027-01-25')).toBe(true);
    expect(behind({ ...cell, active: false }, [], '2027-01-25')).toBe(false);
    expect(meetingLine({ ...ms[2]!, visitors: ['A friend'] }, 5)).toBe('2 of 5 came · 1 visitor');
  });
  it('stores the ids in lists of their own, and reads back what was stored', () => {
    const cell = toCell('c1', {
      name: ' Kyawama ',
      area: 'Kyawama',
      day: 9,
      time: 'six',
      leaders: [
        { id: 'p1', name: 'Ann', role: 'Assistant' },
        { id: '', name: 'Nobody' },
      ],
      members: [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'Ben' }, 'x'],
      hosts: ['The Banda home', 3],
    });
    expect(cell.day).toBe(3);
    expect(cell.time).toBe('');
    expect(cell.leaders).toEqual([{ id: 'p1', name: 'Ann', role: 'Assistant' }]);
    const f = cellFields(cell);
    expect(f.name).toBe('Kyawama');
    expect(f.leaderIds).toEqual(['p1']);
    expect(f.memberIds).toEqual(['p1', 'p2']);
    expect(f.time).toBeNull();
    expect(toMeeting('2027-01-07', { present: ['p1', 4], reported: 'yes' })).toEqual(meeting('2027-01-07', ['p1']));
  });
  it('knows a week by its Sunday, and gives the lesson to the study reader', async () => {
    const { cellsWeek, lessonFields, lessonNote, lessonWeek, toLesson } = await import('../../shared/cells');
    expect(lessonWeek('2027-01-07')).toBe('2027-01-03');
    expect(lessonWeek('2027-01-03')).toBe('2027-01-03');
    expect(lessonWeek('2027-01-02')).toBe('2026-12-27');
    const l = toLesson('2027-01-03', {
      title: ' Abiding ',
      readings: 'John 15',
      points: 'One\nTwo',
      study: 'Read it.',
    });
    expect(lessonFields(l).title).toBe('Abiding');
    const plain = lessonNote(l);
    expect(plain.sermonTitle).toBe(' Abiding ');
    expect(plain.takeaways).toBe('One\nTwo');
    expect(plain.notes).toBe('Read it.');
    // The moderators' notes follow the study, for those who have them.
    expect(lessonNote(l, 'Open with a song.').notes).toBe('Read it.\n\n## For the moderator\nOpen with a song.');
    // The Elders' week: each cell in use, with its meeting in the last seven days.
    const a = toCell('a', { name: 'A', day: 4 });
    const b = toCell('b', { name: 'B', day: 2, active: false });
    const week = cellsWeek([a, b], { a: [meeting('2027-01-07', ['x'])] }, '2027-01-09');
    expect(week).toHaveLength(1);
    expect(week[0]!.meeting?.date).toBe('2027-01-07');
    expect(cellsWeek([a], { a: [meeting('2026-12-31', ['x'])] }, '2027-01-09')[0]!.meeting).toBeNull();
  });
});
