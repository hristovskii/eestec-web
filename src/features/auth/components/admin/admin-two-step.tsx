'use client';

import { Download, KeyRound, ShieldCheck } from 'lucide-react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import * as React from 'react';

import { CopyButton } from '@/shared/ui/copy-button';
import { Checkbox, ChoiceLabel } from '@/shared/ui/form/choice';
import { Button } from '@/shared/ui/primitives/button';

import { finishTwoFactorSetup, startTwoFactorSetup } from '../../actions/admin-sign-in';
import type { TwoFactorSetup } from '../../types';
import { AdminAuthHeading, AdminAuthPanel, CodeField, StepIcon, SubmitButton } from './admin-auth-panel';

type Step =
  { name: 'start' } | { name: 'scan'; qr: string; secret: string } | { name: 'codes'; backupCodes: string[] };

/**
 * /admin/login/two-step: a super admin's first authenticator, or a new one after a backup code. It is a page of its
 * own because /admin/login sends a signed-in admin on, which would take the backup codes off the screen.
 */
export function AdminTwoStep({ year, setup }: { year: number; setup: TwoFactorSetup }) {
  const t = useTranslations('admin.login.twoStep');
  const router = useRouter();
  // Confirming the code signs the person in and the server renders this page again: keep what it said at first.
  const [initial] = React.useState(setup);
  const [step, setStep] = React.useState<Step>({ name: 'start' });
  const [code, setCode] = React.useState('');
  const [saved, setSaved] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();
  const codeRef = React.useRef<HTMLInputElement>(null);
  const headingRef = React.useRef<HTMLHeadingElement>(null);

  const first = React.useRef(true);
  React.useEffect(() => {
    if (first.current) first.current = false;
    else headingRef.current?.focus();
  }, [step]);

  const toAdmin = () => {
    router.replace('/admin');
    router.refresh();
  };

  const start = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await startTwoFactorSetup().catch(() => null);
      if (!result) setError(t('failed'));
      else if (result.status === 'expired') router.replace('/admin/login');
      else setStep({ name: 'scan', qr: result.qr, secret: result.secret });
    });
  };

  const finish = (event: React.FormEvent) => {
    event.preventDefault();
    startTransition(async () => {
      const result = await finishTwoFactorSetup({ code }).catch(() => null);
      if (result?.status === 'done') setStep({ name: 'codes', backupCodes: result.backupCodes });
      else if (result?.status === 'expired') router.replace('/admin/login');
      else {
        setError(t(result ? 'codeWrong' : 'failed'));
        setCode('');
        codeRef.current?.focus();
      }
    });
  };

  const failure = error && (
    <p role="alert" className="text-small font-medium text-brand-dark">
      {error}
    </p>
  );

  return (
    <AdminAuthPanel year={year}>
      {step.name === 'start' && initial.mode === 'ready' && (
        <div className="flex flex-col gap-5">
          <StepIcon>
            <ShieldCheck className="size-6" />
          </StepIcon>
          <div className="flex flex-col gap-2">
            <AdminAuthHeading>{t('readyTitle')}</AdminAuthHeading>
            <p className="text-body text-ink-2">{t('readyText')}</p>
          </div>
          <Button size="lg" block onClick={toAdmin}>
            {t('toAdmin')}
          </Button>
        </div>
      )}

      {step.name === 'start' && initial.mode === 'first' && (
        <form onSubmit={start} className="flex flex-col gap-5">
          <StepIcon>
            <ShieldCheck className="size-6" />
          </StepIcon>
          <div className="flex flex-col gap-2">
            <AdminAuthHeading>{t('introTitle')}</AdminAuthHeading>
            <p className="text-body text-ink-2">{t('introText')}</p>
          </div>
          {failure}
          <SubmitButton pending={pending}>{t('start')}</SubmitButton>
        </form>
      )}

      {step.name === 'start' && initial.mode === 'backup' && (
        <form onSubmit={start} className="flex flex-col gap-5">
          <StepIcon>
            <KeyRound className="size-6" />
          </StepIcon>
          <div className="flex flex-col gap-2">
            <AdminAuthHeading>{t('backupTitle')}</AdminAuthHeading>
            <p className="text-body text-ink-2">{t('backupText', { count: initial.codesLeft })}</p>
          </div>
          {failure}
          <SubmitButton pending={pending}>{t('replace')}</SubmitButton>
          <Button type="button" size="lg" variant="quiet" block onClick={toAdmin}>
            {t('toAdmin')}
          </Button>
          <p className="text-small text-muted-ink">{t('backupWarning')}</p>
        </form>
      )}

      {step.name === 'scan' && (
        <form onSubmit={finish} noValidate className="flex flex-col gap-5">
          <div className="flex flex-col gap-1">
            <AdminAuthHeading ref={headingRef}>{t('scanTitle')}</AdminAuthHeading>
            <p className="text-small text-muted-ink">{t('scanText')}</p>
          </div>
          <Image
            src={step.qr}
            alt={t('qrAlt')}
            width={200}
            height={200}
            unoptimized
            className="self-center rounded-md border border-line"
          />
          <div className="flex flex-col gap-1.5 text-small">
            <span className="text-muted-ink">{t('cannotScan')}</span>
            <span className="flex items-center justify-between gap-3">
              <code className="font-mono break-all">{step.secret}</code>
              <CopyButton value={step.secret} label={t('copyKey')} copiedLabel={t('copied')} />
            </span>
          </div>
          <CodeField
            ref={codeRef}
            value={code}
            onChange={(next) => {
              setCode(next);
              if (next) setError(null);
            }}
            error={error ?? undefined}
          />
          <SubmitButton pending={pending} disabled={code.length < 6}>
            {t('verify')}
          </SubmitButton>
        </form>
      )}

      {step.name === 'codes' && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-1">
            <AdminAuthHeading ref={headingRef}>{t('codesTitle')}</AdminAuthHeading>
            <p className="text-small text-muted-ink">{t('codesText')}</p>
          </div>
          <ul
            aria-label={t('codesLabel')}
            className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-md border border-line bg-surface p-4 font-mono text-small"
          >
            {step.backupCodes.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <div className="flex items-center gap-3">
            <CopyButton
              value={step.backupCodes.join('\n')}
              label={t('copyCodes')}
              copiedLabel={t('copied')}
              className="size-11"
            />
            <Button asChild variant="quiet">
              <a
                download="eestec-mk-backup-codes.txt"
                href={`data:text/plain;charset=utf-8,${encodeURIComponent(step.backupCodes.join('\n'))}`}
              >
                <Download className="size-4" aria-hidden />
                {t('download')}
              </a>
            </Button>
          </div>
          <ChoiceLabel
            control={<Checkbox checked={saved} onChange={(event) => setSaved(event.target.checked)} />}
          >
            {t('saved')}
          </ChoiceLabel>
          <Button size="lg" block disabled={!saved} onClick={toAdmin}>
            {t('toAdmin')}
          </Button>
        </div>
      )}
    </AdminAuthPanel>
  );
}
