import { expect, test } from '@playwright/test';

// M1-05 smoke test: every tab opens on a mobile viewport and the demo marker is visible.
const TABS = [
  ['Today', '/'],
  ['Plan', '/plan'],
  ['Shop', '/shop'],
  ['Progress', '/progress'],
  ['Family', '/family'],
] as const;

test('each tab opens and shows the synthetic-data marker', async ({ page }) => {
  await page.goto('/');
  for (const [label, path] of TABS) {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: label }).click();
    await expect(page).toHaveURL(new RegExp(`${path === '/' ? '/$' : path}$`));
    await expect(page.getByRole('heading', { level: 1, name: label })).toBeVisible();
    await expect(page.getByTestId('demo-banner')).toBeVisible();
    await expect(page.getByRole('link', { name: label })).toHaveAttribute('aria-current', 'page');
  }
});
