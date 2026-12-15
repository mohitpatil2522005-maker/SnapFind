//! Web-build smoke test: the production bundle boots in a real browser,
//! the launch gate falls back to the local-only path when Tauri IPC is
//! absent (plain browser), and no uncaught page error escapes.

import { expect, test } from '@playwright/test';

test('app boots to the auth gate without crashing', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.goto('/');
  await expect(page).toHaveTitle(/SnapFind/);

  // Without Tauri IPC there is no Supabase config, so the gate must offer
  // the local-only path instead of a dead sign-in form.
  await expect(page.getByText('Cloud sign-in is not configured')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Use SnapFind without an account' })).toBeVisible();

  expect(pageErrors, `uncaught page errors: ${pageErrors.join('; ')}`).toEqual([]);
});

test('auth gate has no axe violations in a real browser (contrast included)', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Cloud sign-in is not configured')).toBeVisible();

  await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' });
  const violations = await page.evaluate(async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const axe = (window as any).axe;
    const result = await axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
    });
    return result.violations.map((v: { id: string }) => v.id);
  });
  expect(violations).toEqual([]);
});
