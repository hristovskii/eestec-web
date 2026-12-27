import 'server-only';

import { cookies } from 'next/headers';

import { mockTable } from '@/shared/data/mock/store';

import { mockSignInBlocked } from '../availability';
import { MOCK_PERSONA_COOKIE } from '../session-cookie';

import { type AttemptLog, emptyLog, lockState, recordFailure } from '../domain/lockout';
import { initials } from '@/shared/lib/initials';

import type { AdminAccount, AdminRole, Session } from '../types';
import type { AuthRepository } from './auth.repository';
import { type AccountRecord, accountsFixture } from './fixtures/accounts';
import { newBackupCodes, normalizeBackupCode } from '../domain/backup-codes';
import { SAMPLE_BACKUP_CODE, SAMPLE_TOTP_CODE } from './fixtures/personas';
import { createMemberMethods } from './auth.members.mock';

const MOCK_TWO_FACTOR_COOKIE = 'eestec_mock_2fa';

/** Not a real QR code: the sample authenticator always says SAMPLE_TOTP_CODE. */
const SAMPLE_QR = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="white"/><rect x="5" y="5" width="90" height="90" fill="none" stroke="black" stroke-width="4"/><text x="50" y="55" font-size="14" text-anchor="middle">Sample QR</text></svg>',
)}`;

const toSession = ({
  personaId: _id,
  twoFactor: _twoFactor,
  backupCodes: _backupCodes,
  status: _status,
  lastActiveAt: _lastActiveAt,
  invitedAt: _invitedAt,
  ...session
}: AccountRecord): Session => session;

const toAdmin = (account: AccountRecord & { adminRole: AdminRole }): AdminAccount => ({
  userId: account.userId,
  name: account.name,
  email: account.email,
  initials: account.initials,
  role: account.adminRole,
  managedEventIds: account.managedEventIds,
  twoFactor: account.twoFactor,
  status: account.status,
  lastActiveAt: account.lastActiveAt,
  invitedAt: account.invitedAt,
});

const ROLE_ORDER: Record<AdminRole, number> = { super_admin: 0, editor: 1, event_manager: 2 };
const isAdmin = (account: AccountRecord): account is AccountRecord & { adminRole: AdminRole } =>
  account.adminRole !== null;

/**
 * Mock auth: a cookie names one of the sample personas (no cookie = visitor). Admin sign-in checks
 * the sample password, applies the real lockout rule in memory, and asks super admins for 2-step.
 * On a production deployment it is switched off completely (no sessions, no sign-ins).
 */
export function createMockAuthRepository(): AuthRepository {
  const table = mockTable<{ accounts: AccountRecord[] }>('accounts', () => ({ accounts: accountsFixture }));
  const byId = (userId: string) => table.accounts.find((account) => account.userId === userId);
  const attempts = mockTable<{ byEmail: Record<string, AttemptLog> }>('loginAttempts', () => ({
    byEmail: {},
  }));

  const setSession = async (personaId: string, remember: boolean) => {
    (await cookies()).set(MOCK_PERSONA_COOKIE, personaId, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      // "Keep me signed in on this device for 14 days"; otherwise a browser-session cookie.
      ...(remember ? { maxAge: 14 * 24 * 60 * 60 } : {}),
    });
  };

  /**
   * A super admin between the password and the admin. code: the 2-step code is asked. setup: nothing is set up yet.
   * backup: a backup code opened the session, the authenticator may be replaced.
   */
  type Pending = { personaId: string; remember: boolean; step: 'code' | 'setup' | 'backup' };
  const setPending = async ({ personaId, remember, step }: Pending) => {
    (await cookies()).set(MOCK_TWO_FACTOR_COOKIE, `${personaId}:${remember ? '1' : '0'}:${step}`, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/admin',
      maxAge: 10 * 60,
    });
  };
  const readPending = async () => {
    const [personaId, remember, step = 'code'] =
      (await cookies()).get(MOCK_TWO_FACTOR_COOKIE)?.value.split(':') ?? [];
    const account = table.accounts.find((item) => item.personaId && item.personaId === personaId);
    if (!personaId || !account || mockSignInBlocked()) return null;
    return { personaId, account, remember: remember === '1', step: step as Pending['step'] };
  };

  const member = createMemberMethods({ accounts: table.accounts, attempts, setSession });

  return {
    ...member.methods,

    async getSession() {
      if (mockSignInBlocked()) return null;
      const personaId = (await cookies()).get(MOCK_PERSONA_COOKIE)?.value;
      const account = table.accounts.find(
        (candidate) => candidate.personaId && candidate.personaId === personaId,
      );
      return account ? toSession(account) : null;
    },

    async signOut() {
      const jar = await cookies();
      jar.delete(MOCK_PERSONA_COOKIE);
      jar.delete(MOCK_TWO_FACTOR_COOKIE);
    },

    async signInAdmin({ email, password, remember, now }) {
      if (mockSignInBlocked()) return { status: 'unavailable' };
      const key = email.trim().toLowerCase();
      const log = attempts.byEmail[key] ?? emptyLog();
      const state = lockState(log, now);
      if (state.locked) return { status: 'locked', until: state.until!.toISOString() };

      // Invited people have no password yet; they can't sign in until they accept.
      const persona = table.accounts.find(
        (account) => account.email.toLowerCase() === key && account.personaId && account.status === 'active',
      );
      if (!persona?.personaId || !member.passwordMatches(persona, password)) {
        const next = recordFailure(log, now);
        attempts.byEmail[key] = next;
        const after = lockState(next, now);
        return after.locked
          ? { status: 'locked', until: after.until!.toISOString() }
          : { status: 'invalid', attemptsLeft: after.attemptsLeft };
      }

      delete attempts.byEmail[key];
      if (!persona.adminRole) return { status: 'not_staff' };
      if (persona.adminRole === 'super_admin') {
        const app = persona.twoFactor === 'on';
        const codes = !!persona.backupCodes?.length;
        const step = app || codes ? 'code' : 'setup';
        await setPending({ personaId: persona.personaId, remember, step });
        if (step === 'setup') return { status: 'two_factor_setup_required' };
        return app ? { status: 'two_factor_required' } : { status: 'two_factor_required', backupOnly: true };
      }
      persona.lastActiveAt = now.toISOString();
      await setSession(persona.personaId, remember);
      return { status: 'signed_in' };
    },

    async verifyTwoFactor({ code, kind, now }) {
      if (mockSignInBlocked()) return { status: 'unavailable' };
      const pending = await readPending();
      if (pending?.step !== 'code') return { status: 'expired' };
      const { account, personaId, remember } = pending;
      if (kind === 'totp') {
        if (account.twoFactor !== 'on' || code.replace(/\s/g, '') !== SAMPLE_TOTP_CODE)
          return { status: 'invalid' };
        (await cookies()).delete(MOCK_TWO_FACTOR_COOKIE);
      } else {
        const same = (item: string) => normalizeBackupCode(item) === normalizeBackupCode(code);
        const used = account.backupCodes?.find(same);
        if (!used) return { status: 'invalid' };
        // Each code works once; the sample one stays, because everybody tries the sample persona with it.
        if (used !== SAMPLE_BACKUP_CODE)
          account.backupCodes = account.backupCodes?.filter((item) => item !== used);
        await setPending({ personaId, remember, step: 'backup' });
      }
      account.lastActiveAt = now.toISOString();
      await setSession(personaId, remember);
      return { status: 'signed_in' };
    },

    async getTwoFactorSetup() {
      const pending = await readPending();
      if (pending?.step === 'setup') return { mode: 'first' };
      if (pending?.step === 'backup')
        return { mode: 'backup', codesLeft: pending.account.backupCodes?.length ?? 0 };
      return (await this.getSession())?.adminRole === 'super_admin' ? { mode: 'ready' } : null;
    },

    async startTwoFactorSetup() {
      const pending = await readPending();
      if (!pending || pending.step === 'code') return { status: 'expired' };
      if (pending.step === 'backup') pending.account.twoFactor = 'not_set_up';
      return { status: 'started', qr: SAMPLE_QR, secret: 'SAMPLEKEYSAMPLEKEY' };
    },

    async finishTwoFactorSetup({ code }) {
      const pending = await readPending();
      if (!pending || pending.step === 'code') return { status: 'expired' };
      if (code.replace(/\s/g, '') !== SAMPLE_TOTP_CODE) return { status: 'invalid' };
      const backupCodes = newBackupCodes();
      pending.account.twoFactor = 'on';
      pending.account.backupCodes = backupCodes;
      (await cookies()).delete(MOCK_TWO_FACTOR_COOKIE);
      await setSession(pending.personaId, pending.remember);
      return { status: 'done', backupCodes };
    },

    listAdmins() {
      return Promise.resolve(
        table.accounts
          .filter(isAdmin)
          .sort((a, b) => ROLE_ORDER[a.adminRole] - ROLE_ORDER[b.adminRole] || a.name.localeCompare(b.name))
          .map(toAdmin),
      );
    },

    inviteAdmin({ name, email, role, managedEventIds, now }) {
      const key = email.trim().toLowerCase();
      const events = role === 'event_manager' ? managedEventIds : [];
      const existing = table.accounts.find((account) => account.email.toLowerCase() === key);
      if (existing?.adminRole) return Promise.resolve({ status: 'already_admin' });
      if (existing) {
        // A member gets the role on their own account (no second account).
        existing.adminRole = role;
        existing.managedEventIds = events;
        member.sendInvite(existing, now);
        return Promise.resolve({
          status: 'invited',
          account: toAdmin(existing as AccountRecord & { adminRole: AdminRole }),
        });
      }
      const account: AccountRecord & { adminRole: AdminRole } = {
        personaId: null,
        userId: `u-${crypto.randomUUID()}`,
        name: name.trim(),
        initials: initials(name),
        username: '',
        email: email.trim(),
        headline: '',
        memberStatus: null,
        adminRole: role,
        managedEventIds: events,
        twoFactor: 'not_set_up',
        status: 'invited',
        lastActiveAt: null,
        invitedAt: now.toISOString(),
      };
      table.accounts.push(account);
      member.sendInvite(account, now);
      return Promise.resolve({ status: 'invited', account: toAdmin(account) });
    },

    updateAdmin(userId, { role, managedEventIds }) {
      const account = byId(userId);
      if (!account?.adminRole) return Promise.resolve(null);
      if (role) account.adminRole = role;
      if (account.adminRole !== 'event_manager') account.managedEventIds = [];
      else if (managedEventIds) account.managedEventIds = managedEventIds;
      return Promise.resolve(toAdmin(account as AccountRecord & { adminRole: AdminRole }));
    },

    removeAdmin(userId) {
      const index = table.accounts.findIndex((account) => account.userId === userId);
      const account = table.accounts[index];
      if (!account?.adminRole) return Promise.resolve(false);
      // An invite without a member account disappears; a member keeps their member account.
      if (account.status === 'invited' && account.memberStatus === null) table.accounts.splice(index, 1);
      else {
        account.adminRole = null;
        account.managedEventIds = [];
        account.twoFactor = 'not_set_up';
        account.backupCodes = undefined;
      }
      return Promise.resolve(true);
    },

    resendInvite(userId, now) {
      const account = byId(userId);
      if (!account?.adminRole || account.status !== 'invited') return Promise.resolve(null);
      account.invitedAt = now.toISOString();
      member.sendInvite(account, now);
      return Promise.resolve(toAdmin(account as AccountRecord & { adminRole: AdminRole }));
    },
  };
}
