import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { authBrowser, tokenOf } from '../../../../tests/supabase/auth-browser';
import { createTestUser, serviceClient, type TestClient } from '../../../../tests/supabase/harness';
import type { InviteResult } from '../types';
import { createSupabaseAuthRepository } from './auth.supabase';
import type { AuthMail } from './auth.supabase-links';

// Inviting to the admin and removing access against the real Auth service (M21d).

const NOW = new Date('2026-10-05T08:00:00.000Z');
const PASSWORD = 'a long enough password 1';
const STRANGER = 'the password of a stranger';
const DAY = 24 * 60;
const minutes = (count: number) => new Date(NOW.getTime() + count * 60_000);
const newAddress = () => `invited-${crypto.randomUUID().slice(0, 8)}@example.invalid`;

type TestUser = Awaited<ReturnType<typeof createTestUser>>;
const people: TestUser[] = [];
const accounts: string[] = [];
let boss: TestUser;
beforeAll(async () => {
  boss = await track(createTestUser({ role: 'super_admin' }));
});
afterAll(async () => {
  for (const id of accounts) await serviceClient().auth.admin.deleteUser(id);
  for (const user of people) await user.cleanup();
});
async function track(user: Promise<TestUser>) {
  people.push(await user);
  return user;
}

/** The invite screen of `who`, with the e-mails it made. */
function screenOf(client: TestClient) {
  const mails: AuthMail[] = [];
  const unused = () => {
    throw new Error('not used');
  };
  const repo = createSupabaseAuthRepository(client, 'session', {
    service: serviceClient,
    signInClient: unused,
    checkClient: unused,
    rememberChoice: unused,
    mail: (mail) => {
      mails.push(mail);
      return Promise.resolve();
    },
  });
  const invite = async (email: string, role: 'editor' | 'super_admin' | 'event_manager' = 'editor') => {
    const result = await repo.inviteAdmin({ name: 'New Person', email, role, managedEventIds: [], now: NOW });
    if (result.status === 'invited') accounts.push(result.account.userId);
    return result;
  };
  return { repo, mails, invite };
}
const asBoss = () => screenOf(boss.client('aal2'));
const idOf = (result: InviteResult) => (result.status === 'invited' ? result.account.userId : '');
const signIn = (email: string, password = PASSWORD) =>
  authBrowser()
    .repo.signInAdmin({ email, password, remember: false, now: NOW })
    .then((result) => result.status);

describe('AuthRepository (supabase, invites)', () => {
  it('invites a new person: one link, 7 days, then a password and the admin', async () => {
    const { repo, mails, invite } = asBoss();
    const email = newAddress();
    const result = await invite(` ${email.toUpperCase()} `);
    expect(result).toMatchObject({
      status: 'invited',
      account: { name: 'New Person', email, role: 'editor', status: 'invited', lastActiveAt: null },
    });
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({ to: email, kind: 'invite' });
    expect(mails[0]!.link).toMatch(/^\/admin\/login\/set-password\?token=[0-9a-f]{64}$/);

    const token = tokenOf(mails[0]);
    const peek = (now: Date) => authBrowser().repo.peekToken({ token, kind: 'reset', now });
    expect(await peek(minutes(7 * DAY - 1))).toMatchObject({ state: 'valid', email, name: 'New Person' });
    expect((await peek(minutes(7 * DAY + 1))).state).toBe('expired');

    expect(await signIn(email)).toBe('invalid');
    expect(await authBrowser().repo.resetPassword({ token, password: PASSWORD, now: minutes(DAY) })).toEqual({
      status: 'ok',
      signedIn: false,
    });
    expect(await signIn(email)).toBe('signed_in');
    expect((await peek(NOW)).state).toBe('expired');
    const listed = (await repo.listAdmins()).find((account) => account.email === email);
    expect(listed?.status).toBe('active');
    // Someone who signed in has no invite to send again.
    expect(await repo.resendInvite(idOf(result), NOW)).toBeNull();
    expect(await invite(email)).toEqual({ status: 'already_admin' });
  });

  it('sends an invite again with a new link; the first one stops', async () => {
    const { repo, mails, invite } = asBoss();
    const id = idOf(await invite(newAddress()));
    const again = await repo.resendInvite(id, minutes(DAY));
    expect(again).toMatchObject({ status: 'invited', invitedAt: minutes(DAY).toISOString() });
    const state = async (index: number) =>
      (await repo.peekToken({ token: tokenOf(mails[index]), kind: 'reset', now: minutes(DAY) })).state;
    expect(await state(0)).toBe('invalid');
    expect(await state(1)).toBe('valid');
    expect(await repo.resendInvite(crypto.randomUUID(), NOW)).toBeNull();
    expect(await repo.resendInvite('u-petar', NOW)).toBeNull();
  });

  it('an invited person whose link is too old may ask for a new one', async () => {
    const { invite } = asBoss();
    const email = newAddress();
    await invite(email);
    const them = authBrowser();
    await them.repo.requestPasswordReset({ email, now: minutes(8 * DAY) });
    expect(them.mails[0]).toMatchObject({ to: email, kind: 'reset' });
    expect(them.mails[0]!.link).toMatch(/^\/admin\/login\/set-password\?token=/);
  });

  it('gives a member the role on their own account, and only says where to sign in', async () => {
    const { mails, invite } = asBoss();
    const member = await track(createTestUser({ member: 'active', name: 'Mila Member', password: PASSWORD }));
    const browser = authBrowser();
    await browser.repo.signInMember({ email: member.email, password: PASSWORD, remember: false, now: NOW });
    const result = await invite(member.email, 'event_manager');
    accounts.pop(); // cleaned up as a person
    expect(result).toMatchObject({
      status: 'invited',
      account: { userId: member.id, name: 'Mila Member', status: 'active', role: 'event_manager' },
    });
    expect(mails).toEqual([expect.objectContaining({ to: member.email, link: '/admin/login' })]);
    expect(await signIn(member.email)).toBe('signed_in');
  });

  it('never lets a stranger who signed up with the address into the admin', async () => {
    const { mails, invite } = asBoss();
    const email = newAddress();
    const stranger = authBrowser();
    const form = {
      name: 'Some Stranger',
      email,
      password: STRANGER,
      faculty: 'FEEIT',
      year: '2' as const,
      phone: '',
      visibility: 'members' as const,
      photo: null,
      locale: 'en' as const,
      now: NOW,
    };
    expect((await stranger.repo.registerMember(form)).status).toBe('registered');
    await invite(email);
    // Signing up again would set a password: refused now.
    expect((await stranger.repo.registerMember(form)).status).toBe('email_taken');
    // The owner of the address uses the sign-up link they also got: the stranger's password still opens nothing.
    await authBrowser().repo.confirmEmail({ token: tokenOf(stranger.mails[0]), now: NOW });
    expect(await signIn(email, STRANGER)).toBe('invalid');
    await authBrowser().repo.resetPassword({ token: tokenOf(mails[0]), password: PASSWORD, now: NOW });
    expect(await signIn(email)).toBe('signed_in');
  });

  it('withdraws an invite: the account and its link are gone; a member keeps theirs', async () => {
    const { repo, mails, invite } = asBoss();
    const id = idOf(await invite(newAddress()));
    expect(await repo.removeAdmin(id)).toBe(true);
    expect((await serviceClient().auth.admin.getUserById(id)).data.user).toBeNull();
    expect((await repo.peekToken({ token: tokenOf(mails[0]), kind: 'reset', now: NOW })).state).toBe(
      'invalid',
    );
    expect(await repo.removeAdmin(id)).toBe(false);

    const member = await track(createTestUser({ member: 'active', role: 'super_admin', password: PASSWORD }));
    const own = authBrowser().client;
    await own.auth.signInWithPassword({ email: member.email, password: PASSWORD });
    const enrolled = await own.auth.mfa.enroll({ factorType: 'totp' });
    expect(enrolled.error).toBeNull();
    expect(await repo.removeAdmin(member.id)).toBe(true);
    const left = await serviceClient().auth.admin.getUserById(member.id);
    expect(left.data.user?.email).toBe(member.email);
    const factors = await serviceClient().auth.admin.mfa.listFactors({ userId: member.id });
    expect(factors.data?.factors).toEqual([]);
  });

  it('is for super admins with 2-step only, and leaves nothing behind when refused', async () => {
    const editor = await track(createTestUser({ role: 'editor' }));
    for (const client of [boss.client('aal1'), editor.client('aal2')]) {
      const { repo, mails, invite } = screenOf(client);
      const email = newAddress();
      await expect(invite(email)).rejects.toThrow();
      await expect(repo.removeAdmin(boss.id)).rejects.toThrow();
      await expect(repo.resendInvite(boss.id, NOW)).rejects.toThrow();
      const { data } = await serviceClient().rpc('auth_user_state', { p_email: email });
      expect(data).toBeNull();
      expect(mails).toEqual([]);
    }
  });
});
