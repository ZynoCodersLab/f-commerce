import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

// E2E for product variant archiving (spec 0011).
// Requires the dev stack: backend on :4000 (with RATE_LIMIT_DISABLED=true),
// frontend on :3000, PostgreSQL running.
// Run with: npm run e2e --workspace @f-commerce/frontend -- e2e/variant-archiving.spec.ts

test.use({ baseURL: 'http://localhost:3000' });

const password = 'password123';

async function signUpOwner(apiRequest: APIRequestContext, timezone = 'Asia/Dhaka') {
  const email = `var-arch-${randomUUID().slice(0, 8)}@example.com`;
  const res = await apiRequest.post('/api/auth/register', {
    data: { email, password, name: 'Owner', businessName: 'Variant E2E Co' },
  });
  expect(res.ok()).toBe(true);
  const data = await res.json();
  const payload = JSON.parse(Buffer.from(data.accessToken.split('.')[1], 'base64').toString());
  const accessToken: string = data.accessToken;
  const businessId: string = payload.memberships?.[0]?.businessId ?? data.businessId;

  const onboardRes = await apiRequest.put('/api/business/onboarding', {
    data: {
      name: 'Variant E2E Co',
      currency: 'BDT',
      timezone,
      address: { street: '10 E2E Road', city: 'Dhaka', country: 'Bangladesh' },
    },
    headers: { Authorization: `Bearer ${accessToken}`, 'x-business-id': businessId },
  });
  expect(onboardRes.ok()).toBe(true);

  return { accessToken, businessId };
}

function as(token: string, businessId: string) {
  return { Authorization: `Bearer ${token}`, 'x-business-id': businessId };
}

async function setAuthState(page: Page, token: string, businessId: string) {
  await page.addInitScript(
    (auth) => {
      window.localStorage.setItem('accessToken', auth.accessToken);
      window.localStorage.setItem('businessId', auth.businessId);
    },
    { accessToken: token, businessId },
  );
}

interface SeededVariantFixture {
  productId: string;
  productName: string;
  customerId: string;
  customerName: string;
  redXlId: string;
  redXlSku: string;
}

async function seedVariantProductAndCustomer(
  apiRequest: APIRequestContext,
  token: string,
  businessId: string,
): Promise<SeededVariantFixture> {
  const headers = as(token, businessId);
  const suffix = randomUUID().slice(0, 6).toUpperCase();

  const catRes = await apiRequest.post('/api/categories', {
    data: { name: `Polos ${suffix}` },
    headers,
  });
  expect(catRes.ok()).toBe(true);
  const categoryId = (await catRes.json()).data.id as string;

  const redXlSku = `POLO-${suffix}-RXL`;
  const productRes = await apiRequest.post('/api/products', {
    data: {
      name: `Cotton Polo ${suffix}`,
      categoryId,
      sku: `POLO-${suffix}`,
      price: 1200,
      lowStockThreshold: 5,
      options: [
        { name: 'Color', values: ['Red', 'Blue'] },
        { name: 'Size', values: ['S', 'XL'] },
      ],
      variants: [
        { combination: { Color: 'Red', Size: 'S' }, sku: `POLO-${suffix}-RS`, stockCount: 8 },
        { combination: { Color: 'Red', Size: 'XL' }, sku: redXlSku, stockCount: 12 },
        { combination: { Color: 'Blue', Size: 'S' }, sku: `POLO-${suffix}-BS`, stockCount: 4 },
        { combination: { Color: 'Blue', Size: 'XL' }, sku: `POLO-${suffix}-BXL`, stockCount: 10 },
      ],
    },
    headers,
  });
  expect(productRes.ok()).toBe(true);
  const prod = (await productRes.json()).data as {
    id: string;
    name: string;
    variants: { id: string; combination: Record<string, string> }[];
  };
  const redXl = prod.variants.find(
    (v) => v.combination.Color === 'Red' && v.combination.Size === 'XL',
  );
  expect(redXl).toBeDefined();

  const digits = randomUUID().replace(/\D/g, '').slice(0, 8).padStart(8, '7');
  const custRes = await apiRequest.post('/api/customers', {
    data: {
      name: 'Variant Buyer',
      phone: `+8801${digits}`,
      address: '42 Green Road',
    },
    headers,
  });
  expect(custRes.ok()).toBe(true);
  const customerId = (await custRes.json()).data.id as string;

  return {
    productId: prod.id,
    productName: prod.name,
    customerId,
    customerName: 'Variant Buyer',
    redXlId: redXl!.id,
    redXlSku,
  };
}

test.describe('product variant archiving (spec 0011)', () => {
  test('archives and restores a variant, excludes it from stock and the new order picker, and supports keyboard use', async ({
    page,
    request: apiRequest,
  }) => {
    const { accessToken, businessId } = await signUpOwner(apiRequest);
    const seeded = await seedVariantProductAndCustomer(apiRequest, accessToken, businessId);
    await setAuthState(page, accessToken, businessId);

    // Product list shows shared count label (AC-15)
    await page.goto('/products');
    await expect(page.getByRole('heading', { level: 1, name: 'Products' })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByText('4 variants').locator('visible=true').first()).toBeVisible();

    // Open product detail
    await page.goto(`/products/${seeded.productId}`);
    await expect(page.getByRole('heading', { level: 1, name: seeded.productName })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByText('4 variants')).toBeVisible();
    await expect(page.getByText('34', { exact: true }).first()).toBeVisible();

    // Archive Red / XL (AC-2, AC-4, AC-12, AC-19)
    const archiveRedXl = page
      .getByRole('button', { name: 'Archive Red / XL' })
      .locator('visible=true');
    await expect(archiveRedXl).toBeVisible();
    await archiveRedXl.click();

    await expect(page.getByText('Variant archived')).toBeVisible();
    await expect(page.getByText('3 variants · 1 archived')).toBeVisible();
    await expect(page.getByText('22', { exact: true }).first()).toBeVisible();
    await expect(
      page.getByText('Archived', { exact: true }).locator('visible=true').first(),
    ).toBeVisible();

    // Verify no horizontal overflow at current viewport (desktop or mobile)
    const overflowAfterArchive = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    );
    expect(overflowAfterArchive).toBe(true);

    // New order picker shows shared count and omits archived Red / XL (AC-15)
    await page.goto('/orders/new');
    await expect(page.getByRole('heading', { level: 1, name: 'Create order' })).toBeVisible({
      timeout: 30_000,
    });
    await page.getByRole('searchbox', { name: /add a product/i }).fill(seeded.productName);
    await expect(page.getByText(/3 variants · 1 archived/)).toBeVisible();
    await page.getByRole('button', { name: 'Add', exact: true }).click();

    const variantSelect = page.getByLabel('Variant');
    await expect(variantSelect).toBeVisible();
    const optionTexts = await variantSelect.locator('option').allTextContents();
    expect(optionTexts).not.toContain('Red / XL');
    expect(optionTexts).toContain('Red / S');
    expect(optionTexts).toContain('Blue / XL');

    // Return to product detail and restore Red / XL with the keyboard (AC-3, AC-19)
    await page.goto(`/products/${seeded.productId}`);
    await expect(page.getByRole('heading', { level: 1, name: seeded.productName })).toBeVisible();
    const restoreRedXl = page
      .getByRole('button', { name: 'Restore Red / XL' })
      .locator('visible=true');
    await expect(restoreRedXl).toBeVisible();
    await restoreRedXl.focus();
    await page.keyboard.press('Enter');

    await expect(page.getByText('Variant restored')).toBeVisible();
    await expect(page.getByText('4 variants')).toBeVisible();
    await expect(page.getByText('34', { exact: true }).first()).toBeVisible();
  });

  test('sets aside ordered variants on edit with warning, expands Set aside hints, brings rows back read only, and keeps archived order lines editable', async ({
    page,
    request: apiRequest,
  }) => {
    const { accessToken, businessId } = await signUpOwner(apiRequest);
    const seeded = await seedVariantProductAndCustomer(apiRequest, accessToken, businessId);
    const headers = as(accessToken, businessId);

    // Seed an order referencing Red / XL
    const orderRes = await apiRequest.post('/api/orders', {
      data: {
        customerId: seeded.customerId,
        source: 'DIRECT',
        items: [{ productId: seeded.productId, variantId: seeded.redXlId, quantity: 1 }],
      },
      headers,
    });
    expect(orderRes.ok()).toBe(true);
    const orderId = (await orderRes.json()).data.id as string;

    await setAuthState(page, accessToken, businessId);
    await page.goto(`/products/${seeded.productId}`);
    await expect(page.getByRole('heading', { level: 1, name: seeded.productName })).toBeVisible({
      timeout: 30_000,
    });

    // Open Edit product and drop Red from Color -> warning counts 1 set aside, 1 deleted (AC-14)
    await page.getByRole('button', { name: 'Edit product' }).click();
    const editDialog = page.getByRole('dialog', { name: 'Edit product' });
    await expect(editDialog).toBeVisible();

    const colorValuesInput = editDialog.locator('#edit-product-option-0-values');
    await colorValuesInput.fill('Blue');

    await expect(
      editDialog.getByText('1 variant with past orders will be set aside, 1 will be deleted'),
    ).toBeVisible();

    await editDialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Product updated')).toBeVisible();
    await expect(page.getByText('2 variants · 1 archived')).toBeVisible();

    // Set aside section starts collapsed; keyboard expands it and shows disabled Restore + hint (AC-13, AC-19)
    const setAsideToggle = page.getByRole('button', { name: /Set aside variants \(1\)/i });
    await expect(setAsideToggle).toBeVisible();
    await expect(setAsideToggle).toHaveAttribute('aria-expanded', 'false');
    await setAsideToggle.focus();
    await page.keyboard.press('Enter');
    await expect(setAsideToggle).toHaveAttribute('aria-expanded', 'true');

    await expect(page.getByText(new RegExp(seeded.redXlSku))).toBeVisible();
    const disabledRestore = page.getByRole('button', { name: 'Restore Red / XL' });
    await expect(disabledRestore).toBeDisabled();
    const hintId = await disabledRestore.getAttribute('aria-describedby');
    expect(hintId).toBeTruthy();
    await expect(page.locator(`#${hintId}`)).toHaveText('Add Red back to Color first');

    // Visit order detail: archived/set-aside variant shows Archived badge and stays editable (AC-10, AC-15, AC-17)
    await page.goto(`/orders/${orderId}`);
    await expect(page.getByText('Red / XL').locator('visible=true').first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      page.getByText('Archived', { exact: true }).locator('visible=true').first(),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Edit order' }).click();
    await expect(page.getByText('Archived', { exact: true }).first()).toBeVisible();
    const qtyInput = page.getByLabel('Quantity').first();
    await qtyInput.fill('2');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Order updated')).toBeVisible();

    // Re-add Red on product edit -> Red / XL returns read-only with saved SKU and stays archived (AC-5, AC-14)
    await page.goto(`/products/${seeded.productId}`);
    await expect(page.getByRole('heading', { level: 1, name: seeded.productName })).toBeVisible();
    await page.getByRole('button', { name: 'Edit product' }).click();
    const reopenDialog = page.getByRole('dialog', { name: 'Edit product' });
    await expect(reopenDialog).toBeVisible();

    await reopenDialog.locator('#edit-product-option-0-values').fill('Red, Blue');
    await expect(
      reopenDialog.getByText('Comes back archived with its saved SKU and stock'),
    ).toBeVisible();
    const returningSkuInput = reopenDialog.locator('#edit-product-variant-1-sku');
    await expect(returningSkuInput).toHaveValue(seeded.redXlSku);
    await expect(returningSkuInput).toBeDisabled();

    await reopenDialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Product updated')).toBeVisible();
    await expect(page.getByText('3 variants · 1 archived')).toBeVisible();
    await expect(page.getByRole('button', { name: /Set aside variants/i })).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Restore Red / XL' }).locator('visible=true'),
    ).toBeVisible();
  });

  // covers spec 0011 AC-2, AC-9, AC-12, AC-15, AC-19: failure paths for LAST_ACTIVE_VARIANT and live order 409 VARIANT_ARCHIVED conflict recovery
  test('blocks archiving the last active variant and recovers when an order variant is archived mid-checkout', async ({
    page,
    request: apiRequest,
  }) => {
    const { accessToken, businessId } = await signUpOwner(apiRequest);
    const seeded = await seedVariantProductAndCustomer(apiRequest, accessToken, businessId);
    const headers = as(accessToken, businessId);

    // Fetch product to archive two variants via API, leaving two active variants (Red / S and Red / XL)
    const prodGet = await apiRequest.get(`/api/products/${seeded.productId}`, { headers });
    expect(prodGet.ok()).toBe(true);
    let prod = (await prodGet.json()).data as {
      version: number;
      variants: { id: string; combination: Record<string, string> }[];
    };
    const blueS = prod.variants.find(
      (v) => v.combination.Color === 'Blue' && v.combination.Size === 'S',
    )!;
    const blueXl = prod.variants.find(
      (v) => v.combination.Color === 'Blue' && v.combination.Size === 'XL',
    )!;
    const redS = prod.variants.find(
      (v) => v.combination.Color === 'Red' && v.combination.Size === 'S',
    )!;

    for (const variant of [blueS, blueXl]) {
      const arch = await apiRequest.post(
        `/api/products/${seeded.productId}/variants/${variant.id}/archive`,
        {
          data: { version: prod.version },
          headers,
        },
      );
      expect(arch.ok()).toBe(true);
      prod = (await arch.json()).data;
    }

    await setAuthState(page, accessToken, businessId);

    // 1. Live order 409 VARIANT_ARCHIVED conflict and recovery (AC-9, AC-15, AC-19)
    await page.goto('/orders/new');
    await expect(page.getByRole('heading', { level: 1, name: 'Create order' })).toBeVisible({
      timeout: 30_000,
    });
    await page.locator('#order-customer-search').fill(seeded.customerName);
    await page
      .getByRole('button', { name: new RegExp(seeded.customerName) })
      .first()
      .click();

    await page.getByRole('searchbox', { name: /add a product/i }).fill(seeded.productName);
    await expect(page.getByText(/2 variants · 2 archived/)).toBeVisible();
    await page.getByRole('button', { name: 'Add', exact: true }).click();

    const variantSelect = page.getByLabel('Variant').first();
    await variantSelect.selectOption(seeded.redXlId);

    // Archive Red / XL out-of-band before submitting the order
    const raceArchive = await apiRequest.post(
      `/api/products/${seeded.productId}/variants/${seeded.redXlId}/archive`,
      { data: { version: prod.version }, headers },
    );
    expect(raceArchive.ok()).toBe(true);

    await page.getByRole('button', { name: 'Create order' }).click();
    await expect(
      page
        .getByRole('alert')
        .filter({ hasText: 'Red / XL was archived. Pick another variant.' })
        .first(),
    ).toBeVisible();
    await expect(variantSelect.locator(`option[value="${seeded.redXlId}"]`)).toBeDisabled();

    // Pick remaining active variant Red / S and submit successfully
    await variantSelect.selectOption(redS.id);
    await page.getByRole('button', { name: 'Create order' }).click();
    await expect(page).toHaveURL(/\/orders\/[0-9a-f-]+$/);

    // 2. LAST_ACTIVE_VARIANT error alert on /products/[id] (AC-2, AC-12, AC-19)
    await page.goto(`/products/${seeded.productId}`);
    await expect(page.getByRole('heading', { level: 1, name: seeded.productName })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByText('1 variant · 3 archived')).toBeVisible();
    await page.getByRole('button', { name: 'Archive Red / S' }).locator('visible=true').click();
    await expect(
      page
        .getByRole('alert')
        .filter({ hasText: /archive the product instead/i })
        .first(),
    ).toBeVisible();
    await expect(page.getByText('1 variant · 3 archived')).toBeVisible();
  });
});
