import { expect, test } from '@playwright/test';

test.describe('seller console foundation', () => {
  test('serves the public marketing home at root and guards signed out dashboard visitors', async ({
    page,
    request,
  }) => {
    const response = await request.get('/', { maxRedirects: 0 });
    expect(response.status()).toBe(200);

    await page.goto('/');
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.getByRole('link', { name: /start free/i }).first()).toBeVisible();

    await page.goto('/dashboard');
    await page.waitForURL(/\/login$/, { timeout: 15_000 });
    await expect(page.getByRole('button', { name: /^sign in$/i })).toBeVisible();
  });
});
