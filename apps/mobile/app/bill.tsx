import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { api, ApiError, type ReadBill } from '../src/api';
import { useI18n } from '../src/i18n';
import { currentPlace } from '../src/place';
import { theme } from '../src/theme';
import { Button, Card, ErrorText, Field, Muted, styles } from '../src/ui';

type Row = { item: string; price: string };

/** The photo, shrunk to 1600 px and sent once to be read. It is never saved, on the phone or by Rugo. */
async function shrink(uri: string, width: number, height: number) {
  const context = ImageManipulator.manipulate(uri);
  if (Math.max(width, height) > 1600)
    context.resize(width >= height ? { width: 1600, height: null } : { width: null, height: 1600 });
  const image = await (await context.renderAsync()).saveAsync({ compress: 0.7, format: SaveFormat.JPEG, base64: true });
  return { mimeType: 'image/jpeg' as const, base64: image.base64 ?? '' };
}

/**
 * Share a bill: Rugo reads the shop, items and prices, the customer checks every line, and the prices help people
 * nearby. Names and phone numbers on the bill are never kept.
 */
export default function Bill() {
  const { t } = useI18n();
  const [step, setStep] = useState<'pick' | 'reading' | 'check' | 'saving' | 'done'>('pick');
  const [error, setError] = useState<string | null>(null);
  const [shop, setShop] = useState('');
  const [area, setArea] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [date, setDate] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [added, setAdded] = useState(0);

  async function pick(camera: boolean) {
    setError(null);
    const permission = camera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return setError(camera ? t('Camera not allowed.') : t('Photos not allowed.'));
    const options = { mediaTypes: ['images'] as ImagePicker.MediaType[], quality: 1 };
    const result = camera
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);
    const asset = result.canceled ? null : result.assets[0];
    if (!asset) return;
    setStep('reading');
    try {
      const [read, place, me] = await Promise.all([
        shrink(asset.uri, asset.width, asset.height).then((image) => api.readBill(image)),
        currentPlace(),
        api.me().catch(() => null),
      ]);
      if (!read.items.length) {
        setStep('pick');
        return setError(t('Rugo could not read prices on that photo. Try again in good light, with the bill flat.'));
      }
      fill(read, place?.pinCode ?? me?.pinCode ?? '', place?.area ?? '');
    } catch (e) {
      setStep('pick');
      setError(e instanceof ApiError ? e.message : t('Could not read the bill. Try again.'));
    }
  }
  function fill(read: ReadBill, pin: string, here: string) {
    setShop(read.shop ?? '');
    setArea(read.area ?? here);
    setPinCode(pin);
    setDate(read.date);
    setRows(read.items.map((i) => ({ item: i.item, price: String(i.priceInr) })));
    setStep('check');
  }
  async function save() {
    setError(null);
    const items = rows
      .filter((r) => r.item.trim().length >= 2 && Number(r.price) >= 1)
      .map((r) => ({ item: r.item.trim(), priceInr: Number(r.price) }));
    setStep('saving');
    try {
      const result = await api.addBill({
        shop: shop.trim(),
        pinCode,
        items,
        ...(area.trim() ? { area: area.trim() } : {}),
        ...(date ? { date } : {}),
      });
      setAdded(result.added);
      setStep('done');
    } catch (e) {
      setStep('check');
      setError(e instanceof ApiError ? e.message : t('Could not save. Try again.'));
    }
  }
  const edit = (i: number, change: Partial<Row>) =>
    setRows((all) => all.map((r, j) => (j === i ? { ...r, ...change } : r)));

  if (step === 'done')
    return (
      <View style={[styles.screen, styles.content]}>
        <Text style={styles.heading}>{t('Thank you')}</Text>
        <Muted>
          {t(
            '{n} prices from {shop} are now in Rugo’s price book. When someone near you asks what these cost, Rugo can tell them.',
            { n: added, shop },
          )}
        </Muted>
        <Button title={t('Share another bill')} onPress={() => setStep('pick')} />
        <Button kind="quiet" title={t('Done')} onPress={() => router.back()} />
      </View>
    );

  if (step === 'check' || step === 'saving')
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.heading}>{t('Check what Rugo read')}</Text>
        <Muted>{t('Correct anything wrong and remove what you do not want to share.')}</Muted>
        <Field label={t('Shop')} value={shop} onChangeText={setShop} maxLength={120} />
        <Field label={t('Area')} value={area} onChangeText={setArea} maxLength={80} />
        <Field
          label={t('Shop’s PIN code')}
          value={pinCode}
          onChangeText={(t) => setPinCode(t.replace(/\D/g, '').slice(0, 6))}
          keyboardType="number-pad"
        />
        {date ? <Muted>{t('Bill date {date}', { date })}</Muted> : null}
        <Card>
          {rows.map((r, i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 }}>
              <TextInput
                accessibilityLabel={t('Item')}
                style={[styles.input, { flex: 1 }]}
                value={r.item}
                onChangeText={(t) => edit(i, { item: t })}
                maxLength={160}
              />
              <Text style={{ color: theme.ink }}>₹</Text>
              <TextInput
                accessibilityLabel={t('Price in rupees')}
                style={[styles.input, { width: 84 }]}
                value={r.price}
                onChangeText={(t) => edit(i, { price: t.replace(/[^\d.]/g, '') })}
                keyboardType="decimal-pad"
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('Remove {item}', { item: r.item })}
                hitSlop={10}
                onPress={() => setRows((all) => all.filter((_, j) => j !== i))}
              >
                <Text style={{ color: theme.muted, fontSize: 18 }}>✕</Text>
              </Pressable>
            </View>
          ))}
        </Card>
        <ErrorText>{error}</ErrorText>
        <Button
          title={t('Share {n} prices', { n: rows.length })}
          busy={step === 'saving'}
          disabled={shop.trim().length < 2 || pinCode.length !== 6 || !rows.length}
          onPress={() => void save()}
        />
        <Muted>
          {t('Rugo keeps only the shop, area, items, prices and date. Not your name, number or the photo.')}
        </Muted>
      </ScrollView>
    );

  return (
    <View style={[styles.screen, styles.content]}>
      <Text style={styles.heading}>{t('Help people near you pay less')}</Text>
      <Muted>
        {t(
          'Photograph a shop bill from the last 90 days. Rugo reads the shop, items and prices, and you check them before anything is shared. The photo is read once by Google Gemini and not kept. If your name or number is on the bill, cover it first.',
        )}
      </Muted>
      <ErrorText>{error}</ErrorText>
      <Button
        icon="camera-outline"
        title={t('Take a photo')}
        busy={step === 'reading'}
        onPress={() => void pick(true)}
      />
      <Button
        kind="quiet"
        icon="images-outline"
        title={t('Choose from photos')}
        disabled={step === 'reading'}
        onPress={() => void pick(false)}
      />
    </View>
  );
}
