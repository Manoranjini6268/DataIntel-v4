import { decrypt, encrypt } from './crypto';

describe('crypto', () => {
  beforeAll(() => {
    process.env.PASSWORD_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef';
  });

  it('stores the CDMP envelope the engine decrypts, never the password in the clear', () => {
    const stored = encrypt('s3cret!');
    expect(stored).not.toContain('s3cret');
    expect(Object.keys(JSON.parse(stored)).sort()).toEqual(['content', 'iv']);
    expect(decrypt(stored)).toBe('s3cret!');
  });

  it('uses a fresh IV per value', () => {
    expect(encrypt('same')).not.toBe(encrypt('same'));
  });
});
