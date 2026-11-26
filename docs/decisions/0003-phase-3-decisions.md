# 0003: Phase 3 decisions

Approved by the founder on 2026-11-25 ("push phase 2 start phase 3"). Fee and expiry were not named, so the suggested
defaults were used: **₹0 execution fee** (D5) and **an operator-entered expiry on every quote, at most 30 days** (D7).

- **Quotes are immutable.** The newest per provider counts, only if active, unexpired and for the current scope. Each needs a contact in the last 24 hours that reached that provider on that request.
- **Purchase approval binds to a hash** of provider, scope, total and terms, and only opens a PENDING booking.
- **Customer approval link:** one live link, 24 hours, five tries, plus the last four digits of the customer's number. This is a light check, acceptable only while no money moves. Review it before charging.
- **Confirmed** needs a provider contact made after the approval, the same total and a future appointment.
- **Sharing customer details** needs a separate `share_with_provider` consent.
- **Cancelling** a confirmed booking leaves `CANCEL_REQUESTED` until a cancellation contact is recorded. That contact stays possible after consent is withdrawn.
- **Closeout** needs the appointment to have started and a customer evidence reference.
- **An open support case** pauses approval, confirmation and closeout.
- **Payments:** ledger, state machine and simulated provider only. No route reaches them and no money moves.
- **Not built:** a separate cancel endpoint (the transition endpoint handles it) and notifications (Phase 4, needs a channel).
