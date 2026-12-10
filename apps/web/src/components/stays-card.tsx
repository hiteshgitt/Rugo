import type { StaysInfo } from './live-call';

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const site = (seller: string) => seller.replace(/\.(com|in)$/, '');
/** Google Maps search for a hotel: its photos, reviews and directions. */
const maps = (name: string, place: string) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name} ${place}`)}`;

/** Stays within the caller's budget: hotels with their own price, and booking sites' starting prices for the town. */
export function StaysCard({ info }: { info: StaysInfo }) {
  const hotels = info.stays.filter((s) => s.kind === 'hotel');
  const from = info.stays.filter((s) => s.kind === 'from');
  return (
    <section
      aria-label="Hotel prices"
      className="mt-4 w-full max-w-sm rounded-2xl border border-white/70 bg-white/60 p-3 text-left"
    >
      <h2 className="font-semibold text-[#22252E]">
        Stays in {info.place} up to {inr(info.maxInr)} a night
      </h2>
      {hotels.length ? (
        <ul className="mt-2 space-y-2">
          {hotels.map((h) => (
            <li key={`${h.name}${h.seller}`} className="text-sm">
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate font-medium text-[#22252E]">{h.name}</span>
                <span className="font-semibold text-[#2F7D62]">{inr(h.priceInr)}</span>
              </div>
              <div className="mt-1 flex gap-3 text-xs">
                <a className="text-[#3A2F8F] underline" href={h.url} rel="noreferrer" target="_blank">
                  Book on {site(h.seller)}
                </a>
                <a
                  className="text-[#3A2F8F] underline"
                  href={maps(h.name, info.place)}
                  rel="noreferrer"
                  target="_blank"
                >
                  Photos on Google Maps
                </a>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-sm text-[#6A7180]">No hotel showed its own price within budget online.</p>
      )}
      {from.length ? (
        <>
          <h3 className="mt-3 text-xs font-semibold uppercase tracking-wide text-[#6A7180]">On booking sites</h3>
          <ul className="mt-1 space-y-1">
            {from.map((f) => (
              <li key={`${f.name}${f.seller}`} className="flex items-baseline justify-between gap-2 text-sm">
                <a className="truncate text-[#3A2F8F] underline" href={f.url} rel="noreferrer" target="_blank">
                  {f.name}, {site(f.seller)}
                </a>
                <span className="text-[#22252E]">from {inr(f.priceInr)}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <p className="mt-2 text-xs text-[#6A7180]">
        Prices from booking sites when Rugo checked; they change by date. Rugo can ask hotels for today&apos;s rate.
      </p>
    </section>
  );
}
