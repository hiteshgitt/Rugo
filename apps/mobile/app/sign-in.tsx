import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState, KeyboardAvoidingView, Linking, Platform, ScrollView, Text, View } from 'react-native';
import { Orb } from '../src/orb';
import { api, ApiError, type Channel } from '../src/api';
import { useAuth } from '../src/auth';
import { useI18n, type Language } from '../src/i18n';
import {
  firebaseProblem,
  firebaseProof,
  firebaseReady,
  sendFirebaseCode,
  type Confirmation,
} from '../src/firebase-phone';
import { Backdrop, Button, ErrorText, Field, Muted, styles } from '../src/ui';

/**
 * A Rugo code (test numbers); for every other number, free: a WhatsApp message to Rugo or sharing the number
 * with Rugo's Telegram bot (the person chooses when both are on); or a Firebase code when neither is set up.
 */
type MessageSignIn = { channel: Channel; challengeId: string; code: string; link: string };
type Step =
  | { name: 'phone' }
  | { name: 'code'; challengeId: string; hint?: string }
  | { name: 'choose'; options: Channel[] }
  | ({ name: 'message'; opened: boolean } & MessageSignIn)
  | ({ name: 'message-notice' } & MessageSignIn)
  | { name: 'firebase-code'; confirmation: Confirmation; e164: string }
  | { name: 'notice'; challengeId: string; code: string }
  | { name: 'firebase-notice'; idToken: string };

const LANGUAGES: { code: Language; label: string }[] = [
  { code: 'mr', label: 'मराठी' },
  { code: 'hi', label: 'हिंदी' },
  { code: 'en', label: 'English' },
];

export default function SignIn() {
  const { signedInWith } = useAuth();
  const { t, language, setLanguage } = useI18n();
  const [step, setStep] = useState<Step>({ name: 'phone' });
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** Tapped a language here: it is saved to the account, new or existing, instead of the account's older one. */
  const [picked, setPicked] = useState(false);

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('Something went wrong. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  /** Firebase's errors as the caller's own words, shown like the server's. */
  const firebaseError = (e: unknown) => new ApiError('FIREBASE', t(firebaseProblem(e)), 0);

  const sendCode = (channel?: Channel) =>
    run(async () => {
      const r = await api.startSignIn(phone, channel);
      setCode('');
      if ('method' in r && r.method === 'choose') return setStep({ name: 'choose', options: r.options });
      if ('link' in r) {
        const m = { channel: r.method, challengeId: r.challengeId, code: r.code, link: r.link };
        setStep({ name: 'message', opened: false, ...m });
        return openChannel(m);
      }
      if ('method' in r && r.method === 'firebase') {
        if (!firebaseReady) throw new ApiError('OUTDATED', t('Update the Rugo app to sign in with this number.'), 0);
        const confirmation = await sendFirebaseCode(r.phone).catch((e: unknown) => {
          throw firebaseError(e);
        });
        return setStep({ name: 'firebase-code', confirmation, e164: r.phone });
      }
      setStep({ name: 'code', challengeId: r.challengeId, ...(r.devCode ? { hint: r.devCode } : {}) });
    });

  /** After either kind of code: keep the session, and set up a new account's language. */
  async function signedIn(r: { token: string; created: boolean }) {
    await signedInWith(r.token);
    // A new account starts in the language chosen here, and a language tapped here replaces an existing
    // account's (the profile is what Rugo speaks on calls).
    if ((r.created && language !== 'en') || picked) {
      await api.updateMe({ preferredLanguage: language }).catch(() => undefined);
      setLanguage(language);
    }
    router.replace(r.created ? '/profile' : '/home');
  }

  async function openChannel(m: MessageSignIn) {
    try {
      await Linking.openURL(m.link);
      setStep((s) => (s.name === 'message' && s.challengeId === m.challengeId ? { ...s, opened: true } : s));
    } catch {
      setError(
        m.channel === 'telegram'
          ? t('Could not open Telegram. Is it installed on this phone?')
          : t('Could not open WhatsApp. Is it installed on this phone?'),
      );
    }
  }

  /** Asks Rugo whether WhatsApp or Telegram has proved the number; signs in, or asks a new number to accept the notice. */
  const checking = useRef(false);
  async function checkProof(m: MessageSignIn, acceptNotice: boolean): Promise<void> {
    if (checking.current) return;
    checking.current = true;
    try {
      const r = await api.proofCheck(m.challengeId, m.code, acceptNotice);
      if (r.status === 'signed-in') await signedIn(r);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'CONSENT_REQUIRED') setStep({ name: 'message-notice', ...m });
      else if (e instanceof ApiError && e.code === 'UNAUTHENTICATED') {
        setStep({ name: 'phone' });
        setError(t('The sign-in has expired. Start again.'));
      } else if (acceptNotice) throw e;
      // Otherwise (no connection), the next check tries again.
    } finally {
      checking.current = false;
    }
  }

  // While waiting for WhatsApp or Telegram: check every 3 seconds, and at once on coming back to the app.
  // Restarts only for a new sign-in (waitingId).
  const waitingFor = step.name === 'message' ? step : null;
  const waitingId = waitingFor?.challengeId;
  useEffect(() => {
    if (!waitingFor) return;
    const m: MessageSignIn = {
      channel: waitingFor.channel,
      challengeId: waitingFor.challengeId,
      code: waitingFor.code,
      link: waitingFor.link,
    };
    const timer = setInterval(() => void checkProof(m, false), 3000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void checkProof(m, false);
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [waitingId]);

  /** Firebase's proof of the number goes to Rugo; a new number is asked to accept the notice first. */
  const finishFirebase = (idToken: string, acceptNotice: boolean) =>
    run(async () => {
      try {
        await signedIn(await api.firebaseSignIn(idToken, acceptNotice));
      } catch (e) {
        if (e instanceof ApiError && e.code === 'CONSENT_REQUIRED') setStep({ name: 'firebase-notice', idToken });
        else throw e;
      }
    });

  const verifyFirebase = (confirmation: Confirmation, e164: string, value: string) =>
    run(async () => {
      const idToken = await firebaseProof(confirmation, value, e164).catch((e: unknown) => {
        throw firebaseError(e);
      });
      try {
        await signedIn(await api.firebaseSignIn(idToken, false));
      } catch (e) {
        if (e instanceof ApiError && e.code === 'CONSENT_REQUIRED') setStep({ name: 'firebase-notice', idToken });
        else throw e;
      }
    });

  const verify = (challengeId: string, value: string, acceptNotice: boolean) =>
    run(async () => {
      try {
        await signedIn(await api.verifySignIn(challengeId, value, acceptNotice));
      } catch (e) {
        if (e instanceof ApiError && e.code === 'CONSENT_REQUIRED')
          setStep({ name: 'notice', challengeId, code: value });
        else throw e;
      }
    });

  return (
    <Backdrop>
      <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: 'center', marginTop: 12 }}>
            <Orb size={150} />
            <Text style={[styles.serif, { marginTop: 8 }]}>Rugo</Text>
          </View>
          {step.name === 'phone' && (
            <View>
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
                {LANGUAGES.map((l) => (
                  <View key={l.code} style={{ flexGrow: 1 }}>
                    <Button
                      title={l.label}
                      kind={language === l.code ? 'primary' : 'quiet'}
                      onPress={() => {
                        setLanguage(l.code);
                        setPicked(true);
                      }}
                    />
                  </View>
                ))}
              </View>
              <Muted>
                {t(
                  'Sign in with your mobile number. If you have called Rugo before, you will see those requests here.',
                )}
              </Muted>
              <View style={{ height: 16 }} />
              <Field
                label={t('Mobile number')}
                value={phone}
                onChangeText={setPhone}
                keyboardType="phone-pad"
                autoComplete="tel"
                textContentType="telephoneNumber"
                placeholder="98765 43210"
                maxLength={16}
              />
              <ErrorText>{error}</ErrorText>
              <Button
                title={t('Send code')}
                onPress={() => sendCode()}
                busy={busy}
                disabled={phone.replace(/\D/g, '').length < 10}
              />
            </View>
          )}
          {(step.name === 'code' || step.name === 'firebase-code') && (
            <View>
              <Muted>
                {t('Enter the 6-digit code sent to {phone}. Rugo will never ask you to say a code on a call.', {
                  phone,
                })}
              </Muted>
              {step.name === 'code' && step.hint ? <Muted>{`Development code: ${step.hint}`}</Muted> : null}
              <View style={{ height: 16 }} />
              <Field
                label={t('Code')}
                value={code}
                onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
                keyboardType="number-pad"
                autoComplete="one-time-code"
                textContentType="oneTimeCode"
                maxLength={6}
              />
              <ErrorText>{error}</ErrorText>
              <Button
                title={t('Continue')}
                onPress={() =>
                  step.name === 'code'
                    ? verify(step.challengeId, code, false)
                    : verifyFirebase(step.confirmation, step.e164, code)
                }
                busy={busy}
                disabled={code.length !== 6}
              />
              <View style={{ height: 12 }} />
              <Button title={t('Use another number')} kind="quiet" onPress={() => setStep({ name: 'phone' })} />
            </View>
          )}
          {step.name === 'choose' && (
            <View style={{ gap: 12 }}>
              <Text style={styles.heading}>{t('How should we confirm your number?')}</Text>
              <Muted>{t('Both are free. Use the app that has the number {phone}.', { phone })}</Muted>
              <ErrorText>{error}</ErrorText>
              {step.options.map((option) => (
                <Button
                  key={option}
                  title={option === 'telegram' ? t('Continue with Telegram') : t('Continue with WhatsApp')}
                  onPress={() => sendCode(option)}
                  busy={busy}
                />
              ))}
              <Button title={t('Use another number')} kind="quiet" onPress={() => setStep({ name: 'phone' })} />
            </View>
          )}
          {step.name === 'message' && step.channel === 'whatsapp' && (
            <View style={{ gap: 12 }}>
              <Text style={styles.heading}>{t('Confirm your number on WhatsApp')}</Text>
              <Muted>
                {t(
                  'WhatsApp opens with a message to Rugo. Press send, then come back here. It is free, and Rugo will never ask you to share a code with anyone.',
                )}
              </Muted>
              <Text style={styles.body}>{t('Your code: {code}', { code: step.code })}</Text>
              {step.opened ? <Muted>{t('Waiting for your WhatsApp message…')}</Muted> : null}
              <ErrorText>{error}</ErrorText>
              <Button title={t('Open WhatsApp')} onPress={() => openChannel(step)} />
              <Button title={t('Use another number')} kind="quiet" onPress={() => setStep({ name: 'phone' })} />
            </View>
          )}
          {step.name === 'message' && step.channel === 'telegram' && (
            <View style={{ gap: 12 }}>
              <Text style={styles.heading}>{t('Confirm your number on Telegram')}</Text>
              <Muted>
                {t(
                  "Telegram opens Rugo's sign-in bot. Tap Start, then Share my phone number, then come back here. It is free.",
                )}
              </Muted>
              {step.opened ? <Muted>{t('Waiting for Telegram…')}</Muted> : null}
              <ErrorText>{error}</ErrorText>
              <Button title={t('Open Telegram')} onPress={() => openChannel(step)} />
              <Button title={t('Use another number')} kind="quiet" onPress={() => setStep({ name: 'phone' })} />
            </View>
          )}
          {(step.name === 'notice' || step.name === 'firebase-notice' || step.name === 'message-notice') && (
            <View style={{ gap: 12 }}>
              <Text style={styles.heading}>{t('Before we create your account')}</Text>
              <Text style={styles.body}>
                {t(
                  'Rugo keeps your number, your name and the details of your requests to arrange services for you. You can see, download or delete your data at any time from My details.',
                )}
              </Text>
              <Muted>
                {t('Privacy notice version {version} (draft, under legal review).', { version: 'draft-1' })}
              </Muted>
              <ErrorText>{error}</ErrorText>
              <Button
                title={t('I agree, create my account')}
                onPress={() =>
                  step.name === 'notice'
                    ? verify(step.challengeId, step.code, true)
                    : step.name === 'message-notice'
                      ? run(() => checkProof(step, true))
                      : finishFirebase(step.idToken, true)
                }
                busy={busy}
              />
              <Button title={t('Cancel')} kind="quiet" onPress={() => setStep({ name: 'phone' })} />
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Backdrop>
  );
}
