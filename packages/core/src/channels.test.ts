import { describe, expect, it } from 'vitest';
import {
  agentOutput,
  asksForHuman,
  asksForSecret,
  consentAnswer,
  isStop,
  isUnsafeReply,
  mentionsDanger,
  redactSecrets,
  render,
  REQUEST_STATES,
  SCRIPT,
} from './index';

describe('consent answers', () => {
  it.each(['yes', 'Yes, I agree', 'haan', 'हो', 'हाँ ठीक है', 'okay'])('yes: %s', (t) =>
    expect(consentAnswer(t)).toBe('yes'),
  );
  it.each(['no', 'nahi', 'नको', "I don't want that"])('no: %s', (t) => expect(consentAnswer(t)).toBe('no'));
  it.each(['', 'what?', 'yes and no', 'I do not agree, ok', 'yesterday', 'know'])('unclear: %s', (t) =>
    expect(consentAnswer(t)).not.toBe('yes'),
  );
});

describe('secrets', () => {
  it.each(['my otp is 4 8 2 9 1 1', 'UPI PIN 1234', 'password 98765', 'ओटीपी १२३४५६'])('removes digits: %s', (t) =>
    expect(redactSecrets(t)).not.toMatch(/\p{Nd}{3}|\p{Nd} \p{Nd} \p{Nd}/u),
  );
  it('removes card-length numbers without any keyword', () =>
    expect(redactSecrets('4111 1111 1111 1111')).not.toMatch(/\d/));
  it.each(['my pin code is 411045', 'Pincode 411045', 'घर वाकड में है, पिन कोड 411045।', 'बाणेर, पिनकोड 411045.'])(
    'keeps an area PIN code and does not treat it as a secret: %s',
    (t) => {
      expect(redactSecrets(t)).toContain('411045');
      expect(asksForSecret(t)).toBe(false);
    },
  );
  it.each(['पिन 4821', 'my pin code is 411045 and the OTP is 9921'])('still catches a real secret: %s', (t) => {
    expect(asksForSecret(t)).toBe(true);
    expect(redactSecrets(t)).not.toMatch(/\p{Nd}{4}/u);
  });
});

describe('unsafe agent replies', () => {
  it.each([
    'Your visit is booked',
    'Payment received',
    'I contacted three providers',
    'It is confirmed',
    'That will be ₹499',
    'about 500 rupees',
    'Please tell me the OTP',
    'They are on the way',
    'I guarantee it',
  ])('blocks: %s', (t) => expect(isUnsafeReply(t)).toBe(true));
  it.each(['Which locality are you in?', 'What is your area PIN code?', 'When would you like a visit?'])(
    'allows: %s',
    (t) => expect(isUnsafeReply(t)).toBe(false),
  );
});

it('recognises people, danger and stop', () => {
  expect(asksForHuman('can I talk to a person')).toBe(true);
  expect(mentionsDanger('there is smoke coming out')).toBe(true);
  expect(isStop(' STOP. ')).toBe(true);
  expect(isStop('please stop the noise')).toBe(false);
});

it('the agent has no way to act in the world', () => {
  for (const action of ['book', 'approve', 'contact_provider', 'send_message', 'pay', 'transition']) {
    expect(agentOutput.safeParse({ action, text: 'x' }).success).toBe(false);
  }
  expect(agentOutput.safeParse({ action: 'update_draft', text: 'x', fields: { state: 'COMPLETED' } }).success).toBe(
    false,
  );
  expect(agentOutput.safeParse({ action: 'say', text: 'x', tool: 'pay' }).success).toBe(false);
});

it('discloses AI first and never claims an unearned status', () => {
  expect(SCRIPT.opening).toMatch(/AI assistant/);
  for (const state of REQUEST_STATES) {
    const text = render('request_status', { reference: 'RG-1', state, simulated: true, url: '' });
    expect(text).toMatch(/^SIMULATED/);
    expect(text).toMatch(/STOP/);
    if (!['FULFILLING', 'COMPLETED'].includes(state)) expect(text).not.toMatch(/provider confirmed|completed/);
  }
});
