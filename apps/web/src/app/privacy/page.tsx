import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Privacy notice — Rugo' };

/** Items the founder and the lawyer still have to fill in (docs/legal/privacy-notice.md, [[...]]). */
function Tbd({ children }: { children: string }) {
  return <span className="rounded bg-amber-100 px-1 text-amber-900">[to be added: {children}]</span>;
}

/**
 * Public copy of docs/legal/privacy-notice.md (draft). Keep the two in step: the document is what the lawyer
 * reviews; this page is the address given to Meta and the Play Store.
 */
export default function PrivacyPage() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-12 leading-relaxed">
      <p className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-amber-900">
        <strong>Draft.</strong> This notice is under legal review and is not yet in force. Rugo is in a closed pilot and
        is not taking public requests.
      </p>

      <h1 className="text-4xl font-semibold">Privacy notice</h1>
      <p>
        <Tbd>legal name</Tbd> (&ldquo;Rugo&rdquo;), <Tbd>address</Tbd>. Privacy contact: <Tbd>name, phone, email</Tbd>.
      </p>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-semibold">What we keep and why</h2>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b">
                <th className="py-2 pr-4">What</th>
                <th className="py-2 pr-4">Why</th>
                <th className="py-2">Your choice</th>
              </tr>
            </thead>
            <tbody className="align-top">
              {[
                [
                  'Your name (optional), mobile number, language, city, PIN code',
                  'To handle your request and reach you',
                  'Needed, except your name',
                ],
                ['What you need, your locality, preferred time', 'To find a suitable provider', 'Needed'],
                ['What you approved and when', 'To prove what you agreed to', 'Needed'],
                ['Messages we sent: type and time', 'To update you', 'Only if you agree'],
                [
                  'What you say to our assistant, and your number',
                  'To prepare your request',
                  'Only if you agree (in the app, when you create your account). You can speak to a person instead',
                ],
                ['Complaints and feedback', 'To put things right', 'Your choice'],
                [
                  "In the app: your area, city and PIN code from your phone's location, when you talk to Rugo",
                  'To confirm where the visit is',
                  'Only if you allow location. Your exact position stays on your phone',
                ],
              ].map(([what, why, choice]) => (
                <tr key={what} className="border-b">
                  <td className="py-2 pr-4">{what}</td>
                  <td className="py-2 pr-4">{why}</td>
                  <td className="py-2">{choice}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          <strong>Signing in to the app.</strong> We check that the mobile number is yours. You choose how:
        </p>
        <ul className="list-disc pl-6">
          <li>
            <strong>WhatsApp:</strong> you send Rugo&rsquo;s WhatsApp number a message with a one-time code. WhatsApp
            (Meta) carries the message, and we receive your number and the code.
          </li>
          <li>
            <strong>Telegram:</strong> you share your number with Rugo&rsquo;s Telegram bot. Telegram passes on your
            Telegram account&rsquo;s number and user id.
          </li>
        </ul>
        <p>We use these only to confirm the number and sign you in.</p>
        <p>
          We do not record calls. We do not ask for bank details.{' '}
          <strong>We never ask for an OTP, UPI PIN, card PIN or password.</strong>
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-semibold">Who we share it with</h2>
        <ul className="list-disc pl-6">
          <li>
            <strong>Providers:</strong> what you need and your area, only if you agree that we may contact them. Your
            name and number are shared only with separate agreement.
          </li>
          <li>
            <strong>Companies that run our systems:</strong> <Tbd>hosting, telephony, messaging</Tbd>. They act on our
            instructions.
          </li>
          <li>
            <strong>WhatsApp (Meta) or Telegram</strong>, when you choose one of them to sign in to the app (see above).
          </li>
          <li>
            <strong>Authorities</strong>, where the law requires it.
          </li>
        </ul>
        <p>We do not sell your data.</p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-semibold">How long</h2>
        <ul className="list-disc pl-6">
          <li>Assistant transcript, draft and number: 30 days after the conversation ends.</li>
          <li>
            Your profile and requests: <Tbd>period</Tbd> or until you ask us to delete them.
          </li>
          <li>
            Records of consent, approval and bookings, without your name or number: <Tbd>period</Tbd>.
          </li>
          <li>Opt-out list: while needed to respect your opt-out.</li>
          <li>
            Backups: <Tbd>period</Tbd>.
          </li>
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-semibold">Your choices</h2>
        <p>
          In the app, under My details, you can see, download or delete your data. Or call <Tbd>number</Tbd> during{' '}
          <Tbd>hours</Tbd> to:
        </p>
        <ul className="list-disc pl-6">
          <li>
            withdraw any agreement. We stop that use from then on. We may still call a provider to cancel your booking.
          </li>
          <li>
            get a copy, correct it or delete it. We will check who you are first. Open requests must be closed before
            deletion.
          </li>
          <li>stop messages. You can also reply STOP.</li>
          <li>
            complain to <Tbd>grievance contact</Tbd>. We reply within <Tbd>period</Tbd>. If you are not satisfied you
            may go to <Tbd>authority</Tbd>.
          </li>
        </ul>
        <p>You must be 18 or older.</p>
      </section>
    </main>
  );
}
