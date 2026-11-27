import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

export const colors = {
  ink: '#1b2a2f',
  muted: '#5b6b70',
  brand: '#16624f',
  line: '#d6dfdc',
  bg: '#f8faf9',
  danger: '#a4302a',
};

export function Button({
  title,
  onPress,
  busy,
  kind = 'primary',
  disabled,
}: {
  title: string;
  onPress(): void;
  busy?: boolean;
  kind?: 'primary' | 'quiet';
  disabled?: boolean;
}) {
  const quiet = kind === 'quiet';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled || busy) }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [styles.button, quiet && styles.quiet, (pressed || disabled) && { opacity: 0.6 }]}
    >
      {busy ? (
        <ActivityIndicator color={quiet ? colors.brand : '#fff'} />
      ) : (
        <Text style={[styles.buttonText, quiet && { color: colors.brand }]}>{title}</Text>
      )}
    </Pressable>
  );
}

export function Field({ label, ...input }: { label: string } & TextInputProps) {
  return (
    <View style={{ marginBottom: 16 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput style={styles.input} placeholderTextColor={colors.muted} {...input} />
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
export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 20, gap: 12 },
  title: { fontSize: 24, fontWeight: '700', color: colors.ink, marginBottom: 8 },
  heading: { fontSize: 17, fontWeight: '600', color: colors.ink },
  body: { fontSize: 16, color: colors.ink, lineHeight: 22 },
  muted: { fontSize: 14, color: colors.muted, lineHeight: 20 },
  label: { fontSize: 15, fontWeight: '600', color: colors.ink, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 18,
    color: colors.ink,
    backgroundColor: '#fff',
  },
  button: {
    backgroundColor: colors.brand,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    minHeight: 48,
    justifyContent: 'center',
  },
  quiet: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.brand },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  card: { backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: colors.line, padding: 16, gap: 6 },
  error: { color: colors.danger, fontSize: 15, marginVertical: 8 },
});
