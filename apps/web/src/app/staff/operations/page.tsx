import { can } from '@rugo/core';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { humanise } from '../../../components/form-parts';
import { ControlForm } from '../../../components/operations-forms';
import { ReadinessCheck } from '../../../components/readiness-check';
import { StaffNav } from '../../../components/staff-nav';
import { container } from '../../../server/container';
import { requireStaffPage } from '../../../server/session';

export default async function OperationsPage() {
  const { session, ctx } = await requireStaffPage();
  if (!can(ctx.actor, 'ops:read')) redirect('/staff');
  const { alerts } = await container().insights.health(ctx);
  const controls = await container().controls.list(ctx);
  const readiness = await container().readiness.items(ctx);
  const missing = readiness.filter((i) => !i.ok).length;
  const admin = can(ctx.actor, 'control:manage');
  return (
    <>
      <StaffNav name={session.name} role={session.actor.role} />
      <h1 className="mb-4 text-2xl font-semibold">Operations</h1>
      <p className="mb-6 flex gap-4">
        {can(ctx.actor, 'metrics:read') && (
          <Link className="underline" href="/staff/metrics">
            Metrics
          </Link>
        )}
        {can(ctx.actor, 'privacy:manage') && (
          <Link className="underline" href="/staff/privacy">
            Privacy requests
          </Link>
        )}
      </p>
      <h2 className="mb-2 text-xl font-semibold">Pilot readiness</h2>
      <p className="mb-2">
        {missing === 0
          ? 'Everything is in place for real customers.'
          : `${missing} of ${readiness.length} still to do before real customers.`}
      </p>
      <ul className="mb-8">
        {readiness.map((i) => (
          <li className="mb-2" key={i.key}>
            <span aria-hidden="true">{i.ok ? '✅' : '⬜'}</span> <span className="font-medium">{i.label}</span>
            {i.manual ? <span className="badge ml-2">checked by a person</span> : null}
            <span className="block text-sm text-[#4A5160]">{i.detail}</span>
            {i.manual && admin ? <ReadinessCheck check={i.key} done={i.ok} /> : null}
          </li>
        ))}
      </ul>
      <h2 className="mb-2 text-xl font-semibold">Needs attention</h2>
      {alerts.length === 0 && <p>Nothing needs attention.</p>}
      <ul className="mb-8">
        {alerts.map((a) => (
          <li className={a.severity === 'urgent' ? 'mb-1 text-danger' : 'mb-1'} key={a.key}>
            {a.severity === 'urgent' ? 'Urgent: ' : ''}
            {a.text}
          </li>
        ))}
      </ul>
      <h2 className="mb-2 text-xl font-semibold">Switches</h2>
      {controls.map((c) => (
        <section aria-label={humanise(c.key)} className="panel" key={c.key}>
          <strong>{humanise(c.key)}</strong> <span className="badge">{c.enabled ? 'On' : 'Off'}</span>
          {c.dailyLimit !== null && <span> {c.dailyLimit} new requests a day</span>}
          {can(ctx.actor, 'control:manage') && <ControlForm control={c} />}
        </section>
      ))}
    </>
  );
}
