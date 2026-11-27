import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { api, ApiError, type Profile } from '../src/api';
import { useAuth } from '../src/auth';
import { Backdrop, Button, Card, ErrorText, Field, Muted, styles } from '../src/ui';

const LANGUAGES = [
  { code: 'mr', label: 'मराठी' },
  { code: 'hi', label: 'हिंदी' },
  { code: 'en', label: 'English' },
] as const;

export default function ProfileScreen() {
  const { signOut } = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [language, setLanguage] = useState<Profile['preferredLanguage']>('en');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    void api
      .me()
      .then((p) => {
        setProfile(p);
        setName(p.displayName ?? '');
        setCity(p.city ?? '');
        setPinCode(p.pinCode ?? '');
        setLanguage(p.preferredLanguage);
      })
      .catch((e: unknown) => setError(e instanceof ApiError ? e.message : 'Could not load your details'));
  }, []);

  async function save() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const p = await api.updateMe({
        displayName: name.trim() || null,
        city: city.trim() || null,
        pinCode: pinCode.trim() || null,
        preferredLanguage: language,
      });
      setProfile(p);
      setMessage('Saved');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not save. Check the PIN code has 6 digits.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Backdrop edges={['bottom']}>
      <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {profile && (
          <>
            <Card>
              <Text style={styles.heading}>Mobile number</Text>
              {profile.phones.map((p) => (
                <Text key={p.number} style={styles.body}>
                  {p.number} {p.verified ? '(verified)' : ''}
                </Text>
              ))}
            </Card>
            <Field label="Name" value={name} onChangeText={setName} autoComplete="name" maxLength={120} />
            <Field label="City" value={city} onChangeText={setCity} maxLength={80} />
            <Field
              label="PIN code"
              value={pinCode}
              onChangeText={(t) => setPinCode(t.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad"
              maxLength={6}
            />
            <Text style={styles.label}>Language for calls and messages</Text>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {LANGUAGES.map((l) => (
                <View key={l.code} style={{ flexGrow: 1 }}>
                  <Button
                    title={l.label}
                    kind={language === l.code ? 'primary' : 'quiet'}
                    onPress={() => setLanguage(l.code)}
                  />
                </View>
              ))}
            </View>
            <ErrorText>{error}</ErrorText>
            {message ? <Muted>{message}</Muted> : null}
            <Button title="Save" onPress={save} busy={busy} />
            <Card>
              <Text style={styles.heading}>Your privacy</Text>
              <Muted>
                Rugo keeps what you share to arrange services. To download or delete your data, ask Rugo on a call;
                in-app requests are coming soon.
              </Muted>
            </Card>
            <Button title="Home" kind="quiet" onPress={() => router.replace('/home')} />
            <Button
              title="Sign out"
              kind="quiet"
              onPress={async () => {
                await signOut();
                router.replace('/sign-in');
              }}
            />
          </>
        )}
        {!profile && <ErrorText>{error}</ErrorText>}
      </ScrollView>
    </Backdrop>
  );
}
