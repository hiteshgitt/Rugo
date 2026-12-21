/** Example requests shown on the public site's voice bar. */
export interface Prompt {
  language: string;
  /** BCP 47, so screen readers read it in the right language. */
  lang: string;
  text: string;
}

export const PROMPTS: Prompt[] = [
  { language: 'English', lang: 'en', text: 'Find an AC repair near Kothrud that is open now' },
  { language: 'हिंदी', lang: 'hi', text: '10 किलो आटा सबसे सस्ता कहाँ मिलेगा?' },
  { language: 'मराठी', lang: 'mr', text: 'माझ्या जवळचा इलेक्ट्रिशियन शोधा' },
  { language: 'English', lang: 'en', text: 'Ask the shop if they have it in stock' },
];

/** Step 1 starts on a different example than the hero, so the two bars don't mirror each other. */
export const STEP_PROMPTS = [...PROMPTS.slice(1), ...PROMPTS.slice(0, 1)];
