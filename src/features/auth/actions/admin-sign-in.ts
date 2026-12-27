'use server';

// /admin has no locale: `redirect` from next/navigation on purpose.
// eslint-disable-next-line no-restricted-imports
import { redirect } from 'next/navigation';

import { type ActionResult, fieldErrorsFrom, ok } from '@/shared/forms/action-result';
import { now } from '@/shared/lib/now';

import { authRepository } from '../data';
import {
  adminSignInSchema,
  passwordResetSchema,
  twoFactorSchema,
  twoFactorSetupSchema,
} from '../schemas/admin-sign-in.schema';
import { mayMailLink } from './mail-limit';
import type { SignInResult, TwoFactorFinish, TwoFactorResult, TwoFactorStart } from '../types';

export async function signInAdmin(input: unknown): Promise<ActionResult<SignInResult>> {
  const parsed = adminSignInSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: 'validation', fieldErrors: fieldErrorsFrom(parsed.error.issues) };
  const result = await (await authRepository()).signInAdmin({ ...parsed.data, now: now() });
  return ok(result);
}

export async function verifyTwoFactor(input: unknown): Promise<ActionResult<TwoFactorResult>> {
  const parsed = twoFactorSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: 'validation', fieldErrors: fieldErrorsFrom(parsed.error.issues) };
  const result = await (await authRepository()).verifyTwoFactor({ ...parsed.data, now: now() });
  // From here, not from the form: /admin/login sends a signed-in person straight to the admin.
  if (result.status === 'signed_in' && parsed.data.kind === 'backup') redirect('/admin/login/two-step');
  return ok(result);
}

export async function startTwoFactorSetup(): Promise<TwoFactorStart> {
  return (await authRepository()).startTwoFactorSetup();
}

export async function finishTwoFactorSetup(input: unknown): Promise<TwoFactorFinish> {
  const parsed = twoFactorSetupSchema.safeParse(input);
  return parsed.success ? (await authRepository()).finishTwoFactorSetup(parsed.data) : { status: 'invalid' };
}

export async function requestPasswordReset(input: unknown): Promise<ActionResult> {
  const parsed = passwordResetSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: 'validation', fieldErrors: fieldErrorsFrom(parsed.error.issues) };
  if (await mayMailLink(parsed.data.email))
    await (await authRepository()).requestPasswordReset({ ...parsed.data, now: now() });
  return ok(undefined);
}
