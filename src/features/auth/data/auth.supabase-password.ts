import 'server-only';

import type { DbClient } from '@/shared/data/supabase/clients';
import { unwrap } from '@/shared/data/supabase/errors';

import { LOCKOUT } from '../domain/lockout';

type Gate = { locked: boolean; until: string | null; attempts_left: number };

export type PasswordAttempt =
  | { kind: 'locked'; until: string; minutes: number }
  | { kind: 'invalid'; attemptsLeft: number }
  | { kind: 'unconfirmed' }
  | { kind: 'ok'; client: DbClient; userId: string };

/** At most the whole pause: `now` is from before the database started it, which would round up to a minute more. */
const minutesLeft = (until: string, now: Date) =>
  Math.min(LOCKOUT.minutes, Math.max(1, Math.ceil((new Date(until).getTime() - now.getTime()) / 60_000)));

/**
 * The pause after five wrong tries (`login_gate` / `login_record`, service role) around Auth's password check. Signing
 * in and "enter your password" on /profile count together, under the e-mail address.
 */
export function createPasswordCheck(deps: { service: () => DbClient }) {
  const gate = async (key: string) =>
    unwrap(await deps.service().rpc('login_gate', { p_email: key })) as unknown as Gate;
  const record = async (key: string, ok: boolean) =>
    unwrap(await deps.service().rpc('login_record', { p_email: key, p_ok: ok })) as unknown as Gate;

  /** Success leaves a session on the client that `open` hands over. */
  async function attempt(
    open: () => DbClient | Promise<DbClient>,
    email: string,
    password: string,
    now: Date,
  ): Promise<PasswordAttempt> {
    const key = email.trim().toLowerCase();
    const before = await gate(key);
    if (before.locked && before.until)
      return { kind: 'locked', until: before.until, minutes: minutesLeft(before.until, now) };

    const client = await open();
    const { data, error } = await client.auth.signInWithPassword({ email: key, password });
    if (error) {
      // Auth checks the password first: "not confirmed" means the password was right.
      if (error.code === 'email_not_confirmed') {
        await record(key, true);
        return { kind: 'unconfirmed' };
      }
      if (error.code !== 'invalid_credentials' && error.code !== 'user_banned') throw error;
      const after = await record(key, false);
      return after.locked && after.until
        ? { kind: 'locked', until: after.until, minutes: minutesLeft(after.until, now) }
        : { kind: 'invalid', attemptsLeft: after.attempts_left };
    }
    await record(key, true);
    return { kind: 'ok', client, userId: data.user.id };
  }

  return { gate, record, attempt };
}
