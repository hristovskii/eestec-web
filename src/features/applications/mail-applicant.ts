import 'server-only';

import { findPublicEvent, getEventsByIds } from '@/features/events/server';
import { getSiteSettings } from '@/features/settings/server';
import { formatDateRange } from '@/shared/i18n/format';
import { sendMail } from '@/shared/mail/send';
import { localizedPath } from '@/shared/seo/alternates';

import type { Application } from './types';

type PublicEvent = NonNullable<Awaited<ReturnType<typeof findPublicEvent>>>;

const KIND = {
  pending: 'application_received',
  accepted: 'application_accepted',
  waitlist: 'application_waitlist',
} as const;

/** Tells the applicant where their application stands, in their language. A rejection sends nothing (D49). */
export async function mailApplicant(application: Application, event: PublicEvent): Promise<void> {
  const { status, locale } = application;
  if (status === 'rejected') return;
  const { contact } = await getSiteSettings(locale);
  sendMail({
    to: application.email,
    kind: KIND[status],
    locale,
    name: application.name,
    values: {
      event: event.title.text,
      reference: application.reference,
      position: application.waitlistPosition ?? 0,
    },
    quote: [formatDateRange(event.startsAt, event.endsAt, locale), event.place.text]
      .filter(Boolean)
      .join(' · '),
    link: localizedPath(`/upcoming/${event.slug}`, locale),
    replyTo: event.contactEmail || contact.mainEmail,
  });
}

/**
 * The same after the board accepted people or put them on the waitlist. Nothing goes out for an event that is over or not
 * on the site: the board is then tidying its lists. What the board did stays done if this fails.
 */
export async function mailDecided(eventId: string, applications: (Application | null)[]): Promise<void> {
  try {
    const [found] = await getEventsByIds([eventId], 'mk');
    if (!found) return;
    const [mk, en] = await Promise.all([
      findPublicEvent(found.slug, 'mk'),
      findPublicEvent(found.slug, 'en'),
    ]);
    if (!mk || !en || mk.timing !== 'upcoming') return;
    for (const application of applications)
      if (application) await mailApplicant(application, application.locale === 'en' ? en : mk);
  } catch (error) {
    console.error('[mail] the applicants were not told:', error);
  }
}
