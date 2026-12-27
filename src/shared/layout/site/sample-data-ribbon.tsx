import { useTranslations } from 'next-intl';

/** Shown while the site has sample data: previews on mocks, and the live site until the purge (D50). */
export function SampleDataRibbon() {
  const t = useTranslations('common');
  return (
    <div role="note" className="bg-ink px-4 py-1.5 text-center text-[13px] font-medium text-white">
      {t('sampleData')}
    </div>
  );
}
