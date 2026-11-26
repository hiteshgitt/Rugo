import { json, staffRoute } from '../../../../../../../server/api';
import { assertOwnSession, sendEvent } from '../../../../../../../server/voice-test';

export const dynamic = 'force-dynamic';

export const POST = (request: Request, { params }: { params: Promise<{ ref: string }> }): Promise<Response> =>
  staffRoute(request, async ({ ctx }) => {
    const { ref } = await params;
    assertOwnSession(ctx, ref);
    await sendEvent(ctx, { type: 'ended', sessionRef: ref });
    return json({ ended: true });
  });
