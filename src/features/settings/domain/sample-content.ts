// What is left of the sample content (migration 0031) and where the board changes it.

/** Confirmed as a whole: the lists of `sample_lists()`. */
export const SAMPLE_LISTS = [
  'committees',
  'event_types',
  'event_topics',
  'idea_types',
  'sponsor_tiers',
  'board_roles',
  'teams',
  'badges',
  'social_links',
  'seo_pages',
] as const;
export const SAMPLE_CHECK_AREAS = ['site_settings', 'page_content', ...SAMPLE_LISTS] as const;
export type SampleCheckArea = (typeof SAMPLE_CHECK_AREAS)[number];

export type SampleCheckItem = {
  area: SampleCheckArea;
  /** The setting or the page; null for a list. */
  key: string | null;
  count: number;
  /** Bracketed legal numbers, the placeholder privacy policy: must be written, cannot be kept. */
  placeholder: boolean;
};
/** Something real (`from`, named in `items`) that still uses something made up (`to`). Table names. */
export type SampleBlocker = { from: string; to: string; items: string[] };
export type SampleReport = {
  /** Anything at all, also what no list names (the sample activity log). */
  left: boolean;
  check: SampleCheckItem[];
  remove: { area: string; count: number }[];
  blocked: SampleBlocker[];
};

export type KeepResult = 'kept' | 'placeholder' | 'nothing';
export type PurgeResult = { status: 'purged' } | { status: 'blocked'; blocked: SampleBlocker[] };

/** The site cannot be shown without these: they stop the purge until they are edited or confirmed. */
export const isRequired = (item: SampleCheckItem) =>
  item.area === 'site_settings' || item.area === 'page_content';

const SETTING_LINKS: Record<string, string> = {
  siteName: '/admin/settings#branding',
  footerTagline: '/admin/settings#branding',
  branding: '/admin/settings#branding',
  events: '/admin/settings#events',
  contact: '/admin/settings#contact',
  weeklyMeeting: '/admin/settings#contact',
  legal: '/admin/settings#contact',
  notifications: '/admin/settings#notifications',
  retentionMonths: '/admin/settings#security',
  privacy: '/admin/pages/contact?tab=privacy',
};
const PAGE_LINKS: Record<string, string> = {
  home: '/admin/pages/home',
  journey: '/admin/pages/journey',
  join: '/admin/pages/join',
  partners: '/admin/pages/sponsors',
  contact: '/admin/pages/contact',
};
const LINKS: Record<string, string> = {
  committees: '/admin/pages/map',
  event_types: '/admin/events/types',
  event_topics: '/admin/events/types',
  sponsor_tiers: '/admin/pages/sponsors?tab=tiers',
  board_roles: '/admin/settings#contact',
  social_links: '/admin/settings#contact',
  seo_pages: '/admin/settings#seo',
  events: '/admin/events',
  sponsors: '/admin/pages/sponsors?tab=sponsors',
};
/** Screens that do not exist until member accounts are on. */
const PHASE2_LINKS: Record<string, string> = {
  idea_types: '/admin/ideas',
  submit: '/admin/ideas',
  teams: '/admin/members',
  badges: '/admin/members',
  profiles: '/admin/members',
  board_mandates: '/admin/members',
  memories: '/admin/memories',
};

/** Where to change it; null when there is no screen for it (yet). */
export function sampleHref(area: string, key: string | null, phase2: boolean): string | null {
  const own =
    area === 'site_settings'
      ? SETTING_LINKS[key ?? '']
      : area === 'page_content'
        ? PAGE_LINKS[key ?? '']
        : LINKS[area];
  if (own) return own;
  return phase2 ? (PHASE2_LINKS[area === 'page_content' ? (key ?? '') : area] ?? null) : null;
}
