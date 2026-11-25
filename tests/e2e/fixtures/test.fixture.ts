import { APIRequestContext, ConsoleMessage, expect, Page, request as playwrightRequest, Response } from '@playwright/test';
import { serversTest } from './servers.fixture';

export interface PageErrorTracker {
  consoleErrors: string[];
  pageErrors: string[];
  httpErrors: string[];
  expectedErrorsAllowed: boolean;
}

export interface E2ETestFixtures {
  api: APIRequestContext;
  allowExpectedErrors: () => void;
  assertCleanPage: (targetPage?: Page) => Promise<void>;
  assertNoBrokenImages: (targetPage?: Page) => Promise<void>;
  measureLcpMs: (targetPage?: Page) => Promise<number>;
}

const LOCAL_ASSET_PATH_REGEX = /^\/(?:images|logos|icons|assets)\//;

export const test = serversTest.extend<E2ETestFixtures>({
  api: async ({ apiBaseUrl }, use) => {
    const apiContext = await playwrightRequest.newContext({
      baseURL: apiBaseUrl,
    });
    try {
      await use(apiContext);
    } finally {
      await apiContext.dispose();
    }
  },

  context: async ({ browser, webBaseUrl }, use) => {
    const context = await browser.newContext({
      baseURL: webBaseUrl,
    });
    try {
      await use(context);
    } finally {
      await context.close();
    }
  },

  page: async ({ context, webBaseUrl }, use, testInfo) => {
    const page = await context.newPage();

    await page.addInitScript(() => {
      const globalWin = window as unknown as {
        __tradelinkLcpMs?: number;
        __tradelinkLcpDone?: boolean;
      };
      globalWin.__tradelinkLcpMs = 0;
      globalWin.__tradelinkLcpDone = false;

      if (typeof PerformanceObserver === 'function') {
        try {
          const observer = new PerformanceObserver((entryList) => {
            const entries = entryList.getEntries();
            const last = entries[entries.length - 1];
            if (last) {
              globalWin.__tradelinkLcpMs = last.startTime;
              globalWin.__tradelinkLcpDone = true;
            }
          });
          observer.observe({ type: 'largest-contentful-paint', buffered: true });
        } catch {
          // Browser does not support LCP entry type
        }
      }
    });

    const tracker: PageErrorTracker = {
      consoleErrors: [],
      pageErrors: [],
      httpErrors: [],
      expectedErrorsAllowed: false,
    };

    const pageTrackers = new WeakMap<Page, PageErrorTracker>();
    pageTrackers.set(page, tracker);

    (page as unknown as { __e2eTracker?: PageErrorTracker }).__e2eTracker = tracker;

    const onConsole = (msg: ConsoleMessage) => {
      if (msg.type() === 'error') {
        tracker.consoleErrors.push(msg.text());
      }
    };

    const onPageError = (err: Error) => {
      tracker.pageErrors.push(err.message || String(err));
    };

    const onResponse = (response: Response) => {
      const status = response.status();
      const urlStr = response.url();
      if (status >= 500) {
        tracker.httpErrors.push(`${status} ${response.request().method()} ${urlStr}`);
        return;
      }

      if (status >= 400 && urlStr.startsWith(webBaseUrl)) {
        try {
          const parsed = new URL(urlStr);
          if (LOCAL_ASSET_PATH_REGEX.test(parsed.pathname)) {
            tracker.httpErrors.push(`${status} ASSET ${parsed.pathname}`);
          }
        } catch {
          // Ignore malformed URL
        }
      }
    };

    page.on('console', onConsole);
    page.on('pageerror', onPageError);
    page.on('response', onResponse);

    try {
      await use(page);

      if (!tracker.expectedErrorsAllowed && testInfo.status === testInfo.expectedStatus) {
        expect(
          tracker.consoleErrors,
          `Unexpected browser console.error(s): ${tracker.consoleErrors.join(' | ')}`
        ).toEqual([]);
        expect(
          tracker.pageErrors,
          `Unexpected uncaught pageerror(s): ${tracker.pageErrors.join(' | ')}`
        ).toEqual([]);
        expect(
          tracker.httpErrors,
          `Unexpected HTTP 5xx/asset 4xx response(s): ${tracker.httpErrors.join(' | ')}`
        ).toEqual([]);
      }
    } finally {
      page.off('console', onConsole);
      page.off('pageerror', onPageError);
      page.off('response', onResponse);
    }
  },

  allowExpectedErrors: async ({ page }, use) => {
    const allow = () => {
      const tracker = (page as unknown as { __e2eTracker?: PageErrorTracker }).__e2eTracker;
      if (tracker) {
        tracker.expectedErrorsAllowed = true;
      }
    };
    await use(allow);
  },

  assertCleanPage: async ({ page }, use) => {
    const assertClean = async (targetPage?: Page) => {
      const p = targetPage ?? page;
      await p.waitForLoadState('domcontentloaded');
      const tracker = (p as unknown as { __e2eTracker?: PageErrorTracker }).__e2eTracker;
      if (tracker && !tracker.expectedErrorsAllowed) {
        expect(
          tracker.consoleErrors,
          `Console errors detected: ${tracker.consoleErrors.join(' | ')}`
        ).toEqual([]);
        expect(
          tracker.pageErrors,
          `Uncaught page errors detected: ${tracker.pageErrors.join(' | ')}`
        ).toEqual([]);
        expect(
          tracker.httpErrors,
          `Unexpected HTTP errors detected: ${tracker.httpErrors.join(' | ')}`
        ).toEqual([]);
      }
    };
    await use(assertClean);
  },

  assertNoBrokenImages: async ({ page }, use) => {
    const checkImages = async (targetPage?: Page) => {
      const p = targetPage ?? page;
      await p.waitForLoadState('networkidle');

      const imgCount = await p.locator('img').count();
      for (let i = 0; i < imgCount; i++) {
        const imgLocator = p.locator('img').nth(i);
        const isVisible = await imgLocator.isVisible();
        if (isVisible) {
          await imgLocator.scrollIntoViewIfNeeded();
        }
      }

      await p.waitForLoadState('networkidle');

      const brokenImages = await p.evaluate(async () => {
        const imgs = Array.from(document.querySelectorAll('img'));
        const failures: Array<{ src: string; alt: string; complete: boolean; naturalWidth: number }> = [];

        for (const img of imgs) {
          const style = window.getComputedStyle(img);
          if (style.display === 'none' || style.visibility === 'hidden') {
            continue;
          }

          if (!img.complete) {
            await new Promise<void>((resolve) => {
              const timer = window.setTimeout(resolve, 4000);
              img.addEventListener(
                'load',
                () => {
                  window.clearTimeout(timer);
                  resolve();
                },
                { once: true }
              );
              img.addEventListener(
                'error',
                () => {
                  window.clearTimeout(timer);
                  resolve();
                },
                { once: true }
              );
            });
          }

          if (!img.complete || img.naturalWidth <= 0) {
            failures.push({
              src: img.getAttribute('src') || img.src,
              alt: img.alt,
              complete: img.complete,
              naturalWidth: img.naturalWidth,
            });
          }
        }

        return failures;
      });

      expect(
        brokenImages,
        `Broken image(s) detected: ${JSON.stringify(brokenImages)}`
      ).toEqual([]);
    };

    await use(checkImages);
  },

  measureLcpMs: async ({ page }, use) => {
    const measure = async (targetPage?: Page): Promise<number> => {
      const p = targetPage ?? page;
      await p.waitForLoadState('load');
      await p.waitForLoadState('networkidle');

      try {
        await p.waitForFunction(
          () => {
            const globalWin = window as unknown as {
              __tradelinkLcpMs?: number;
              __tradelinkLcpDone?: boolean;
            };
            return (
              globalWin.__tradelinkLcpDone === true &&
              typeof globalWin.__tradelinkLcpMs === 'number' &&
              globalWin.__tradelinkLcpMs > 0
            );
          },
          undefined,
          { timeout: 1500 }
        );
      } catch {
        throw new Error(
          `PerformanceObserver captured 0 largest-contentful-paint entries within 1500ms on ${p.url()}`
        );
      }

      const lcpMs = await p.evaluate(() => {
        const globalWin = window as unknown as {
          __tradelinkLcpMs?: number;
        };
        return globalWin.__tradelinkLcpMs ?? 0;
      });

      if (!(lcpMs > 0)) {
        throw new Error(`Invalid LCP measurement (${lcpMs}) on ${p.url()}`);
      }

      return Math.round(lcpMs);
    };
    await use(measure);
  },
});

export { expect };
