import { html, render, $, $$, api, busy, session, local, day, mmss, zoneTag, ZONES } from './ui.js';
import { jdForm, reqEditor, planStrip } from './requirements.js';
import { roomView } from './room.js';
import { reportView } from './report.js';
import { collegeView, groupView, joinView } from './college.js';

const main = $('#main');

function homeView() {
  render(main, html`<div class="head"><h1>Practise the interview for the job you want</h1><p>Paste a management job description. You get a live spoken interview built from it, then a report that quotes what you said.</p></div><div id="form"></div>`);
  jdForm($('#form'), { onReady: (a) => { session.set('draft', a); location.hash = '#/review'; } });
}

async function reviewView(query) {
  const again = query.get('again');
  if (again) { const iv = await api(`/api/interviews/${again}`); session.set('draft', { jd: iv.jd, role: iv.role, requirements: iv.requirements, ignored: [] }); }
  const d = session.get('draft');
  if (!d) { location.replace('#/'); return; }
  const facts = [d.function, d.seniority, d.industry].filter(Boolean).join(' · ');
  render(main, html`<div class="head"><h1>Check what the interview will test</h1><p>Correct anything that looks wrong. The order sets what matters most.</p></div>
    <div class="two"><div class="stack"><section class="panel"><label for="role">Role</label><input id="role" value="${d.role}" maxlength="120">${facts ? html`<p class="muted small" style="margin-top:8px">${facts}</p>` : ''}</section>
      ${d.ignored?.length ? html`<p class="note small"><strong>Left out of the interview:</strong> ${d.ignored.map((x) => `“${x}”`).join(', ')}</p>` : ''}<div id="reqs"></div></div>
    <form class="panel stack sticky" id="go"><h2>Your 30 minutes</h2><div id="plan"></div><div><label for="name">Your first name</label><input id="name" required maxlength="60" autocomplete="given-name" value="${local.get('name', '')}"></div>
      <details><summary>Add your résumé (optional)</summary><label for="resume" class="hint">It only changes how questions are worded, never what is tested.</label><textarea id="resume" rows="6" maxlength="12000">${session.get('resume', '')}</textarea></details><div class="actions"><button class="primary">Continue to the sound check</button></div></form></div>`);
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
  render(main, html`<div class="head"><h1>My reports</h1><p>Practice interviews from this browser. Only you can see them.</p></div>${all.length ? html`<div class="list">${all.map((iv) => html`<a class="item" href="#/report/${iv.id}"><h3>${iv.role}</h3><p class="muted">${day(iv.startedAt)} · ${mmss(iv.duration)} minutes</p>${iv.report ? html`<div class="row">${Object.keys(ZONES).map((z) => { const n = iv.report.items.filter((i) => i.zone === z).length; return n ? html`<span class="tag ${z}">${ZONES[z].mark} ${ZONES[z].name}: ${n}</span>` : ''; })}</div>` : html`<p>Report not ready</p>`}</a>`)}</div>` : html`<div class="empty"><h2>No interviews yet</h2><p>Your report appears here after your first interview.</p><a class="btn primary" href="#/">Choose a job description</a></div>`}`);
}

const ROUTES = [
  [/^\/$/, 'practise', () => homeView()],
  [/^\/review$/, 'practise', (_, q) => reviewView(q)],
  [/^\/room\/([\w-]+)$/, 'practise', (m) => roomView(main, m[1])],
  [/^\/reports$/, 'reports', () => reportsView()],
  [/^\/report\/([\w-]+)(\/staff)?$/, 'reports', (m) => reportView(main, m[1], !!m[2])],
  [/^\/college$/, 'college', () => collegeView(main)],
  [/^\/college\/([\w-]+)$/, 'college', (m) => groupView(main, m[1])],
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
  try {
    if (!route) throw new Error('This page does not exist.');
    const off = await route[2](route[0].exec(path), new URLSearchParams(query));
    if (mine === turn) leave = typeof off === 'function' ? off : null; else if (typeof off === 'function') off();
  } catch (e) {
    if (mine !== turn) return;
    render(main, html`<div class="empty"><h1>This page did not load</h1><p>${e.message}</p><a class="btn primary" href="#/">Go to the start</a></div>`);
  }
  if (mine === turn) { document.title = `${$('h1', main)?.textContent || 'Interview'} | Management interview platform`; scrollTo(0, 0); if (turn > 1) main.focus({ preventScroll: true }); }
}
addEventListener('hashchange', go);
go();
