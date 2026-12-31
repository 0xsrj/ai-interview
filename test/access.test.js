import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccess } from '../server/access.js';

const ONLINE = { RAILWAY_ENVIRONMENT_NAME: 'production', APP_PASSWORD: 'a-long-test-password' };
const from = (headers = {}, ip = '1.1.1.1') => ({ headers: { host: 'x.up.railway.app', 'x-real-ip': ip, ...headers }, socket: { remoteAddress: '10.0.0.1' } });
const status = (n) => (e) => e.status === n;

test('on your own computer nothing is locked and only local pages are trusted', () => {
  const a = createAccess({}, 5173);
  assert.equal(a.bind, '127.0.0.1');
  a.check(from(), '/api/groups');
  assert.ok(a.trusted({ headers: { host: 'localhost:5173' } }));
  assert.ok(!a.trusted({ headers: { host: 'evil.example' } }));
  assert.ok(!a.trusted({ headers: { host: 'localhost:5173', origin: 'https://evil.example' } }));
});

test('online, paid and private routes need the password, and student links do not', () => {
  const a = createAccess(ONLINE, 8080);
  assert.equal(a.bind, '0.0.0.0');
  for (const p of ['/api/groups', '/api/groups/abc', '/api/groups/abc/plan', '/api/analyse', '/api/pdf', '/api/interviews', '/api/join/a/../../groups']) assert.throws(() => a.check(from(), p), status(401), p);
  for (const p of ['/api/join/tok', '/api/interviews/abc', '/api/interviews/abc/report', '/api/session', '/api/login']) a.check(from(), p);
  assert.ok(a.trusted(from({ origin: 'https://x.up.railway.app' })));
  assert.ok(!a.trusted(from({ origin: 'https://evil.example' })));
});

test('the right password gives a session, and a forged or expired one is refused', () => {
  const a = createAccess(ONLINE, 8080);
  const cookie = a.login(from(), ONLINE.APP_PASSWORD);
  assert.match(cookie, /HttpOnly; SameSite=Lax; Secure/);
  const value = cookie.split(';')[0];
  a.check(from({ cookie: `other=1; ${value}` }), '/api/groups');
  assert.throws(() => a.check(from({ cookie: value.replace(/=\d/, '=9') }), '/api/groups'), status(401));
  assert.throws(() => a.check(from({ cookie: `pass=1.${value.split('.')[1]}` }), '/api/groups'), status(401));
  assert.throws(() => createAccess({ ...ONLINE, APP_PASSWORD: 'a-different-password' }, 1).check(from({ cookie: value }), '/api/groups'), status(401));
});

test('guessing is limited for each address, and no password means nobody gets in', () => {
  const a = createAccess(ONLINE, 8080);
  for (let i = 0; i < 10; i++) assert.throws(() => a.login(from(), 'wrong'), status(403));
  assert.throws(() => a.login(from(), ONLINE.APP_PASSWORD), status(429));
  assert.ok(a.login(from({}, '2.2.2.2'), ONLINE.APP_PASSWORD));
  for (const APP_PASSWORD of [undefined, '', 'short']) {
    const b = createAccess({ ...ONLINE, APP_PASSWORD }, 1);
    assert.throws(() => b.check(from(), '/api/groups'), status(401));
    assert.throws(() => b.login(from(), APP_PASSWORD), status(503));
  }
});
