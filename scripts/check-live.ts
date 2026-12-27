// Is the live site set up right? `pnpm check:live https://eestec.mk` after a release (docs/LAUNCH.md).
// `--before-purge`: the sample content is still there, so search engines must be kept out.
// Only opens pages, as any visitor could. SUPABASE_ANON_KEY in the shell also checks that nobody can sign up past the site.

export {}; // a module, for the top-level await

const args = process.argv.slice(2);
const beforePurge = args.includes('--before-purge');
const address = args.find((arg) => !arg.startsWith('--'));
if (!address) {
  console.error('Say which site: pnpm check:live https://eestec.mk [--before-purge]');
  process.exit(1);
}
const site = new URL(address).origin;

let failed = 0;
function check(ok: boolean, what: string, found?: string | number | boolean) {
  if (!ok) failed += 1;
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${what}${ok || found === undefined ? '' : ` (found: ${String(found)})`}`,
  );
}
const get = (path: string, init?: RequestInit) =>
  fetch(new URL(path, site), { redirect: 'manual', signal: AbortSignal.timeout(30_000), ...init });

// Every public page of Phase 1, in both languages.
const paths = ['/', '/events', '/upcoming', '/journey', '/partners', '/join', '/contact', '/privacy'];
const pages = new Map<string, string>();
for (const path of paths.flatMap((p) => [p, p === '/' ? '/en' : `/en${p}`])) {
  const response = await get(path);
  pages.set(path, await response.text());
  check(response.status === 200, `opens ${path}`, response.status);
}
const home = pages.get('/') ?? '';

const noindex = /<meta name="robots" content="noindex/.test(home);
check(
  noindex === beforePurge,
  beforePurge ? 'search engines are kept out' : 'search engines may list the site',
  noindex ? 'noindex' : 'no noindex',
);
const canonical = /<link rel="canonical" href="([^"]+)"/.exec(home)?.[1] ?? 'none';
check(
  canonical !== 'none' && new URL(canonical).origin === site,
  'pages name this address as their own (NEXT_PUBLIC_SITE_URL)',
  canonical,
);
const sitemap = await (await get('/sitemap.xml')).text();
check(sitemap.includes(`<loc>${site}`), 'the sitemap lists this address');
if (!beforePurge) {
  check(!/\[(MK0|000|Bank name|Full registered)/.test(home), 'no bracketed legal placeholders in the footer');
  check(!/PLACEHOLDER TEXT/.test(pages.get('/en/privacy') ?? ''), 'the privacy policy is written');
}

const { headers } = await get('/');
const csp = headers.get('content-security-policy') ?? '';
check(csp.includes("frame-ancestors 'none'"), 'the security policy is sent');
check(headers.get('x-content-type-options') === 'nosniff', 'the other security headers are sent');
const storage = /connect-src [^;]*?(https?:\/\/\S+?)\/storage\/v1\//.exec(csp)?.[1];
check(Boolean(storage), 'built with the database address: photos and uploads work (SUPABASE_URL)');

const image = /src="(\/_next\/image\?[^"]+)"/.exec(home)?.[1]?.replaceAll('&amp;', '&');
if (image) check((await get(image)).status === 200, 'photos are served');

// Closed doors.
// 404 means JOBS_SECRET is missing, or the site still runs on mock data (DATA_SOURCE).
const jobs = await get('/api/jobs', { method: 'POST' });
check(jobs.status === 401, 'runs on the database, and the jobs address wants its secret', jobs.status);
for (const path of ['/design-system', '/admin/design-system', '/api/dev-mailbox', '/register', '/members']) {
  const { status } = await get(path);
  check(status !== 200, `closed: ${path}`, status);
}
const login = await get('/admin/login');
check(login.status === 200, 'the board can open its login page', login.status);

const key = process.env.SUPABASE_ANON_KEY;
if (storage && key) {
  const settings = (await (
    await fetch(`${storage}/auth/v1/settings`, { headers: { apikey: key } })
  ).json()) as { disable_signup?: boolean };
  check(settings.disable_signup === true, 'nobody can sign up past the site', settings.disable_signup);
} else console.log('--   not checked: public sign-up in Supabase Auth (needs SUPABASE_ANON_KEY)');

console.log(failed ? `\n${failed} to fix.` : '\nAll good.');
process.exit(failed ? 1 : 0);
