/**
 * The shop page's words in the shop's language (chosen when Rugo invites it; the shop can change it). Messages from
 * the server are translated here too when known. Drafts: a native speaker must check them before the pilot.
 */
export type ShopLanguage = 'mr' | 'hi' | 'en';

const HI: Record<string, string> = {
  '{shop} on Rugo': 'Rugo पर {shop}',
  Language: 'भाषा',
  'Your prices': 'आपके दाम',
  "When people near you ask Rugo how much something costs, Rugo tells them your price and your shop's name. Send your rate card or type your prices. You can send new prices any time with this link.":
    'जब आपके आस-पास के लोग Rugo से किसी चीज़ का दाम पूछते हैं, तो Rugo उन्हें आपका दाम और आपकी दुकान का नाम बताता है। अपना रेट कार्ड भेजें या दाम लिखें। इस लिंक से आप कभी भी नए दाम भेज सकते हैं।',
  'Questions from customers': 'ग्राहकों के सवाल',
  "People asked Rugo about your shop. Your answer goes straight to them, with your shop's name. Rugo never shares who asked.":
    'लोगों ने Rugo से आपकी दुकान के बारे में पूछा है। आपका जवाब आपकी दुकान के नाम के साथ सीधे उन तक जाता है। Rugo कभी नहीं बताता कि किसने पूछा।',
  'Thank you! {n} answer(s) sent.': 'धन्यवाद! {n} जवाब भेजे गए।',
  'No questions waiting right now.': 'अभी कोई सवाल बाकी नहीं है।',
  'Asked {when}': 'पूछा गया: {when}',
  'Your answer': 'आपका जवाब',
  'Double room ₹1,400 a night with breakfast, available today': 'डबल रूम ₹1,400 प्रति रात, नाश्ते के साथ, आज उपलब्ध',
  'Price for (optional)': 'किस चीज़ का दाम (ज़रूरी नहीं)',
  'Send to the customer': 'ग्राहक को भेजें',
  'Get new questions on Telegram': 'Telegram पर नए सवाल पाएँ',
  'Opens Telegram; press Start. Send /stop there to turn it off.':
    'Telegram खुलेगा; Start दबाएँ। बंद करने के लिए वहाँ /stop भेजें।',
  'Rugo could not find prices in that. Try a clearer photo or type them.':
    'Rugo को इसमें दाम नहीं मिले। साफ़ फ़ोटो लें या दाम लिखें।',
  'Thank you. {n} prices saved.': 'धन्यवाद। {n} दाम सेव हो गए।',
  'Rugo will tell people near you. Open this link again whenever your prices change.':
    'Rugo आपके आस-पास के लोगों को बताएगा। जब भी दाम बदलें, यह लिंक फिर से खोलें।',
  'Send more prices': 'और दाम भेजें',
  'Check your prices': 'अपने दाम जाँचें',
  'Correct anything Rugo read wrongly. Remove what you do not sell.':
    'Rugo ने जो गलत पढ़ा उसे ठीक करें। जो आप नहीं बेचते उसे हटा दें।',
  Item: 'चीज़',
  'Price in rupees': 'रुपये में दाम',
  'Remove {item}': '{item} हटाएँ',
  'Add a line': 'एक लाइन जोड़ें',
  'Saving…': 'सेव हो रहा है…',
  'Save {n} prices': '{n} दाम सेव करें',
  'Reading…': 'पढ़ रहा है…',
  'Take or upload a photo of your rate card': 'अपने रेट कार्ड की फ़ोटो लें या अपलोड करें',
  'Could not open that photo.': 'वह फ़ोटो नहीं खुल सकी।',
  'Or type them, one per line, like “Amul milk 1 L - 68”.': 'या हर लाइन में एक लिखें, जैसे “अमूल दूध 1 L - 68”।',
  Next: 'आगे',
  'This question was already answered. Thank you!': 'इस सवाल का जवाब पहले ही दिया जा चुका है। धन्यवाद!',
  'That is a lot of answers for one day. Thank you!': 'एक दिन के लिए इतने जवाब काफ़ी हैं। धन्यवाद!',
  'This link is not available': 'यह लिंक अब उपलब्ध नहीं है',
  'Question not found': 'सवाल नहीं मिला',
  'That is a lot of prices for one day. Send the rest tomorrow.': 'एक दिन के लिए इतने दाम काफ़ी हैं। बाकी कल भेजें।',
  'Too many in a short time. Try again in an hour.': 'कम समय में बहुत ज़्यादा। एक घंटे बाद फिर कोशिश करें।',
  'Could not read it just now. Try again in a minute, or type the prices.':
    'अभी पढ़ नहीं सके। एक मिनट बाद फिर कोशिश करें, या दाम लिखें।',
  'Could not reach Rugo. Check your connection and try again.': 'Rugo तक नहीं पहुँच सके। अपना इंटरनेट देखें और फिर कोशिश करें।',
  'That did not work. Try again.': 'यह नहीं हुआ। फिर कोशिश करें।',
};
const MR: Record<string, string> = {
  '{shop} on Rugo': 'Rugo वर {shop}',
  Language: 'भाषा',
  'Your prices': 'तुमच्या किमती',
  "When people near you ask Rugo how much something costs, Rugo tells them your price and your shop's name. Send your rate card or type your prices. You can send new prices any time with this link.":
    'तुमच्या जवळचे लोक Rugo ला एखाद्या वस्तूची किंमत विचारतात तेव्हा Rugo त्यांना तुमची किंमत आणि तुमच्या दुकानाचे नाव सांगतो. तुमचे रेट कार्ड पाठवा किंवा किमती लिहा. या लिंकवरून तुम्ही कधीही नवीन किमती पाठवू शकता.',
  'Questions from customers': 'ग्राहकांचे प्रश्न',
  "People asked Rugo about your shop. Your answer goes straight to them, with your shop's name. Rugo never shares who asked.":
    'लोकांनी Rugo ला तुमच्या दुकानाबद्दल विचारले आहे. तुमचे उत्तर तुमच्या दुकानाच्या नावासह थेट त्यांच्यापर्यंत जाते. कोणी विचारले हे Rugo कधीच सांगत नाही.',
  'Thank you! {n} answer(s) sent.': 'धन्यवाद! {n} उत्तरे पाठवली.',
  'No questions waiting right now.': 'आत्ता कोणताही प्रश्न बाकी नाही.',
  'Asked {when}': 'विचारले: {when}',
  'Your answer': 'तुमचे उत्तर',
  'Double room ₹1,400 a night with breakfast, available today': 'डबल रूम ₹1,400 एका रात्रीसाठी, नाश्त्यासह, आज उपलब्ध',
  'Price for (optional)': 'कशाची किंमत (ऐच्छिक)',
  'Send to the customer': 'ग्राहकाला पाठवा',
  'Get new questions on Telegram': 'Telegram वर नवीन प्रश्न मिळवा',
  'Opens Telegram; press Start. Send /stop there to turn it off.':
    'Telegram उघडेल; Start दाबा. बंद करण्यासाठी तिथे /stop पाठवा.',
  'Rugo could not find prices in that. Try a clearer photo or type them.':
    'Rugo ला यात किमती सापडल्या नाहीत. स्पष्ट फोटो घ्या किंवा किमती लिहा.',
  'Thank you. {n} prices saved.': 'धन्यवाद. {n} किमती जतन झाल्या.',
  'Rugo will tell people near you. Open this link again whenever your prices change.':
    'Rugo तुमच्या जवळच्या लोकांना सांगेल. किमती बदलल्या की ही लिंक पुन्हा उघडा.',
  'Send more prices': 'आणखी किमती पाठवा',
  'Check your prices': 'तुमच्या किमती तपासा',
  'Correct anything Rugo read wrongly. Remove what you do not sell.':
    'Rugo ने चुकीचे वाचलेले दुरुस्त करा. जे तुम्ही विकत नाही ते काढून टाका.',
  Item: 'वस्तू',
  'Price in rupees': 'रुपयांमध्ये किंमत',
  'Remove {item}': '{item} काढा',
  'Add a line': 'एक ओळ जोडा',
  'Saving…': 'जतन होत आहे…',
  'Save {n} prices': '{n} किमती जतन करा',
  'Reading…': 'वाचत आहे…',
  'Take or upload a photo of your rate card': 'तुमच्या रेट कार्डचा फोटो घ्या किंवा अपलोड करा',
  'Could not open that photo.': 'तो फोटो उघडता आला नाही.',
  'Or type them, one per line, like “Amul milk 1 L - 68”.': 'किंवा प्रत्येक ओळीत एक लिहा, जसे “अमूल दूध 1 L - 68”.',
  Next: 'पुढे',
  'This question was already answered. Thank you!': 'या प्रश्नाचे उत्तर आधीच दिले आहे. धन्यवाद!',
  'That is a lot of answers for one day. Thank you!': 'एका दिवसासाठी इतकी उत्तरे पुरेशी आहेत. धन्यवाद!',
  'This link is not available': 'ही लिंक आता उपलब्ध नाही',
  'Question not found': 'प्रश्न सापडला नाही',
  'That is a lot of prices for one day. Send the rest tomorrow.':
    'एका दिवसासाठी इतक्या किमती पुरेशा आहेत. बाकीच्या उद्या पाठवा.',
  'Too many in a short time. Try again in an hour.': 'कमी वेळात खूप जास्त. एका तासाने पुन्हा प्रयत्न करा.',
  'Could not read it just now. Try again in a minute, or type the prices.':
    'आत्ता वाचता आले नाही. एका मिनिटाने पुन्हा प्रयत्न करा, किंवा किमती लिहा.',
  'Could not reach Rugo. Check your connection and try again.':
    'Rugo पर्यंत पोहोचता आले नाही. तुमचे इंटरनेट तपासा आणि पुन्हा प्रयत्न करा.',
  'That did not work. Try again.': 'हे झाले नाही. पुन्हा प्रयत्न करा.',
};
/** Every phrase, for the translation coverage test. */
export const SHOP_PHRASES = { hi: HI, mr: MR };

export function shopWords(language: ShopLanguage) {
  const words = language === 'hi' ? HI : language === 'mr' ? MR : null;
  return (english: string, vars: Record<string, string | number> = {}) =>
    (words?.[english] ?? english).replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));
}

/** Locale for dates on the shop's page. */
export const shopLocale = (language: ShopLanguage) => (language === 'en' ? 'en-IN' : `${language}-IN`);

export const LANGUAGE_NAMES: Record<ShopLanguage, string> = { mr: 'मराठी', hi: 'हिंदी', en: 'English' };
