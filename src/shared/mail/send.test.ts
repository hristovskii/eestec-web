import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Mail } from './mail';
import { deliver, sendMail } from './send';
import { listMail } from './mailbox';

const mail: Mail = {
  to: 'ana@example.org',
  kind: 'confirm',
  locale: 'en',
  link: '/auth/confirm?token=abc',
  replyTo: 'board@example.org',
};
const answer = (status: number) => new Response('{}', { status });

describe('deliver', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const run = async (...answers: (Response | Error)[]) => {
    const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
    for (const item of answers)
      if (item instanceof Error) fetch.mockRejectedValueOnce(item);
      else fetch.mockResolvedValueOnce(item);
    vi.stubGlobal('fetch', fetch);
    const done = deliver(mail).then(
      () => 'sent',
      (error: Error) => error.message,
    );
    await vi.runAllTimersAsync();
    return { result: await done, calls: fetch.mock.calls };
  };

  it('sends one e-mail with the address to reply to', async () => {
    const { result, calls } = await run(answer(200));
    expect(result).toBe('sent');
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0]![1].body as string)).toMatchObject({
      to: ['ana@example.org'],
      subject: 'Confirm your e-mail',
      reply_to: 'board@example.org',
    });
  });

  it('asks again with the same key when Resend is busy or silent', async () => {
    const { result, calls } = await run(answer(429), new Error('network'), answer(500), answer(200));
    expect(result).toBe('sent');
    const keys = calls.map(([, init]) => (init.headers as Record<string, string>)['Idempotency-Key']);
    expect(keys).toHaveLength(4);
    expect(new Set(keys).size).toBe(1);
  });

  it('gives up on a refusal at once, and after four tries', async () => {
    const refused = await run(answer(403));
    expect(refused).toMatchObject({ result: 'Resend answered 403' });
    expect(refused.calls).toHaveLength(1);
    expect(await run(answer(500), answer(500), answer(500), answer(500))).toMatchObject({
      result: 'Resend answered 500',
    });
  });
});

describe('sendMail', () => {
  it('keeps the e-mail in the dev mailbox on mock data', () => {
    sendMail(mail);
    expect(listMail('ANA@example.org')[0]).toMatchObject({ kind: 'confirm', link: mail.link, quote: null });
  });
});
