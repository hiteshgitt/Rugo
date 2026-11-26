# 0002: Phase 2 decisions

Approved by the founder on 2026-11-25 ("push with docs approve phase 2"). City and service were not named, so the
suggested default was used: **Pune, AC repair** (D4). It is one row in `capabilities`.

- **Requests are entered by staff.** A public form waits for a reviewed privacy notice and abuse controls.
- **Execution approval was brought forward from Phase 3**, at ₹0 only. Contacting a provider needs the customer's approval of scope, so the Phase 2 gate needs it. A non-zero fee is refused.
- **Approval binds to a hash** of service, requirements and fee. Any change invalidates it.
- **"Contacted" is derived**, never set: it needs a recorded, non-simulated attempt that reached the business. Operators place calls themselves; the platform calls nobody.
- **Simulation** is off by default and refused unless `APP_URL` is localhost. Simulated providers are labelled, cannot be verified and are never counted for a customer.
- **Status links** store only a token hash, last 7 days and show no personal data. Their endpoint takes no idempotency key because storing the response would store the token; repeating it replaces the link.
- **Customer lookup returns ids only.** A matching number is not proof of identity.
- **`conversations` is deferred to Phase 4**, when a channel first produces one.
- **Local directory matching** covers businesses added from a permitted source; no external directory is used.

Provisional, for founder review: trust evidence rules, close reasons, and the AC request fields.
