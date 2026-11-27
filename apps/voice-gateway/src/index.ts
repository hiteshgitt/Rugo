import { openGeminiLive } from '@rugo/adapters';
import { createLogger, parseGatewayEnv, verifyVoiceTicket } from '@rugo/config';
import { createLiveConversations } from '@rugo/core';
import { createDatabase, createUnitOfWork } from '@rugo/db';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { Call } from './call';
import { createScriptAudio } from './script-audio';

/**
 * Voice gateway: holds live calls between a caller (today the staff browser test, later a phone line) and the model.
 * Browsers send 16 kHz PCM and receive 24 kHz PCM plus JSON events.
 */
const env = parseGatewayEnv(process.env);
const log = createLogger('voice-gateway', env.LOG_LEVEL);
const { db, pool } = createDatabase(env.DATABASE_URL, (err) => log.error({ err }, 'database pool error'), 4);
const live = createLiveConversations(createUnitOfWork(db));
const scriptAudio = createScriptAudio(env.GEMINI_API_KEY, env.SCRIPT_AUDIO_DIR, (m) => log.warn(m));
/** The browser test has no real caller; this made-up number is what consent records. */
const TEST_CALLER = '+919000000001';
const origin = new URL(env.APP_URL).origin;
let active = 0;

const server = createServer((req, res) => {
  res
    .writeHead(req.url === '/health' ? 200 : 404, { 'content-type': 'text/plain' })
    .end(req.url === '/health' ? 'ok' : '');
});
const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url ?? '/', 'http://gateway');
  const staffId = verifyVoiceTicket(env.VOICE_GATEWAY_SECRET, url.searchParams.get('ticket') ?? '');
  if (url.pathname !== '/live' || req.headers.origin !== origin || !staffId) {
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    if (active >= env.VOICE_MAX_CALLS) {
      ws.send(JSON.stringify({ type: 'busy' }));
      ws.close(1013, 'busy');
      return;
    }
    active += 1;
    const requestId = randomUUID();
    const call = new Call({
      live,
      ctx: { actor: { type: 'system', id: `voice-gateway:${staffId}` }, requestId },
      provider: 'voice-test-live',
      sessionRef: `${staffId}.${requestId}`,
      caller: TEST_CALLER,
      open: (mode, handlers) => openGeminiLive({ apiKey: env.GEMINI_API_KEY, mode, handlers }),
      scriptAudio,
      client: {
        audio: (pcm) => ws.readyState === ws.OPEN && ws.send(pcm, { binary: true }),
        event: (e) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(e)),
        close: () => ws.close(1000),
      },
      log: (message, detail) => log.warn({ requestId, ...detail }, message),
    });
    log.info({ requestId }, 'call started');
    ws.on('message', (data, binary) => {
      if (binary) call.audio(Buffer.from(data as Buffer));
      else if (String(data) === '{"type":"hangup"}') call.hangUp();
    });
    ws.on('close', () => {
      active -= 1;
      call.hangUp();
      log.info({ requestId }, 'call closed');
    });
    call.start();
  });
});

server.listen(env.PORT, () => log.info({ port: env.PORT }, 'voice gateway listening'));
for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.once(signal, () => {
    wss.clients.forEach((c) => c.close(1001));
    server.close();
    void pool.end();
  });
