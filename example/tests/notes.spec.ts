import { test, expect } from '@playwright/test';

test('user can view existing notes and add a new one', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByText('Read the README')).toBeVisible();

  await page.getByLabel('New note').fill('Buy milk');
  await page.getByRole('button', { name: 'Add' }).click();

  await expect(page.getByText('Buy milk')).toBeVisible();
});
