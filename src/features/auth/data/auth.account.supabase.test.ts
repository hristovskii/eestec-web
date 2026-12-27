import { afterAll, describe, expect, it } from 'vitest';

import { authBrowser, tokenOf } from '../../../../tests/supabase/auth-browser';
import { createTestUser, serviceClient } from '../../../../tests/supabase/harness';

// The signed-in person's password and e-mail address against the real Auth service (M21d).

const NOW = new Date('2026-10-05T08:00:00.000Z');
const PASSWORD = 'a long enough password 1';
const NEW_PASSWORD = 'another long password 2';
const minutes = (count: number) => new Date(NOW.getTime() + count * 60_000);
const newAddress = () => `moved-${crypto.randomUUID().slice(0, 8)}@example.invalid`;

const people: Awaited<ReturnType<typeof createTestUser>>[] = [];
const keys: string[] = [];
afterAll(async () => {
  await serviceClient().from('login_lockouts').delete().in('email_key', keys);
  for (const user of people) await user.cleanup();
});

/** A member with a private row, signed in on a browser of their own. */
async function signedIn() {
  const user = await createTestUser({ member: 'active', password: PASSWORD });
  people.push(user);
  const { error } = await serviceClient().from('member_accounts').insert({
    profile_id: user.id,
    faculty: 'FEEIT',
    year_of_study: '2',
    phone: '',
    data_consent_at: NOW.toISOString(),
  });
  if (error) throw error;
  const browser = authBrowser();
  expect(await signIn(browser, user.email)).toBe('signed_in');
  return { user, ...browser };
}

const signIn = async (browser: ReturnType<typeof authBrowser>, email: string, password = PASSWORD) =>
  (await browser.repo.signInMember({ email, password, remember: false, now: NOW })).status;

const alive = async (browser: Pick<ReturnType<typeof authBrowser>, 'client'>) =>
  !(await browser.client.auth.refreshSession()).error;

describe('AuthRepository (supabase, the current password)', () => {
  it('checks it without ending or replacing the person’s session', async () => {
    const { user, repo, client } = await signedIn();
    const before = (await client.auth.getSession()).data.session?.access_token;
    expect(await repo.verifyPassword({ userId: user.id, password: PASSWORD, now: NOW })).toEqual({
      status: 'ok',
    });
    expect((await client.auth.getSession()).data.session?.access_token).toBe(before);
    expect(await alive({ client })).toBe(true);
    // The check's own session is gone again: only the person's is left.
    const again = await repo.verifyPassword({ userId: user.id, password: 'not this one', now: NOW });
    expect(again).toEqual({ status: 'invalid' });
  });

  it('pauses after five wrong tries, together with the sign-in', async () => {
    const { user, repo } = await signedIn();
    const wrong = () => repo.verifyPassword({ userId: user.id, password: 'not this one', now: new Date() });
    for (let n = 0; n < 4; n += 1) expect((await wrong()).status).toBe('invalid');
    expect(await wrong()).toEqual({ status: 'locked', minutes: 15 });
    expect((await repo.verifyPassword({ userId: user.id, password: PASSWORD, now: new Date() })).status).toBe(
      'locked',
    );
    expect(await signIn(authBrowser(), user.email)).toBe('locked');
  });

  it('knows nobody by an unknown id', async () => {
    const { repo } = authBrowser();
    expect(await repo.verifyPassword({ userId: crypto.randomUUID(), password: PASSWORD, now: NOW })).toEqual({
      status: 'invalid',
    });
  });
});

describe('AuthRepository (supabase, changing the password)', () => {
  it('changes it, dates it, keeps this session and ends the others', async () => {
    const { user, repo, client } = await signedIn();
    const other = authBrowser();
    await signIn(other, user.email);

    expect(
      await repo.changePassword({ userId: user.id, current: PASSWORD, next: NEW_PASSWORD, now: NOW }),
    ).toEqual({ status: 'ok' });
    expect((await repo.getAccountDetails(user.id))?.passwordChangedAt).toBe(NOW.toISOString());
    expect(await alive({ client })).toBe(true);
    expect(await other.repo.getSession()).toBeNull();
    expect(await alive(other)).toBe(false);
    expect(await signIn(authBrowser(), user.email)).toBe('invalid');
    expect(await signIn(authBrowser(), user.email, NEW_PASSWORD)).toBe('signed_in');
  });

  it('changes nothing when the current one is wrong', async () => {
    const { user, repo } = await signedIn();
    expect(
      await repo.changePassword({ userId: user.id, current: 'not this one', next: NEW_PASSWORD, now: NOW }),
    ).toEqual({ status: 'invalid' });
    expect(await signIn(authBrowser(), user.email)).toBe('signed_in');
  });
});

describe('AuthRepository (supabase, changing the e-mail address)', () => {
  const ask = (from: Awaited<ReturnType<typeof signedIn>>, newEmail: string, password = PASSWORD) =>
    from.repo.requestEmailChange({ userId: from.user.id, newEmail, password, locale: 'en', now: NOW });

  it('sends the link to the new address and changes it only when the link is used, once', async () => {
    const me = await signedIn();
    const email = newAddress();
    keys.push(email);
    expect(await ask(me, ` ${email.toUpperCase()} `)).toEqual({ status: 'sent' });
    expect(me.mails).toHaveLength(1);
    expect(me.mails[0]).toMatchObject({ to: email, kind: 'email_change' });
    expect(me.mails[0]!.link).toMatch(/^\/auth\/confirm\?token=[0-9a-f]{64}&type=email&lang=en$/);
    // Until then the old address keeps working.
    expect(await signIn(authBrowser(), me.user.email)).toBe('signed_in');

    // The link is opened in any browser; tries counted on the old address are forgotten.
    await signIn(authBrowser(), me.user.email, 'not this one');
    const token = tokenOf(me.mails[0]);
    const elsewhere = authBrowser().repo;
    expect(await elsewhere.confirmEmailChange({ token, now: minutes(23 * 60) })).toEqual({
      status: 'changed',
      email,
    });
    const { data } = await serviceClient()
      .from('login_lockouts')
      .select('email_key')
      .eq('email_key', me.user.email);
    expect(data).toEqual([]);
    expect(await signIn(authBrowser(), email)).toBe('signed_in');
    expect(await signIn(authBrowser(), me.user.email)).toBe('invalid');
    expect(await alive(me)).toBe(true);
    expect((await me.repo.getSession())?.email).toBe(email);
    expect(await elsewhere.confirmEmailChange({ token, now: NOW })).toEqual({ status: 'expired' });
  });

  it('asks for the password, and refuses the same address and one with an account', async () => {
    const me = await signedIn();
    const someone = await createTestUser({});
    people.push(someone);
    expect(await ask(me, newAddress(), 'not this one')).toEqual({ status: 'invalid' });
    expect(await ask(me, me.user.email.toUpperCase())).toEqual({ status: 'same' });
    expect(await ask(me, someone.email)).toEqual({ status: 'email_taken' });
    expect(me.mails).toEqual([]);
  });

  it('expires after 24 hours, when asked again, and when the address was taken meanwhile', async () => {
    const me = await signedIn();
    await ask(me, newAddress());
    const late = tokenOf(me.mails[0]);
    expect(await me.repo.confirmEmailChange({ token: late, now: minutes(24 * 60 + 1) })).toEqual({
      status: 'expired',
    });

    const wanted = newAddress();
    await ask(me, wanted);
    expect(await me.repo.confirmEmailChange({ token: late, now: NOW })).toEqual({ status: 'expired' });
    const taken = await serviceClient().auth.admin.createUser({ email: wanted, email_confirm: true });
    try {
      expect(await me.repo.confirmEmailChange({ token: tokenOf(me.mails[1]), now: NOW })).toEqual({
        status: 'expired',
      });
      expect((await me.repo.getSession())?.email).toBe(me.user.email);
    } finally {
      await serviceClient().auth.admin.deleteUser(taken.data.user!.id);
    }
  });

  it('a sign-up or reset link can not change an address', async () => {
    const me = await signedIn();
    await me.repo.requestPasswordReset({ email: me.user.email, locale: 'en', now: NOW });
    expect(await me.repo.confirmEmailChange({ token: tokenOf(me.mails[0]), now: NOW })).toEqual({
      status: 'expired',
    });
  });
});
