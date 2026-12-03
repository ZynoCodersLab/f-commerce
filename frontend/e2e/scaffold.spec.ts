import { expect, test } from '@playwright/test';

test.describe('seller console foundation', () => {
  test('redirects root temporarily to /dashboard and guards signed out visitors', async ({
    page,
    request,
  }) => {
    const response = await request.get('/', { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(response.headers().location).toMatch(/\/dashboard$/);

    await page.goto('/');
    await page.waitForURL(/\/login$/, { timeout: 15_000 });
    await expect(page.getByRole('button', { name: /^sign in$/i })).toBeVisible();
  });
});
