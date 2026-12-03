import type { BasketInfo } from './live-call';

const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const store = (seller: string) => seller.replace(/\.(com|in)$/, '');

/** A grocery list across stores: the cheapest way to buy it all, each store's total, and item by item. */
export function BasketCard({ info }: { info: BasketInfo }) {
  const priced = info.items.length - info.missing.length;
  return (
    <section
      aria-label="Grocery list comparison"
      className="mt-4 w-full max-w-sm rounded-2xl border border-white/70 bg-white/60 p-3 text-left"
    >
      <h2 className="font-semibold text-[#22252E]">Your list: {info.items.length} items</h2>
      {priced ? (
        <p className="mt-1 text-sm text-[#22252E]">
          Cheapest, item by item: <span className="font-semibold text-[#2F7D62]">{inr(info.cheapestTotal)}</span>
          {info.missing.length ? ` for ${priced} of ${info.items.length} items` : ''}
        </p>
      ) : (
        <p className="mt-1 text-sm text-[#6A7180]">
          {info.online_status === 'unavailable'
            ? 'Online price search is not switched on yet.'
            : 'No prices found for these items this time.'}
        </p>
      )}
      {info.stores.length ? (
        <>
          <h3 className="mt-3 text-xs font-semibold uppercase tracking-wide text-[#6A7180]">One store for all</h3>
          <ul className="mt-1 space-y-1">
            {info.stores.map((s, i) => (
              <li key={s.seller} className="flex items-baseline justify-between gap-2 text-sm">
                <span className="truncate">
                  {store(s.seller)}{' '}
                  <span className="text-xs text-[#6A7180]">
                    {s.found} of {info.items.length} items
                  </span>
                </span>
                <span className={i === 0 ? 'font-semibold text-[#2F7D62]' : 'text-[#22252E]'}>{inr(s.total)}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <h3 className="mt-3 text-xs font-semibold uppercase tracking-wide text-[#6A7180]">Item by item</h3>
      <ul className="mt-1 space-y-1">
        {info.items.map((i) => (
          <li key={i.item} className="flex items-baseline justify-between gap-2 text-sm">
            <span className="min-w-0 truncate">
              {(i.qty ?? 1) > 1 ? `${i.qty} × ` : ''}
              {i.item}
              {i.cheapest ? (
                <span className="text-xs text-[#6A7180]">
                  {' '}
                  {i.cheapest.url ? (
                    <a className="text-[#3A2F8F] underline" href={i.cheapest.url} rel="noreferrer" target="_blank">
                      {store(i.cheapest.seller)}
                    </a>
                  ) : (
                    store(i.cheapest.seller)
                  )}
                  {i.cheapest.match === 'similar' ? `, similar: ${i.cheapest.title}` : ''}
                </span>
              ) : null}
            </span>
            <span className="text-[#22252E]">
              {i.cheapest ? inr(i.cheapest.priceInr * (i.qty ?? 1)) : 'not found'}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-[#6A7180]">
        Prices from the stores&apos; websites when Rugo checked; they can differ at your address. Delivery fees and
        app-only offers are not included.
      </p>
    </section>
  );
}
