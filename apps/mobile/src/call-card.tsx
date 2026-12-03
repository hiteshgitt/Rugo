import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import type { CallSummary } from './api';
import { theme } from './theme';
import { Button, notedChips, styles } from './ui';

/** One recent Talk to Rugo call: what Rugo noted, and what happens next. */
/** `onAllowProviders`: shown when the customer has not yet let Rugo contact providers, which a visit needs. */
export function CallCard({ call, onAllowProviders }: { call: CallSummary; onAllowProviders?: () => void }) {
  const chips = notedChips(call.noted);
  const linked = call.requestId;
  const body = (
    <View style={[styles.card, { gap: 10 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Ionicons name="mic-outline" size={18} color={theme.accentInk} />
        <Text style={[styles.heading, { flex: 1 }]}>
          {linked ? 'Your request is ready' : 'Rugo noted your request'}
        </Text>
        {linked ? <Ionicons name="chevron-forward" size={20} color={theme.muted} /> : null}
      </View>
      {chips.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {chips.map((c) => (
            <Text
              key={c}
              style={{
                fontSize: 13,
                color: theme.inkSoft,
                backgroundColor: theme.glassStrong,
                borderRadius: 999,
                paddingHorizontal: 10,
                paddingVertical: 4,
                overflow: 'hidden',
              }}
            >
              {c}
            </Text>
          ))}
        </View>
      ) : null}
      {call.questions?.map((q) => (
        <View key={q.id} style={{ gap: 2 }}>
          <Text style={[styles.muted, { color: theme.inkSoft }]}>
            Asked {q.shop}: {q.question}
          </Text>
          <Text style={{ color: q.status === 'answered' ? theme.success : theme.muted, fontSize: 14 }}>
            {q.status === 'open'
              ? 'Rugo is calling them. The answer will appear here.'
              : q.status === 'answered'
                ? q.answer
                : 'We could not reach them.'}
          </Text>
        </View>
      ))}
      <Text style={styles.muted}>
        {linked
          ? 'Tap to see its status.'
          : call.state === 'ACTIVE'
            ? 'Call in progress.'
            : 'A person at Rugo is creating your request and will update you here.'}
      </Text>
      {onAllowProviders && !linked ? (
        <Button title="Allow Rugo to contact providers" icon="checkmark-circle-outline" onPress={onAllowProviders} />
      ) : null}
      <Text style={[styles.muted, { fontSize: 12 }]}>{new Date(call.startedAt).toLocaleString('en-IN')}</Text>
    </View>
  );
  return linked ? (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.push({ pathname: '/requests/[id]', params: { id: linked } })}
    >
      {body}
    </Pressable>
  ) : (
    body
  );
}
