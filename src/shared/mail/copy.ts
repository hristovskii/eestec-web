import 'server-only';

import { deviceKey, rateLimiter } from '@/shared/data/rate-limit';

import type { Mail } from './mail';
import { sendMail } from './send';

/**
 * Sends somebody a copy of what they typed on a public form. At most 5 an hour per device (D49): the address and the text
 * are both the visitor's, so without a limit the form could be used to send anybody anything in our name.
 */
export async function sendCopy(mail: Mail): Promise<void> {
  try {
    const { allowed } = await (await rateLimiter()).hit(await deviceKey('mail-copy'), new Date());
    if (allowed) sendMail(mail);
  } catch (error) {
    // The message itself is saved: without this the visitor would be told it was not, and send it twice.
    console.error(`[mail] "${mail.kind}" was not sent:`, error);
  }
}
