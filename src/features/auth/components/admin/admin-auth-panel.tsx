'use client';

import { CircleAlert, LoaderCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import * as React from 'react';

import { BrandLogo } from '@/shared/ui/brand-logo';
import { Button } from '@/shared/ui/primitives/button';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/shared/ui/primitives/input-otp';

/** The page around every sign-in step of the admin (AdminLogin): the red panel and a 400 px column. */
export function AdminAuthPanel({ year, children }: { year: number; children: React.ReactNode }) {
  const t = useTranslations('admin.login');
  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr] bg-white lg:grid-cols-[44%_1fr] lg:grid-rows-1">
      <aside className="flex items-center bg-brand px-4 py-4 text-white lg:flex-col lg:items-start lg:justify-between lg:px-14 lg:py-12">
        <BrandLogo
          variant="white"
          height={64}
          alt="EESTEC LC Skopje"
          priority
          className="h-12 w-auto lg:h-16"
        />
        <div className="hidden max-w-[400px] flex-col gap-4 lg:flex">
          <p className="text-[36px] leading-[1.2] font-bold">{t('panelTitle')}</p>
          <p className="text-[17px] leading-[1.6] font-medium">{t('panelText')}</p>
        </div>
        <p className="hidden text-small font-medium lg:block">{t('copyright', { year })}</p>
      </aside>

      <main className="flex items-start justify-center px-4 py-10 lg:items-center lg:px-12">
        <div className="flex w-full max-w-[400px] flex-col gap-6 [--control-h:44px]">{children}</div>
      </main>
    </div>
  );
}

/** The title of a step; it can take the focus when the step changes. */
export function AdminAuthHeading({
  ref,
  children,
}: {
  ref?: React.Ref<HTMLHeadingElement>;
  children: React.ReactNode;
}) {
  return (
    <h1 ref={ref} tabIndex={-1} className="text-[28px] leading-[1.2] font-bold outline-none">
      {children}
    </h1>
  );
}

export function SubmitButton({
  pending,
  disabled,
  children,
}: {
  pending: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  const t = useTranslations('admin.login');
  return (
    <Button type="submit" size="lg" block disabled={pending || disabled} aria-busy={pending || undefined}>
      {pending ? (
        <>
          <LoaderCircle className="animate-spin" aria-hidden />
          {t('working')}
        </>
      ) : (
        children
      )}
    </Button>
  );
}

/** The 6-digit code of an authenticator app. */
export function CodeField({
  ref,
  value,
  onChange,
  error,
  autoFocus,
}: {
  ref?: React.Ref<HTMLInputElement>;
  value: string;
  onChange: (code: string) => void;
  error?: string;
  autoFocus?: boolean;
}) {
  const t = useTranslations('admin.login');
  const invalid = error ? true : undefined;
  return (
    <fieldset className="m-0 border-0 p-0">
      <legend className="mb-1.5 p-0 text-small font-medium">{t('code')}</legend>
      <InputOTP
        ref={ref}
        maxLength={6}
        value={value}
        onChange={onChange}
        autoFocus={autoFocus}
        inputMode="numeric"
        autoComplete="one-time-code"
        aria-label={t('code')}
        aria-invalid={invalid}
        aria-describedby={error ? 'admin-code-error' : undefined}
      >
        <InputOTPGroup>
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <InputOTPSlot key={index} index={index} aria-invalid={invalid} />
          ))}
        </InputOTPGroup>
      </InputOTP>
      {error && (
        <span
          id="admin-code-error"
          className="mt-1.5 flex items-center gap-1.5 text-small font-medium text-brand-dark"
        >
          <CircleAlert className="size-4" aria-hidden />
          {error}
        </span>
      )}
    </fieldset>
  );
}

/** The round icon above a step that is not a form. */
export const StepIcon = ({ children }: { children: React.ReactNode }) => (
  <span aria-hidden className="flex size-13 items-center justify-center rounded-full bg-surface text-ink">
    {children}
  </span>
);
