'use client';

import { CircleCheck, TriangleAlert } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import * as React from 'react';
import { toast } from 'sonner';

import { AdminBadge, AdminPage, AdminPageHeader } from '@/shared/admin-ui/admin-page';
import { ConfirmDeleteDialog } from '@/shared/admin-ui/dialogs';
import { FormSection } from '@/shared/admin-ui/form-section';
import { AdminPageCrumb } from '@/shared/layout/admin/admin-shell';
import { Button } from '@/shared/ui/primitives/button';

import { keepSampleContent, purgeSampleContent } from '../../actions/sample-content';
import { isRequired, type SampleCheckItem, sampleHref, type SampleReport } from '../../domain/sample-content';

/** /admin/settings/sample-content: what is still sample, what the board keeps, and the purge (D50). */
export function SampleContentAdmin({ report, phase2 }: { report: SampleReport; phase2: boolean }) {
  const t = useTranslations('admin.settings.sample');
  const [confirming, setConfirming] = React.useState(false);
  const [pending, startTransition] = React.useTransition();
  const headingRef = React.useRef<HTMLDivElement>(null);

  type NameKey = Parameters<typeof t>[0];
  // A table or key without a name of its own (a later migration) is shown as it is, never as an error.
  const name = (key: string) => {
    const path = `names.${key}` as NameKey;
    return t.has(path) ? t(path) : key.replaceAll('_', ' ');
  };
  // "contact" is both a setting and a page.
  const keyName = (area: string, key: string) => name(`${area === 'page_content' ? 'page' : 'set'}_${key}`);
  const itemName = (item: SampleCheckItem) =>
    item.key === null ? name(item.area) : keyName(item.area, item.key);

  const required = report.check.filter(isRequired);
  const lists = report.check.filter((item) => !isRequired(item));
  // Unconfirmed settings and pages are already the first list.
  const blockers = report.blocked.filter((blocker) => blocker.to !== 'unconfirmed');
  const ready = required.length === 0 && blockers.length === 0;

  const keep = (item: SampleCheckItem) =>
    startTransition(async () => {
      const result = await keepSampleContent({ area: item.area, key: item.key });
      if (result.ok && result.data !== 'placeholder') {
        toast.success(t('keptToast', { name: itemName(item) }));
        // The button that was pressed is gone with its row.
        headingRef.current?.focus();
      } else toast.error(t(result.ok ? 'errors.placeholder' : 'errors.unexpected'));
    });

  const purge = async () => {
    const result = await purgeSampleContent();
    setConfirming(false);
    if (!result.ok) toast.error(t('errors.unexpected'));
    else if (result.data.status === 'blocked') toast.error(t('errors.blocked'));
    else toast.success(t('purgedToast'));
  };

  if (!report.left)
    return (
      <AdminPage>
        <AdminPageCrumb label={t('title')} />
        <AdminPageHeader title={t('title')} />
        <p className="flex items-center gap-2 rounded-md border border-line bg-white p-5 text-small">
          <CircleCheck className="size-5 shrink-0" aria-hidden />
          {t('done')}
        </p>
      </AdminPage>
    );

  const checkList = (items: SampleCheckItem[]) => (
    <ul className="divide-y divide-divider">
      {items.map((item) => {
        const href = sampleHref(item.area, item.key, phase2);
        return (
          <li
            key={`${item.area}:${item.key}`}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 md:px-5"
          >
            <span className="flex min-w-0 flex-col text-small">
              <span className="font-medium">
                {itemName(item)}
                {item.key === null && <span className="font-normal text-muted-ink"> · {item.count}</span>}
              </span>
              {item.placeholder && <span className="text-[13px] text-brand-dark">{t('mustWrite')}</span>}
            </span>
            <span className="flex gap-2">
              {href && (
                <Button asChild variant="quiet" size="sm">
                  <Link href={href as Route} aria-label={t('editNamed', { name: itemName(item) })}>
                    {t('edit')}
                  </Link>
                </Button>
              )}
              {!item.placeholder && (
                <Button
                  variant="quiet"
                  size="sm"
                  disabled={pending}
                  onClick={() => keep(item)}
                  aria-label={t('keepNamed', { name: itemName(item) })}
                >
                  {t('keep')}
                </Button>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );

  return (
    <AdminPage>
      <AdminPageCrumb label={t('title')} />
      <div ref={headingRef} tabIndex={-1} className="outline-none">
        <AdminPageHeader title={t('title')} description={t('description')} />
      </div>

      {required.length > 0 && (
        <FormSection id="required" title={t('required.title')} aside={t('required.hint')} flush>
          {checkList(required)}
        </FormSection>
      )}
      {lists.length > 0 && (
        <FormSection id="lists" title={t('lists.title')} aside={t('lists.hint')} flush>
          {checkList(lists)}
        </FormSection>
      )}
      {blockers.length > 0 && (
        <FormSection id="blocked" title={t('blocked.title')} aside={t('blocked.hint')} flush>
          <ul className="divide-y divide-divider">
            {blockers.map((blocker) => {
              const isPage = blocker.from === 'page_content' || blocker.from === 'site_settings';
              // Each page has its own screen; other rows share one ("Open").
              const href = isPage ? null : sampleHref(blocker.from, null, phase2);
              return (
                <li
                  key={`${blocker.from}:${blocker.to}:${blocker.items.join()}`}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 text-small md:px-5"
                >
                  <span className="flex min-w-0 items-start gap-2">
                    <TriangleAlert className="mt-0.5 size-4 shrink-0 text-brand-dark" aria-hidden />
                    <span>
                      {t('blocked.line', { from: name(blocker.from), to: name(`to_${blocker.to}`) })}
                      <span className="flex flex-wrap gap-x-3 text-[13px] text-muted-ink">
                        {blocker.items.map((item) => {
                          const own = isPage ? sampleHref(blocker.from, item, phase2) : null;
                          const label = isPage ? keyName(blocker.from, item) : item;
                          return own ? (
                            <Link key={item} href={own as Route} className="text-brand-dark underline">
                              {label}
                            </Link>
                          ) : (
                            <span key={item}>{label}</span>
                          );
                        })}
                      </span>
                    </span>
                  </span>
                  {href && (
                    <Button asChild variant="quiet" size="sm">
                      <Link href={href as Route} aria-label={t('openNamed', { name: name(blocker.from) })}>
                        {t('open')}
                      </Link>
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </FormSection>
      )}

      <FormSection id="remove" title={t('remove.title')} aside={t('remove.hint')} tone="danger">
        <ul className="flex flex-wrap gap-2">
          {report.remove.map((entry) => (
            <li key={entry.area}>
              <AdminBadge tone="neutral" dot={false}>
                {name(entry.area)} · {entry.count}
              </AdminBadge>
            </li>
          ))}
        </ul>
        <p id="remove-help" className="text-small text-muted-ink">
          {t(ready ? 'remove.ready' : 'remove.notReady')}
        </p>
        <Button
          variant="danger"
          size="sm"
          className="self-start"
          disabled={!ready || pending}
          aria-describedby="remove-help"
          onClick={() => setConfirming(true)}
        >
          {t('remove.button')}
        </Button>
      </FormSection>

      <ConfirmDeleteDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('confirm.title')}
        description={t('confirm.text')}
        confirmLabel={t('remove.button')}
        onConfirm={purge}
      >
        {lists.length > 0 && (
          <p className="text-small">{t('confirm.lists', { names: lists.map(itemName).join(', ') })}</p>
        )}
      </ConfirmDeleteDialog>
    </AdminPage>
  );
}

/** On top of Settings while sample content is left. */
export function SampleContentNotice() {
  const t = useTranslations('admin.settings.sample');
  return (
    <p className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-white px-4 py-3 text-small md:px-5">
      {t('notice')}
      <Button asChild variant="quiet" size="sm">
        <Link href={'/admin/settings/sample-content'}>{t('noticeLink')}</Link>
      </Button>
    </p>
  );
}
