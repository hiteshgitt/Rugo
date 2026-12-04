import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentProps } from 'react';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { api, type RequestSummary, type Update } from '../src/api';
import { useI18n } from '../src/i18n';
import { lastSeen, unread, updateLook } from '../src/updates';
import { Orb } from '../src/orb';
import { theme } from '../src/theme';
import { Backdrop, isOpen, stateLabel, styles } from '../src/ui';

const supportPhone = (Constants.expoConfig?.extra?.supportPhone as string | undefined) ?? '';

/** One tap starts a call that already knows what the customer wants. */
const QUICK_ASKS: {
  icon: ComponentProps<typeof Ionicons>['name'];
  label: string;
  ask?: string;
  to?: '/bill' | '/list' | '/ask';
}[] = [
  { icon: 'snow-outline', label: 'AC repair', ask: 'My AC needs repair or servicing' },
  { icon: 'basket-outline', label: 'Kirana near me', ask: 'Find a kirana shop near me' },
  { icon: 'water-outline', label: 'Plumber near me', ask: 'Find a plumber near me' },
  { icon: 'medkit-outline', label: 'Medical store', ask: 'Find a medical store near me that is open now' },
  { icon: 'bed-outline', label: 'Hotels nearby', ask: 'Find good hotels near me' },
  { icon: 'pricetag-outline', label: 'Compare a price', ask: 'I want to compare the price of something' },
  { icon: 'chatbubble-ellipses-outline', label: 'Ask a business', to: '/ask' },
  { icon: 'cart-outline', label: 'Shopping list', to: '/list' },
  { icon: 'receipt-outline', label: 'Share a bill', to: '/bill' },
  { icon: 'time-outline', label: 'Track my request' },
];

function greeting(name: string | null, english: boolean) {
  const first = name?.trim().split(/\s+/)[0];
  const hello = english ? 'Namaskar' : 'नमस्कार';
  return first ? `${hello}, ${first}` : hello;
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
  const { t, language } = useI18n();
  const [name, setName] = useState<string | null>(null);
  const [active, setActive] = useState<RequestSummary | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [banner, setBanner] = useState<Update | null>(null);
  const newest = useRef<number | null>(null);

  // Checks for updates while home is open; a new one slides in as a banner.
  const checkUpdates = useCallback(async () => {
    try {
      const list = await api.updates();
      setUnreadCount(unread(list, await lastSeen()).length);
      const top = list[0];
      const at = top ? new Date(top.at).getTime() : 0;
      if (top && newest.current !== null && at > newest.current) setBanner(top);
      newest.current = Math.max(newest.current ?? 0, at);
    } catch {
      // Offline or signed out: try again next time.
    }
  }, []);
  useEffect(() => {
    if (!banner) return;
    const timer = setTimeout(() => setBanner(null), 7_000);
    return () => clearTimeout(timer);
  }, [banner]);

  useFocusEffect(
    useCallback(() => {
      void checkUpdates();
      const poll = setInterval(() => void checkUpdates(), 30_000);
      void api
        .me()
        .then((p) => {
          setName(p.displayName);
        })
        .catch(() => undefined);
      void api
        .requests()
        .then((list) => setActive(list.find((r) => isOpen(r.state)) ?? null))
        .catch(() => undefined);
      return () => clearInterval(poll);
    }, [checkUpdates]),
  );

  return (
    <Backdrop>
      {banner ? (
        <Pressable
          accessibilityRole="alert"
          onPress={() => {
            setBanner(null);
            if (banner.requestId) router.push({ pathname: '/requests/[id]', params: { id: banner.requestId } });
            else router.push('/updates');
          }}
          style={{
            position: 'absolute',
            top: 8,
            left: 14,
            right: 14,
            zIndex: 10,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            padding: 14,
            borderRadius: 18,
            backgroundColor: theme.glassStrong,
            borderWidth: 1,
            borderColor: theme.glassBorder,
            elevation: 8,
            shadowColor: '#3B3C9C',
            shadowOpacity: 0.18,
            shadowRadius: 16,
            shadowOffset: { width: 0, height: 6 },
          }}
        >
          <Ionicons name={updateLook[banner.kind].icon} size={22} color={updateLook[banner.kind].color} />
          <View style={{ flex: 1 }}>
            <Text style={styles.heading}>{banner.title}</Text>
            <Text style={styles.muted}>{banner.reference}</Text>
          </View>
        </Pressable>
      ) : null}
      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 22, paddingTop: 8 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={unreadCount ? t('Updates, {n} new', { n: unreadCount }) : t('Updates')}
            hitSlop={12}
            onPress={() => router.push('/updates')}
            style={{ marginRight: 14 }}
          >
            <Ionicons name="notifications-outline" size={27} color={theme.inkSoft} />
            {unreadCount ? (
              <View
                style={{
                  position: 'absolute',
                  top: -4,
                  right: -6,
                  minWidth: 18,
                  height: 18,
                  borderRadius: 9,
                  backgroundColor: '#C2453C',
                  alignItems: 'center',
                  justifyContent: 'center',
                  paddingHorizontal: 4,
                }}
              >
                <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>{unreadCount}</Text>
              </View>
            ) : null}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('My details')}
            hitSlop={12}
            onPress={() => router.push('/profile')}
          >
            <Ionicons name="person-circle-outline" size={30} color={theme.inkSoft} />
          </Pressable>
        </View>
        <View style={{ alignItems: 'center', marginTop: 24 }}>
          <Orb size={250} />
          <Text style={[styles.serif, { marginTop: 18 }]}>{greeting(name, language === 'en')},</Text>
          <Text style={{ fontSize: 26, fontWeight: '700', color: theme.ink, textAlign: 'center' }}>
            {t('How can Rugo help today?')}
          </Text>
          <Text style={[styles.muted, { textAlign: 'center', marginTop: 8, maxWidth: 300 }]}>
            {t('Ask in Marathi, Hindi or English: repairs, shops nearby, prices, hotels and more.')}
          </Text>
        </View>
        <View style={{ marginTop: 26, gap: 10 }}>
          <Text style={[styles.muted, { textAlign: 'center' }]}>{t('Tap to ask Rugo')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
            {QUICK_ASKS.map((q) => (
              <Chip
                key={q.label}
                icon={q.icon}
                label={t(q.label)}
                onPress={() =>
                  q.ask ? router.push({ pathname: '/talk', params: { ask: q.ask } }) : router.push(q.to ?? '/requests')
                }
              />
            ))}
          </View>
        </View>
        {active ? (
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push({ pathname: '/requests/[id]', params: { id: active.id } })}
            style={{ marginTop: 28 }}
          >
            <View style={[styles.card, { flexDirection: 'row', alignItems: 'center', gap: 12 }]}>
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: theme.orb.violet }} />
              <View style={{ flex: 1 }}>
                <Text style={styles.heading}>{t(stateLabel(active.state))}</Text>
                <Text style={styles.muted}>{t('AC request {reference}', { reference: active.reference })}</Text>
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
          <Text style={[styles.muted, { fontSize: 13 }]}>{t('Use headphones for the clearest call')}</Text>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
          <Chip icon="list-outline" label={t('My requests')} onPress={() => router.push('/requests')} />
          <Chip icon="create-outline" label={t('My details')} onPress={() => router.push('/profile')} />
          {supportPhone ? (
            <Chip icon="call-outline" label={t('Call')} onPress={() => void Linking.openURL(`tel:${supportPhone}`)} />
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
          <Text style={{ flex: 1, fontSize: 16, color: theme.muted }}>{t('Talk to Rugo…')}</Text>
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
