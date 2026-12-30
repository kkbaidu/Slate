/**
 * A made-up salon with a month behind it and a busy day ahead, for showing Slate to a shop on this
 * laptop. Run `pnpm showcase`; every run starts afresh, so the dates are always today's. It has its
 * own database, never sends a text and is reachable only from this machine.
 */
import { createApp, makeAuth } from '@slate/api';
import { addAccount } from '@slate/api/accounts';
import { diskStorage, paystack } from '@slate/adapters';
import { adminPool, connect, localDatabase, prepareDatabase } from '@slate/db';
import { randomBytes, randomUUID } from 'node:crypto';
import { localSecret, root, runStack } from './stack.ts';

const DATABASE = 'slate_showcase';
const [WEB, API] = [5300, 5301];
const ORIGIN = `http://localhost:${WEB}`;
const password = randomBytes(9).toString('base64url');
const slug = 'sample-salon';

const photo = (id: string, w = 600, h = 600) => `https://images.unsplash.com/photo-${id}?w=${w}&h=${h}&fit=crop&crop=faces&auto=format&q=70`;
/** Credits in docs/mockups/CREDITS.md. */
const HAIR = photo('1567894340315-735d7c361db0', 200, 200);
const BEARD = photo('1653758265969-b048bb0b328a', 200, 200);
const FACES = [photo('1684860078704-5b07ac577c2e', 400, 500), photo('1653758265969-b048bb0b328a', 400, 500), null, null];

const SERVICES = [
  { name: 'Haircut and fade', category: 'Barber', price: 6000, minutes: 45, photo: HAIR, weight: 6 },
  { name: 'Beard trim and shape', category: 'Barber', price: 3000, minutes: 20, photo: BEARD, weight: 3 },
  { name: 'Cornrows', category: 'Braids', price: 12000, minutes: 90, weight: 2 },
  { name: 'Knotless braids', category: 'Braids', price: 35000, minutes: 240, weight: 1 },
  { name: 'Wash, treatment and style', category: 'Hair care', price: 15000, minutes: 75, weight: 2 },
];
const PEOPLE = [
  { name: 'Kojo', title: 'Barber', does: [0, 1] },
  { name: 'Yaw', title: 'Barber', does: [0, 1] },
  { name: 'Esi', title: 'Braider', does: [2, 3, 4] },
  { name: 'Adwoa', title: 'Stylist', does: [2, 4] },
];
/** Enough regulars that a month reads like a neighbourhood shop, not the same dozen people daily. */
const FIRST = ['Kwame', 'Ama', 'Kofi', 'Akosua', 'Yaa', 'Nana', 'Efua', 'Kwesi', 'Abena', 'Kojo', 'Adjoa', 'Fiifi', 'Esi', 'Yaw', 'Akua', 'Kwabena', 'Araba', 'Ekow', 'Afia', 'Kobby', 'Dzifa', 'Selorm', 'Naa', 'Mawuli'];
const CLIENTS = [...'ABDKMOST'].flatMap((initial) => FIRST.map((first) => `${first} ${initial}.`));

/** The same shop every time: a fixed run of made-up chance. */
let seedState = 7;
const chance = () => (seedState = (seedState * 48271) % 2147483647) / 2147483647;

async function build() {
  await prepareDatabase(DATABASE, { recreate: true });
  const admin = adminPool(DATABASE);
  const app = connect(localDatabase(DATABASE), 'slate_app');
  const signIn = connect(localDatabase(DATABASE), 'slate_auth');
  try {
    const [business, branch] = [randomUUID(), randomUUID()];
    await admin.query('INSERT INTO business (id, name, slug, sample) VALUES ($1, $2, $3, true)', [business, 'Sample Salon', slug]);
    await admin.query(`INSERT INTO branch (id, business_id, name) VALUES ($1, $2, 'Osu')`, [branch, business]);
    const make = { auth: makeAuth(signIn, { secret: localSecret(), origin: ORIGIN, allowSignUp: true, rateLimit: false }), app };
    for (const [role, name] of [['manager', 'Abena'], ['front_desk', 'Efua']] as const) {
      await addAccount(make, { businessId: business, role, name, email: `${role === 'manager' ? 'manager' : 'desk'}@sample.test`, password });
    }

    // The shop is set up and today is filled through the app's own API, so it obeys the app's own rules.
    const api = createApp({
      auth: makeAuth(signIn, { secret: localSecret(), origin: ORIGIN, rateLimit: false }), app, signIn, origin: ORIGIN,
      storage: diskStorage(`${root}.pg/uploads`), notesKey: randomBytes(32), pay: paystack(),
    });
    let cookie = '';
    const call = async (method: string, path: string, body: unknown): Promise<any> => {
      const res = await api.request(`${ORIGIN}/api${path}`, { method, headers: { origin: ORIGIN, 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
      if (res.headers.getSetCookie().length) cookie = res.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ');
      const out = await res.json();
      if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(out)}`);
      return out;
    };
    await call('POST', '/auth/sign-in/email', { email: 'manager@sample.test', password });
    await admin.query(`UPDATE business SET description = 'Cuts, braids and hair care. A made-up shop, to show how Slate works.' WHERE id = $1`, [business]);
    await admin.query(`UPDATE branch SET address = 'Oxford Street, Osu' WHERE id = $1`, [branch]);
    await admin.query('INSERT INTO page_theme (business_id, cover_url) VALUES ($1, $2)', [business, photo('1686671805337-7d8aa64b965f', 1200, 800)]);
    await call('PUT', '/setup/chairs', { count: PEOPLE.length });

    const services: string[] = [];
    for (const { name, category, price, minutes, photo: image } of SERVICES) {
      const { id } = await call('POST', '/setup/services', { name, category, price, minutes, needsChair: true });
      if (image) await admin.query('UPDATE service SET photo = $2 WHERE id = $1', [id, image]);
      services.push(id);
    }
    const days = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, from: '08:00', to: '20:00' }));
    const people: string[] = [];
    for (const [i, person] of PEOPLE.entries()) {
      const { id } = await call('POST', '/setup/people', { name: person.name, title: person.title, serviceIds: person.does.map((s) => services[s]), days });
      if (FACES[i]) await admin.query('UPDATE subject SET photo = $2 WHERE id = $1', [id, FACES[i]]);
      people.push(id);
    }
    await admin.query('UPDATE business SET published = true WHERE id = $1', [business]);

    const clients: string[] = [];
    for (const [i, name] of CLIENTS.entries()) {
      const id = randomUUID();
      await admin.query('INSERT INTO client (id, business_id, name, phone) VALUES ($1, $2, $3, $4)', [id, business, name, `+233200000${String(i).padStart(3, '0')}`]);
      clients.push(id);
    }
    const chairs = (await admin.query(`SELECT id FROM subject WHERE business_id = $1 AND kind = 'resource' ORDER BY name`, [business])).rows.map((r) => r.id as string);
    const pick = (who: number) => {
      const does = PEOPLE[who]!.does;
      let at = chance() * does.reduce((t, s) => t + SERVICES[s]!.weight, 0);
      return does.find((s) => (at -= SERVICES[s]!.weight) <= 0) ?? does[0]!;
    };

    // The last thirty days, already finished.
    const midnight = Math.floor(Date.now() / 86_400_000) * 86_400_000;
    for (let back = 30; back >= 1; back--) {
      for (let who = 0; who < people.length; who++) {
        let from = 8 * 60 + Math.floor(chance() * 4) * 15;
        while (true) {
          from += Math.floor(chance() * 7) * 15;
          const service = pick(who);
          const { name, price, minutes } = SERVICES[service]!;
          if (from + minutes > 20 * 60) break;
          const start = midnight - back * 86_400_000 + from * 60_000;
          const [id, client] = [randomUUID(), Math.floor(chance() * clients.length)];
          await admin.query(
            `INSERT INTO booking (id, business_id, branch_id, client_id, client_name, request_id, status, price_pesewas) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [id, business, branch, clients[client], CLIENTS[client], id, chance() < 0.06 ? 'no_show' : 'completed', price]);
          await admin.query('INSERT INTO booking_item (business_id, booking_id, position, name, price_pesewas, minutes) VALUES ($1, $2, 0, $3, $4, $5)',
            [business, id, name, price, minutes]);
          for (const subject of [people[who], chairs[who]]) {
            await admin.query('INSERT INTO allocation (business_id, booking_id, subject_id, during) VALUES ($1, $2, $3, tstzrange($4, $5))',
              [business, id, subject, new Date(start), new Date(start + minutes * 60_000)]);
          }
          from += Math.ceil(minutes / 15) * 15;
        }
      }
    }

    // Today: finished, in the chair, arrived and still to come, as the clock stands now.
    const date = new Date().toISOString().slice(0, 10);
    const now = (Date.now() - midnight) / 60_000;
    const time = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    let client = 0;
    for (let who = 0; who < people.length; who++) {
      let from = 8 * 60 + who * 15;
      while (true) {
        const service = pick(who);
        const { minutes } = SERVICES[service]!;
        if (from + minutes > 20 * 60) break;
        const name = CLIENTS[(client++ * 37) % CLIENTS.length]!;
        const made = await call('POST', '/day/book', { requestId: randomUUID(), services: [services[service]], personId: people[who], date, time: time(from), name });
        const steps = from + minutes <= now ? ['arrived', 'in_service', 'completed'] : from <= now ? ['arrived', 'in_service'] : from - now < 30 ? ['arrived'] : [];
        // Finishing is written directly: the app would end the visit at this minute, not when it was due.
        if (steps.includes('completed')) await admin.query(`UPDATE booking SET status = 'completed' WHERE id = $1`, [made.id]);
        else for (const to of steps) await admin.query('UPDATE booking SET status = $2 WHERE id = $1', [made.id, to]);
        from += Math.ceil(minutes / 15) * 15 + Math.floor(chance() * 6) * 15;
      }
    }

    await call('POST', '/day/queue/open', { open: true });
    for (const [name, service] of [['Selasi', 0], ['Mansa', 1]] as const) {
      await call('POST', '/day/queue', { name, serviceId: services[service] });
    }
  } finally {
    await Promise.all([admin.end(), app.end(), signIn.end()]);
  }
}

// A demo must never send a real text, whatever is left in the terminal.
delete process.env.ARKESEL_API_KEY;

await runStack({
  database: DATABASE, webPort: WEB, apiPort: API, web: 'start', rateLimit: false,
  prepare: async () => {
    await build();
    // After the web server's own lines.
    setTimeout(() => console.log(`
Sample Salon is ready. Every name, price and booking in it is made up.

  What a customer sees     ${ORIGIN}/s/${slug}
  The walk-in queue        ${ORIGIN}/s/${slug}/queue
  Staff sign in            ${ORIGIN}/sign-in
    owner's view and diary   manager@sample.test
    front desk               desk@sample.test
    password (this run)      ${password}

Stop with Ctrl+C.
`), 2500);
  },
});
