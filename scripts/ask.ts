/** Questions at the command line, with answers that stay off the screen where asked. */
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';

export function questions() {
  let hide = false;
  const output = new Writable({ write: (chunk, _, done) => { if (!hide) process.stdout.write(chunk); done(); } });
  let reader: ReturnType<typeof createInterface> | undefined;
  const open = () => {
    if (!process.stdin.isTTY) throw new Error('Run this yourself in a terminal.');
    return (reader ??= createInterface({ input: process.stdin, output, terminal: true }));
  };
  return {
    async line(question: string) {
      const answer = (await open().question(question)).trim();
      if (!answer) throw new Error('An answer is needed.');
      return answer;
    },
    async hidden(question: string) {
      process.stdout.write(question);
      hide = true;
      const answer = await open().question('');
      hide = false;
      process.stdout.write('\n');
      return answer;
    },
    close: () => reader?.close(),
  };
}
