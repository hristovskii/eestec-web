import 'server-only';

import type { BoardMailKind, Mail } from '@/shared/mail/mail';
import { sendMail } from '@/shared/mail/send';

import { settingsRepository } from './data';
import type { NotificationKind } from './types';

/**
 * Tells the board about something new: one e-mail to each recipient of Settings › E-mail notifications, when that kind is
 * on. The recipients are private, so the server reads them, not the visitor who sent the form. What the visitor sent is
 * already saved: if this fails, it is logged and they still get their "thank you".
 */
export async function notifyBoard(
  setting: NotificationKind,
  mail: Omit<Mail, 'to' | 'locale' | 'kind'> & { kind: BoardMailKind },
): Promise<void> {
  try {
    const { notifications } = await (await settingsRepository('service')).getRecord();
    if (!notifications[setting].enabled) return;
    for (const to of notifications[setting].recipients) sendMail({ ...mail, to, locale: 'en' });
  } catch (error) {
    console.error(`[mail] the board was not told ("${mail.kind}"):`, error);
  }
}
