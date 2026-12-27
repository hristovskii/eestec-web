import 'server-only';

import { after } from 'next/server';

import { env } from '@/shared/config/env';

import type { Mail } from './mail';
import { keepMail } from './mailbox';
import { renderMail } from './render';

const TRIES = 4;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** One e-mail through Resend's API. The key makes a repeated request harmless: Resend sends it once. */
export async function deliver(mail: Mail): Promise<void> {
  const { subject, html, text } = renderMail(mail);
  const id = crypto.randomUUID();
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': id,
      },
      body: JSON.stringify({
        from: env.MAIL_FROM,
        to: [mail.to],
        subject,
        html,
        text,
        ...(mail.replyTo ? { reply_to: mail.replyTo } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    if (response?.ok) return;
    // Too many at once, trouble at Resend or no answer: ask again. Anything else is our mistake (key, address).
    const again = !response || response.status === 429 || response.status >= 500;
    if (!again || attempt === TRIES)
      throw new Error(response ? `Resend answered ${response.status}` : 'Resend did not answer');
    await wait(attempt * 1000);
  }
}

// One after the other: Resend takes 10 requests a second, and "Approve selected" sends up to 50 e-mails.
let queue: Promise<void> = Promise.resolve();

/**
 * Sends an e-mail once the answer to the visitor is out, so nobody waits for it and a failure never undoes what they did
 * (it is logged, without the address). On mock data, or on a developer's machine without a key, it goes to the dev
 * mailbox instead.
 * shortcut: an e-mail that still fails after four tries is lost, add an outbox table if the log ever shows any.
 */
export function sendMail(mail: Mail): void {
  if (env.DATA_SOURCE === 'mock' || (!env.VERCEL_ENV && !env.RESEND_API_KEY)) {
    const { subject, text } = renderMail(mail);
    keepMail({
      to: mail.to,
      kind: mail.kind,
      subject,
      text,
      link: mail.link ?? null,
      quote: mail.quote ?? null,
    });
    return;
  }
  if (!env.RESEND_API_KEY) {
    console.error(`[mail] "${mail.kind}" was not sent: RESEND_API_KEY and MAIL_FROM are not set`);
    return;
  }
  after(() => {
    queue = queue
      .then(() => deliver(mail))
      .catch((error: unknown) => {
        console.error(`[mail] "${mail.kind}" was not sent:`, error instanceof Error ? error.message : error);
      });
    return queue;
  });
}
