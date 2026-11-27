import { can } from '@rugo/core';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { humanise } from '../../../../components/form-parts';
import { NewRequestForm } from '../../../../components/new-request-form';
import { StaffNav } from '../../../../components/staff-nav';
import { container } from '../../../../server/container';
import { requireStaffPage } from '../../../../server/session';

export default async function NewRequestPage({ searchParams }: { searchParams: Promise<{ conversation?: string }> }) {
  const { session, ctx } = await requireStaffPage();
  if (!can(ctx.actor, 'request:write')) redirect('/staff');
  const capabilities = (await container().requests.capabilities(ctx)).filter((c) => c.enabled);
  const id = z.uuid().safeParse((await searchParams).conversation);
  const found = id.success ? await container().conversations.get(ctx, id.data) : null;
  const source = found?.conversation ?? null;
  return (
    <>
      <StaffNav name={session.name} role={session.actor.role} />
      <h1 className="mb-6 text-2xl font-semibold">New request</h1>
      {capabilities.length ? (
        <NewRequestForm
          conversation={
            source && source.requestId === null
              ? {
                  id: source.id,
                  caller: source.caller ?? '',
                  draft: source.draft,
                  appCustomer: found?.appCustomer ?? null,
                }
              : null
          }
          capabilities={capabilities.map((c) => ({ key: c.key, label: `${humanise(c.category)}, ${c.city}` }))}
        />
      ) : (
        <p>No service is enabled, so requests cannot be taken.</p>
      )}
    </>
  );
}
