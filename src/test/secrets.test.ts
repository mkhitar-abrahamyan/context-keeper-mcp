import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findSecrets, maskSecrets, maskText } from '../secrets.js';

describe('secrets scanner & masker', () => {
  it('detects common tokens, keys, JWTs, URLs with creds, and password assignments', () => {
    const samples = [
      'Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature123456',
      'token=ghp_1234567890abcdefghijklmnopqrstuvwxyz',
      'OPENAI_API_KEY=sk-proj-1234567890abcdefghijklmnop',
      'DATABASE_URL=postgres://admin:SuperSecret9@localhost:5432/app',
      'password: myPassword99',
    ];
    for (const s of samples) {
      const found = findSecrets(s);
      assert.ok(found.length > 0, `Expected secret in: ${s}`);
      const masked = maskSecrets(s, found);
      assert.ok(masked.includes('•••'), `Expected mask marker in: ${masked}`);
    }
  });

  it('ignores safe environment variable references', () => {
    const safe = [
      'password: process.env.DB_PASSWORD',
      'token = $GITHUB_TOKEN',
      'secret: <your-secret-here>',
      'api_key: onlyletterswithoutdigits',
    ];
    for (const s of safe) {
      assert.equal(findSecrets(s).length, 0, `Unexpected secret match in: ${s}`);
      assert.equal(maskText(s), s);
    }
  });
});
