import { StaffNav } from '../../../components/staff-nav';
import { container } from '../../../server/container';
import { requireStaffPage } from '../../../server/session';

const inr = (paise: number) => `₹${Math.round(paise / 100).toLocaleString('en-IN')}`;

/** Rugo's price book: what shops quoted to staff, and online prices found during calls. */
export default async function PricesPage() {
  const { session, ctx } = await requireStaffPage();
  const quotes = await container().prices.recent(ctx);
  return (
    <>
      <StaffNav name={session.name} role={session.actor.role} />
      <h1 className="text-2xl font-semibold">Price book</h1>
      <p className="my-4">
        Every price Rugo has learned. Shop prices come from answers to shop questions; online prices from searches
        during calls. Rugo uses them to compare prices for the next caller.
      </p>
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
                <td>{q.source === 'shop' ? 'Shop, by phone' : 'Online'}</td>
                <td>{q.pinCode ?? ''}</td>
                <td>{q.observedAt.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
