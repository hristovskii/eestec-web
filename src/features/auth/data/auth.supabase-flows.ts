import 'server-only';

import { isDataError, unwrap } from '@/shared/data/supabase/errors';
import { slugify } from '@/shared/lib/slug';

import type { TokenKind, TokenPeek } from '../types';
import type { AuthRepository } from './auth.repository';
import type { AccountDeps } from './auth.supabase-account';
import { accountState, hashOf, redeemLink, sendLink } from './auth.supabase-links';
import type { SignInDeps } from './auth.supabase-sign-in';

/** Everything the auth repository needs from the outside. */
export type FlowDeps = SignInDeps & AccountDeps;

type Peek =
  | { state: 'valid'; user_id: string; email: string; name: string; locale: 'mk' | 'en' }
  | { state: 'expired' | 'invalid' };

const EXTENSION: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

const normalized = (email: string) => email.trim().toLowerCase();

/** A profile address from a name: a slug of 3 to 30 characters (the database adds a number when it is taken). */
function usernameBase(name: string): string {
  const slug = slugify(name)
    .replace(/[^a-z0-9-]/g, '')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30)
    .replace(/-+$/, '');
  return slug.length >= 3 ? slug : `member-${slug || 'x'}`.slice(0, 30);
}

/**
 * Registration and the e-mail links on a database (M21c). The server makes the Auth account with Auth's admin API (nobody
 * signs up with the public key), the SQL functions of 0027 keep the rest in one step, and the links are our own table
 * (`auth_links`) because Auth has one lifetime for every link. Nothing here reveals whether an address has an account,
 * except the sign-up form, which is drawn that way.
 */
export function createFlowMethods(
  deps: FlowDeps,
): Pick<
  AuthRepository,
  | 'registerMember'
  | 'confirmEmail'
  | 'resendConfirmation'
  | 'requestPasswordReset'
  | 'peekToken'
  | 'resetPassword'
> {
  const localeOf = async (userId: string): Promise<'mk' | 'en'> => {
    const { data } = await deps
      .service()
      .from('member_accounts')
      .select('registration_locale')
      .eq('profile_id', userId)
      .maybeSingle();
    return data?.registration_locale === 'en' ? 'en' : 'mk';
  };

  async function peek(token: string, kind: TokenKind, now: Date): Promise<Peek> {
    return unwrap(
      await deps
        .service()
        .rpc('auth_link_peek', { p_hash: hashOf(token), p_kind: kind, p_now: now.toISOString() }),
    ) as unknown as Peek;
  }

  return {
    async registerMember(input) {
      const service = deps.service();
      const email = normalized(input.email);
      const existing = await accountState(deps, email);
      // Taken, unless the person never used the link of an earlier try ("wrong e-mail? change it"). Never with a board
      // role: a stranger could otherwise set the password of somebody who was just invited.
      if (existing && (existing.confirmed || !existing.registered || existing.has_role || existing.deleting))
        return { status: 'email_taken' };

      let userId: string;
      let created = false;
      if (existing) {
        userId = existing.user_id;
        const updated = await service.auth.admin.updateUserById(userId, { password: input.password });
        if (updated.error) throw updated.error;
      } else {
        const made = await service.auth.admin.createUser({
          email,
          password: input.password,
          email_confirm: false,
        });
        if (made.error) {
          if (made.error.code === 'email_exists') return { status: 'email_taken' };
          throw made.error;
        }
        userId = made.data.user.id;
        created = true;
      }

      let photoPath: string | null = null;
      try {
        if (input.photo) {
          const extension = EXTENSION[input.photo.mimeType];
          if (!extension) throw new Error('This photo type is not accepted');
          photoPath = `${userId}/${crypto.randomUUID()}.${extension}`;
          const stored = await service.storage
            .from('avatars')
            .upload(photoPath, input.photo.bytes, { contentType: input.photo.mimeType });
          if (stored.error) throw stored.error;
        }
        const done = unwrap(
          await service.rpc('register_member', {
            p_user: userId,
            p_name: input.name,
            p_username: usernameBase(input.name),
            p_faculty: input.faculty,
            p_year: input.year,
            p_phone: input.phone,
            p_visibility: input.visibility,
            p_locale: input.locale,
            p_now: input.now.toISOString(),
            ...(input.photo && photoPath
              ? {
                  p_photo: {
                    path: photoPath,
                    mime: input.photo.mimeType,
                    size: input.photo.bytes.byteLength,
                    name: `photo.${EXTENSION[input.photo.mimeType]}`,
                  },
                }
              : {}),
          }),
        ) as unknown as { previous_photo: string | null };
        // The photo of an earlier try is replaced: its file goes now (the queue is the record if this fails).
        if (done.previous_photo) await service.storage.from('avatars').remove([done.previous_photo]);
      } catch (error) {
        if (photoPath) await service.storage.from('avatars').remove([photoPath]);
        if (created) await service.auth.admin.deleteUser(userId);
        if (isDataError(error, 'conflict')) return { status: 'email_taken' };
        throw error;
      }
      await sendLink(deps, 'confirm', { userId, email }, { locale: input.locale, now: input.now });
      return { status: 'registered', userId };
    },

    async confirmEmail({ token, now }) {
      const service = deps.service();
      const userId = await redeemLink(deps, 'confirm', token, now);
      if (!userId) return { status: 'expired' };
      const confirmed = await service.auth.admin.updateUserById(userId, { email_confirm: true });
      if (confirmed.error) throw confirmed.error;
      // "The person is signed in": there is no password at hand, so Auth's own one-time sign-in does it.
      const email = confirmed.data.user.email;
      if (email) {
        const link = await service.auth.admin.generateLink({ type: 'magiclink', email });
        const hashed = link.data.properties?.hashed_token;
        if (hashed) {
          const session = await deps.signInClient(false);
          const opened = await session.auth.verifyOtp({ token_hash: hashed, type: 'magiclink' });
          if (!opened.error) await deps.rememberChoice(false);
        }
      }
      return { status: 'confirmed' };
    },

    async resendConfirmation({ email, now }) {
      const found = await accountState(deps, email);
      if (!found || found.confirmed || !found.registered || found.deleting) return;
      await sendLink(
        deps,
        'confirm',
        { userId: found.user_id, email: found.email },
        { locale: await localeOf(found.user_id), now },
      );
    },

    async requestPasswordReset({ email, locale, now }) {
      const found = await accountState(deps, email);
      // Unknown, unconfirmed, rejected or leaving: nothing is sent, and the answer is the same as for anyone. An invited
      // person is not confirmed yet, but may ask for a new link.
      if (!found || found.deleting) return;
      if (!found.has_role && (!found.confirmed || !found.registered || found.profile_status === 'rejected'))
        return;
      await sendLink(
        deps,
        'reset',
        { userId: found.user_id, email: found.email },
        { locale: locale ?? (await localeOf(found.user_id)), now, board: found.has_role },
      );
    },

    async peekToken({ token, kind, now }): Promise<TokenPeek> {
      const seen = await peek(token, kind, now);
      return seen.state === 'valid'
        ? { state: 'valid', email: seen.email, name: seen.name, locale: seen.locale }
        : { state: seen.state };
    },

    async resetPassword({ token, password, now }) {
      const service = deps.service();
      const seen = await peek(token, 'reset', now);
      if (seen.state !== 'valid') return { status: 'expired' };
      const userId = await redeemLink(deps, 'reset', token, now);
      if (!userId) return { status: 'expired' };
      const changed = await service.auth.admin.updateUserById(userId, {
        password,
        // The link came by e-mail, so it proves the address (an invited person has no other link).
        email_confirm: true,
      });
      if (changed.error) throw changed.error;
      unwrap(await service.rpc('password_reset_done', { p_user: userId, p_now: now.toISOString() }));

      // A member is signed in with the new password; a board account signs in at /admin/login (2-step cannot be skipped).
      const found = await accountState(deps, seen.email);
      const member =
        found &&
        !found.has_role &&
        (found.profile_status === 'pending' ||
          found.profile_status === 'active' ||
          found.profile_status === 'alumni');
      if (!member) return { status: 'ok', signedIn: false };
      const session = await deps.signInClient(false);
      const opened = await session.auth.signInWithPassword({ email: seen.email, password });
      if (opened.error) return { status: 'ok', signedIn: false };
      await deps.rememberChoice(false);
      return { status: 'ok', signedIn: true };
    },
  };
}
