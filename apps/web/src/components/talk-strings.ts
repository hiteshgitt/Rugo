/**
 * The call screen's own words in the app's language (`?lang=` from the app). Cards with search results stay in
 * English for now. Drafts: a native speaker must check them before the pilot.
 */
const WORDS = {
  hi: {
    'Connecting…': 'जुड़ रहा है…',
    'Rugo is speaking': 'Rugo बोल रहा है',
    'Listening…': 'सुन रहा है…',
    'Call ended': 'कॉल खत्म हुई',
    'Tap to talk to Rugo': 'Rugo से बात करने के लिए टैप करें',
    'How can Rugo help today?': 'आज Rugo आपकी क्या मदद करे?',
    'You:': 'आप:',
    'Speak in Marathi, Hindi or English. Rugo can find shops and services nearby, compare prices, and pass your request to a person at Rugo.':
      'मराठी, हिंदी या अंग्रेज़ी में बोलें। Rugo आस-पास की दुकानें और सेवाएँ ढूँढ सकता है, दामों की तुलना कर सकता है, और आपकी रिक्वेस्ट Rugo के व्यक्ति तक पहुँचा सकता है।',
    'End call': 'कॉल खत्म करें',
    'Start talking to Rugo': 'Rugo से बात शुरू करें',
    'Tap to end': 'खत्म करने के लिए टैप करें',
    'Tap to talk again': 'फिर से बात करने के लिए टैप करें',
    'Tap to start': 'शुरू करने के लिए टैप करें',
  },
  mr: {
    'Connecting…': 'जोडत आहे…',
    'Rugo is speaking': 'Rugo बोलत आहे',
    'Listening…': 'ऐकत आहे…',
    'Call ended': 'कॉल संपला',
    'Tap to talk to Rugo': 'Rugo शी बोलण्यासाठी टॅप करा',
    'How can Rugo help today?': 'आज Rugo तुमची काय मदत करू शकतो?',
    'You:': 'तुम्ही:',
    'Speak in Marathi, Hindi or English. Rugo can find shops and services nearby, compare prices, and pass your request to a person at Rugo.':
      'मराठी, हिंदी किंवा इंग्रजीत बोला. Rugo जवळची दुकानं आणि सेवा शोधू शकतो, किमतींची तुलना करू शकतो, आणि तुमची रिक्वेस्ट Rugo मधील व्यक्तीपर्यंत पोहोचवू शकतो.',
    'End call': 'कॉल संपवा',
    'Start talking to Rugo': 'Rugo शी बोलणं सुरू करा',
    'Tap to end': 'संपवण्यासाठी टॅप करा',
    'Tap to talk again': 'पुन्हा बोलण्यासाठी टॅप करा',
    'Tap to start': 'सुरू करण्यासाठी टॅप करा',
  },
} as const;
export type TalkPhrase = keyof (typeof WORDS)['hi'];

export function talkWords(lang: string | null): (english: TalkPhrase) => string {
  const words = lang === 'hi' || lang === 'mr' ? WORDS[lang] : null;
  return (english) => words?.[english] ?? english;
}
