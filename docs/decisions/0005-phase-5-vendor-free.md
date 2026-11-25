# 0005: Phase 5, vendor-free part

Started on the founder's instruction of 2026-11-26 ("push phase 4 and start phase 5"). Phase 5 is not complete, and Phase 4's
gate is not met. See [pilot go / no-go](../planning/pilot-go-no-go.md).

- **Five switches and a daily limit** (provisionally 10 new requests a day, D6). Admin only, audited. A missing switch counts as off. Cancellation, support and privacy work cannot be switched off.
- **Privacy requests:** copy, correction, deletion. Operators open, supervisors complete.
- **Deletion** removes personal data, withdraws consent and is blocked while work is open. Conversations are included when linked to the customer's requests or from a number they verified.
- **Metrics** exclude simulated requests and show "not enough data" rather than zero. Costs are entered by hand.
- **Alerts** appear in the console and logs. Thresholds are provisional.
- **Account recovery** is a server command.
- **Browser policy** now uses nonces, so every page renders per request.
