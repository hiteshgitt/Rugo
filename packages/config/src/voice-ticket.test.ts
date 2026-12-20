import { describe, expect, it } from 'vitest';
import { createCustomerVoiceTicket, createVoiceTicket, verifyCallTicket, verifyVoiceTicket } from './voice-ticket';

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

  it('carries a customer and their number, and is never accepted as a staff ticket', () => {
    const ticket = createCustomerVoiceTicket(secret, 'customer-1', '+919812345678', {}, 1_000);
    expect(verifyCallTicket(secret, ticket, 1_000)).toEqual({
      kind: 'customer',
      id: 'customer-1',
      phone: '+919812345678',
      name: null,
      pinCode: null,
      place: null,
      language: null,
      recent: null,
      ask: null,
      previous: null,
    });
    const rich = createCustomerVoiceTicket(secret, 'c', '+919812345678', {
      name: 'Asha',
      pinCode: '411045',
      place: { area: 'Baner', city: 'Pune', pinCode: '411045' },
      ask: 'Find a kirana shop near me',
      previous: 'Their previous call started 2 minutes ago and may have dropped.',
    });
    expect(verifyCallTicket(secret, rich)).toMatchObject({
      ask: 'Find a kirana shop near me',
      previous: 'Their previous call started 2 minutes ago and may have dropped.',
      name: 'Asha',
      pinCode: '411045',
      place: { area: 'Baner', city: 'Pune', pinCode: '411045' },
    });
    expect(verifyVoiceTicket(secret, ticket, 1_000)).toBeNull();
    expect(verifyCallTicket(secret, ticket, 61_001)).toBeNull();
    expect(verifyCallTicket(secret, createVoiceTicket(secret, 'staff-1', 1_000), 1_000)).toEqual({
      kind: 'staff',
      id: 'staff-1',
    });
  });
});
