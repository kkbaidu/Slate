/** A fresh database with the sample shop, for the browser tests. The sign-in limit is off here only. */
import { prepareDatabase } from '@slate/db';
import { writeFileSync } from 'node:fs';
import { seed, seedBlank } from './seed.ts';
import { root, runStack } from './stack.ts';

await runStack({
  database: 'slate_e2e', webPort: 5210, apiPort: 5211, web: 'start', rateLimit: false,
  prepare: async () => {
    await prepareDatabase('slate_e2e', { recreate: true });
    writeFileSync(`${root}.pg/e2e-logins.json`, JSON.stringify({ ...(await seed('slate_e2e')), blank: await seedBlank('slate_e2e') }), { mode: 0o600 });
  },
});
