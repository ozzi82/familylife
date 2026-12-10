import { expect, test } from '@playwright/test';

// M1 onboarding slice (local stand-in sign-in): household, own screening, child, gate outcome.
// Needs the database and AUTH_PROVIDER=local_stub (docs/deploy/LOCAL.md; CI sets both).
test('a new demo person sets up a household and sees the eligibility gate react', async ({
  page,
}) => {
  await page.goto('/sign-in');
  await page.getByRole('button', { name: 'Start as a new demo person' }).click();
  await expect(page).toHaveURL(/\/family$/);

  await page.getByLabel('Household name').fill('E2E synthetic household');
  await page.getByLabel('I have read this notice').check();
  await page.getByRole('button', { name: 'Create household' }).click();

  const outcome = page.getByTestId('eligibility-outcome');
  await expect(outcome).toContainText('Automatic meal planning is off');
  await expect(page.getByText('The safety questions have not been answered yet.')).toBeVisible();

  await page.getByRole('link', { name: 'Answer safety questions' }).click();
  await page.getByLabel('No known or suspected food allergies').check();
  await page.getByLabel(/I confirm these answers are accurate/).check();
  await page.getByRole('button', { name: 'Save answers' }).click();
  await expect(page.getByRole('status')).toHaveText('Answers saved.');
  await expect(outcome).toContainText('meets the conditions');
  await expect(outcome).toContainText('does not mean any food is safe');

  await page.getByText('Add a child').click();
  await page.getByLabel('Nickname').fill('Kid E2E');
  await page.getByLabel('Age range').selectOption('4-8');
  await page.getByRole('button', { name: 'Add child' }).click();
  await expect(outcome).toContainText('Automatic meal planning is off');
  await expect(page.getByText('Answers need confirming again', { exact: true })).toBeVisible();
  await expect(page.getByText(/needs a pediatric review first/)).toBeVisible();
});

test('a declared allergy keeps automatic planning off', async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByRole('button', { name: 'Start as a new demo person' }).click();
  await page.getByLabel('Household name').fill('E2E allergy household');
  await page.getByLabel('I have read this notice').check();
  await page.getByRole('button', { name: 'Create household' }).click();

  await page.getByRole('link', { name: 'Answer safety questions' }).click();
  await page.getByLabel('Yes, a known food allergy').check();
  await page.getByLabel('Sesame').check();
  await page.getByLabel(/I confirm these answers are accurate/).check();
  await page.getByRole('button', { name: 'Save answers' }).click();

  await expect(page.getByTestId('eligibility-outcome')).toContainText(
    'Automatic meal planning is off',
  );
  await expect(page.getByText('A food allergy was reported.')).toBeVisible();
});

test('family pages require sign-in', async ({ page }) => {
  await page.goto('/family/screening/me');
  await expect(page).toHaveURL(/\/sign-in$/);
});
