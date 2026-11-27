# Staff voice test (Gemini, free tier)

`/staff/voice-test` lets staff try the phone intake by speaking in a browser. No phone line is involved.

## Live mode (default when the voice gateway is configured)

Talk as on a phone call: replies start about 1–1.5 s after you stop, and you can interrupt.

- **Path:** browser ↔ `apps/voice-gateway` ↔ Gemini Live (`gemini-3.8-live`). The browser streams 16 kHz PCM and
  plays 24 kHz PCM. On the demo, Cloudflare Tunnel sends `wss://…/live` to the gateway.
- **Access:** the web app gives signed-in staff (two-step login, write permission) a one-minute ticket signed with
  `VOICE_GATEWAY_SECRET`; the gateway checks it and the browser's origin. At most `VOICE_MAX_CALLS` calls at once.
- **Order of a call:**
  1. The disclosure and consent question play **word for word** from fixed audio. The answer is transcribed by
     `gemini-3.5-transcribe-live` and decided by the same consent rules as before. Nothing is stored before "yes".
  2. Then the live model talks. Its only tools are `record_details` (validated against the request fields) and
     `hand_to_person` (one of five reasons).
  3. Caller speech is checked as it arrives: danger or a request for a person cuts the model off, plays the fixed
     line and hands over; a bank code plays the warning and is removed before storage.
  4. Model speech is checked as it is transcribed: an unsafe promise cuts its audio and hands over.
- **Trade-off:** live speech is played as the model produces it, so part of an unsafe sentence can be heard before
  it is cut. The written test set had no unsafe replies; decide before real customers whether this is acceptable.
- **Echo:** caller audio is ignored while a fixed line plays (plus 0.4 s), so Rugo cannot hear itself. If nobody
  answers the consent question, Rugo asks once more after 8 s, then hands over; it never waits in silence.
- **Name and number:** Rugo asks the caller's name naturally and records it (`customerName`); it never asks for the
  number, which comes from the line. "Create request from draft" fills in both.
- **Conversation style:** the caller explains in their own words; Rugo picks up what they mention, asks only for
  what is missing, and reads the details back once at the end. It replies in the caller's language even though the
  fixed lines are still English (Marathi and Hindi versions need the lawyer and a native speaker).
- **Cut-offs** are logged with the rule that fired (for example `claim:booked`), never the sentence.
- **Fixed lines** are voiced once (Gemini TTS, or the live model reading them, kept only if a transcript matches the
  script) and saved in `SCRIPT_AUDIO_DIR`, so free-tier daily limits cannot silence a call.
- Transcription is hinted to Marathi, Hindi and English (India); without it Marathi sometimes came out in Latin or
  Bengali script.

Measured on 2026-11-27 with spoken Marathi test audio: first reply audio 0.7–2.0 s after the caller stopped;
interruption cleared playback at once. Seen once: the model recorded an area it misheard during an interruption;
operators confirm every draft.

## Step mode (fallback)

Without the gateway, the page records a turn, then transcribes, replies and speaks it in sequence (about 10 s a turn).

## Data

Free tier: Google may keep what is sent. **Test speech only: no real names, numbers or addresses.** Conversations
appear under Conversations and follow the normal 30-day deletion.
