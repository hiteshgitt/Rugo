import { container } from '../../../../server/container';

const handle = (request: Request) => container().auth.handler(request);

export const GET = handle;
export const POST = handle;
