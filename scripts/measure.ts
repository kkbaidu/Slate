/**
 * How fast the built app feels on a slow phone. Start the server first:
 *   API_URL=http://127.0.0.1:5211 pnpm build && node scripts/e2e-server.ts
 * then `node scripts/measure.ts`. The network and processor are slowed by the browser, so this is a
 * guide, not a reading from a real phone in Accra.
 */
import { adminPool } from '@slate/db';
import { chromium, devices, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const BASE = 'http://localhost:5210';
const logins = JSON.parse(readFileSync('.pg/e2e-logins.json', 'utf8'));
const browser = await chromium.launch();

/** Lighthouse's slow 4G, and a processor four times slower. */
async function slow(page: Page, cpu = 4) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1_600_000 / 8, uploadThroughput: 750_000 / 8 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  let bytes = 0;
  cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; });
  return () => Math.round(bytes / 1024);
}

const WATCH = `
  window.__lcp = 0; window.__tap = 0; window.__shift = 0;
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__tap = Math.max(window.__tap, e.duration); }).observe({ type: 'event', durationThreshold: 16, buffered: true });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__shift += e.value; }).observe({ type: 'layout-shift', buffered: true });
`;
const median = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

async function customerPage(path: string, ready: RegExp, tap?: RegExp) {
  const runs: { lcp: number; tap: number; shift: number; usable: number; kb: number }[] = [];
  for (let i = 0; i < 3; i++) {
    // A first visit every time: nothing cached.
    const context = await browser.newContext({ ...devices['Pixel 7'] });
    const page = await context.newPage();
    await page.addInitScript(WATCH);
    const kb = await slow(page);
    const from = Date.now();
    await page.goto(BASE + path, { waitUntil: 'commit' });
    await page.getByRole(path.endsWith('queue') ? 'heading' : 'button', { name: ready }).first().waitFor();
    const usable = Date.now() - from;
    await page.waitForLoadState('networkidle');
    if (tap) await page.getByRole('button', { name: tap }).first().click();
    await page.waitForTimeout(1000);
    const seen = await page.evaluate(() => ({ lcp: (window as any).__lcp, tap: (window as any).__tap, shift: (window as any).__shift }));
    runs.push({ ...seen, usable, kb: kb() });
    await context.close();
  }
  const of = (k: 'lcp' | 'tap' | 'shift' | 'usable' | 'kb') => median(runs.map((r) => r[k]));
  console.log(`${path.replace(logins.day.slug, '<shop>')}: main content ${(of('lcp') / 1000).toFixed(1)}s, buttons ready ${(of('usable') / 1000).toFixed(1)}s, ` +
    `tap ${tap ? `${Math.round(of('tap'))}ms` : 'not measured'}, layout shift ${of('shift').toFixed(3)}, ${of('kb')}KB`);
}

await customerPage(`/s/${logins.slug}`, /Haircut and fade/, /Haircut and fade/);
await customerPage(`/s/${logins.slug}/book`, /Anyone/, /Kojo/);
await customerPage(`/s/${logins.slug}/queue`, /./);

/** Twenty customers asking for times at once, over and over. */
{
  const shop = await (await fetch(`${BASE}/api/public/${logins.slug}`)).json() as { services: { id: string }[] };
  const times: number[] = [];
  let failed = 0;
  const from = Date.now();
  await Promise.all(Array.from({ length: 20 }, async () => {
    for (let i = 0; i < 25; i++) {
      const at = performance.now();
      const res = await fetch(`${BASE}/api/public/${logins.slug}/times`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ services: [shop.services[0]!.id] }) });
      await res.arrayBuffer();
      if (!res.ok) failed++;
      times.push(performance.now() - at);
    }
  }));
  times.sort((a, b) => a - b);
  console.log(`available times, 500 requests 20 at a time: ${Math.round(times.length / ((Date.now() - from) / 1000))} a second, half under ${Math.round(times[250]!)}ms, ` +
    `95% under ${Math.round(times[475]!)}ms, ${failed} failed`);
}

/** The diary with ten people and 150 bookings, on a tablet. */
{
  const admin = adminPool('slate_e2e');
  const { rows: [shop] } = await admin.query(`SELECT b.id AS business, br.id AS branch, br.time_zone AS zone FROM business b JOIN branch br ON br.business_id = b.id WHERE b.slug = $1`, [logins.day.slug]);
  const have = (await admin.query(`SELECT id FROM subject WHERE business_id = $1 AND kind = 'staff'`, [shop.business])).rows.map((r) => r.id as string);
  while (have.length < 10) {
    const id = randomUUID();
    await admin.query(`INSERT INTO subject (id, business_id, branch_id, kind, name) VALUES ($1, $2, $3, 'staff', $4)`, [id, shop.business, shop.branch, `Person ${have.length + 1}`]);
    have.push(id);
  }
  for (let i = 0; i < 150; i++) {
    const id = randomUUID();
    // Fifteen half hours each, from eight in the morning.
    const minute = 8 * 60 + Math.floor(i / 10) * 40;
    await admin.query(`INSERT INTO booking (id, business_id, branch_id, request_id, status, client_name) VALUES ($1, $2, $3, $4, 'confirmed', $5)`, [id, shop.business, shop.branch, id, `Guest ${i}`]);
    await admin.query(
      `INSERT INTO allocation (business_id, booking_id, subject_id, during)
       VALUES ($1, $2, $3, tstzrange(((now() AT TIME ZONE $4)::date + make_interval(mins => $5)) AT TIME ZONE $4,
                                     ((now() AT TIME ZONE $4)::date + make_interval(mins => $5 + 30)) AT TIME ZONE $4))`,
      [shop.business, id, have[i % 10], shop.zone, minute]);
  }
  await admin.end();

  const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true });
  const page = await context.newPage();
  await page.goto(`${BASE}/sign-in`);
  await page.getByLabel('Email').fill(logins.day.emails.desk);
  await page.getByLabel('Password').fill(logins.day.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('link', { name: 'Open the diary' }).waitFor();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const from = Date.now();
  await page.goto(`${BASE}/diary`);
  const cards = page.locator('.diary-grid .ec-event');
  await cards.nth(149).waitFor({ state: 'attached' });
  const drawn = Date.now() - from;
  await page.waitForTimeout(1000);
  // Drag the first card about and time each frame.
  const box = (await cards.first().boundingBox())!;
  await page.evaluate(() => {
    const frames: number[] = ((window as any).__frames = []);
    let last = performance.now();
    const tick = (now: number) => { frames.push(now - last); last = now; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  for (let i = 0; i < 60; i++) await page.mouse.move(box.x + box.width / 2 + i * 8, box.y + box.height / 2 + i * 3);
  const frames = await page.evaluate(() => (window as any).__frames as number[]);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  frames.sort((a, b) => a - b);
  console.log(`diary, 10 people and 150 bookings, processor 4x slower: drawn in ${(drawn / 1000).toFixed(1)}s; while dragging, half of frames within ` +
    `${Math.round(frames[Math.floor(frames.length / 2)]!)}ms, 95% within ${Math.round(frames[Math.floor(frames.length * 0.95)]!)}ms (${frames.length} frames)`);
  await context.close();
}
await browser.close();
