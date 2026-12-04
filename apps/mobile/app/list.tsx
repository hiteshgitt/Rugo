import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { api, ApiError, type ListComparison, type ListSource } from '../src/api';
import { useI18n } from '../src/i18n';
import { currentPlace } from '../src/place';
import { theme } from '../src/theme';
import { Button, Card, ErrorText, Muted, styles } from '../src/ui';

type Row = { item: string; qty: string };
const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const store = (seller: string) => seller.replace(/\.(com|in)$/, '');

/** A photo, shrunk to 1600 px, sent once to be read. Never saved. */
async function photo(uri: string, width: number, height: number): Promise<ListSource> {
  const context = ImageManipulator.manipulate(uri);
  if (Math.max(width, height) > 1600)
    context.resize(width >= height ? { width: 1600, height: null } : { width: null, height: 1600 });
  const image = await (await context.renderAsync()).saveAsync({ compress: 0.7, format: SaveFormat.JPEG, base64: true });
  return { image: { mimeType: 'image/jpeg', base64: image.base64 ?? '' } };
}

/**
 * Shopping list: photograph it, pick a file or type it; check the items and how many; Rugo prices it across
 * Blinkit, Zepto, BigBasket, Instamart, Flipkart, JioMart, Amazon, DMart and its own price book.
 */
export default function ShoppingList() {
  const { t } = useI18n();
  const [step, setStep] = useState<'start' | 'reading' | 'check' | 'pricing' | 'result'>('start');
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [result, setResult] = useState<ListComparison | null>(null);

  async function read(source: () => Promise<ListSource | null>) {
    setError(null);
    let input: ListSource | null;
    try {
      input = await source();
    } catch {
      return setError(t('Could not open that. Try a photo or type the list.'));
    }
    if (!input) return;
    setStep('reading');
    try {
      const { items } = await api.readList(input);
      if (!items.length) {
        setStep('start');
        return setError(t('Rugo could not find a list in that. Try a clearer photo or type it.'));
      }
      setRows(items.slice(0, 15).map((i) => ({ item: i.item, qty: String(i.qty) })));
      if (items.length > 15)
        setError(t('Only the first 15 items are compared (your list had {n}).', { n: items.length }));
      setStep('check');
    } catch (e) {
      setStep('start');
      setError(e instanceof ApiError ? e.message : t('Could not read the list. Try again.'));
    }
  }

  async function camera(library: boolean) {
    const permission = library
      ? await ImagePicker.requestMediaLibraryPermissionsAsync()
      : await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) return setError(library ? t('Photos not allowed.') : t('Camera not allowed.'));
    const options = { mediaTypes: ['images'] as ImagePicker.MediaType[], quality: 1 };
    const picked = library
      ? await ImagePicker.launchImageLibraryAsync(options)
      : await ImagePicker.launchCameraAsync(options);
    const asset = picked.canceled ? null : picked.assets[0];
    if (asset) await read(() => photo(asset.uri, asset.width, asset.height));
  }

  async function file() {
    const picked = await DocumentPicker.getDocumentAsync({
      type: ['image/*', 'application/pdf', 'text/plain'],
      copyToCacheDirectory: true,
    });
    const asset = picked.canceled ? null : picked.assets[0];
    if (!asset) return;
    await read(async () => {
      const f = new File(asset.uri);
      if (asset.mimeType === 'text/plain') return { text: (await f.text()).slice(0, 6000) };
      if (asset.mimeType === 'application/pdf') {
        if ((asset.size ?? 0) > 1_400_000) throw new Error('too big');
        return { image: { mimeType: 'application/pdf', base64: await f.base64() } };
      }
      return photo(asset.uri, 4000, 4000);
    });
  }

  async function compare() {
    setError(null);
    const items = rows
      .filter((r) => r.item.trim().length >= 2)
      .map((r) => ({ item: r.item.trim(), qty: Math.min(99, Math.max(1, Number(r.qty) || 1)) }));
    if (!items.length) return setError(t('Add at least one item.'));
    setStep('pricing');
    try {
      const place = await Promise.race([currentPlace(), new Promise<null>((r) => setTimeout(() => r(null), 4_000))]);
      setResult(await api.compareList(items, place?.pinCode));
      setStep('result');
    } catch (e) {
      setStep('check');
      setError(e instanceof ApiError ? e.message : t('Could not compare prices. Try again.'));
    }
  }
  const edit = (i: number, change: Partial<Row>) =>
    setRows((all) => all.map((r, j) => (j === i ? { ...r, ...change } : r)));

  if (step === 'result' && result) {
    const priced = result.items.length - result.missing.length;
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <Text style={styles.heading}>{t('Your list: {n} items', { n: result.items.length })}</Text>
        {priced ? (
          <Card>
            <Muted>{t('Cheapest, buying each item where it is cheapest')}</Muted>
            <Text style={{ fontSize: 28, fontWeight: '700', color: theme.accentInk }}>{inr(result.cheapestTotal)}</Text>
            {result.missing.length ? (
              <Muted>{t('For {n} of {total} items', { n: priced, total: result.items.length })}</Muted>
            ) : null}
          </Card>
        ) : (
          <Muted>
            {result.online_status === 'unavailable'
              ? t('Online price search is not switched on yet.')
              : t('No prices found for these items this time.')}
          </Muted>
        )}
        {result.stores.length ? (
          <Card>
            <Text style={styles.label}>{t('One store for everything')}</Text>
            {result.stores.map((s, i) => (
              <View
                key={s.seller}
                style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}
              >
                <Text style={{ color: theme.ink }}>
                  {store(s.seller)}{' '}
                  <Text style={{ color: theme.muted }}>
                    {t('{n}/{total} items', { n: s.found, total: result.items.length })}
                  </Text>
                </Text>
                <Text style={{ color: i === 0 ? theme.accentInk : theme.ink, fontWeight: i === 0 ? '700' : '400' }}>
                  {inr(s.total)}
                </Text>
              </View>
            ))}
          </Card>
        ) : null}
        <Card>
          <Text style={styles.label}>{t('Item by item')}</Text>
          {result.items.map((i) => (
            <Pressable
              key={i.item}
              accessibilityRole={i.cheapest?.url ? 'link' : undefined}
              disabled={!i.cheapest?.url}
              onPress={() => i.cheapest?.url && void Linking.openURL(i.cheapest.url)}
              style={{ paddingVertical: 6 }}
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <Text style={{ color: theme.ink, flex: 1 }}>{`${i.qty > 1 ? `${i.qty} × ` : ''}${i.item}`}</Text>
                <Text style={{ color: theme.ink }}>
                  {i.cheapest ? inr(i.cheapest.priceInr * i.qty) : t('not found')}
                </Text>
              </View>
              {i.cheapest ? (
                <Text style={{ color: theme.muted, fontSize: 13 }}>
                  {store(i.cheapest.seller)}
                  {i.cheapest.match === 'similar' ? `, ${t('similar')}: ${i.cheapest.title}` : ''}
                  {i.cheapest.url ? '  ›' : ''}
                </Text>
              ) : null}
            </Pressable>
          ))}
        </Card>
        <Muted>
          {t(
            'Prices from the stores’ websites when Rugo checked; they can differ at your address. Delivery fees and app-only offers are not included.',
          )}
        </Muted>
        <Button title={t('Change the list')} onPress={() => setStep('check')} />
        <Button kind="quiet" title={t('New list')} onPress={() => (setRows([]), setTyped(''), setStep('start'))} />
      </ScrollView>
    );
  }

  if (step === 'check' || step === 'pricing')
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.heading}>{t('Check your list')}</Text>
        <Muted>{t('Add brand and size where you can, e.g. “Amul Taaza milk 1 L”: the prices are closer.')}</Muted>
        <Card>
          {rows.map((r, i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 }}>
              <TextInput
                accessibilityLabel={t('Item')}
                style={[styles.input, { flex: 1 }]}
                value={r.item}
                onChangeText={(t) => edit(i, { item: t })}
                maxLength={120}
              />
              <Text style={{ color: theme.ink }}>×</Text>
              <TextInput
                accessibilityLabel={t('How many')}
                style={[styles.input, { width: 52 }]}
                value={r.qty}
                onChangeText={(t) => edit(i, { qty: t.replace(/\D/g, '').slice(0, 2) })}
                keyboardType="number-pad"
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
        <Button
          kind="quiet"
          title={t('Add an item')}
          disabled={rows.length >= 15}
          onPress={() => setRows((all) => [...all, { item: '', qty: '1' }])}
        />
        <ErrorText>{error}</ErrorText>
        <Button
          title={
            step === 'pricing'
              ? t('Comparing stores… about a minute')
              : t('Compare prices for {n} items', { n: rows.length })
          }
          busy={step === 'pricing'}
          disabled={!rows.length}
          onPress={() => void compare()}
        />
      </ScrollView>
    );

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.heading}>{t('Compare your shopping list')}</Text>
      <Muted>
        {t(
          'Rugo checks Blinkit, Zepto, BigBasket, Instamart, Flipkart, JioMart, Amazon, DMart and prices from shops near you, and shows the cheapest way to buy everything. Photos and files are read once by Google Gemini and not kept.',
        )}
      </Muted>
      <ErrorText>{error}</ErrorText>
      <Button
        icon="camera-outline"
        title={t('Photograph a list')}
        busy={step === 'reading'}
        onPress={() => void camera(false)}
      />
      <Button
        kind="quiet"
        icon="images-outline"
        title={t('Choose a photo or screenshot')}
        onPress={() => void camera(true)}
      />
      <Button
        kind="quiet"
        icon="document-outline"
        title={t('Choose a file (PDF or text)')}
        onPress={() => void file()}
      />
      <Text style={styles.label}>{t('Or type it, one item per line')}</Text>
      <TextInput
        accessibilityLabel={t('Your list')}
        style={[styles.input, { minHeight: 120, textAlignVertical: 'top' }]}
        multiline
        value={typed}
        onChangeText={setTyped}
        placeholder={'2 Amul Taaza milk 1 L\nAashirvaad atta 5 kg\nTata salt 1 kg'}
        placeholderTextColor={theme.muted}
        maxLength={6000}
      />
      <Button
        title={t('Next')}
        disabled={typed.trim().length < 3 || step === 'reading'}
        onPress={() => void read(async () => ({ text: typed }))}
      />
    </ScrollView>
  );
}
