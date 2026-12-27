import { describe, expect, it } from 'vitest';

import adminMessages from '@/shared/i18n/messages/admin.en.json';
import messages from '@/shared/i18n/messages/en.json';

import type { MailKind } from './mail';
import { renderMail } from './render';

const kinds = [...Object.keys(messages.mail.kinds), ...Object.keys(adminMessages.mail)] as MailKind[];
const base = {
  to: 'ana@example.org',
  name: 'Ana Test',
  values: {
    title: 'Ohrid',
    event: 'Power Up',
    reference: 'APP-1',
    position: 2,
    site: 'EESTEC',
    subject: 'Joining',
    sender: 'Ana Test',
    company: 'Voltline',
  },
};

describe('renderMail', () => {
  it.each(kinds)('%s has its texts in both languages', (kind) => {
    // A missing text or value throws.
    for (const locale of ['mk', 'en'] as const) {
      const mail = renderMail({ ...base, kind, locale, link: '/x' });
      expect(mail.subject).not.toMatch(/[{}]/);
      expect(mail.html).toContain('<h1');
      expect(mail.text).not.toMatch(/[{}]/);
    }
  });

  it('greets with the first name, in the language of the person', () => {
    expect(renderMail({ ...base, kind: 'approved', locale: 'en' }).text).toContain('Hi Ana,');
    expect(renderMail({ ...base, kind: 'approved', locale: 'mk' }).text).toContain('Здраво Ana,');
  });

  it('writes to the board in English', () => {
    expect(renderMail({ ...base, kind: 'board_idea', locale: 'mk' }).subject).toBe('A new idea: Ohrid');
  });

  it('escapes what people typed and keeps their line breaks', () => {
    const { html, subject } = renderMail({
      ...base,
      kind: 'idea_copy',
      locale: 'en',
      values: { title: '<img src=x>\nBcc: a@b.c' },
      quote: '<script>alert(1)</script>\nsecond "line"',
    });
    expect(html).not.toMatch(/<script|<img/);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;<br>second &quot;line&quot;');
    expect(subject).toBe('Your idea: <img src=x> Bcc: a@b.c');
  });

  it('turns the link into a full address, and shows no button without one', () => {
    const withLink = renderMail({
      ...base,
      kind: 'confirm',
      locale: 'en',
      link: '/auth/confirm?token=1&a=2',
    });
    expect(withLink.html).toMatch(/href="https?:\/\/[^"]+\/auth\/confirm\?token=1&amp;a=2"/);
    expect(withLink.text).toMatch(/Confirm e-mail: https?:\/\/\S+\/auth\/confirm\?token=1&a=2/);
    expect(renderMail({ ...base, kind: 'confirm', locale: 'en' }).html).not.toContain('href=');
  });
});
