//! Accessibility + keyboard end-to-end checks for the production web bundle.
//!
//! These run in a real browser against `vite preview` (no Tauri IPC), which is
//! exactly where the launch gate falls back to the on-device account form and
//! its local-only path. They cover the failure classes unit tests in jsdom
//! cannot see: computed focus rings, real layout overflow, live-region
//! announcements and WCAG axe scans of interactive states.

import { expect, test, type Page } from '@playwright/test';

async function axeViolations(page: Page): Promise<string[]> {
  await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' });
  return page.evaluate(async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const axe = (window as any).axe;
    const result = await axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
    });
    return result.violations.map((v: { id: string }) => v.id);
  });
}

test('launch gate exposes a landmark heading and keyboard-reachable local-only path', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Welcome to SnapFind' })).toBeVisible();

  // Walk the tab order: the local-only button must be reachable without a
  // pointer and keep a visible focus indicator (no outline:none regression).
  const localOnly = page.getByRole('button', { name: 'Use SnapFind without an account' });
  await expect(localOnly).toBeVisible();
  let reached = false;
  for (let i = 0; i < 20; i += 1) {
    await page.keyboard.press('Tab');
    const focused = await localOnly.evaluate((el) => document.activeElement === el);
    if (focused) {
      reached = true;
      break;
    }
  }
  expect(reached, 'local-only button reachable via Tab').toBe(true);

  const outline = await localOnly.evaluate((el) => {
    const style = getComputedStyle(el);
    return { width: style.outlineWidth, style: style.outlineStyle };
  });
  expect(outline.style !== 'none' || outline.width !== '0px').toBe(true);
});

test('on-device account form validates inline and announces errors via role=alert', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByText('Cloud sign-in is not configured')).toBeVisible();

  // Switch the local form to sign-up mode via its aria-pressed tab.
  await page.getByRole('button', { name: 'Create account' }).first().click();

  await page.getByLabel('Username').fill('ab');
  await page.getByLabel('Password').fill('short');
  await page.getByTestId('local-auth-submit').click();
  const alert = page.getByRole('alert');
  await expect(alert).toBeVisible();
  await expect(alert).toContainText('Use 3–32 letters, numbers, dots, dashes or underscores.');

  // Fix the username; the short password must now be reported.
  await page.getByLabel('Username').fill('mohit_1');
  await page.getByTestId('local-auth-submit').click();
  await expect(alert).toContainText('Use a password with at least 8 characters.');
});

test('on-device account form in sign-up mode has no axe violations', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Create account' }).first().click();
  await expect(page.getByLabel('Username')).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
});

test('auth gate fits a 320px viewport without horizontal scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  await expect(page.getByText('Cloud sign-in is not configured')).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
