import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';
import {
  api,
  ApiError,
  type CallSummary,
  type Options,
  type QuoteOption,
  type RequestDetail,
  type Update,
} from '../../src/api';
import { updateLook } from '../../src/updates';
import { theme } from '../../src/theme';
import { Ionicons } from '@expo/vector-icons';
import { Backdrop, Button, Card, colors, ErrorText, Muted, rupees, stateLabel, styles } from '../../src/ui';

const FIELDS: Record<string, string> = {
  applianceType: 'AC type',
  issue: 'Problem',
  description: 'Description',
  locality: 'Area',
  pinCode: 'PIN code',
  preferredTime: 'Visit time',
};

export default function RequestScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [detail, setDetail] = useState<RequestDetail | null>(null);
  const [options, setOptions] = useState<Options | null>(null);
  const [error, setError] = useState('');
  const [history, setHistory] = useState<Update[]>([]);
  const [origin, setOrigin] = useState<CallSummary | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // One key per approval attempt, so a repeated tap or retry cannot approve twice.
  const approvalKey = useRef(`${Date.now()}-${Math.random().toString(36).slice(2)}`);

  const load = useCallback(async () => {
    try {
      setError('');
      const d = await api.request(id);
      setDetail(d);
      setOptions(d.state === 'OPTIONS_READY' || d.state === 'PURCHASE_APPROVED' ? await api.options(id) : null);
      const [updates, calls] = await Promise.all([api.updates().catch(() => []), api.calls().catch(() => [])]);
      setHistory(updates.filter((u) => u.requestId === id).reverse());
      setOrigin(calls.find((c) => c.requestId === id) ?? null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load this request');
    }
  }, [id]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  function confirmApprove(quote: QuoteOption) {
    Alert.alert(
      'Choose this option?',
      `${quote.businessName}, ${rupees(quote.totalPaise)}${quote.taxIncluded ? ' including tax' : ''}. Rugo will then arrange the visit.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Choose',
          onPress: async () => {
            setBusy(quote.quoteId);
            setError('');
            try {
              await api.approve(id, quote, approvalKey.current);
              await load();
            } catch (e) {
              setError(e instanceof ApiError ? e.message : 'Could not choose this option. Try again.');
            } finally {
              setBusy(null);
            }
          },
        },
      ],
    );
  }

  return (
    <Backdrop edges={['bottom']}>
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <ErrorText>{error}</ErrorText>
        {detail && (
          <>
            <Text style={styles.title}>{detail.reference}</Text>
            <Card>
              <Text style={[styles.heading, { color: colors.brand }]}>{stateLabel(detail.state)}</Text>
              {detail.booking?.start ? (
                <Text style={styles.body}>
                  Visit: {new Date(detail.booking.start).toLocaleString('en-IN')}
                  {detail.booking.end ? ` to ${new Date(detail.booking.end).toLocaleTimeString('en-IN')}` : ''}
                </Text>
              ) : null}
              <Muted>Updated {new Date(detail.updatedAt).toLocaleString('en-IN')}</Muted>
            </Card>
            <Card>
              <Text style={styles.heading}>Your request</Text>
              {Object.entries(FIELDS).map(([k, label]) =>
                detail.requirements[k] ? (
                  <Text key={k} style={styles.body}>
                    <Text style={{ fontWeight: '600' }}>{label}: </Text>
                    {String(detail.requirements[k]).replaceAll('_', ' ')}
                  </Text>
                ) : null,
              )}
            </Card>
          </>
        )}
        {options?.open && options.options.length > 0 && !options.approved && (
          <View style={{ gap: 12 }}>
            <Text style={styles.heading}>Options for you</Text>
            {options.options.map((q) => (
              <Card key={q.quoteId}>
                <Text style={styles.heading}>{q.businessName}</Text>
                {q.locality ? <Muted>{q.locality}</Muted> : null}
                <Text style={[styles.body, { fontSize: 20, fontWeight: '700' }]}>
                  {rupees(q.totalPaise)} {q.taxIncluded ? '(incl. tax)' : '(plus tax)'}
                </Text>
                <Text style={styles.body}>Includes: {q.includes}</Text>
                <Text style={styles.body}>Available: {q.availability}</Text>
                <Text style={styles.body}>Warranty: {q.warranty}</Text>
                <Muted>Cancellation: {q.cancellationTerms}</Muted>
                <Muted>Payment: {q.paymentTiming.replaceAll('_', ' ')}</Muted>
                {q.simulated ? <Muted>Test option (not a real provider)</Muted> : null}
                <View style={{ height: 8 }} />
                <Button title="Choose this option" onPress={() => confirmApprove(q)} busy={busy === q.quoteId} />
              </Card>
            ))}
          </View>
        )}
        {options?.approved && (
          <Card>
            <Text style={styles.heading}>You have chosen an option</Text>
            <Muted>Rugo is arranging the visit and will update you here.</Muted>
          </Card>
        )}
        {history.length || origin ? (
          <Card>
            <Text style={styles.heading}>History</Text>
            {origin ? (
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                <Ionicons name="mic-outline" size={18} color={theme.accentInk} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.body}>You talked to Rugo</Text>
                  <Muted>{new Date(origin.startedAt).toLocaleString('en-IN')}</Muted>
                </View>
              </View>
            ) : null}
            {history.map((u) => (
              <View key={u.id} style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                <Ionicons name={updateLook[u.kind].icon} size={18} color={updateLook[u.kind].color} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.body}>{u.title}</Text>
                  {u.detail ? <Muted>{u.detail}</Muted> : null}
                  <Muted>{new Date(u.at).toLocaleString('en-IN')}</Muted>
                </View>
              </View>
            ))}
          </Card>
        ) : null}
      </ScrollView>
    </Backdrop>
  );
}
