# Vendor comparison for Phase 4 (paper only)

Written 2026-11-26 from public pages. **No account was opened, no trial run, nothing paid.** Most prices come from
third-party blogs and disagree with each other; every number below is a lead for a quote, not a budget. Phase 4 task 4.1
("vendor trials") still has to happen before any real connection.

## What Rugo needs

- **Inbound phone only.** Customers call in. No AI outbound calls in the pilot (TRAI spam rules; see phase-0 plan §8).
- **Pune, one category.** Marathi, Hindi and English, on ordinary phone lines (8 kHz audio).
- **Live audio stream** to our server, both ways, so the agent can listen and speak; plus transfer to a person.
- **Data in India.** Voice, transcripts and drafts are personal data. Audio recording stays off by default.
- **Notifications only** on SMS and WhatsApp (status and approval links). No chat agent there.

## Design gap this exposes

Our `ChannelProvider` takes **text** events (`started`, `text`, `ended`). Real calls deliver **audio** over a WebSocket.
A new component is needed: a **voice gateway** that holds the call stream, sends audio to speech-to-text, passes text to
the existing conversation service, and streams the reply back through text-to-speech. It is a long-running process, so it
cannot live in a serverless Next.js route; it belongs beside the worker. This affects the hosting plan.

Plivo's India rules require both call legs to stay in India and fail calls that do not ("media anchoring")
([Plivo](https://plivo.com/docs/faq/voice-api-and-SIP-trunking/india-calling); a [third-party post](https://caller.digital/blog/twilio-alternatives-india-2026)
says AI stacks with speech services abroad hit this). **Assume speech, the gateway and the database all run in India**
until a lawyer and the vendor say otherwise.

## Telephony

| Vendor     | Live audio stream                                                                                                                                                                                                                              | India price seen                                                                                     | Notes                                                                                                        |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Exotel     | Yes: AgentStream, two-way WebSocket, 8/16/24 kHz PCM ([docs](https://developer.exotel.com/docs/agentstream/connect-voice-ai), [announcement](https://exotel.com/newsroom/exotel-launches-indias-first-agent-streaming-platform-for-voice-ai/)) | Streaming **not published**; quote only ([CloudTalk](https://www.cloudtalk.io/blog/exotel-pricing/)) | KYC, then support must switch streaming on. Indian company, Indian numbers                                   |
| Plivo      | Yes; streaming included on inbound ([pricing](https://www.plivo.com/voice/pricing/in/))                                                                                                                                                        | Inbound about ₹0.38/min, number about ₹200/month; other Plivo pages say ₹0.40/min and ₹250/month     | Needs an Indian company (incorporation and GST). KYC said to take hours to a day. Media anchoring rule above |
| Ozonetel   | Reported two-way 8 kHz WebSocket ([developer note](https://github.com/Nishannt-X/G_One-AI/issues/34), [Osvi](https://docs.osvi.ai/ozontel-integration))                                                                                        | Not found; pages look dated                                                                          | Unverified                                                                                                   |
| Knowlarity | WebSocket described, format undocumented ([FreJun](https://frejun.com/teler-blog/voice-api-provider-india/))                                                                                                                                   | Not found                                                                                            | Unverified                                                                                                   |
| Airtel IQ  | No evidence of a voice-bot stream                                                                                                                                                                                                              | Not found                                                                                            | Drop unless Airtel shows one                                                                                 |

**Shortlist: Exotel and Plivo.** Both document a two-way stream. Plivo publishes prices; Exotel needs a quote.

## Speech (speech-to-text and text-to-speech)

| Vendor          | Speech-to-text                                                                                                                                                                                                            | Text-to-speech                                                                                                                                                                                    | Data                                                                                                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sarvam          | About ₹30/hour, streaming included; 22 Indian languages ([MarkTechPost](https://www.marktechpost.com/2026/09/26/sarvam-ai-releases-saaras-v4-a-speech-to-text-model-for-all-22-indian-languages-and-global-english/amp/)) | Bulbul v4 Flash: ₹1 per 1,000 characters on one docs page, ₹20 per 10,000 on another ([docs](https://docs.sarvam.ai/api/pricing), [pricing](https://sarvam.ai/api-pricing)); under 250 ms claimed | Marketing says processed in India, not used for training ([page](https://www.sarvam.ai/text-to-speech/voice-agents)). Get it in the contract. Marathi voice not confirmed |
| Google Cloud    | About $0.016/min for V2 ([Google](https://cloud.google.com/speech-to-text/pricing/)); Chirp 3 price not stated                                                                                                            | Not checked                                                                                                                                                                                       | Mumbai region exists; check that the model runs there                                                                                                                     |
| Azure AI Speech | Billed per second; rates not shown on public pages ([Azure](https://azure.microsoft.com/en-in/pricing/details/cognitive-services/speech-services))                                                                        | Per million characters                                                                                                                                                                            | Central India region (Pune) exists; Marathi support not confirmed                                                                                                         |

**Shortlist: Sarvam first, Google as the comparison.** Decide only after the 8 kHz test below.

## Language model

Not compared yet. Requirements from the phase-0 plan: behind the existing `IntakeAgent` adapter, a hard spend cap,
written data terms (no training, retention stated) and, given media anchoring and DPDP, processing in India or a lawyer's
opinion that abroad is fine. Our agent only drafts and hands off, so a small, fast model is enough.

## WhatsApp

- **AI rule.** From 15 January 2026 Meta's terms bar general-purpose AI assistants; business-specific bots such as
  booking and support are reported as allowed ([Wabery](https://wabery.com/blog/whatsapp-2026-ai-policy-explained/),
  [TechRadar](https://techradar.com/ai-platforms-assistants/meta-will-ban-rival-ai-chatbots-from-whatsapp)). One blog
  mentions "delayed availability" in India, unexplained. Our use is notifications only, which fits either way. Still get
  written confirmation from Meta or the provider.
- **Price (Meta, before provider fees and GST).** Utility template about ₹0.115 per delivered message; marketing about
  ₹0.86. Since 1 October 2026, 1,000 free service messages per number per month, then ₹0.115
  ([MyOperator](https://myoperator.com/blog/whatsapp-business-api-pricing-india-2026),
  [Amomic](https://amomic.in/blog/whatsapp-business-api-pricing-india)). Providers add about ₹0.10–0.30 per message or
  ₹999–9,999 a month.
- **Shortlist: Meta Cloud API directly** (no provider markup), with Gupshup only if verification support is needed.
  Status and approval messages are utility templates; never marketing.

## SMS

- **DLT registration is mandatory**: entity, sender header, each template. Fees reported range from free to about
  ₹5,900 per item, plus scrubbing of about 2.5 paise per SMS; setup one to three weeks
  ([Telerivet](https://www.telerivet.com/blog/india-sms-compliance-trai-dlt-registration-and-tcccpr-guide),
  [SMSGatewayHub](https://crm.smsgatewayhub.com/knowledge-base/article/dlt-registration-charges-cost-breakdown-in-india)).
- **Transactional price**: about ₹0.10–0.18 per SMS ([Message Central](https://www.messagecentral.com/blog/a2p-sms-pricing-india)).
- **Shortlist: the chosen phone vendor's SMS**, so there is one KYC and one bill. SMS is the fallback for customers
  without WhatsApp.

## Rough cost of one intake call

A 4-minute call, about 2 minutes of the customer talking, about 1,200 characters spoken by the agent. Illustration only.

| Part                                 | Rough cost                    |
| ------------------------------------ | ----------------------------- |
| Phone line (Plivo rate above)        | about ₹1.50                   |
| Speech-to-text, whole call streamed  | about ₹2 (Sarvam rate above)  |
| Text-to-speech, 1,200 characters     | about ₹1.20–2.40              |
| Language model                       | not known; measure            |
| Two WhatsApp utility messages        | about ₹0.25 plus provider fee |
| **Total before model, rent and GST** | **about ₹5–6**                |

Fixed costs on top: number rent, DLT fees, provider plans. At 10 requests a day these are small next to the founder's
time; the gate is quality and handoff rate, not price.

## Trial plan (needs founder approval and spend)

1. Open Exotel and Plivo sandboxes; ask Exotel for an AgentStream quote and both for written media-anchoring rules.
2. Record 20 short test calls on real phone lines, **staff only, with their written consent**, in Marathi, Hindi and
   English, with some street noise. Delete recordings after scoring.
3. Run them through Sarvam and Google. Measure word errors on the service, place and time; end-to-end delay; cost.
4. Pass mark (proposal): the agent fills the draft correctly or hands off, in at least 9 of 10 calls per language, with
   replies starting within about 1.5 seconds.
5. Get data-processing terms in writing from every vendor that touches audio or text.
6. Only then build the voice gateway and real adapters.

## Blocked on the founder

Spend approval, the Indian company and GST details for KYC, Meta business verification, and a lawyer's view on media
anchoring, AI disclosure on inbound calls, and processing outside India.
