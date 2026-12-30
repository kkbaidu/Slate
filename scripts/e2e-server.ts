/** A fresh database with the sample shop, for the browser tests. The sign-in limit is off here only. */
import { adminPool, prepareDatabase } from '@slate/db';
import { writeFileSync } from 'node:fs';
import { seed, seedBlank } from './seed.ts';
import { root, runStack } from './stack.ts';

/**
 * A second shop for the shop-day tests. Its clock reads mid-morning whenever the tests run, so
 * walk-ins and the queue always have a day ahead of them.
 */
async function busyShop() {
  const shop = await seed('slate_e2e');
  const admin = adminPool('slate_e2e');
  try {
    const offset = 10 - new Date().getUTCHours();
    const hours = offset < -12 ? offset + 24 : offset;
    // Etc zones are named backwards: Etc/GMT-3 is three hours ahead.
    const zone = hours === 0 ? 'Etc/GMT' : `Etc/GMT${hours > 0 ? '-' : '+'}${Math.abs(hours)}`;
    const { rows } = await admin.query('SELECT id FROM business WHERE slug = $1', [shop.slug]);
    await admin.query('UPDATE branch SET time_zone = $2 WHERE business_id = $1', [rows[0].id, zone]);
    await admin.query('UPDATE allocation SET active = false WHERE business_id = $1', [rows[0].id]);
    await admin.query(`UPDATE booking SET status = 'cancelled' WHERE business_id = $1`, [rows[0].id]);
    return { ...shop, id: rows[0].id as string };
  } finally {
    await admin.end();
  }
}

/** A third shop that takes deposits by MoMo. Only its owner could set this on screen, with a second factor. */
async function payingShop() {
  const shop = await busyShop();
  const admin = adminPool('slate_e2e');
  try {
    await admin.query(`INSERT INTO payment_account (business_id, momo_number, momo_name) VALUES ($1, '024 000 0000', 'Sample Barbers')`, [shop.id]);
    return shop;
  } finally {
    await admin.end();
  }
}

await runStack({
  database: 'slate_e2e', webPort: 5210, apiPort: 5211, web: 'start', rateLimit: false,
  prepare: async () => {
    await prepareDatabase('slate_e2e', { recreate: true });
    writeFileSync(`${root}.pg/e2e-logins.json`, JSON.stringify({ ...(await seed('slate_e2e')), blank: await seedBlank('slate_e2e'), day: await busyShop(), money: await payingShop() }), { mode: 0o600 });
  },
});
