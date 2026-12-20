import { PriceBookAction, ShopLinkForm } from '../../../components/price-book-forms';
import { StaffNav } from '../../../components/staff-nav';
import { container } from '../../../server/container';
import { requireStaffPage } from '../../../server/session';

const inr = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const FROM = { shop: 'Shop, by phone', listed: "Shop's own list", bill: "Customer's bill", online: 'Online' } as const;
const day = (d: Date) => d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' });

/** Rugo's price book: shop quotes, shops' own lists, customers' bills and online prices; and shops' price links. */
export default async function PricesPage() {
  const { session, ctx } = await requireStaffPage();
  const [quotes, links] = await Promise.all([container().prices.recent(ctx), container().prices.shopLinks(ctx)]);
  return (
    <>
      <StaffNav name={session.name} role={session.actor.role} />
      <h1 className="text-2xl font-semibold">Price book</h1>
      <p className="my-4">
        Every price Rugo has learned: from shops by phone, shops&apos; own price lists, customers&apos; bills and online
        searches during calls. Rugo uses them to compare prices for the next caller near the same PIN code.
      </p>
      <h2 className="mt-6 mb-2 text-lg font-semibold">Shop price links</h2>
      <p className="mb-3 text-sm">
        A private link lets a shop send its rate card or type its prices. They check every line before it is saved.
      </p>
      <ShopLinkForm />
      {links.length ? (
        <table className="mb-8 w-full text-left">
          <thead>
            <tr>
              <th>Shop</th>
              <th>PIN</th>
              <th>Made</th>
              <th>Last used</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {links.map((l) => (
              <tr key={l.id}>
                <td>
                  {l.shop}
                  {l.area ? `, ${l.area}` : ''}
                </td>
                <td>{l.pinCode}</td>
                <td>{day(l.createdAt)}</td>
                <td>{l.lastUsedAt ? day(l.lastUsedAt) : 'Not yet'}</td>
                <td>
                  {l.revokedAt ? (
                    'Turned off'
                  ) : (
                    <PriceBookAction
                      confirmLabel="Sure? Turn off"
                      label="Turn off"
                      path={`/shop-links/${l.id}/revoke`}
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <h2 className="mt-6 mb-2 text-lg font-semibold">Prices</h2>
      {quotes.length === 0 ? (
        <p>No prices yet.</p>
      ) : (
        <table className="w-full text-left">
          <thead>
            <tr>
              <th>Item</th>
              <th>Price</th>
              <th>Seller</th>
              <th>From</th>
              <th>PIN</th>
              <th>Seen</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {quotes.map((q) => (
              <tr key={q.id}>
                <td>{q.item}</td>
                <td>{inr(q.pricePaise)}</td>
                <td>
                  {q.url ? (
                    <a className="underline" href={q.url} rel="noreferrer" target="_blank">
                      {q.seller}
                    </a>
                  ) : (
                    q.seller
                  )}
                </td>
                <td>{FROM[q.source]}</td>
                <td>{q.pinCode ?? ''}</td>
                <td>{day(q.observedAt)}</td>
                <td>
                  <PriceBookAction confirmLabel="Sure? Remove" label="Remove" path={`/prices/${q.id}/remove`} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
