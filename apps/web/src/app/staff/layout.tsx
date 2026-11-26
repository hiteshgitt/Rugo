import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { title: 'Staff', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default function StaffLayout({ children }: { children: ReactNode }) {
  return <main className="mx-auto max-w-md px-6 py-16">{children}</main>;
}
