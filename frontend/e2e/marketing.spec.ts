import { expect, test } from '@playwright/test';

const MARKETING_PATHS = [
  '/',
  '/features',
  '/pricing',
  '/about',
  '/contact',
  '/faq',
  '/customer-stories',
  '/privacy',
  '/terms',
] as const;

test.describe('public marketing site', () => {
  test('serves all nine pages with 200, single h1, no /api/* calls, and no horizontal overflow (AC-1, AC-21, AC-23)', async ({
    page,
    request,
  }) => {
    const apiRequests: string[] = [];
    page.on('request', (req) => {
      const url = new URL(req.url());
      if (url.pathname.startsWith('/api/')) {
        apiRequests.push(url.pathname);
      }
    });

    for (const path of MARKETING_PATHS) {
      const res = await request.get(path);
      expect(res.status(), `GET ${path}`).toBe(200);

      await page.goto(path);
      await expect(page.locator('h1')).toHaveCount(1);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow, `no horizontal overflow on ${path}`).toBe(false);
    }

    expect(apiRequests).toEqual([]);
  });

  test('keeps narrow 320px viewports free of horizontal overflow on /, /pricing, and /contact (AC-2, AC-23)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    for (const path of ['/', '/pricing', '/contact'] as const) {
      await page.goto(path, { waitUntil: 'load' });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow, `no 320px horizontal overflow on ${path}`).toBe(false);
    }
  });

  test('navigates between marketing pages, enforces full-document loads into /contact and /login?mode=register, and swaps header when signed in (AC-2, AC-3, AC-4, AC-5, AC-21)', async ({
    page,
    request,
  }, testInfo) => {
    // SSR HTML always renders Sign in and Start free (never Go to dashboard).
    const ssrHtml = await (await request.get('/')).text();
    expect(ssrHtml).toContain('Sign in');
    expect(ssrHtml).toContain('Start free');
    expect(ssrHtml).not.toContain('Go to dashboard');

    await page.goto('/');
    if (testInfo.project.name === 'mobile') {
      const menuBtn = page.getByRole('button', { name: /(open|close) menu/i });
      await expect(menuBtn).toHaveAttribute('aria-expanded', 'false');
      await menuBtn.click();
      await expect(menuBtn).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press('Escape');
      await expect(menuBtn).toHaveAttribute('aria-expanded', 'false');
      await expect(menuBtn).toBeFocused();
    }

    // Soft navigation to /pricing sets aria-current="page".
    await page.getByRole('link', { name: /see pricing/i }).click();
    await expect(page).toHaveURL(/\/pricing$/);

    // Full-document navigation to /contact resets window marker so Turnstile CSP applies.
    await page.evaluate(() => {
      (window as unknown as { __navMarker?: boolean }).__navMarker = true;
    });
    await page
      .locator('footer')
      .getByRole('link', { name: /^contact$/i })
      .click();
    await expect(page).toHaveURL(/\/contact$/);
    const markerOnContact = await page.evaluate(
      () => (window as unknown as { __navMarker?: boolean }).__navMarker,
    );
    expect(markerOnContact).toBeUndefined();

    // Full-document navigation to /login?mode=register opens register mode.
    await page.goto('/');
    await page.evaluate(() => {
      (window as unknown as { __navMarker?: boolean }).__navMarker = true;
    });
    await page
      .locator('main')
      .getByRole('link', { name: /start free/i })
      .first()
      .click();
    await expect(page).toHaveURL(/\/login\?mode=register$/);
    await expect(page.getByRole('heading', { name: /create your account/i })).toBeVisible();
    const markerOnLogin = await page.evaluate(
      () => (window as unknown as { __navMarker?: boolean }).__navMarker,
    );
    expect(markerOnLogin).toBeUndefined();

    // Signed-in visitor on / sees Go to dashboard and triggers zero /api/* calls.
    const apiRequests: string[] = [];
    page.on('request', (req) => {
      if (new URL(req.url()).pathname.startsWith('/api/')) {
        apiRequests.push(req.url());
      }
    });
    await page.addInitScript(() => {
      window.localStorage.setItem('accessToken', 'fake-token-for-header-check');
      window.localStorage.setItem('businessId', 'biz-check');
    });
    await page.goto('/');
    if (testInfo.project.name === 'mobile') {
      await page.getByRole('button', { name: /open menu/i }).click();
    }
    await expect(page.getByRole('link', { name: /^go to dashboard$/i }).first()).toBeVisible();
    expect(apiRequests).toEqual([]);
  });

  test('switches Pricing display currency between USD and BDT without persisting (AC-8)', async ({
    page,
  }) => {
    await page.goto('/pricing');
    const usdButton = page.getByRole('button', { name: /usd/i });
    const bdtButton = page.getByRole('button', { name: /bdt/i });

    await expect(usdButton).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('$0.00')).toBeVisible();

    await bdtButton.click();
    await expect(bdtButton).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText(/BDT\s*0\.00/)).toBeVisible();

    await page.reload();
    await expect(page.getByRole('button', { name: /usd/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  test('applies Turnstile CSP only on /contact and submits the contact form with test keys (AC-13, AC-14, AC-15, AC-19)', async ({
    page,
    request,
  }) => {
    const homeHeaders = (await request.get('/')).headers();
    expect(homeHeaders['content-security-policy']).toContain("frame-src 'none'");
    expect(homeHeaders['content-security-policy']).not.toContain('challenges.cloudflare.com');

    const contactHeaders = (await request.get('/contact')).headers();
    expect(contactHeaders['content-security-policy']).toContain(
      'https://challenges.cloudflare.com',
    );

    // Fulfill Cloudflare Turnstile script deterministically in E2E if external
    // network is offline, while hitting the real backend POST /api/contact.
    await page.route('https://challenges.cloudflare.com/turnstile/v0/api.js*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/javascript',
        body: `window.turnstile = {
          render: function(_el, opts) {
            setTimeout(function() { opts.callback && opts.callback('XXXX.DUMMY.TOKEN.XXXX'); }, 50);
            return 'e2e-widget';
          },
          reset: function() {},
          remove: function() {}
        };`,
      });
    });

    await page.goto('/contact');
    await page.getByLabel(/^name$/i).fill('Amina Rahman');
    await page.getByLabel(/^email$/i).fill('amina@example.com');
    await page.getByLabel(/^topic$/i).selectOption('SALES');
    await page
      .getByLabel(/^message$/i)
      .fill('We handle 60 social orders a day and want to move off spreadsheets.');

    const submit = page.getByRole('button', { name: /send message/i });
    await expect(submit).toBeEnabled({ timeout: 10_000 });
    await submit.click();

    await expect(
      page.getByText('Thanks, we got your message. We usually reply within 1 to 2 business days.'),
    ).toBeVisible({ timeout: 15_000 });
  });

  test('serves sitemap.xml, robots.txt, FAQ JSON-LD, and branded 404 with noindex (AC-11, AC-20, AC-22)', async ({
    page,
    request,
  }) => {
    const sitemapRes = await request.get('/sitemap.xml');
    expect(sitemapRes.status()).toBe(200);
    const sitemapXml = await sitemapRes.text();
    const locMatches = sitemapXml.match(/<loc>[^<]+<\/loc>/g) ?? [];
    expect(locMatches).toHaveLength(9);

    const robotsRes = await request.get('/robots.txt');
    expect(robotsRes.status()).toBe(200);
    const robotsTxt = await robotsRes.text();
    expect(robotsTxt).toContain('Disallow: /api/');
    expect(robotsTxt).toContain('Disallow: /dashboard');
    expect(robotsTxt).toContain('Sitemap:');

    await page.goto('/faq');
    const faqJsonLd = await page.locator('script[type="application/ld+json"]').textContent();
    const parsedFaq = JSON.parse(faqJsonLd ?? '{}') as {
      '@type': string;
      mainEntity: Array<{ name: string }>;
    };
    expect(parsedFaq['@type']).toBe('FAQPage');
    const summaryTexts = await page.locator('details > summary').allTextContents();
    expect(parsedFaq.mainEntity.map((entry) => entry.name)).toEqual(
      summaryTexts.map((text) => text.trim()),
    );

    const notFoundRes = await page.goto('/this-marketing-route-does-not-exist');
    expect(notFoundRes?.status()).toBe(404);
    await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute(
      'content',
      /noindex/i,
    );
    await expect(page.getByRole('link', { name: /go to home/i })).toHaveAttribute('href', '/');
    await expect(page.getByRole('link', { name: /see pricing/i })).toHaveAttribute(
      'href',
      '/pricing',
    );
    await expect(page.getByRole('link', { name: /^sign in$/i }).first()).toHaveAttribute(
      'href',
      '/login',
    );
  });
});
