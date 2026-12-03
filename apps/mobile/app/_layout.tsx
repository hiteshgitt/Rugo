import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider } from '../src/auth';
import { theme } from '../src/theme';

export default function RootLayout() {
  return (
    <AuthProvider>
      <StatusBar style="dark" />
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
        <Stack.Screen name="requests/index" options={{ title: 'My requests' }} />
        <Stack.Screen name="requests/[id]" options={{ title: 'Request' }} />
        <Stack.Screen name="profile" options={{ title: 'My details' }} />
        <Stack.Screen name="talk" options={{ title: 'Talk to Rugo' }} />
        <Stack.Screen name="updates" options={{ title: 'Updates' }} />
        <Stack.Screen name="bill" options={{ title: 'Share a bill' }} />
        <Stack.Screen name="list" options={{ title: 'Shopping list' }} />
      </Stack>
    </AuthProvider>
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
