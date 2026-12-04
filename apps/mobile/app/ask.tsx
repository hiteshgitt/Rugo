import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { api, ApiError, type FoundBusiness } from '../src/api';
import { useI18n } from '../src/i18n';
import { currentPlace } from '../src/place';
import { theme } from '../src/theme';
import { Button, Card, ErrorText, Field, Muted, styles } from '../src/ui';

/**
 * Ask a business by typing: find it, type the question, send. Rugo gets the answer (from the business's own Rugo
 * page, or by phoning) and it appears under My requests, with a notification.
 */
export default function Ask() {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<FoundBusiness[] | null>(null);
  const [picked, setPicked] = useState<FoundBusiness | null>(null);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const failed = (e: unknown) => setError(e instanceof ApiError ? e.message : t('That did not work. Try again.'));
  async function search() {
    setBusy(true);
    setError('');
    try {
      const place = await currentPlace();
      const near = place?.lat !== undefined && place.lng !== undefined ? { lat: place.lat, lng: place.lng } : null;
      setResults(await api.findBusinesses(query.trim(), near));
    } catch (e) {
      failed(e);
    } finally {
      setBusy(false);
    }
  }
  async function send() {
    if (!picked) return;
    setBusy(true);
    setError('');
    try {
      await api.askBusiness({ placeId: picked.placeId, shop: picked.name, ref: picked.ref, question: question.trim() });
      setSent(true);
    } catch (e) {
      failed(e);
    } finally {
      setBusy(false);
    }
  }

  if (sent && picked)
    return (
      <View style={[styles.screen, styles.content]}>
        <Text style={styles.heading}>{t('Question sent')}</Text>
        <Muted>
          {t('Rugo will ask {shop} and tell you the answer here, usually within a few hours during the day.', {
            shop: picked.name,
          })}
        </Muted>
        <Button title={t('My requests')} onPress={() => router.replace('/requests')} />
      </View>
    );

  if (picked)
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Card>
          <Text style={styles.heading}>{picked.name}</Text>
          {picked.address ? <Muted>{picked.address}</Muted> : null}
        </Card>
        <Field
          label={t('Your question')}
          maxLength={300}
          multiline
          onChangeText={setQuestion}
          placeholder={t('For example: Is a double room free tonight, and the rate?')}
          value={question}
        />
        <Muted>{t('Rugo shares only your question with the business, never your name or number.')}</Muted>
        <ErrorText>{error}</ErrorText>
        <Button busy={busy} disabled={question.trim().length < 3} onPress={() => void send()} title={t('Send')} />
        <Button kind="quiet" onPress={() => setPicked(null)} title={t('Choose another business')} />
      </ScrollView>
    );

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Field
        label={t('Which business?')}
        maxLength={120}
        onChangeText={setQuery}
        onSubmitEditing={() => query.trim().length >= 2 && void search()}
        placeholder={t('For example: Hotel Sunrise Baner, or medical store near me')}
        returnKeyType="search"
        value={query}
      />
      <Button
        busy={busy}
        disabled={query.trim().length < 2}
        icon="search"
        onPress={() => void search()}
        title={t('Search')}
      />
      <ErrorText>{error}</ErrorText>
      {results?.length === 0 ? <Muted>{t('Nothing found. Try another name or area.')}</Muted> : null}
      {results?.map((b) => (
        <Pressable accessibilityRole="button" key={b.placeId} onPress={() => setPicked(b)}>
          <View style={[styles.card, { flexDirection: 'row', alignItems: 'center', gap: 10 }]}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.heading}>{b.name}</Text>
              <Muted>
                {[b.address, b.rating ? `★ ${b.rating}` : null, b.distanceKm !== null ? `${b.distanceKm} km` : null]
                  .filter(Boolean)
                  .join(' · ')}
              </Muted>
            </View>
            <Ionicons name="chevron-forward" size={20} color={theme.muted} />
          </View>
        </Pressable>
      ))}
      {results?.length ? <Text style={{ color: theme.muted, fontSize: 12 }}>Google</Text> : null}
    </ScrollView>
  );
}
