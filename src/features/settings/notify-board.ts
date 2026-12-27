import 'server-only';

import type { BoardMailKind, Mail } from '@/shared/mail/mail';
import { sendMail } from '@/shared/mail/send';

import { settingsRepository } from './data';
import type { NotificationKind } from './types';

/**
 * Tells the board about something new: one e-mail to each recipient of Settings › E-mail notifications, when that kind is
 * on. `first` is told in any case (the address of a contact subject). The recipients are private, so the server reads them, not the visitor who sent the form. What the visitor sent is
 * already saved: if this fails, it is logged and they still get their "thank you".
 */
export async function notifyBoard(
  setting: NotificationKind,
  mail: Omit<Mail, 'to' | 'locale' | 'kind'> & { kind: BoardMailKind },
  first?: string,
): Promise<void> {
  try {
    const { notifications } = await (await settingsRepository('service')).getRecord();
    const { enabled, recipients } = notifications[setting];
    const all = [first ?? '', ...(enabled ? recipients : [])].map((address) => address.trim().toLowerCase());
    for (const to of new Set(all.filter(Boolean))) sendMail({ ...mail, to, locale: 'en' });
  } catch (error) {
    console.error(`[mail] the board was not told ("${mail.kind}"):`, error);
  }
}
