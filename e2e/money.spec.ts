/** A deposit from end to end: set by the manager, owed by a customer, confirmed at the desk, seen by the owner. */
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { logins, noSidewaysScroll, signIn, watch } from './helpers.ts';

test('a deposit by MoMo, confirmed at the desk', async ({ browser }) => {
  test.setTimeout(120_000);
  const shop = logins().money;
  const tablet = { viewport: { width: 1180, height: 820 }, isMobile: false, hasTouch: false };

  const manager = await browser.newPage(tablet);
  const managerErrors = watch(manager);
  await signIn(manager, shop.emails.manager, shop.password);
  await manager.getByRole('link', { name: 'Deposits and texts' }).click();
  const rule = manager.getByRole('form', { name: 'Haircut and fade' });
  await rule.getByLabel('Deposit').selectOption('percent');
  await rule.getByLabel('Amount').fill('25');
  await rule.getByRole('button', { name: 'Save' }).click();
  await expect(manager.getByText('Saved')).toBeVisible();
  // Keys are the owner's alone.
  await expect(manager.getByRole('form', { name: 'Where deposits go' })).toHaveCount(0);

  const phone = await browser.newPage({ viewport: { width: 360, height: 780 } });
  const phoneErrors = watch(phone);
  await phone.goto(`/s/${shop.slug}`);
  await phone.getByRole('button', { name: /Haircut and fade/ }).click();
  await expect(phone.getByRole('button', { name: /Haircut and fade/ })).toContainText('deposit');
  await phone.getByRole('button', { name: /^Choose a time|^Continue/ }).click();
  // The soonest day with a time.
  await phone.locator('.slot:not([aria-pressed=true])').filter({ hasText: /^\d\d:\d\d$/ }).first().click();
  await phone.getByRole('button', { name: /^Continue/ }).click();
  await phone.getByLabel('Your name').fill('Esi');
  await phone.getByLabel('Phone number').fill('0241234567');
  await phone.getByRole('button', { name: 'Continue to the deposit' }).click();
  await expect(phone.getByRole('heading', { name: 'One more step' })).toBeVisible();
  const reference = (await phone.getByText(/^S[A-Z2-9]{7}$/).textContent())!;
  await noSidewaysScroll(phone);
  await phone.waitForTimeout(1500); // The page's entrance.
  await phone.screenshot({ path: 'docs/screenshots/phase4-deposit.png', fullPage: true });

  const desk = await browser.newPage(tablet);
  const deskErrors = watch(desk);
  await signIn(desk, shop.emails.desk, shop.password);
  await desk.getByRole('link', { name: 'Open the diary' }).click();
  const waiting = desk.locator('.diary-grid [role=button][aria-label^="Esi,"]');
  await expect(desk.getByRole('button', { name: 'Walk-in' })).toBeVisible();
  await desk.waitForTimeout(800);
  // The booking may be later than today.
  for (let day = 0; day < 7 && !(await waiting.isVisible().catch(() => false)); day++) {
    await desk.getByRole('button', { name: 'Day after' }).click();
    await desk.waitForTimeout(400);
  }
  await expect(waiting).toHaveAttribute('aria-label', /Waiting for deposit/);
  await waiting.click();
  await expect(desk.locator('dialog[open]')).toContainText(reference);
  await desk.getByRole('button', { name: 'I have the MoMo money' }).click();
  await expect(waiting).toHaveAttribute('aria-label', /Booked/);

  await phone.getByRole('button', { name: 'I have paid' }).click();
  await expect(phone.getByText('Deposit GH₵15 paid')).toBeVisible();
  await phone.screenshot({ path: 'docs/screenshots/phase4-booked.png', fullPage: true });

  // The job worker writes the confirmation; with no SMS key it goes to a file.
  await expect.poll(() => { try { return readFileSync('.pg/sms.log', 'utf8'); } catch { return ''; } }, { timeout: 45_000 })
    .toContain('+233241234567 Sample Barbers: you are booked');

  // One finished visit, so the charts have something to show.
  await desk.goto('/diary');
  await desk.getByRole('button', { name: 'Walk-in' }).click();
  await desk.locator('dialog[open]').getByLabel('Name (optional)').fill('Yoofi');
  await desk.locator('dialog[open]').getByRole('button', { name: /^(Kojo|Yaw) at \d\d:\d\d$/ }).first().click();
  const walkIn = desk.locator('.diary-grid [role=button][aria-label^="Yoofi,"]');
  for (const step of ['Start', 'Finish']) {
    await walkIn.click();
    await desk.locator('dialog[open]').getByRole('button', { name: step, exact: true }).click();
    await desk.waitForTimeout(600);
  }
  await expect(walkIn).toHaveAttribute('aria-label', /Finished/);

  await manager.getByRole('link', { name: 'Owner' }).click();
  await expect(manager.getByRole('heading', { name: 'Today at a glance' })).toBeVisible();
  await expect(manager.getByText('deposits held')).toBeVisible();
  await expect(manager.getByRole('img', { name: /^Takings by day/ }).locator('svg').first()).toBeVisible();
  await manager.waitForTimeout(2000); // Charts draw themselves in.
  await manager.screenshot({ path: 'docs/screenshots/phase4-owner.png', fullPage: true });
  await manager.setViewportSize({ width: 360, height: 780 });
  await noSidewaysScroll(manager);
  expect([...managerErrors, ...phoneErrors, ...deskErrors]).toEqual([]);
});
