import 'server-only';

import { mockTable } from '@/shared/data/mock/store';

import type { SampleReport } from '../domain/sample-content';
import type { SampleContentRepository } from './sample-content.repository';

// Mock data is all sample and lives in memory: this is only enough to show the screen's states.
// shortcut: the purge is always blocked here; the real one is tested on a database (pnpm smoke:supabase).
const initial: SampleReport = {
  left: true,
  check: [
    { area: 'site_settings', key: 'legal', count: 1, placeholder: true },
    { area: 'site_settings', key: 'weeklyMeeting', count: 1, placeholder: false },
    { area: 'page_content', key: 'journey', count: 1, placeholder: false },
    { area: 'committees', key: null, count: 35, placeholder: false },
    { area: 'teams', key: null, count: 6, placeholder: false },
  ],
  remove: [
    { area: 'events', count: 23 },
    { area: 'sponsors', count: 20 },
    { area: 'media', count: 84 },
  ],
  blocked: [{ from: 'page_content', to: 'media', items: ['home'] }],
};

export function createMockSampleContentRepository(): SampleContentRepository {
  const table = mockTable('sample-content', () => ({ report: initial }));
  const blocked = () => {
    const keys = (area: string) =>
      table.report.check.filter((item) => item.area === area).map((item) => item.key ?? '');
    return [
      ...(['site_settings', 'page_content'] as const)
        .map((from) => ({ from, to: 'unconfirmed', items: keys(from) }))
        .filter((blocker) => blocker.items.length > 0),
      ...table.report.blocked,
    ];
  };
  return {
    hasSample: () => Promise.resolve(true),
    report: () => Promise.resolve(structuredClone({ ...table.report, blocked: blocked() })),
    keep(area, key) {
      const item = table.report.check.find((entry) => entry.area === area && entry.key === key);
      if (!item) return Promise.resolve('nothing');
      if (item.placeholder) return Promise.resolve('placeholder');
      table.report = { ...table.report, check: table.report.check.filter((entry) => entry !== item) };
      return Promise.resolve('kept');
    },
    purge: () => Promise.resolve({ status: 'blocked', blocked: blocked() }),
  };
}
