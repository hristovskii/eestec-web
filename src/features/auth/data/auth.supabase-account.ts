import 'server-only';

import type { DbClient } from '@/shared/data/supabase/clients';
import { unwrap } from '@/shared/data/supabase/errors';

import type { PasswordCheck, TokenPeek } from '../types';
import type { AuthRepository } from './auth.repository';
import { accountState, type LinkDeps, redeemLink, sendLink } from './auth.supabase-links';
import { createPasswordCheck } from './auth.supabase-password';

/** `checkClient`: a client that keeps nothing, for checking a password without touching the person's session. */
export type AccountDeps = LinkDeps & { checkClient: () => DbClient };

type Checked = Exclude<PasswordCheck, { status: 'ok' }> | { status: 'ok'; email: string };

/**
 * The signed-in person's password and e-mail address on a database (M21d). Everything that changes something asks for
 * the current password first; wrong ones count like at sign-in.
 */
export function createAccountMethods(
  deps: AccountDeps,
  client: DbClient,
  peekToken: (input: { token: string; kind: 'email_change'; now: Date }) => Promise<TokenPeek>,
): Pick<AuthRepository, 'verifyPassword' | 'changePassword' | 'requestEmailChange' | 'confirmEmailChange'> {
  const { attempt, record } = createPasswordCheck(deps);

  const emailOf = async (userId: string) =>
    (await deps.service().auth.admin.getUserById(userId)).data.user?.email ?? null;

  async function check(userId: string, password: string, now: Date): Promise<Checked> {
    const email = await emailOf(userId);
    if (!email) return { status: 'invalid' };
    const tried = await attempt(deps.checkClient, email, password, now);
    if (tried.kind === 'locked') return { status: 'locked', minutes: tried.minutes };
    if (tried.kind !== 'ok') return { status: 'invalid' };
    // The check opened a session of its own: it ends here, the person's stays.
    await tried.client.auth.signOut({ scope: 'local' });
    return { status: 'ok', email };
  }

  return {
    async verifyPassword({ userId, password, now }) {
      const checked = await check(userId, password, now);
      return checked.status === 'ok' ? { status: 'ok' } : checked;
    },

    async changePassword({ userId, current, next, now }) {
      const checked = await check(userId, current, now);
      if (checked.status !== 'ok') return checked;
      // As the person, not with the admin API: this ends their other sessions and keeps the one they are using.
      const changed = await client.auth.updateUser({ password: next });
      if (changed.error) throw changed.error;
      unwrap(
        await deps
          .service()
          .from('member_accounts')
          .update({ password_changed_at: now.toISOString() })
          .eq('profile_id', userId),
      );
      return { status: 'ok' };
    },

    async requestEmailChange({ userId, newEmail, password, locale, now }) {
      const checked = await check(userId, password, now);
      if (checked.status !== 'ok') return checked;
      const email = newEmail.trim().toLowerCase();
      if (email === checked.email.toLowerCase()) return { status: 'same' };
      if (await accountState(deps, email)) return { status: 'email_taken' };
      await sendLink(deps, 'email_change', { userId, email }, { locale, now });
      return { status: 'sent' };
    },

    async confirmEmailChange({ token, now }) {
      const link = await peekToken({ token, kind: 'email_change', now });
      if (link.state !== 'valid') return { status: 'expired' };
      // Someone else may have taken the address since the link was sent.
      if (await accountState(deps, link.email)) return { status: 'expired' };
      const userId = await redeemLink(deps, 'email_change', token, now);
      if (!userId) return { status: 'expired' };
      const before = await emailOf(userId);
      const changed = await deps
        .service()
        .auth.admin.updateUserById(userId, { email: link.email, email_confirm: true });
      if (changed.error) {
        if (changed.error.code === 'email_exists') return { status: 'expired' };
        throw changed.error;
      }
      // Failed tries belong to the old address.
      if (before) await record(before, true);
      return { status: 'changed', email: link.email };
    },
  };
}
