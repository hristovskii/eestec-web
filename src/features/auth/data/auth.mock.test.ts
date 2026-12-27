import { beforeEach, describe, expect, it, vi } from 'vitest';

import { resetMockStore } from '@/shared/data/mock/store';

import { MOCK_PERSONA_COOKIE } from '../session-cookie';
import { createMockAuthRepository } from './auth.mock';
import { listMail } from '@/shared/mail/mailbox';
import { SAMPLE_PASSWORD, SAMPLE_TOTP_CODE } from './fixtures/personas';

// A cookie jar standing in for next/headers, and a switch for the production gate.
const jar = new Map<string, string>();
vi.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
      set: (name: string, value: string) => void jar.set(name, value),
      delete: (name: string) => void jar.delete(name),
    }),
}));
const gate = vi.hoisted(() => ({ blocked: false }));
vi.mock('../availability', () => ({ mockSignInBlocked: () => gate.blocked }));

const now = new Date('2026-10-04T16:18:00Z');

describe('mock auth repository', () => {
  beforeEach(() => {
    jar.clear();
    resetMockStore();
    gate.blocked = false;
  });

  it('signs in an editor with the sample password', async () => {
    const repo = createMockAuthRepository();
    await expect(
      repo.signInAdmin({ email: 'pr@eestec.mk', password: SAMPLE_PASSWORD, remember: false, now }),
    ).resolves.toEqual({ status: 'signed_in' });
    expect((await repo.getSession())?.adminRole).toBe('editor');
  });

  it('sets up 2-step for a super admin who has none; a used backup code is gone', async () => {
    const repo = createMockAuthRepository();
    await repo.updateAdmin('u-daniel', { role: 'super_admin' });
    const signIn = () =>
      repo.signInAdmin({ email: 'daniel.r@eestec.mk', password: SAMPLE_PASSWORD, remember: false, now });
    await expect(repo.getTwoFactorSetup()).resolves.toBeNull();
    await expect(signIn()).resolves.toEqual({ status: 'two_factor_setup_required' });
    await expect(repo.getTwoFactorSetup()).resolves.toEqual({ mode: 'first' });
    await expect(repo.getSession()).resolves.toBeNull();
    await expect(repo.startTwoFactorSetup()).resolves.toMatchObject({ status: 'started' });
    await expect(repo.finishTwoFactorSetup({ code: '000000' })).resolves.toEqual({ status: 'invalid' });
    const done = await repo.finishTwoFactorSetup({ code: SAMPLE_TOTP_CODE });
    const codes = done.status === 'done' ? done.backupCodes : [];
    expect(codes).toHaveLength(10);
    await expect(repo.getTwoFactorSetup()).resolves.toEqual({ mode: 'ready' });

    jar.clear();
    await expect(signIn()).resolves.toEqual({ status: 'two_factor_required' });
    await expect(repo.startTwoFactorSetup()).resolves.toEqual({ status: 'expired' });
    const backup = (code: string) => repo.verifyTwoFactor({ code, kind: 'backup', now });
    await expect(backup(codes[0]!)).resolves.toEqual({ status: 'signed_in' });
    await expect(repo.getTwoFactorSetup()).resolves.toEqual({ mode: 'backup', codesLeft: 9 });
    await repo.startTwoFactorSetup();

    jar.clear();
    await expect(signIn()).resolves.toEqual({ status: 'two_factor_required', backupOnly: true });
    await expect(backup(codes[0]!)).resolves.toEqual({ status: 'invalid' });
  });

  describe('on a production deployment', () => {
    beforeEach(() => {
      gate.blocked = true;
    });

    it('rejects every sign-in and sets no cookie', async () => {
      const repo = createMockAuthRepository();
      await expect(
        repo.signInAdmin({ email: 'pr@eestec.mk', password: SAMPLE_PASSWORD, remember: true, now }),
      ).resolves.toEqual({ status: 'unavailable' });
      await expect(
        repo.signInAdmin({ email: 'ana.t@eestec.mk', password: SAMPLE_PASSWORD, remember: true, now }),
      ).resolves.toEqual({ status: 'unavailable' });
      expect(jar.size).toBe(0);
    });

    it('rejects the 2-step step', async () => {
      jar.set('eestec_mock_2fa', 'super-admin:1');
      await expect(
        createMockAuthRepository().verifyTwoFactor({ code: SAMPLE_TOTP_CODE, kind: 'totp', now }),
      ).resolves.toEqual({ status: 'unavailable' });
      expect(jar.has(MOCK_PERSONA_COOKIE)).toBe(false);
    });

    it('ignores a hand-made persona cookie', async () => {
      jar.set(MOCK_PERSONA_COOKIE, 'super-admin');
      await expect(createMockAuthRepository().getSession()).resolves.toBeNull();
    });
  });
});

describe('admin accounts (mock)', () => {
  beforeEach(() => {
    jar.clear();
    resetMockStore();
    gate.blocked = false;
  });

  it('lists admins by role, including invites, and leaves members out', async () => {
    const admins = await createMockAuthRepository().listAdmins();
    expect(admins.map((admin) => admin.role)).toEqual([
      'super_admin',
      'editor',
      'editor',
      'event_manager',
      'event_manager',
    ]);
    expect(admins.find((admin) => admin.name === 'Petar Kolev')).toMatchObject({
      status: 'invited',
      twoFactor: 'not_set_up',
    });
    expect(admins.some((admin) => admin.name === 'Marija Stojanovska')).toBe(false);
  });

  it('a role change takes effect on the next request of that person', async () => {
    const repo = createMockAuthRepository();
    await repo.updateAdmin('u-stefan', { role: 'event_manager', managedEventIds: ['ev-ai-at-the-edge'] });
    jar.set(MOCK_PERSONA_COOKIE, 'editor');
    await expect(repo.getSession()).resolves.toMatchObject({
      adminRole: 'event_manager',
      managedEventIds: ['ev-ai-at-the-edge'],
    });
    // Leaving event manager clears the events.
    await repo.updateAdmin('u-stefan', { role: 'editor' });
    await expect(repo.getSession()).resolves.toMatchObject({ adminRole: 'editor', managedEventIds: [] });
  });

  it('invites new people, gives members the role on their own account, refuses existing admins', async () => {
    const repo = createMockAuthRepository();
    const invited = await repo.inviteAdmin({
      name: 'Nikola Petrov',
      email: 'nikola.p@eestec.mk',
      role: 'editor',
      managedEventIds: ['ev-ai-at-the-edge'],
      now,
    });
    expect(invited).toMatchObject({
      status: 'invited',
      account: { initials: 'NP', status: 'invited', managedEventIds: [] },
    });
    await expect(
      repo.signInAdmin({ email: 'nikola.p@eestec.mk', password: SAMPLE_PASSWORD, remember: false, now }),
    ).resolves.toMatchObject({ status: 'invalid' });

    const member = await repo.inviteAdmin({
      name: 'Marija Stojanovska',
      email: 'marija.s@students.feit.ukim.edu.mk',
      role: 'event_manager',
      managedEventIds: ['ev-leading-teams'],
      now,
    });
    expect(member).toMatchObject({ status: 'invited', account: { userId: 'u-marija', status: 'active' } });

    await expect(
      repo.inviteAdmin({ name: 'Ana', email: 'ANA.T@eestec.mk', role: 'editor', managedEventIds: [], now }),
    ).resolves.toEqual({ status: 'already_admin' });
  });

  it('an invite is a link that works for 7 days: a password, then the admin', async () => {
    const repo = createMockAuthRepository();
    const email = 'nikola.p@eestec.mk';
    const invited = await repo.inviteAdmin({
      name: 'Nikola Petrov',
      email,
      role: 'editor',
      managedEventIds: [],
      now,
    });
    const link = listMail(email)[0]!.link!;
    expect(link).toMatch(/^\/admin\/login\/set-password\?token=/);
    const token = new URL(link, 'http://x').searchParams.get('token')!;
    const after = (days: number) => new Date(now.getTime() + days * 24 * 60 * 60_000);
    expect((await repo.peekToken({ token, kind: 'reset', now: after(6.9) })).state).toBe('valid');
    expect((await repo.peekToken({ token, kind: 'reset', now: after(7.1) })).state).toBe('expired');

    const password = 'my very own words 7';
    await expect(repo.resetPassword({ token, password, now })).resolves.toEqual({
      status: 'ok',
      signedIn: false,
    });
    const signIn = (typed: string) => repo.signInAdmin({ email, password: typed, remember: false, now });
    await expect(signIn(SAMPLE_PASSWORD)).resolves.toMatchObject({ status: 'invalid' });
    await expect(signIn(password)).resolves.toEqual({ status: 'signed_in' });
    const userId = invited.status === 'invited' ? invited.account.userId : '';
    await expect(repo.getSession()).resolves.toMatchObject({ userId, adminRole: 'editor' });
  });

  it('a withdrawn invite has a link that no longer works; a member is only told where to sign in', async () => {
    const repo = createMockAuthRepository();
    await repo.resendInvite('u-petar', now);
    const link = listMail('petar.k@students.feit.ukim.edu.mk')[0]!.link!;
    await repo.removeAdmin('u-petar');
    const token = new URL(link, 'http://x').searchParams.get('token')!;
    expect((await repo.peekToken({ token, kind: 'reset', now })).state).toBe('expired');

    const email = 'marija.s@students.feit.ukim.edu.mk';
    await repo.inviteAdmin({ name: 'Marija', email, role: 'editor', managedEventIds: [], now });
    expect(listMail(email)[0]).toMatchObject({ kind: 'invite_existing', link: '/admin/login' });
  });

  it('removes access: invites disappear, members keep their account', async () => {
    const repo = createMockAuthRepository();
    await repo.removeAdmin('u-petar');
    await repo.removeAdmin('u-daniel');
    const admins = await repo.listAdmins();
    expect(admins.map((admin) => admin.userId)).not.toContain('u-petar');
    expect(admins.map((admin) => admin.userId)).not.toContain('u-daniel');
    jar.set(MOCK_PERSONA_COOKIE, 'event-manager');
    await expect(repo.getSession()).resolves.toMatchObject({ userId: 'u-daniel', adminRole: null });
  });

  it('resends invites only to invited people', async () => {
    const repo = createMockAuthRepository();
    const later = new Date('2026-10-05T09:00:00Z');
    await expect(repo.resendInvite('u-petar', later)).resolves.toMatchObject({
      invitedAt: later.toISOString(),
    });
    await expect(repo.resendInvite('u-ana', later)).resolves.toBeNull();
  });
});
