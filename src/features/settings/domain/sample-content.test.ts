import { describe, expect, it } from 'vitest';

import { isRequired, sampleHref } from './sample-content';

describe('sampleHref', () => {
  it('leads to the screen that changes a setting, a page or a list', () => {
    expect(sampleHref('site_settings', 'legal', false)).toBe('/admin/settings#contact');
    expect(sampleHref('site_settings', 'privacy', false)).toBe('/admin/pages/contact?tab=privacy');
    expect(sampleHref('page_content', 'partners', false)).toBe('/admin/pages/sponsors');
    expect(sampleHref('committees', null, false)).toBe('/admin/pages/map');
  });

  it('offers no screen that does not exist before member accounts', () => {
    for (const [area, key] of [
      ['teams', null],
      ['idea_types', null],
      ['page_content', 'submit'],
    ] as const) {
      expect(sampleHref(area, key, false)).toBeNull();
      expect(sampleHref(area, key, true)).toBeTruthy();
    }
    expect(sampleHref('internal_notes', null, true)).toBeNull();
  });
});

it('only settings and page texts are needed to show the site', () => {
  const item = { key: null, count: 1, placeholder: false };
  expect(isRequired({ ...item, area: 'page_content', key: 'home' })).toBe(true);
  expect(isRequired({ ...item, area: 'site_settings', key: 'legal' })).toBe(true);
  expect(isRequired({ ...item, area: 'committees' })).toBe(false);
});
