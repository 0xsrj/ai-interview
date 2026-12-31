// Who may use the server. On your own computer nothing is locked. Online, everything that spends
// Gemini quota or shows student results needs the shared password in APP_PASSWORD.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const DAYS = 30, MIN_LENGTH = 12, MAX_FAILS = 10, WINDOW = 15 * 60_000;
// Students arrive with a private link, and an interview id cannot be guessed, so these work without the password.
const OPEN = /^\/api\/(session|login|join\/[\w-]+|interviews\/[\w-]+(\/(plan|report|challenge))?)$/;
const deny = (status, message) => Object.assign(new Error(message), { status });
const same = (a, b) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

export function createAccess(env, port) {
  const railway = !!env.RAILWAY_ENVIRONMENT_NAME;
  const online = railway || !!env.PUBLIC_HOST;
  const password = env.APP_PASSWORD || '';
  const locked = online || !!password;
  const ready = password.length >= MIN_LENGTH;
  const hosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`, env.PUBLIC_HOST].filter(Boolean));
  const fails = new Map(); // address -> { count, until }
  const sign = (until) => createHmac('sha256', password).update(`session:${until}`).digest('base64url');

  function signedIn(req) {
    if (!locked) return true;
    if (!ready) return false;
    const [, until, mark] = /(?:^|;\s*)pass=(\d+)\.([\w-]+)/.exec(req.headers.cookie || '') || [];
    return !!until && Number(until) > Date.now() && same(mark, sign(until));
  }

  return {
    railway, locked, ready,
    bind: env.HOST || (railway ? '0.0.0.0' : '127.0.0.1'),
    signedIn,
    /** Other websites may not call this server. Railway only forwards its own addresses, so there the origin must match. */
    trusted(req) {
      const host = req.headers.host, origin = req.headers.origin?.replace(/^https?:\/\//, '');
      return (railway || hosts.has(host)) && (!origin || origin === host || (!railway && hosts.has(origin)));
    },
    check(req, path) {
      if (OPEN.test(path) || signedIn(req)) return;
      throw deny(401, 'Enter the password to continue. Reload the page if you do not see the password box.');
    },
    /** Returns the cookie for a correct password. */
    login(req, given) {
      if (!locked) return null;
      if (!ready) throw deny(503, `The owner needs to set APP_PASSWORD on the server, with at least ${MIN_LENGTH} characters.`);
      const from = (railway && req.headers['x-real-ip']) || req.socket.remoteAddress, now = Date.now();
      for (const [k, f] of fails) if (f.until < now) fails.delete(k);
      const f = fails.get(from) || { count: 0, until: now + WINDOW };
      if (f.count >= MAX_FAILS) throw deny(429, 'Too many wrong passwords. Try again in 15 minutes.');
      if (!same(String(given ?? ''), password)) { f.count++; fails.set(from, f); throw deny(403, 'That password is not right.'); }
      fails.delete(from);
      const until = now + DAYS * 86_400_000;
      return `pass=${until}.${sign(until)}; Path=/; Max-Age=${DAYS * 86_400}; HttpOnly; SameSite=Lax${online ? '; Secure' : ''}`;
    },
  };
}
