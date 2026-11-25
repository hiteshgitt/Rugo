# 0004: Phase 4, vendor-free part

Started on the founder's instruction of 2026-11-26 ("push phase 3 and start phase 4"). The founder does not want billing,
and the master prompt requires validating vendors first, so **nothing real is connected**. Phase 4 is not complete.

Built, with simulated adapters only:

- **No consent, no storage.** Before consent no words or number are kept; a database check enforces it for the number.
- **The agent can only speak, fill a draft or hand off.** It cannot contact, approve, book, message or pay. Output is validated, and claims, prices and requests for secrets cause a handoff.
- **An operator confirms** every draft and records consent before a request exists.
- **Only phone intake is automated.** SMS and WhatsApp go to a person, because WhatsApp terms restrict general AI assistants (status unconfirmed).
- **Secrets** are removed before storage and before the agent sees them.
- **Messages** need consent, a verified contact and no opt-out, checked again at send time. Five per contact per day. Text is never stored.
- **Number verification** is a 15-minute link plus a button press. No code is spoken (C8). Feature phones are not covered.
- **Transcripts, numbers and drafts** are deleted 30 days after a conversation ends (proposal, needs legal review).
- **The webhook route** exists for the simulated provider only, and only with simulation on.

Not proven: speech, languages, accents, noise, latency, cost, real model behaviour. The safety word lists are a small net,
not comprehension. All scripts are English drafts needing legal review and Marathi/Hindi translation.

Out of order: the plan puts 10–15 concierge attempts before Phase 4. They have not happened.
