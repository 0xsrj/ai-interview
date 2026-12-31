import { html, render, $, $$, api, busy, session, local, day, mmss, strip, lay, played, skeleton, ZONES } from './ui.js';
import { jdForm, reqEditor, planStrip } from './requirements.js';
import { roomView } from './room.js';
import { reportView } from './report.js';
import { collegeView, groupView, joinView } from './college.js';

const main = $('#main');

// The same split the server's clock uses, for a job with four essential requirements.
const SHAPE = [
  { min: 3, kind: 'intro' },
  ...[1, 2, 3, 4].map((n) => ({ min: 3, kind: 'reserved', text: n })),
  { min: 13, kind: 'free' }, { min: 2, kind: 'closing' },
];

function homeView() {
  render(main, html`<section class="hero"><div class="hero-in"><div class="head"><h1>Practise the interview for the job you want</h1><p>Upload the job description. You get a live spoken interview built from it, then a report that quotes what you said.</p></div><div id="form"></div></div></section>
    <section class="shape"><h2>How your 30 minutes are used</h2>${strip(lay(SHAPE), { label: 'Example for a job with four essential requirements: 3 minutes of introduction, 12 minutes reserved, 13 minutes free, 2 minutes to close' })}
      <dl class="shape-notes"><div><dt>Introduction</dt><dd>3 minutes on who you are and why you want this role.</dd></div><div><dt>Essential requirements</dt><dd>Up to six from the job description. Each one keeps three minutes, so none is skipped.</dd></div><div><dt>Follow-ups</dt><dd>The rest of the time goes where your answers need more detail.</dd></div><div><dt>Closing</dt><dd>2 minutes for your own questions.</dd></div></dl></section>`);
  jdForm($('#form'), { onReady: (a) => { session.set('draft', a); location.hash = '#/review'; } });
}

async function reviewView(query) {
  const again = query.get('again');
  if (again) { const iv = await api(`/api/interviews/${again}`); session.set('draft', { jd: iv.jd, role: iv.role, requirements: iv.requirements, ignored: [] }); }
  const d = session.get('draft');
  if (!d) { location.replace('#/'); return; }
  const facts = [d.function, d.seniority, d.industry].filter(Boolean).join(' · ');
  render(main, html`<div class="head"><h1>Check what the interview will test</h1><p>Correct anything that looks wrong. The order sets what matters most.</p></div>
    <div class="two review"><div class="stack"><section class="fields"><div><label for="role">Role</label><input id="role" value="${d.role}" maxlength="120">${facts ? html`<p class="muted small">${facts}</p>` : ''}</div><div><label for="name">Your first name</label><input id="name" form="go" required maxlength="60" autocomplete="given-name" value="${local.get('name', '')}"></div></section>
      ${d.ignored?.length ? html`<p class="note small"><strong>Left out of the interview:</strong> ${d.ignored.map((x) => `“${x}”`).join(', ')}</p>` : ''}<div id="reqs"></div></div>
    <form class="panel stack sticky" id="go"><h2>Your 30 minutes</h2><div id="plan"></div>
      <details><summary>Add your résumé (optional)</summary><label for="resume" class="hint">It only changes how questions are worded, never what is tested.</label><textarea id="resume" rows="6" maxlength="12000">${session.get('resume', '')}</textarea></details><div class="actions dock"><button class="primary big">Continue to the interview</button></div></form></div>`);
  const paint = () => { d.role = $('#role').value; session.set('draft', d); render($('#plan'), planStrip(d.requirements)); };
  reqEditor($('#reqs'), d, paint); paint(); $('#role').oninput = paint;
  $('#go').onsubmit = (e) => {
    e.preventDefault();
    const name = $('#name').value, resume = $('#resume').value;
    busy($('#go .primary'), 'Setting up', async () => {
      local.set('name', name); session.set('resume', resume);
      const { id } = await api('/api/interviews', { name, resume, role: d.role, jd: d.jd, requirements: d.requirements });
      local.set('mine', [id, ...local.get('mine', [])].slice(0, 50));
      location.hash = `#/room/${id}`;
    });
  };
}

async function reportsView() {
  const all = (await Promise.all(local.get('mine', []).map((id) => api(`/api/interviews/${id}`).catch(() => null)))).filter((iv) => iv && iv.transcript && iv.status !== 'empty');
  render(main, html`<div class="head"><h1>My reports</h1><p>Practice interviews from this browser. Only you can see them.</p></div>${all.length ? html`<div class="list">${all.map((iv) => html`<a class="item report-row" href="#/report/${iv.id}"><div><h3>${iv.role}</h3><p class="muted small">${day(iv.startedAt)} · ${mmss(iv.duration)} minutes</p></div><div class="mini" aria-hidden="true">${strip(played(iv), { label: '' })}</div>${iv.report ? html`<div class="row">${Object.keys(ZONES).map((z) => { const n = iv.report.items.filter((i) => i.zone === z).length; return n ? html`<span class="tag ${z}"><span aria-hidden="true">${ZONES[z].mark}</span> ${ZONES[z].name}: ${n}</span>` : ''; })}</div>` : html`<p>Report not ready</p>`}</a>`)}</div>` : html`<div class="empty"><h2>No interviews yet</h2><p>Your report appears here after your first interview.</p><a class="btn primary" href="#/">Choose a job description</a></div>`}`);
}

function passwordView() {
  render(main, html`<div class="head"><h1>Enter the password</h1><p>This site is private. Students with an invitation link do not need the password: open the link itself.</p></div>
    <form class="panel stack" id="unlock" style="max-width:480px"><input type="text" autocomplete="username" value="interview" hidden><div><label for="password">Password</label><input id="password" type="password" required autocomplete="current-password"></div><div class="actions"><button class="primary">Continue</button></div></form>`);
  $('#unlock').onsubmit = (e) => { e.preventDefault(); busy($('#unlock .primary'), 'Checking', async () => { await api('/api/login', { password: $('#password').value }); go(); }); };
}

// The last value marks pages that need the shared password when the site is online.
const ROUTES = [
  [/^\/$/, 'practise', () => homeView(), true],
  [/^\/review$/, 'practise', (_, q) => reviewView(q), true],
  [/^\/room\/([\w-]+)$/, 'practise', (m) => roomView(main, m[1])],
  [/^\/reports$/, 'reports', () => reportsView()],
  [/^\/report\/([\w-]+)(\/staff)?$/, 'reports', (m) => reportView(main, m[1], !!m[2])],
  [/^\/college$/, 'college', () => collegeView(main), true],
  [/^\/college\/([\w-]+)$/, 'college', (m) => groupView(main, m[1]), true],
  [/^\/join\/([\w-]+)$/, '', (m) => joinView(main, m[1])],
];
let leave, turn = 0;
async function go() {
  const mine = ++turn;
  leave?.(); leave = null;
  document.body.classList.remove('room');
  const [path, query] = (location.hash.slice(1) || '/').split('?');
  const route = ROUTES.find(([re]) => re.test(path));
  $$('[data-nav]').forEach((a) => (route && a.dataset.nav === route[1] && !path.endsWith('/staff') ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  // Fast pages swap without a flash. Slower ones show their outline, unless the page has already drawn something itself.
  const before = main.firstElementChild;
  document.body.classList.add('loading');
  const wait = setTimeout(() => { if (mine === turn && main.firstElementChild === before) { render(main, skeleton()); scrollTo({ top: 0, behavior: 'instant' }); } }, 120);
  try {
    if (!route) throw new Error('This page does not exist.');
    const locked = route[3] && !(await api('/api/session')).signedIn;
    if (mine !== turn) return;
    const off = locked ? passwordView() : await route[2](route[0].exec(path), new URLSearchParams(query));
    if (mine === turn) leave = typeof off === 'function' ? off : null; else if (typeof off === 'function') off();
  } catch (e) {
    if (mine !== turn) return;
    render(main, html`<div class="empty"><h1>This page did not load</h1><p>${e.message}</p><div class="row actions">${route ? html`<button class="primary" id="reload">Try again</button><a class="btn" href="#/">Go to the start</a>` : html`<a class="btn primary" href="#/">Go to the start</a>`}</div></div>`);
    $('#reload')?.addEventListener('click', go);
  } finally { clearTimeout(wait); }
  if (mine !== turn) return;
  document.body.classList.remove('loading');
  document.title = `${$('h1', main)?.textContent || 'Interview'} | Management interview platform`;
  scrollTo({ top: 0, behavior: 'instant' });
  if (turn > 1) { main.classList.remove('enter'); void main.offsetWidth; main.classList.add('enter'); main.focus({ preventScroll: true }); }
}
addEventListener('hashchange', go);
go();
