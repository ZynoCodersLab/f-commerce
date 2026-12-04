import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

// E2E for the live seller dashboard (spec 0012).
// Requires the dev stack: backend on :4000, frontend on :3000, PostgreSQL running.
// Covers AC-1 to AC-19 on desktop and mobile projects.

test.use({ baseURL: 'http://localhost:3000' });

const PASSWORD = 'password123';

async function registerAndOnboard(
  apiRequest: APIRequestContext,
  label: string,
  options: { currency?: string; timezone?: string } = {},
) {
  const email = `dash-${label}-${randomUUID().slice(0, 8)}@example.com`;
  const businessName = `Dashboard ${label} Co`;

  const regRes = await apiRequest.post('/api/auth/register', {
    data: { email, password: PASSWORD, name: `Seller ${label}`, businessName },
  });
  expect(regRes.ok()).toBe(true);
  const regData = await regRes.json();
  const payload = JSON.parse(
    Buffer.from(regData.accessToken.split('.')[1], 'base64').toString('utf8'),
  ) as { memberships?: { businessId: string }[] };
  const businessId = payload.memberships?.[0]?.businessId ?? regData.businessId;
  const headers = {
    Authorization: `Bearer ${regData.accessToken}`,
    'x-business-id': businessId,
  };

  const onboardRes = await apiRequest.put('/api/business/onboarding', {
    data: {
      name: businessName,
      currency: options.currency ?? 'BDT',
      timezone: options.timezone ?? 'Asia/Dhaka',
      address: { street: '10 Desk Road', city: 'Dhaka', country: 'Bangladesh' },
    },
    headers,
  });
  expect(onboardRes.ok()).toBe(true);

  return { accessToken: regData.accessToken as string, businessId: businessId as string, headers };
}

async function setAuthState(page: Page, accessToken: string, businessId: string) {
  await page.addInitScript(
    (auth) => {
      window.localStorage.setItem('accessToken', auth.accessToken);
      window.localStorage.setItem('businessId', auth.businessId);
    },
    { accessToken, businessId },
  );
}

test.describe('live seller dashboard', () => {
  test.beforeEach(async ({ page }) => {
    await page.context().clearCookies();
  });

  test('new business sees getting started above headline cards, zero states, and working ?new=1 quick actions', async ({
    page,
    request: apiRequest,
  }, testInfo) => {
    const { accessToken, businessId } = await registerAndOnboard(apiRequest, 'empty');
    await setAuthState(page, accessToken, businessId);

    // `/` answers 307 temporary redirect to `/dashboard`.
    const rootRes = await apiRequest.get('/', { maxRedirects: 0 });
    expect(rootRes.status()).toBe(307);
    expect(rootRes.headers().location).toMatch(/\/dashboard$/);

    await page.goto('/dashboard');

    await expect(page.getByRole('heading', { name: 'Dashboard', level: 2 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Getting started', level: 3 })).toBeVisible();
    await expect(page.getByText('No stock alerts')).toBeVisible();
    await expect(page.getByText('No orders yet')).toBeVisible();
    await expect(page.getByText(/keep today moving/i)).toHaveCount(0);

    // Heading hierarchy, live time-of-day greeting for the signed-in user (no Maya or business name), and desktop More menu (no duplicate Payments).
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toContainText(
      /Good (morning|afternoon|evening), Seller empty/,
    );
    await expect(page.locator('h1')).not.toContainText('Maya');
    await expect(page.locator('h1')).not.toContainText('Dashboard empty Co');
    if (testInfo.project.name === 'desktop') {
      const sidebar = page.getByRole('complementary', { name: 'Sidebar' });
      await expect(sidebar.getByRole('link', { name: 'Payments' })).toBeVisible();
      await sidebar.getByRole('button', { name: 'More' }).click();
      const moreSheet = page.getByRole('dialog', { name: 'More' });
      await expect(moreSheet.getByRole('link', { name: 'Payments' })).toHaveCount(0);
      await expect(moreSheet.getByRole('link', { name: 'Settings' })).toBeVisible();
      await moreSheet.getByRole('button', { name: /close/i }).click();
    } else {
      await page.getByRole('button', { name: /open navigation/i }).click();
      const moreSheet = page.getByRole('dialog', { name: 'More' });
      await expect(moreSheet.getByRole('link', { name: 'Payments' })).toBeVisible();
      await moreSheet.getByRole('button', { name: /close/i }).click();
    }
    const h3Texts = await page.locator('main h3').allTextContents();
    expect(h3Texts).toEqual([
      'Getting started',
      'Summary',
      'Order queue',
      'Money due',
      'Stock',
      'Recent orders',
    ]);

    // Quick action: Add product opens the sheet even with 0 categories and removes `new`.
    const quickActions = page.getByRole('group', { name: 'Quick actions' });
    await quickActions.getByRole('link', { name: 'Add product' }).click();
    await expect(page.getByRole('dialog', { name: 'Add product' })).toBeVisible();
    await expect(page).toHaveURL(/\/products$/);

    // Quick action: Add customer opens the sheet, removes `new`, and does not reopen on refresh (AC-12).
    await page.goto('/dashboard');
    await page
      .getByRole('group', { name: 'Quick actions' })
      .getByRole('link', { name: 'Add customer' })
      .click();
    await expect(page.getByRole('dialog', { name: 'Add customer' })).toBeVisible();
    await expect(page).toHaveURL(/\/customers$/);
    await page.reload();
    await expect(page.getByRole('dialog', { name: 'Add customer' })).toHaveCount(0);

    // Adding an active product while orders stay zero marks step 1 Done (AC-11).
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      'x-business-id': businessId,
    };
    const catRes = await apiRequest.post('/api/categories', {
      headers,
      data: { name: 'Starter' },
    });
    expect(catRes.ok()).toBe(true);
    const categoryId = (await catRes.json()).data.id as string;

    const prodRes = await apiRequest.post('/api/products', {
      headers,
      data: {
        name: 'First Product',
        categoryId,
        price: 500,
        cost: 200,
        stockCount: 10,
      },
    });
    expect(prodRes.ok()).toBe(true);

    await page.goto('/dashboard');
    const gettingStarted = page.getByRole('region', { name: 'Getting started' });
    await expect(gettingStarted.getByText('Done')).toBeVisible();
    await expect(gettingStarted.getByRole('link', { name: /add your first product/i })).toHaveCount(
      0,
    );
    await expect(
      gettingStarted.getByRole('link', { name: /create your first order/i }),
    ).toBeVisible();
  });

  test('populated business renders live metrics, range URL sync, timeout recovery, and 360px phone layout', async ({
    page,
    request: apiRequest,
  }, testInfo) => {
    const { accessToken, businessId, headers } = await registerAndOnboard(apiRequest, 'live');

    // Seed category, products (out of stock, low stock, zero cost), customer, and orders via real API.
    const catRes = await apiRequest.post('/api/categories', {
      headers,
      data: { name: 'Apparel' },
    });
    expect(catRes.ok()).toBe(true);
    const categoryId = (await catRes.json()).data.id as string;

    const outRes = await apiRequest.post('/api/products', {
      headers,
      data: {
        name: 'Silk Scarf',
        categoryId,
        price: 1500,
        cost: 700,
        stockCount: 0,
        lowStockThreshold: 5,
      },
    });
    expect(outRes.ok()).toBe(true);
    const outProductId = (await outRes.json()).data.id as string;

    const lowRes = await apiRequest.post('/api/products', {
      headers,
      data: {
        name: 'Cotton Kurta',
        categoryId,
        price: 2000,
        cost: 0,
        stockCount: 2,
        lowStockThreshold: 5,
      },
    });
    expect(lowRes.ok()).toBe(true);
    const lowProductId = (await lowRes.json()).data.id as string;

    const custRes = await apiRequest.post('/api/customers', {
      headers,
      data: { name: 'Rina Begum', phone: '+8801711000111' },
    });
    expect(custRes.ok()).toBe(true);
    const customerId = (await custRes.json()).data.id as string;

    const orderRes = await apiRequest.post('/api/orders', {
      headers,
      data: {
        customerId,
        source: 'FACEBOOK',
        deliveryFee: 100,
        discount: 0,
        deliveryDeadline: '2020-01-01',
        items: [{ productId: lowProductId, quantity: 2 }],
        initialPayment: { amount: 1500, method: 'CASH' },
      },
    });
    expect(orderRes.ok()).toBe(true);
    const orderData = (await orderRes.json()).data as { id: string; orderNumber: string };

    await setAuthState(page, accessToken, businessId);

    // Unknown range normalizes while preserving unrelated params (AC-13).
    await page.goto('/dashboard?range=year&utm=test');
    await expect(page).toHaveURL(/\/dashboard\?utm=test$/);

    // Getting started disappears once an order exists (AC-11).
    await expect(page.getByRole('heading', { name: 'Getting started' })).toHaveCount(0);

    // Headline metrics (AC-3, AC-4, AC-5, AC-6).
    // Subtotal = 4000, delivery = 100, total = 4100, cash = 1500, gross profit = 4000 - 0 = 4000.
    const summaryRegion = page.getByRole('region', { name: 'Summary' });
    await expect(summaryRegion.getByText('4,100 BDT')).toBeVisible();
    await expect(summaryRegion.getByText('1,500 BDT')).toBeVisible();
    await expect(summaryRegion.getByText('4,000 BDT')).toBeVisible();
    await expect(summaryRegion.getByText('before expenses')).toBeVisible();
    await expect(
      summaryRegion.getByText('1 sold item has no cost set, so profit may be overstated'),
    ).toBeVisible();

    // Order queue, money due, stock alerts, and recent orders (AC-7, AC-8, AC-9, AC-10).
    const queueRegion = page.getByRole('region', { name: 'Order queue' });
    await expect(queueRegion.getByText('Pending')).toBeVisible();
    await expect(queueRegion.getByText('Overdue')).toBeVisible();
    await expect(queueRegion.getByText('1')).toHaveCount(2);

    await expect(page.getByText('2,600 BDT')).toBeVisible();
    await expect(page.getByText('1 order with money due')).toBeVisible();

    const scarfLink = page.getByRole('link', { name: /silk scarf/i });
    await expect(scarfLink).toHaveAttribute('href', `/products/${outProductId}`);

    const orderLink =
      testInfo.project.name === 'desktop'
        ? page.getByRole('table').getByRole('link', { name: orderData.orderNumber })
        : page.locator('article').getByRole('link', { name: orderData.orderNumber });
    await expect(orderLink).toHaveAttribute('href', `/orders/${orderData.id}`);

    // Keyboard operable range switch updates URL (AC-13).
    const last7Btn = page.getByRole('button', { name: 'Last 7 days' });
    await last7Btn.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/range=7d/);
    await expect(last7Btn).toHaveAttribute('aria-pressed', 'true');

    await page.getByRole('button', { name: 'Today' }).click();
    await expect(page).toHaveURL(/\/dashboard\?utm=test$/);

    // Timeout on Refresh keeps last good numbers, shows role="status" warning, and recovers on Retry (AC-15).
    let failRefresh = true;
    await page.route('**/api/dashboard*', async (route) => {
      if (failRefresh) {
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            error: 'DASHBOARD_TIMEOUT',
            message: 'Dashboard took too long to load. Please try again.',
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.getByRole('button', { name: 'Refresh' }).click();
    const statusNotice = page.getByRole('status').filter({ hasText: /could not refresh/i });
    await expect(statusNotice).toBeVisible();
    await expect(summaryRegion.getByText('4,100 BDT')).toBeVisible();

    failRefresh = false;
    await statusNotice.getByRole('button', { name: 'Retry' }).click();
    await expect(statusNotice).toHaveCount(0);
    await expect(summaryRegion.getByText('4,100 BDT')).toBeVisible();

    // Verify interactive target height >= 44px (AC-18) and 360px phone layout & stacking order (AC-18, AC-19).
    const minTargetHeight = await page
      .getByRole('group', { name: 'Date range' })
      .getByRole('button')
      .evaluateAll((els) => Math.min(...els.map((el) => el.getBoundingClientRect().height)));
    expect(minTargetHeight).toBeGreaterThanOrEqual(44);

    if (testInfo.project.name === 'mobile') {
      await page.setViewportSize({ width: 360, height: 800 });
      const h3Texts = await page.locator('main h3').allTextContents();
      expect(h3Texts).toEqual(['Summary', 'Order queue', 'Money due', 'Stock', 'Recent orders']);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow).toBe(false);
    }
  });

  test('recovers from failed first load via Retry and reflects business currency changes (AC-15, AC-18)', async ({
    page,
    request: apiRequest,
  }) => {
    const { accessToken, businessId, headers } = await registerAndOnboard(apiRequest, 'recover', {
      currency: 'USD',
      timezone: 'America/New_York',
    });

    const catRes = await apiRequest.post('/api/categories', {
      headers,
      data: { name: 'Goods' },
    });
    expect(catRes.ok()).toBe(true);
    const categoryId = (await catRes.json()).data.id as string;

    const prodRes = await apiRequest.post('/api/products', {
      headers,
      data: { name: 'Bag', categoryId, price: 2500, cost: 1000, stockCount: 10 },
    });
    expect(prodRes.ok()).toBe(true);
    const productId = (await prodRes.json()).data.id as string;

    const custRes = await apiRequest.post('/api/customers', {
      headers,
      data: { name: 'Samira Ali', phone: '+12125550111' },
    });
    expect(custRes.ok()).toBe(true);
    const customerId = (await custRes.json()).data.id as string;

    const orderRes = await apiRequest.post('/api/orders', {
      headers,
      data: {
        customerId,
        source: 'FACEBOOK',
        deliveryFee: 0,
        discount: 0,
        items: [{ productId, quantity: 1 }],
      },
    });
    expect(orderRes.ok()).toBe(true);

    await setAuthState(page, accessToken, businessId);

    let failFirst = true;
    await page.route('**/api/dashboard*', async (route) => {
      if (failFirst) {
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            error: 'DASHBOARD_TIMEOUT',
            message: 'Dashboard took too long to load. Please try again.',
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto('/dashboard');
    const errorAlert = page.getByRole('main').getByRole('alert');
    await expect(errorAlert).toContainText('Dashboard took too long to load.');
    await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();

    failFirst = false;
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(
      page.getByRole('region', { name: 'Summary' }).getByText('2,500 USD'),
    ).toBeVisible();
  });
});
