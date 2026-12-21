import { signInBotUpdate, telegramSecretValid } from '@rugo/adapters';
import { readText } from '../../../../../server/api';
import { container } from '../../../../../server/container';

export const dynamic = 'force-dynamic';

/** In English, Hindi and Marathi: the bot does not know the app's language. */
const SAY = {
  share:
    'To sign in to Rugo, tap the button below to share your phone number.\nRugo में साइन इन करने के लिए नीचे बटन दबाकर अपना फ़ोन नंबर शेयर करें।\nRugo मध्ये साइन इन करण्यासाठी खालील बटण दाबून तुमचा फोन नंबर शेअर करा.',
  button: 'Share my phone number',
  proven:
    'Thank you, your number is confirmed. Go back to the Rugo app.\nधन्यवाद, आपका नंबर कन्फ़र्म हो गया। Rugo ऐप पर वापस जाएँ।\nधन्यवाद, तुमचा नंबर कन्फर्म झाला. Rugo ॲपवर परत जा.',
  invalid:
    'This sign-in link has expired or was already used. Start again in the Rugo app.\nयह साइन-इन लिंक पुराना हो गया है। Rugo ऐप में फिर से शुरू करें।\nही साइन-इन लिंक जुनी झाली आहे. Rugo ॲपमध्ये पुन्हा सुरू करा.',
  otherNumber:
    'This Telegram account has a different number from the one typed in the Rugo app. Type your Telegram number in the app, or sign in with WhatsApp.\nइस Telegram खाते का नंबर Rugo ऐप में लिखे नंबर से अलग है।\nया Telegram खात्याचा नंबर Rugo ॲपमध्ये लिहिलेल्या नंबरपेक्षा वेगळा आहे.',
  useButton:
    'Typing the number does not work. Please tap the "Share my phone number" button below (if you do not see it, tap the keyboard icon next to the message box).\nनंबर टाइप करने से काम नहीं होगा। कृपया नीचे "Share my phone number" बटन दबाएँ (न दिखे तो मैसेज बॉक्स के पास कीबोर्ड आइकन दबाएँ)।\nनंबर टाइप करून चालणार नाही. कृपया खालील "Share my phone number" बटण दाबा (दिसत नसल्यास मेसेज बॉक्सजवळील कीबोर्ड आयकॉन दाबा).',
  notOwn:
    'Please use the button to share your own number.\nकृपया बटन से अपना नंबर शेयर करें।\nकृपया बटण वापरून तुमचा नंबर शेअर करा.',
  hello:
    'This bot only signs you in to the Rugo app. Open the Rugo app and choose Telegram.\nयह बॉट सिर्फ़ Rugo ऐप में साइन इन के लिए है।\nहा बॉट फक्त Rugo ॲपमध्ये साइन इन करण्यासाठी आहे.',
};

/**
 * Messages to Rugo's Telegram sign-in bot. Always answers 200 once the secret matches: Telegram retries
 * anything else.
 */
export async function POST(request: Request): Promise<Response> {
  const { telegramSignIn, appAuth, log } = container();
  if (!telegramSignIn) return new Response('Not found', { status: 404 });
  if (!telegramSecretValid(telegramSignIn.secret, request.headers.get('x-telegram-bot-api-secret-token')))
    return new Response('Forbidden', { status: 403 });
  let body: unknown = null;
  try {
    body = JSON.parse(await readText(request));
  } catch {
    return new Response('ok');
  }
  const update = signInBotUpdate(body);
  if (!update) return new Response('ok');
  const { bot } = telegramSignIn;
  try {
    if (update.kind === 'text') {
      const outcome = await appAuth.openTelegram(update.userId, update.text);
      log.info({ outcome }, 'telegram sign-in opened');
      if (outcome === 'ask-contact') await bot.askContact(update.chatId, SAY.share, SAY.button);
      else if (outcome === 'use-button') await bot.askContact(update.chatId, SAY.useButton, SAY.button);
      else if (outcome === 'done') await bot.say(update.chatId, SAY.proven);
      else if (outcome === 'invalid') await bot.say(update.chatId, SAY.invalid);
      else await bot.say(update.chatId, SAY.hello);
    } else {
      const outcome = await appAuth.proveTelegram(update.userId, {
        userId: update.contactUserId,
        phone: update.phone,
      });
      log.info({ outcome }, 'telegram sign-in contact');
      const reply = {
        proven: SAY.proven,
        repeat: SAY.proven,
        'not-own': SAY.notOwn,
        'other-number': SAY.otherNumber,
        'no-match': SAY.invalid,
      }[outcome];
      if (outcome === 'not-own') await bot.askContact(update.chatId, reply, SAY.button);
      else await bot.say(update.chatId, reply);
    }
  } catch (error) {
    log.error({ err: error }, 'telegram sign-in failed');
  }
  return new Response('ok');
}
