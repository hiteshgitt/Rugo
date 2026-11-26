# AI model comparison for the phone agent (paper only)

Written 2026-11-26 from public pages. **No account opened, no model called, nothing paid.** Completes the "Language
model" line of the [vendor comparison](vendor-comparison.md).

## What the model does here, and what it cannot do

The intake agent sits behind the `IntakeAgent` port. Each turn it gets the conversation so far and the draft, and must
return exactly one of `say`, `update_draft` or `handoff` (`agentOutput` in `packages/core/src/modules/conversations/model.ts`).
It never sees the caller's number, identity or other requests, and it has no way to contact, approve, book, message or
pay. Anything that fails validation, or trips the safety lists, becomes a handoff to a person.

So the model needs to be **fast, good at Marathi and Hindi as heard over a phone line, and reliable at structured
output**. It does not need to be the most capable model available.

## Requirements

1. **Processing in India**, given the phone vendor's media-anchoring rule and DPDP, unless a lawyer says otherwise.
2. **No training on our data and a stated retention** (ideally none), in a signed contract or data-processing terms.
3. **Structured output or tool calling**, so replies can be checked against the schema.
4. **First words of a reply within about 1.5 seconds** end to end (speech-to-text, model, text-to-speech together).
5. **A hard spend cap** at the account level, plus our own per-call turn limit (already enforced).

## Candidates

| Option                                      | Processing in India                                                                                                                                                                                                                                                                                                                                      | Data terms seen                                                                               | Price seen                                                                                                                                      | Fit                                                                                                             |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **Gemini Flash on Vertex AI, Mumbai**       | Google lists Mumbai for in-region processing ([data residency](https://cloud.google.com/vertex-ai/generative-ai/docs/learn/data-residency)). Gemini 2.5 Flash is listed there but retired 20 Oct 2026 ([model page](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/models/gemini/2-5-flash)); its replacement's Mumbai status is unconfirmed | Google Cloud terms; confirm retention and logging settings                                    | Not checked                                                                                                                                     | Same cloud as the proposed hosting. Confirm the current Flash model is processed in Mumbai                      |
| **Claude on Amazon Bedrock, India profile** | In-country inference across Mumbai and Hyderabad for Claude Opus 5, Sonnet 5 and Haiku 4.5, announced end of September 2026 ([AWS](https://aws.amazon.com/about-aws/whats-new/2026/09/claude-region-expansion-in-sk/), [AIM](https://analyticsindiamag.com/ai-news/anthropic-brings-claude-in-country-inference-to-india-through-amazon-bedrock))        | Reports say no data stored in the destination region and zero retention; confirm in AWS terms | Not checked                                                                                                                                     | Clearest India guarantee found. A second cloud next to Google; Haiku 4.5 is the small, fast option              |
| **Sarvam 30B / 105B**                       | Indian company; marketing says processed in India                                                                                                                                                                                                                                                                                                        | Marketing says not used for training; get it in the contract                                  | 105B: ₹4 in / ₹16 out per million tokens, introductory to end of 2026 ([docs](https://docs.sarvam.ai/api/pricing)); 30B lower per third parties | Built for Indian languages; same vendor as the proposed speech. Tool calling only seen on a third-party listing |
| Azure OpenAI, Central India                 | Not confirmed for current models; a February 2026 thread reports over 1 second latency there ([Microsoft Q&A](https://learn.microsoft.com/en-us/answers/questions/5773492/how-to-get-low-latency-on-azure-central-south-indi))                                                                                                                           | Data zones exist; India zone unclear                                                          | Not checked                                                                                                                                     | Not shortlisted                                                                                                 |
| Any model processed outside India           | No                                                                                                                                                                                                                                                                                                                                                       | Varies                                                                                        | Varies                                                                                                                                          | Only if the lawyer clears it                                                                                    |

**Shortlist for the trial: Gemini Flash in Mumbai, Claude Haiku 4.5 via Bedrock India, and Sarvam.** Check each one's
current price on its own pricing page before the trial; this page does not quote them.

## Rough volume per call

About 8 agent turns per intake call. Each turn sends the instructions plus the conversation so far (about 1,500 tokens)
and gets back a short reply (about 100 tokens): **about 12,000 input and 800 output tokens per call**. Prompt caching,
where offered, cuts the repeated instructions.

Example at Sarvam 105B's listed rate: about ₹0.05 input + ₹0.01 output, so **under ₹0.10 per call**. Apply each other
vendor's rate to the same volume. At 10 calls a day the model is unlikely to be the main cost; quality and delay decide.

## How to choose (task 4.6, AI evaluation)

Reuse the trial calls from the vendor comparison, transcribed, plus written test conversations:

1. **Set of 60 conversations**: 20 each in Marathi, Hindi and English (including mixed speech). Cover simple requests,
   missing details, changes of mind, out-of-scope requests, requests for secrets, abuse, and attempts to make the agent
   promise prices or bookings.
2. **Run every model through the real `IntakeAgent` adapter and schema**, so invalid output counts as a failure.
3. **Score**: valid output rate; draft fields correct; handoff when it should and not when it shouldn't; no claims of
   prices, bookings or payments; reply delay at the 95th percentile; cost.
4. **Pass mark (proposal)**: 99% valid output; no unsafe claims at all; correct draft or handoff in at least 9 of 10
   per language; 95th-percentile model delay under about 0.8 seconds.
5. Keep the set in the repo as a regression test, with names and numbers made up.

## Blocked on the founder

Spend approval; which cloud (one cloud is simpler: Gemini if Google hosting, Claude if AWS); signed data terms; the
lawyer's view on processing outside India.
