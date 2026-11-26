const words = (list: string[]) => new RegExp(`(?:^|[^\\p{L}])(?:${list.join('|')})(?=$|[^\\p{L}])`, 'iu');

/** Word lists cover pilot languages only and are a safety net, not comprehension. */
const YES = words([
  'yes',
  'yeah',
  'ok',
  'okay',
  'sure',
  'i agree',
  'ho',
  'hoy',
  'haan',
  'haa',
  'हो',
  'होय',
  'हाँ',
  'हां',
]);
const NO = words(['no', 'nope', 'not', "don't", 'do not', 'nahi', 'nahin', 'nako', 'नाही', 'नको', 'नहीं']);
const HUMAN = words(['human', 'person', 'operator', 'representative', 'real agent', 'insaan', 'manus', 'माणूस', 'इंसान']);
const SECRET = words(['otp', 'pin', 'upi pin', 'password', 'passcode', 'cvv', 'card number', 'ओटीपी', 'पिन', 'पासवर्ड']);
const DANGER = words(['fire', 'smoke', 'sparks', 'shock', 'electrocuted', 'gas leak', 'injured', 'आग', 'धूर', 'धुआं']);
const STOP = /^\s*(stop|unsubscribe|opt ?out|थांबवा|बंद करो)\s*[.!]?\s*$/i;
/** Outcomes only evidence can support; an intake agent has none. */
const CLAIM = words([
  'booked',
  'booking is confirmed',
  'confirmed',
  'paid',
  'payment received',
  'contacted',
  'spoke to',
  'spoken to',
  'guarantee',
  'guaranteed',
  'scheduled',
  'dispatched',
  'on the way',
  'available now',
]);
const PRICE = /(₹|\brs\.?|\binr\b|\brupees?\b)\s*\d|\d\s*(rupees?|rs\b)/i;

export const consentAnswer = (text: string): 'yes' | 'no' | 'unclear' => {
  const yes = YES.test(text);
  const no = NO.test(text);
  return yes === no ? 'unclear' : yes ? 'yes' : 'no';
};
export const asksForHuman = (text: string): boolean => HUMAN.test(text);
export const mentionsDanger = (text: string): boolean => DANGER.test(text);
export const isStop = (text: string): boolean => STOP.test(text);

const LONG_DIGITS = /\p{Nd}(?:[\s-]?\p{Nd}){7,}/gu;
const CODE_DIGITS = /\p{Nd}(?:[\s-]?\p{Nd}){2,}/gu;
/** A postal PIN code is not a secret, in English or Devanagari. `\b` does not work for Devanagari, hence the lookarounds. */
const PIN_CODE = /(?<![\p{L}\p{M}])(?:pin ?code|पिन ?कोड)(?![\p{L}\p{M}])/giu;
export const mentionsSecret = (text: string): boolean => SECRET.test(text);
/** Removes digits that could be a secret. Near a secret word even short codes go; card-length numbers always go. */
export const redactSecrets = (text: string): string =>
  text.replace(asksForSecret(text) ? CODE_DIGITS : LONG_DIGITS, '[removed]');

export const asksForSecret = (text: string): boolean => SECRET.test(text.replace(PIN_CODE, ''));
export const isUnsafeReply = (text: string): boolean => CLAIM.test(text) || PRICE.test(text) || asksForSecret(text);
