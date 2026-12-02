import { Link, Redirect, router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Linking, Pressable, RefreshControl, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { api, ApiError, type CallSummary, type RequestSummary } from '../../src/api';
import { CallCard } from '../../src/call-card';
import { useAuth } from '../../src/auth';
import { Backdrop, Button, Card, colors, ErrorText, Muted, stateLabel, styles } from '../../src/ui';

const supportPhone = (Constants.expoConfig?.extra?.supportPhone as string | undefined) ?? '';

export default function Requests() {
  const { signedIn } = useAuth();
  const [items, setItems] = useState<RequestSummary[] | null>(null);
  const [calls, setCalls] = useState<CallSummary[]>([]);
  const [providersAllowed, setProvidersAllowed] = useState(true);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setError('');
      const [requests, recent] = await Promise.all([api.requests(), api.calls().catch(() => [])]);
      void api
        .me()
        .then((p) => setProvidersAllowed(p.consents.provider_contact === 'granted'))
        .catch(() => undefined);
      setItems(requests);
      setCalls(recent.filter((c) => !c.requestId));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load your requests');
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (!signedIn) return <Redirect href="/sign-in" />;
  return (
    <Backdrop edges={['bottom']}>
      <FlatList
        contentContainerStyle={styles.content}
        data={items ?? []}
        keyExtractor={(r) => r.id}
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
        ListHeaderComponent={
          <View style={{ gap: 12, marginBottom: 8 }}>
            <ErrorText>{error}</ErrorText>
            <Button title="Talk to Rugo" onPress={() => router.push('/talk')} />
            {calls.length ? <Text style={[styles.heading, { marginTop: 8 }]}>Recent calls</Text> : null}
            {calls.map((c) => (
              <CallCard
                key={c.id}
                call={c}
                {...(providersAllowed
                  ? {}
                  : {
                      onAllowProviders: () =>
                        void api
                          .setConsent('provider_contact', true)
                          .then(() => setProvidersAllowed(true))
                          .catch(() => undefined),
                    })}
              />
            ))}
            {calls.length ? <Text style={[styles.heading, { marginTop: 8 }]}>Requests</Text> : null}
            {supportPhone ? (
              <Button title="Call Rugo" kind="quiet" onPress={() => void Linking.openURL(`tel:${supportPhone}`)} />
            ) : null}
          </View>
        }
        ListEmptyComponent={
          items ? (
            <Card>
              <Text style={styles.heading}>No requests yet</Text>
              <Muted>Call Rugo to ask for an AC repair or service. Your requests will appear here.</Muted>
            </Card>
          ) : undefined
        }
        renderItem={({ item }) => (
          <Link href={{ pathname: '/requests/[id]', params: { id: item.id } }} asChild>
            <Pressable accessibilityRole="link" style={{ marginBottom: 12 }}>
              <Card>
                <Text style={styles.heading}>
                  {item.category === 'ac_repair' ? 'AC repair' : item.category} · {item.reference}
                </Text>
                <Text
                  style={[styles.body, item.state === 'OPTIONS_READY' && { color: colors.brand, fontWeight: '600' }]}
                >
                  {stateLabel(item.state)}
                </Text>
                <Muted>Updated {new Date(item.updatedAt).toLocaleString('en-IN')}</Muted>
              </Card>
            </Pressable>
          </Link>
        )}
      />
    </Backdrop>
  );
}
