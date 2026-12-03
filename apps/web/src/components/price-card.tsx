import type { PriceComparisonInfo } from './live-call';

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;

/** Online prices with their links, beside prices shops near the caller quoted to Rugo. */
export function PriceCard({ info }: { info: PriceComparisonInfo }) {
  const cheapest = Math.min(...info.online.map((o) => o.priceInr), ...info.shops.map((s) => s.priceInr));
  return (
    <section
      aria-label="Price comparison"
      className="mt-4 w-full max-w-sm rounded-2xl border border-white/70 bg-white/60 p-3 text-left"
    >
      <h2 className="font-semibold text-[#22252E]">{info.item}</h2>
      <h3 className="mt-2 text-xs font-semibold uppercase tracking-wide text-[#6A7180]">Online</h3>
      {info.online.length ? (
        <ul className="mt-1 space-y-1">
          {info.online.map((o) => (
            <li key={`${o.seller}${o.priceInr}`} className="flex items-baseline justify-between gap-2 text-sm">
              <span className="min-w-0 truncate">
                <a className="text-[#3A2F8F] underline" href={o.url} rel="noreferrer" target="_blank">
                  {o.seller}
                </a>
                {o.match === 'similar' ? <span className="text-xs text-[#6A7180]"> similar: {o.title}</span> : null}
              </span>
              <span className={o.priceInr === cheapest ? 'font-semibold text-[#2F7D62]' : 'text-[#22252E]'}>
                {inr(o.priceInr)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-[#6A7180]">
          {info.online_status === 'unavailable'
            ? 'Online price search is not switched on yet.'
            : 'No online prices found this time.'}
        </p>
      )}
      <h3 className="mt-3 text-xs font-semibold uppercase tracking-wide text-[#6A7180]">
        Shops near you
      </h3>
      {info.shops.length ? (
        <ul className="mt-1 space-y-1">
          {info.shops.map((s) => (
            <li key={`${s.seller}${s.when}${s.priceInr}`} className="flex items-baseline justify-between gap-2 text-sm">
              <span className="truncate">
                {s.seller}{' '}
                <span className="text-xs text-[#6A7180]">
                  {s.from === 'listed' ? 'their price list' : s.from === 'bill' ? 'a customer’s bill' : 'told Rugo'},{' '}
                  {s.when}
                </span>
              </span>
              <span className={s.priceInr === cheapest ? 'font-semibold text-[#2F7D62]' : 'text-[#22252E]'}>
                {inr(s.priceInr)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-[#6A7180]">None yet. Ask Rugo to get quotes from shops near you.</p>
      )}
      {info.searches.length ? (
        <p className="mt-2 text-xs text-[#6A7180]">
          Searched the web:{' '}
          {info.searches.map((q, i) => (
            <a
              key={q}
              className="underline"
              href={`https://www.google.com/search?q=${encodeURIComponent(q)}`}
              rel="noreferrer"
              target="_blank"
            >
              {i ? ', ' : ''}
              {q}
            </a>
          ))}
        </p>
      ) : null}
      <p className="mt-1 text-xs text-[#6A7180]">Prices can change. Check the store before you buy.</p>
    </section>
  );
}
