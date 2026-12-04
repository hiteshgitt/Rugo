import type { Metadata } from 'next';
import { ShopInbox } from '../../../components/shop-inbox';
import { ShopLanguagePicker } from '../../../components/shop-language';
import { shopWords } from '../../../components/shop-words';
import { ShopPriceList } from '../../../components/shop-price-list';
import { container } from '../../../server/container';

export const metadata: Metadata = { title: 'Your shop on Rugo', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

/** A shop's private page: customer questions to answer, and its prices. Opening it changes nothing. */
export default async function ShopPricesPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { prices, shopInbox, env } = container();
  const shop = /^[A-Za-z0-9_-]{43}$/.test(token) ? await prices.shopForLink(token) : null;
  const questions = shop ? ((await shopInbox.questions(token)) ?? []) : [];
  const w = shopWords(shop?.language ?? 'en');
  return (
    <main className="mx-auto max-w-xl px-6 py-12" lang={shop?.language ?? 'en'}>
      {shop ? (
        <>
          <ShopLanguagePicker token={token} language={shop.language} />
          <h1 className="mb-6 text-2xl font-semibold">{w('{shop} on Rugo', { shop: shop.shop })}</h1>
          <ShopInbox
            token={token}
            questions={questions.map((q) => ({ ...q, askedAt: q.askedAt.toISOString() }))}
            telegram={Boolean(env.SHOP_TELEGRAM_BOT_NAME)}
            language={shop.language}
          />
          <h2 className="mb-2 text-xl font-semibold">{w('Your prices')}</h2>
          <p className="mb-6 text-[#4A5160]">
            {shop.area ? `${shop.area}. ` : ''}
            {w(
              "When people near you ask Rugo how much something costs, Rugo tells them your price and your shop's name. Send your rate card or type your prices. You can send new prices any time with this link.",
            )}
          </p>
          <ShopPriceList token={token} language={shop.language} />
        </>
      ) : (
        <>
          <h1 className="mb-4 text-2xl font-semibold">This link is not available</h1>
          <p>It may have been turned off. Ask the person at Rugo who sent it for a new one.</p>
        </>
      )}
    </main>
  );
}
