import type { PlaceCard, PlaceReviewInfo } from './live-call';

/** Businesses Rugo found, to compare. Google's terms require the attribution shown under the list. */
export function PlaceCards({
  query,
  results,
  reviews = {},
  asked = [],
}: {
  query: string;
  results: PlaceCard[];
  reviews?: Record<string, PlaceReviewInfo>;
  asked?: { name: string; question: string }[];
}) {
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
            {p.address || typeof p.distanceKm === 'number' ? (
              <p className="text-sm text-[#6A7180]">
                {typeof p.distanceKm === 'number' ? `${p.distanceKm} km · ` : ''}
                {p.address}
              </p>
            ) : null}
            {reviews[p.placeId] ? <ReviewPanel info={reviews[p.placeId]!} /> : null}
            {asked
              .filter((a) => a.name === p.name)
              .map((a) => (
                <p key={a.question} className="mt-2 rounded-xl bg-[#EEF7F2] px-3 py-2 text-sm text-[#2F7D62]">
                  Rugo will ask: “{a.question}”. The answer will appear in your app.
                </p>
              ))}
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
                  Photos & directions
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

/** Google's review summary must show its disclosure and a way to report it. */
function ReviewPanel({ info }: { info: PlaceReviewInfo }) {
  return (
    <div className="mt-2 rounded-xl bg-white/70 px-3 py-2 text-sm text-[#3C4150]">
      {info.summary ? (
        <>
          <p>{info.summary.text}</p>
          <p className="mt-1 text-xs text-[#6A7180]">
            {info.summary.disclosure}
            {info.summary.flagUrl ? (
              <>
                {' · '}
                <a className="underline" href={info.summary.flagUrl} rel="noreferrer" target="_blank">
                  Report
                </a>
              </>
            ) : null}
          </p>
        </>
      ) : info.reviews.length ? null : (
        <p>Google has no review summary for this place.</p>
      )}
      {info.reviews.map((r, i) => (
        <p key={i} className="mt-1">
          {r.rating !== null ? `★ ${r.rating} ` : ''}“{r.text}”
          <span className="text-xs text-[#6A7180]"> {[r.author, r.when].filter(Boolean).join(', ')}</span>
        </p>
      ))}
      {info.reviewsUrl ? (
        <a
          className="mt-1 inline-block text-xs font-semibold text-[#3A2F8F] underline"
          href={info.reviewsUrl}
          rel="noreferrer"
          target="_blank"
        >
          Read reviews on Google
        </a>
      ) : null}
    </div>
  );
}
