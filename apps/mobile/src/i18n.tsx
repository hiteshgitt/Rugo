import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from './api';
import { useAuth } from './auth';
import { HI, MR } from './strings';

/**
 * The app's screens in Marathi, Hindi or English. Text is keyed by its English wording; a missing translation shows
 * the English. The language follows the customer's profile (the same one Rugo speaks on calls) and is remembered on
 * the phone, so the sign-in screen uses it too. Messages from the server stay in English for now.
 */
export type Language = 'mr' | 'hi' | 'en';
const KEY = 'rugo.language';
const DICTIONARIES: Record<Language, Record<string, string>> = { en: {}, hi: HI, mr: MR };

/** `{name}` in the text is replaced by `vars.name`. */
export type Translate = (english: string, vars?: Record<string, string | number>) => string;
export const translate =
  (language: Language): Translate =>
  (english, vars) => {
    const text = DICTIONARIES[language][english] ?? english;
    return vars ? text.replace(/\{(\w+)\}/g, (all, name: string) => String(vars[name] ?? all)) : text;
  };
/** Dates and numbers written the local way. */
export const LOCALES: Record<Language, string> = { en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN' };

interface I18n {
  language: Language;
  setLanguage(language: Language): void;
  t: Translate;
  locale: string;
}
const I18nContext = createContext<I18n | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const { signedIn } = useAuth();
  const [language, setChosen] = useState<Language>('en');
  const setLanguage = useCallback((l: Language) => {
    setChosen(l);
    void SecureStore.setItemAsync(KEY, l).catch(() => undefined);
  }, []);
  useEffect(() => {
    void SecureStore.getItemAsync(KEY)
      .then((l) => (l === 'mr' || l === 'hi' || l === 'en' ? setChosen(l) : undefined))
      .catch(() => undefined);
  }, []);
  // Once signed in, the profile's language wins: it is what Rugo speaks on calls.
  useEffect(() => {
    if (signedIn)
      void api
        .me()
        .then((p) => setLanguage(p.preferredLanguage))
        .catch(() => undefined);
  }, [signedIn, setLanguage]);
  const value = useMemo<I18n>(
    () => ({ language, setLanguage, t: translate(language), locale: LOCALES[language] }),
    [language, setLanguage],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const i18n = useContext(I18nContext);
  if (!i18n) throw new Error('useI18n outside LanguageProvider');
  return i18n;
}
