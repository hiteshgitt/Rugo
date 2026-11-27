import type { Metadata } from 'next';
import { AppTalk } from '../../components/app-talk';
import { container } from '../../server/container';

export const metadata: Metadata = { title: 'Talk to Rugo', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

/** Opened inside the Rugo app. The app supplies the call ticket; this page holds no session of its own. */
export default function TalkPage() {
  const available = container().voiceGateway !== null;
  return (
    <main className="mx-auto max-w-xl px-5 py-6">
      <h1 className="mb-3 text-2xl font-semibold">Talk to Rugo</h1>
      {available ? <AppTalk /> : <p>Talking to Rugo in the app is not available yet. Please call Rugo instead.</p>}
    </main>
  );
}
