import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { api, ApiError } from './api';
import { useI18n } from './i18n';
import { theme } from './theme';

/**
 * Under a business's answer: was it helpful, or wrong / out of date? Once per answer. A wrong answer's price leaves
 * Rugo's price book and staff check with the business. The business never learns who rated it.
 */
export function RateAnswer({ id, rating }: { id: string; rating: 'helpful' | 'wrong' | null }) {
  const { t } = useI18n();
  const [done, setDone] = useState(rating);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (done)
    return (
      <Text style={{ color: theme.muted, fontSize: 13 }}>
        {done === 'helpful' ? t('You said this helped. Thank you!') : t('Thanks. Rugo will check with the business.')}
      </Text>
    );
  async function rate(r: 'helpful' | 'wrong') {
    setBusy(true);
    setError('');
    try {
      await api.rateAnswer(id, r);
      setDone(r);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('That did not work. Try again.'));
    } finally {
      setBusy(false);
    }
  }
  const chip = (r: 'helpful' | 'wrong', label: string) => (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={() => void rate(r)}
      style={{
        borderColor: theme.muted,
        borderWidth: 1,
        borderRadius: 999,
        paddingHorizontal: 12,
        paddingVertical: 6,
        opacity: busy ? 0.5 : 1,
      }}
    >
      <Text style={{ color: theme.ink, fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 4, marginTop: 4 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <Text style={{ color: theme.muted, fontSize: 13 }}>{t('Was this right?')}</Text>
        {chip('helpful', `👍 ${t('Helpful')}`)}
        {chip('wrong', `👎 ${t('Wrong or out of date')}`)}
      </View>
      {error ? <Text style={{ color: theme.danger, fontSize: 13 }}>{error}</Text> : null}
    </View>
  );
}
