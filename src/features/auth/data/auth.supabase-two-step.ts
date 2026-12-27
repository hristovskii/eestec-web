import 'server-only';

import type { DbClient } from '@/shared/data/supabase/clients';
import { unwrap } from '@/shared/data/supabase/errors';

import { newBackupCodes, normalizeBackupCode } from '../domain/backup-codes';
import type { AuthRepository } from './auth.repository';
import { hashOf } from './auth.supabase-links';
import { createPasswordCheck } from './auth.supabase-password';

type Deps = { service: () => DbClient };
type CodesState = { codes: number; left: number; opened_here: boolean };

/** Two-step codes are counted like passwords, under a key no e-mail address can have. */
export const twoFactorKey = (userId: string) => `2fa:${userId}`;

/** Who is signed in and in which session, from the token Auth checked; null: nobody. */
async function whoseSession(client: DbClient) {
  const claims = (await client.auth.getClaims()).data?.claims;
  return claims ? { userId: claims.sub, sessionId: claims.session_id, aal: claims.aal } : null;
}

/** How many backup codes a person has, and whether one of them opened this session (0029). */
export const codesState = async (deps: Deps, userId: string, sessionId?: string) =>
  unwrap(
    await deps.service().rpc('mfa_state', { p_user: userId, ...(sessionId ? { p_session: sessionId } : {}) }),
  ) as unknown as CodesState;

const isSuperAdmin = async (deps: Deps, userId: string) =>
  unwrap(await deps.service().from('admin_roles').select('role').eq('user_id', userId).maybeSingle())
    ?.role === 'super_admin';

/** Uses a backup code for the session it is typed in. false: wrong, used before, or nobody is signed in. */
export async function openWithBackupCode(deps: Deps, client: DbClient, code: string, now: Date) {
  const here = await whoseSession(client);
  if (!here) return false;
  return unwrap(
    await deps.service().rpc('mfa_code_use', {
      p_user: here.userId,
      p_hash: hashOf(`${here.userId}:${normalizeBackupCode(code)}`),
      p_session: here.sessionId,
      p_now: now.toISOString(),
    }),
  );
}

/**
 * Setting up the 2-step login of a super admin on a database (M21b). Auth keeps the authenticator, we keep the backup
 * codes (hashes only). The set-up is open to a super admin who has neither yet, and to a session that a backup code
 * opened; the password alone never replaces an authenticator.
 */
export function createTwoStepMethods(
  deps: Deps,
  client: DbClient,
): Pick<AuthRepository, 'getTwoFactorSetup' | 'startTwoFactorSetup' | 'finishTwoFactorSetup'> {
  const { gate, record } = createPasswordCheck(deps);

  async function current() {
    const here = await whoseSession(client);
    if (!here || !(await isSuperAdmin(deps, here.userId))) return null;
    const { userId } = here;
    if (here.aal === 'aal2') return { userId, setup: { mode: 'ready' as const } };
    const [codes, factors] = await Promise.all([
      codesState(deps, userId, here.sessionId),
      client.auth.mfa.listFactors(),
    ]);
    if (factors.error) throw factors.error;
    if (codes.opened_here) return { userId, setup: { mode: 'backup' as const, codesLeft: codes.left } };
    // They have to pass the 2-step login first.
    if (codes.codes > 0 || factors.data.totp.length > 0) return null;
    return { userId, setup: { mode: 'first' as const } };
  }

  return {
    getTwoFactorSetup: async () => (await current())?.setup ?? null,

    async startTwoFactorSetup() {
      const here = await current();
      if (!here || here.setup.mode === 'ready') return { status: 'expired' };
      // Unfinished tries go, and so does the old authenticator: Auth lets only a session of that authenticator add
      // another one next to it. Until the new one is confirmed the person signs in with their backup codes.
      const { mfa } = deps.service().auth.admin;
      const factors = await mfa.listFactors({ userId: here.userId });
      if (factors.error) throw factors.error;
      for (const { id } of factors.data.factors) {
        const removed = await mfa.deleteFactor({ id, userId: here.userId });
        if (removed.error) throw removed.error;
      }
      const enrolled = await client.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'Authenticator app',
        issuer: 'eestec.mk admin',
      });
      if (enrolled.error) throw enrolled.error;
      const { qr_code: qr, secret } = enrolled.data.totp;
      return { status: 'started', qr, secret };
    },

    async finishTwoFactorSetup({ code }) {
      const here = await current();
      if (!here || here.setup.mode === 'ready') return { status: 'expired' };
      const key = twoFactorKey(here.userId);
      if ((await gate(key)).locked) return { status: 'invalid' };
      const factors = await client.auth.mfa.listFactors();
      const factor = factors.data?.all.find(
        (item) => item.factor_type === 'totp' && item.status === 'unverified',
      );
      if (!factor) return { status: 'expired' };

      const checked = await client.auth.mfa.challengeAndVerify({
        factorId: factor.id,
        code: code.replace(/\s/g, ''),
      });
      if (checked.error) {
        await record(key, false);
        return { status: 'invalid' };
      }
      await record(key, true);
      // After the authenticator, not before: codes nobody has seen would lock the person out.
      const backupCodes = newBackupCodes();
      unwrap(
        await deps.service().rpc('mfa_codes_replace', {
          p_user: here.userId,
          p_hashes: backupCodes.map((plain) => hashOf(`${here.userId}:${normalizeBackupCode(plain)}`)),
        }),
      );
      return { status: 'done', backupCodes };
    },
  };
}
