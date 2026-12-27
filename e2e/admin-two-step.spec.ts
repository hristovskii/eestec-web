import { type Browser, expect, type Page, test } from '@playwright/test';

import { SAMPLE_TOTP_CODE } from '../src/features/auth/data/fixtures/personas';
import { seriousViolations } from './support/axe';
import { PORT } from './support/servers';

// The 2-step login of a new super admin (M21b): QR code, first code, backup codes; then a backup code, and a new
// authenticator. The test invites a person of its own and removes them again.

const PASSWORD = 'lake-ohrid-2026';

/** React has taken over the form (before that, a click submits it the old way). */
const hydrated = (page: Page) =>
  page.waitForFunction(() => {
    const form = document.querySelector('form');
    return !!form && Object.keys(form).some((key) => key.startsWith('__reactProps'));
  });

const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

async function inviteSuperAdmin(browser: Browser) {
  const context = await browser.newContext();
  await context.addCookies([
    { name: 'eestec_mock_persona', value: 'super-admin', url: `http://localhost:${PORT}` },
  ]);
  const admin = await context.newPage();
  const tag = crypto.randomUUID().slice(0, 6);
  const person = { name: `Boss ${tag}`, email: `boss-${tag}@example.com` };
  await admin.goto('/admin/users');
  await admin.getByRole('button', { name: 'Invite admin' }).click();
  const dialog = admin.getByRole('dialog', { name: 'Invite an admin' });
  await dialog.getByLabel('Name').fill(person.name);
  await dialog.getByLabel('E-mail').fill(person.email);
  await dialog.getByLabel('Role').selectOption('super_admin');
  await dialog.getByRole('button', { name: 'Send invite' }).click();
  await expect(admin.getByText(`Invite sent to ${person.email}`)).toBeVisible();
  const response = await admin.request.get(`/api/dev-mailbox?to=${encodeURIComponent(person.email)}`);
  const { mail } = (await response.json()) as { mail: { kind: string; link: string }[] };
  const remove = async () => {
    await admin.goto('/admin/users');
    await admin
      .getByRole('button', { name: `More actions for ${person.name}` })
      .locator('visible=true')
      .click();
    await admin.getByRole('menuitem', { name: 'Remove admin access' }).click();
    await admin.getByRole('alertdialog').getByRole('button', { name: 'Remove access' }).click();
    await expect(admin.getByText(`${person.name} no longer has admin access`)).toBeVisible();
  };
  return { ...person, link: mail.find((item) => item.kind === 'invite')!.link, remove };
}

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto('/admin/login');
  await hydrated(page);
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** From the QR code to the admin; returns the codes. */
async function finishSetUp(page: Page) {
  await expect(title(page, 'Scan the QR code')).toBeFocused();
  await page.getByLabel('Code', { exact: true }).last().fill(SAMPLE_TOTP_CODE);
  await page.getByRole('button', { name: 'Turn on 2-step login' }).click();
  await expect(title(page, 'Save your backup codes')).toBeFocused();
  return page.getByRole('list', { name: 'Backup codes' }).getByRole('listitem').allTextContents();
}

test('a new super admin sets up 2-step login, then replaces the authenticator with a backup code', async ({
  page,
  browser,
}) => {
  test.slow();
  const boss = await inviteSuperAdmin(browser);
  await page.goto(boss.link);
  await hydrated(page);
  await page.getByLabel('New password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(title(page, 'Password saved')).toBeVisible();

  // The first authenticator.
  await signIn(page, boss.email);
  await expect(page).toHaveURL(/\/admin\/login\/two-step$/);
  await expect(title(page, 'Set up 2-step login')).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
  await hydrated(page);
  await page.getByRole('button', { name: 'Show the QR code' }).click();
  await expect(page.getByRole('img', { name: 'QR code for your authenticator app' })).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
  await page.getByLabel('Code', { exact: true }).last().fill('000000');
  await page.getByRole('button', { name: 'Turn on 2-step login' }).click();
  await expect(page.getByText("That code didn't work.")).toBeVisible();
  await page.getByLabel('Code', { exact: true }).last().fill(SAMPLE_TOTP_CODE);
  await page.getByRole('button', { name: 'Turn on 2-step login' }).click();
  await expect(title(page, 'Save your backup codes')).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
  await expect(page).toHaveTitle(/2-step login/);
  const codes = await page
    .getByRole('list', { name: 'Backup codes' })
    .getByRole('listitem')
    .allTextContents();
  expect(codes).toHaveLength(10);
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download' }).click();
  expect((await download).suggestedFilename()).toBe('eestec-mk-backup-codes.txt');
  const toAdmin = page.getByRole('button', { name: 'Go to the admin' });
  await expect(toAdmin).toBeDisabled();
  await page.getByText('I saved these codes').click();
  await toAdmin.click();
  await expect(page).toHaveURL(/\/admin$/);

  // A backup code signs in and offers a new authenticator.
  await signIn(page, boss.email);
  await page.getByRole('button', { name: 'Use a backup code instead' }).click();
  await page.getByLabel('Backup code').fill(codes[0]!.toUpperCase());
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(title(page, 'You are signed in with a backup code')).toBeVisible();
  await expect(page.getByText('You have 9 codes left.')).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
  await hydrated(page);
  await page.getByRole('button', { name: 'Set up a new authenticator app' }).click();
  await expect(title(page, 'Scan the QR code')).toBeVisible();

  // Left half-way: the password alone is not enough, the same code neither.
  await signIn(page, boss.email);
  await expect(page.getByText('Your authenticator app was removed')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Use the authenticator app instead' })).toHaveCount(0);
  await page.getByLabel('Backup code').fill(codes[0]!);
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByText("That backup code didn't work.")).toBeVisible();
  await page.getByLabel('Backup code').fill(codes[1]!);
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByText('You have 8 codes left.')).toBeVisible();
  await hydrated(page);
  await page.getByRole('button', { name: 'Set up a new authenticator app' }).click();
  const fresh = await finishSetUp(page);
  expect(fresh.filter((code) => codes.includes(code))).toEqual([]);

  await boss.remove();
});

test('the 2-step page is closed without the password step', async ({ page }) => {
  await page.goto('/admin/login/two-step');
  await expect(page).toHaveURL(/\/admin\/login$/);
});
