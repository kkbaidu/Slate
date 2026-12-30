/** Where uploaded photos live. A folder for now; S3-compatible storage arrives with hosting. */
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface Storage {
  /** Returns a key, or null if the bytes are not a photo we accept. */
  put(owner: string, bytes: Uint8Array): Promise<string | null>;
  get(key: string): Promise<{ bytes: Uint8Array<ArrayBuffer>; type: string } | null>;
}

const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;
/** Only keys we made can be read, so a key can never climb out of the folder. */
export const PHOTO_KEY = /^[0-9a-f-]{36}\/[0-9a-f]{32}\.(jpg|png|webp)$/;

/** Goes by the first bytes, not by what the sender calls the file. */
function kind(b: Uint8Array): keyof typeof TYPES | null {
  const starts = (at: number, ...bytes: number[]) => bytes.every((x, i) => b[at + i] === x);
  if (starts(0, 0xff, 0xd8, 0xff)) return 'jpg';
  if (starts(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'png';
  if (starts(0, 0x52, 0x49, 0x46, 0x46) && starts(8, 0x57, 0x45, 0x42, 0x50)) return 'webp';
  return null;
}

export function diskStorage(dir: string): Storage {
  return {
    async put(owner, bytes) {
      const ext = kind(bytes);
      if (!ext) return null;
      const key = `${owner}/${randomBytes(16).toString('hex')}.${ext}`;
      if (!PHOTO_KEY.test(key)) throw new Error('Bad photo owner.');
      await mkdir(join(dir, owner), { recursive: true });
      await writeFile(join(dir, key), bytes);
      return key;
    },
    async get(key) {
      const found = PHOTO_KEY.exec(key);
      if (!found) return null;
      const bytes = await readFile(join(dir, key)).catch(() => null);
      return bytes && { bytes: new Uint8Array(bytes), type: TYPES[found[1] as keyof typeof TYPES] };
    },
  };
}
