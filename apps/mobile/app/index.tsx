import { Redirect } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '../src/auth';

export default function Start() {
  const { ready, signedIn } = useAuth();
  if (!ready)
    return (
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <ActivityIndicator />
      </View>
    );
  return <Redirect href={signedIn ? '/requests' : '/sign-in'} />;
}
