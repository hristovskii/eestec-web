import { expect, type Page, test } from '@playwright/test';

import { seriousViolations } from './support/axe';
import { PORT } from './support/servers';

// Admin › Settings › Sample content (M23c). On mocks the purge is always refused; the real one runs on a database.

async function signInAs(page: Page, persona: 'super-admin' | 'editor') {
  await page
    .context()
    .addCookies([{ name: 'eestec_mock_persona', value: persona, url: `http://localhost:${PORT}` }]);
}

test.describe('sample content (M23c)', () => {
  test('Settings leads to what is left, and nothing can be removed yet', async ({ page }) => {
    await signInAs(page, 'super-admin');
    await page.goto('/admin/settings');
    await page.getByRole('link', { name: 'See what is left' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sample content' })).toBeVisible();

    const required = page.getByRole('region', { name: 'Settings and pages' });
    // Bracketed legal numbers can only be written, never confirmed.
    await expect(required.getByText('Still a placeholder: write the real text')).toBeVisible();
    await expect(required.getByRole('button', { name: 'Keep as it is: Legal information' })).toHaveCount(0);
    await expect(required.getByRole('link', { name: 'Edit: Legal information' })).toHaveAttribute(
      'href',
      '/admin/settings#contact',
    );
    const blocked = page.getByRole('region', { name: 'Real content that still uses sample content' });
    await expect(blocked).toContainText('A page still uses a sample photo or file');
    await expect(blocked.getByRole('link', { name: 'Home page' })).toHaveAttribute(
      'href',
      '/admin/pages/home',
    );
    await expect(page.getByRole('button', { name: 'Remove sample content' })).toBeDisabled();
    expect(await seriousViolations(page)).toEqual([]);
  });

  test('a list can be kept as it is', async ({ page, isMobile }) => {
    test.skip(isMobile, 'changes shared sample data: run once');
    await signInAs(page, 'super-admin');
    await page.goto('/admin/settings/sample-content');
    const keep = page.getByRole('button', { name: 'Keep as it is: Committees on the map' });
    // A retry finds it already kept.
    if (await keep.isVisible()) {
      await keep.click();
      await expect(page.getByText('Kept: Committees on the map')).toBeVisible();
    }
    await expect(keep).toHaveCount(0);
  });

  test('editors have no access (D18)', async ({ page }) => {
    await signInAs(page, 'editor');
    await page.goto('/admin/settings/sample-content');
    await expect(page.getByRole('heading', { name: 'Sample content' })).toHaveCount(0);
  });
});
