/** Client notes (which can hold allergies) and shops' payment keys are encrypted before they reach the database (AES-256-GCM). */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export function noteBox(key: Buffer) {
  if (key.length !== 32) throw new Error('The notes key must be 32 bytes.');
  return {
    /** The client id is bound in, so a stored note cannot be moved to another client. */
    seal(text: string, clientId: string) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(clientId));
      const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
      return `v1:${Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64')}`;
    },
    open(stored: string, clientId: string) {
      if (!stored.startsWith('v1:')) return stored;
      const raw = Buffer.from(stored.slice(3), 'base64');
      const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12)).setAAD(Buffer.from(clientId)).setAuthTag(raw.subarray(12, 28));
      return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
    },
  };
}
export type NoteBox = ReturnType<typeof noteBox>;
