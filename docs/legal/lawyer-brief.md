# Brief for the lawyer

## What Rugo is

A planned pilot in Pune for AC repair. A customer calls. A person at Rugo takes the request, contacts local providers by phone,
records their quotes, asks the customer to choose, and confirms the visit. The customer pays the provider directly. Rugo
charges nothing and holds no money in the pilot.

Not connected: AI calls, automated messages, payments, seller accounts, apps. Entity: [[legal name, type, address]].

## Data the software holds

| Data                                           | Where from                | Kept                                            | Removed on deletion                      |
| ---------------------------------------------- | ------------------------- | ----------------------------------------------- | ---------------------------------------- |
| Name, language, city, PIN code                 | Customer                  | Until deletion (no automatic limit)             | Yes                                      |
| Mobile number                                  | Customer                  | Until deletion                                  | Yes                                      |
| Request details and locality                   | Customer                  | Until deletion                                  | Yes                                      |
| Operator notes, complaints, feedback           | Staff, customer           | Until deletion                                  | Yes                                      |
| Consent and withdrawal records                 | Customer, through staff   | Permanent, no name or number                    | No                                       |
| Approvals, quotes, bookings, history           | Staff, customer, provider | Permanent, ids; quotes contain provider wording | No                                       |
| Conversation transcript, draft, number         | Caller, after agreeing    | 30 days after the conversation ends             | Yes, if linked or from a verified number |
| Message record (no text)                       | System                    | Until deletion                                  | Yes                                      |
| Opt-out list (number)                          | Customer                  | Permanent                                       | **No**                                   |
| Audit records (staff and record ids)           | System                    | Permanent                                       | No                                       |
| Provider name and phone                        | Provider                  | No automatic limit                              | No process built                         |
| Staff name, email, sign-in records, IP address | Staff                     | No automatic limit                              | No process built                         |
| Backups                                        | System                    | No limit set                                    | **No**                                   |

Call audio is not recorded. Address is not collected; only locality and PIN code. Hosting, and so where data sits, is not chosen.

## Questions

**Privacy**

- **Q1** Which DPDP provisions apply at pilot launch? Summaries say the main obligations start on 13 or 14 May 2027. Which date?
- **Q2** Is consent the right basis for each purpose, or does a legitimate use apply to some?
- **Q3** Must the notice itemise data? Summaries conflict. In which languages must it be offered?
- **Q4** Is consent spoken by phone and logged by an operator (with a reference, no recording) good enough evidence?
- **Q5** Summaries report that logs, and related personal data, must be kept at least one year. How does that fit with deletion on request and the 30-day transcript limit?
- **Q6** May the opt-out number and permanent id-only records survive a deletion request?
- **Q7** What limits should apply to inactive customers, provider records, staff records and backups?
- **Q8** Breach duties: summaries say notify without delay and report in detail within 72 hours. Confirm, and whom.
- **Q9** Summaries give 90 days for grievances. Confirm, and the response time for access, correction and deletion.
- **Q10** Children: the software has no age check. Is an adults-only rule with a spoken check enough?
- **Q11** Must customers be able to name a nominee? The software has no such feature.
- **Q12** What contracts are needed with hosting and other processors? Any cross-border limits?

**Calls and messages**

- **Q13** May an operator call a provider who has not signed up, for a named customer's enquiry? Is it commercial communication? Which numbers may be used?
- **Q14** Do the September 2026 TRAI changes on automated calls affect operator calls, or any later AI calls?
- **Q15** What disclosure is needed if calls are ever recorded, or an AI answers?
- **Q16** Which DLT registration is needed for the status and verification messages?

**Consumer and commercial**

- **Q17** Is Rugo an e-commerce entity, marketplace, agent or lead service here? What duties follow?
- **Q18** Summaries give 48 hours to acknowledge and one month to resolve complaints. Does this apply? Must a grievance officer be named?
- **Q19** Who is responsible for bad work, injury or damage? Is the draft liability position enforceable?
- **Q20** Are approvals by phone, or by link plus last four digits, good evidence of agreement?
- **Q21** Is the first pilot, free of charge with family and friends, treated differently?
- **Q22** Are provider terms needed before contacting or listing a provider?
- **Q23** GST, invoicing, registration and insurance for a free pilot, and once a fee is charged?
- **Q24** Trademark: is "Rugo" available? A US application for ROGO AI exists.
- **Q25** Customer balance or wallet: if customers could keep a balance with Rugo and spend it on services from
  different providers, is that a prepaid payment instrument under RBI rules? Can Rugo offer it only through a licensed
  bank or PPI issuer, and in what structure? Until then Rugo uses hosted payment links and never holds money.
- **Q26** Customer app sign-in by one-time code (OTP) to the customer's mobile: anything needed beyond DLT
  registration and the privacy notice? May the same account be linked to the number the customer calls from?- **Q27** App calls: a signed-in app customer accepted the privacy notice when creating their account. May that
  consent cover what they say on later "Talk to Rugo" calls, so the app skips the spoken consent question and the
  assistant only says it is an AI at the start? May Rugo save the name and PIN code they give on a call to their
  profile (only empty fields), and use the area, city and PIN code from the phone's location (worked out on the
  phone; coordinates never sent) to confirm the visit address?
- **Q28** Wider scope: Rugo will also take requests for shops, products, hotels and professional services, and
  later search and compare local businesses (Google Places) and products. What is needed for: comparing or
  recommending **insurance** (IRDAI web aggregator or corporate agent registration, or a licensed partner?),
  investments and loans, and medical or legal matters? Until then the assistant gives general information only and
  points to a licensed professional. Any consumer-protection or e-commerce rules for showing and ranking businesses?
- **Q29** Asking a business for a customer: Rugo staff call a shop found on Google Maps to ask the customer's
  question (stock, delivery, availability) and pass the answer back, without sharing the customer's details. Any
  issue with calling businesses this way, or with saying "calling from Rugo for a customer"? Later the AI itself may
  place these calls: what disclosure does TRAI require for automated or AI calls to businesses, and must they come
  from a registered 140/160-series number? Is relaying Google's "Summarized with Gemini" review summaries, with
  Google's disclosure, a problem under consumer-protection rules on reviews?
- **Q30** Price book from shops and bills: shops send their own prices through a private link, and customers share
  photos of shop bills; Rugo keeps only shop, area, PIN code, item, price and date (no customer name, number or
  photo) and tells other callers "Sai Kirana, Baner: ₹68, from a customer's bill, 30 Nov". (a) Can Rugo name a shop
  with a price taken from a customer's bill without the shop's consent, and what if the shop objects? (b) The photo
  is read by Google Gemini on the **free tier**, where Google may use the content to improve its products and
  people may review it; customers are told and asked to cover their name and number. Is that enough under the DPDP
  Act, or must bill reading use the paid tier (no training use)? (c) Any rule on comparing a named shop's price
  with others (comparative advertising, Legal Metrology MRP rules)?
- **Q31** Rugo's AI phoning businesses: when a customer asks (e.g. "ask these three hotels for tonight's rate"),
  Rugo's AI would phone the business from a normal number, say first that it is Rugo's AI assistant calling for a
  customer and that the call is noted, ask one question, and keep only the answer (no recording or transcript). It
  never books, pays or gives the customer's details; calls only 9:30–20:30, at most once a day per business, and
  never again once a business says so. (a) Is this a "commercial communication" under the TRAI rules (TCCCPR 2018 and
  later amendments), and from which number series must it come (10-digit, 140, 1600)? Does DND matter for business
  numbers? (b) Is the AI disclosure enough, or must the business consent before questions? (c) The business's voice
  passes through Google Gemini (paid tier in production): any DPDP issue with a business owner's voice and words?
  (d) Any issue keeping the business's answer and naming it to the customer ("Hotel Sunrise said ₹1,400")?
- **Q32** Phone notifications: the app (after the customer allows it) sends a short notice such as "Hotel Sunrise
  answered" or "Your visit is confirmed" through Expo's push service (USA) to Google or Apple, who deliver it. It
  carries no answer, price, address or name of the customer, only ids to open the right screen. Is this a
  cross-border transfer needing anything beyond the privacy notice under DPDP, and should the notice name Expo,
  Google and Apple?

## Where drafts and software differ

These must be fixed, or the drafts changed, before use:

1. Data is kept until deletion; there is no automatic limit for customers.
2. No age check, nominee feature, provider deletion or staff deletion.
3. Deletion does not reach backups or the opt-out list.
4. Consent records store a notice version, but the software does not store or show the notice text.
5. There is no public page for the privacy notice or terms.
6. Withdrawing consent works only through an operator. Giving consent is also by phone, so it is as easy.

## Sources checked (secondary summaries; not the gazette)

- DPDP Rules: [Khaitan](https://www.khaitanco.com/sites/default/files/2025-11/ERGO%20-%20Digital%20Personal%20%20Data%20Protection%20Rules%20-%2015%20November%202025.pdf), [JSA](https://www.jsalaw.com/wp-content/uploads/2025/11/JSA-Prism-InfoTech-November-2025-DPDP-Rules.Final_.pdf), [SCC Online](https://www.scconline.com/blog/post/2025/12/26/digital-personal-data-protection-rules-2025-key-highlights/)
- E-Commerce Rules 2020: [Khaitan](https://khaitanco.com/thought-leaderships/Stricter-Regulations-on-E-Commerce-The-Consumer-Protection-E-Commerce-Rules-2020), [LiveLaw](https://www.livelaw.in/columns/consumer-protection-in-the-online-marketplace-an-analysis-of-consumer-protection-e-commerce-rules-2020-161516)
- TRAI 2026: [press release](https://www.trai.gov.in/sites/default/files/2026-09/PR_No119of2026.pdf)
