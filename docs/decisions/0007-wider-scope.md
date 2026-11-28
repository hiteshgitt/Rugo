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

## Next (needs Google Cloud billing on a project)

- Local business search and comparison through **Google Places** (about 35,000 free Nearby Search calls a month in
  India; only place IDs may be stored; Google attribution required), shown as cards in the app during the call.
- Web search for products and information through Gemini's Google Search grounding: the free tier returned
  "quota exceeded" for both the live and regular models on 2026-11-28, so it needs billing too.
- Operator flow and capabilities for categories other than AC repair; execution per category only with a
  documented process and, where regulated, the lawyer's answer.
