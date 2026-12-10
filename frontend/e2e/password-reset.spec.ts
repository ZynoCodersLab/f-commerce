import { expect, test, type Page } from '@playwright/test';

// E2E for self serve password reset (spec 0014).
// Requires frontend running on :3000; intercepts /api/auth/password-reset/** at the HTTP boundary.
// Covers AC-1, AC-5, AC-6, AC-7, AC-8, AC-9, AC-11, AC-12, AC-13, AC-15, AC-17, AC-18.
// Run with: npm run e2e --workspace @f-commerce/frontend -- e2e/password-reset.spec.ts

test.use({ baseURL: 'http://localhost:3000' });

const VALID_TOKEN = 'abcDEF0123456789-_abcDEF0123456789-_abcDEF0';

async function clearBrowserState(page: Page) {
  await page.context().clearCookies();
  await page.goto('/login');
  await page.evaluate(() => {
    window.localStorage.clear();
  });
}

test.describe('password reset flow', () => {
  test.beforeEach(async ({ page }) => {
    await clearBrowserState(page);
  });

  test('navigates from login, sends reset request without auth headers, and shows Check your email (AC-1, AC-13, AC-15, AC-17)', async ({
    page,
  }) => {
    const forgotLink = page.getByRole('link', { name: 'Forgot password?' });
    await expect(forgotLink).toBeVisible();
    await expect(forgotLink).toHaveAttribute('href', '/forgot-password');

    await page.getByRole('button', { name: 'Register' }).click();
    await expect(forgotLink).toBeHidden();

    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(forgotLink).toBeVisible();
    await forgotLink.click();
    await page.waitForURL('**/forgot-password');

    const response = await page.goto('/forgot-password');
    expect(response).not.toBeNull();
    const headers = response!.headers();
    expect(headers['cache-control']).toBe('no-store');
    expect(headers['referrer-policy']).toBe('no-referrer');
    expect(headers['x-robots-tag']).toBe('noindex, nofollow');
    await expect(page).toHaveTitle('Reset your password · F Commerce');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/i);

    await page.evaluate(() => {
      window.localStorage.setItem('accessToken', 'stale-token');
      window.localStorage.setItem('businessId', 'biz-1');
    });

    let seenBody: unknown = null;
    let seenAuthHeader: string | undefined;
    let seenBusinessHeader: string | undefined;

    await page.route('**/api/auth/password-reset/request', async (route) => {
      const reqHeaders = route.request().headers();
      seenAuthHeader = reqHeaders.authorization;
      seenBusinessHeader = reqHeaders['x-business-id'];
      seenBody = route.request().postDataJSON();
      await route.fulfill({
        status: 202,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'If an account exists for this email, we sent a link.' }),
      });
    });

    await page.getByLabel('Email').fill('  Owner@Example.COM  ');
    await page.getByRole('button', { name: 'Send reset link' }).click();

    const sentHeading = page.getByRole('heading', { name: 'Check your email' });
    await expect(sentHeading).toBeVisible();
    await expect(sentHeading).toBeFocused();
    await expect(page.getByText('Owner@Example.COM')).toBeVisible();
    await expect(page.getByText(/The link works for 1 hour\./)).toBeVisible();
    await expect(page.getByRole('button', { name: /Send again in \d+s/i })).toBeDisabled();
    await expect(page.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute(
      'href',
      '/login',
    );

    expect(seenAuthHeader).toBeUndefined();
    expect(seenBusinessHeader).toBeUndefined();
    expect(seenBody).toEqual({ email: 'owner@example.com' });
  });

  test('handles inline email validation, 429 rate limit, and 503 unavailability on forgot password (AC-11, AC-12, AC-17)', async ({
    page,
  }) => {
    await page.goto('/forgot-password');

    const emailInput = page.getByLabel('Email');
    await emailInput.fill('not-an-email');
    await page.getByRole('button', { name: 'Send reset link' }).click();

    await expect(emailInput).toHaveAttribute('aria-invalid', 'true');
    await expect(emailInput).toBeFocused();

    await emailInput.fill('owner@example.com');

    await page.route('**/api/auth/password-reset/request', async (route) => {
      await route.fulfill({
        status: 429,
        contentType: 'application/json',
        body: JSON.stringify({
          error: 'RATE_LIMITED',
          message: 'Too many attempts. Try again later.',
        }),
      });
    });

    await page.getByRole('button', { name: 'Send reset link' }).click();
    const alert = page.locator('#forgot-password-error');
    const alertBox = page.locator('main [tabindex="-1"]').filter({ has: alert });
    await expect(alert).toHaveText('Too many attempts. Try again later.');
    await expect(alertBox).toBeFocused();

    await page.unroute('**/api/auth/password-reset/request');
    await page.route('**/api/auth/password-reset/request', async (route) => {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({
          error: 'PASSWORD_RESET_UNAVAILABLE',
          message: 'We could not send the email right now. Try again in a minute.',
        }),
      });
    });

    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expect(alert).toHaveText('We could not send the email right now. Try again in a minute.');
    await expect(alertBox).toBeFocused();
  });

  test('verifies token without headers, strips hash, validates password, confirms, clears auth, and shows soft navigation banner (AC-7, AC-8, AC-9, AC-15, AC-17, AC-18)', async ({
    page,
  }) => {
    await page.evaluate(() => {
      window.localStorage.setItem('accessToken', 'stale-token');
      window.localStorage.setItem('businessId', 'biz-1');
    });

    let verifyCalls = 0;
    let verifyAuthHeader: string | undefined;
    let verifyBusinessHeader: string | undefined;
    let confirmBody: unknown = null;

    await page.route('**/api/auth/password-reset/verify', async (route) => {
      verifyCalls += 1;
      const reqHeaders = route.request().headers();
      verifyAuthHeader = reqHeaders.authorization;
      verifyBusinessHeader = reqHeaders['x-business-id'];
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          email: 'owner@example.com',
          expiresAt: '2026-12-08T11:00:00.000Z',
        }),
      });
    });

    await page.route('**/api/auth/password-reset/confirm', async (route) => {
      confirmBody = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true }),
      });
    });

    const response = await page.goto(`/reset-password#${VALID_TOKEN}`);
    expect(response).not.toBeNull();
    const headers = response!.headers();
    expect(headers['cache-control']).toBe('no-store');
    expect(headers['referrer-policy']).toBe('no-referrer');
    expect(headers['x-robots-tag']).toBe('noindex, nofollow');
    await expect(page).toHaveTitle('Choose a new password · F Commerce');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/i);

    await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
    await expect(page.getByText('for owner@example.com')).toBeVisible();
    expect(await page.evaluate(() => window.location.hash)).toBe('');
    expect(verifyCalls).toBe(1);
    expect(verifyAuthHeader).toBeUndefined();
    expect(verifyBusinessHeader).toBeUndefined();

    const passwordInput = page.getByLabel('New password');
    await expect(passwordInput).toHaveAttribute('type', 'password');
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(passwordInput).toHaveAttribute('type', 'text');
    const hideBtn = page.getByRole('button', { name: 'Hide password' });
    await expect(hideBtn).toHaveAttribute('aria-pressed', 'true');
    await hideBtn.click();
    await expect(passwordInput).toHaveAttribute('type', 'password');

    // Paste or fill 129 characters without browser truncation.
    await passwordInput.fill('a'.repeat(129));
    expect((await passwordInput.inputValue()).length).toBe(129);
    await page.getByRole('button', { name: 'Save new password' }).click();
    await expect(page.getByText(/at most 128 characters/i)).toBeVisible();
    await expect(passwordInput).toBeFocused();

    await passwordInput.fill('brand-new-password-123');
    await page.getByRole('button', { name: 'Save new password' }).click();

    await page.waitForURL('**/login?reset=success');
    await expect(page.getByText('Password updated. Sign in with your new password.')).toBeVisible();
    expect(await page.evaluate(() => window.localStorage.getItem('accessToken'))).toBeNull();
    expect(confirmBody).toEqual({ token: VALID_TOKEN, password: 'brand-new-password-123' });

    await page.getByRole('button', { name: 'Register' }).click();
    await expect(page.getByText('Password updated. Sign in with your new password.')).toBeHidden();

    await page.reload();
    await expect(page.getByText('Password updated. Sign in with your new password.')).toBeVisible();
  });

  test('shows invalid link screen for missing or rejected tokens and retries verify after transient error (AC-5, AC-6, AC-7, AC-17)', async ({
    page,
  }) => {
    await page.goto('/reset-password');
    await expect(page.getByRole('heading', { name: 'This link is no longer valid' })).toBeVisible();
    await expect(page.getByText('Reset links work once and expire after 1 hour.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Request a new link' })).toHaveAttribute(
      'href',
      '/forgot-password',
    );

    let attempt = 0;
    await page.route('**/api/auth/password-reset/verify', async (route) => {
      attempt += 1;
      if (attempt === 1) {
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            error: 'PASSWORD_RESET_UNAVAILABLE',
            message: 'We could not send the email right now. Try again in a minute.',
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          email: 'owner@example.com',
          expiresAt: '2026-12-08T11:00:00.000Z',
        }),
      });
    });

    await page.goto('/login');
    await page.goto(`/reset-password#${VALID_TOKEN}`);
    await expect(page.getByRole('heading', { name: 'Could not check your link' })).toBeVisible();
    expect(await page.evaluate(() => window.location.hash)).toBe('');

    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();

    await page.route('**/api/auth/password-reset/confirm', async (route) => {
      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({
          error: 'RESET_LINK_INVALID',
          message: 'This link is no longer valid.',
        }),
      });
    });

    await page.getByLabel('New password').fill('brand-new-password-123');
    await page.getByRole('button', { name: 'Save new password' }).click();
    await expect(page.getByRole('heading', { name: 'This link is no longer valid' })).toBeVisible();
  });

  test('supports keyboard focus, 44px touch targets, theme switching, and zero horizontal overflow at 375px and desktop (AC-17)', async ({
    page,
  }) => {
    await page.route('**/api/auth/password-reset/verify', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          email: 'owner@example.com',
          expiresAt: '2026-12-08T11:00:00.000Z',
        }),
      });
    });

    const assertLayoutChecks = async (url: string) => {
      await page.goto(url);
      await page.waitForLoadState('networkidle');

      for (const theme of ['light', 'dark'] as const) {
        const currentTheme = await page.evaluate(() => document.documentElement.dataset.theme);
        if (currentTheme !== theme) {
          await page.getByRole('button', { name: /use (dark|light) theme/i }).click();
        }

        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
        );
        expect(overflow, `${url} overflow in ${theme} theme`).toBe(false);
      }

      const targetHeights = await page
        .locator('main button:visible, main a:visible, main input:visible')
        .evaluateAll((elements) =>
          elements.map((el) => ({
            text: (el.textContent || el.getAttribute('aria-label') || el.tagName).trim(),
            height: el.getBoundingClientRect().height,
          })),
        );

      for (const item of targetHeights) {
        expect(item.height, `${url} control ${item.text}`).toBeGreaterThanOrEqual(43.5);
      }
    };

    await assertLayoutChecks('/forgot-password');
    await page.keyboard.press('Tab');
    await expect(page.locator(':focus')).toBeVisible();

    await page.setViewportSize({ width: 375, height: 812 });
    await assertLayoutChecks('/forgot-password');
    await assertLayoutChecks(`/reset-password#${VALID_TOKEN}`);
    await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
  });
});
