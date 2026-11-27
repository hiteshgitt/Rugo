import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState, type ComponentProps } from 'react';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { api, type CallSummary, type RequestSummary } from '../src/api';
import { CallCard } from '../src/call-card';
import { Orb } from '../src/orb';
import { theme } from '../src/theme';
import { Backdrop, isOpen, stateLabel, styles } from '../src/ui';

const supportPhone = (Constants.expoConfig?.extra?.supportPhone as string | undefined) ?? '';

function greeting(name: string | null) {
  const first = name?.trim().split(/\s+/)[0];
  return first ? `Namaskar, ${first}` : 'Namaskar';
}

function Chip({
  icon,
  label,
  onPress,
}: {
  icon: ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress(): void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          paddingVertical: 10,
          paddingHorizontal: 14,
          borderRadius: 999,
          backgroundColor: theme.glass,
          borderWidth: 1,
          borderColor: theme.glassBorder,
        },
        pressed && { opacity: 0.7 },
      ]}
    >
      <Ionicons name={icon} size={16} color={theme.inkSoft} />
      <Text style={{ color: theme.inkSoft, fontSize: 14, fontWeight: '500' }}>{label}</Text>
    </Pressable>
  );
}

export default function Home() {
  const [name, setName] = useState<string | null>(null);
  const [active, setActive] = useState<RequestSummary | null>(null);
  const [lastCall, setLastCall] = useState<CallSummary | null>(null);
  const [providersAllowed, setProvidersAllowed] = useState(true);

  useFocusEffect(
    useCallback(() => {
      void api
        .me()
        .then((p) => {
          setName(p.displayName);
          setProvidersAllowed(p.consents.provider_contact === 'granted');
        })
        .catch(() => undefined);
      void api
        .requests()
        .then((list) => setActive(list.find((r) => isOpen(r.state)) ?? null))
        .catch(() => undefined);
      // A call from the last day that has not become a request yet.
      void api
        .calls()
        .then((calls) =>
          setLastCall(
            calls.find((c) => !c.requestId && Date.now() - new Date(c.startedAt).getTime() < 24 * 60 * 60_000) ?? null,
          ),
        )
        .catch(() => undefined);
    }, []),
  );

  return (
    <Backdrop>
      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 22, paddingTop: 8 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="My details"
            hitSlop={12}
            onPress={() => router.push('/profile')}
          >
            <Ionicons name="person-circle-outline" size={30} color={theme.inkSoft} />
          </Pressable>
        </View>
        <View style={{ alignItems: 'center', marginTop: 24 }}>
          <Orb size={250} />
          <Text style={[styles.serif, { marginTop: 18 }]}>{greeting(name)},</Text>
          <Text style={{ fontSize: 26, fontWeight: '700', color: theme.ink, textAlign: 'center' }}>
            How can Rugo help today?
          </Text>
          <Text style={[styles.muted, { textAlign: 'center', marginTop: 8, maxWidth: 300 }]}>
            Tell Rugo about your AC in Marathi, Hindi or English. A person at Rugo arranges the visit.
          </Text>
        </View>
        {lastCall ? (
          <View style={{ marginTop: 28 }}>
            <CallCard
              call={lastCall}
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
          </View>
        ) : null}
        {active ? (
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push({ pathname: '/requests/[id]', params: { id: active.id } })}
            style={{ marginTop: 28 }}
          >
            <View style={[styles.card, { flexDirection: 'row', alignItems: 'center', gap: 12 }]}>
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: theme.orb.violet }} />
              <View style={{ flex: 1 }}>
                <Text style={styles.heading}>{stateLabel(active.state)}</Text>
                <Text style={styles.muted}>AC request {active.reference}</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={theme.muted} />
            </View>
          </Pressable>
        ) : null}
        <View style={{ flex: 1 }} />
      </ScrollView>

      {/* Bottom dock */}
      <View style={{ paddingHorizontal: 18, paddingBottom: 10, gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
          <Ionicons name="headset-outline" size={15} color={theme.muted} />
          <Text style={[styles.muted, { fontSize: 13 }]}>Use headphones for the clearest call</Text>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
          <Chip icon="list-outline" label="My requests" onPress={() => router.push('/requests')} />
          <Chip icon="create-outline" label="My details" onPress={() => router.push('/profile')} />
          {supportPhone ? (
            <Chip icon="call-outline" label="Call" onPress={() => void Linking.openURL(`tel:${supportPhone}`)} />
          ) : null}
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/talk')}
          style={({ pressed }) => [
            {
              flexDirection: 'row',
              alignItems: 'center',
              backgroundColor: theme.glassStrong,
              borderRadius: 999,
              borderWidth: 1,
              borderColor: theme.glassBorder,
              paddingLeft: 22,
              paddingRight: 6,
              paddingVertical: 6,
              shadowColor: '#3B3C9C',
              shadowOpacity: 0.12,
              shadowRadius: 18,
              shadowOffset: { width: 0, height: 8 },
              elevation: 6,
            },
            pressed && { opacity: 0.85 },
          ]}
        >
          <Text style={{ flex: 1, fontSize: 16, color: theme.muted }}>Talk to Rugo…</Text>
          <View
            style={{
              width: 52,
              height: 52,
              borderRadius: 26,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: '#7D6DEF',
            }}
          >
            <Ionicons name="mic" size={24} color="#fff" />
          </View>
        </Pressable>
      </View>
    </Backdrop>
  );
}
