# Pilot go / no-go

Nothing here is signed off. A pilot with real customers must not start until every line is.

| Gate                                                                  | Status                                                                                                                         |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| CI green on every phase                                               | **Not run** (GitHub refuses to start jobs: payment or spending limit). Same checks pass locally on a clean copy                |
| Secret scan and dependency audit                                      | Run locally 2026-11-26: no leaks in any commit; one moderate development-only advisory, fixed. Must also run in CI             |
| Independent security review                                           | Not started. Internal pass done and fixed (`docs/security/internal-review-2026-12.md`); its pre-customer list must be done too |
| Privacy notice, terms, consent wording                                | Drafted in `docs/legal/` (blanks to fill); not reviewed by a lawyer or native speakers                                         |
| Legal review: DPDP, calling, messaging, consumer rules                | Not started                                                                                                                    |
| Hosting in India, managed encrypted backups, restore tested there     | Plan drafted in `hosting-plan.md` (Google Cloud Mumbai proposed); not chosen or set up                                         |
| Monitoring that reaches a person                                      | Built: Telegram alerts, dead-man's switch, failed-backup alert. Needs the bot and checks set up (`operations.md`)              |
| 10–15 concierge attempts with recorded costs                          | 0 done                                                                                                                         |
| 10 interviews, provider conversations                                 | Founder to confirm                                                                                                             |
| Support hours and daily limit                                         | Limit provisionally 10 a day; hours not set                                                                                    |
| Real telephony, speech, messaging                                     | Not connected                                                                                                                  |
| Payments                                                              | Not connected; no fee charged                                                                                                  |
| No fixed-code test numbers (`APP_TEST_PHONES`) on the real deployment | Set on the demo only                                                                                                           |
| Trademark search                                                      | Not done                                                                                                                       |
