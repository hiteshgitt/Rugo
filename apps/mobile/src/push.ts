import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { api } from './api';
import { useAuth } from './auth';
import { useI18n } from './i18n';

// While Rugo is open, a new update still shows as a banner.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

/** The EAS project (from `eas init`); without it this build cannot get a push address, and nothing is asked. */
const projectId = (Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId) as string | undefined;

/**
 * Once signed in, asks (one time) to send notifications and gives Rugo this phone's push address, so the customer
 * hears when a business answers or a request moves. Tapping one opens the request, or Updates.
 */
export function PushSetup() {
  const { signedIn } = useAuth();
  const { t } = useI18n();
  const response = Notifications.useLastNotificationResponse();

  useEffect(() => {
    if (!signedIn || !projectId) return;
    void (async () => {
      try {
        if (Platform.OS === 'android')
          // Needed before asking on Android 13+.
          await Notifications.setNotificationChannelAsync('updates', {
            name: t('Updates'),
            importance: Notifications.AndroidImportance.HIGH,
          });
        const current = await Notifications.getPermissionsAsync();
        const { status } =
          current.status === 'undetermined' && current.canAskAgain
            ? await Notifications.requestPermissionsAsync()
            : current;
        if (status !== 'granted') return;
        const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
        await api.setPushToken(data);
      } catch {
        // No network or no push service on this device: the Updates screen still has everything.
      }
    })();
  }, [signedIn, t]);

  useEffect(() => {
    if (!signedIn || !response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const requestId = response.notification.request.content.data?.requestId;
    Notifications.clearLastNotificationResponse();
    if (typeof requestId === 'string' && /^[0-9a-f-]{36}$/.test(requestId))
      router.push({ pathname: '/requests/[id]', params: { id: requestId } });
    else router.push('/updates');
  }, [signedIn, response]);

  return null;
}
