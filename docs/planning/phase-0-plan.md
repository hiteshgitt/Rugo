# Rugo Phase 0: Audit and Plan

I read all three documents and the master prompt in full. **I wrote no application code, installed no packages and changed no project files.** I ran `git init` (branch `main`) and added your `origin`; nothing is committed or pushed.

**Repository audit**

| Item | Finding |
|---|---|
| Code | None. `docs/` holds the prompt and three `.docx` files. |
| GitHub | Reachable with your login and empty. It returns 404 anonymously, so it isn't public. |
| Machine | Node 24, pnpm, Docker, `gh`, and PostgreSQL 18 running on port 5433 |
| ⚠ Disk | **98% full, 11 GB free.** Free some space before Phase 1. |

## 1. Product and architecture summary

Rugo takes a request, finds providers, records *provider-confirmed* quotes, gets explicit customer approval and follows the task to a verified outcome. **The core asset is the evidence-backed task record, not the chatbot.** A human operator can run every step, and AI and voice later automate individual steps.

```
Web intake │ Operator console │ (later) Phone/WhatsApp/SMS
        └──────────┬──────────┘
   Server boundary: auth, validation, idempotency
                   │
  Modules: identity+consent · requests · discovery · quotes/approvals
           execution · payments · messaging · ops · audit
                   │ ports → adapters (simulated first)
        PostgreSQL (state + append-only events + outbox)
                   │
            Worker (jobs, expiry, retries)
```

- **Shape:** one Next.js app and one worker, sharing a framework-free core package.
- **ORM: Drizzle.** The design relies on triggers, partial indexes and transactional outbox writes. Prisma's current npm `latest` is a release candidate (8.0.0-rc.35). Drizzle is also pre-1.0 (0.45.4), so pin it and keep it behind repositories.
- **Queue: pg-boss** on PostgreSQL, instead of a separate managed queue.
- **Auth: Better Auth** for staff, with MFA. Customers get scoped, expiring links plus verified contacts.

## 2. MVP scope and exclusions

**Recommended pilot:** Pune, with AC repair or electrician appointments only. Finalise the category after interviews.

| In | Feature IDs (representative) |
|---|---|
| Request intake, reference and resume | OC-018–020, 413 |
| Customer ID, contact verification, consent | OC-021–030, 033–034 |
| Provider records, source register, trust status | OC-050–054, 059, 068–074 |
| Operator-run contact and quote capture | OC-145–155, 163–164, 325–327 |
| Fee approval and separate purchase approval | OC-165–174, 439, 532 |
| Appointment, reschedule, cancel, feedback | OC-328–336 |
| Operator console, complaints, audit | OC-411, 413, 418–426, 444, 448 |
| Inbound voice and summaries (Phase 4) | OC-001–015, 017 |
| Cost and completion metrics (Phase 5) | OC-488–489, 495 |

**Excluded:**
- Seller portal, inventory, deals, coupons and promotions
- Shopping checkout, travel and hotels
- Android/iOS apps
- AI outbound calling, negotiation and conference calls
- Stored balance, recharge and bill payment
- Purchasable credits, subscriptions and commissions

## 3. Conflict and decision register

### Document conflicts

| # | Conflict | Consequence | Recommendation |
|---|---|---|---|
| C1 | Documents say **OneCall**; prompt says **Rugo** | Naming in UI, scripts and legal text | Use Rugo everywhere and keep `OC-` IDs |
| C2 | **Phase numbering differs** across all four documents | Ambiguous gates | Master prompt governs |
| C3 | Voice comes **before** execution in the Tech Pack and Blueprint, **after** it in the prompt | Telephone-first is proven later | Follow the prompt; an operator answers a normal phone meanwhile |
| C4 | PRD MVP includes sellers, coupons and shopping; Tech Pack and Blueprint are narrower | Months of extra scope | Narrow version |
| C5 | Tech Pack has a **single state chain**; PRD §20.6 requires separate payment and task states | Can't model pay-after-service or a paid but unfulfilled task | Separate state machines for request, approval, payment, booking and refund |
| C6 | Tech Pack puts payment **before** booking | Wrong for many repair visits | Payment timing becomes a capability setting |
| C7 | Payments are a build phase in the Tech Pack; the **prompt has no payments phase** | Unclear how fees are collected | Ledger and port in Phase 3; live hosted links are a separately approved Phase 4 item |
| C8 | "Never ask for OTP" vs "banking OTPs" | Affects phone verification | Never collect any OTP by speech; use web entry or keypad if the vendor supports it |
| C9 | Append-only records vs deletion rights | Personal data could become undeletable | Events hold IDs only; personal data sits in erasable tables |
| C10 | 10, 10–15 and 30+ concierge tasks | Unclear validation gate | 10–15 to start Phase 4; 30+ before major automation |
| C11 | PRD is marked v1.1 and v1.0; 500 vs 543 features | Traceability | Treat as v1.1 with 543 features |
| C12 | Tech Pack schema omits contact attempts, bookings, staff and outbox | Can't prove "contacted" or "booked" | Add them (section 5) |

### Decisions needed from you

| # | Decision | Default | Needed by |
|---|---|---|---|
| D1 | Resolutions C1–C12 | Accept | **Phase 1** |
| D2 | Drizzle, pg-boss, Better Auth | Accept | **Phase 1** |
| D3 | Cloud provider, India region | Choose after quotes; local Docker until then | Before staging |
| D4 | City and category | Pune, one service | Phase 2 |
| D5 | Execution fee and refund rule | ₹0 plus a manual fee test | Phase 3 |
| D6 | Support hours and daily cap | Founder-set | Phase 5 |
| D7 | Quote expiry window | Per quote, required | Phase 3 |
| D8 | Merchant of record | Counsel and payment partner | Live payments |

## 4. Proposed repository structure

```
apps/web/            Next.js: public, customer links, operator console, /api/v1
apps/worker/         pg-boss jobs and outbox dispatcher
packages/core/       modules/{identity,consent,requests,discovery,quotes,
                     approvals,execution,payments,messaging,ops,audit}
                     each: domain · service · ports · tests
packages/db/         schema, migrations, repositories, seed
packages/adapters/   simulated/ now; real vendors later
packages/config/     env validation, lint/tsconfig presets
tests/               integration, e2e
docs/                source docs, decisions/, planning/, runbooks/
```

Lint rules stop `core` importing Next.js, adapters or vendor SDKs. Simulated adapters refuse to start in production.

## 5. Database and API plan

**Conventions:** UUIDs, UTC, money in integer paise plus currency. Database permissions and triggers block update and delete on append-only tables (†).

| Phase | Tables |
|---|---|
| 1 | `staff_users`, sessions, roles, `customers`, `customer_contacts`, `consent_records`†, `audit_events`†, `outbox`, `idempotency_keys` |
| 2 | `capabilities`, `service_requests`, `task_events`†, `conversations`, `sources`, `businesses`, `business_source_records`, `verification_events`†, `provider_contact_attempts`†, `operator_notes` |
| 3 | `provider_quotes` (revisions are new rows), `approvals`†, `bookings`, `booking_events`†, `notifications`, `support_cases`, `feedback`, `execution_charges`†, `payments`, `payment_events`†, `refunds` |
| Later | Separate `credit_ledger`† and `entitlement_ledger`†. Rugo holds no customer money ledger; payment records reference the partner. |

**Invariants, enforced by server and database:**
1. An approval binds to a hash of the exact provider, scope, total, terms and quote version. Any change invalidates it.
2. An expired quote can't be approved.
3. `CONTACTED` needs an attempt record; `CONFIRMED` needs provider evidence with actor and time.
4. `PAID` comes only from a verified webhook or reconciliation.
5. Every price and availability value has a source and timestamp.
6. Missing consent blocks outbound contact.

**Request states:** `NEW → CLARIFYING → READY → EXECUTION_APPROVED → SOURCING → OPTIONS_READY → PURCHASE_APPROVED → FULFILLING → COMPLETED`, with `CANCELLED` and `FAILED` as exits. Free tasks skip the fee, never the scope and consent approval.

**API `/v1`** (response: `{data}` or `{error:{code,message,details}, requestId}`)

| Phase | Endpoints |
|---|---|
| 1 | `GET /health`, auth, customers, consents |
| 2 | `POST/GET /service-requests`, `/{id}/transitions`, `/{id}/events`, `/{id}/contact-attempts`, `/businesses`, `/capabilities` |
| 3 | `/{id}/execution-approval`, `/{id}/quotes`, `/{id}/purchase-approval`, `/{id}/booking`, `/{id}/closeout`, `/{id}/cancel`, support cases |
| 4 | `/webhooks/{provider}`, `/payments/payment-links` |

Mutations take an `Idempotency-Key`. AI receives narrow typed tools, never admin endpoints.

## 6. Milestones and backlog

Estimates are planning guesses in focused solo-developer days.

| Phase | Tasks | Days | Exit gate |
|---|---|---|---|
| **1 Foundation** | 1.1 workspace, strict TS, lint · 1.2 env validation · 1.3 Docker Postgres, migrations · 1.4 logging, redaction, errors · 1.5 staff auth, MFA, roles · 1.6 customers, consent · 1.7 audit, idempotency, outbox · 1.8 worker · 1.9 unit/integration/e2e harness, CI · 1.10 backup and restore script | 10–14 | CI green; role-bypass tests pass; restore tested; no secrets |
| **2 Core workflow** | 2.1 capabilities · 2.2 request state machine · 2.3 intake form · 2.4 customer status link · 2.5 sources and businesses · 2.6 simulated discovery · 2.7 operator queue and detail · 2.8 contact attempts | 12–16 | A request runs intake to contacted, with simulated data labelled |
| **3 Approval and execution** | 3.1 quotes · 3.2 both approvals · 3.3 approval page · 3.4 booking evidence · 3.5 cancel/complaint · 3.6 follow-up · 3.7 charge ledger and payment port · 3.8 failure-path tests | 12–18 | Every chargeable step auditable; QA matrix approval rows pass |
| **— Concierge** | Real tasks run by the founder, after privacy/terms review | Calendar | 10–15 attempts with cost recorded; continue, pivot or stop |
| **4 Voice and channels** | 4.1 vendor trials · 4.2 inbound and transfer · 4.3 speech and intake agent · 4.4 SMS/WhatsApp · 4.5 hosted links, if approved · 4.6 AI evaluation | 20–30 | Handoff, opt-in, language and cost gates pass |
| **5 Pilot** | 5.1 monitoring · 5.2 security review · 5.3 analytics · 5.4 runbooks · 5.5 privacy requests · 5.6 limits and kill switches | 12–16 | Legal, provider and founder sign-off |

**Founder work in parallel:** 10 interviews, provider conversations, vendor quotes and a legal scoping call.

## 7. Vendor and credential checklist

| Need | Candidates | Phase | Credential or prerequisite |
|---|---|---|---|
| Code/CI | GitHub | 1 | Existing login |
| Hosting, DB, storage | India-region cloud | 2–3 | Account, MFA, budget alerts |
| Email (staff) | To select | 2–3 | API key, domain DNS |
| Monitoring | To select | 3–5 | Project key, redaction rules |
| Telephony | Exotel, Airtel IQ, Knowlarity, Ozonetel | 4 | KYC, number, API keys, streaming proof |
| Speech | Sarvam, Google, Azure | 4 | API keys, retention terms, 8 kHz benchmark |
| LLM | Hosted, behind an adapter | 4 | API key, spend cap, data terms |
| WhatsApp | Meta Cloud API, Gupshup | 4 | Business verification, templates, webhook secret |
| SMS | DLT-capable provider | 4 | Entity, header and template registration |
| Payments | Razorpay, Cashfree, PayU | 4 | Merchant KYC, sandbox then live keys, webhook secret |
| Business data | Manual/licensed/official API | 2+ | Written permitted-use record |

Phase 1 needs **no paid vendor or external credential**.

## 8. Security and compliance risks

Regulatory items below come from search summaries and need checking against primary sources by counsel.

| Risk | Severity | Response |
|---|---|---|
| **DPDP timing:** main obligations reported for 13–14 May 2027, close to your month 6 pilot ([Legal500](https://www.legal500.com/firms/237811-saga-legal/c-india/news-and-developments/the-privacy-timer-starts-now-analysing-the-dpdp-rules-and-its-18-month-countdown), [Chambers](https://chambers.com/articles/s-r-data-india-s-digital-personal-data-protection-regime-takes-effect)) | High | Build as if in force from day one |
| **AI outbound calls:** September 2026 TRAI changes reportedly treat undeclared automated calls as spam ([TRAI release](https://www.trai.gov.in/sites/default/files/2026-09/PR_No119of2026.pdf), [Policy Edge](https://www.policyedge.in/p/trai-finalises-new-spam-rules-covering-ai-detection-robocalls-and-consumer-appeals)) | High | Human calls only in the pilot; legal opinion before AI calls |
| **WhatsApp:** terms bar general-purpose AI assistants from 15 January 2026; I couldn't confirm later status ([TechCrunch](https://techcrunch.com/2025/10/18/whatssapp-changes-its-terms-to-bar-general-purpose-chatbots-from-its-platform)) | High | Start with notifications only; get Meta/BSP confirmation |
| **Google Places:** place IDs can be stored, most other content can't ([Google](https://developers.google.com/maps/documentation/places/web-service/policies?authuser=6)) | High | First-party provider records in the pilot; no directory scraping |
| **Name:** my search found no obvious "Rugo" clash, but didn't cover the Indian register; [ROGO AI](https://trademarks.justia.com/990/21/rogo-99021808.html) is similar in the US | Medium | IP India search before brand spend |
| Payments/PPI exposure | High | Hosted links only; no stored value |
| False "booked" or "paid" claims | High | State and evidence invariants |
| Caller-ID spoofing, recycled numbers | High | Step-up verification and re-verification |
| Prompt injection from provider text/speech | High | Untrusted input; server-side permissions |
| IDOR or leaked customer links | High | Ownership checks; hashed, expiring, scoped tokens |
| Personal data in logs, audio or vendors | High | Redaction, audio off by default, DPAs |
| Solo-founder overload | High | Daily cap, one category, concierge gate |

## Approval needed

I recommend approving **Phase 1 only**, with:
1. Conflict resolutions C1–C12 as recommended.
2. Drizzle, pg-boss and Better Auth.
3. Saving this plan to `docs/planning/` and committing it with your source documents. Pushing would upload those documents to GitHub, so tell me separately if you want that.

City, pricing and vendors can wait. Reply **"Approve Phase 1"**, with any changes, and I'll start at task 1.1.