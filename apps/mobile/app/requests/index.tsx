import { Link, Redirect, router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Linking, Pressable, RefreshControl, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { api, ApiError, type RequestSummary } from '../../src/api';
import { useAuth } from '../../src/auth';
import { Button, Card, colors, ErrorText, Muted, stateLabel, styles } from '../../src/ui';

const supportPhone = (Constants.expoConfig?.extra?.supportPhone as string | undefined) ?? '';

export default function Requests() {
  const { signedIn } = useAuth();
  const [items, setItems] = useState<RequestSummary[] | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setError('');
      setItems(await api.requests());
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
    <View style={styles.screen}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable accessibilityRole="button" onPress={() => router.push('/profile')} hitSlop={12}>
              <Text style={{ color: colors.brand, fontSize: 16 }}>My details</Text>
            </Pressable>
          ),
        }}
      />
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
    </View>
  );
}
