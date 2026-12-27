import { afterAll, describe, expect, it } from 'vitest';

import { authBrowser } from '../../../../tests/supabase/auth-browser';
import { anonClient, createTestUser, serviceClient } from '../../../../tests/supabase/harness';
import { totpCode } from '../../../../tests/supabase/totp';

// The first authenticator, backup codes and replacing the authenticator against the real Auth service (M21b).

const NOW = new Date('2026-10-05T08:00:00.000Z');
const PASSWORD = 'a long enough password 1';

type TestUser = Awaited<ReturnType<typeof createTestUser>>;
type Browser = ReturnType<typeof authBrowser>;
const people: TestUser[] = [];
afterAll(async () => {
  for (const user of people) await user.cleanup();
});
async function person(role: 'super_admin' | 'editor' = 'super_admin') {
  const user = await createTestUser({ role, password: PASSWORD });
  people.push(user);
  return user;
}

async function signIn(who: TestUser) {
  const browser = authBrowser();
  const result = await browser.repo.signInAdmin({
    email: who.email,
    password: PASSWORD,
    remember: false,
    now: NOW,
  });
  return { ...browser, result };
}
const backup = ({ repo }: Pick<Browser, 'repo'>, code: string) =>
  repo.verifyTwoFactor({ code, kind: 'backup', now: NOW }).then((result) => result.status);
const roleIn = async ({ repo }: Pick<Browser, 'repo'>) => (await repo.getSession())?.adminRole ?? null;

/** Scan and confirm. */
async function setUp({ repo }: Pick<Browser, 'repo'>) {
  const started = await repo.startTwoFactorSetup();
  if (started.status !== 'started') throw new Error('not started');
  const done = await repo.finishTwoFactorSetup({ code: totpCode(started.secret) });
  if (done.status !== 'done') throw new Error(`not done: ${done.status}`);
  return { secret: started.secret, codes: done.backupCodes };
}

describe('AuthRepository (supabase, 2-step set-up)', () => {
  it('sets up the first authenticator: scan, code, ten backup codes, and only then the admin', async () => {
    const boss = await person();
    const browser = await signIn(boss);
    const { repo } = browser;
    expect(browser.result).toEqual({ status: 'two_factor_setup_required' });
    expect(await repo.getTwoFactorSetup()).toEqual({ mode: 'first' });
    expect(await roleIn(browser)).toBeNull();

    const abandoned = await repo.startTwoFactorSetup();
    const again = await repo.startTwoFactorSetup();
    if (abandoned.status !== 'started' || again.status !== 'started') throw new Error('not started');
    expect(again.qr).toMatch(/^data:image\/svg\+xml/);
    expect(await repo.finishTwoFactorSetup({ code: '000000' })).toEqual({ status: 'invalid' });
    expect(await repo.finishTwoFactorSetup({ code: totpCode(abandoned.secret) })).toEqual({
      status: 'invalid',
    });
    expect(await roleIn(browser)).toBeNull();
    const done = await repo.finishTwoFactorSetup({ code: totpCode(again.secret) });
    expect(done.status === 'done' && done.backupCodes).toHaveLength(10);
    expect(await roleIn(browser)).toBe('super_admin');
    expect(await repo.getTwoFactorSetup()).toEqual({ mode: 'ready' });
    // Nothing is changed any more from a session that is ready.
    expect(await repo.startTwoFactorSetup()).toEqual({ status: 'expired' });

    const next = await signIn(boss);
    expect(next.result).toEqual({ status: 'two_factor_required' });
    expect(await next.repo.getTwoFactorSetup()).toBeNull();
    expect(await next.repo.startTwoFactorSetup()).toEqual({ status: 'expired' });
  });

  it('a backup code works once, only for the session it is typed in', async () => {
    const boss = await person();
    const { codes } = await setUp(await signIn(boss));
    const one = await signIn(boss);
    const two = await signIn(boss);
    expect(await backup(one, 'aaaa-bbbb-cccc')).toBe('invalid');
    expect(await backup(one, codes[0]!.toUpperCase().replaceAll('-', ' '))).toBe('signed_in');
    expect(await roleIn(one)).toBe('super_admin');
    expect((await one.repo.listAdmins()).some((account) => account.userId === boss.id)).toBe(true);
    expect(await one.repo.getTwoFactorSetup()).toEqual({ mode: 'backup', codesLeft: 9 });

    expect(await roleIn(two)).toBeNull();
    expect(await backup(two, codes[0]!)).toBe('invalid');
    expect(await backup(two, codes[1]!)).toBe('signed_in');
    // The session keeps the role when its token is renewed.
    await one.client.auth.refreshSession();
    expect(await roleIn(one)).toBe('super_admin');
  });

  it('replaces the authenticator after a backup code; the old one and the old codes stop', async () => {
    const boss = await person();
    const old = await setUp(await signIn(boss));
    const browser = await signIn(boss);
    await backup(browser, old.codes[0]!);
    const fresh = await setUp(browser);
    expect(await roleIn(browser)).toBe('super_admin');

    const next = await signIn(boss);
    expect(next.result).toEqual({ status: 'two_factor_required' });
    const totp = (secret: string) =>
      next.repo.verifyTwoFactor({ code: totpCode(secret), kind: 'totp', now: NOW });
    expect(await totp(old.secret)).toEqual({ status: 'invalid' });
    expect(await backup(next, old.codes[1]!)).toBe('invalid');
    expect(await backup(next, fresh.codes[0]!)).toBe('signed_in');
  });

  it('an unfinished replacement asks for a backup code, never the password alone', async () => {
    const boss = await person();
    const { codes } = await setUp(await signIn(boss));
    const browser = await signIn(boss);
    await backup(browser, codes[0]!);
    expect((await browser.repo.startTwoFactorSetup()).status).toBe('started');

    const next = await signIn(boss);
    expect(next.result).toEqual({ status: 'two_factor_required', backupOnly: true });
    expect(await next.repo.getTwoFactorSetup()).toBeNull();
    expect(await next.repo.startTwoFactorSetup()).toEqual({ status: 'expired' });
    expect(await backup(next, codes[1]!)).toBe('signed_in');
    expect((await setUp(next)).codes).toHaveLength(10);
  });

  it('counts wrong backup codes: five, then a right one is refused for a while', async () => {
    const boss = await person();
    const { codes } = await setUp(await signIn(boss));
    const browser = await signIn(boss);
    for (let i = 0; i < 5; i += 1) expect(await backup(browser, 'aaaa-bbbb-cccc')).toBe('invalid');
    expect(await backup(browser, codes[0]!)).toBe('invalid');
  });

  it('is for super admins only, and removing access removes the codes', async () => {
    const editor = await signIn(await person('editor'));
    expect(await editor.repo.getTwoFactorSetup()).toBeNull();
    expect(await editor.repo.startTwoFactorSetup()).toEqual({ status: 'expired' });
    const nobody = authBrowser();
    expect(await nobody.repo.getTwoFactorSetup()).toBeNull();
    expect(await backup(nobody, 'aaaa-bbbb-cccc')).toBe('expired');

    const [boss, leaving] = [await person(), await person()];
    const bossBrowser = await signIn(boss);
    await setUp(bossBrowser);
    await setUp(await signIn(leaving));
    expect(await bossBrowser.repo.removeAdmin(leaving.id)).toBe(true);
    const state = await serviceClient().rpc('mfa_state', { p_user: leaving.id });
    expect(state.data).toMatchObject({ codes: 0 });
    const plain = await anonClient().rpc('mfa_state', { p_user: leaving.id });
    expect(plain.error).not.toBeNull();
  });
});
