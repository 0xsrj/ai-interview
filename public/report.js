import { html, render, $, $$, api, busy, mmss, day, strip, zoneTag, ZONES, plural } from './ui.js';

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

function itemCard(i, staff) {
  return html`<article class="item" data-item="${i.id}"><div class="row between"><h3>${i.name}</h3>${zoneTag(i.zone, i.score)}</div>
    ${i.quotes.length ? html`<div>${i.quotes.map(quote)}</div>` : ''}<p>${i.reason}</p>${i.stronger ? html`<div class="stronger"><strong>A stronger answer</strong><p>${i.stronger}</p></div>` : ''}
    <p class="small muted">From the job description: “${i.jdSentence}”</p>
    ${i.challenge ? html`<div class="note"><p><strong>${i.challenge.changed ? `Changed after review, from ${i.challenge.before ?? 'not assessed'} to ${i.score}.` : 'Reviewed, and not changed.'}</strong> ${i.challenge.explanation}</p><p class="small muted">The challenge: “${i.challenge.comment}”</p></div>`
      : staff ? '' : html`<details class="challenge"><summary>Challenge this result</summary><form class="stack"><div><label>What looks wrong?<span class="hint"> The transcript will be read again. New claims cannot be counted.</span><textarea rows="3" required maxlength="1000"></textarea></label></div><div class="actions"><button>Ask for a review</button></div></form></details>`}</article>`;
}

function show(main, iv, staff) {
  const { items, impact, skills, nextSteps } = iv.report;
  const byZone = (z) => items.filter((i) => i.zone === z);
  const zoneFor = Object.fromEntries(items.map((i) => [i.id, i.zone]));
  const nameFor = Object.fromEntries(items.map((i) => [i.id, i.name]));
  const blocks = iv.segments.map((s) => ({ at: s.start / 60000, min: (s.end - s.start) / 60000, kind: s.id ? zoneFor[s.id] : 'spent', title: `${mmss(s.start)} ${s.id ? nameFor[s.id] : s.section}` }));
  const COVER = { assessed: 'Assessed', partly: 'Partly assessed', missed: 'Not assessed' };
  render(main, html`<div class="head"><h1>${staff ? `${iv.name}: ${iv.role}` : `Your report: ${iv.role}`}</h1><p>${day(iv.startedAt)} · ${mmss(iv.duration)} minutes${iv.mode === 'assigned' ? ` · ${iv.groupName}` : ''}</p></div>
    <section class="panel stack"><div class="row">${Object.keys(ZONES).filter((z) => byZone(z).length).map((z) => html`<a class="tag ${z}" href="#" data-jump="${z}"><span aria-hidden="true">${ZONES[z].mark}</span> ${ZONES[z].name}: ${byZone(z).length}</a>`)}</div>
      ${strip(blocks, { marks: impact.map((m) => ({ at: m.at / 60000, kind: m.effect, title: `${mmss(m.at)} ${m.text}` })), label: 'Timeline of the interview, coloured by zone. The details are listed below.' })}
      <p class="small muted">Each block is a question, coloured by the zone of its requirement. Triangles mark the statements that raised <span aria-hidden="true">▲</span> or lowered <span aria-hidden="true">▼</span> the assessment most. There is no overall mark.</p></section>
    <div class="two" style="margin-top:32px"><section class="stack"><h2>Before your next interview</h2><ol class="steps">${nextSteps.map((s) => html`<li><span>${s}</span></li>`)}</ol></section>
      <section class="stack"><h2>Coverage</h2><table><caption class="sr">Job requirements and whether they were assessed</caption><tbody>${items.map((i) => html`<tr><th scope="row">${i.name}</th><td>${COVER[i.coverage]}</td></tr>`)}</tbody></table></section></div>
    ${Object.entries(ZONES).map(([z, info]) => (byZone(z).length ? html`<section class="zone" id="zone-${z}"><header><h2>${info.name}</h2><p class="muted">${info.hint}</p></header>${byZone(z).map((i) => itemCard(i, staff))}</section>` : ''))}
    <div class="two zone"><section class="stack"><h2>Impact moments</h2>${impact.length ? html`<ul class="moments">${impact.map((m) => html`<li><span class="tag ${m.effect === 'raised' ? 'green' : 'red'}" style="justify-self:start">${m.effect === 'raised' ? '▲ Raised' : '▼ Lowered'} the assessment</span>${quote(m)}<p>${m.why}</p></li>`)}</ul>` : html`<p>No single statement changed the assessment much.</p>`}</section>
      <section class="stack"><h2>Skills across the interview</h2><ul class="skills">${skills.map((s) => html`<li><div class="row between"><strong>${s.name}</strong>${zoneTag(s.zone, s.score)}</div><p class="small">${s.note}</p>${s.quote ? html`<p class="small muted">“${s.quote.text}” <button class="time" data-line="${s.quote.line}" aria-label="Go to ${mmss(s.quote.at)} in the transcript">${mmss(s.quote.at)}</button></p>` : ''}</li>`)}</ul></section></div>
    <section class="zone"><details class="panel" id="transcript"><summary>Full transcript</summary><ol class="transcript">${iv.transcript.map((l) => html`<li class="${l.who}" id="line-${l.id}" tabindex="-1"><span class="small muted">${mmss(l.start)}</span><span><strong>${l.who === 'candidate' ? iv.name : 'Interviewer'}</strong><br>${l.text || 'The audio was unclear.'}</span></li>`)}</ol></details></section>
    <div class="row actions zone">${staff ? html`<a class="btn" href="#/college/${iv.groupId}">Back to ${iv.groupName}</a>` : iv.mode === 'practice' ? html`<a class="btn primary" href="#/review?again=${iv.id}">Practise this role again</a>` : ''}<button id="print">Print or save as PDF</button></div>`);

  $('#print').onclick = () => { $('#transcript').open = true; print(); };
  $$('[data-jump]', main).forEach((a) => { a.onclick = (e) => { e.preventDefault(); $(`#zone-${a.dataset.jump}`).scrollIntoView(); }; });
  $$('[data-line]', main).forEach((b) => { b.onclick = () => { $('#transcript').open = true; $$('.hit', main).forEach((x) => x.classList.remove('hit')); const l = $(`#line-${b.dataset.line}`); l.classList.add('hit'); l.focus(); l.scrollIntoView({ block: 'center' }); }; });
  $$('.challenge form', main).forEach((f) => { f.onsubmit = (e) => { e.preventDefault(); const item = f.closest('[data-item]').dataset.item; busy($('button', f), 'Reading the transcript again', async () => { const u = await api(`/api/interviews/${iv.id}/challenge`, { item, comment: $('textarea', f).value }); items[items.findIndex((i) => i.id === item)] = u; show(main, iv, staff); const card = $(`[data-item="${item}"]`); card.tabIndex = -1; card.focus(); card.scrollIntoView({ block: 'center' }); }); }; });
}
