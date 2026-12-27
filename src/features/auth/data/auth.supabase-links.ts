import 'server-only';

import { createHash } from 'node:crypto';

import type { DbClient } from '@/shared/data/supabase/clients';
import { unwrap } from '@/shared/data/supabase/errors';

import { linkFor } from '../domain/links';
import { INVITE_TTL_MS, newToken } from '../domain/tokens';
import type { TokenKind } from '../types';

/** An e-mail the account flows need sent. The service that sends them is M22; until then the app wiring decides. */
export type AuthMail = {
  to: string;
  kind: TokenKind | 'invite';
  subject: string;
  /** The address of the button ("/auth/confirm?token=…"). */
  link: string;
  sentAt: string;
};

export type LinkDeps = { service: () => DbClient; mail: (mail: AuthMail) => Promise<void> };

export type AccountState = {
  user_id: string;
  email: string;
  confirmed: boolean;
  registered: boolean;
  profile_status: string | null;
  has_role: boolean;
  deleting: boolean;
};

const SUBJECT: Record<AuthMail['kind'], string> = {
  confirm: 'Confirm your e-mail',
  reset: 'Choose a new password',
  email_change: 'Confirm your new e-mail address',
  invite: 'You are invited to the eestec.mk admin',
};

/** Only a hash of a link's token is stored: a copy of the table opens nothing. */
export const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');

/** Whose address this is, and what may happen with it (0027); null: nobody's. */
export const accountState = async (deps: Pick<LinkDeps, 'service'>, email: string) =>
  unwrap(await deps.service().rpc('auth_user_state', { p_email: email })) as unknown as AccountState | null;

/**
 * Makes a link for the person and sends it. A new link replaces the older unused ones of that kind. For an e-mail
 * change `who.email` is the new address: it gets the link and is kept with it. An invite is a reset link that works
 * for 7 days. `board`: the person has an admin role, so the link opens in the admin.
 */
export async function sendLink(
  deps: LinkDeps,
  mail: AuthMail['kind'],
  who: { userId: string; email: string },
  { locale, now, board = false }: { locale: 'mk' | 'en'; now: Date; board?: boolean },
) {
  const invite = mail === 'invite';
  const kind = invite ? 'reset' : mail;
  const record = newToken(kind, who, now, invite ? INVITE_TTL_MS : undefined);
  unwrap(
    await deps.service().rpc('auth_link_issue', {
      p_user: who.userId,
      p_kind: kind,
      p_hash: hashOf(record.token),
      p_expires: record.expiresAt,
      ...(kind === 'email_change' ? { p_new_email: who.email } : {}),
    }),
  );
  await deps.mail({
    to: who.email,
    kind: mail,
    subject: SUBJECT[mail],
    link: linkFor(kind, record.token, locale, board || invite),
    sentAt: now.toISOString(),
  });
}

/** Uses a link once: whose it was, or null when it is unknown, used, too old or of another kind. */
export async function redeemLink(deps: Pick<LinkDeps, 'service'>, kind: TokenKind, token: string, now: Date) {
  return unwrap(
    await deps
      .service()
      .rpc('auth_link_use', { p_hash: hashOf(token), p_kind: kind, p_now: now.toISOString() }),
  ) as string | null;
}
