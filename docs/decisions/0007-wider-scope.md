# 0007: Wider scope, beyond AC repair (2026-11-28)

The founder decided Rugo should help with everything in the PRD (services, shops, products, information), not only
AC repair in Pune. This reverses Phase 0's narrowing (C4) for the assistant, in steps.

## Now

- The live assistant helps with any everyday need. AC repair is still arranged end to end. For anything else it
  records the need (`need`, `category`, area, time) and tells the caller a person at Rugo will find options and send
  them to the app: the concierge model from the plan, run by an operator.
- It never states prices, availability, hours or ratings from memory (it cannot look things up yet).
- Insurance, investments, loans, medical and legal matters: general information only and a pointer to a licensed
  professional. Comparing or recommending insurance is regulated (IRDAI); lawyer brief Q28.
- The abrupt "unsupported" handover is gone; "unsupported" is kept for illegal or harmful requests.
- App callers are asked whether they are calling about their latest request or something new.

## Built: local business search (2026-11-28)

- The live assistant has a `search_places` tool (Google Places API (New), Text Search, up to 5 results, at most 5
  searches a call). It compares the best two or three aloud using only returned facts and says they are from Google;
  the talk screen shows cards with rating, reviews, open now, area, Call and Directions, and "Results from Google".
- Only Google place IDs are kept (in the call's draft), as Google's terms allow.
- The key lives only on the gateway (`GOOGLE_MAPS_API_KEY`), restricted to Places API (New).
- Web search for products uses free tiers only (see price comparison below).

## Built: reviews and asking a business (2026-12-03)

- **What people say:** `place_reviews` fetches Google Place Details for a place shown on the call. The Places API
  returned no individual reviews for any place we tried (India and Paris, 2026-12-03), but returns Google's own
  "Summarized with Gemini" review summary for some places (hotels, landmarks; not small repair shops). Rugo relays
  that summary, the screen shows it with Google's disclosure and Report link, and otherwise Rugo says there is no
  summary and offers "Read reviews on Google". Rugo never writes its own review summaries.
- **Ask the shop for me:** `ask_shop` records the caller's confirmed question for a place found on the call
  (`shop_questions`: place ID, the shop's name as said on the call, the question; at most 3 a call). A person at
  Rugo calls the business (number looked up from Google at that moment, not stored), never shares the customer's
  details, and records the answer or "could not reach". The answer appears in the customer's Updates and on the call
  card. Questions are exported and erased with the customer's data and purged with transcripts.
- The AI does not call businesses itself: that needs an outbound line (Exotel, paid) and the lawyer's view on AI
  calls (TRAI's 2026 rules on undisclosed automated calls). Lawyer brief Q29.

## Built: price comparison and Rugo's price book (2026-12-03)

The differentiator: Google and ChatGPT show online list prices; Rugo also gets real quotes from shops near the
caller and remembers them.

- `compare_prices` gives one comparison card: current online prices beside prices shops near the
  caller quoted to Rugo (same first three PIN digits, last 90 days).
- Rugo then offers to ask two or three nearby shops for their best price (search, then ask_shop for the ones the
  caller agrees to).
- `price_quotes` is the price book: staff record a quoted price with a shop's answer; online prices found during
  calls are cached for 3 days (no second search for the same item). Staff see it under Price book. It holds no
  customer data.
- Online prices run on free tiers only (founder's decision, 2026-12-03: no paid search). Gemini's Google Search
  grounding has no free quota on this project and URL reading cannot open store pages, so: Tavily web search
  (`TAVILY_API_KEY`, free 1,000 searches a month, no card) finds pages, and Gemini (free tier, no tools) reads only
  those results. An offer is kept only when its price is written in that result's text, and links to that page.
  With the 3-day cache this stays well inside the free searches. Without the key, or when the month's searches are
  used up, Rugo says it cannot check online prices and offers to ask shops.

## Built: prices from shops and bills (2026-12-03)

Rugo's own local price data, at no running cost:

- **Shop price links** (`shop_links`): staff make a private link for one shop (name, area, PIN code) under Price
  book. The shop photographs its rate card or types its prices; Gemini (free tier) reads them; the shop checks
  every line and saves. Prices are kept as `listed` for that PIN code. Only the token's hash is stored; staff can
  turn a link off. Limits: 60 prices a save, 200 a day per link, 10 reads an hour.
- **Bill photos** (app, "Share a bill"): the customer photographs a bill from the last 90 days, checks what was
  read, and shares it. Kept as `bill`: shop, area, PIN code, items, prices and the bill date. The photo is never
  stored, by the app or the server; anything that looks like a phone number is dropped from names. The customer id
  is kept with the prices only for limits (120 a day) and their own data export, and is cleared on erasure while
  the prices stay. Lawyer brief Q30.
- Comparisons treat shop quotes by phone, shops' own lists and bills as local prices (same first three PIN digits,
  90 days) and say where each came from; staff can remove any price.
- Known gaps: the read limit is kept in memory in the web process (one process in the demo); no review queue
  before shop or bill prices are used, staff remove bad ones after.

## Next (needs Google Cloud billing on a project)

- Local business search and comparison through **Google Places** (about 35,000 free Nearby Search calls a month in
  India; only place IDs may be stored; Google attribution required), shown as cards in the app during the call.
- Operator flow and capabilities for categories other than AC repair; execution per category only with a
  documented process and, where regulated, the lawyer's answer.
