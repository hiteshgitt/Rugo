import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Linking, Pressable, Text, View } from 'react-native';
import type { CallFound, CallSummary } from './api';
import { useI18n } from './i18n';
import { RateAnswer } from './rate-answer';
import { theme } from './theme';
import { Button, notedChips, styles } from './ui';

const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const store = (seller: string) => seller.replace(/^www\./, '').replace(/\.(com|in)$/, '');
const FROM: Record<string, string> = { shop: 'shop told Rugo', listed: 'shop price list', bill: 'from a bill' };

/** A line that opens its link when there is one (https only). */
function Line({ left, right, sub, url }: { left: string; right?: string; sub?: string; url?: string | null }) {
  const open = url && url.startsWith('https://') ? url : null;
  return (
    <Pressable
      accessibilityRole={open ? 'link' : undefined}
      disabled={!open}
      onPress={() => open && void Linking.openURL(open)}
      style={{ paddingVertical: 3 }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
        <Text style={{ color: theme.ink, flex: 1 }}>{left}</Text>
        {right ? <Text style={{ color: theme.ink }}>{right}</Text> : null}
      </View>
      {sub || open ? (
        <Text style={{ color: theme.muted, fontSize: 13 }}>
          {sub}
          {open ? '  ›' : ''}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** What Rugo looked up on the call, as it was then. */
function Found({ found }: { found: CallFound }) {
  const { t } = useI18n();
  const label = (t: string) => <Text style={[styles.label, { marginTop: 4 }]}>{t}</Text>;
  return (
    <View style={{ gap: 2 }}>
      {found.basket ? (
        <>
          {label(t('Your list: cheapest {total}', { total: inr(found.basket.cheapestTotal) }))}
          {found.basket.items.map((i) => (
            <Line
              key={i.item}
              left={`${i.qty > 1 ? `${i.qty} × ` : ''}${i.item}`}
              right={i.priceInr === null ? t('not found') : inr(i.priceInr * i.qty)}
              {...(i.seller ? { sub: store(i.seller) } : {})}
              url={i.url}
            />
          ))}
          {found.basket.stores[0] ? (
            <Text style={styles.muted}>
              {t('One store: {store}, {n} items for {total}', {
                store: store(found.basket.stores[0].seller),
                n: found.basket.stores[0].found,
                total: inr(found.basket.stores[0].total),
              })}
            </Text>
          ) : null}
        </>
      ) : null}
      {found.prices?.map((p) => (
        <View key={p.item}>
          {label(t('Prices: {item}', { item: p.item }))}
          {p.offers.slice(0, 4).map((o, i) => (
            <Line
              key={`${o.seller}${i}`}
              left={store(o.seller)}
              right={inr(o.priceInr)}
              sub={[o.title === p.item ? '' : o.title.slice(0, 60), FROM[o.from] ? t(FROM[o.from] ?? '') : '']
                .filter(Boolean)
                .join(', ')}
              url={o.url}
            />
          ))}
        </View>
      ))}
      {found.stays?.stays.length ? (
        <>
          {label(t('Stays in {place} under {budget}', { place: found.stays.place, budget: inr(found.stays.maxInr) }))}
          {found.stays.stays.slice(0, 6).map((h, i) => (
            <Line
              key={`${h.name}${i}`}
              left={h.name}
              right={h.kind === 'from' ? t('from {price}', { price: inr(h.priceInr) }) : inr(h.priceInr)}
              sub={store(h.seller)}
              url={h.url}
            />
          ))}
        </>
      ) : null}
      {found.places?.results.length ? (
        <>
          {label(t('Places: {query}', { query: found.places.query }))}
          {found.places.results.map((r) => (
            <Line
              key={r.name}
              left={r.name}
              {...(r.rating ? { right: `★ ${r.rating}` } : {})}
              {...(r.address ? { sub: r.address } : {})}
              url={r.mapsUrl}
            />
          ))}
        </>
      ) : null}
      <Text style={[styles.muted, { fontSize: 12 }]}>
        {t('Prices as they were during the call; they may have changed.')}
      </Text>
    </View>
  );
}

/** One recent Talk to Rugo call: what Rugo noted, and what happens next. */
/** `onAllowProviders`: shown when the customer has not yet let Rugo contact providers, which a visit needs. */
export function CallCard({ call, onAllowProviders }: { call: CallSummary; onAllowProviders?: () => void }) {
  const { t, locale } = useI18n();
  const chips = notedChips(call.noted).map((c) => t(c));
  const linked = call.requestId;
  const found = call.found && Object.keys(call.found).length ? call.found : null;
  // A call that only looked things up made no request: say what it found, not that a request is coming.
  const lookupOnly = !linked && !chips.length && !call.questions?.length && found !== null;
  const body = (
    <View style={[styles.card, { gap: 10 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Ionicons name={call.typed ? 'chatbubble-ellipses-outline' : 'mic-outline'} size={18} color={theme.accentInk} />
        <Text style={[styles.heading, { flex: 1 }]}>
          {call.typed
            ? t('Your question')
            : linked
              ? t('Your request is ready')
              : lookupOnly
                ? t('What Rugo found')
                : t('Rugo noted your request')}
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
            {t('Asked {shop}: {question}', { shop: q.shop, question: q.question })}
          </Text>
          <Text style={{ color: q.status === 'answered' ? theme.success : theme.muted, fontSize: 14 }}>
            {q.status === 'open'
              ? call.typed
                ? t('Rugo is asking them. The answer will appear here.')
                : t('Rugo is calling them. The answer will appear here.')
              : q.status === 'answered'
                ? q.answer
                : t('We could not reach them.')}
          </Text>
          {q.status === 'answered' ? <RateAnswer id={q.id} rating={q.rating ?? null} /> : null}
        </View>
      ))}
      {found ? <Found found={found} /> : null}
      {lookupOnly || call.typed ? null : (
        <Text style={styles.muted}>
          {linked
            ? t('Tap to see its status.')
            : call.state === 'ACTIVE'
              ? t('Call in progress.')
              : t('A person at Rugo is creating your request and will update you here.')}
        </Text>
      )}
      {onAllowProviders && !linked && !lookupOnly && !call.typed ? (
        <Button
          title={t('Allow Rugo to contact providers')}
          icon="checkmark-circle-outline"
          onPress={onAllowProviders}
        />
      ) : null}
      <Text style={[styles.muted, { fontSize: 12 }]}>{new Date(call.startedAt).toLocaleString(locale)}</Text>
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
