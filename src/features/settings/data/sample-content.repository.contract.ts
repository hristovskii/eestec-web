import { describe, expect, it } from 'vitest';

import type { SampleContentRepository } from './sample-content.repository';

/** On untouched sample content: nothing here may change the site for another suite, so nothing is purged. */
export function describeSampleContentRepository(name: string, create: () => SampleContentRepository) {
  describe(`SampleContentRepository (${name})`, () => {
    it('says that sample content is left, and which', async () => {
      const repo = create();
      expect(await repo.hasSample()).toBe(true);
      const report = await repo.report();
      expect(report.left).toBe(true);
      expect(report.check).toContainEqual({
        area: 'site_settings',
        key: 'legal',
        count: 1,
        placeholder: true,
      });
      expect(report.remove.find((entry) => entry.area === 'sponsors')?.count).toBeGreaterThan(0);
    });

    it('never keeps a placeholder', async () => {
      expect(await create().keep('site_settings', 'legal')).toBe('placeholder');
      expect(await create().keep('site_settings', 'unknown')).toBe('nothing');
    });

    it('refuses the purge while the site would lose a setting it needs', async () => {
      const result = await create().purge();
      expect(result.status).toBe('blocked');
      if (result.status !== 'blocked') return;
      const settings = result.blocked.find((blocker) => blocker.to === 'unconfirmed');
      expect(settings?.items).toContain('legal');
    });
  });
}
