/** Adds the sample shop to the development database and writes its logins to .pg/sample-logins.txt. */
import { prepareDatabase, startPostgres } from '@slate/db';
import { writeFileSync } from 'node:fs';
import { seed } from './seed.ts';
import { root } from './stack.ts';

const stop = await startPostgres();
try {
  await prepareDatabase('slate_dev');
  const { emails, password, slug } = await seed('slate_dev');
  const file = `${root}.pg/sample-logins.txt`;
  writeFileSync(file, `${Object.entries(emails).map(([role, email]) => `${role}: ${email}`).join('\n')}\npassword for all three: ${password}\n`, { mode: 0o600 });
  console.log(`Sample shop added. Its booking page is /s/${slug} and its test logins are in ${file}`);
} finally {
  stop();
}
