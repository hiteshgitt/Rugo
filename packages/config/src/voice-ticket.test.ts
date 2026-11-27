import { describe, expect, it } from 'vitest';
import { createVoiceTicket, verifyVoiceTicket } from './voice-ticket';

const secret = 'gateway-secret-gateway-secret-000';

describe('voice tickets', () => {
  it('names the member of staff for one minute', () => {
    const ticket = createVoiceTicket(secret, 'staff-1', 1_000);
    expect(verifyVoiceTicket(secret, ticket, 1_000)).toBe('staff-1');
    expect(verifyVoiceTicket(secret, ticket, 61_001)).toBeNull();
  });

  it('rejects forged, altered and malformed tickets', () => {
    const ticket = createVoiceTicket(secret, 'staff-1');
    expect(verifyVoiceTicket('another-secret-another-secret-000', ticket)).toBeNull();
    const [payload, signature] = ticket.split('.');
    const altered = Buffer.from(JSON.stringify({ staffId: 'admin', exp: Date.now() + 60_000 })).toString('base64url');
    expect(verifyVoiceTicket(secret, `${altered}.${signature}`)).toBeNull();
    for (const bad of ['', 'x', `${payload}`, `${payload}.${signature}.x`, 'a.b'])
      expect(verifyVoiceTicket(secret, bad)).toBeNull();
  });
});
