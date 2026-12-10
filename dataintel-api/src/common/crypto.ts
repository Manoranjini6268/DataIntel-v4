import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

/**
 * Datasource passwords are stored AES-256-CTR encrypted as `{"iv": "<hex>", "content": "<hex>"}` —
 * the format CDMP's API writes and its Python engine reads. dataintel-python-engine
 * decrypts it with the same PASSWORD_ENCRYPTION_KEY (exactly 32 bytes); the API itself
 * only ever encrypts.
 */
const ALGORITHM = 'aes-256-ctr';

function key(): Buffer {
  const buffer = Buffer.from(process.env.PASSWORD_ENCRYPTION_KEY ?? '', 'utf8');
  if (buffer.length !== 32) throw new Error('PASSWORD_ENCRYPTION_KEY must be exactly 32 bytes');
  return buffer;
}

export function encrypt(plain: string): string {
  const iv = randomBytes(16);
  const cipher = createCipheriv(ALGORITHM, key(), iv);
  const content = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return JSON.stringify({ iv: iv.toString('hex'), content: content.toString('hex') });
}

export function decrypt(stored: string): string {
  const { iv, content } = JSON.parse(stored) as { iv: string; content: string };
  const decipher = createDecipheriv(ALGORITHM, key(), Buffer.from(iv, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(content, 'hex')), decipher.final()]).toString('utf8');
}
