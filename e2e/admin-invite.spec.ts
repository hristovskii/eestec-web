import { type Browser, expect, type Page, test } from '@playwright/test';

import { seriousViolations, settled } from './support/axe';
import { PORT } from './support/servers';

// Accepting an invite to the admin (M21d): the e-mail's link, a password, the first sign-in; and a link that no longer
// works. Every test invites a person of its own and removes them again; the e-mails come from the mock mailbox.

const PASSWORD = 'lake-ohrid-2026';

async function boss(browser: Browser) {
  const context = await browser.newContext();
  await context.addCookies([
    { name: 'eestec_mock_persona', value: 'super-admin', url: `http://localhost:${PORT}` },
  ]);
  const page = await context.newPage();
  await page.goto('/admin/users');
  return page;
}

async function invite(admin: Page) {
  const tag = crypto.randomUUID().slice(0, 6);
  const person = { name: `Guest ${tag}`, email: `guest-${tag}@example.com` };
  await admin.getByRole('button', { name: 'Invite admin' }).click();
  const dialog = admin.getByRole('dialog', { name: 'Invite an admin' });
  await dialog.getByLabel('Name').fill(person.name);
  await dialog.getByLabel('E-mail').fill(person.email);
  await dialog.getByLabel('Role').selectOption('editor');
  await dialog.getByRole('button', { name: 'Send invite' }).click();
  await expect(admin.getByText(`Invite sent to ${person.email}`)).toBeVisible();
  return person;
}

async function remove(admin: Page, name: string) {
  await admin.goto('/admin/users');
  await admin
    .getByRole('button', { name: `More actions for ${name}` })
    .locator('visible=true')
    .click();
  await admin.getByRole('menuitem', { name: 'Remove admin access' }).click();
  await admin
    .getByRole('alertdialog', { name: `Remove admin access for ${name}?` })
    .getByRole('button', { name: 'Remove access' })
    .click();
  await expect(admin.getByText(`${name} no longer has admin access`)).toBeVisible();
}

async function inviteLink(page: Page, email: string) {
  const response = await page.request.get(`/api/dev-mailbox?to=${encodeURIComponent(email)}`);
  const { mail } = (await response.json()) as { mail: { kind: string; link: string }[] };
  return mail.find((item) => item.kind === 'invite')!.link;
}

/** React has taken over the form (before that, a click submits it the old way). */
const hydrated = (page: Page) =>
  page.waitForFunction(() => {
    const form = document.querySelector('form');
    return !!form && Object.keys(form).some((key) => key.startsWith('__reactProps'));
  });

test.describe('admin invite (M21d)', () => {
  test('the link opens "Choose your password", then the person signs in', async ({ page, browser }) => {
    const admin = await boss(browser);
    const person = await invite(admin);

    await page.goto(await inviteLink(page, person.email));
    await expect(page.getByRole('heading', { level: 1, name: 'Choose your password' })).toBeVisible();
    await expect(page.getByText(`For ${person.email}.`)).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
    await hydrated(page);

    const password = page.getByLabel('New password');
    const save = page.getByRole('button', { name: 'Save password' });
    await save.click();
    await expect(page.getByText('Enter a new password')).toBeVisible();
    await password.fill('short');
    await save.click();
    await expect(page.getByText('Use at least 10 characters')).toBeVisible();
    await expect(password).toBeFocused();
    await password.fill(PASSWORD);
    await expect(page.getByText(/^Strength: /)).toBeVisible();
    await save.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Password saved' })).toBeFocused();
    expect(await seriousViolations(page)).toEqual([]);

    await page.getByRole('link', { name: 'Go to sign in' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await hydrated(page);
    await page.getByLabel('E-mail').fill(person.email);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/admin$/);
    await remove(admin, person.name);
  });

  test('a withdrawn, used or made-up link says so and leads to a new one', async ({ page, browser }) => {
    const admin = await boss(browser);
    const person = await invite(admin);
    const link = await inviteLink(page, person.email);
    await remove(admin, person.name);

    for (const address of [link, '/admin/login/set-password?token=nothing', '/admin/login/set-password']) {
      await page.goto(address);
      await expect(page.getByRole('heading', { level: 1, name: 'This link has expired' })).toBeVisible();
    }
    await settled(page.locator('main'));
    expect(await seriousViolations(page)).toEqual([]);
    await page.getByRole('link', { name: 'Send a new link' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Reset your password' })).toBeVisible();
  });
});
