# 0001: Phase 1 decisions

Approved by the founder on 2026-11-25 ("Approve Phase 1"): conflict resolutions C1–C12 in
[the Phase 0 plan](../planning/phase-0-plan.md); Drizzle, pg-boss and Better Auth.

Made during implementation:

- **TypeScript 6.0 and ESLint 9, not the latest majors.** typescript-eslint 8 supports TypeScript below 6.1; the lint plugins were kept on ESLint 9.
- **Two database roles.** An owner runs migrations; the app role cannot alter the schema or change append-only tables. Triggers also stop the owner.
- **MFA is mandatory** for every staff API and page. There is no public sign-up.
- **Roles:** admin, supervisor and operator can read and write customers and consent; reviewer is read-only.
- **Customer profiles require `service_delivery` consent** in the same transaction. Contacts start unverified.
- **Personal data stays out of** audit, outbox, idempotency and consent records (C9).
- **`packages/adapters` is deferred** to Phase 2, when the first port needs one.
- **Port 55447** for local PostgreSQL, because common ports are used by other projects on the machine.
