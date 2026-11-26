/**
 * Speech-to-text and text-to-speech through the Gemini API, for the staff voice test only. Free-tier inputs may be
 * used by Google to improve its products, so only made-up test speech may be sent.
 */
export interface GeminiSpeechOptions {
  apiKey: string;
  transcribeModel?: string;
  speakModel?: string;
  voice?: string;
  fetch?: typeof fetch;
}

export interface Speech {
  /** WAV in, text out. Returns '' when nothing was said. */
  transcribe(wav: Uint8Array, signal: AbortSignal): Promise<string>;
  speak(text: string, signal: AbortSignal): Promise<{ mimeType: string; base64: string }>;
}

const TRANSCRIBE_PROMPT =
  'Transcribe this phone call audio exactly as spoken, in the script of the language spoken (Devanagari for Marathi ' +
  'and Hindi, Latin for English; keep code-mixed words as said). Write numbers as digits only if spoken as a number. ' +
  'Output only the transcript. If there is no speech, output nothing.';

type Parts = {
  candidates?: { content?: { parts?: { text?: string; inlineData?: { mimeType: string; data: string } }[] } }[];
};

export function createGeminiSpeech({
  apiKey,
  transcribeModel = 'gemini-3.5-flash-lite',
  speakModel = 'gemini-3.8-flash-lite-tts',
  voice = 'Kore',
  fetch: fetchFn = fetch,
}: GeminiSpeechOptions): Speech {
  if (!apiKey) throw new Error('GEMINI_API_KEY is required');
  const call = async (model: string, body: unknown, signal: AbortSignal): Promise<Parts> => {
    const response = await fetchFn(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        signal,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) throw new Error(`Gemini returned ${response.status}`);
    return (await response.json()) as Parts;
  };
  return {
    async transcribe(wav, signal) {
      const out = await call(
        transcribeModel,
        {
          contents: [
            {
              parts: [
                { inlineData: { mimeType: 'audio/wav', data: Buffer.from(wav).toString('base64') } },
                { text: TRANSCRIBE_PROMPT },
              ],
            },
          ],
          generationConfig: { temperature: 0, maxOutputTokens: 300, thinkingConfig: { thinkingLevel: 'minimal' } },
        },
        signal,
      );
      return (out.candidates?.[0]?.content?.parts ?? [])
        .map((p) => p.text ?? '')
        .join('')
        .trim();
    },
    async speak(text, signal) {
      const out = await call(
        speakModel,
        {
          contents: [{ parts: [{ text }] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
          },
        },
        signal,
      );
      const audio = out.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData;
      if (!audio) throw new Error('Gemini returned no audio');
      return { mimeType: audio.mimeType, base64: audio.data };
    },
  };
}
