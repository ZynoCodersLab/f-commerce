import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

// E2E for owner name on registration and existing owner confirmation (spec 0013).
// Requires the dev stack: backend on :4000, frontend on :3000, PostgreSQL running.
// Covers AC-1, AC-3, AC-6, AC-7, AC-9, AC-10, AC-11, AC-12 on desktop and mobile.

test.use({ baseURL: 'http://localhost:3000' });

const PASSWORD = 'password123';

async function setAuthState(page: Page, accessToken: string, businessId: string) {
  await page.addInitScript(
    (auth) => {
      window.localStorage.setItem('accessToken', auth.accessToken);
      window.localStorage.setItem('businessId', auth.businessId);
    },
    { accessToken, businessId },
  );
}

async function createUnconfirmedOwner(
  apiRequest: APIRequestContext,
  prefix: string,
  businessName: string,
) {
  const email = `${prefix}-${randomUUID().slice(0, 8)}@example.com`;
  const initialName = email.split('@')[0];

  // Dev OAuth registration creates an active OWNER with name_confirmed_at = NULL.
  const oauthRes = await apiRequest.post('/api/auth/oauth/google', {
    data: { email, name: initialName, providerId: `e2e-${randomUUID()}` },
  });
  expect(oauthRes.ok()).toBe(true);
  const oauthData = await oauthRes.json();
  const accessToken = oauthData.accessToken as string;
  const businessId = oauthData.businessId as string;

  const headers = {
    Authorization: `Bearer ${accessToken}`,
    'x-business-id': businessId,
  };

  const onboardRes = await apiRequest.put('/api/business/onboarding', {
    data: {
      name: businessName,
      currency: 'BDT',
      timezone: 'Asia/Dhaka',
      address: { street: '10 Desk Road', city: 'Dhaka', country: 'Bangladesh' },
    },
    headers,
  });
  expect(onboardRes.ok()).toBe(true);

  const meRes = await apiRequest.get('/api/business/me', { headers });
  expect(meRes.ok()).toBe(true);
  const meBody = await meRes.json();
  expect(meBody.data.needsNameConfirmation).toBe(true);

  return { accessToken, businessId, initialName, headers };
}

test.describe('owner name registration and confirmation', () => {
  test.beforeEach(async ({ page }) => {
    await page.context().clearCookies();
  });

  test('registers a new owner with trimmed name, welcomes business on onboarding, and skips shell banner on dashboard', async ({
    page,
    request: apiRequest,
  }) => {
    const email = `owner-reg-${randomUUID().slice(0, 8)}@example.com`;

    await page.goto('/login');
    await page.getByRole('button', { name: /^register$/i }).click();
    await expect(page.getByRole('heading', { name: /create your account/i })).toBeVisible();

    // Client validation rejects whitespace-only owner name and focuses Your name
    await page.getByLabel('Business name').fill('  Maya Traders  ');
    await page.getByLabel('Your name').fill('   ');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: /^create account$/i }).click();

    await expect(page.getByText('Name is required')).toBeVisible();
    await expect(page.getByLabel('Your name')).toBeFocused();
    await expect(page.getByLabel('Your name')).toHaveAttribute('aria-invalid', 'true');

    // Fill real name with surrounding spaces and register
    await page.getByLabel('Your name').fill('  Farhana Rahman  ');
    await page.getByRole('button', { name: /^create account$/i }).click();

    await page.waitForURL(/\/onboarding$/, { timeout: 15_000 });
    await expect(page.getByText('Maya Traders')).toBeVisible();

    // Read session stored by /login and complete onboarding via API
    const session = await page.evaluate(() => ({
      accessToken: window.localStorage.getItem('accessToken'),
      businessId: window.localStorage.getItem('businessId'),
    }));
    expect(session.accessToken).toBeTruthy();
    expect(session.businessId).toBeTruthy();

    const headers = {
      Authorization: `Bearer ${session.accessToken}`,
      'x-business-id': session.businessId!,
    };

    const authMeRes = await apiRequest.get('/api/auth/me', {
      headers: { Authorization: `Bearer ${session.accessToken}` },
    });
    expect(authMeRes.ok()).toBe(true);
    const authMeBody = await authMeRes.json();
    expect(authMeBody.user.name).toBe('Farhana Rahman');
    expect(authMeBody.user.nameConfirmedAt).toBeTruthy();

    const onboardRes = await apiRequest.put('/api/business/onboarding', {
      data: {
        name: 'Maya Traders',
        currency: 'BDT',
        timezone: 'Asia/Dhaka',
        address: { street: '10 Desk Road', city: 'Dhaka', country: 'Bangladesh' },
      },
      headers,
    });
    expect(onboardRes.ok()).toBe(true);

    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { name: 'Dashboard', level: 2 })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Farhana Rahman');
    await expect(page.getByRole('region', { name: 'Confirm your display name' })).toBeHidden();
  });

  test('unconfirmed owner can save a Unicode real name through the shell banner and stays confirmed across reload', async ({
    page,
    request: apiRequest,
  }) => {
    const { accessToken, businessId, initialName } = await createUnconfirmedOwner(
      apiRequest,
      'legacy-save',
      'Legacy Save Co',
    );
    await setAuthState(page, accessToken, businessId);

    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { name: 'Dashboard', level: 2 })).toBeVisible();

    const banner = page.getByRole('region', { name: 'Confirm your display name' });
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(initialName);

    const input = banner.getByLabel('Your name');
    await expect(input).toHaveValue('');

    // Client validation blocks blank submit
    await banner.getByRole('button', { name: 'Save' }).click();
    await expect(banner.getByRole('alert')).toHaveText('Name is required');
    await expect(input).toBeFocused();

    // Save Bengali name
    await input.fill('  ফারহানা রহমান  ');
    await banner.getByRole('button', { name: 'Save' }).click();

    await expect(banner).toBeHidden();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('ফারহানা রহমান');

    // Persists across full reload
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('ফারহানা রহমান');
    await expect(page.getByRole('region', { name: 'Confirm your display name' })).toBeHidden();
  });

  test('unconfirmed owner can confirm via Keep current name and stays confirmed across reload', async ({
    page,
    request: apiRequest,
  }) => {
    const { accessToken, businessId, initialName } = await createUnconfirmedOwner(
      apiRequest,
      'legacy-keep',
      'Legacy Keep Co',
    );
    await setAuthState(page, accessToken, businessId);

    await page.goto('/dashboard');
    const banner = page.getByRole('region', { name: 'Confirm your display name' });
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(initialName);

    await banner.getByRole('button', { name: 'Keep current name' }).click();

    await expect(banner).toBeHidden();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(initialName);

    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(initialName);
    await expect(page.getByRole('region', { name: 'Confirm your display name' })).toBeHidden();
  });
});
