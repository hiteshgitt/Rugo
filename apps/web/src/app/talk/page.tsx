import type { Metadata } from 'next';
import { AppTalk } from '../../components/app-talk';
import { container } from '../../server/container';

export const metadata: Metadata = { title: 'Talk to Rugo', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

/** Opened inside the Rugo app. The app supplies the call ticket; this page holds no session of its own. */
export default async function TalkPage({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  // The app's language, for the call screen's own words.
  const { lang } = await searchParams;
  const available = container().voiceGateway !== null;
  return (
    <main>
      <h1 className="sr-only">Talk to Rugo</h1>
      {available ? (
        <AppTalk lang={lang === 'hi' || lang === 'mr' ? lang : 'en'} />
      ) : (
        <p className="p-6">Talking to Rugo in the app is not available yet. Please call Rugo instead.</p>
      )}
    </main>
  );
}
