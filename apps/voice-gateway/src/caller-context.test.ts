import { describe, expect, it } from 'vitest';
import { appCallerContext } from './server';

const ticket = {
  kind: 'customer' as const,
  id: 'c1',
  phone: '+919812345678',
  name: 'Hitesh',
  pinCode: null,
  place: null,
  language: 'mr',
  recent: 'AC repair request RG-1, status: received',
  ask: null,
  previous: null,
};

describe('what Rugo is told about an app caller', () => {
  it('greets a new call by name and asks about their latest request', () => {
    const context = appCallerContext(ticket);
    expect(context).toContain("Their name is Hitesh. Start with a short greeting by name and say you are Rugo's AI");
    expect(context).toContain('Their most recent request with Rugo: AC repair request RG-1');
    expect(context).toContain('Greet them in Marathi');
  });

  it('carries on after a dropped call: no fresh introduction, and the places already found', () => {
    const context = appCallerContext({
      ...ticket,
      previous:
        'Their previous call started 2 minutes ago and may have dropped. Their last words on it: pathology lab near Parvani clinic. Rugo had searched for pathology lab near Parvani clinic Ravet and found: SP Hitech Pathology (Mukai Chowk, Ravet).',
    });
    expect(context).toContain('They are calling back. Their previous call started 2 minutes ago');
    expect(context).toContain('SP Hitech Pathology (Mukai Chowk, Ravet)');
    expect(context).toContain('Do not introduce yourself again');
    expect(context).toContain('by name (Hitesh)');
    expect(context).not.toContain('Start with a short greeting by name');
    // The older request would only interrupt the conversation they are trying to finish.
    expect(context).not.toContain('Their most recent request');
    expect(context).toContain('Greet them in Marathi');
  });
});
