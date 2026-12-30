/** Setting a shop up: its page, services, people, hours and photos. */
import { PHOTO_KEY, type Storage } from '@slate/adapters';
import { asBusiness } from '@slate/db';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type pg from 'pg';
import { z } from 'zod';
import type { Env, Guard } from './guard.ts';
import { photoUrl } from './shop.ts';

const text = (max: number) => z.string().trim().max(max);
const name = text(60).min(1);
const photo = z.string().regex(PHOTO_KEY).nullable().optional();
const pesewas = z.number().int().min(0).max(10_000_000);
const minutes = z.number().int().min(0).max(720);
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const ShopInput = z.object({
  name,
  slug: z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])$/),
  description: text(300),
  address: text(160),
  phone: text(30),
  accent: z.enum(['tangerine', 'teal', 'berry']),
  cover: photo,
  cancelNoticeHours: z.number().int().min(0).max(168),
});

const ServiceInput = z.object({
  name,
  category: name,
  price: pesewas,
  /** Hands-on time, then time the person is free (colour developing), then finishing. */
  minutes: minutes.min(5),
  waitingMinutes: minutes.default(0),
  finishMinutes: minutes.default(0),
  cleanupMinutes: minutes.default(0),
  needsChair: z.boolean(),
  active: z.boolean().default(true),
  photo,
  addOns: z.array(z.object({ name, price: pesewas, minutes })).max(10).default([]),
}).refine((s) => s.finishMinutes === 0 || s.waitingMinutes > 0, 'Finishing time follows waiting time.');

const PersonInput = z.object({
  name,
  title: text(40),
  active: z.boolean().default(true),
  photo,
  serviceIds: z.array(z.uuid()).max(100),
  days: z.array(z.object({ weekday: z.number().int().min(1).max(7), from: clockTime, to: clockTime }).refine((d) => d.to > d.from)).max(7),
});

export const SAMPLE_SERVICES: z.input<typeof ServiceInput>[] = [
  { name: 'Haircut and fade', category: 'Barber', price: 6000, minutes: 45, needsChair: true, addOns: [{ name: 'Beard line-up', price: 2000, minutes: 10 }] },
  { name: 'Beard trim and shape', category: 'Barber', price: 3000, minutes: 20, needsChair: true },
  { name: 'Cornrows', category: 'Braids', price: 12000, minutes: 90, needsChair: true },
  { name: 'Knotless braids', category: 'Braids', price: 35000, minutes: 240, needsChair: true },
  { name: 'Wash, treatment and style', category: 'Hair care', price: 15000, minutes: 75, needsChair: true },
  { name: 'Hair colour', category: 'Hair care', price: 22000, minutes: 40, waitingMinutes: 45, finishMinutes: 35, needsChair: true },
];

type Service = z.output<typeof ServiceInput>;

async function saveService(c: pg.PoolClient, id: string | null, s: Service): Promise<string | null> {
  const values = [s.name, s.category, s.price, s.active, s.photo ?? null];
  let serviceId = id;
  if (serviceId) {
    const found = await c.query(
      `UPDATE service SET name = $2, category = $3, price_pesewas = $4, active = $5,
              photo = CASE WHEN $7 THEN $6 ELSE photo END WHERE id = $1`,
      [serviceId, ...values, s.photo !== undefined],
    );
    if (!found.rowCount) return null;
    await c.query('DELETE FROM service_step WHERE service_id = $1', [serviceId]);
    await c.query('DELETE FROM add_on WHERE service_id = $1', [serviceId]);
  } else {
    const made = await c.query(
      `INSERT INTO service (business_id, name, category, price_pesewas, active, photo)
       VALUES (current_business(), $1, $2, $3, $4, $5) RETURNING id`, values);
    serviceId = made.rows[0].id as string;
  }
  const chair = s.needsChair ? ['chair'] : [];
  const steps = [
    ['busy', s.minutes, chair], ['processing', s.waitingMinutes, chair], ['busy', s.finishMinutes, chair], ['cleanup', s.cleanupMinutes, chair],
  ].filter(([, length]) => (length as number) > 0);
  for (const [position, [kind, length, resources]] of steps.entries()) {
    await c.query(
      `INSERT INTO service_step (business_id, service_id, position, kind, minutes, resource_types)
       VALUES (current_business(), $1, $2, $3, $4, $5)`, [serviceId, position, kind, length, resources]);
  }
  for (const a of s.addOns) {
    await c.query('INSERT INTO add_on (business_id, service_id, name, price_pesewas, minutes) VALUES (current_business(), $1, $2, $3, $4)',
      [serviceId, a.name, a.price, a.minutes]);
  }
  return serviceId;
}

async function read(c: pg.PoolClient) {
  const rows = async (sql: string) => (await c.query(sql)).rows;
  const [shop] = await rows(
    `SELECT b.name, b.slug, b.description, b.published, coalesce(t.accent, 'tangerine') AS accent, t.cover_url AS cover,
            br.address, br.phone, br.cancel_notice_hours AS "cancelNoticeHours"
       FROM business b LEFT JOIN page_theme t ON t.business_id = b.id
       JOIN LATERAL (SELECT * FROM branch ORDER BY name, id LIMIT 1) br ON true`);
  const services = await rows('SELECT id, name, category, price_pesewas AS price, active, photo FROM service ORDER BY category, name');
  const steps = await rows('SELECT service_id, position, kind, minutes, resource_types FROM service_step ORDER BY service_id, position');
  const addOns = await rows('SELECT service_id, name, price_pesewas AS price, minutes FROM add_on ORDER BY name');
  const people = await rows(`SELECT id, name, title, active, photo FROM subject WHERE kind = 'staff' ORDER BY name, id`);
  const links = await rows('SELECT subject_id, service_id FROM staff_service');
  const hours = await rows('SELECT subject_id, weekday, from_time, to_time FROM working_hours ORDER BY weekday, from_time');
  const [{ chairs }] = await rows(`SELECT count(*)::int AS chairs FROM subject WHERE kind = 'resource' AND resource_type = 'chair' AND active`);
  return {
    shop: { ...shop, coverUrl: photoUrl(shop.cover) },
    chairs,
    services: services.map((s) => {
      const own = steps.filter((x) => x.service_id === s.id);
      const length = (position: number) => own[position]?.minutes ?? 0;
      const processing = own.findIndex((x) => x.kind === 'processing');
      return {
        ...s, photoUrl: photoUrl(s.photo),
        minutes: length(0),
        waitingMinutes: processing < 0 ? 0 : length(processing),
        finishMinutes: processing >= 0 && own[processing + 1]?.kind === 'busy' ? length(processing + 1) : 0,
        cleanupMinutes: own.find((x) => x.kind === 'cleanup')?.minutes ?? 0,
        needsChair: own.some((x) => x.resource_types.includes('chair')),
        addOns: addOns.filter((a) => a.service_id === s.id).map(({ name, price, minutes }) => ({ name, price, minutes })),
      };
    }),
    people: people.map((p) => ({
      ...p, photoUrl: photoUrl(p.photo),
      serviceIds: links.filter((l) => l.subject_id === p.id).map((l) => l.service_id),
      days: hours.filter((h) => h.subject_id === p.id).map((h) => ({ weekday: h.weekday, from: h.from_time.slice(0, 5), to: h.to_time.slice(0, 5) })),
    })),
  };
}

export function setupApi({ app: db, storage, guard: { needs } }: { app: pg.Pool; storage: Storage; guard: Guard }) {
  const api = new Hono<Env>();
  const run = <T>(businessId: string, work: (c: pg.PoolClient) => Promise<T>) => asBusiness(db, businessId, work);
  const small = bodyLimit({ maxSize: 32_768, onError: (c) => c.json({ error: 'bad_request' }, 413) });
  const audit = (c: pg.PoolClient, userId: string, action: string, data: object = {}) =>
    c.query('INSERT INTO audit_event (business_id, actor, action, data) VALUES (current_business(), $1, $2, $3)', [userId, action, JSON.stringify(data)]);
  /** A photo key must belong to this shop. */
  const ownPhoto = (businessId: string, key: string | null | undefined) => !key || key.startsWith(`${businessId}/`);

  api.get('/', needs('catalogue.manage'), async (c) => c.json(await run(c.var.member.businessId, read)));

  api.put('/shop', small, needs('business.manage'), async (c) => {
    const parsed = ShopInput.safeParse(await c.req.json().catch(() => null));
    const { businessId, userId } = c.var.member;
    if (!parsed.success) return c.json({ error: 'bad_request', fields: parsed.error.issues.map((i) => i.path[0]) }, 400);
    const s = parsed.data;
    if (!ownPhoto(businessId, s.cover)) return c.json({ error: 'bad_request' }, 400);
    try {
      await run(businessId, async (q) => {
        await q.query('UPDATE business SET name = $1, slug = $2, description = $3', [s.name, s.slug, s.description]);
        await q.query('UPDATE branch SET address = $1, phone = $2, cancel_notice_hours = $3', [s.address, s.phone, s.cancelNoticeHours]);
        await q.query(
          `INSERT INTO page_theme (business_id, accent, cover_url) VALUES (current_business(), $1, $2)
           ON CONFLICT (business_id) DO UPDATE SET accent = excluded.accent,
             cover_url = CASE WHEN $3 THEN excluded.cover_url ELSE page_theme.cover_url END`,
          [s.accent, s.cover ?? null, s.cover !== undefined]);
        await audit(q, userId, 'shop_saved');
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') return c.json({ error: 'slug_taken' }, 409);
      throw error;
    }
    return c.json({ ok: true });
  });

  api.put('/chairs', small, needs('catalogue.manage'), async (c) => {
    const parsed = z.object({ count: z.number().int().min(0).max(50) }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'bad_request' }, 400);
    await run(c.var.member.businessId, async (q) => {
      const { rows } = await q.query(`SELECT id FROM subject WHERE kind = 'resource' AND resource_type = 'chair' ORDER BY active DESC, name, id`);
      // Chairs are switched off, never deleted: past bookings still point at them.
      for (const [i, chair] of rows.entries()) await q.query('UPDATE subject SET active = $2 WHERE id = $1', [chair.id, i < parsed.data.count]);
      for (let i = rows.length; i < parsed.data.count; i++) {
        await q.query(
          `INSERT INTO subject (business_id, branch_id, kind, name, resource_type)
           SELECT current_business(), id, 'resource', $1, 'chair' FROM branch ORDER BY name, id LIMIT 1`, [`Chair ${String(i + 1).padStart(2, '0')}`]);
      }
    });
    return c.json({ ok: true });
  });

  for (const [method, path] of [['post', '/services'], ['put', '/services/:id']] as const) {
    api[method](path, small, needs('catalogue.manage'), async (c) => {
      const parsed = ServiceInput.safeParse(await c.req.json().catch(() => null));
      const id = method === 'put' ? z.uuid().safeParse(c.req.param('id')) : null;
      const { businessId, userId } = c.var.member;
      if (!parsed.success || !ownPhoto(businessId, parsed.data.photo)) return c.json({ error: 'bad_request' }, 400);
      if (id && !id.success) return c.json({ error: 'not_found' }, 404);
      const saved = await run(businessId, async (q) => {
        const serviceId = await saveService(q, id?.data ?? null, parsed.data);
        if (serviceId) await audit(q, userId, 'service_saved', { serviceId });
        return serviceId;
      });
      return saved ? c.json({ id: saved }) : c.json({ error: 'not_found' }, 404);
    });
  }

  api.post('/sample-services', needs('catalogue.manage'), async (c) => {
    const added = await run(c.var.member.businessId, async (q) => {
      if ((await q.query('SELECT 1 FROM service LIMIT 1')).rowCount) return false;
      for (const s of SAMPLE_SERVICES) await saveService(q, null, ServiceInput.parse(s));
      return true;
    });
    return added ? c.json({ ok: true }) : c.json({ error: 'not_empty' }, 409);
  });

  for (const [method, path] of [['post', '/people'], ['put', '/people/:id']] as const) {
    api[method](path, small, needs('team.manage'), async (c) => {
      const parsed = PersonInput.safeParse(await c.req.json().catch(() => null));
      const id = method === 'put' ? z.uuid().safeParse(c.req.param('id')) : null;
      const { businessId, userId } = c.var.member;
      if (!parsed.success || !ownPhoto(businessId, parsed.data.photo)) return c.json({ error: 'bad_request' }, 400);
      if (id && !id.success) return c.json({ error: 'not_found' }, 404);
      const p = parsed.data;
      const saved = await run(businessId, async (q) => {
        let person = id?.data;
        if (person) {
          const found = await q.query(
            `UPDATE subject SET name = $2, title = $3, active = $4, photo = CASE WHEN $6 THEN $5 ELSE photo END
              WHERE id = $1 AND kind = 'staff'`, [person, p.name, p.title, p.active, p.photo ?? null, p.photo !== undefined]);
          if (!found.rowCount) return null;
        } else {
          const made = await q.query(
            `INSERT INTO subject (business_id, branch_id, kind, name, title, active, photo)
             SELECT current_business(), id, 'staff', $1, $2, $3, $4 FROM branch ORDER BY name, id LIMIT 1 RETURNING id`,
            [p.name, p.title, p.active, p.photo ?? null]);
          person = made.rows[0].id as string;
        }
        await q.query('DELETE FROM staff_service WHERE subject_id = $1', [person]);
        // Row-level security keeps this to the shop's own services.
        await q.query(
          'INSERT INTO staff_service (business_id, subject_id, service_id) SELECT current_business(), $1, id FROM service WHERE id = ANY($2)',
          [person, p.serviceIds]);
        await q.query('DELETE FROM working_hours WHERE subject_id = $1', [person]);
        for (const d of p.days) {
          await q.query('INSERT INTO working_hours (business_id, subject_id, weekday, from_time, to_time) VALUES (current_business(), $1, $2, $3, $4)',
            [person, d.weekday, d.from, d.to]);
        }
        await audit(q, userId, 'person_saved', { subjectId: person });
        return person;
      });
      return saved ? c.json({ id: saved }) : c.json({ error: 'not_found' }, 404);
    });
  }

  api.post('/publish', small, needs('business.manage'), async (c) => {
    const parsed = z.object({ published: z.boolean() }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'bad_request' }, 400);
    const { businessId, userId } = c.var.member;
    const missing = await run(businessId, async (q) => {
      if (parsed.data.published) {
        const { rows } = await q.query(
          `SELECT EXISTS (SELECT 1 FROM service WHERE active) AS services,
                  EXISTS (SELECT 1 FROM subject s JOIN working_hours h ON h.subject_id = s.id
                            JOIN staff_service x ON x.subject_id = s.id JOIN service v ON v.id = x.service_id AND v.active
                           WHERE s.active AND s.kind = 'staff') AS people,
                  NOT EXISTS (SELECT 1 FROM service_step t JOIN service v ON v.id = t.service_id AND v.active
                               WHERE 'chair' = ANY(t.resource_types))
                    OR EXISTS (SELECT 1 FROM subject WHERE resource_type = 'chair' AND active) AS chairs`);
        const gaps = Object.entries(rows[0]).filter(([, ok]) => !ok).map(([what]) => what);
        if (gaps.length) return gaps;
      }
      await q.query('UPDATE business SET published = $1', [parsed.data.published]);
      await audit(q, userId, parsed.data.published ? 'published' : 'unpublished');
      return [];
    });
    return missing.length ? c.json({ error: 'not_ready', missing }, 409) : c.json({ ok: true });
  });

  api.post('/photos', bodyLimit({ maxSize: 1_500_000, onError: (c) => c.json({ error: 'too_big' }, 413) }), needs('catalogue.manage'), async (c) => {
    const key = await storage.put(c.var.member.businessId, new Uint8Array(await c.req.arrayBuffer()));
    return key ? c.json({ key, url: photoUrl(key) }) : c.json({ error: 'not_a_photo' }, 400);
  });

  return api;
}
