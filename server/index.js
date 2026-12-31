import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { interviews, groups, newId, save, flush } from './store.js';
import { analyseOnce, cleanRequirements, readJobPdf, writePlan } from './jd.js';
import { writeReport, reviewChallenge } from './report.js';
import { LiveInterview } from './live.js';
import { prepareDocument } from './rag.js';
import { GeminiError } from './gemini.js';
import { oneLine } from './text.js';
import { createAccess } from './access.js';

const PORT = Number(process.env.PORT || 5173);
const access = createAccess(process.env, PORT);
if (access.railway) process.env.TZ ??= 'Asia/Kolkata'; // so a deadline ends at midnight in India, not in UTC
const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const live = new Map();

if (!process.env.GEMINI_API_KEY) { console.error('GEMINI_API_KEY is missing. Copy .env.example to .env and add your key.'); process.exit(1); }

const bad = (status, message) => Object.assign(new Error(message), { status });
const need = (map, id, what) => (Object.hasOwn(map, id) ? map[id] : (() => { throw bad(404, `This ${what} does not exist.`); })());
const interview = (id) => need(interviews, id, 'interview');
const group = (id) => need(groups, id, 'group');
const text = (v, max, name, min = 0) => {
  const s = String(v ?? '').trim();
  if (s.length < min) throw bad(400, `${name} is missing.`);
  if (s.length > max) throw bad(400, `${name} is too long. The limit is ${max.toLocaleString('en-IN')} characters.`);
  return s;
};

// ---------- interviews ----------

const publicInterview = ({ resume, blocked, ...iv }) => ({ ...iv, plan: undefined, hasCase: !!iv.plan?.caseStudy, planned: !!iv.plan });

const planning = new Map();
function plan(iv) {
  if (iv.plan) return Promise.resolve();
  if (!planning.has(iv.id)) {
    planning.set(iv.id, writePlan(iv).then((p) => { iv.plan = p; iv.status = 'ready'; iv.error = null; })
      .catch((e) => { iv.status = 'plan_failed'; iv.error = e.message; })
      .finally(() => { planning.delete(iv.id); save(); }));
  }
  return planning.get(iv.id);
}

async function assess(iv) {
  iv.status = 'assessing'; iv.error = null; save();
  try { iv.report = await writeReport(iv); iv.status = 'done'; } catch (e) { console.error('[report]', e.message); iv.status = 'report_failed'; iv.error = e.message; }
  save();
}

function onFinish(iv) {
  live.delete(iv.id);
  if (iv.status === 'ready') return save(); // never started
  if (iv.transcript?.some((l) => l.who === 'candidate' && l.text)) assess(iv);
  else { iv.status = 'empty'; save(); }
}

const newInterview = (fields) => {
  const iv = { id: newId(), createdAt: Date.now(), status: 'planning', plan: null, report: null, ...fields };
  interviews[iv.id] = iv; save();
  return iv;
};

// ---------- groups ----------

const attemptsOf = (g, sid) => Object.values(interviews).filter((iv) => iv.groupId === g.id && iv.studentId === sid && !['ready', 'planning', 'plan_failed'].includes(iv.status)).sort((a, b) => b.createdAt - a.createdAt);
const overdue = (g) => !!g.deadline && Date.now() > new Date(`${g.deadline}T23:59:59`).getTime();

function groupView(g) {
  return { ...g, overdue: overdue(g), students: g.students.map((s) => {
    const tries = attemptsOf(g, s.id);
    const last = tries.find((t) => t.report) || tries[0];
    return { ...s, attemptsUsed: tries.length, interviewId: last?.id || null, status: last?.status || 'not_started', items: last?.report?.items.map(({ id, zone, score }) => ({ id, zone, score })) || null };
  }) };
}

function byToken(token) {
  for (const g of Object.values(groups)) { const s = g.students.find((x) => x.token === token); if (s) return { g, s }; }
  throw bad(404, 'This invitation link is not valid. Ask your college for a new one.');
}

// ---------- routes ----------

const routes = [
  ['POST', '/api/pdf', (_, b) => readJobPdf(b.data)],
  ['POST', '/api/analyse', (_, b) => analyseOnce(text(b.jd, 20_000, 'The job description', 1), { chosenRole: oneLine(b.role).slice(0, 120), details: String(b.details || '').slice(0, 2000) })],
  ['POST', '/api/interviews', (_, b) => {
    const iv = newInterview({ mode: 'practice', name: oneLine(text(b.name, 60, 'Your name', 1)), role: oneLine(text(b.role, 120, 'The role', 2)), jd: text(b.jd, 24_000, 'The job description', 1), requirements: cleanRequirements(b.requirements), resume: text(b.resume, 12_000, 'The résumé') });
    plan(iv);
    return { id: iv.id };
  }],
  ['GET', '/api/interviews/:id', ({ id }) => publicInterview(interview(id))],
  ['POST', '/api/interviews/:id/plan', ({ id }) => { const iv = interview(id); iv.status = 'planning'; plan(iv); return publicInterview(iv); }],
  ['POST', '/api/interviews/:id/report', ({ id }) => { const iv = interview(id); if (iv.status === 'report_failed') assess(iv); return publicInterview(iv); }],
  ['POST', '/api/interviews/:id/challenge', async ({ id }, b) => {
    const iv = interview(id);
    if (!iv.report) throw bad(409, 'The report is not ready.');
    const i = iv.report.items.findIndex((x) => x.id === b.item);
    if (i < 0) throw bad(404, 'This result does not exist.');
    if (iv.report.items[i].challenge) throw bad(409, 'This result has already been reviewed.');
    const updated = await reviewChallenge(iv, b.item, text(b.comment, 1000, 'Your reason', 3));
    iv.report.items[i] = updated; save();
    return updated;
  }],
  ['GET', '/api/groups', () => Object.values(groups).sort((a, b) => b.createdAt - a.createdAt).map((g) => { const v = groupView(g); return { id: g.id, name: g.name, role: g.role, deadline: g.deadline, approved: g.approved, total: v.students.length, done: v.students.filter((s) => s.items).length }; })],
  ['POST', '/api/groups', (_, b) => {
    const g = { id: newId(), createdAt: Date.now(), name: oneLine(text(b.name, 80, 'The group name', 1)), staff: oneLine(text(b.staff, 80, 'The staff name', 1)), students: [], role: '', jd: '', requirements: [], plan: null, approved: false, deadline: '', attempts: 1 };
    groups[g.id] = g; save();
    return groupView(g);
  }],
  ['GET', '/api/groups/:id', ({ id }) => groupView(group(id))],
  ['POST', '/api/groups/:id/students', ({ id }, b) => {
    const g = group(id);
    const names = String(b.names || '').split(/[\n,]+/).map((n) => oneLine(n).slice(0, 60)).filter(Boolean).slice(0, 200);
    if (!names.length) throw bad(400, 'Add at least one name.');
    for (const name of names) if (!g.students.some((s) => s.name.toLowerCase() === name.toLowerCase())) g.students.push({ id: newId(), name, token: newId() + newId() });
    save(); return groupView(g);
  }],
  ['POST', '/api/groups/:id/plan', async ({ id }, b) => {
    const g = group(id);
    if (g.approved) throw bad(409, 'The plan is already approved, so every student gets the same interview.');
    const next = { jd: text(b.jd, 24_000, 'The job description', 1), role: oneLine(text(b.role, 120, 'The role', 2)), requirements: cleanRequirements(b.requirements) };
    const p = await writePlan(next);
    Object.assign(g, next, { plan: p }); save();
    return groupView(g);
  }],
  ['POST', '/api/groups/:id/approve', ({ id }, b) => {
    const g = group(id);
    if (!g.plan) throw bad(409, 'Write the interview plan first.');
    if (g.approved) throw bad(409, 'The plan is already approved.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.deadline || '') || new Date(`${b.deadline}T23:59:59`) < new Date()) throw bad(400, 'Choose a deadline of today or later.');
    for (const q of g.plan.questions) { const edited = oneLine(b.questions?.[q.requirement_id]); if (edited) q.question = edited.slice(0, 400); }
    Object.assign(g, { approved: true, deadline: b.deadline, attempts: Math.min(5, Math.max(1, Number(b.attempts) || 1)) }); save();
    return groupView(g);
  }],
  ['GET', '/api/join/:token', ({ token }) => { const { g, s } = byToken(token); const used = attemptsOf(g, s.id); return { student: s.name, group: g.name, staff: g.staff, role: g.role, deadline: g.deadline, overdue: overdue(g), approved: g.approved, attempts: g.attempts, used: used.length, last: used[0]?.id || null, requirements: g.requirements.length }; }],
  ['POST', '/api/join/:token', ({ token }) => {
    const { g, s } = byToken(token);
    if (!g.approved) throw bad(409, 'Your college has not opened this interview yet.');
    if (overdue(g)) throw bad(409, 'The deadline for this interview has passed.');
    if (attemptsOf(g, s.id).length >= g.attempts) throw bad(409, 'You have used all your attempts.');
    const open = Object.values(interviews).find((iv) => iv.groupId === g.id && iv.studentId === s.id && iv.status === 'ready');
    return { id: (open || newInterview({ mode: 'assigned', groupId: g.id, groupName: g.name, staff: g.staff, studentId: s.id, name: s.name, role: g.role, jd: g.jd, requirements: g.requirements, resume: '', plan: g.plan, status: 'ready' })).id };
  }],
].map(([method, path, run]) => ({ method, run, re: new RegExp('^' + path.replace(/:(\w+)/g, '(?<$1>[\\w-]+)') + '$') }));

async function readBody(req) {
  const parts = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 15_000_000) throw bad(413, 'The file is too large. The limit is 10 MB.'); parts.push(c); }
  try { return parts.length ? JSON.parse(Buffer.concat(parts)) : {}; } catch { throw bad(400, 'The request was not valid.'); }
}

const server = http.createServer(async (req, res) => {
  const send = (status, body, type = MIME['.js'].replace('text/javascript', 'application/json')) => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' }); res.end(body); };
  try {
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/healthz') return send(200, '{"ok":true}');
    if (!access.trusted(req)) throw bad(403, 'Not allowed.');
    if (path.startsWith('/api/')) {
      access.check(req, path);
      if (path === '/api/session') return send(200, JSON.stringify({ signedIn: access.signedIn(req) }));
      if (path === '/api/login' && req.method === 'POST') {
        const cookie = access.login(req, (await readBody(req)).password);
        if (cookie) res.setHeader('set-cookie', cookie);
        return send(200, '{"signedIn":true}');
      }
      for (const r of routes) {
        const m = r.method === req.method && r.re.exec(path);
        if (m) return send(200, JSON.stringify(await r.run(m.groups || {}, req.method === 'POST' ? await readBody(req) : {})));
      }
      throw bad(404, 'Not found.');
    }
    const file = normalize(path === '/' ? '/index.html' : decodeURIComponent(path));
    if (file.includes('..')) throw bad(404, 'Not found.');
    const data = await readFile(PUBLIC + file).catch(() => { throw bad(404, 'Not found.'); });
    send(200, data, MIME[extname(file)] || 'application/octet-stream');
  } catch (e) {
    const status = e.status && !(e instanceof GeminiError) ? e.status : e instanceof GeminiError ? 502 : 500;
    if (status === 500) console.error(e);
    send(status, JSON.stringify({ error: status === 500 ? 'Something went wrong on the server. Try again.' : e.message }));
  }
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 1 << 20 });
server.on('upgrade', (req, socket, head) => {
  const id = /^\/ws\/interview\/([\w-]+)$/.exec(req.url)?.[1];
  const iv = id && Object.hasOwn(interviews, id) ? interviews[id] : null;
  if (!access.trusted(req) || !iv || !(live.has(id) || (iv.status === 'ready' && iv.plan))) return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.on('error', () => {});
    let session = live.get(id);
    if (!session) {
      session = new LiveInterview(iv, { onSave: save, onFinish: () => onFinish(iv), log: (...a) => console.log(`[${id.slice(0, 4)}]`, ...a) });
      live.set(id, session);
    }
    session.attach(ws);
  });
});

// Work that was running when the server stopped cannot resume, so make it retryable.
for (const iv of Object.values(interviews)) {
  if (iv.status === 'assessing') { iv.status = 'report_failed'; iv.error = 'The server restarted.'; }
  if (iv.status === 'planning') { iv.status = 'plan_failed'; iv.error = 'The server restarted.'; }
  if (iv.status === 'live') iv.status = 'empty';
}

for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { for (const l of live.values()) l.finish('server_stopped'); flush(); process.exit(0); });

server.listen(PORT, access.bind, () => {
  console.log(access.railway ? `Running on Railway, port ${PORT}` : `Open http://localhost:${PORT}`);
  if (access.locked && !access.ready) console.error('APP_PASSWORD is missing or shorter than 12 characters, so nobody can sign in.');
  if (access.railway && !process.env.RAILWAY_VOLUME_MOUNT_PATH && !process.env.DATA_DIR) console.error('No volume is attached, so interviews and reports are lost at every deploy.');
  prepareDocument().then((c) => console.log(`Document ready: ${c.length} passages, ${c.filter((x) => x.vector).length} embedded`));
});
