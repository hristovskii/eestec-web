import '@/shared/styles/globals.css';

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { locale as rootLocale } from 'next/root-params';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations } from 'next-intl/server';

import { getSiteSettings, isSampleSite } from '@/features/settings/server';
import { SITE_URL } from '@/shared/config/site';
import { pinnedNow } from '@/shared/lib/now';
import { routing } from '@/shared/i18n/routing';
import { roboto } from '@/shared/styles/fonts';
import { ClockProvider } from '@/shared/ui/clock-provider';
import { Toaster } from '@/shared/ui/primitives/sonner';

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

// The shipped icon is app/icon.png; a replacement from Settings › Branding is linked explicitly.
const DEFAULT_ICON = '/brand/eestecredsquare.png';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await rootLocale();
  const [t, settings, sample] = await Promise.all([
    getTranslations('metadata'),
    getSiteSettings(locale === 'en' ? 'en' : 'mk'),
    isSampleSite(),
  ]);
  const icon = settings.branding.icon.src;
  return {
    metadataBase: SITE_URL,
    // Title suffix " · <site name>" (Settings › SEO).
    title: { default: settings.siteName, template: `%s · ${settings.siteName}` },
    description: t('defaultDescription'),
    // Made-up events and people never reach a search engine; ends by itself with the purge (D50).
    ...(sample ? { robots: { index: false, follow: false } } : {}),
    ...(icon !== DEFAULT_ICON ? { icons: { icon, apple: icon } } : {}),
  };
}

export default async function LocaleLayout({ children }: LayoutProps<'/[locale]'>) {
  const locale = await rootLocale();
  if (!hasLocale(routing.locales, locale)) notFound();

  // Client components get only the namespaces they need (docs/ARCHITECTURE.md §7).
  const messages = await getMessages();

  return (
    <html lang={locale} className={roboto.variable}>
      <body>
        <NextIntlClientProvider
          // Only what client components use (the rest renders on the server).
          messages={{
            common: messages.common,
            error: messages.error,
            ui: messages.ui,
            nav: messages.nav,
            events: {
              filters: messages.events.filters,
              detail: { playVideo: messages.events.detail.playVideo },
            },
            auth: messages.auth,
            members: {
              active: messages.members.active,
              board: messages.members.board,
              alumni: messages.members.alumni,
              profile: { copy: messages.members.profile.copy, copied: messages.members.profile.copied },
              me: messages.members.me,
            },
            memories: {
              filters: messages.memories.filters,
              share: messages.memories.share,
              editor: messages.memories.editor,
              mine: messages.memories.mine,
            },
            ideas: { submit: messages.ideas.submit },
            committees: messages.committees,
            contact: { map: messages.contact.map, form: messages.contact.form },
            home: { tradition: messages.home.tradition, numbers: messages.home.numbers },
            journey: { step: messages.journey.step, path: messages.journey.path },
            partners: {
              logo: messages.partners.logo,
              marquee: messages.partners.marquee,
              form: messages.partners.form,
            },
            join: {
              nav: messages.join.nav,
              eyebrow: messages.join.eyebrow,
              faq: messages.join.faq,
              form: messages.join.form,
              success: messages.join.success,
            },
            applications: {
              form: messages.applications.form,
              calendar: messages.applications.calendar,
              box: { newTab: messages.applications.box.newTab },
            },
          }}
        >
          <ClockProvider pinnedNow={pinnedNow()}>{children}</ClockProvider>
          <Toaster />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
