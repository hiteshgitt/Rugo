import { StaffNav } from '../../../components/staff-nav';
import { LiveVoiceTest } from '../../../components/live-voice-test';
import { VoiceTest } from '../../../components/voice-test';
import { container } from '../../../server/container';
import { requireStaffPage } from '../../../server/session';

export default async function VoiceTestPage() {
  const { session } = await requireStaffPage();
  const { voiceTest, voiceGateway } = container();
  return (
    <>
      <StaffNav name={session.name} role={session.actor.role} />
      <h1 className="mb-2 text-2xl font-semibold">Voice test</h1>
      <p className="mb-2">
        Try the phone intake by speaking in Marathi, Hindi or English. It uses the same conversation rules as a real
        call, with Gemini for speech and replies. No phone line is involved.
      </p>
      <p className="mb-6 rounded border border-ink/30 p-3">
        <strong>Test speech only.</strong> This uses Google&apos;s free tier, which may keep what is sent. Do not say
        real names, numbers or addresses.
      </p>
      {voiceGateway ? (
        <LiveVoiceTest />
      ) : voiceTest ? (
        <VoiceTest />
      ) : (
        <p>The voice test is switched off on this server.</p>
      )}
    </>
  );
}
