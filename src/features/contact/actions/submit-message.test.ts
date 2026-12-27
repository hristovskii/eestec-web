import { beforeEach, describe, expect, it, vi } from 'vitest';

import { listMail } from '@/shared/mail/mailbox';

import { contactRepository, messagesRepository } from '../data';
import { submitMessage } from './submit-message';

// The visitor's address and browser, for the hourly limit on copies.
const visitor = vi.hoisted(() => ({ ip: '' }));
vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(new Headers({ 'x-real-ip': visitor.ip })),
}));
beforeEach(() => void (visitor.ip = crypto.randomUUID()));

// The server side of the contact form against the mock data (real rules: spam guard, the board's
// subject list, routing). Each test uses an e-mail address of its own.

const unique = () => crypto.randomUUID().slice(0, 8);

async function formData(patch: Record<string, string | null> = {}) {
  const { subjects } = await (await contactRepository()).get();
  const values: Record<string, string | null> = {
    locale: 'en',
    name: 'Marija Stojanovska',
    email: `test.${unique()}@example.org`,
    subject: subjects[1]!.id,
    message: 'How do I join?',
    consent: 'on',
    form_started_at: String(Date.now() - 10_000),
    website: '',
    ...patch,
  };
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) if (value !== null) data.set(key, value);
  return data;
}

describe('submitMessage', () => {
  it('stores the message with the subject, the address it was routed to and a reference', async () => {
    const data = await formData();
    const result = await submitMessage(data);
    expect(result).toMatchObject({
      ok: true,
      data: { firstName: 'Marija', email: data.get('email'), subject: 'Membership', team: 'membership team' },
    });
    if (!result.ok) return;
    expect(result.data.reference).toMatch(/^MSG-\d{4}-\d{4}$/);
    const stored = (await (await messagesRepository()).list()).find(
      (message) => message.email === data.get('email'),
    );
    expect(stored).toMatchObject({
      name: 'Marija Stojanovska',
      subject: 'Membership',
      routedTo: 'members@eestec.mk',
      message: 'How do I join?',
      status: 'new',
      readAt: null,
      locale: 'en',
    });
  });

  it('tells the address of the subject and the recipients of Settings, and sends the person a copy', async () => {
    const data = await formData({ message: 'Two lines\nof text' });
    const result = await submitMessage(data);
    if (!result.ok) throw new Error('not sent');
    const { reference } = result.data;
    const told = listMail().filter((mail) => mail.kind === 'board_message' && mail.text.includes(reference));
    // The subject's own address first, whoever else gets every message after it.
    expect(told.map((mail) => mail.to).sort()).toEqual(['hello@eestec.mk', 'members@eestec.mk']);
    expect(told[0]).toMatchObject({
      subject: 'New message from Marija Stojanovska: Membership',
      quote: 'Two lines\nof text',
    });
    const [copy] = listMail(data.get('email') as string);
    expect(copy).toMatchObject({ kind: 'contact_copy', quote: 'Two lines\nof text' });
    expect(copy!.text).toContain('Hi Marija,');
    expect(copy!.text).toContain(reference);
  });

  it('sends at most 5 copies an hour from one device, and still takes the messages', async () => {
    const email = `many.${unique()}@example.org`;
    for (let count = 0; count < 6; count += 1)
      expect((await submitMessage(await formData({ email }))).ok).toBe(true);
    expect(listMail(email)).toHaveLength(5);
  });

  it('checks the answers again on the server', async () => {
    const result = await submitMessage(
      await formData({ email: 'nope', consent: null, subject: 'subject-unknown', message: '   ' }),
    );
    expect(result).toMatchObject({ ok: false, error: 'validation' });
    if (!result.ok && result.error === 'validation')
      expect(Object.keys(result.fieldErrors).sort()).toEqual(['consent', 'email', 'message', 'subject']);
  });

  it('refuses a filled honeypot and a form sent too quickly', async () => {
    expect(await submitMessage(await formData({ website: 'http://spam.example' }))).toMatchObject({
      ok: false,
      error: 'conflict',
      message: 'spam',
    });
    expect(await submitMessage(await formData({ form_started_at: String(Date.now()) }))).toMatchObject({
      ok: false,
      error: 'conflict',
      message: 'tooFast',
    });
  });

  it('does not know an unknown language', async () => {
    expect(await submitMessage(await formData({ locale: 'de' }))).toMatchObject({
      ok: false,
      error: 'not_found',
    });
  });
});
