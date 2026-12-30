/** The sample shop's page: services, hours, chairs and stock photos (credits in docs/mockups/CREDITS.md). */
import type pg from 'pg';

const photo = (id: string, w = 600, h = 600) => `https://images.unsplash.com/photo-${id}?w=${w}&h=${h}&fit=crop&crop=faces&auto=format&q=70`;
export const SAMPLE_PHOTOS = {
  cover: photo('1686671805337-7d8aa64b965f', 1200, 800),
  kojo: photo('1684860078704-5b07ac577c2e', 400, 500),
  yaw: photo('1653758265969-b048bb0b328a', 400, 500),
};

export async function seedMenu(admin: pg.Pool, ids: { business: string; branch: string; kojo: string; yaw: string }) {
  const { business, branch, kojo, yaw } = ids;
  await admin.query('INSERT INTO page_theme (business_id, cover_url) VALUES ($1, $2)', [business, SAMPLE_PHOTOS.cover]);
  for (const name of ['Chair 01', 'Chair 02']) {
    await admin.query(`INSERT INTO subject (business_id, branch_id, kind, name, resource_type) VALUES ($1, $2, 'resource', $3, 'chair')`, [business, branch, name]);
  }
  for (const [person, image] of [[kojo, SAMPLE_PHOTOS.kojo], [yaw, SAMPLE_PHOTOS.yaw]] as const) {
    await admin.query(`UPDATE subject SET title = 'Barber', photo = $2 WHERE id = $1`, [person, image]);
    for (const weekday of [1, 2, 3, 4, 5, 6, 7]) {
      await admin.query(`INSERT INTO working_hours (business_id, subject_id, weekday, from_time, to_time) VALUES ($1, $2, $3, '08:00', '19:00')`, [business, person, weekday]);
    }
  }
  const services = [
    ['Haircut and fade', 6000, 45, '1567894340315-735d7c361db0'],
    ['Beard trim and shape', 3000, 20, '1653758265969-b048bb0b328a'],
  ] as const;
  for (const [name, price, minutes, image] of services) {
    const { rows } = await admin.query(
      `INSERT INTO service (business_id, name, category, price_pesewas, photo) VALUES ($1, $2, 'Barber', $3, $4) RETURNING id`,
      [business, name, price, photo(image, 200, 200)]);
    const id = rows[0].id as string;
    await admin.query(`INSERT INTO service_step (business_id, service_id, position, kind, minutes, resource_types) VALUES ($1, $2, 0, 'busy', $3, '{chair}')`, [business, id, minutes]);
    for (const person of [kojo, yaw]) await admin.query('INSERT INTO staff_service (business_id, subject_id, service_id) VALUES ($1, $2, $3)', [business, person, id]);
    if (name === 'Haircut and fade') {
      await admin.query(`INSERT INTO add_on (business_id, service_id, name, price_pesewas, minutes) VALUES ($1, $2, 'Beard line-up', 2000, 10)`, [business, id]);
    }
  }
}
