import 'server-only';

import type { DbClient } from '@/shared/data/supabase/clients';
import { unwrap } from '@/shared/data/supabase/errors';
import { isUuid } from '@/shared/data/supabase/ids';

import type { AdminAccount } from '../types';
import type { AuthRepository } from './auth.repository';
import { accountState, type LinkDeps, sendLink } from './auth.supabase-links';

/**
 * Inviting to the admin and removing access on a database (M21d). The role is given and taken by the super admin's own
 * session (the SQL functions of 0028 check it again); Auth accounts and links need the service role. `admins` refuses
 * anyone but a super admin with 2-step, so it runs first.
 */
export function createInviteMethods(
  deps: LinkDeps,
  client: DbClient,
  admins: () => Promise<AdminAccount[]>,
): Pick<AuthRepository, 'inviteAdmin' | 'resendInvite' | 'removeAdmin'> {
  const find = async (userId: string) =>
    (await admins()).find((account) => account.userId === userId) ?? null;

  return {
    async inviteAdmin({ name, email: typed, role, managedEventIds, now }) {
      await admins();
      const auth = deps.service().auth.admin;
      const email = typed.trim().toLowerCase();
      const existing = await accountState(deps, email);
      if (existing?.has_role) return { status: 'already_admin' };

      let userId: string;
      if (!existing) {
        const made = await auth.createUser({ email, email_confirm: false });
        if (made.error) throw made.error;
        userId = made.data.user.id;
      } else {
        userId = existing.user_id;
        if (!existing.confirmed) {
          // Whoever signed up with this address never proved it is theirs: their password must not open the admin.
          const password = `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll('-', '');
          const replaced = await auth.updateUserById(userId, { password });
          if (replaced.error) throw replaced.error;
        }
      }

      try {
        const added = unwrap(
          await client.rpc('admin_add_role', {
            p_user: userId,
            p_role: role,
            p_name: name,
            p_events: managedEventIds.filter(isUuid),
            p_now: now.toISOString(),
          }),
        );
        if (!added) return { status: 'already_admin' };
      } catch (error) {
        if (!existing) await auth.deleteUser(userId);
        throw error;
      }

      if (existing?.confirmed)
        // They have a password: the e-mail only says where to sign in.
        await deps.mail({
          to: email,
          kind: 'invite',
          subject: 'You can now use the eestec.mk admin',
          link: '/admin/login',
          sentAt: now.toISOString(),
        });
      else await sendLink(deps, 'invite', { userId, email }, { locale: 'en', now });

      const account = await find(userId);
      if (!account) throw new Error('The invited account is not in the list');
      return { status: 'invited', account };
    },

    async resendInvite(userId, now) {
      if (!isUuid(userId)) return null;
      const marked = unwrap(
        await client.rpc('admin_mark_invited', { p_user: userId, p_now: now.toISOString() }),
      );
      const account = marked ? await find(userId) : null;
      if (account) await sendLink(deps, 'invite', account, { locale: 'en', now });
      return account;
    },

    async removeAdmin(userId) {
      if (!isUuid(userId)) return false;
      const account = await find(userId);
      if (!account || !unwrap(await client.rpc('admin_remove_role', { p_user: userId }))) return false;

      const service = deps.service();
      const profile = unwrap(await service.from('profiles').select('id').eq('id', userId));
      if (account.status === 'invited' && profile.length === 0) {
        // Nobody ever used this account: withdrawing the invite removes it.
        const gone = await service.auth.admin.deleteUser(userId);
        if (gone.error) throw gone.error;
        return true;
      }
      // Their authenticators were for the admin. Invited again, they set 2-step up again.
      const factors = await service.auth.admin.mfa.listFactors({ userId });
      if (factors.error) throw factors.error;
      for (const { id } of factors.data.factors) {
        const removed = await service.auth.admin.mfa.deleteFactor({ id, userId });
        if (removed.error) throw removed.error;
      }
      return true;
    },
  };
}
