import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync, setAudioModeAsync } from 'expo-audio';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentType, type Ref } from 'react';
import { ActivityIndicator, Linking, Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';
import { api, API_URL, ApiError } from '../src/api';
import { currentPlace, type Place } from '../src/place';
import { useI18n } from '../src/i18n';
import { Button, Muted, styles } from '../src/ui';

interface WebViewHandle {
  injectJavaScript(script: string): void;
}
// react-native-webview 14's typings default the class generic to `undefined`, which makes every prop `never`.
const Web = WebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewHandle> }>;

/**
 * Talk to Rugo inside the app. The Rugo voice page runs in a WebView and asks the app for a one-minute call ticket
 * for the signed-in customer; the app's session token never enters the page.
 */
export default function Talk() {
  const view = useRef<WebViewHandle>(null);
  const { t, language } = useI18n();
  /** A quick ask from the home screen, e.g. "Kirana near me". */
  const { ask } = useLocalSearchParams<{ ask?: string }>();
  const [mic, setMic] = useState<'asking' | 'granted' | 'denied'>('asking');
  // Looked up when the screen opens and again after each call starts, so "talk again" uses where they are then.
  const place = useRef<Promise<Place | null>>(Promise.resolve(null));

  // Ask only when the microphone is not already allowed. Android asks every time if "Only this time" was chosen.
  useEffect(() => {
    void (async () => {
      // Rugo's voice through the loudspeaker, even with the phone on silent, while the microphone is on.
      await setAudioModeAsync({
        playsInSilentMode: true,
        allowsRecording: true,
        shouldRouteThroughEarpiece: false,
        interruptionMode: 'doNotMix',
      }).catch(() => undefined);
      const current = await getRecordingPermissionsAsync();
      if (current.granted) {
        setMic('granted');
        place.current = currentPlace();
        return;
      }
      if (!current.canAskAgain) return setMic('denied');
      const asked = await requestRecordingPermissionsAsync();
      setMic(asked.granted ? 'granted' : 'denied');
      if (asked.granted) place.current = currentPlace();
    })();
  }, []);

  async function onMessage(event: WebViewMessageEvent) {
    if (event.nativeEvent.data !== 'ticket') return;
    let reply: object;
    try {
      // Wait briefly for the area lookup; never hold the call up for it.
      const where = await Promise.race([place.current, new Promise<null>((r) => setTimeout(() => r(null), 5_000))]);
      place.current = currentPlace();
      reply = await api.voiceTicket(where, typeof ask === 'string' ? ask.slice(0, 80) : undefined, language);
    } catch (e) {
      reply = { error: e instanceof ApiError ? e.message : t('Could not start the call') };
    }
    view.current?.injectJavaScript(`window.__rugoTicket && window.__rugoTicket(${JSON.stringify(reply)}); true;`);
  }

  if (mic === 'asking')
    return (
      <View style={[styles.screen, { justifyContent: 'center' }]}>
        <ActivityIndicator />
      </View>
    );
  if (mic === 'denied')
    return (
      <View style={[styles.screen, styles.content]}>
        <Text style={styles.heading}>{t('Microphone needed')}</Text>
        <Muted>
          {t(
            'To talk to Rugo, allow the microphone in your phone’s settings. Choose “While using the app” so you are not asked every time.',
          )}
        </Muted>
        <Button title={t('Open settings')} onPress={() => void Linking.openSettings()} />
      </View>
    );
  return (
    <Web
      ref={view}
      source={{ uri: `${API_URL}/talk?start=1&lang=${language}` }}
      onMessage={(e) => void onMessage(e)}
      // Every link reaches onShouldStartLoadWithRequest below. A narrower list sends other links to the library's
      // own handler, which asks Linking.canOpenURL first; Android 11+ answers no without declared <queries>, so
      // shop, Maps and call links did nothing when tapped.
      originWhitelist={['*']}
      mediaPlaybackRequiresUserAction={false}
      allowsInlineMediaPlayback
      mediaCapturePermissionGrantType="grantIfSameHostElseDeny"
      javaScriptEnabled
      setSupportMultipleWindows={false}
      onShouldStartLoadWithRequest={(request) => {
        if (request.url.startsWith(API_URL)) return true;
        // Calls, Maps and shop links open in the dialler, Maps, the shop's app or the browser.
        if (/^(tel:|https:\/\/)/.test(request.url)) void Linking.openURL(request.url).catch(() => undefined);
        return false;
      }}
      style={styles.screen}
    />
  );
}
