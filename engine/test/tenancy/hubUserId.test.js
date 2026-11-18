require('../helpers/testEnv');
const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { normalizeHubUserId, linkHubUser } = require('../../src/tenancy/hubUserId');

test('normalizeHubUserId: trim می‌کند و نامعتبر را رد می‌کند', () => {
  assert.equal(normalizeHubUserId('  abcd-1234-efgh \n'), 'abcd-1234-efgh');
  for (const bad of ['short', '', null, undefined, 42, 'has space inside-1', 'x'.repeat(65), 'غیر-لاتین-12345']) assert.equal(normalizeHubUserId(bad), null, String(bad));
});

test('linkHubUser: اتصال را با خواندن دوباره تأیید می‌کند و از کاربر قبلی برمی‌دارد', () => {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE users (id INTEGER PRIMARY KEY, hub_user_id TEXT)');
  db.exec("INSERT INTO users (id, hub_user_id) VALUES (1, 'hub-owner-0001'), (2, NULL)");
  assert.deepEqual(linkHubUser(db, ' hub-owner-0001\n', 2), { ok: true, hubUserId: 'hub-owner-0001' });
  assert.equal(db.prepare('SELECT hub_user_id FROM users WHERE id = 1').get().hub_user_id, null);
  assert.equal(db.prepare('SELECT hub_user_id FROM users WHERE id = 2').get().hub_user_id, 'hub-owner-0001');
  assert.equal(linkHubUser(db, 'bad', 2).reason, 'invalid_hub_user_id');
});
