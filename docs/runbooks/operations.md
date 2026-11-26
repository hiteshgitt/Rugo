# Operations runbook

Check **Staff > Operations** at the start and end of support hours. Alerts are shown there and logged; nothing pages you.

## Stop something quickly

An administrator opens Operations and turns a switch off with a reason reference. It takes effect on the next action.

| Problem                                     | Switch                                                                 |
| ------------------------------------------- | ---------------------------------------------------------------------- |
| Too many requests, or no operator available | Intake                                                                 |
| Provider complaint, or calling-rule concern | Provider contact (telling a provider about a cancellation still works) |
| Wrong prices or terms reaching customers    | Purchase approval                                                      |
| Wrong or unwanted messages                  | Messaging (queued ones stop too)                                       |
| Assistant behaving badly                    | Voice agent (callers go to a person)                                   |

If the console is unavailable: `update platform_controls set enabled = false where key = '...';` and record who did it and why.

## Alerts

| Alert                                  | Do this                                                                                      |
| -------------------------------------- | -------------------------------------------------------------------------------------------- |
| Safety case                            | Contact the customer first. If there is danger, tell them to call 112. Then handle the case. |
| Worker not running                     | Start the worker. Events wait safely in the outbox.                                          |
| Failed jobs                            | Find the cause in the logs by event id before retrying.                                      |
| Provider not told about a cancellation | Call the provider, record a cancellation contact, then confirm.                              |
| Caller waiting                         | Take over the conversation.                                                                  |
| Follow-up due                          | Ask the customer for the outcome. Never mark complete without their confirmation.            |

## Security or privacy incident

1. Contain: use switches; `pnpm staff:manage <email> disable` for a compromised account; rotate exposed secrets. Changing `AUTH_SECRET` signs everyone out and makes MFA enrolments unreadable, so reset MFA afterwards.
2. Preserve: keep logs and take a backup. Audit records cannot be edited.
3. Assess: what data, whose, since when.
4. Get legal advice on notifying people and the authority. Deadlines may apply and have not been confirmed.
5. Record the cause and the fix.

## Privacy requests

1. Check identity by more than a matching number, and record the reference.
2. Open the request from the customer's request page. A supervisor completes it.
3. Deletion needs open requests, bookings and cases closed first. It cannot be undone.
4. Deletion does **not** reach backups, the opt-out list (kept so opt-outs stay honoured) or records that hold ids only. After restoring a backup, repeat deletions made since it was taken.
5. The legal response time is unconfirmed. The alert starts at 7 days.

## Provider or platform outage

Turn off the affected switch, tell waiting customers honestly, and continue by phone with notes. Never retry a payment whose status is unknown.

## Release

1. All checks and CI pass. 2. Back up. 3. Run migrations (only additive ones so far). 4. Deploy web, then worker. 5. Check `/api/v1/health` and Operations. 6. To roll back, redeploy the previous version. Do not reverse migrations.
