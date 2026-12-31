import { html, render, $, $$, api, busy, day, session, ZONES, plural, say } from './ui.js';
import { jdForm, reqEditor, planStrip } from './requirements.js';

const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

export async function collegeView(main) {
  const list = await api('/api/groups');
  const row = (g) => html`<a class="item group-row" href="#/college/${g.id}"><div><h3>${g.name}</h3><p class="muted small">${g.approved ? `${g.role} · due ${day(g.deadline)}` : 'Finish the setup to invite students'}</p></div>${g.approved ? html`<div class="done"><span class="small"><strong>${g.done}</strong> of ${plural(g.total, 'student')} finished</span><span class="fill" aria-hidden="true"><i style="width:${g.total ? (g.done / g.total) * 100 : 0}%"></i></span></div>` : html`<span class="tag draft">Setup not finished</span>`}</a>`;
  render(main, html`<div class="head"><h1>College assessments</h1><p>Give a group of students the same interview, then see which requirements they struggle with.</p></div>
    <div class="two"><section class="stack"><h2>Your groups</h2>${list.length ? html`<div class="list">${list.map(row)}</div>` : html`<div class="empty"><h3>No groups yet</h3><p>Create one to invite students and choose a job description.</p></div>`}</section>
    <form class="panel stack sticky" id="new"><h2>Create a group</h2><div><label for="g-name">Group name</label><input id="g-name" required maxlength="80" placeholder="MBA Marketing, Section B"></div><div><label for="g-staff">Staff member who will see the results</label><span class="hint">Students see this name before they start.</span><input id="g-staff" required maxlength="80"></div><div class="actions"><button class="primary">Create group</button></div></form></div>`);
  $('#new').onsubmit = (e) => { e.preventDefault(); busy($('#new .primary'), 'Creating', async () => { const g = await api('/api/groups', { name: $('#g-name').value, staff: $('#g-staff').value }); location.hash = `#/college/${g.id}`; }); };
}

const STATUS = { not_started: 'Not started', live: 'In progress', assessing: 'Report being written', report_failed: 'Report failed', empty: 'Ended with no answers', done: 'Finished' };

export async function groupView(main, id) {
  let g = await api(`/api/groups/${id}`), timer, gone = false;
  const link = (s) => `${location.origin}/#/join/${s.token}`;
  const roster = () => html`<section class="panel stack"><div class="row between"><h2>Students</h2><span class="muted">${g.students.length}</span></div>
    <form id="add" class="stack"><div><label for="names">Add names</label><span class="hint">One per line, or separated by commas.</span><textarea id="names" rows="3"></textarea></div><div class="actions"><button>Add students</button></div></form>
    ${g.students.length ? html`<ul class="roster">${g.students.map((s) => html`<li><span>${s.name}</span><button class="quiet" data-copy="${link(s)}" aria-label="Copy the invitation link for ${s.name}">Copy link</button></li>`)}</ul><p class="small muted">Each link belongs to one student. In this prototype, links open only on this computer.</p>` : ''}</section>`;
  const bindRoster = () => {
    $('#add').onsubmit = (e) => { e.preventDefault(); busy($('#add button'), 'Adding', async () => { g = await api(`/api/groups/${id}/students`, { names: $('#names').value }); draw(); }); };
    $$('[data-copy]').forEach((b) => { b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; say('Link copied.'); } catch { prompt('Copy this link', b.dataset.copy); } setTimeout(() => { if (b.isConnected) b.textContent = 'Copy link'; }, 1800); }; });
  };

  function draw() {
    if (g.approved) return results();
    render(main, html`<div class="head"><a class="back" href="#/college">All groups</a><h1>${g.name}</h1><p>${g.plan ? 'Check the interview plan, then open it to students.' : 'Choose the job description that every student will be interviewed for.'}</p></div><div class="two"><div id="work"></div><div class="sticky">${roster()}</div></div>`);
    bindRoster();
    const work = $('#work');
    if (g.plan) return approve(work);
    const kept = session.get(`group-${id}`);
    const edit = (a) => {
      session.set(`group-${id}`, a);
      render(work, html`<div class="stack"><div class="panel stack"><div><label for="g-role">Role</label><input id="g-role" value="${a.role}" maxlength="120"></div><div id="g-strip"></div></div><div id="g-reqs"></div><div class="row actions"><button class="primary" id="g-plan">Write the interview plan</button><button class="quiet" id="g-back">Use a different job description</button></div></div>`);
      const paint = () => { a.role = $('#g-role').value; render($('#g-strip'), planStrip(a.requirements)); session.set(`group-${id}`, a); };
      reqEditor($('#g-reqs'), a, paint); paint(); $('#g-role').oninput = paint;
      $('#g-back').onclick = () => { session.set(`group-${id}`, null); draw(); };
      $('#g-plan').onclick = (e) => busy(e.currentTarget, 'Writing questions and a case', async () => { g = await api(`/api/groups/${id}/plan`, { jd: a.jd, role: a.role, requirements: a.requirements }); draw(); scrollTo(0, 0); });
    };
    if (kept) edit(kept); else jdForm(work, { onReady: edit });
  }

  function approve(work) {
    const name = Object.fromEntries(g.requirements.map((r) => [r.id, r]));
    const TYPE = { experience: 'Experience', knowledge: 'Role knowledge', scenario: 'Scenario' };
    const c = g.plan.caseStudy;
    render(work, html`<form class="stack" id="ok"><section class="panel stack"><h2>${g.role}: questions</h2><p class="muted">Every student gets these questions. Follow-ups depend on their answers. You can edit the wording.</p>
      ${g.plan.questions.map((q) => html`<div><label for="q-${q.requirement_id}">${name[q.requirement_id].name}</label><span class="hint">${name[q.requirement_id].essential ? 'Essential' : 'Optional'} · ${TYPE[q.type]}${c?.requirement_ids.includes(q.requirement_id) ? ' · normally tested by the case instead' : ''}</span><textarea id="q-${q.requirement_id}" data-q="${q.requirement_id}" rows="2" maxlength="400">${q.question}</textarea></div>`)}</section>
      ${c ? html`<section class="panel stack"><h2>Case: ${c.title}</h2><p>${c.briefing}</p><p><strong>Decision:</strong> ${c.decision}</p><ol class="steps"><li><span>${c.first_question}</span></li><li><span>${c.second_question}</span></li></ol><p class="note small"><strong>Check of the numbers:</strong> ${c.check}</p></section>` : ''}
      <section class="panel stack"><h2>Open to students</h2><div class="fields"><div><label for="due">Deadline</label><input type="date" id="due" min="${today()}" required></div><div><label for="tries">Attempts each</label><input type="number" id="tries" min="1" max="5" value="1" required></div></div><p class="small muted">After approval the plan cannot change, so every student gets the same interview.</p>
      <div class="row actions"><button class="primary">Approve and open</button><button type="button" class="quiet" id="redo">Write a different plan</button></div></section></form>`);
    $('#ok').onsubmit = (e) => { e.preventDefault(); busy($('#ok .primary'), 'Opening', async () => { g = await api(`/api/groups/${id}/approve`, { deadline: $('#due').value, attempts: $('#tries').value, questions: Object.fromEntries($$('[data-q]').map((t) => [t.dataset.q, t.value])) }); draw(); watch(); scrollTo(0, 0); }); };
    $('#redo').onclick = (e) => busy(e.currentTarget, 'Writing a different plan', async () => { g = await api(`/api/groups/${id}/plan`, { jd: g.jd, role: g.role, requirements: g.requirements }); draw(); });
  }

  function results() {
    const done = g.students.filter((s) => s.items);
    const cell = (s, r) => s.items?.find((i) => i.id === r.id);
    const count = (r, z) => done.filter((s) => cell(s, r)?.zone === z).length;
    const ranked = [...g.requirements].sort((a, b) => count(b, 'red') - count(a, 'red') || count(b, 'grey') - count(a, 'grey'));
    render(main, html`<div class="head"><a class="back" href="#/college">All groups</a><h1>${g.name}</h1><p>${g.role} · ${done.length} of ${plural(g.students.length, 'student')} finished · ${g.overdue ? 'closed' : 'due'} ${day(g.deadline)}</p></div>
      <section class="struggle stack"><div><h2>Where the group struggles</h2>${done.length ? html`<p class="muted small">Hardest requirement first. Each bar shares out the ${plural(done.length, 'finished student')}.</p>` : ''}</div>${done.length ? html`<table class="shares"><thead class="sr"><tr><th scope="col">Requirement</th><th scope="col">Students in each zone</th></tr></thead><tbody>${ranked.map((r) => html`<tr><th scope="row">${r.name}</th><td><div class="share">${Object.keys(ZONES).map((z) => { const n = count(r, z); return n ? html`<span class="b ${z}" style="flex-grow:${n}" title="${ZONES[z].name}: ${n}"><span aria-hidden="true">${ZONES[z].mark}</span> ${n}<span class="sr"> ${ZONES[z].name}</span></span>` : ''; })}</div></td></tr>`)}</tbody></table><ul class="keys small">${Object.keys(ZONES).map((z) => html`<li><span class="b ${z}" aria-hidden="true">${ZONES[z].mark}</span>${ZONES[z].name}</li>`)}</ul>` : html`<p class="muted">Results appear here when the first student finishes.</p>`}</section>
      <section class="stack students"><h2>Each student</h2>${g.students.length ? html`<div class="scroll" tabindex="0" role="region" aria-label="Results for each student"><table class="matrix"><thead><tr><th scope="col">Student</th><th scope="col">Status</th>${done.length ? g.requirements.map((r) => html`<th scope="col">${r.name}</th>`) : ''}</tr></thead><tbody>${g.students.map((s) => html`<tr><th scope="row">${s.status === 'done' ? html`<a href="#/report/${s.interviewId}/staff">${s.name}</a>` : s.name}</th><td>${STATUS[s.status]}<br><span class="small muted">${s.attemptsUsed} of ${plural(g.attempts, 'attempt')}</span></td>${done.length ? g.requirements.map((r) => { const c = cell(s, r); return html`<td>${c ? html`<span class="tag ${c.zone}" title="${ZONES[c.zone].name}"><span aria-hidden="true">${ZONES[c.zone].mark}</span><span class="sr">${ZONES[c.zone].name}</span>${c.score ? ` ${c.score}/5` : ''}</span>` : ''}</td>`; }) : ''}</tr>`)}</tbody></table></div>` : html`<p class="muted">Add students below to send invitations.</p>`}</section>
      <div class="narrow">${roster()}</div>`);
    bindRoster();
  }
  const watch = () => { clearTimeout(timer); if (!gone && g.approved) timer = setTimeout(async () => { try { const n = await api(`/api/groups/${id}`); if (!gone && JSON.stringify(n) !== JSON.stringify(g) && !main.contains(document.activeElement)) { g = n; draw(); } } catch { /* retried on the next pass */ } watch(); }, 5000); };
  draw(); watch();
  return () => { gone = true; clearTimeout(timer); };
}

export async function joinView(main, token) {
  const j = await api(`/api/join/${token}`);
  const left = j.attempts - j.used, open = j.approved && !j.overdue && left > 0;
  render(main, html`<div class="head"><h1>${j.approved ? `Interview: ${j.role}` : 'Your interview is not open yet'}</h1><p>${j.student}, this was assigned to ${j.group}.</p></div>
    <section class="narrow stack">${j.approved ? html`<dl class="facts"><div><dt>Who sees it</dt><dd>${j.staff} will see your transcript and report.</dd></div><div><dt>Length</dt><dd>A spoken interview of up to 30 minutes</dd></div><div><dt>${j.overdue ? 'Closed on' : 'Finish by'}</dt><dd>${day(j.deadline)}</dd></div><div><dt>Attempts left</dt><dd>${left} of ${j.attempts}</dd></div></dl>` : html`<p>Your college is still preparing it. Use the same link later.</p>`}
    <div class="row actions">${open ? html`<button class="primary big" id="go">Continue to the interview</button>` : ''}${j.last ? html`<a class="btn" href="#/report/${j.last}">See your last report</a>` : ''}</div></section>`);
  $('#go')?.addEventListener('click', (e) => busy(e.currentTarget, 'Opening', async () => { location.hash = `#/room/${(await api(`/api/join/${token}`, {})).id}`; }));
}
