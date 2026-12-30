import { expect, test, type Page } from '@playwright/test';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

const logins = () => JSON.parse(readFileSync('.pg/e2e-logins.json', 'utf8')) as {
  password: string; emails: { owner: string; desk: string; staff: string };
};

async function signIn(page: Page, email: string) {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(logins().password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

function totp(secret: string) {
  const bits = [...secret].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const mac = createHmac('sha1', key).update(counter).digest();
  return String((mac.readUInt32BE(mac[19]! & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

const noSidewaysScroll = (page: Page) =>
  expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test.describe('component page', () => {
  test('fits a phone and works in every shop colour', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && !m.text().includes('images.unsplash') && errors.push(m.text()));
    await page.goto('/components');
    await expect(page.getByRole('heading', { name: 'Components' })).toBeVisible();
    await noSidewaysScroll(page);
    for (const colour of ['teal', 'berry', 'tangerine']) {
      await page.getByRole('button', { name: colour }).click();
      await expect(page.locator('html')).toHaveAttribute('data-accent', colour);
    }
    expect(errors).toEqual([]);
  });

  test('picking a service fills the bar', async ({ page }) => {
    await page.goto('/components');
    await expect(page.getByRole('button', { name: 'Choose a time' })).toBeDisabled();
    await page.getByRole('button', { name: /Haircut and fade/ }).click();
    await page.getByRole('button', { name: /Knotless braids/ }).click();
    await expect(page.getByText('GH₵410')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Choose a time' })).toBeEnabled();
  });

  test('a panel closes on Escape and hands focus back', async ({ page }) => {
    await page.goto('/components');
    const opener = page.getByRole('button', { name: 'Open a panel' });
    await opener.click();
    await expect(page.getByRole('dialog', { name: 'Kwame B.' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(opener).toBeFocused();
  });

  test('a message offers undo', async ({ page }) => {
    await page.goto('/components');
    await page.getByRole('button', { name: 'Show a message' }).click();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Put back' })).toBeVisible();
  });
});

test.describe('signing in', () => {
  test('a stranger is sent to sign in', async ({ page }) => {
    await page.goto('/account');
    await expect(page).toHaveURL(/\/sign-in$/);
  });

  test('a wrong password says so and stays put', async ({ page }) => {
    await page.goto('/sign-in');
    await page.getByLabel('Email').fill(logins().emails.desk);
    await page.getByLabel('Password').fill('not-the-password-at-all');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'do not match' })).toBeVisible();
    expect(page.url()).not.toContain('not-the-password');
  });

  test('front desk sees the whole day, then signs out', async ({ page }) => {
    await signIn(page, logins().emails.desk);
    await expect(page.getByText('with Kojo')).toBeVisible();
    await expect(page.getByText('with Yaw')).toBeVisible();
    await noSidewaysScroll(page);
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    await page.goto('/account');
    await expect(page).toHaveURL(/\/sign-in$/);
  });

  test('staff see only their own day', async ({ page }) => {
    await signIn(page, logins().emails.staff);
    await expect(page.getByText('with Kojo')).toBeVisible();
    await expect(page.getByText('with Yaw')).toHaveCount(0);
  });

  test('the owner sets up a second factor, then needs it', async ({ page }) => {
    await signIn(page, logins().emails.owner);
    await expect(page.getByRole('heading', { name: 'Protect the owner account' })).toBeVisible();
    await expect(page.getByText('with Kojo')).toHaveCount(0);
    await page.getByLabel('Password').fill(logins().password);
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByText('Cannot scan?').click();
    const key = await page.getByTestId('totp-key').innerText();
    await noSidewaysScroll(page);
    await page.getByLabel('Six-digit code').fill(totp(key));
    await page.getByRole('button', { name: 'Turn on' }).click();
    await expect(page.getByText('with Yaw')).toBeVisible();

    await page.getByRole('button', { name: 'Sign out' }).click();
    await signIn(page, logins().emails.owner);
    await expect(page.getByRole('heading', { name: 'One more step' })).toBeVisible();
    await page.getByLabel('Code from your authenticator app').fill(totp(key));
    await page.getByRole('button', { name: 'Check code' }).click();
    await expect(page.getByText('with Yaw')).toBeVisible();
  });
});
