import { describe, expect, it } from 'vitest';
import { TEMPLATES, fill, messageId, whatsApp } from '../../shared/messages';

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
