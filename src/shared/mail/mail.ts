import type adminMessages from '@/shared/i18n/messages/admin.en.json';
import type messages from '@/shared/i18n/messages/en.json';
import type { Locale } from '@/shared/i18n/routing';

/** E-mails to the board are in English, like the admin; the others follow the person's language. */
export type BoardMailKind = keyof typeof adminMessages.mail;
export type MailKind = keyof typeof messages.mail.kinds | BoardMailKind;

export type Mail = {
  to: string;
  kind: MailKind;
  /** The person's language (e-mails to the board are always in English). */
  locale: Locale;
  /** Who it is for: the greeting uses the first name ("Hi {name}"). */
  name?: string;
  /** What else the texts of this kind name ("{title}"). */
  values?: Record<string, string | number>;
  /** Where the button goes: a path of the site. */
  link?: string | null;
  /** A quoted block: the board's reason, or a copy of the person's own message. */
  quote?: string | null;
  /** Who gets the answer when somebody presses Reply. */
  replyTo?: string | null;
};
