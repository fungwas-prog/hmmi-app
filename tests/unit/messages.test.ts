import { describe, expect, it } from 'vitest';
import { TEMPLATES, dayWords, fill, inviteLink, messageId, needsPhone, whatsApp } from '../../shared/messages';

describe('messages after a service', () => {
  it('fills in the first name, the service and the church', () => {
    expect(fill(TEMPLATES.came, 'Ann Banda', 'Sabbath Service')).toBe(
      'Dear Ann, thank you for worshipping with us at the Sabbath Service today. God bless you and see you next week! – HMMI',
    );
    expect(fill('{name}', '  ', 'x')).toBe('friend');
  });

  it('says today, the day, or the date', () => {
    expect(dayWords('2026-12-19', '2026-12-19')).toBe('today');
    expect(dayWords('2026-12-19', '2026-12-22')).toBe('on Saturday');
    expect(dayWords('2026-12-12', '2026-12-22')).toBe('on 12 December');
    expect(fill(TEMPLATES.missed, 'Ann Banda', 'Sabbath Service', 'on Saturday')).toContain(
      'at the Sabbath Service on Saturday.',
    );
  });

  it('invites someone to the app: to their number, or to one picked in WhatsApp', () => {
    const link = inviteLink('Ann Banda', '0977 123456', 'ann@example.com');
    expect(link).toMatch(/^https:\/\/wa\.me\/260977123456\?text=/);
    const text = decodeURIComponent(link.split('text=')[1]!);
    expect(text).toContain('Dear Ann,');
    expect(text).toContain('https://hmmi-activity-book.web.app');
    expect(text).toContain('choose ann@example.com');
    expect(inviteLink('Ann Banda', null, 'ann@example.com')).toMatch(/^https:\/\/wa\.me\/\?text=/);
  });

  it('knows who still needs a phone number, leaving children out', () => {
    expect(needsPhone({ phone: null })).toBe(true);
    expect(needsPhone({ phone: '0977' })).toBe(true);
    expect(needsPhone({ phone: '0977 123456' })).toBe(false);
    expect(needsPhone({ phone: null, familyRole: 'child' })).toBe(false);
  });

  it('opens WhatsApp to a Zambian number, and knows one message per person per service', () => {
    expect(whatsApp('0977 123456', 'Hi there')).toBe('https://wa.me/260977123456?text=Hi%20there');
    expect(whatsApp('+260 977-123-456', 'x')).toMatch(/^https:\/\/wa\.me\/260977123456/);
    expect(whatsApp(null, 'x')).toBeNull();
    expect(messageId('2026-12-12~sabbath-service', 'MEM-1')).toBe('2026-12-12~sabbath-service_MEM-1_whatsapp');
  });
});
