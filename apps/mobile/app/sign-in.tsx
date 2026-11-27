import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { Orb } from '../src/orb';
import { api, ApiError } from '../src/api';
import { useAuth } from '../src/auth';
import { Backdrop, Button, ErrorText, Field, Muted, styles } from '../src/ui';

type Step =
  | { name: 'phone' }
  | { name: 'code'; challengeId: string; hint?: string }
  | { name: 'notice'; challengeId: string; code: string };

export default function SignIn() {
  const { signedInWith } = useAuth();
  const [step, setStep] = useState<Step>({ name: 'phone' });
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const sendCode = () =>
    run(async () => {
      const r = await api.startSignIn(phone);
      setCode('');
      setStep({ name: 'code', challengeId: r.challengeId, ...(r.devCode ? { hint: r.devCode } : {}) });
    });

  const verify = (challengeId: string, value: string, acceptNotice: boolean) =>
    run(async () => {
      try {
        const r = await api.verifySignIn(challengeId, value, acceptNotice);
        await signedInWith(r.token);
        router.replace(r.created ? '/profile' : '/home');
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
              <Muted>
                Sign in with your mobile number. If you have called Rugo before, you will see those requests here.
              </Muted>
              <View style={{ height: 16 }} />
              <Field
                label="Mobile number"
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
                title="Send code"
                onPress={sendCode}
                busy={busy}
                disabled={phone.replace(/\D/g, '').length < 10}
              />
            </View>
          )}
          {step.name === 'code' && (
            <View>
              <Muted>Enter the 6-digit code sent to {phone}. Rugo will never ask you to say a code on a call.</Muted>
              {step.hint ? <Muted>Development code: {step.hint}</Muted> : null}
              <View style={{ height: 16 }} />
              <Field
                label="Code"
                value={code}
                onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
                keyboardType="number-pad"
                autoComplete="one-time-code"
                textContentType="oneTimeCode"
                maxLength={6}
              />
              <ErrorText>{error}</ErrorText>
              <Button
                title="Continue"
                onPress={() => verify(step.challengeId, code, false)}
                busy={busy}
                disabled={code.length !== 6}
              />
              <View style={{ height: 12 }} />
              <Button title="Use another number" kind="quiet" onPress={() => setStep({ name: 'phone' })} />
            </View>
          )}
          {step.name === 'notice' && (
            <View style={{ gap: 12 }}>
              <Text style={styles.heading}>Before we create your account</Text>
              <Text style={styles.body}>
                Rugo keeps your number, your name and the details of your requests to arrange services for you. You can
                see, download or delete your data at any time from My details.
              </Text>
              <Muted>Privacy notice version {`draft-1`} (draft, under legal review).</Muted>
              <ErrorText>{error}</ErrorText>
              <Button
                title="I agree, create my account"
                onPress={() => verify(step.challengeId, step.code, true)}
                busy={busy}
              />
              <Button title="Cancel" kind="quiet" onPress={() => setStep({ name: 'phone' })} />
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Backdrop>
  );
}
