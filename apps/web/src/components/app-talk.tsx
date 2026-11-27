'use client';

import { LiveVoiceTest } from './live-voice-test';

interface Ticket {
  url: string;
  ticket: string;
}
declare global {
  interface Window {
    ReactNativeWebView?: { postMessage(message: string): void };
    __rugoTicket?: (reply: Ticket | { error: string }) => void;
  }
}

/** Asks the Rugo app (around this page) for a fresh one-minute call ticket for the signed-in customer. */
function appTicket(): Promise<Ticket> {
  return new Promise((resolve, reject) => {
    const bridge = window.ReactNativeWebView;
    if (!bridge) return reject(new Error('Open this page from the Rugo app.'));
    const timer = setTimeout(() => reject(new Error('The app did not respond. Try again.')), 10_000);
    window.__rugoTicket = (reply) => {
      clearTimeout(timer);
      if ('error' in reply) reject(new Error(reply.error));
      else resolve(reply);
    };
    bridge.postMessage('ticket');
  });
}

export function AppTalk() {
  return (
    <LiveVoiceTest
      getTicket={appTicket}
      intro="Talk to Rugo as on a phone call. It answers when you pause, and you can interrupt it. Your request goes straight to your account."
    />
  );
}
