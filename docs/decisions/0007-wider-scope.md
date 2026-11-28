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
- Web search for products still waits for Gemini's paid tier on the founder's project.

## Next (needs Google Cloud billing on a project)

- Local business search and comparison through **Google Places** (about 35,000 free Nearby Search calls a month in
  India; only place IDs may be stored; Google attribution required), shown as cards in the app during the call.
- Web search for products and information through Gemini's Google Search grounding: the free tier returned
  "quota exceeded" for both the live and regular models on 2026-11-28, so it needs billing too.
- Operator flow and capabilities for categories other than AC repair; execution per category only with a
  documented process and, where regulated, the lawyer's answer.
