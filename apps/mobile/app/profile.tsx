import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, Share, Switch, Text, View } from 'react-native';
import { api, ApiError, type PrivacyRequestSummary, type Profile } from '../src/api';
import { useAuth } from '../src/auth';
import { useI18n } from '../src/i18n';
import { Backdrop, Button, Card, ErrorText, Field, Muted, styles } from '../src/ui';
import { theme } from '../src/theme';

const LANGUAGES = [
  { code: 'mr', label: 'मराठी' },
  { code: 'hi', label: 'हिंदी' },
  { code: 'en', label: 'English' },
] as const;

export default function ProfileScreen() {
  const { signOut } = useAuth();
  const { t, setLanguage: showIn } = useI18n();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [language, setLanguage] = useState<Profile['preferredLanguage']>('en');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [privacy, setPrivacy] = useState<PrivacyRequestSummary[]>([]);
  const [privacyBusy, setPrivacyBusy] = useState<'export' | 'erase' | null>(null);
  const deletionPending = privacy.some((p) => p.kind === 'erasure' && p.state === 'OPEN');

  useEffect(() => {
    void api
      .privacyRequests()
      .then(setPrivacy)
      .catch(() => undefined);
  }, []);

  async function toggle(purpose: 'provider_contact' | 'messaging', granted: boolean) {
    setError('');
    try {
      setProfile(await api.setConsent(purpose, granted));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('Could not save your choice. Try again.'));
    }
  }

  async function download() {
    setPrivacyBusy('export');
    setError('');
    try {
      const data = await api.exportData();
      await Share.share({ title: t('My Rugo data'), message: JSON.stringify(data, null, 2) });
      setPrivacy(await api.privacyRequests());
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('Could not get your data. Try again.'));
    } finally {
      setPrivacyBusy(null);
    }
  }

  function askToDelete() {
    Alert.alert(
      t('Delete your account?'),
      t('Rugo will delete your details and request history once nothing is still in progress. This cannot be undone.'),
      [
        { text: t('Cancel'), style: 'cancel' },
        {
          text: t('Delete'),
          style: 'destructive',
          onPress: async () => {
            setPrivacyBusy('erase');
            setError('');
            try {
              await api.requestErasure();
              setPrivacy(await api.privacyRequests());
            } catch (e) {
              setError(e instanceof ApiError ? e.message : t('Could not send your request. Try again.'));
            } finally {
              setPrivacyBusy(null);
            }
          },
        },
      ],
    );
  }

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
      .catch((e: unknown) => setError(e instanceof ApiError ? e.message : t('Could not load your details')));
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
      showIn(p.preferredLanguage);
      setMessage(t('Saved'));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('Could not save. Check the PIN code has 6 digits.'));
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
              <Text style={styles.heading}>{t('Mobile number')}</Text>
              {profile.phones.map((p) => (
                <Text key={p.number} style={styles.body}>
                  {p.number} {p.verified ? t('(verified)') : ''}
                </Text>
              ))}
            </Card>
            <Field label={t('Name')} value={name} onChangeText={setName} autoComplete="name" maxLength={120} />
            <Field label={t('City')} value={city} onChangeText={setCity} maxLength={80} />
            <Field
              label={t('PIN code')}
              value={pinCode}
              onChangeText={(t) => setPinCode(t.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad"
              maxLength={6}
            />
            <Text style={styles.label}>{t('Language for the app, calls and messages')}</Text>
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
            <Button title={t('Save')} onPress={save} busy={busy} />
            <Card>
              <Text style={styles.heading}>{t('Your privacy')}</Text>
              <Muted>
                {t('Rugo keeps what you share to arrange services. You can take a copy or ask us to delete it.')}
              </Muted>
              {(
                [
                  ['provider_contact', 'Let Rugo contact service providers for me', 'Needed to arrange a visit.'],
                  ['messaging', 'Send me updates by message', 'Status and approval links.'],
                ] as const
              ).map(([purpose, label, hint]) => (
                <View key={purpose} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.body}>{t(label)}</Text>
                    <Muted>{t(hint)}</Muted>
                  </View>
                  <Switch
                    accessibilityLabel={t(label)}
                    value={profile.consents[purpose] === 'granted'}
                    onValueChange={(v) => void toggle(purpose, v)}
                    trackColor={{ true: theme.accent[0], false: '#c9ced6' }}
                  />
                </View>
              ))}
              <View style={{ height: 6 }} />
              <Button
                title={t('Download my data')}
                kind="quiet"
                icon="download-outline"
                onPress={() => void download()}
                busy={privacyBusy === 'export'}
              />
              <View style={{ height: 8 }} />
              {deletionPending ? (
                <Muted>{t('Deletion requested. Rugo will confirm once it is done.')}</Muted>
              ) : (
                <Button
                  title={t('Delete my account')}
                  kind="quiet"
                  icon="trash-outline"
                  onPress={askToDelete}
                  busy={privacyBusy === 'erase'}
                />
              )}
            </Card>
            <Button title={t('Home')} kind="quiet" onPress={() => router.replace('/home')} />
            <Button
              title={t('Sign out')}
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
