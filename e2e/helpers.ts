import { expect, type Page } from '@playwright/test';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const logins = () => JSON.parse(readFileSync('.pg/e2e-logins.json', 'utf8')) as {
  password: string; slug: string; emails: { owner: string; desk: string; staff: string }; blank: { email: string; password: string };
  day: { password: string; slug: string; emails: { owner: string; desk: string; staff: string } };
  money: { password: string; slug: string; emails: { desk: string; manager: string } };
};

export async function signIn(page: Page, email: string, password = logins().password) {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

export function totp(secret: string) {
  const bits = [...secret].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const mac = createHmac('sha1', key).update(counter).digest();
  return String((mac.readUInt32BE(mac[19]! & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

export const noSidewaysScroll = (page: Page) =>
  expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

/** Fails the test on any script error or console error. */
export function watch(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Stock photos are somebody else's server.
  page.on('console', (m) => m.type() === 'error' && !m.location().url.includes('images.unsplash') && errors.push(`${m.text()} ${m.location().url}`));
  return errors;
}
