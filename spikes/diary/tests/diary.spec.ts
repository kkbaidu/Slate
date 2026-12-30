import { expect, test, type Page } from '@playwright/test';

// Chromium with real touch input sent through the DevTools protocol.
// This is not an iPad or an Android tablet: try those by hand before the pilot.
const TABLET = { viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const HOUR = 90; // px, matches slotHeight

interface Point { x: number; y: number }

async function finger(page: Page, from: Point, to: Point, holdMs: number) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: Point) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y }] : [] });
  await send('touchStart', from);
  if (holdMs) await page.waitForTimeout(holdMs);
  for (let i = 1; i <= 12; i++) {
    await send('touchMove', { x: from.x + ((to.x - from.x) * i) / 12, y: from.y + ((to.y - from.y) * i) / 12 });
    await page.waitForTimeout(16);
  }
  await send('touchEnd');
  await cdp.detach();
}

/** A sample day at 11:20, so the now line and statuses read sensibly. */
async function open(page: Page, query = '') {
  await page.clock.setFixedTime(new Date('2027-01-04T11:20:00Z'));
  await page.goto(`/${query}`);
  await page.locator('[data-id]').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
}
const card = (page: Page, id: string) => page.locator(`[data-id="${id}"]`);
const box = async (page: Page, id: string) => (await card(page, id).boundingBox())!;
const grab = async (page: Page, id: string): Promise<Point> => {
  const b = await box(page, id);
  return { x: b.x + b.width / 2, y: b.y + Math.min(24, b.height / 2) };
};
const column = async (page: Page, name: string) => (await page.locator('.ec-col-head', { hasText: name }).boundingBox())!;
const toast = (page: Page) => page.locator('#toast');

test.describe('tablet, by touch', () => {
  test.use(TABLET);
  test.beforeEach(({ page }) => open(page));

  test('shows a column per person and the now line', async ({ page }) => {
    for (const name of ['Kojo', 'Yaw', 'Ama', 'Efua']) await expect(page.locator('.ec-col-head', { hasText: name })).toBeVisible();
    await expect(page.locator('.ec-now-indicator').first()).toBeAttached();
    await page.screenshot({ path: 'test-results/shots/tablet.png' });
  });

  test('press and hold, then drag to another person and time', async ({ page }) => {
    const from = await grab(page, 'b4'); // Fiifi, Kojo, 12:15
    const yaw = await column(page, 'Yaw');
    await finger(page, from, { x: yaw.x + yaw.width / 2, y: from.y + 2 * HOUR }, 500);
    await expect(toast(page)).toContainText('Moved to 14:15 with Yaw');
    await expect(card(page, 'b4')).toContainText('14:15');
    await toast(page).getByRole('button', { name: 'Undo' }).tap();
    await expect(card(page, 'b4')).toContainText('12:15');
  });

  test('a swipe that starts on a booking scrolls and moves nothing', async ({ page }) => {
    const before = await box(page, 'b4');
    const from = await grab(page, 'b4');
    await finger(page, from, { x: from.x, y: from.y - 150 }, 0);
    await expect.poll(async () => (await box(page, 'b4')).y).toBeLessThan(before.y - 40);
    await expect(card(page, 'b4')).toContainText('12:15');
    await expect(toast(page)).not.toHaveClass(/on/);
  });

  test('press and hold, then pull the handle to lengthen', async ({ page }) => {
    const from = await grab(page, 'b4');
    await finger(page, from, from, 500); // select
    const handle = (await card(page, 'b4').locator('.ec-resizer').boundingBox())!;
    expect(handle.height).toBeGreaterThanOrEqual(20);
    await page.screenshot({ path: 'test-results/shots/tablet-selected.png' });
    const at = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
    await finger(page, at, { x: at.x, y: at.y + HOUR / 2 }, 0);
    await expect(toast(page)).toContainText('Now 75 minutes');
    expect((await box(page, 'b4')).height).toBeGreaterThan(105);
  });

  test('a clash goes back, and can be squeezed in on purpose', async ({ page }) => {
    const from = await grab(page, 'b4');
    const yaw = await column(page, 'Yaw');
    await finger(page, from, { x: yaw.x + yaw.width / 2, y: from.y + 0.75 * HOUR }, 500); // onto Sena at 13:00
    await expect(toast(page)).toContainText('Yaw is busy then.');
    await expect(card(page, 'b4')).toContainText('12:15');
    await toast(page).getByRole('button', { name: 'Squeeze in' }).tap();
    await expect(card(page, 'b4')).toContainText('squeezed in');
    await expect(card(page, 'b4')).toHaveClass(/ev-override/);
    await page.screenshot({ path: 'test-results/shots/tablet-squeezed.png' });
  });

  test('someone who does not do the service cannot be given it', async ({ page }) => {
    const from = await grab(page, 'b4');
    const ama = await column(page, 'Ama');
    await finger(page, from, { x: ama.x + ama.width / 2, y: from.y + 3.5 * HOUR }, 500);
    await expect(toast(page)).toContainText('Ama does not do that service.');
    await expect(card(page, 'b4')).toContainText('12:15');
    await expect(toast(page).getByRole('button')).toHaveCount(0);
  });

  test('keyboard: Alt and arrows move and stretch', async ({ page }) => {
    await card(page, 'b4').focus();
    await page.keyboard.press('Alt+ArrowDown');
    await expect(card(page, 'b4')).toContainText('12:30');
    await expect(card(page, 'b4')).toBeFocused();
    await page.keyboard.press('Alt+Shift+ArrowDown');
    await expect(toast(page)).toContainText('Now 60 minutes');
    await expect(card(page, 'b4')).toBeFocused();
    // 12:30 plus an hour would run into Yaw's 13:00, so the move across is refused.
    await page.keyboard.press('Alt+ArrowRight');
    await expect(toast(page)).toContainText('Yaw is busy then.');
    await expect(card(page, 'b4')).toBeFocused();
    await page.keyboard.press('Alt+Shift+ArrowUp');
    await expect(toast(page)).toContainText('Now 45 minutes');
    await expect(card(page, 'b4')).toBeFocused();
    await page.keyboard.press('Alt+ArrowUp');
    await expect(card(page, 'b4')).toContainText('12:15');
    await expect(card(page, 'b4')).toBeFocused();
    await page.keyboard.press('Alt+ArrowRight');
    await expect(toast(page)).toContainText('with Yaw');
    await expect(card(page, 'b4')).toBeFocused();
  });
});

test.describe('phone, by touch', () => {
  test.use(PHONE);
  test.beforeEach(({ page }) => open(page));

  test('one person at a time, swipe between them, no sideways scroll', async ({ page }) => {
    await expect(page.locator('.ec-col-head img')).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.screenshot({ path: 'test-results/shots/phone.png' });
    // One swipe over empty time and one that starts on a booking.
    await finger(page, { x: 330, y: 600 }, { x: 90, y: 605 }, 0);
    await expect(page.locator('.ec-col-head')).toContainText(['Yaw']);
    await finger(page, { x: 90, y: 600 }, { x: 330, y: 605 }, 0);
    await expect(page.locator('.ec-col-head')).toContainText(['Kojo']);
  });

  test('a flick that starts on a booking also changes person', async ({ page }) => {
    const from = await grab(page, 'b4');
    await finger(page, { x: from.x + 100, y: from.y }, { x: from.x - 140, y: from.y }, 0);
    await expect(page.locator('.ec-col-head')).toContainText(['Yaw']);
  });

  test('press and hold, then drag to a later time', async ({ page }) => {
    await card(page, 'b4').scrollIntoViewIfNeeded();
    const from = await grab(page, 'b4');
    await finger(page, from, { x: from.x, y: from.y + HOUR }, 500);
    await expect(card(page, 'b4')).toContainText('13:15');
    await expect(page.locator('.ec-col-head')).toContainText(['Kojo']);
  });
});

test.describe('full day: 10 people, 150 bookings', () => {
  test.use(TABLET);

  test('draws, scrolls sideways and drags; timings are printed', async ({ page, browserName }) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }); // a rough stand-in for a cheap tablet
    const started = Date.now();
    await open(page, '?full=1');
    await expect(page.locator('[data-id]')).toHaveCount(150);
    const drawn = Date.now() - started;
    await page.screenshot({ path: 'test-results/shots/full-day.png' });

    await page.evaluate(() => {
      const gaps: number[] = [];
      let last = performance.now();
      const frame = (now: number) => { gaps.push(now - last); last = now; requestAnimationFrame(frame); };
      requestAnimationFrame(frame);
      Object.assign(window, { gaps });
    });
    const from = await grab(page, 'b2');
    await finger(page, from, { x: from.x + 300, y: from.y + 300 }, 500);
    const gaps = await page.evaluate(() => (window as unknown as { gaps: number[] }).gaps.slice(1).sort((a, b) => a - b));
    const at = (q: number) => Math.round(gaps[Math.floor((gaps.length - 1) * q)]!);
    console.log(`${browserName}, CPU slowed 4x: page ready in ${drawn} ms; frames while dragging: median ${at(0.5)} ms, 95th ${at(0.95)} ms, worst ${at(1)} ms (${gaps.length} frames)`);
    expect(await page.evaluate(() => { const el = document.querySelector('.ec-main')!; return el.scrollWidth > el.clientWidth; })).toBe(true);
  });
});

test.describe('dark', () => {
  test.use(TABLET);
  test('has a dark look', async ({ page }) => {
    await open(page, '?dark=1');
    await page.screenshot({ path: 'test-results/shots/tablet-dark.png' });
  });
});
