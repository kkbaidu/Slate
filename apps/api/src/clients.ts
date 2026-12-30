/** The shop's clients: who they are, what they have had, and notes about them. */
import { asBusiness } from '@slate/db';
import { can, localParts } from '@slate/domain';
import { Hono } from 'hono';
import type pg from 'pg';
import { z } from 'zod';
import type { Env, Guard } from './guard.ts';
import type { NoteBox } from './notes.ts';

export function clientsApi({ app: db, guard, notes: box }: { app: pg.Pool; guard: Guard; notes: NoteBox }) {
  const { needs } = guard;
  const api = new Hono<Env>();
  const uuid = (value: string) => z.uuid().safeParse(value).success;

  api.get('/', needs('client.contact'), async (c) => {
    const q = (c.req.query('q') ?? '').trim().slice(0, 60);
    const digits = q.replace(/\D/g, '').replace(/^0/, '');
    const clients = await asBusiness(db, c.var.member.businessId, async (sql) =>
      (await sql.query(
        `SELECT c.id, c.name, c.phone,
                count(b.id) FILTER (WHERE b.status = 'completed')::int AS visits,
                count(b.id) FILTER (WHERE b.status = 'no_show')::int AS "noShows"
           FROM client c LEFT JOIN booking b ON b.client_id = c.id
          WHERE $1 = '' OR strpos(lower(c.name), lower($1)) > 0 OR ($2 <> '' AND strpos(c.phone, $2) > 0)
          GROUP BY c.id ORDER BY lower(c.name), c.id LIMIT 100`,
        [q, digits],
      )).rows);
    return c.json({ clients });
  });

  api.get('/:id', needs('client.contact'), async (c) => {
    const id = c.req.param('id');
    const { businessId, role } = c.var.member;
    const found = uuid(id) && await asBusiness(db, businessId, async (q) => {
      const [client] = (await q.query('SELECT id, name, phone FROM client WHERE id = $1', [id])).rows;
      if (!client) return null;
      const visits = (await q.query(
        `SELECT b.id, b.status, b.price_pesewas AS price, br.time_zone AS zone, lower(a.during) AS starts, s.name AS person,
                (SELECT array_agg(name ORDER BY position) FROM booking_item i WHERE i.booking_id = b.id) AS services
           FROM booking b JOIN branch br ON br.id = b.branch_id
           JOIN LATERAL (SELECT during, subject_id FROM allocation x JOIN subject y ON y.id = x.subject_id AND y.kind = 'staff'
                          WHERE x.booking_id = b.id ORDER BY lower(during) LIMIT 1) a ON true
           JOIN subject s ON s.id = a.subject_id
          WHERE b.client_id = $1 AND b.status NOT IN ('held', 'expired')
          ORDER BY lower(a.during) DESC LIMIT 50`, [id])).rows;
      const notes = can(role, 'client.notes')
        ? (await q.query('SELECT id, body, created_at AS "createdAt" FROM client_note WHERE client_id = $1 ORDER BY created_at DESC', [id])).rows
        : [];
      return { client, visits, notes };
    });
    if (!found) return c.json({ error: 'not_found' }, 404);
    return c.json({
      ...found.client,
      mayNote: can(role, 'client.notes'),
      visits: found.visits.map((v) => {
        const at = localParts(v.starts.getTime(), v.zone);
        return { id: v.id, status: v.status, price: v.price, date: at.date, time: at.time, person: v.person, services: v.services ?? [] };
      }),
      notes: found.notes.map((n) => ({ id: n.id, createdAt: n.createdAt, body: box.open(n.body, id) })),
    });
  });

  api.get('/:id/notes', needs('client.notes'), async (c) => {
    const id = c.req.param('id');
    // Row-level security hides another business's client, so it reads as missing.
    const rows = uuid(id) ? await asBusiness(db, c.var.member.businessId, async (q) => {
      if (!(await q.query('SELECT 1 FROM client WHERE id = $1', [id])).rowCount) return null;
      return (await q.query('SELECT body, created_at AS "createdAt" FROM client_note WHERE client_id = $1 ORDER BY created_at', [id])).rows;
    }) : null;
    return rows ? c.json({ notes: rows.map((n) => ({ ...n, body: box.open(n.body, id) })) }) : c.json({ error: 'not_found' }, 404);
  });

  api.post('/:id/notes', needs('client.notes'), async (c) => {
    const id = c.req.param('id');
    const input = z.object({ body: z.string().trim().min(1).max(500) }).safeParse(await c.req.json().catch(() => null));
    if (!input.success) return c.json({ error: 'bad_request' }, 400);
    const { businessId, userId } = c.var.member;
    const added = uuid(id) && await asBusiness(db, businessId, async (q) => {
      if (!(await q.query('SELECT 1 FROM client WHERE id = $1', [id])).rowCount) return false;
      await q.query('INSERT INTO client_note (business_id, client_id, body) VALUES (current_business(), $1, $2)', [id, box.seal(input.data.body, id)]);
      // The activity log says who, never what.
      await q.query(`INSERT INTO audit_event (business_id, actor, action, data) VALUES (current_business(), $1, 'note.added', $2)`, [userId, JSON.stringify({ clientId: id })]);
      return true;
    });
    return added ? c.json({}) : c.json({ error: 'not_found' }, 404);
  });

  api.delete('/:id/notes/:note', needs('client.notes'), async (c) => {
    const { id, note } = c.req.param();
    const { businessId, userId } = c.var.member;
    const removed = uuid(id) && uuid(note) && await asBusiness(db, businessId, async (q) => {
      if (!(await q.query('DELETE FROM client_note WHERE id = $1 AND client_id = $2', [note, id])).rowCount) return false;
      await q.query(`INSERT INTO audit_event (business_id, actor, action, data) VALUES (current_business(), $1, 'note.removed', $2)`, [userId, JSON.stringify({ clientId: id })]);
      return true;
    });
    return removed ? c.json({}) : c.json({ error: 'not_found' }, 404);
  });

  return api;
}
