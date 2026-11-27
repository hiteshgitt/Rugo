import { Stack } from 'expo-router';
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
      </Stack>
    </AuthProvider>
  );
}
