import type { Metadata } from 'next';
import { ShopPriceList } from '../../../components/shop-price-list';
import { container } from '../../../server/container';

export const metadata: Metadata = { title: 'Your prices on Rugo', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

/** A shop's private page for sending Rugo its prices. Opening it changes nothing. */
export default async function ShopPricesPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const shop = /^[A-Za-z0-9_-]{43}$/.test(token) ? await container().prices.shopForLink(token) : null;
  return (
    <main className="mx-auto max-w-xl px-6 py-12">
      {shop ? (
        <>
          <h1 className="mb-2 text-2xl font-semibold">Prices for {shop.shop}</h1>
          <p className="mb-6 text-[#4A5160]">
            {shop.area ? `${shop.area}. ` : ''}When people near you ask Rugo how much something costs, Rugo tells
            them your price and your shop&apos;s name. Send your rate card or type your prices. You can send new
            prices any time with this link.
          </p>
          <ShopPriceList token={token} />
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
