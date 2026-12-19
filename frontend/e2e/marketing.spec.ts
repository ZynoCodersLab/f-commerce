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

  test('keeps 320px, 375px, 768px, 1280px, and 1700px viewports free of horizontal overflow with 44px header and footer links (AC-2, AC-23)', async ({
    page,
  }) => {
    for (const path of MARKETING_PATHS) {
      await page.goto(path, { waitUntil: 'load' });
      for (const width of [320, 375, 768, 1280, 1700] as const) {
        await page.setViewportSize({ width, height: 900 });
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
        );
        expect(overflow, `no ${width}px horizontal overflow on ${path}`).toBe(false);
      }
    }

    await page.setViewportSize({ width: 768, height: 900 });
    await page.goto('/', { waitUntil: 'load' });
    const smallChromeLinks = await page.evaluate(() =>
      [...document.querySelectorAll('header a, header button, footer a')]
        .map((el) => {
          const rect = el.getBoundingClientRect();
          return {
            text: (el.textContent ?? '').trim(),
            w: Math.round(rect.width),
            h: Math.round(rect.height),
          };
        })
        .filter((item) => item.w > 0 && item.h > 0 && (item.w < 44 || item.h < 44)),
    );
    expect(smallChromeLinks).toEqual([]);

    for (const legalPath of ['/privacy', '/terms'] as const) {
      await page.goto(legalPath, { waitUntil: 'load' });
      for (const width of [375, 768] as const) {
        await page.setViewportSize({ width, height: 900 });
        const smallLegalLinks = await page.evaluate(() =>
          [...document.querySelectorAll('main a')]
            .map((el) => {
              const rect = el.getBoundingClientRect();
              return {
                text: (el.textContent ?? '').trim(),
                href: el.getAttribute('href'),
                w: Math.round(rect.width),
                h: Math.round(rect.height),
              };
            })
            .filter((item) => item.w < 44 || item.h < 44),
        );
        expect(smallLegalLinks, `legal body links >= 44px on ${legalPath} at ${width}px`).toEqual(
          [],
        );
      }
    }

    const noScriptContext = await page
      .context()
      .browser()!
      .newContext({ javaScriptEnabled: false });
    const noScriptPage = await noScriptContext.newPage();
    try {
      await noScriptPage.goto('/contact', { waitUntil: 'load' });
      for (const width of [320, 375, 768] as const) {
        await noScriptPage.setViewportSize({ width, height: 900 });
        const noScriptOverflow = await noScriptPage.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
        );
        expect(noScriptOverflow, `no-JavaScript horizontal overflow at ${width}px`).toBe(false);
        const smallNoScriptLinks = await noScriptPage.evaluate(() =>
          [...document.querySelectorAll('main a')]
            .map((el) => {
              const rect = el.getBoundingClientRect();
              return {
                text: (el.textContent ?? '').trim(),
                href: el.getAttribute('href'),
                w: Math.round(rect.width),
                h: Math.round(rect.height),
              };
            })
            .filter((item) => item.w > 0 && item.h > 0 && (item.w < 44 || item.h < 44)),
        );
        expect(smallNoScriptLinks, `no-JavaScript contact links >= 44px at ${width}px`).toEqual([]);
      }
    } finally {
      await noScriptContext.close();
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
    // First Tab reaches the skip link jumping to #main (AC-2).
    await page.keyboard.press('Tab');
    const skipLink = page.getByRole('link', { name: /skip to main content/i });
    await expect(skipLink).toBeFocused();
    await expect(skipLink).toHaveAttribute('href', '#main');

    if (testInfo.project.name === 'mobile') {
      const menuBtn = page.getByRole('button', { name: /(open|close) menu/i });
      await expect(menuBtn).toHaveAttribute('aria-expanded', 'false');
      await menuBtn.click();
      await expect(menuBtn).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press('Escape');
      await expect(menuBtn).toHaveAttribute('aria-expanded', 'false');
      await expect(menuBtn).toBeFocused();

      // Reopen mobile menu and choose a link to navigate and close the panel (AC-2).
      await menuBtn.click();
      const panelId = await menuBtn.getAttribute('aria-controls');
      await page.locator(`#${panelId} a[href="/features"]`).click();
      await expect(page).toHaveURL(/\/features$/);
      await expect(page.getByRole('button', { name: /(open|close) menu/i })).toHaveAttribute(
        'aria-expanded',
        'false',
      );
      await page.goto('/');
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

    // Signed-in visitor on / sees Go to dashboard with zero header nav shift and zero /api/* calls.
    await page.goto('/');
    const signedOutNavX =
      testInfo.project.name === 'desktop'
        ? await page.evaluate(() =>
            [...document.querySelectorAll('header nav a')].map((a) =>
              Math.round(a.getBoundingClientRect().x),
            ),
          )
        : [];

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
    if (testInfo.project.name === 'desktop') {
      const signedInNavX = await page.evaluate(() =>
        [...document.querySelectorAll('header nav a')].map((a) =>
          Math.round(a.getBoundingClientRect().x),
        ),
      );
      expect(signedInNavX).toEqual(signedOutNavX);
    }
    expect(apiRequests).toEqual([]);

    // /login with no query or unknown mode opens sign in mode (AC-5).
    const freshContext = await page.context().browser()!.newContext();
    const freshPage = await freshContext.newPage();
    try {
      await freshPage.goto('/login');
      await expect(freshPage.getByRole('heading', { name: /welcome back/i })).toBeVisible();
      await freshPage.goto('/login?mode=other');
      await expect(freshPage.getByRole('heading', { name: /welcome back/i })).toBeVisible();
    } finally {
      await freshContext.close();
    }
  });

  test('syncs header sign-in and sign-out across open tabs without reload (AC-3)', async ({
    context,
  }, testInfo) => {
    const tab1 = await context.newPage();
    const tab2 = await context.newPage();
    await tab1.goto('/');
    await tab1.evaluate(() => {
      (window as unknown as { __tab1Marker?: boolean }).__tab1Marker = true;
    });

    if (testInfo.project.name === 'mobile') {
      await tab1.getByRole('button', { name: /open menu/i }).click();
    }
    await expect(tab1.getByRole('link', { name: /^sign in$/i }).first()).toBeVisible();

    await tab2.goto('/pricing');
    await tab2.evaluate(() => {
      window.localStorage.setItem('accessToken', 'tab-tok');
      window.localStorage.setItem('businessId', 'tab-biz');
    });
    await expect(tab1.getByRole('link', { name: /^go to dashboard$/i }).first()).toBeVisible();

    await tab2.evaluate(() => {
      window.localStorage.removeItem('accessToken');
      window.localStorage.removeItem('businessId');
    });
    await expect(tab1.getByRole('link', { name: /^sign in$/i }).first()).toBeVisible();
    const survived = await tab1.evaluate(
      () => (window as unknown as { __tab1Marker?: boolean }).__tab1Marker,
    );
    expect(survived).toBe(true);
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
  }, testInfo) => {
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
    await expect(page.locator('main a[href^="mailto:"]')).toHaveCount(1);
    await expect(page.locator('main a[href^="https://wa.me/"]')).toHaveCount(0);
    await expect(page.locator('main a[href="https://www.facebook.com/ZynoCodersLab"]')).toHaveCount(
      0,
    );
    await page.getByLabel(/^name$/i).fill('Amina Rahman');
    await page
      .getByLabel(/^email$/i)
      .fill(`amina-${testInfo.project.name}-${Date.now()}@example.com`);
    await page.getByLabel(/^topic$/i).selectOption('SALES');
    await page
      .getByLabel(/^message$/i)
      .fill('We handle 60 social orders a day and want to move off spreadsheets.');

    const submit = page.getByRole('button', { name: /send message/i });
    await expect(submit).toBeEnabled({ timeout: 10_000 });
    const [contactResponse] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().endsWith('/api/contact') && res.request().method() === 'POST',
      ),
      submit.click(),
    ]);
    const failureHint =
      contactResponse.status() === 403
        ? 'POST /api/contact rejected Cloudflare test token; start the backend with TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA (or unset outside production) when running locally'
        : contactResponse.status() === 429
          ? 'POST /api/contact hit a rate limit; start the backend with RATE_LIMIT_DISABLED=true when running E2E locally'
          : `POST /api/contact returned unexpected status ${contactResponse.status()}`;
    expect(contactResponse.status(), failureHint).toBe(202);

    await expect(
      page.getByText('Thanks, we got your message. We usually reply within 1 to 2 business days.'),
    ).toBeVisible({ timeout: 15_000 });
  });

  test('handles blocked Turnstile script, 403/429/503 API errors, and offline network on /contact (AC-13, AC-17)', async ({
    context,
    page,
  }) => {
    // 1. Blocked Turnstile script shows fallback load-error alert with direct links.
    await page.route('https://challenges.cloudflare.com/turnstile/v0/api.js*', (route) =>
      route.abort(),
    );
    await page.goto('/contact');
    const loadAlert = page.locator('main [role="alert"]');
    await expect(loadAlert).toContainText(/verification check could not load/i);
    await expect(loadAlert.locator('a[href^="mailto:"]')).toBeVisible();
    await expect(loadAlert.locator('a[href^="https://wa.me/"]')).toHaveCount(0);

    // 2. Stub Turnstile ready and exercise 403 -> 429 -> 503 -> offline on submit.
    await page.unroute('https://challenges.cloudflare.com/turnstile/v0/api.js*');
    await page.route('https://challenges.cloudflare.com/turnstile/v0/api.js*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/javascript',
        body: `window.turnstile = {
          render: function(_el, opts) {
            window.__cfOpts = opts;
            setTimeout(function() { opts.callback && opts.callback('XXXX.DUMMY.TOKEN.XXXX'); }, 30);
            return 'e2e-err-widget';
          },
          reset: function() {
            window.__cfResets = (window.__cfResets || 0) + 1;
          },
          remove: function() {}
        };`,
      });
    });

    let callCount = 0;
    await page.route('**/api/contact', async (route) => {
      callCount += 1;
      if (callCount === 1) {
        await route.fulfill({
          status: 403,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'CONTACT_CHALLENGE_FAILED', message: 'Failed' }),
        });
        return;
      }
      if (callCount === 2) {
        await route.fulfill({
          status: 429,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'CONTACT_RATE_LIMITED', message: 'Too many' }),
        });
        return;
      }
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'CONTACT_UNAVAILABLE', message: 'Unavailable' }),
      });
    });

    await page.goto('/contact');
    await page.getByLabel(/^name$/i).fill('Nadia Karim');
    await page.getByLabel(/^email$/i).fill('nadia@example.com');
    await page.getByLabel(/^topic$/i).selectOption('SUPPORT');
    await page.getByLabel(/^message$/i).fill('Testing all contact error fallback states cleanly.');

    const submit = page.getByRole('button', { name: /send message/i });
    const alert = page.locator('main [role="alert"]');

    await expect(submit).toBeEnabled({ timeout: 10_000 });
    await submit.click();
    await expect(alert).toContainText('We could not verify you are human. Please try again.');
    await expect(alert).toBeFocused();
    await expect(submit).toBeDisabled();
    await expect(page.getByLabel(/^name$/i)).toHaveValue('Nadia Karim');

    // Simulate widget issuing a fresh token after the 403 reset -> enables submit for 429 test.
    await page.evaluate(() => {
      const w = window as unknown as { __cfOpts?: { callback?: (t: string) => void } };
      w.__cfOpts?.callback?.('XXXX.DUMMY.TOKEN.2');
    });
    await expect(submit).toBeEnabled({ timeout: 10_000 });
    await submit.click();
    await expect(alert).toContainText(
      'Too many messages. Please try again later or email us directly.',
    );

    await submit.click();
    await expect(alert).toContainText('We could not send your message right now.');
    await expect(alert.locator('a[href^="mailto:"]')).toBeVisible();
    await expect(alert.locator('a[href^="https://wa.me/"]')).toHaveCount(0);

    // 3. Offline browser submission also maps to unavailable alert with fallback links.
    await page.unroute('**/api/contact');
    await context.setOffline(true);
    try {
      await page.getByLabel(/^name$/i).fill('Nadia Offline');
      await submit.click();
      await expect(alert).toContainText('We could not send your message right now.');
      await expect(alert).toBeFocused();
      await expect(alert.locator('a[href^="https://wa.me/"]')).toHaveCount(0);
      await expect(page.getByLabel(/^name$/i)).toHaveValue('Nadia Offline');
    } finally {
      await context.setOffline(false);
    }
  });

  test('serves sitemap.xml, robots.txt, FAQ JSON-LD, Open Graph image, app noindex, and branded 404 with noindex (AC-11, AC-20, AC-21, AC-22)', async ({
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

    await page.goto('/');
    const ogUrl = await page.locator('meta[property="og:image"]').getAttribute('content');
    expect(ogUrl).toMatch(/\/opengraph-image/);
    const ogRes = await request.get(ogUrl!);
    expect(ogRes.status()).toBe(200);
    expect(ogRes.headers()['content-type']).toContain('image/png');

    const dashboardHtml = await (await request.get('/dashboard')).text();
    expect(dashboardHtml).toMatch(/name="robots"[^>]*noindex/i);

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
