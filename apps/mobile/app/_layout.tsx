import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider } from '../src/auth';
import { LanguageProvider, useI18n } from '../src/i18n';
import { PushSetup } from '../src/push';
import { theme } from '../src/theme';

export default function RootLayout() {
  return (
    <AuthProvider>
      <LanguageProvider>
        <Screens />
      </LanguageProvider>
    </AuthProvider>
  );
}

function Screens() {
  const { t } = useI18n();
  return (
    <>
      <StatusBar style="dark" />
      <PushSetup />
      <Stack
        screenOptions={{
          headerTintColor: theme.accentInk,
          headerTitleStyle: { color: theme.ink },
          headerStyle: { backgroundColor: theme.gradient[0] },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: theme.gradient[2] },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="home" options={{ headerShown: false }} />
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
        <Stack.Screen name="requests/index" options={{ title: t('My requests') }} />
        <Stack.Screen name="requests/[id]" options={{ title: t('Request') }} />
        <Stack.Screen name="profile" options={{ title: t('My details') }} />
        <Stack.Screen name="talk" options={{ title: t('Talk to Rugo') }} />
        <Stack.Screen name="updates" options={{ title: t('Updates') }} />
        <Stack.Screen name="bill" options={{ title: t('Share a bill') }} />
        <Stack.Screen name="list" options={{ title: t('Shopping list') }} />
        <Stack.Screen name="ask" options={{ title: t('Ask a business') }} />
      </Stack>
    </>
  );
}

/** Shows what went wrong instead of a red crash screen, with a way to try again. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <View style={{ flex: 1, backgroundColor: theme.gradient[2], padding: 24, paddingTop: 80, gap: 16 }}>
      <Text style={{ fontSize: 22, fontWeight: '700', color: theme.ink }}>Something went wrong</Text>
      <ScrollView style={{ maxHeight: 240 }}>
        <Text selectable style={{ color: theme.inkSoft, fontSize: 14 }}>
          {error.message}
        </Text>
      </ScrollView>
      <Text onPress={() => void retry()} style={{ color: theme.accentInk, fontSize: 17, fontWeight: '600' }}>
        Try again
      </Text>
    </View>
  );
}
