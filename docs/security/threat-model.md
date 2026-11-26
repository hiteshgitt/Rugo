# Threat model and self-review

Status: self-review by the developer's AI assistant. **Not an independent review**, which the plan requires before a pilot.

| Threat                                     | Control                                                                                                               | Remaining gap                                                                |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Stolen staff password                      | Mandatory MFA, no sign-up, production rate limit, failures audited                                                    | Rate limit trusts the proxy's client address; verify on real hosting         |
| Staff misuse                               | Roles, append-only audit, reads of customer data audited                                                              | No alert on unusual reads; admin can do everything                           |
| Account recovery abuse                     | Server command only, audited, ends sessions                                                                           | Identity check is a manual procedure                                         |
| Guessing another record (IDOR)             | Random ids, server permission on every endpoint                                                                       | Any operator can read any request, by design for the pilot                   |
| Leaked customer link                       | 256-bit token stored as a hash, expiry, no personal data, five tries on approval                                      | Last-four-digits check is light; review before money moves                   |
| Automated abuse of public endpoints        | Tokens cannot be guessed, 64 KB body limit                                                                            | No per-address limit; needs the hosting edge                                 |
| Cross-site requests                        | Origin check, SameSite cookies                                                                                        | None known                                                                   |
| Injected script                            | React escaping, nonce policy with no inline scripts                                                                   | None known                                                                   |
| Forged webhook                             | Signature over the raw body, event deduplication                                                                      | Real providers' schemes, including replay windows, not yet reviewed          |
| Prompt injection or AI false claim         | Agent can only talk, draft or hand off; output validated and filtered                                                 | Word lists are limited to pilot languages                                    |
| False contacted/booked/paid status         | Derived from evidence; database and server checks                                                                     | Evidence references are typed by staff and not checked externally            |
| Personal data in logs or permanent records | Redaction; tests search stored tables                                                                                 | Staff could type personal data into quote terms                              |
| Data loss                                  | Restore test                                                                                                          | No managed or encrypted backups until hosting is chosen                      |
| Vulnerable dependency                      | Pinned lockfile; local audit 2026-11-26 clean after one fix                                                           | The audit is a snapshot; CI must rerun it on every change                    |
| Leaked secret in code                      | Local gitleaks scan of all commits, 2026-11-26: none                                                                  | Word files are not reliably scanned                                          |
| Live voice model says something unsafe     | Its speech is transcribed and checked as it streams; audio is cut and the call handed over; tools validated in core   | Part of a sentence can be heard before the cut; decide before real customers |
| Forged or replayed live call               | One-minute signed ticket naming the staff member, origin check, call limit; gateway reachable only through the tunnel | A ticket can be reused within its minute; acceptable for staff testing       |

Before a pilot: independent security review, hosting review, access review, and the audit and secret scan running in CI.
