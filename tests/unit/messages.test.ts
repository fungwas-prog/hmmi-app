import { describe, expect, it } from 'vitest';
import { TEMPLATES, fill, isEmail, messageId, parseEmailRequest, whatsApp } from '../../shared/messages';

describe('messages after a service', () => {
  it('fills in the first name, the service and the church', () => {
    expect(fill(TEMPLATES.came, 'Ann Banda', 'Sabbath Service')).toBe(
      'Dear Ann, thank you for worshipping with us at the Sabbath Service today. God bless you and see you next week! – HMMI',
    );
    expect(fill('{name}', '  ', 'x')).toBe('friend');
  });

  it('opens WhatsApp to a Zambian number, and knows one message per person per service', () => {
    expect(whatsApp('0977 123456', 'Hi there')).toBe('https://wa.me/260977123456?text=Hi%20there');
    expect(whatsApp('+260 977-123-456', 'x')).toMatch(/^https:\/\/wa\.me\/260977123456/);
    expect(whatsApp(null, 'x')).toBeNull();
    expect(messageId('2026-12-12~sabbath-service', 'MEM-1')).toBe('2026-12-12~sabbath-service_MEM-1_whatsapp');
  });
});

describe('church emails', () => {
  it('checks the request and email addresses', () => {
    const ok = {
      serviceId: '2026-12-12~sabbath-service',
      serviceName: 'Sabbath Service',
      audience: 'came',
      template: 'Hi {name}',
      personIds: ['MEM-1', 'MEM-1', 'MEM-2'],
    };
    expect(parseEmailRequest(ok)?.personIds).toEqual(['MEM-1', 'MEM-2']);
    expect(parseEmailRequest({ ...ok, audience: 'all' })).toBeNull();
    expect(parseEmailRequest({ ...ok, personIds: ['../x'] })).toBeNull();
    expect(parseEmailRequest({ ...ok, template: ' ' })).toBeNull();
    expect(isEmail(' ann@gmail.com ')).toBe(true);
    expect(isEmail('ann@gmail')).toBe(false);
    expect(isEmail('a b@x.com')).toBe(false);
  });
});
