import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { api, ApiError, type Update } from '../src/api';
import { theme } from '../src/theme';
import { Backdrop, Card, ErrorText, Muted, styles } from '../src/ui';
import { useI18n } from '../src/i18n';
import { markSeen, updateLook } from '../src/updates';
import { RateAnswer } from '../src/rate-answer';

/** Every update about the customer's requests, newest first. Opening this marks them read. */
export default function Updates() {
  const { t, locale } = useI18n();
  const [items, setItems] = useState<Update[] | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setError('');
      const list = await api.updates();
      setItems(list);
      await markSeen(list);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('Could not load updates'));
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  return (
    <Backdrop edges={['bottom']}>
      <FlatList
        contentContainerStyle={styles.content}
        data={items ?? []}
        keyExtractor={(u) => u.id}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
          />
        }
        ListHeaderComponent={<ErrorText>{error}</ErrorText>}
        ListEmptyComponent={
          items ? (
            <Card>
              <Text style={styles.heading}>{t('No updates yet')}</Text>
              <Muted>{t('When something happens with your request, you will see it here.')}</Muted>
            </Card>
          ) : undefined
        }
        renderItem={({ item }) => {
          const look = updateLook[item.kind];
          return (
            <Pressable
              accessibilityRole="link"
              onPress={() =>
                item.requestId
                  ? router.push({ pathname: '/requests/[id]', params: { id: item.requestId } })
                  : router.push('/requests')
              }
              style={{ marginBottom: 10 }}
            >
              <View style={[styles.card, { flexDirection: 'row', gap: 12, alignItems: 'flex-start' }]}>
                <Ionicons name={look.icon} size={22} color={look.color} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.heading}>{item.title}</Text>
                  {item.detail ? <Text style={styles.body}>{item.detail}</Text> : null}
                  {item.answer ? <RateAnswer id={item.id} rating={item.answer.rating} /> : null}
                  <Muted>
                    {item.reference} · {new Date(item.at).toLocaleString(locale)}
                  </Muted>
                </View>
                <Ionicons name="chevron-forward" size={18} color={theme.muted} />
              </View>
            </Pressable>
          );
        }}
      />
    </Backdrop>
  );
}
