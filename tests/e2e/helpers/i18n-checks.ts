import { expect, Page } from '@playwright/test';

export type SupportedLocale = 'fr' | 'en' | 'ar' | 'es';
export type TextDirection = 'ltr' | 'rtl';

const RAW_KEY_PATTERN =
  /\b(?:app|nav|roles|common|translation|user_settings|commercial|logistics|accounting|support|room_live|hero|kyc|compta|security|ux)\.[a-z][a-z0-9_.]*\b/g;

export async function assertNoRawTranslationKeys(page: Page): Promise<void> {
  const bodyText = await page.locator('body').innerText();
  const rawMatches = bodyText.match(RAW_KEY_PATTERN) ?? [];

  expect(
    rawMatches,
    `Untranslated raw i18n key(s) found on page ${page.url()}: ${rawMatches.join(', ')}`
  ).toEqual([]);
}

export async function assertLocaleAndDirection(
  page: Page,
  expectedLang: SupportedLocale,
  expectedDir: TextDirection
): Promise<void> {
  const html = page.locator('html');
  await expect(html).toHaveAttribute('lang', expectedLang);
  await expect(html).toHaveAttribute('dir', expectedDir);
}

export async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));

  expect(
    metrics.scrollWidth,
    `Horizontal overflow detected on ${page.url()}: scrollWidth=${metrics.scrollWidth} > clientWidth=${metrics.clientWidth}`
  ).toBeLessThanOrEqual(metrics.clientWidth);
}
