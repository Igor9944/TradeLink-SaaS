import { expect, test } from './fixtures/test.fixture';
import {
  assertLocaleAndDirection,
  assertNoHorizontalOverflow,
  assertNoRawTranslationKeys,
} from './helpers/i18n-checks';

test.describe('Tier 1 — F1, F16 (Public UI & Assets) & F22 (Health/Metrics/OpenAPI)', () => {
  // =========================================================================
  // F1: Public Pages, Editorial Routes, Catalogue & Cookie Consent (5 tests)
  // =========================================================================

  test('F1.1: landing page (/) renders hero heading and primary CTAs cleanly', async ({
    page,
    assertCleanPage,
    assertNoBrokenImages,
  }) => {
    await page.goto('/');

    const heroHeading = page.locator('h1');
    await expect(heroHeading).toBeVisible();
    await expect(heroHeading).toContainText('Supply Chain');

    const catalogueCta = page.locator('a[href="/catalogue"]').first();
    const registerCta = page.locator('a[href="/register"]').first();
    await expect(catalogueCta).toBeVisible();
    await expect(registerCta).toBeVisible();

    await assertNoBrokenImages(page);
    await assertCleanPage(page);
  });

  test('F1.2: /catalogue renders search, filters, and product detail modal', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/catalogue');

    await expect(page.locator('h1')).toContainText('Équipements & Produits Homologués');
    await expect(page.getByText('CATALOGUE COMMERCIAL B2B PUBLIC')).toBeVisible();
    expect(await page.locator('select').count()).toBeGreaterThanOrEqual(2);
    const detailButtons = page.getByRole('button', { name: 'Fiche Détail' });
    const initialCount = await detailButtons.count();
    expect(initialCount).toBeGreaterThan(0);

    const searchInput = page.locator('input[placeholder*="Rechercher"]');
    await expect(searchInput).toBeVisible();
    await searchInput.fill('AGV');

    const filteredCount = await detailButtons.count();
    expect(filteredCount).toBeGreaterThan(0);
    expect(filteredCount).toBeLessThanOrEqual(initialCount);

    const acceptCookiesBtn = page.getByRole('button', { name: 'Tout Accepter' });
    if (await acceptCookiesBtn.isVisible()) {
      await acceptCookiesBtn.click();
    }

    await detailButtons.first().click();
    await expect(page.getByText('Gouvernance de Confidentialité B2B :')).toBeVisible();
    await expect(page.locator('a[href^="/register?sku="]')).toBeVisible();

    await page.getByRole('button', { name: 'Fermer' }).click();
    await expect(page.getByText('Gouvernance de Confidentialité B2B :')).toBeHidden();

    await assertCleanPage(page);
  });

  test('F1.3: institutional pages (/about, /services, /how-it-works) render cleanly', async ({
    page,
    assertCleanPage,
    assertNoBrokenImages,
  }) => {
    await page.goto('/about');
    await expect(page.getByText('À Propos de TRADELINK V6.0')).toBeVisible();
    await assertNoBrokenImages(page);

    await page.goto('/services');
    await expect(page.getByText('Nos Services & Solutions Métier')).toBeVisible();

    await page.goto('/how-it-works');
    await expect(page.getByText('Comment ça Marche ?')).toBeVisible();

    await assertCleanPage(page);
  });

  test('F1.4: /contact form, /faq, and /blog render and operate cleanly', async ({
    page,
    assertCleanPage,
    assertNoBrokenImages,
  }) => {
    await page.goto('/contact');
    await expect(page.getByText('Contact Commercial & Bureaux Internationaux')).toBeVisible();

    await page.getByPlaceholder('Ex: Youssef Berrada').fill('Samira El Fassi');
    await page.getByPlaceholder('Ex: Atlas Import S.A.').fill('Atlas E2E SARL');
    await page.getByPlaceholder('contact@entreprise.com').fill('samira@atlas-e2e.ma');
    await page.getByPlaceholder('+212 / +33 / +49...').fill('+212600112233');
    await page
      .getByPlaceholder(/Précisez votre volume annuel/)
      .fill('Demande de renseignements E2E');
    await page.getByRole('button', { name: 'Envoyer la Demande Commerciale' }).click();
    await expect(
      page.getByText('Votre message a été transmis avec succès.')
    ).toBeVisible();

    await page.goto('/faq');
    await expect(page.getByText('Foire Aux Questions (FAQ) Publique')).toBeVisible();

    await page.goto('/blog');
    await expect(page.getByRole('heading', { name: /Blog B2B/i })).toBeVisible();
    await assertNoBrokenImages(page);

    await assertCleanPage(page);
  });

  test('F1.5: /legal, /privacy, /cookies render and cookie consent banner persists', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/legal');
    await expect(
      page.getByText("Conditions Générales d'Utilisation & de Vente B2B")
    ).toBeVisible();

    await page.goto('/privacy');
    await expect(page.getByText('Politique de Confidentialité')).toBeVisible();

    await page.goto('/cookies');
    await expect(page.getByText('Politique Relative aux Cookies')).toBeVisible();

    await page.goto('/');
    const bannerHeading = page.getByText('Respect de Votre Vie Privée & Cookies de Session');
    await expect(bannerHeading).toBeVisible();

    await page.getByRole('button', { name: 'Tout Accepter' }).click();
    await expect(bannerHeading).toBeHidden();

    const storedConsent = await page.evaluate(() =>
      window.localStorage.getItem('tradelink_cookie_consent')
    );
    expect(storedConsent).toBe('true');

    await page.reload();
    await expect(bannerHeading).toBeHidden();

    await assertCleanPage(page);
  });

  // =========================================================================
  // F16: Public Design System, Images, 3D Icons, Theme, Responsive & i18n/RTL
  // =========================================================================

  test('F16.1: brand logos and hero/terminal images load with naturalWidth > 0', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const selectors = [
      'img[alt="TradeLink™ Official Logo"]',
      'img[alt="Logo TradeLink 3D Officiel"]',
      'img[alt="Fret Aérien & Manutention"]',
      'img[alt="Terminal Conteneurs Maritime"]',
      'img[alt="TradeLink"]',
    ];

    for (const selector of selectors) {
      const img = page.locator(selector).first();
      await img.scrollIntoViewIfNeeded();
      await expect(img).toBeVisible();

      const dimensions = await img.evaluate((node: HTMLImageElement) => ({
        src: node.getAttribute('src') || '',
        complete: node.complete,
        naturalWidth: node.naturalWidth,
      }));
      expect(dimensions.complete, `Image not complete: ${dimensions.src}`).toBe(true);
      expect(dimensions.naturalWidth, `Image broken: ${dimensions.src}`).toBeGreaterThan(0);
    }

    await assertCleanPage(page);
  });

  test('F16.2: all 50 3D icons on landing page load without 404 or broken image', async ({
    page,
    assertCleanPage,
    assertNoBrokenImages,
  }) => {
    await page.goto('/');

    const iconGalleryBadge = page.getByText('DESIGN SYSTEM 3D TRADELINK V6.0');
    await iconGalleryBadge.scrollIntoViewIfNeeded();
    await expect(iconGalleryBadge).toBeVisible();

    await assertNoBrokenImages(page);

    const uniqueIconSrcs = await page.evaluate(() => {
      const icons = Array.from(document.querySelectorAll('img[src^="/icons/3d/"]'));
      return Array.from(new Set(icons.map((el) => el.getAttribute('src') || '')));
    });

    expect(uniqueIconSrcs.length).toBeGreaterThanOrEqual(50);
    await assertCleanPage(page);
  });

  test('F16.3: theme toggle switches html dark/light class and swaps brand logo', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/');

    const html = page.locator('html');
    const toggleBtn = page.getByRole('button', {
      name: 'Basculer entre le thème blanc et le thème noir',
    });
    const heroLogo = page.locator('img[alt="Logo TradeLink 3D Officiel"]');

    await expect(html).not.toHaveClass(/\bdark\b/);
    await expect(heroLogo).toHaveAttribute('src', /logo-light/);

    await toggleBtn.click();
    await expect(html).toHaveClass(/\bdark\b/);
    await expect(heroLogo).toHaveAttribute('src', /logo-dark/);

    await toggleBtn.click();
    await expect(html).not.toHaveClass(/\bdark\b/);
    await expect(heroLogo).toHaveAttribute('src', /logo-light/);

    await assertCleanPage(page);
  });

  test('F16.4: public navbar links render on desktop and mobile (375x812) has zero overflow', async ({
    page,
    assertCleanPage,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');

    const nav = page.locator('header nav');
    await expect(nav).toBeVisible();
    for (const href of ['/catalogue', '/services', '/how-it-works', '/about', '/faq', '/contact']) {
      await expect(nav.locator(`a[href="${href}"]`)).toBeVisible();
    }
    await expect(page.locator('header a[href="/login"]')).toBeVisible();
    await expect(page.locator('header a[href="/register"]')).toBeVisible();

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    await expect(page.locator('h1')).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await page.goto('/catalogue');
    await expect(page.locator('h1')).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await page.goto('/contact');
    await expect(page.getByText('Contact Commercial & Bureaux Internationaux')).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await assertCleanPage(page);
  });

  test('F16.5: public FR -> EN -> عربي switcher updates lang, dir="rtl", and content cleanly', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/');
    await assertLocaleAndDirection(page, 'fr', 'ltr');
    await assertNoRawTranslationKeys(page);

    await page.locator('header').getByRole('button', { name: 'EN', exact: true }).click();
    await assertLocaleAndDirection(page, 'en', 'ltr');
    await expect(page.locator('h1')).toContainText('Unify Your Global Supply Chain');
    await assertNoRawTranslationKeys(page);

    await page.locator('header').getByRole('button', { name: 'عربي', exact: true }).click();
    await assertLocaleAndDirection(page, 'ar', 'rtl');
    await expect(page.locator('h1')).toContainText('وحّد سلسلة الإمداد');
    await assertNoRawTranslationKeys(page);
    await assertNoHorizontalOverflow(page);

    await page.locator('header').getByRole('button', { name: 'FR', exact: true }).click();
    await assertLocaleAndDirection(page, 'fr', 'ltr');

    await assertCleanPage(page);
  });

  // =========================================================================
  // F22: Health, Readiness, Liveness, Metrics Auth, OpenAPI & 404 Safety
  // =========================================================================

  test('F22.1: GET /health and GET /api/v1/health return HTTP 200 UP', async ({ api }) => {
    for (const healthPath of ['/health', '/api/v1/health']) {
      const response = await api.get(healthPath);
      expect(response.status(), `Expected 200 for ${healthPath}`).toBe(200);

      const body = (await response.json()) as {
        status: string;
        version: string;
        checks: { database: string; redis: string };
      };
      expect(body.status).toBe('UP');
      expect(body.version).toBeTruthy();
      expect(body.checks.database).toBeTruthy();
      expect(body.checks.redis).toContain('UP');
    }
  });

  test('F22.2: GET /health/ready and /health/live endpoints return HTTP 200', async ({ api }) => {
    for (const readyPath of ['/health/ready', '/api/v1/health/ready']) {
      const response = await api.get(readyPath);
      expect(response.status(), `Expected 200 for ${readyPath}`).toBe(200);
      const body = (await response.json()) as {
        ready: boolean;
        checks: { postgresql16: string; redis7Cluster: string };
      };
      expect(body.ready).toBe(true);
      expect(body.checks.postgresql16).toBe('READY');
      expect(body.checks.redis7Cluster).toBe('READY');
    }

    for (const livePath of ['/health/live', '/api/v1/health/live']) {
      const response = await api.get(livePath);
      expect(response.status(), `Expected 200 for ${livePath}`).toBe(200);
      const body = (await response.json()) as {
        live: boolean;
        uptimeSeconds: number;
        memoryOk: boolean;
      };
      expect(body.live).toBe(true);
      expect(body.uptimeSeconds).toBeGreaterThanOrEqual(0);
      expect(body.memoryOk).toBe(true);
    }
  });

  test('F22.3: GET /metrics returns 401 unauthenticated and 200 with scrape token', async ({
    api,
    metricsToken,
  }) => {
    const unauthedRes = await api.get('/metrics');
    expect(unauthedRes.status()).toBe(401);
    const unauthedBody = (await unauthedRes.json()) as {
      success: boolean;
      error: { code: string };
    };
    expect(unauthedBody.success).toBe(false);
    expect(unauthedBody.error.code).toBe('AUTH_UNAUTHORIZED');

    const authedRes = await api.get('/metrics', {
      headers: {
        Authorization: `Bearer ${metricsToken}`,
      },
    });
    expect(authedRes.status()).toBe(200);
    expect(authedRes.headers()['content-type']).toContain('text/plain');
    const metricsText = await authedRes.text();
    expect(metricsText.length).toBeGreaterThan(20);
    expect(metricsText).toMatch(/# (HELP|TYPE) /);
  });

  test('F22.4: GET /api/v1/docs/openapi.json returns 200 valid OpenAPI 3.1.0 JSON', async ({
    api,
  }) => {
    const response = await api.get('/api/v1/docs/openapi.json');
    expect(response.status()).toBe(200);

    const body = (await response.json()) as {
      success: boolean;
      data: {
        openapi: string;
        info: { title: string; version: string };
        paths: Record<string, unknown>;
      };
    };

    expect(body.success).toBe(true);
    expect(body.data.openapi).toBe('3.1.0');
    expect(body.data.info.title).toContain('TRADELINK');
    expect(Object.keys(body.data.paths).length).toBeGreaterThan(10);
  });

  test('F22.5: GET /api/v1/unknown-route returns 404 JSON without stack trace leak', async ({
    api,
  }) => {
    const response = await api.get('/api/v1/unknown-route');
    expect(response.status()).toBe(404);

    const rawText = await response.text();
    const body = JSON.parse(rawText) as {
      success: boolean;
      error: { code: string; message: string };
    };

    expect(body.success).toBe(false);
    expect(['ENDPOINT_NOT_FOUND', 'ROUTE_NOT_FOUND']).toContain(body.error.code);
    expect(rawText).not.toMatch(/at\s+\S+\s+\(.*\.ts:\d+:\d+\)/);
    expect(rawText).not.toContain('"stack"');
  });
});
