import type { Repositories } from '../../shared/ports';

export type Language = 'mr' | 'hi' | 'en';

/** Plain-language updates a customer is told about. Anything not listed here (notes, contact attempts, staff
 * assignments, internal links) is never shown. */
export const STATE_UPDATES: Record<string, { kind: string; title: string }> = {
  SOURCING: { kind: 'progress', title: 'We are finding providers for your request' },
  OPTIONS_READY: { kind: 'action', title: 'Options are ready: choose one' },
  PURCHASE_APPROVED: { kind: 'progress', title: 'You chose an option. We are arranging the visit' },
  FULFILLING: { kind: 'progress', title: 'Your visit is being arranged' },
  COMPLETED: { kind: 'done', title: 'Done. Tell us how it went' },
  CANCELLED: { kind: 'closed', title: 'Your request was cancelled' },
  FAILED: { kind: 'closed', title: 'We could not complete this request' },
};
const BOOKING_UPDATES: Record<string, { kind: string; title: string }> = {
  'booking.confirmed': { kind: 'good', title: 'Your visit is confirmed' },
  'booking.declined': { kind: 'progress', title: 'The provider could not take it. We are finding another' },
  'booking.cancelled': { kind: 'closed', title: 'Your visit was cancelled' },
  'booking.completed': { kind: 'done', title: 'The visit is done' },
  'booking.not_delivered': { kind: 'progress', title: 'The visit did not happen. We are looking into it' },
};

const HI: Record<string, string> = {
  'We have your request': 'हमें आपका अनुरोध मिल गया है',
  'We are finding providers for your request': 'हम आपके अनुरोध के लिए सेवा देने वाले ढूँढ रहे हैं',
  'Options are ready: choose one': 'विकल्प तैयार हैं: एक चुनें',
  'You chose an option. We are arranging the visit': 'आपने एक विकल्प चुना। हम विज़िट की व्यवस्था कर रहे हैं',
  'Your visit is being arranged': 'आपकी विज़िट की व्यवस्था हो रही है',
  'Done. Tell us how it went': 'हो गया। बताइए कैसा रहा',
  'Your request was cancelled': 'आपका अनुरोध रद्द कर दिया गया',
  'We could not complete this request': 'हम यह अनुरोध पूरा नहीं कर सके',
  'Your visit is confirmed': 'आपकी विज़िट पक्की हो गई है',
  'The provider could not take it. We are finding another': 'सेवा देने वाला यह नहीं ले सका। हम दूसरा ढूँढ रहे हैं',
  'Your visit was cancelled': 'आपकी विज़िट रद्द हो गई',
  'The visit is done': 'विज़िट पूरी हो गई',
  'The visit did not happen. We are looking into it': 'विज़िट नहीं हुई। हम इसे देख रहे हैं',
  '{shop} answered': '{shop} ने जवाब दिया',
  'We could not reach {shop}': '{shop} से संपर्क नहीं हो सका',
  'You asked: {question}': 'आपने पूछा: {question}',
  'Visit: {when}': 'विज़िट: {when}',
  'Open Rugo to see it': 'देखने के लिए Rugo खोलें',
  '{n} new updates': '{n} नए अपडेट',
};
const MR: Record<string, string> = {
  'We have your request': 'तुमची विनंती आम्हाला मिळाली आहे',
  'We are finding providers for your request': 'तुमच्या विनंतीसाठी आम्ही सेवा देणारे शोधत आहोत',
  'Options are ready: choose one': 'पर्याय तयार आहेत: एक निवडा',
  'You chose an option. We are arranging the visit': 'तुम्ही एक पर्याय निवडला. आम्ही भेटीची व्यवस्था करत आहोत',
  'Your visit is being arranged': 'तुमच्या भेटीची व्यवस्था होत आहे',
  'Done. Tell us how it went': 'झाले. कसे झाले ते आम्हाला सांगा',
  'Your request was cancelled': 'तुमची विनंती रद्द झाली',
  'We could not complete this request': 'आम्ही ही विनंती पूर्ण करू शकलो नाही',
  'Your visit is confirmed': 'तुमची भेट निश्चित झाली आहे',
  'The provider could not take it. We are finding another': 'सेवा देणाऱ्याला हे घेता आले नाही. आम्ही दुसरा शोधत आहोत',
  'Your visit was cancelled': 'तुमची भेट रद्द झाली',
  'The visit is done': 'भेट पूर्ण झाली',
  'The visit did not happen. We are looking into it': 'भेट झाली नाही. आम्ही याकडे लक्ष देत आहोत',
  '{shop} answered': '{shop} यांनी उत्तर दिले',
  'We could not reach {shop}': '{shop} यांच्याशी संपर्क झाला नाही',
  'You asked: {question}': 'तुम्ही विचारले: {question}',
  'Visit: {when}': 'भेट: {when}',
  'Open Rugo to see it': 'पाहण्यासाठी Rugo उघडा',
  '{n} new updates': '{n} नवीन अपडेट',
};

/** The customer's words for an English phrase, with {placeholders} filled in. */
export function say(language: Language, english: string, vars: Record<string, string | number> = {}): string {
  const text = (language === 'hi' ? HI : language === 'mr' ? MR : {})[english] ?? english;
  return text.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));
}
/** Every phrase has a translation (checked by a test). */
export const UPDATE_PHRASES = { hi: HI, mr: MR };

export interface CustomerUpdate {
  id: string;
  /** Null for answers from a business. */
  requestId: string | null;
  reference: string;
  kind: string;
  title: string;
  detail: string | null;
  at: Date;
  /** For a business's answer: whether it can be rated, and the customer's rating. */
  answer?: { rating: 'helpful' | 'wrong' | null };
}

/** A customer's updates, newest first, in their language: for the app's Updates feed and phone notifications. */
export async function customerUpdates(
  repos: Repositories,
  customerId: string,
  language: Language,
): Promise<CustomerUpdate[]> {
  const locale = language === 'en' ? 'en-IN' : `${language}-IN`;
  const updates: CustomerUpdate[] = [];
  for (const request of await repos.requests.listByCustomer(customerId)) {
    const booking = await repos.fulfilment.latestBooking(request.id);
    const visit = booking?.appointmentStart
      ? say(language, 'Visit: {when}', {
          when: booking.appointmentStart.toLocaleString(locale, {
            timeZone: 'Asia/Kolkata',
            weekday: 'short',
            day: 'numeric',
            month: 'short',
            hour: 'numeric',
            minute: '2-digit',
          }),
        })
      : null;
    for (const event of await repos.requests.events(request.id)) {
      const known =
        event.type === 'request.created'
          ? { kind: 'progress', title: 'We have your request' }
          : event.type === 'request.state_changed'
            ? STATE_UPDATES[String(event.payload.to)]
            : BOOKING_UPDATES[event.type];
      if (!known) continue;
      updates.push({
        id: event.id,
        requestId: request.id,
        reference: request.reference,
        kind: known.kind,
        title: say(language, known.title),
        detail: event.type === 'booking.confirmed' ? visit : null,
        at: event.occurredAt,
      });
    }
  }
  const calls = await repos.conversations.listAppCalls(customerId);
  for (const q of await repos.conversations.shopQuestions({ conversationIds: calls.map((c) => c.id) })) {
    if (q.status === 'open') continue;
    const asked = say(language, 'You asked: {question}', { question: q.question });
    updates.push({
      id: q.id,
      requestId: null,
      reference: q.shop,
      kind: q.status === 'answered' ? 'good' : 'closed',
      title: say(language, q.status === 'answered' ? '{shop} answered' : 'We could not reach {shop}', { shop: q.shop }),
      detail: q.status === 'answered' ? `${asked}\n${q.answer ?? ''}` : asked,
      at: q.answeredAt ?? q.createdAt,
      ...(q.status === 'answered' ? { answer: { rating: q.rating } } : {}),
    });
  }
  return updates.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 50);
}
