import type { PlaceCard } from './live-call';

/** Businesses Rugo found, to compare. Google's terms require the attribution shown under the list. */
export function PlaceCards({ query, results }: { query: string; results: PlaceCard[] }) {
  if (!results.length) return <p className="mt-4 text-sm text-[#6A7180]">No places found for “{query}”.</p>;
  return (
    <section aria-label="Places found" className="mt-4 w-full max-w-sm">
      <ol className="space-y-2">
        {results.map((p) => (
          <li key={p.placeId} className="rounded-2xl border border-white/70 bg-white/60 p-3 text-left">
            <p className="font-semibold text-[#22252E]">{p.name}</p>
            <p className="text-sm text-[#3C4150]">
              {p.rating !== null ? `★ ${p.rating.toFixed(1)}` : 'No rating'}
              {p.ratingCount !== null ? ` (${p.ratingCount.toLocaleString('en-IN')})` : ''}
              {p.openNow === null ? '' : p.openNow ? ' · Open now' : ' · Closed'}
            </p>
            {p.address ? <p className="text-sm text-[#6A7180]">{p.address}</p> : null}
            <div className="mt-2 flex gap-2">
              {p.phone ? (
                <a
                  className="rounded-full bg-[#6E5CE8] px-3 py-1 text-sm font-semibold text-white"
                  href={`tel:${p.phone.replace(/\s/g, '')}`}
                >
                  Call
                </a>
              ) : null}
              {p.mapsUrl ? (
                <a
                  className="rounded-full border border-[#6E5CE8] px-3 py-1 text-sm font-semibold text-[#3A2F8F]"
                  href={p.mapsUrl}
                  rel="noreferrer"
                  target="_blank"
                >
                  Directions
                </a>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-right text-xs text-[#6A7180]">Results from Google</p>
    </section>
  );
}
