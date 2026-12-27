'use client';

import { Check, Link2Off } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import * as React from 'react';

import { FormField } from '@/shared/ui/form/form-field';
import { PasswordInput, PasswordMeter } from '@/shared/ui/form/password-field';
import { Button } from '@/shared/ui/primitives/button';

import { resetMemberPassword } from '../../actions/member-sign-in';
import { passwordStrength } from '../../domain/password';
import { AdminAuthHeading, AdminAuthPanel, SubmitButton } from './admin-auth-panel';

const LEVELS = ['', 'weak', 'fair', 'good', 'strong'] as const;
const KNOWN_ERRORS = ['required', 'passwordShort', 'passwordPersonal', 'passwordCommon'];

/**
 * /admin/login/set-password: where an invite and a reset link of a board account open. It is part of the admin, so it
 * exists while member accounts are switched off. `person` is null for a used, old or made-up link.
 */
export function AdminSetPassword({
  year,
  token,
  person,
}: {
  year: number;
  token: string;
  person: { email: string; name: string } | null;
}) {
  const t = useTranslations('admin.login.setPassword');
  const [step, setStep] = React.useState<'form' | 'saved' | 'expired'>(person ? 'form' : 'expired');
  const [password, setPassword] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const headingRef = React.useRef<HTMLHeadingElement>(null);
  const level = passwordStrength(password, person ?? { email: '', name: '' });

  // The form is gone: screen readers hear the new title.
  const first = React.useRef(true);
  React.useEffect(() => {
    if (first.current) first.current = false;
    else headingRef.current?.focus();
  }, [step]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const fail = (key: string | undefined) => {
      setError(t(`errors.${KNOWN_ERRORS.includes(key ?? '') ? key : 'unexpected'}` as 'errors.required'));
      inputRef.current?.focus();
    };
    if (!password) return fail('required');
    startTransition(async () => {
      const response = await resetMemberPassword({ token, password }).catch(() => null);
      if (!response?.ok)
        return fail(response?.error === 'validation' ? response.fieldErrors.password?.[0] : undefined);
      setStep(response.data.status === 'expired' ? 'expired' : 'saved');
    });
  };

  return (
    <AdminAuthPanel year={year}>
      {step === 'form' && person && (
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          <div className="flex flex-col gap-1">
            <AdminAuthHeading>{t('title')}</AdminAuthHeading>
            <p className="text-small text-muted-ink">{t('text', { email: person.email })}</p>
          </div>
          <div>
            <FormField
              id="admin-new-password"
              label={t('password')}
              help={t('help')}
              error={error ?? undefined}
            >
              {(control) => (
                <PasswordInput
                  {...control}
                  ref={inputRef}
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    setError(null);
                  }}
                />
              )}
            </FormField>
            <PasswordMeter
              level={level}
              label={level > 0 ? t('strength', { level: LEVELS[level] ?? '' }) : null}
            />
          </div>
          <SubmitButton pending={pending}>{t('save')}</SubmitButton>
        </form>
      )}

      {step === 'saved' && (
        <div className="flex flex-col gap-5">
          <StepIcon>
            <Check className="size-6" />
          </StepIcon>
          <div className="flex flex-col gap-2">
            <AdminAuthHeading ref={headingRef}>{t('savedTitle')}</AdminAuthHeading>
            <p className="text-body text-ink-2">{t('savedText')}</p>
          </div>
          <Button asChild size="lg" block>
            <Link href="/admin/login">{t('signIn')}</Link>
          </Button>
        </div>
      )}

      {step === 'expired' && (
        <div className="flex flex-col gap-5">
          <StepIcon>
            <Link2Off className="size-6" />
          </StepIcon>
          <div className="flex flex-col gap-2">
            <AdminAuthHeading ref={headingRef}>{t('expiredTitle')}</AdminAuthHeading>
            <p className="text-body text-ink-2">{t('expiredText')}</p>
          </div>
          <Button asChild size="lg" block>
            <Link href="/admin/login?forgot=1">{t('newLink')}</Link>
          </Button>
        </div>
      )}
    </AdminAuthPanel>
  );
}

const StepIcon = ({ children }: { children: React.ReactNode }) => (
  <span aria-hidden className="flex size-13 items-center justify-center rounded-full bg-surface text-ink">
    {children}
  </span>
);
