import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import type { ComponentProps, ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { theme } from './theme';

/** Kept for screens that still import it. */
export const colors = {
  ink: theme.ink,
  muted: theme.muted,
  brand: theme.accentInk,
  line: theme.glassBorder,
  bg: '#DDE4DD',
  danger: theme.danger,
};

export function Backdrop({
  children,
  edges = ['top', 'bottom'],
}: {
  children: ReactNode;
  edges?: ('top' | 'bottom')[];
}) {
  return (
    <LinearGradient colors={theme.gradient} style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1 }} edges={edges}>
        {children}
      </SafeAreaView>
    </LinearGradient>
  );
}

export function Button({
  title,
  onPress,
  busy,
  kind = 'primary',
  disabled,
  icon,
}: {
  title: string;
  onPress(): void;
  busy?: boolean;
  kind?: 'primary' | 'quiet';
  disabled?: boolean;
  icon?: ComponentProps<typeof Ionicons>['name'];
}) {
  const quiet = kind === 'quiet';
  const content = busy ? (
    <ActivityIndicator color={quiet ? theme.accentInk : '#fff'} />
  ) : (
    <View style={styles.buttonRow}>
      {icon ? <Ionicons name={icon} size={18} color={quiet ? theme.accentInk : '#fff'} /> : null}
      <Text style={[styles.buttonText, quiet && { color: theme.accentInk }]}>{title}</Text>
    </View>
  );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled || busy) }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        { borderRadius: theme.radius.pill, overflow: 'hidden' },
        (pressed || disabled) && { opacity: 0.6 },
      ]}
    >
      {quiet ? (
        <View style={[styles.button, styles.quiet]}>{content}</View>
      ) : (
        <LinearGradient
          colors={['#6E5CE8', '#9A8BF7']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.button}
        >
          {content}
        </LinearGradient>
      )}
    </Pressable>
  );
}

export function Field({ label, ...input }: { label: string } & TextInputProps) {
  return (
    <View style={{ marginBottom: 16 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput style={styles.input} placeholderTextColor={theme.muted} {...input} />
    </View>
  );
}

export const Card = ({ children }: { children: ReactNode }) => <View style={styles.card}>{children}</View>;
export const Muted = ({ children }: { children: ReactNode }) => <Text style={styles.muted}>{children}</Text>;
export const ErrorText = ({ children }: { children: ReactNode }) =>
  children ? (
    <Text accessibilityRole="alert" style={styles.error}>
      {children}
    </Text>
  ) : null;

const STATE_LABELS: Record<string, string> = {
  NEW: 'Received',
  CLARIFYING: 'Checking details',
  READY: 'Ready to start',
  EXECUTION_APPROVED: 'Ready to start',
  SOURCING: 'Finding providers',
  OPTIONS_READY: 'Options ready for you',
  PURCHASE_APPROVED: 'You chose an option',
  FULFILLING: 'Visit being arranged',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  FAILED: 'Could not be completed',
};
export const stateLabel = (state: string) => STATE_LABELS[state] ?? state;

const NOTED_LABELS: Record<string, Record<string, string>> = {
  applianceType: { split: 'Split AC', window: 'Window AC', cassette: 'Cassette AC', unknown: 'AC' },
  issue: {
    not_cooling: 'Not cooling',
    water_leak: 'Water leak',
    noise: 'Noise',
    not_starting: 'Not starting',
    servicing: 'Servicing',
    other: 'Other problem',
  },
};
/** What Rugo noted on a call, as short readable chips. */
export function notedChips(noted: Record<string, unknown>): string[] {
  return ['category', 'need', 'applianceType', 'issue', 'locality', 'pinCode', 'preferredTime']
    .map((k) => {
      const v = noted[k];
      return typeof v === 'string' && v ? (NOTED_LABELS[k]?.[v] ?? v) : '';
    })
    .filter(Boolean);
}
export const isOpen = (state: string) => !['COMPLETED', 'CANCELLED', 'FAILED'].includes(state);
export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: 'transparent' },
  content: { padding: 20, gap: 12 },
  title: { fontSize: 26, fontWeight: '700', color: theme.ink, marginBottom: 8 },
  serif: { fontFamily: theme.serif, fontSize: 28, color: theme.inkSoft, textAlign: 'center' },
  heading: { fontSize: 17, fontWeight: '600', color: theme.ink },
  body: { fontSize: 16, color: theme.ink, lineHeight: 22 },
  muted: { fontSize: 14, color: theme.muted, lineHeight: 20 },
  label: { fontSize: 15, fontWeight: '600', color: theme.ink, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: theme.glassBorder,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 18,
    color: theme.ink,
    backgroundColor: theme.glassStrong,
  },
  button: { paddingVertical: 15, paddingHorizontal: 22, alignItems: 'center', justifyContent: 'center', minHeight: 50 },
  buttonRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  quiet: {
    backgroundColor: theme.glass,
    borderWidth: 1,
    borderColor: theme.glassBorder,
    borderRadius: theme.radius.pill,
  },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  card: {
    backgroundColor: theme.glass,
    borderRadius: theme.radius.card,
    borderWidth: 1,
    borderColor: theme.glassBorder,
    padding: 18,
    gap: 6,
  },
  error: { color: theme.danger, fontSize: 15, marginVertical: 8 },
});
