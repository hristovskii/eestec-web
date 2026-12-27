import 'server-only';

import { cache } from 'react';

import { authRepository } from './data';
import { personas } from './data/fixtures/personas';
import { notifyBoard } from '@/features/settings/server';
import { now } from '@/shared/lib/now';
import { localizedPath } from '@/shared/seo/alternates';
import type { RegistrationStatus, TokenKind } from './types';

/** The current session, once per request. Reads cookies: call it inside <Suspense> (dynamic). */
export const getSession = cache(async () => (await authRepository()).getSession());

/** The persona of the current mock session (devtools). Reads cookies: dynamic. */
export async function getMockPersonaId(): Promise<string | null> {
  const session = await getSession();
  return personas.find((p) => p.userId === session?.userId)?.personaId ?? null;
}

/** Sample personas for the devtools switcher (mock data only). */
export function listMockPersonas() {
  return personas.map(({ personaId, label, name, adminRole, memberStatus }) => ({
    personaId,
    label,
    name,
    adminRole,
    memberStatus,
  }));
}

/** What a link in an e-mail points at, without using it (the reset page shows whose password it is). Dynamic. */
export async function peekToken(token: string, kind: TokenKind) {
  return (await authRepository()).peekToken({ token, kind, now: now() });
}

/** Where the signed-in super admin stands with the 2-step login (/admin/login/two-step). Dynamic. */
export async function getTwoFactorSetup() {
  return (await authRepository()).getTwoFactorSetup();
}

/** Confirmed registrations waiting for the board, and the oldest one's submit time (dashboard, sidebar). */
export async function getPendingRegistrationSummary() {
  return (await authRepository()).pendingRegistrationSummary();
}

/** Registrations for Approvals, oldest first. Callers check the permission. */
export async function listMemberRegistrations(status?: RegistrationStatus) {
  return (await authRepository()).listRegistrations(status ? { status } : {});
}

/** The people the board approved, public facts only (e-mail and phone stay in auth). For the Members feature. */
export async function listApprovedMemberIdentities() {
  return (await authRepository()).approvedMemberIdentities();
}

export async function getMemberRegistration(userId: string) {
  return (await authRepository()).getRegistration(userId);
}

/**
 * Uses the link of a confirmation e-mail and says where the person goes next (the route handler
 * redirects there): "waiting for approval" when it worked, "This link has expired" when it did not.
 * The language is the one of the page they signed up on, kept with the link.
 */
export async function confirmEmailLink(token: string): Promise<{ path: string }> {
  const repo = await authRepository();
  const at = now();
  const link = await repo.peekToken({ token, kind: 'confirm', now: at });
  const locale = link.state === 'valid' ? link.locale : 'mk';
  const result = await repo.confirmEmail({ token, now: at });
  if (result.status === 'confirmed' && link.state === 'valid')
    await notifyBoard('memberRegistrations', {
      kind: 'board_registration',
      values: { sender: link.name },
      link: '/admin/approvals?type=members',
    });
  return {
    path:
      result.status === 'confirmed'
        ? localizedPath('/register/pending', locale)
        : `${localizedPath('/auth/expired', locale)}?type=confirm`,
  };
}

/**
 * Uses the link of a "new e-mail address" message and says where the person goes next: back to My
 * profile, with `?email=changed` or `?email=expired` (a used, old or made-up link). The language
 * travels with the link.
 */
export async function confirmEmailChangeLink(token: string, lang: string): Promise<{ path: string }> {
  const locale = lang === 'en' ? 'en' : 'mk';
  const result = await (await authRepository()).confirmEmailChange({ token, now: now() });
  return {
    path: `${localizedPath('/profile', locale)}?email=${result.status === 'changed' ? 'changed' : 'expired'}`,
  };
}
