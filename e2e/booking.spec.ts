/** A new shop set up, then a customer booking it, moving and cancelling, all on a phone-sized screen. */
import { expect, test, type Page } from '@playwright/test';
import { logins, noSidewaysScroll, signIn, totp, watch } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

const slug = `e2e-${Date.now().toString(36)}`;
let link = '';

test('the owner sets up a shop and publishes it', async ({ page }) => {
  const errors = watch(page);
  const { email, password } = logins().blank;
  await signIn(page, email, password);
  await expect(page.getByRole('heading', { name: 'Protect the owner account' })).toBeVisible();
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByText('Cannot scan?').click();
  await page.getByLabel('Six-digit code').fill(totp(await page.getByTestId('totp-key').innerText()));
  await page.getByRole('button', { name: 'Turn on' }).click();
  await page.getByRole('link', { name: 'Set up your shop' }).click();

  await page.getByLabel('Shop name').fill('Kings Cuts');
  await page.getByLabel('Page address').fill(slug);
  await page.getByLabel('Where you are').fill('Ring Road, Accra');
  await page.getByLabel('Colour').selectOption('berry');
  await page.locator('input[type=file]').setInputFiles('docs/screenshots/phase1-sign-in.png');
  await expect(page.getByRole('button', { name: 'Remove' })).toBeVisible();
  await page.getByRole('button', { name: 'Save shop' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Shop saved' })).toBeVisible();
  await noSidewaysScroll(page);

  await page.getByRole('button', { name: '2. Services' }).click();
  await page.getByRole('button', { name: 'Add sample services' }).click();
  await expect(page.getByRole('button', { name: /Haircut and fade/ })).toBeVisible();
  await page.getByLabel('Chairs in the shop').fill('2');
  await page.getByRole('button', { name: 'Save chairs' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Chairs saved' })).toBeVisible();

  await page.getByRole('button', { name: '3. Team' }).click();
  await page.getByRole('button', { name: 'Add a person' }).click();
  await page.getByLabel('Name customers see').fill('Kwesi');
  await page.getByLabel('What they do').fill('Barber');
  await noSidewaysScroll(page);
  await page.getByRole('button', { name: 'Save person' }).click();
  await expect(page.getByRole('button', { name: /Kwesi/ })).toBeVisible();

  await page.getByRole('button', { name: '4. Publish' }).click();
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your page is live' })).toBeVisible();
  expect(errors).toEqual([]);
});

/** A day far enough ahead that the booking can still be moved. */
const laterDay = (page: Page) => page.getByRole('group', { name: 'Day' }).locator('button:not(:disabled)').nth(2);

test('a customer books from the shop page', async ({ page }) => {
  const errors = watch(page);
  await page.goto(`/s/${slug}`);
  await expect(page.getByRole('heading', { name: 'Kings Cuts' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'berry');
  await noSidewaysScroll(page);
  await page.getByRole('button', { name: /Haircut and fade/ }).click();
  await page.getByRole('button', { name: 'Choose a time' }).click();

  await page.getByRole('button', { name: /Beard line-up/ }).click();
  await laterDay(page).click();
  await page.getByRole('group', { name: 'Time' }).first().getByRole('button').first().click();
  await noSidewaysScroll(page);
  await page.getByRole('button', { name: /^Continue ·/ }).click();

  await expect(page.getByRole('heading', { name: 'Nearly yours' })).toBeVisible();
  await expect(page.getByText(/We are holding/)).toBeVisible();
  await page.getByRole('button', { name: 'Confirm booking' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Enter your name' })).toBeVisible();
  await page.getByLabel('Your name').fill('Yaa Test');
  await page.getByLabel('Phone number').fill('12');
  await page.getByRole('button', { name: 'Confirm booking' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'phone number we can reach' })).toBeVisible();
  await page.getByLabel('Phone number').fill('024 123 4567');
  await page.getByRole('button', { name: 'Confirm booking' }).click();

  await expect(page.getByRole('heading', { name: 'You’re booked' })).toBeVisible();
  await expect(page.getByText('Yaa Test')).toBeVisible();
  await expect(page.getByText('GH₵80')).toBeVisible();
  await noSidewaysScroll(page);
  link = page.url();
  expect(link).toMatch(/\/booking\?new=1#[\w-]{43}$/);

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Add to calendar' }).click();
  expect((await download).suggestedFilename()).toBe('booking.ics');
  // The browser logs the refused phone number above; nothing else may.
  expect(errors.filter((e) => !(e.includes('400') && e.endsWith('/confirm')))).toEqual([]);
});

test('the private link moves and then cancels the booking', async ({ page }) => {
  const errors = watch(page);
  await page.goto(link.replace('?new=1', ''));
  await expect(page.getByRole('heading', { name: 'Your booking' })).toBeVisible();
  const before = await page.locator('.ticket').innerText();

  await page.getByRole('button', { name: 'Move', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Move' });
  await sheet.getByRole('group', { name: 'Day' }).locator('button:not(:disabled)').nth(3).click();
  await sheet.getByRole('group', { name: 'Time' }).first().getByRole('button').nth(2).click();
  await expect(page.getByRole('status').filter({ hasText: 'Moved' })).toBeVisible();
  expect(await page.locator('.ticket').innerText()).not.toBe(before);

  await page.getByRole('button', { name: 'Cancel booking' }).click();
  await page.getByRole('button', { name: 'Yes, cancel it' }).click();
  await expect(page.getByRole('heading', { name: 'Booking cancelled' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a made-up link finds nothing, and an unknown shop is not found', async ({ page }) => {
  await page.goto(`/s/${slug}/booking#${'x'.repeat(43)}`);
  await expect(page.getByText('We cannot find that booking')).toBeVisible();
  expect((await page.goto('/s/no-such-shop'))!.status()).toBe(404);
});
