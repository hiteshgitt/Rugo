# Staff voice test (Gemini, free tier)

A staff-only page, `/staff/voice-test`, to try the phone intake by speaking in a browser. No phone line is involved.

- **Flow per turn:** the browser records, converts to WAV (8 kHz "phone quality" by default, or 16 kHz), and sends
  it. The server transcribes it with Gemini, passes the text to the normal conversation service (consent, danger,
  secret and handoff rules all apply), gets the reply from the Gemini intake agent, and speaks it with Gemini TTS.
- **Access:** signed-in staff with two-step login and write permission (not reviewers). Each test call belongs to
  the person who started it. The microphone is allowed on this page only.
- **Switch:** `VOICE_TEST_ENABLED=true` and `GEMINI_API_KEY` in the app's environment. Off by default.
- **Data:** the free tier lets Google keep and use what is sent. **Test speech only: no real names, numbers or
  addresses.** Conversations appear under Conversations with provider `voice-test` and follow the normal 30-day
  deletion.
- **Speed:** about 10 seconds a turn on the free tier (transcribe, reply and voice in sequence). A paid, streaming
  setup is needed to judge real call speed.

Models (defaults in `packages/adapters`): `gemini-3.5-flash-lite` for transcription and replies,
`gemini-3.8-flash-lite-tts` for the voice.
