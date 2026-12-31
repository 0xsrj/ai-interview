import { html, render, $, $$, api, busy, mmss, day, strip, played, zoneTag, ZONES } from './ui.js';

const LOADING = (title, text) => html`<div class="load"><div class="bars" aria-hidden="true"><i></i><i></i><i></i><i></i></div><h1>${title}</h1><p class="muted" role="status">${text}</p></div>`;

export async function reportView(main, id, staff) {
  let timer, gone = false;
  const load = async () => {
    const iv = await api(`/api/interviews/${id}`);
    if (gone) return;
    if (iv.status === 'done') return show(main, iv, staff);
    if (iv.status === 'report_failed') {
      render(main, html`<div class="empty"><h1>The report could not be written</h1><p>${iv.error} Your transcript is saved.</p><div class="actions"><button class="primary" id="again">Write the report again</button></div></div>`);
      $('#again').onclick = (e) => busy(e.currentTarget, 'Starting', async () => { await api(`/api/interviews/${id}/report`, {}); load(); });
      return;
    }
    if (iv.status === 'empty') return render(main, html`<div class="empty"><h1>There is nothing to assess</h1><p>The interview ended before you gave an answer.</p><a class="btn primary" href="#/">Start a new interview</a></div>`);
    if (['ready', 'planning', 'plan_failed'].includes(iv.status)) { location.replace(`#/room/${id}`); return; }
    render(main, iv.status === 'live' ? LOADING('Closing the interview', 'If you left by accident, open the interview again within a minute.') : LOADING('Writing your report', 'Every quote is being checked against what you said. This takes up to a minute.'));
    timer = setTimeout(() => load().catch(() => { timer = setTimeout(load, 3000); }), 1500);
  };
  await load();
  return () => { gone = true; clearTimeout(timer); };
}

const quote = (q) => html`<blockquote>“${q.text}” <button class="time" data-line="${q.line}" aria-label="Go to ${mmss(q.at)} in the transcript">${mmss(q.at)}</button></blockquote>`;

const challenge = (i, staff) => (i.challenge ? html`<div class="note"><p><strong>${i.challenge.changed ? `Changed after review, from ${i.challenge.before ?? 'not assessed'} to ${i.score}.` : 'Reviewed, and not changed.'}</strong> ${i.challenge.explanation}</p><p class="small muted">The challenge: “${i.challenge.comment}”</p></div>`
  : staff ? '' : html`<details class="challenge"><summary>Challenge this result</summary><form class="stack"><div><label>What looks wrong?<span class="hint"> The transcript will be read again. New claims cannot be counted.</span><textarea rows="3" required maxlength="1000"></textarea></label></div><div class="actions"><button>Ask for a review</button></div></form></details>`);

function itemCard(i, staff) {
  const bare = !i.quotes.length && !i.stronger;
  return html`<article class="item result ${i.zone} ${bare ? 'bare' : ''}" data-item="${i.id}" tabindex="-1"><header class="row between"><h3>${i.name}</h3>${bare && i.zone === 'none' ? '' : zoneTag(i.zone, i.score)}</header>
    <div class="result-body"><div class="said">${i.quotes.map(quote)}<p>${i.reason}</p></div>${i.stronger ? html`<div class="stronger"><h4>A stronger answer</h4><p>${i.stronger}</p></div>` : ''}</div>
    <p class="small muted">From the job description: “${i.jdSentence}”</p>${challenge(i, staff)}</article>`;
}

function show(main, iv, staff) {
  const { items, impact, skills, nextSteps } = iv.report;
  const byZone = (z) => items.filter((i) => i.zone === z);
  const COVER = { assessed: 'Assessed', partly: 'Partly assessed', missed: 'Not assessed' };
  render(main, html`<div class="head"><h1>${staff ? `${iv.name}: ${iv.role}` : `Your report: ${iv.role}`}</h1><p>${day(iv.startedAt)} · ${mmss(iv.duration)} minutes${iv.mode === 'assigned' ? ` · ${iv.groupName}` : ''}</p></div>
    <section class="overview">${strip(played(iv), { marks: impact.map((m) => ({ at: m.at / 60000, kind: m.effect, title: `${mmss(m.at)} ${m.text}` })), label: 'Timeline of the interview, coloured by zone. The details are listed below.' })}
      <div class="counts">${Object.keys(ZONES).filter((z) => byZone(z).length).map((z) => html`<a class="count ${z}" href="#" data-jump="${z}"><b>${byZone(z).length}</b><span><strong><span aria-hidden="true">${ZONES[z].mark}</span> ${ZONES[z].name}</strong><small>${ZONES[z].hint}</small></span></a>`)}</div>
      <p class="small muted">Each block is a question, coloured by the zone of its requirement. Triangles mark the statements that raised <span aria-hidden="true">▲</span> or lowered <span aria-hidden="true">▼</span> the assessment most. There is no overall mark.</p></section>
    <div class="two"><section class="next stack"><h2>Before your next interview</h2><ol class="steps">${nextSteps.map((s) => html`<li><span>${s}</span></li>`)}</ol></section>
      <section class="stack"><h2>Coverage</h2><ul class="cover">${items.map((i) => html`<li><button class="link" data-open="${i.id}">${i.name}</button><span class="small muted">${COVER[i.coverage]}</span></li>`)}</ul></section></div>
    ${Object.entries(ZONES).map(([z, info]) => (byZone(z).length ? html`<section class="zone" id="zone-${z}"><header><h2>${info.name}</h2><p class="muted">${info.hint}</p></header>${byZone(z).map((i) => itemCard(i, staff))}</section>` : ''))}
    <div class="two even zone"><section class="stack"><h2>Impact moments</h2>${impact.length ? html`<ul class="moments">${impact.map((m) => html`<li><span class="tag ${m.effect === 'raised' ? 'green' : 'red'}">${m.effect === 'raised' ? '▲ Raised' : '▼ Lowered'} the assessment</span>${quote(m)}<p>${m.why}</p></li>`)}</ul>` : html`<p>No single statement changed the assessment much.</p>`}</section>
      <section class="stack"><h2>Skills across the interview</h2><ul class="skills">${skills.map((s) => html`<li><div class="row between"><strong>${s.name}</strong>${zoneTag(s.zone, s.score)}</div><p>${s.note}</p>${s.quote ? html`<p class="small muted">“${s.quote.text}” <button class="time" data-line="${s.quote.line}" aria-label="Go to ${mmss(s.quote.at)} in the transcript">${mmss(s.quote.at)}</button></p>` : ''}</li>`)}</ul></section></div>
    <section class="zone"><details class="panel" id="transcript"><summary>Full transcript</summary><ol class="transcript">${iv.transcript.map((l) => html`<li class="${l.who}" id="line-${l.id}" tabindex="-1"><span class="small muted">${mmss(l.start)}</span><span><strong>${l.who === 'candidate' ? iv.name : 'Interviewer'}</strong><br>${l.text || 'The audio was unclear.'}</span></li>`)}</ol></details></section>
    <div class="row actions zone">${staff ? html`<a class="btn" href="#/college/${iv.groupId}">Back to ${iv.groupName}</a>` : iv.mode === 'practice' ? html`<a class="btn primary" href="#/review?again=${iv.id}">Practise this role again</a>` : ''}<button id="print">Print or save as PDF</button></div>`);

  const reveal = (id) => { const card = $(`[data-item="${id}"]`, main); card.focus({ preventScroll: true }); card.scrollIntoView({ block: 'center' }); };
  $$('[data-open]', main).forEach((b) => { b.onclick = () => reveal(b.dataset.open); });
  $('#print').onclick = () => { $('#transcript').open = true; print(); };
  $$('[data-jump]', main).forEach((a) => { a.onclick = (e) => { e.preventDefault(); $(`#zone-${a.dataset.jump}`).scrollIntoView(); }; });
  $$('[data-line]', main).forEach((b) => { b.onclick = () => { $('#transcript').open = true; $$('.hit', main).forEach((x) => x.classList.remove('hit')); const l = $(`#line-${b.dataset.line}`); l.classList.add('hit'); l.focus(); l.scrollIntoView({ block: 'center' }); }; });
  $$('.challenge form', main).forEach((f) => { f.onsubmit = (e) => { e.preventDefault(); const item = f.closest('[data-item]').dataset.item; busy($('button', f), 'Reading the transcript again', async () => { const u = await api(`/api/interviews/${iv.id}/challenge`, { item, comment: $('textarea', f).value }); items[items.findIndex((i) => i.id === item)] = u; show(main, iv, staff); $(`[data-item="${item}"]`, main).focus(); $(`[data-item="${item}"]`, main).scrollIntoView({ block: 'center' }); }); }; });
}
