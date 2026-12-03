import Link from 'next/link';
import { SignOutButton } from './sign-out-button';

export function StaffNav({ name, role }: { name: string; role: string }) {
  return (
    <header className="mb-8 flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-ink/20 pb-4">
      <nav aria-label="Staff" className="flex flex-wrap gap-x-4 gap-y-2">
        <Link className="underline" href="/staff">
          Requests
        </Link>
        <Link className="underline" href="/staff/conversations">
          Conversations
        </Link>
        <Link className="underline" href="/staff/shop-questions">
          Shop questions
        </Link>
        <Link className="underline" href="/staff/prices">
          Price book
        </Link>
        <Link className="underline" href="/staff/businesses">
          Providers
        </Link>
        <Link className="underline" href="/staff/operations">
          Operations
        </Link>
        <Link className="underline" href="/staff/voice-test">
          Voice test
        </Link>
      </nav>
      <span className="ml-auto">
        {name} ({role})
      </span>
      <SignOutButton />
    </header>
  );
}
