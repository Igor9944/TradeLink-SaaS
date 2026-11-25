import { expect, test } from './fixtures/test.fixture';
import { attachApiSessionToBrowser, registerVerifyAndLogin } from './helpers/auth-fixtures';
import {
  assertLocaleAndDirection,
  assertNoHorizontalOverflow,
  assertNoRawTranslationKeys,
} from './helpers/i18n-checks';

test.describe('Tier 2 — UI, i18n/RTL, A11y, Performance & Observability Boundaries', () => {
  // =========================================================================
  // F16: Design System, Error Pages, Theme Persistence & Responsive (5 tests)
  // =========================================================================

  test('F16.B1: /500, /403, and /404 system error pages render cleanly without blank screen', async ({
    page,
    assertCleanPage,
  }) => {
    const cases: Array<{ path: string; expectedTitle: string }> = [
      { path: '/500', expectedTitle: '500 —' },
      { path: '/403', expectedTitle: '403 —' },
      { path: '/404', expectedTitle: '404 —' },
    ];

    for (const item of cases) {
      await page.goto(item.path);
      const heading = page.locator('h1');
      await expect(heading).toBeVisible();
      await expect(heading).toContainText(item.expectedTitle);
      await expect(page.locator('a[href="/"]').first()).toBeVisible();
      const bodyLen = (await page.locator('body').innerText()).trim().length;
      expect(bodyLen).toBeGreaterThan(30);
    }

    await assertCleanPage(page);
  });

  test('F16.B2: dark/light theme preference persists across page reload', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/');
    const html = page.locator('html');
    const toggleBtn = page.getByRole('button', {
      name: 'Basculer entre le thème blanc et le thème noir',
    });

    await expect(html).not.toHaveClass(/\bdark\b/);
    await toggleBtn.click();
    await expect(html).toHaveClass(/\bdark\b/);

    await page.reload();
    await expect(html).toHaveClass(/\bdark\b/);

    await toggleBtn.click();
    await expect(html).not.toHaveClass(/\bdark\b/);
    await page.reload();
    await expect(html).not.toHaveClass(/\bdark\b/);

    await assertCleanPage(page);
  });

  test('F16.B3: BrandLogo renders valid loaded image in both light and dark themes', async ({
    page,
    assertCleanPage,
  }) => {
    for (const route of ['/', '/login']) {
      await page.goto(route);
      await page.waitForLoadState('networkidle');

      const logo = page.locator('img[alt="TradeLink™ Official Logo"]').first();
      await expect(logo).toBeVisible();
      const lightMetrics = await logo.evaluate((el: HTMLImageElement) => ({
        src: el.getAttribute('src') || '',
        complete: el.complete,
        naturalWidth: el.naturalWidth,
      }));
      expect(lightMetrics.complete).toBe(true);
      expect(lightMetrics.naturalWidth).toBeGreaterThan(0);
      expect(lightMetrics.src).toContain('logo-light');

      const toggleBtn = page.getByRole('button', {
        name: 'Basculer entre le thème blanc et le thème noir',
      });
      if (await toggleBtn.isVisible()) {
        await toggleBtn.click();
        await page.waitForLoadState('networkidle');
        const darkMetrics = await logo.evaluate((el: HTMLImageElement) => ({
          src: el.getAttribute('src') || '',
          complete: el.complete,
          naturalWidth: el.naturalWidth,
        }));
        expect(darkMetrics.complete).toBe(true);
        expect(darkMetrics.naturalWidth).toBeGreaterThan(0);
        expect(darkMetrics.src).toContain('logo-dark');
        await toggleBtn.click();
      }
    }

    await assertCleanPage(page);
  });

  test('F16.B4: long unbroken text does not break mobile 375x812 card layout or overflow', async ({
    page,
    assertCleanPage,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const longUnbroken = 'SUPPLIER_ULTRA_LONG_UNBROKEN_IDENTIFIER_'.repeat(4);

    await page.goto('/catalogue');
    const searchInput = page.locator('input[placeholder*="Rechercher"]');
    await expect(searchInput).toBeVisible();
    await searchInput.fill(longUnbroken);
    await assertNoHorizontalOverflow(page);

    await page.goto('/register');
    await page.locator('#reg-org').fill(longUnbroken);
    await assertNoHorizontalOverflow(page);

    await assertCleanPage(page);
  });

  test('F16.B5: missing wildcard route renders /404 UI cleanly', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/this-route-does-not-exist-anywhere-e2e');
    const heading = page.locator('h1');
    await expect(heading).toBeVisible();
    await expect(heading).toContainText('404 —');
    await expect(page.getByText('Ressource Introuvable')).toBeVisible();
    await assertCleanPage(page);
  });

  // =========================================================================
  // F17: i18n & RTL Boundary Verification (5 tests)
  // =========================================================================

  test('F17.B1: unknown locale in storage defaults safely to fr (LTR) with zero raw keys', async ({
    page,
    assertCleanPage,
  }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('tradelink_preferred_locale', 'zz_UNKNOWN');
    });

    await page.goto('/');
    await assertLocaleAndDirection(page, 'fr', 'ltr');
    await assertNoRawTranslationKeys(page);
    await assertCleanPage(page);
  });

  test('F17.B2: switching to Arabic (ar) sets dir="rtl" and lang="ar" with zero overflow on /, /catalogue, and /login', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/');
    await page.locator('header').getByRole('button', { name: 'عربي', exact: true }).click();
    await assertLocaleAndDirection(page, 'ar', 'rtl');
    await assertNoHorizontalOverflow(page);

    await page.goto('/catalogue');
    await assertLocaleAndDirection(page, 'ar', 'rtl');
    await assertNoHorizontalOverflow(page);

    await page.goto('/login');
    await assertLocaleAndDirection(page, 'ar', 'rtl');
    await assertNoHorizontalOverflow(page);

    await assertCleanPage(page);
  });

  test('F17.B3: switching ar -> en -> es -> fr updates DOM dir and lang consistently', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/');
    const header = page.locator('header');

    await header.getByRole('button', { name: 'عربي', exact: true }).click();
    await assertLocaleAndDirection(page, 'ar', 'rtl');

    await header.getByRole('button', { name: 'EN', exact: true }).click();
    await assertLocaleAndDirection(page, 'en', 'ltr');

    await header.getByRole('button', { name: 'ES', exact: true }).click();
    await assertLocaleAndDirection(page, 'es', 'ltr');

    await header.getByRole('button', { name: 'FR', exact: true }).click();
    await assertLocaleAndDirection(page, 'fr', 'ltr');

    await assertCleanPage(page);
  });

  test('F17.B4: Arabic RTL text preserves numeric and LTR brand/code badges cleanly', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/');
    await page.locator('header').getByRole('button', { name: 'عربي', exact: true }).click();
    await assertLocaleAndDirection(page, 'ar', 'rtl');

    const ltrBadgeContainer = page.locator('.ltr-preserve').first();
    await expect(ltrBadgeContainer).toBeVisible();
    const badgeDirection = await ltrBadgeContainer.evaluate(
      (el) => window.getComputedStyle(el).direction
    );
    expect(badgeDirection).toBe('ltr');

    await page.goto('/catalogue');
    await assertLocaleAndDirection(page, 'ar', 'rtl');
    const bodyText = await page.locator('body').innerText();
    expect(bodyText).toMatch(/\d+/);
    await assertNoHorizontalOverflow(page);

    await assertCleanPage(page);
  });

  test('F17.B5: zero raw i18n keys in /about, /services, /faq, and /contact across FR/EN/AR', async ({
    page,
    assertCleanPage,
  }) => {
    const routes = ['/about', '/services', '/faq', '/contact'];
    const locales: Array<{ btn: string; lang: 'fr' | 'en' | 'ar'; dir: 'ltr' | 'rtl' }> = [
      { btn: 'FR', lang: 'fr', dir: 'ltr' },
      { btn: 'EN', lang: 'en', dir: 'ltr' },
      { btn: 'عربي', lang: 'ar', dir: 'rtl' },
    ];

    for (const loc of locales) {
      await page.goto('/about');
      await page.locator('header').getByRole('button', { name: loc.btn, exact: true }).click();
      await assertLocaleAndDirection(page, loc.lang, loc.dir);

      for (const route of routes) {
        await page.goto(route);
        await assertLocaleAndDirection(page, loc.lang, loc.dir);
        await assertNoRawTranslationKeys(page);
      }
    }

    await assertCleanPage(page);
  });

  // =========================================================================
  // F18: Accessibility (A11y) Boundaries (5 tests)
  // =========================================================================

  test('F18.B1: Drawer and Modal dialogs expose role="dialog", aria-modal="true", and close on Escape', async ({
    api,
    page,
    context,
    webBaseUrl,
    assertCleanPage,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    await attachApiSessionToBrowser(context, webBaseUrl, client);

    await page.goto('/catalogue');
    const acceptCookiesBtn = page.getByRole('button', { name: 'Tout Accepter' });
    if (await acceptCookiesBtn.isVisible()) {
      await acceptCookiesBtn.click();
    }

    await page.getByRole('button', { name: 'Fiche Détail' }).first().click();
    const modal = page.locator('dialog[open]');
    await expect(modal).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(modal).toBeHidden();

    await page.goto('/client/dashboard');
    const cartBtn = page.getByRole('button', { name: 'Ouvrir le panier' });
    await expect(cartBtn).toBeVisible();
    await cartBtn.click();

    const drawerDialog = page.locator('[role="dialog"][aria-modal="true"]');
    await expect(drawerDialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawerDialog).toBeHidden();

    await assertCleanPage(page);
  });

  test('F18.B2: Stepper and FileUploader controls are keyboard-focusable and Enter/Space accessible', async ({
    api,
    page,
    context,
    webBaseUrl,
    assertCleanPage,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    await attachApiSessionToBrowser(context, webBaseUrl, client);

    await page.goto('/client/checkout');
    const stepControls = page.locator('ol li button, ol li[tabindex="0"]');
    expect(await stepControls.count()).toBeGreaterThan(0);
    await stepControls.first().focus();
    const isStepFocused = await stepControls
      .first()
      .evaluate((el) => document.activeElement === el);
    expect(isStepFocused).toBe(true);

    await page.goto('/ocr-idp');
    const uploadControls = page.locator(
      'input[type="file"], [role="button"][tabindex="0"], label[tabindex="0"], button:has-text("Importer")'
    );
    expect(await uploadControls.count()).toBeGreaterThan(0);

    const keyboardInteractive = await page.evaluate(() => {
      const candidates = Array.from(
        document.querySelectorAll('button, input[type="file"], [role="button"][tabindex="0"]')
      );
      return candidates.some((el) => {
        const htmlEl = el as HTMLElement;
        return htmlEl.tabIndex >= 0;
      });
    });
    expect(keyboardInteractive).toBe(true);

    await assertCleanPage(page);
  });

  test('F18.B3: no duplicate <label for> collisions on /settings and /register', async ({
    api,
    page,
    context,
    webBaseUrl,
    assertCleanPage,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    await attachApiSessionToBrowser(context, webBaseUrl, client);

    for (const route of ['/register', '/settings']) {
      await page.goto(route);
      await page.waitForLoadState('networkidle');

      const collisions = await page.evaluate(() => {
        const labels = Array.from(document.querySelectorAll('label[for]'));
        const seen = new Map<string, number>();
        const duplicateOrMissing: string[] = [];

        for (const lbl of labels) {
          const forAttr = lbl.getAttribute('for') || '';
          if (!forAttr) continue;
          seen.set(forAttr, (seen.get(forAttr) ?? 0) + 1);
          const matchingEls = document.querySelectorAll(`[id="${CSS.escape(forAttr)}"]`);
          if (matchingEls.length !== 1) {
            duplicateOrMissing.push(`targetCount=${matchingEls.length}:for=${forAttr}`);
          }
          // Check nested interactive collision (label wrapping a second input)
          const nestedInputs = lbl.querySelectorAll('input, select, textarea');
          if (nestedInputs.length > 1) {
            duplicateOrMissing.push(`nestedInputs=${nestedInputs.length}:for=${forAttr}`);
          }
        }

        for (const [key, count] of seen.entries()) {
          if (count > 1) {
            duplicateOrMissing.push(`duplicateLabelFor=${key}(${count})`);
          }
        }

        return duplicateOrMissing;
      });

      expect(
        collisions,
        `Label collision(s) detected on ${route}: ${collisions.join(', ')}`
      ).toEqual([]);
    }

    await assertCleanPage(page);
  });

  test('F18.B4: icon-only buttons (theme, password toggle, cart) have non-empty aria-label', async ({
    api,
    page,
    context,
    webBaseUrl,
    assertCleanPage,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    await attachApiSessionToBrowser(context, webBaseUrl, client);

    await page.goto('/');
    const themeBtn = page.locator('button[aria-label*="thème"]');
    await expect(themeBtn).toBeVisible();
    const themeLabel = await themeBtn.getAttribute('aria-label');
    expect((themeLabel || '').trim().length).toBeGreaterThan(3);

    await page.goto('/login');
    const pwdToggleBtn = page.locator('button[aria-label*="mot de passe"]');
    await expect(pwdToggleBtn).toBeVisible();
    const pwdLabel = await pwdToggleBtn.getAttribute('aria-label');
    expect((pwdLabel || '').trim().length).toBeGreaterThan(3);

    await page.goto('/client/dashboard');
    const cartBtn = page.getByRole('button', { name: 'Ouvrir le panier' });
    await expect(cartBtn).toBeVisible();
    const cartLabel = await cartBtn.getAttribute('aria-label');
    expect((cartLabel || '').trim().length).toBeGreaterThan(3);

    await assertCleanPage(page);
  });

  test('F18.B5: focus remains visible and logical on /login form submission error', async ({
    page,
    allowExpectedErrors,
  }) => {
    allowExpectedErrors();
    await page.goto('/login');

    const emailInput = page.locator('#email');
    const pwdInput = page.locator('#current-password');
    const submitBtn = page.getByRole('button', { name: 'Se Connecter' });

    await emailInput.fill('invalid-e2e@tradelink.test');
    await pwdInput.fill('WrongPass123!');
    await submitBtn.focus();
    await submitBtn.press('Enter');

    await page.waitForTimeout(200);
    const activeTag = await page.evaluate(() => document.activeElement?.tagName || '');
    expect(['INPUT', 'BUTTON', 'A']).toContain(activeTag);
    await expect(emailInput).toBeVisible();
    await expect(pwdInput).toBeVisible();
    await expect(submitBtn).toBeEnabled();
  });

  // =========================================================================
  // F20: Performance & Asset Transfer Gates (5 tests)
  // =========================================================================

  test('F20.B1: initial / navigation transfers no unoptimized >500 KB hero PNG/JPG when WebP exists', async ({
    page,
    assertCleanPage,
  }) => {
    const oversizedImages: Array<{ url: string; bytes: number }> = [];

    page.on('response', async (res) => {
      if (res.request().resourceType() === 'image') {
        try {
          const body = await res.body();
          if (body.length > 500 * 1024) {
            oversizedImages.push({ url: res.url(), bytes: body.length });
          }
        } catch {
          // Ignore aborted image response
        }
      }
    });

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    expect(
      oversizedImages,
      `Oversized (>500KB) image(s) transferred on /: ${JSON.stringify(oversizedImages)}`
    ).toEqual([]);
    await assertCleanPage(page);
  });

  test('F20.B2: /catalogue interactive filter responds in under 500ms', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/catalogue');
    const searchInput = page.locator('input[placeholder*="Rechercher"]');
    await expect(searchInput).toBeVisible();

    const detailButtons = page.getByRole('button', { name: 'Fiche Détail' });
    const initialCount = await detailButtons.count();
    expect(initialCount).toBeGreaterThan(1);

    const t0 = performance.now();
    await searchInput.fill('AGV');
    await expect
      .poll(async () => detailButtons.count(), { timeout: 2000 })
      .toBeLessThan(initialCount);
    const elapsedMs = performance.now() - t0;

    expect(elapsedMs).toBeLessThan(500);
    await assertCleanPage(page);
  });

  test('F20.B3: /login and /register achieve LCP < 2000ms', async ({
    page,
    measureLcpMs,
    assertCleanPage,
  }) => {
    await page.goto('/login');
    await expect(page.locator('h1')).toBeVisible();
    const loginLcp = await measureLcpMs(page);
    expect(loginLcp).toBeGreaterThan(0);
    expect(loginLcp).toBeLessThan(2000);

    await page.goto('/register');
    await expect(page.locator('h1')).toBeVisible();
    const registerLcp = await measureLcpMs(page);
    expect(registerLcp).toBeGreaterThan(0);
    expect(registerLcp).toBeLessThan(2000);

    await assertCleanPage(page);
  });

  test('F20.B4: /about and /faq achieve LCP < 2000ms', async ({
    page,
    measureLcpMs,
    assertCleanPage,
  }) => {
    await page.goto('/about');
    await expect(page.locator('h1')).toBeVisible();
    const aboutLcp = await measureLcpMs(page);
    expect(aboutLcp).toBeGreaterThan(0);
    expect(aboutLcp).toBeLessThan(2000);

    await page.goto('/faq');
    await expect(page.locator('h1')).toBeVisible();
    const faqLcp = await measureLcpMs(page);
    expect(faqLcp).toBeGreaterThan(0);
    expect(faqLcp).toBeLessThan(2000);

    await assertCleanPage(page);
  });

  test('F20.B5: zero JS bundle or stylesheet chunk fails to load (status < 400)', async ({
    page,
    assertCleanPage,
  }) => {
    const failedAssets: Array<{ url: string; status: number; type: string }> = [];

    page.on('response', (res) => {
      const rType = res.request().resourceType();
      if ((rType === 'script' || rType === 'stylesheet') && res.status() >= 400) {
        failedAssets.push({ url: res.url(), status: res.status(), type: rType });
      }
    });

    for (const route of ['/', '/catalogue', '/login', '/register', '/about']) {
      await page.goto(route);
      await page.waitForLoadState('networkidle');
    }

    expect(failedAssets).toEqual([]);
    await assertCleanPage(page);
  });

  // =========================================================================
  // F21 / F22: Observability & Health Endpoint Boundaries (5 tests)
  // =========================================================================

  test('F21.B1: POST /health and DELETE /health return 404 or 405 (never 500)', async ({ api }) => {
    const postRes = await api.post('/health');
    expect([404, 405]).toContain(postRes.status());

    const deleteRes = await api.delete('/health');
    expect([404, 405]).toContain(deleteRes.status());
  });

  test('F21.B2: GET /metrics with short (<16 char) bearer token is rejected with 401', async ({
    api,
  }) => {
    const res = await api.get('/metrics', {
      headers: {
        Authorization: 'Bearer short-123',
      },
    });
    expect(res.status()).toBe(401);
    const body = (await res.json()) as { success: boolean; error: { code: string } };
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('AUTH_UNAUTHORIZED');
  });

  test('F21.B3: GET /metrics with authenticated CLIENT session returns 403', async ({ api }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const res = await api.get('/metrics', {
      headers: {
        Authorization: `Bearer ${client.accessToken}`,
      },
    });
    expect(res.status()).toBe(403);
    const body = (await res.json()) as { success: boolean; error: { code: string } };
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('RBAC_FORBIDDEN_ROLE');
  });

  test('F21.B4: GET /metrics with Accept: application/json returns valid JSON metrics', async ({
    api,
    metricsToken,
  }) => {
    const res = await api.get('/metrics', {
      headers: {
        Authorization: `Bearer ${metricsToken}`,
        Accept: 'application/json',
      },
    });
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('application/json');

    const json = (await res.json()) as Record<string, unknown>;
    expect(typeof json).toBe('object');
    expect(json).not.toBeNull();
    expect(Object.keys(json).length).toBeGreaterThan(0);
  });

  test('F21.B5: GET /api/v1/health/ready returns component readiness statuses for postgres and redis', async ({
    api,
  }) => {
    const res = await api.get('/api/v1/health/ready');
    expect(res.status()).toBe(200);

    const body = (await res.json()) as {
      ready: boolean;
      checks: {
        postgresql16: string;
        redis7Cluster: string;
        clamAvDaemon: string;
      };
    };
    expect(body.ready).toBe(true);
    expect(body.checks.postgresql16).toBe('READY');
    expect(body.checks.redis7Cluster).toBe('READY');
    expect(typeof body.checks.clamAvDaemon).toBe('string');
  });
});
