import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from '../src/auth.js';

test('password hashes verify only the original password', async () => {
  const passwordHash = await hashPassword('a-long-test-password');
  assert.notEqual(passwordHash, 'a-long-test-password');
  assert.equal(await verifyPassword('a-long-test-password', passwordHash), true);
  assert.equal(await verifyPassword('another-password', passwordHash), false);
});
