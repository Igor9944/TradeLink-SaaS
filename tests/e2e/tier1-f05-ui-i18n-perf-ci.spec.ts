import { expect, test } from './fixtures/test.fixture';
import { authedApiCall } from './helpers/api-client';
import { registerVerifyAndLogin } from './helpers/auth-fixtures';
import {
  assertLocaleAndDirection,
  assertNoRawTranslationKeys,
} from './helpers/i18n-checks';

test.describe('Tier 1 — F17 (i18n/RTL), F18 (Accessibility), F20 (LCP < 2s & Assets) & F21 (Observability)', () => {
  // =========================================================================
  // F17: Multilingue / i18n & RTL (5)
  // =========================================================================

  test('F17.1: public navbar switches FR -> EN -> AR with lang="ar" and dir="rtl"', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/');
    await assertLocaleAndDirection(page, 'fr', 'ltr');

    await page.locator('header').getByRole('button', { name: 'EN', exact: true }).click();
    await assertLocaleAndDirection(page, 'en', 'ltr');

    await page.locator('header').getByRole('button', { name: 'عربي', exact: true }).click();
    await assertLocaleAndDirection(page, 'ar', 'rtl');

    await assertCleanPage(page);
  });

  test('F17.2: selected locale persists across reload via localStorage.tradelink_preferred_locale', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/');
    await page.locator('header').getByRole('button', { name: 'EN', exact: true }).click();
    await assertLocaleAndDirection(page, 'en', 'ltr');

    const storedLocale = await page.evaluate(() =>
      window.localStorage.getItem('tradelink_preferred_locale')
    );
    expect(storedLocale).toBe('en');

    await page.reload();
    await assertLocaleAndDirection(page, 'en', 'ltr');
    await assertCleanPage(page);
  });

  test('F17.3: Spanish (es) locale is supported cleanly with lang="es" and dir="ltr"', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/');

    const esButton = page
      .locator('header')
      .getByRole('button', { name: /^(ES|Español)$/i })
      .first();
    await expect(esButton).toBeVisible();
    await esButton.click();

    await assertLocaleAndDirection(page, 'es', 'ltr');
    await assertNoRawTranslationKeys(page);
    await assertCleanPage(page);
  });

  test('F17.4: switching back AR -> FR restores dir="ltr" and lang="fr"', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/');

    await page.locator('header').getByRole('button', { name: 'عربي', exact: true }).click();
    await assertLocaleAndDirection(page, 'ar', 'rtl');

    await page.locator('header').getByRole('button', { name: 'FR', exact: true }).click();
    await assertLocaleAndDirection(page, 'fr', 'ltr');

    await assertCleanPage(page);
  });

  test('F17.5: zero raw i18n keys on /, /catalogue, /login, and /register across FR/EN/AR', async ({
    page,
    assertCleanPage,
  }) => {
    for (const route of ['/', '/catalogue', '/login', '/register']) {
      await page.goto(route);
      await assertNoRawTranslationKeys(page);

      await page.locator('header').getByRole('button', { name: 'EN', exact: true }).click();
      await assertNoRawTranslationKeys(page);

      await page.locator('header').getByRole('button', { name: 'عربي', exact: true }).click();
      await assertNoRawTranslationKeys(page);

      await page.locator('header').getByRole('button', { name: 'FR', exact: true }).click();
    }

    await assertCleanPage(page);
  });

  // =========================================================================
  // F18: UI / Accessibilité (a11y) (5)
  // =========================================================================

  test('F18.1: all visible <img> elements across public and auth pages have non-empty alt', async ({
    page,
    assertCleanPage,
  }) => {
    for (const route of ['/', '/catalogue', '/login', '/register']) {
      await page.goto(route);
      await page.waitForLoadState('networkidle');

      const missingAltImgs = await page.evaluate(() => {
        const imgs = Array.from(document.querySelectorAll('img'));
        return imgs
          .filter((img) => {
            const style = window.getComputedStyle(img);
            return style.display !== 'none' && style.visibility !== 'hidden';
          })
          .filter((img) => (img.getAttribute('alt') || '').trim().length === 0)
          .map((img) => img.getAttribute('src') || img.src);
      });

      expect(
        missingAltImgs,
        `Images missing non-empty alt on ${route}: ${missingAltImgs.join(', ')}`
      ).toEqual([]);
    }

    await assertCleanPage(page);
  });

  test('F18.2: form inputs on /login and /register have accessible labels via getByLabel', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/login');
    await expect(page.getByLabel(/Email professionnel/i)).toBeVisible();
    await expect(page.getByLabel(/Mot de passe/i)).toBeVisible();

    await page.goto('/register');
    await expect(page.getByLabel(/Nom du Représentant Légal/i)).toBeVisible();
    await expect(page.getByLabel(/Raison Sociale de l'Entreprise/i)).toBeVisible();
    await expect(page.getByLabel(/Email Professionnel/i)).toBeVisible();
    await expect(page.getByLabel(/Téléphone Mobile/i)).toBeVisible();
    await expect(page.getByLabel(/Identifiant Fiscal/i)).toBeVisible();
    await expect(page.getByLabel(/Adresse du Siège Social/i)).toBeVisible();
    await expect(page.getByLabel(/Mot de passe/i)).toBeVisible();

    await assertCleanPage(page);
  });

  test('F18.3: product detail modal ("Fiche Détail") on /catalogue closes via Escape key', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/catalogue');

    const detailBtn = page.getByRole('button', { name: 'Fiche Détail' }).first();
    await expect(detailBtn).toBeVisible();
    await detailBtn.click();

    const modalText = page.getByText('Gouvernance de Confidentialité B2B :');
    await expect(modalText).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(modalText).toBeHidden();

    await assertCleanPage(page);
  });

  test('F18.4: keyboard Tab navigation reaches primary buttons and links cleanly', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/login');

    const focusedTags: string[] = [];
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      const tag = await page.evaluate(() => {
        const el = document.activeElement;
        return el ? `${el.tagName}:${el.getAttribute('href') || el.getAttribute('type') || ''}` : '';
      });
      if (tag) {
        focusedTags.push(tag);
      }
    }

    expect(focusedTags.some((t) => t.startsWith('A:') || t.startsWith('BUTTON:'))).toBe(true);
    expect(focusedTags.some((t) => t.startsWith('INPUT:'))).toBe(true);

    await assertCleanPage(page);
  });

  test('F18.5: toast notifications carry accessible role="status" or role="alert"', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/contact');
    await page.getByPlaceholder('Ex: Youssef Berrada').fill('Amina Test');
    await page.getByPlaceholder('Ex: Atlas Import S.A.').fill('Atlas A11y SARL');
    await page.getByPlaceholder('contact@entreprise.com').fill('amina@atlas-a11y.ma');
    await page.getByPlaceholder('+212 / +33 / +49...').fill('+212600001122');
    await page.getByPlaceholder(/Précisez votre volume annuel/).fill('Test accessibilité toast');
    await page.getByRole('button', { name: 'Envoyer la Demande Commerciale' }).click();

    const statusOrAlert = page.locator('[role="status"], [role="alert"]').first();
    await expect(statusOrAlert).toBeVisible();
    await assertCleanPage(page);
  });

  // =========================================================================
  // F20: Performance (LCP < 2s & Assets 200) (5)
  // =========================================================================

  test('F20.1: landing page (/) LCP is strictly below 2000ms', async ({
    page,
    measureLcpMs,
    assertCleanPage,
  }) => {
    await page.goto('/');
    const lcpMs = await measureLcpMs(page);
    expect(lcpMs).toBeGreaterThan(0);
    expect(lcpMs).toBeLessThan(2000);
    await assertCleanPage(page);
  });

  test('F20.2: public catalogue (/catalogue) LCP is strictly below 2000ms', async ({
    page,
    measureLcpMs,
    assertCleanPage,
  }) => {
    await page.goto('/catalogue');
    const lcpMs = await measureLcpMs(page);
    expect(lcpMs).toBeGreaterThan(0);
    expect(lcpMs).toBeLessThan(2000);
    await assertCleanPage(page);
  });

  test('F20.3: login page (/login) LCP is strictly below 2000ms', async ({
    page,
    measureLcpMs,
    assertCleanPage,
  }) => {
    await page.goto('/login');
    const lcpMs = await measureLcpMs(page);
    expect(lcpMs).toBeGreaterThan(0);
    expect(lcpMs).toBeLessThan(2000);
    await assertCleanPage(page);
  });

  test('F20.4: register page (/register) LCP is strictly below 2000ms', async ({
    page,
    measureLcpMs,
    assertCleanPage,
  }) => {
    await page.goto('/register');
    const lcpMs = await measureLcpMs(page);
    expect(lcpMs).toBeGreaterThan(0);
    expect(lcpMs).toBeLessThan(2000);
    await assertCleanPage(page);
  });

  test('F20.5: static CSS, JS, and font assets load with HTTP 200 and zero 404s', async ({
    page,
    webBaseUrl,
    assertCleanPage,
  }) => {
    const failedAssets: string[] = [];
    let loadedAssetCount = 0;

    page.on('response', (res) => {
      const url = res.url();
      if (!url.startsWith(webBaseUrl)) return;
      const isStaticAsset = /\.(css|js|mjs|woff2?|ttf|png|webp|svg|jpg)(\?.*)?$/i.test(url);
      if (isStaticAsset) {
        if (res.status() >= 400) {
          failedAssets.push(`${res.status()} ${url}`);
        } else {
          loadedAssetCount += 1;
        }
      }
    });

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    expect(loadedAssetCount).toBeGreaterThan(0);
    expect(failedAssets, `Failed static assets: ${failedAssets.join(', ')}`).toEqual([]);
    await assertCleanPage(page);
  });

  // =========================================================================
  // F21: Observabilité, Correlation ID, /metrics, /health/ready & Analytics (5)
  // =========================================================================

  test('F21.1: API responses include X-Correlation-Id / X-Request-Id correlation header', async ({
    api,
  }) => {
    const customCorrelation = 'corr-e2e-trace-12345';
    const res = await api.get('/api/v1/health', {
      headers: { 'X-Correlation-ID': customCorrelation },
    });
    expect(res.status()).toBe(200);
    const headers = res.headers();
    const corrHeader = headers['x-correlation-id'] || headers['x-request-id'];
    expect(corrHeader).toBe(customCorrelation);
  });

  test('F21.2: GET /metrics returns Prometheus counters with valid scrape token', async ({
    api,
    metricsToken,
  }) => {
    const res = await api.get('/metrics', {
      headers: { Authorization: `Bearer ${metricsToken}` },
    });
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('text/plain');
    const body = await res.text();
    expect(body).toContain('# HELP');
    expect(body).toContain('# TYPE');
  });

  test('F21.3: GET /metrics rejects invalid bearer token with 401', async ({ api }) => {
    const res = await api.get('/metrics', {
      headers: { Authorization: 'Bearer invalid-scrape-token-xyz' },
    });
    expect(res.status()).toBe(401);
  });

  test('F21.4: GET /health/ready verifies PostgreSQL and Redis readiness status', async ({
    api,
  }) => {
    const res = await api.get('/health/ready');
    expect(res.status()).toBe(200);
    const body = (await res.json()) as {
      ready: boolean;
      checks: { postgresql16: string; redis7Cluster: string };
    };
    expect(body.ready).toBe(true);
    expect(body.checks.postgresql16).toBe('READY');
    expect(body.checks.redis7Cluster).toBe('READY');
  });

  test('F21.5: /api/v1/analytics/dashboard requires auth (401) and serves authorized metrics (200)', async ({
    api,
  }) => {
    const unauthed = await api.get('/api/v1/analytics/dashboard');
    expect(unauthed.status()).toBe(401);

    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const authed = await authedApiCall(
      api,
      client.session,
      'GET',
      '/api/v1/analytics/dashboard',
      { params: { period: '30D' } }
    );
    expect(authed.status()).toBe(200);
    const json = (await authed.json()) as { success: boolean; data: Record<string, unknown> };
    expect(json.success).toBe(true);
    expect(json.data).toBeTruthy();
  });
});
