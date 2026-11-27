# Phone line (Exotel) — ready, not connected

The voice gateway can take real phone calls from an **Exotel Voicebot** stream at `/phone/exotel`. It is built and
tested against a simulated Exotel stream only; **no Exotel account exists yet**. Plivo is not built: its stream
documentation could not be retrieved on 2026-11-27.

## How a call works

1. The caller dials the Exotel number. The call flow's first step is a **Voicebot** applet streaming to the gateway.
2. The gateway plays the fixed disclosure and consent lines, then the live model talks (same rules as the browser
   test: see [voice test](voice-test.md)). Consent records the caller's real number from Exotel's `start.from`.
3. When the call is handed over, the gateway plays the last fixed line, sends an end `mark`, and closes the stream
   when Exotel confirms the audio has played. Exotel then runs the **next step of the flow**: set it to connect the
   caller to the operator's phone, so "hand to a person" really reaches a person.

Audio: 16 kHz linear PCM both ways (`?sample-rate=16000`), sent back in 100 ms chunks (3,200 bytes, as Exotel
requires multiples of 320 bytes and at least 3,200). Barge-in sends Exotel `clear`.

## Setting it up (after the vendor trial is approved)

1. Exotel account with KYC; ask Exotel to enable **AgentStream / Voicebot** (bidirectional streaming).
2. Generate a password and add it to the demo's `app.env` as `EXOTEL_STREAM_SECRET` (24+ characters); restart the
   voice gateway. Without it the phone route refuses every connection.
3. In the Exotel flow: **Voicebot** applet with URL
   `wss://rugo:<EXOTEL_STREAM_SECRET>@rugo.ruyalab.com/phone/exotel?sample-rate=16000`, then a **Connect** applet to
   the operator's number, then hang up.
4. Call the number from a staff phone, with made-up details, and check the conversation in the staff console.

## To verify on the first real call

- Exotel's two documentation pages disagree on some `start` fields (`encoding`, `bit_rate`, string or number
  `sequence_number`). The gateway only uses `stream_sid`, `call_sid`, `from` and `media.payload`.
- Phone-line speech recognition and the 1–1.5 s reply time measured in the browser.
- Media anchoring: the call audio goes to Google's model. Plivo documents an India-only rule; ask Exotel and the
  lawyer before real customers (see [vendor comparison](../planning/vendor-comparison.md)).
