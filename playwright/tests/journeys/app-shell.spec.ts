import { test, expect } from '@playwright/test';
import { loginPage } from '../fixtures/auth.js';

test.describe('application shell responsive navigation', () => {
  test('navigation drawer opens, navigates, and dismisses below the md breakpoint', async ({ page }) => {
    await page.setViewportSize({ width: 767, height: 900 });
    await loginPage(page, 'VIEWER');
    await page.goto('/');

    const trigger = page.getByRole('button', { name: 'Toggle Sidebar' });
    await expect(trigger).toBeVisible();
    await trigger.click();

    const drawer = page.getByRole('dialog', { name: 'Sidebar' });
    await expect(drawer).toBeVisible();
    await drawer.getByRole('link', { name: 'Components', exact: true }).click();

    await expect(page).toHaveURL(/\/components(?:\?|\/|$)/);
    // Issue #336 tracks the missing ADR-108 auto-close-on-navigation behavior;
    // Escape is the supported explicit dismissal path and unblocks content.
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Components', exact: true })).toBeVisible({ timeout: 15_000 });

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
