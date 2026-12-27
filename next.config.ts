import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

import { MAP_TILES_ORIGIN } from './src/shared/config/map';
import { storageAccess } from './src/shared/config/storage-origin';

const withNextIntl = createNextIntlPlugin('./src/shared/i18n/request.ts');

const isDev = process.env.NODE_ENV === 'development';
// Read when the site is built: SUPABASE_URL must be set for the build, not only for the running server.
const storage = storageAccess(process.env.SUPABASE_URL);

// Static CSP: a nonce-based CSP would make every page dynamic (no prerendered shells).
// Allowed third parties: map tiles (src/shared/config/map.ts), YouTube/Vimeo embeds, the database's file storage.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  ['img-src', "'self'", 'data:', 'blob:', MAP_TILES_ORIGIN, storage.cspSource].filter(Boolean).join(' '),
  "font-src 'self'",
  ['connect-src', "'self'", storage.cspSource].filter(Boolean).join(' '),
  'frame-src https://www.youtube-nocookie.com https://player.vimeo.com',
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), interest-cohort=()' },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  typedRoutes: true,
  poweredByHeader: false,
  images: { remotePatterns: storage.imagePatterns, dangerouslyAllowLocalIP: storage.isLocal },
  // Don't let `next dev` write agent instructions into CLAUDE.md (we keep our own).
  agentRules: false,
  experimental: {
    // The page's CSS (about 28 KB) goes into the HTML instead of three blocking requests (Lighthouse).
    inlineCss: true,
    // Application forms upload a CV of up to 4 MB with the answers (spec 03, D37); /submit sends an
    // attachment of up to 4 MB, or up to ten photos of 400 KB, with the answers (D29). Vercel refuses a
    // request body over about 4.5 MB, so a 4 MB file plus the answers must fit under that.
    serverActions: { bodySizeLimit: '4.5mb' },
  },
  cacheLife: {
    // Time-based states (deadline soon, just ended, upcoming → archive) refresh within 10 minutes (decided).
    events: { stale: 60, revalidate: 300, expire: 600 },
  },
  headers: () =>
    Promise.resolve([
      { source: '/:path*', headers: securityHeaders },
      { source: '/admin/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
    ]),
};

export default withNextIntl(nextConfig);
