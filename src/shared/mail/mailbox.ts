import 'server-only';

import { mockTable } from '@/shared/data/mock/store';

import type { MailKind } from './mail';

// The dev mailbox (mock data, or a developer's machine without an e-mail key): nothing is sent. Every
// e-mail is kept with its link, so a person (devtools panel) or a test (`/api/dev-mailbox`) can open it.

export type KeptMail = {
  id: string;
  to: string;
  kind: MailKind;
  subject: string;
  /** Where the e-mail's button goes ("/auth/confirm?token=…"); null when it has none. */
  link: string | null;
  /** The quoted block: the board's reason, or a copy of the person's own message. */
  quote: string | null;
  text: string;
  sentAt: string;
};

const table = () => mockTable<{ mail: KeptMail[] }>('mailbox', () => ({ mail: [] }));

export function keepMail(mail: Omit<KeptMail, 'id' | 'sentAt'>): void {
  table().mail.unshift({ id: crypto.randomUUID(), sentAt: new Date().toISOString(), ...mail });
}

/** Newest first; `to` narrows it to one address. */
export function listMail(to?: string): KeptMail[] {
  const key = to?.trim().toLowerCase();
  return table().mail.filter((mail) => !key || mail.to.toLowerCase() === key);
}
