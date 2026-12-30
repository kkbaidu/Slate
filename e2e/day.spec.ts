/** A shop day on a tablet: the diary, walk-ins, the queue, clients, and the line dropping. */
import { expect, test, type Page } from '@playwright/test';
import { logins, noSidewaysScroll, signIn, watch } from './helpers.ts';

test.use({ viewport: { width: 1180, height: 820 }, isMobile: false, hasTouch: false });

async function desk(page: Page) {
  const shop = logins().day;
  await signIn(page, shop.emails.desk, shop.password);
  await expect(page.getByRole('heading', { name: 'Sample Barbers' })).toBeVisible();
  await page.getByRole('link', { name: 'Open the diary' }).click();
  await expect(page.getByRole('button', { name: 'Walk-in' })).toBeVisible();
}
const card = (page: Page, name: string) => page.locator(`.diary-grid [role=button][aria-label^="${name},"]`);
const sheet = (page: Page) => page.locator('dialog[open]');

test('walk-ins, bookings and the chair', async ({ page }) => {
  const errors = watch(page);
  await desk(page);

  await page.getByRole('button', { name: 'Walk-in' }).click();
  await sheet(page).getByLabel('Name (optional)').fill('Kofi');
  await sheet(page).getByRole('button', { name: /^(Kojo|Yaw) at \d\d:\d\d$/ }).first().click();
  await expect(card(page, 'Kofi')).toBeVisible();

  await card(page, 'Kofi').click();
  await sheet(page).getByRole('button', { name: 'Start' }).click();
  await expect(card(page, 'Kofi')).toHaveAttribute('aria-label', /In the chair/);
  await card(page, 'Kofi').click();
  await sheet(page).getByRole('button', { name: 'Finish' }).click();
  await expect(card(page, 'Kofi')).toHaveAttribute('aria-label', /Finished/);

  await page.getByRole('button', { name: 'Book', exact: true }).click();
  await sheet(page).getByLabel('Name').fill('Adwoa');
  await sheet(page).getByLabel('Phone (optional)').fill('0241112222');
  await sheet(page).getByLabel('Time').fill('15:00');
  await sheet(page).getByRole('button', { name: 'Book it' }).click();
  await expect(card(page, 'Adwoa')).toHaveAttribute('aria-label', /15:00/);

  // Keyboard move, then undo.
  await card(page, 'Adwoa').focus();
  await page.keyboard.press('Alt+ArrowDown');
  await expect(card(page, 'Adwoa')).toHaveAttribute('aria-label', /15:15/);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(card(page, 'Adwoa')).toHaveAttribute('aria-label', /15:00/);

  // Dragging down an hour.
  const box = (await card(page, 'Adwoa').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 15);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 135, { steps: 12 });
  await page.mouse.up();
  await expect(card(page, 'Adwoa')).toHaveAttribute('aria-label', /16:00/);

  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: 'docs/screenshots/phase3-diary.png' });

  // The week, one person at a time.
  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await expect(page.getByRole('heading', { name: /^Week from/ })).toBeVisible();
  await expect(card(page, 'Adwoa')).toBeVisible();
  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await noSidewaysScroll(page);
  expect(errors).toEqual([]);
});

test('the queue: added at the desk, joined from a phone, seated', async ({ page, browser }) => {
  const errors = watch(page);
  await desk(page);
  await page.getByRole('link', { name: 'Queue' }).click();
  await page.getByRole('button', { name: 'Let customers join by phone' }).click();
  await page.getByRole('button', { name: 'Add to the queue' }).click();
  await sheet(page).getByLabel('Name').fill('Kwesi Mensah');
  await sheet(page).getByRole('button', { name: 'Add them' }).click();
  await expect(page.locator('.line')).toContainText('Kwesi');

  const phone = await browser.newPage({ viewport: { width: 360, height: 780 } });
  const phoneErrors = watch(phone);
  await phone.goto(`/s/${logins().day.slug}`);
  await phone.getByRole('link', { name: 'Join the queue' }).click();
  await phone.getByLabel('Your name').fill('Efo');
  await phone.getByLabel('Phone number').fill('0243334444');
  await phone.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(phone.getByRole('heading', { name: 'Your place' })).toBeVisible();
  await expect(phone.getByText(/ahead of you|You are next/)).toBeVisible();
  await noSidewaysScroll(phone);
  await phone.screenshot({ path: 'docs/screenshots/phase3-my-place.png' });
  await phone.reload();
  await expect(phone.getByRole('heading', { name: 'Your place' })).toBeVisible();

  await expect(page.locator('.line')).toContainText('Efo', { timeout: 15_000 });
  await page.screenshot({ path: 'docs/screenshots/phase3-queue.png' });
  await page.locator('.line button', { hasText: 'Kwesi' }).click();
  await sheet(page).getByRole('button', { name: /^Seat with/ }).first().click();
  await expect(page.locator('.chairs')).toContainText('Kwesi');
  await expect(page.locator('.line')).not.toContainText('Kwesi');
  expect([...errors, ...phoneErrors]).toEqual([]);
  await phone.close();
});

test('clients and their notes', async ({ page }) => {
  const errors = watch(page);
  await desk(page);
  await page.getByRole('link', { name: 'Clients' }).click();
  await page.getByLabel('Search by name or phone').fill('Adwoa');
  await page.getByRole('button', { name: /Adwoa/ }).click();
  await sheet(page).getByLabel('New note').fill('Likes a low fade.');
  await sheet(page).getByRole('button', { name: 'Save note' }).click();
  await expect(sheet(page)).toContainText('Likes a low fade.');
  await page.screenshot({ path: 'docs/screenshots/phase3-client.png' });
  expect(errors).toEqual([]);
});

test('the diary still reads when the line drops', async ({ page, context }) => {
  await desk(page);
  await expect(card(page, 'Adwoa')).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => new Promise((done) => setTimeout(done, 1500))));
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText(/^Offline\. Showing what was saved/)).toBeVisible();
  await expect(card(page, 'Adwoa')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Walk-in' })).toBeHidden();
  await page.screenshot({ path: 'docs/screenshots/phase3-offline.png' });
  await context.setOffline(false);
});

test('a barber on a phone sees their own chair', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 360, height: 780 }, hasTouch: true });
  const errors = watch(page);
  const shop = logins().day;
  await signIn(page, shop.emails.staff, shop.password);
  await page.getByRole('link', { name: 'Open the diary' }).click();
  await expect(page.locator('.diary-grid')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Walk-in' })).toBeHidden();
  await expect(page.getByRole('link', { name: 'Clients' })).toBeHidden();
  await noSidewaysScroll(page);
  expect(errors).toEqual([]);
  await page.close();
});
