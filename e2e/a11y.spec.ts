/** Phase 5: every screen against axe's WCAG A and AA rules, booking by keyboard, and narrow screens. */
import { expect, test, type Page } from '@playwright/test';
import { createRequire } from 'node:module';
import { logins, noSidewaysScroll, signIn, watch } from './helpers.ts';

const axe = createRequire(import.meta.url).resolve('axe-core');

/** What axe finds, one line a problem, so a failure says where to look. */
async function problems(page: Page, where: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.addScriptTag({ path: axe });
  const found = await page.evaluate(async () => {
    // The diary's grid roles and its cards' <article role=button> are written by the calendar library.
    const report = await (window as any).axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] });
    const library: Record<string, string> = { 'aria-required-children': '.ec', 'aria-allowed-role': '.ec-event' };
    return report.violations.flatMap((v: any) => {
      const nodes = v.nodes.filter((n: any) => !library[v.id] || !document.querySelector(n.target.join(' '))?.matches(`${library[v.id]}, .ec-body`));
      return nodes.length ? [`${v.impact} ${v.id} ×${nodes.length}: ${nodes.slice(0, 3).map((n: any) => n.target.join(' ')).join(' | ')}`] : [];
    });
  });
  return found.map((line: string) => `${where}: ${line}`);
}

test.use({ contextOptions: { reducedMotion: 'reduce' } });

test('the customer pages', async ({ page }) => {
  const errors = watch(page);
  const { slug } = logins().money;
  const found: string[] = [];
  await page.goto(`/s/${slug}`);
  await expect(page.getByRole('button', { name: /Haircut and fade/ })).toBeVisible();
  found.push(...await problems(page, 'shop'));
  await page.goto(`/s/${slug}/book`);
  await page.waitForLoadState('networkidle');
  found.push(...await problems(page, 'booking, first step'));
  await page.goto(`/s/${slug}/queue`);
  await page.waitForLoadState('networkidle');
  found.push(...await problems(page, 'queue'));
  await page.goto(`/sign-in`);
  found.push(...await problems(page, 'sign in'));
  expect(found).toEqual([]);
  expect(errors).toEqual([]);
});

test('booking with the keyboard alone, on a 360px screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  const { slug } = logins().money;
  const found: string[] = [];
  /** Tabs until the focused thing matches, then returns. Fails if the keyboard cannot reach it. */
  async function reach(name: RegExp) {
    for (let i = 0; i < 80; i++) {
      const label = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement & { labels?: NodeListOf<HTMLLabelElement> };
        if (!el || el === document.body) return '';
        return el.getAttribute('aria-label') || el.labels?.[0]?.textContent || el.textContent || '';
      });
      if (name.test(label.trim())) return;
      await page.keyboard.press('Tab');
    }
    throw new Error(`The keyboard never reached ${name}`);
  }
  await page.goto(`/s/${slug}`);
  await expect(page.getByRole('button', { name: /Haircut and fade/ })).toBeVisible();
  await reach(/Haircut and fade/);
  await page.keyboard.press('Space');
  await reach(/^(Choose a time|Continue)/);
  await page.keyboard.press('Enter');
  await expect(page.locator('.slot').filter({ hasText: /^\d\d:\d\d$/ }).first()).toBeVisible();
  await noSidewaysScroll(page);
  found.push(...await problems(page, 'booking, times'));
  await reach(/^\d\d:\d\d$/);
  await page.keyboard.press('Enter');
  await reach(/^Continue/);
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Your name')).toBeVisible();
  found.push(...await problems(page, 'booking, details'));
  await reach(/Your name/);
  await page.keyboard.type('<img src=x onerror="window.__ran=1">');
  await reach(/Phone number/);
  await page.keyboard.type('0209990001');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: /One more step|booked/i })).toBeVisible();
  await noSidewaysScroll(page);
  found.push(...await problems(page, 'ticket'));
  expect(await page.evaluate(() => (window as any).__ran)).toBeUndefined();
  expect(found).toEqual([]);
});

test('the staff screens', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1180, height: 820 });
  const errors = watch(page);
  const shop = logins().money;
  await signIn(page, shop.emails.manager, shop.password);
  await expect(page.getByRole('link', { name: 'Open the diary' })).toBeVisible();
  const found = await problems(page, 'account');
  for (const path of ['/diary', '/clients', '/setup', '/money', '/owner']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(800);
    found.push(...await problems(page, path));
  }
  // A name a stranger typed is shown as written and never run.
  await page.goto('/diary');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Walk-in' }).click();
  await expect(page.locator('dialog[open]')).toBeVisible();
  found.push(...await problems(page, 'walk-in sheet'));
  expect(await page.evaluate(() => (window as any).__ran)).toBeUndefined();
  expect(found).toEqual([]);
  expect(errors).toEqual([]);
});
