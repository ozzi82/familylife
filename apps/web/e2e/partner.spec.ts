import { expect, test, type Page } from '@playwright/test';

// M1-16 / M1-32 / T-SEC-025: two adults in one household; private answers stay private.
async function signInAsNewPerson(page: Page) {
  await page.goto('/sign-in');
  await page.getByRole('button', { name: 'Start as a new demo person' }).click();
  await expect(page).toHaveURL(/\/family$/);
}

async function answerOwnQuestions(page: Page, status: string, allergen?: string) {
  await page
    .getByRole('link', { name: /Answer safety questions|Review my answers/ })
    .first()
    .click();
  await page.getByLabel(status).check();
  if (allergen) await page.getByLabel(allergen).check();
  await page.getByLabel(/I confirm these answers are accurate/).check();
  await page.getByRole('button', { name: 'Save answers' }).click();
  await expect(page.getByRole('status')).toHaveText('Answers saved.');
}

test('a partner joins with an invitation; their allergy blocks planning without revealing why', async ({
  browser,
}) => {
  const owner = await (await browser.newContext()).newPage();
  const partner = await (await browser.newContext()).newPage();

  await signInAsNewPerson(owner);
  await owner.getByLabel('Household name').fill('E2E two-adult household');
  await owner.getByLabel('I have read this notice').check();
  await owner.getByRole('button', { name: 'Create household' }).click();
  await answerOwnQuestions(owner, 'No known or suspected food allergies');

  await owner.getByText('Invite another adult').click();
  await owner.getByRole('button', { name: 'Create an invitation code' }).click();
  const code = (await owner.getByTestId('invitation-code').textContent())!.trim();
  expect(code).toMatch(/^[0-9A-F]{5}(-[0-9A-F]{5}){3}$/);

  await signInAsNewPerson(partner);
  await partner.getByLabel('Invitation code').fill('WRONG-CODE0-00000-00000');
  await partner.getByRole('button', { name: 'Join household' }).click();
  await expect(partner.locator('main').getByRole('alert')).toContainText('did not work');

  await partner.getByLabel('Invitation code').fill(code.toLowerCase());
  await partner.getByRole('button', { name: 'Join household' }).click();
  await expect(partner.getByText('E2E two-adult household')).toBeVisible();
  await expect(partner.getByText('Only the household owner can invite adults.')).toBeVisible();

  // The partner has not answered yet: planning is off for everyone.
  await owner.reload();
  await expect(owner.getByTestId('eligibility-outcome')).toContainText('off');

  // The partner reports a sesame allergy.
  await partner.getByLabel('I have read this notice').check();
  await partner.getByRole('button', { name: 'Acknowledge' }).click();
  await answerOwnQuestions(partner, 'Yes, a known food allergy', 'Sesame');
  await expect(partner.getByText('A food allergy was reported.')).toBeVisible();

  // The owner sees planning is off and a neutral line, never the allergy.
  await owner.reload();
  await expect(owner.getByTestId('eligibility-outcome')).toContainText('off');
  await expect(owner.getByText(/Their answers keep automatic planning off/)).toBeVisible();
  const ownerText = await owner.locator('main').innerText();
  expect(ownerText).not.toMatch(/sesame|food allergy was reported/i);

  // The code cannot be used twice.
  const third = await (await browser.newContext()).newPage();
  await signInAsNewPerson(third);
  await third.getByLabel('Invitation code').fill(code);
  await third.getByRole('button', { name: 'Join household' }).click();
  await expect(third.locator('main').getByRole('alert')).toContainText('did not work');
});
