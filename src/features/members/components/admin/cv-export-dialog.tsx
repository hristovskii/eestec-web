'use client';

import { FileDown, LoaderCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import * as React from 'react';
import { toast } from 'sonner';

import { AdminDialog } from '@/shared/admin-ui/dialogs';
import { formatDate } from '@/shared/i18n/format';
import { FormField } from '@/shared/ui/form/form-field';
import { Button } from '@/shared/ui/primitives/button';
import { NativeSelect, NativeSelectOption } from '@/shared/ui/primitives/native-select';

import type { CvExportOptions } from '../../types';

/** Admin › Members › Export CVs (D9): the board hands the shared CVs to a Main-package partner; every export is logged. */
export function CvExportButton({ partners, members, log }: CvExportOptions) {
  const t = useTranslations('admin.members.cvs');
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [partner, setPartner] = React.useState(partners.length === 1 ? partners[0]!.id : '');
  const [missing, setMissing] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const ready = partners.length > 0 && members > 0;

  const download = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setMissing(!partner);
    if (!partner) return;
    setBusy(true);
    try {
      const response = await fetch('/api/export/cvs', {
        method: 'POST',
        body: new FormData(event.currentTarget),
      });
      if (!response.ok) throw new Error(String(response.status));
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download =
        /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') ?? '')?.[1] ?? 'cvs.zip';
      link.click();
      URL.revokeObjectURL(url);
      toast.success(t('done', { partner: partners.find(({ id }) => id === partner)?.name ?? '' }));
    } catch {
      toast.error(t('failed'));
    } finally {
      setBusy(false);
      // Also after a failure: an export that broke off half-way is in the log.
      router.refresh();
    }
  };

  return (
    <>
      <Button type="button" variant="quiet" size="sm" onClick={() => setOpen(true)}>
        <FileDown aria-hidden />
        {t('open')}
      </Button>
      <AdminDialog
        open={open}
        onOpenChange={(next) => !busy && setOpen(next)}
        title={t('title')}
        description={t('text')}
        footer={
          <>
            <Button type="button" variant="quiet" size="sm" disabled={busy} onClick={() => setOpen(false)}>
              {t('close')}
            </Button>
            <Button type="submit" form="cv-export" size="sm" disabled={!ready || busy}>
              {busy && <LoaderCircle className="animate-spin" aria-hidden />}
              {busy ? t('preparing') : t('download')}
            </Button>
          </>
        }
      >
        <form
          id="cv-export"
          noValidate
          onSubmit={(event) => void download(event)}
          className="flex flex-col gap-3.5"
        >
          {partners.length > 0 ? (
            <FormField
              id="cv-export-partner"
              label={t('partner')}
              required
              error={missing ? t('partnerRequired') : undefined}
            >
              {(field) => (
                <NativeSelect
                  {...field}
                  name="partner"
                  value={partner}
                  onChange={(event) => setPartner(event.target.value)}
                >
                  <NativeSelectOption value="">{t('choose')}</NativeSelectOption>
                  {partners.map(({ id, name }) => (
                    <NativeSelectOption key={id} value={id}>
                      {name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              )}
            </FormField>
          ) : (
            <p className="text-small">{t('noPartners')}</p>
          )}
          <p className="text-small font-medium">{t('count', { count: members })}</p>
        </form>
        <section aria-labelledby="cv-export-log" className="flex flex-col gap-2 rounded-md bg-surface p-3.5">
          <h3 id="cv-export-log" className="text-small font-bold">
            {t('log')}
          </h3>
          {log.length === 0 && <p className="text-small text-muted-ink">{t('logEmpty')}</p>}
          <ul className="flex flex-col gap-2">
            {log.map((entry) => (
              <li key={`${entry.at}${entry.partner}`} className="text-small">
                <strong className="font-medium">{entry.partner}</strong>
                <span className="text-muted-ink">
                  {' · '}
                  {formatDate(entry.at, 'en', 'dateTime')} · {entry.by ?? t('formerAdmin')}
                </span>
                <br />
                {entry.members.join(', ')}
              </li>
            ))}
          </ul>
        </section>
      </AdminDialog>
    </>
  );
}
