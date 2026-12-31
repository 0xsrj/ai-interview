// Job description form and requirement editor, shared by students and colleges.
import { html, render, $, $$, api, busy, strip, lay, say } from './ui.js';
import { SAMPLES } from './samples.js';

const MAX = 6;

/** Asks for a JD and calls onReady(analysis) once the system has understood it. */
export function jdForm(el, { button = 'Read this job description', onReady }) {
  render(el, html`<form class="stack" id="jd-form"><div><label for="jd">Job description</label><textarea id="jd" rows="11" placeholder="Paste the full text of the job advert"></textarea></div>
    <div class="row between"><div class="row actions"><button class="primary">${button}</button></div><div><input type="file" id="file" accept=".pdf,.txt,.md,application/pdf,text/plain" class="sr" tabindex="-1" aria-label="Upload a job description"><button type="button" class="quiet" id="upload">Upload a PDF or text file</button></div></div><div id="jd-more"></div></form>
    <section class="tight" style="margin-top:32px"><h2 style="font-size:18px">Or start with a sample</h2><div class="samples">${SAMPLES.map((s, i) => html`<button type="button" data-s="${i}">${s.label}<small>${s.field}</small></button>`)}</div></section>`);
  const box = $('#jd', el), more = $('#jd-more', el), main = $('#jd-form .primary', el);

  const read = (btn, extra = {}) => busy(btn, 'Reading the job description', async () => {
    if (!box.value.trim()) { box.focus(); throw new Error('Paste a job description, upload one, or choose a sample.'); }
    const a = await api('/api/analyse', { jd: box.value, ...extra });
    if (a.status === 'ok') return onReady(a);
    if (a.status === 'multiple_roles') {
      render(more, html`<div class="note tight"><p><strong>This advert covers several roles.</strong> Which one is the interview for?</p><div class="row actions">${a.roles.map((r) => html`<button type="button" data-role="${r}">${r}</button>`)}</div></div>`);
      $$('[data-role]', more).forEach((b) => { b.onclick = () => read(b, { role: b.dataset.role }); });
    } else if (a.status === 'too_short') {
      render(more, html`<div class="note stack"><p><strong>We need a little more to go on.</strong> ${a.reason}</p>
        <div><label for="d-role">Role and level</label><input id="d-role" placeholder="Assistant marketing manager, 2 years of experience"></div>
        <div><label for="d-resp">Main responsibilities</label><textarea id="d-resp" rows="3" placeholder="What the person is responsible for, and any targets"></textarea></div><div class="actions"><button type="button" id="d-go">Continue</button></div></div>`);
      $('#d-role', more).focus();
      $('#d-go', more).onclick = (e) => read(e.currentTarget, { details: `Role and level: ${$('#d-role', more).value}\nResponsibilities: ${$('#d-resp', more).value}` });
    } else render(more, html`<div class="note"><p><strong>This is not a management role, so we cannot build an interview for it.</strong> ${a.reason} Try a role that manages people, money, a market or a process.</p></div>`);
    say('More information is needed.');
  });
  $('#jd-form', el).onsubmit = (e) => { e.preventDefault(); render(more, ''); read(main); };
  $('#upload', el).onclick = () => $('#file', el).click();
  $('#file', el).onchange = (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    busy($('#upload', el), 'Reading the file', async () => {
      if (f.size > 10_000_000) throw new Error('This file is over 10 MB. Paste the text instead.');
      if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') {
        const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = () => no(new Error('This file could not be opened.')); r.readAsDataURL(f); });
        box.value = (await api('/api/pdf', { data })).text;
      } else if (/\.(txt|md)$/i.test(f.name)) box.value = await f.text();
      else throw new Error('Use a PDF or text file, or paste the text.');
      box.focus();
    });
  };
  $$('[data-s]', el).forEach((b) => { b.onclick = () => { box.value = SAMPLES[b.dataset.s].jd; render(more, ''); box.focus(); box.scrollTop = 0; box.scrollIntoView({ block: 'center' }); }; });
}

/** The time plan for a list of requirements, drawn with the same rule the server uses. */
export function planStrip(reqs) {
  const e = reqs.filter((r) => r.essential).length, free = 30 - 3 - 3 * e - 2;
  return html`${strip(lay([{ min: 3, kind: 'intro' }, ...Array.from({ length: e }, (_, i) => ({ min: 3, kind: 'reserved', text: i + 1 })), { min: free, kind: 'free' }, { min: 2, kind: 'closing' }]), { label: `3 minutes of introduction, ${e * 3} minutes reserved for essential requirements, ${free} minutes free, 2 minutes to close` })}
    <ul class="legend"><li><span class="b intro"></span>Introduction<b>3 min</b></li><li><span class="b reserved"></span>Reserved for essential requirements<b>${e * 3} min</b></li><li><span class="b free"></span>Free, for follow-ups and optional topics<b>${free} min</b></li><li><span class="b closing"></span>Closing<b>2 min</b></li></ul>`;
}

/** Lets the user rename, reorder, move or remove requirements. Edits the draft in place. */
export function reqEditor(el, draft, onChange) {
  const draw = (focus) => {
    const group = (essential) => draft.requirements.map((r, i) => ({ r, i })).filter((x) => x.r.essential === essential);
    const row = ({ r, i }, n, all) => html`<li class="req"><input value="${r.name}" data-name="${i}" maxlength="80" aria-label="Requirement name"><p class="src">“${r.jdSentence}”${r.why?.length ? html` <span class="why">${r.why.join(', ')}</span>` : ''}</p>
      <div class="tools"><button class="quiet icon" data-up="${i}" ${n === 0 ? 'disabled' : ''} aria-label="Move ${r.name} up">↑</button><button class="quiet icon" data-down="${i}" ${n === all.length - 1 ? 'disabled' : ''} aria-label="Move ${r.name} down">↓</button><button class="quiet" data-flip="${i}">${r.essential ? 'Make optional' : 'Make essential'}</button><button class="quiet" data-cut="${i}" aria-label="Remove ${r.name}">Remove</button></div></li>`;
    const ess = group(true), opt = group(false);
    render(el, html`<section class="panel"><h2>Essential <span class="muted" style="font-weight:450">${ess.length} of up to ${MAX}</span></h2><p class="muted small">Each one is guaranteed a question.</p><ul>${ess.map(row)}</ul></section>
      <section class="panel" style="margin-top:20px"><h2>Optional</h2><p class="muted small">Asked only if free time remains.</p>${opt.length ? html`<ul>${opt.map(row)}</ul>` : html`<p style="margin-top:12px">Nothing here.</p>`}</section><p class="error" role="alert" hidden></p>`);
    const complain = (t) => { const p = $('.error', el); p.hidden = false; p.textContent = t; };
    const list = draft.requirements;
    const act = (key, fn) => $$(`[data-${key}]`, el).forEach((b) => { b.onclick = () => fn(Number(b.dataset[key])); });
    const swap = (i, step, key) => { let j = i + step; while (list[j] && list[j].essential !== list[i].essential) j += step; if (!list[j]) return; [list[i], list[j]] = [list[j], list[i]]; draw(`[data-${key}="${j}"]`); onChange(); };
    act('up', (i) => swap(i, -1, 'up')); act('down', (i) => swap(i, 1, 'down'));
    act('flip', (i) => {
      if (!list[i].essential && ess.length >= MAX) return complain(`Six essential requirements is the limit, so that each keeps its three minutes. Make another one optional first.`);
      if (list[i].essential && ess.length === 1) return complain('Keep at least one essential requirement.');
      list[i].essential = !list[i].essential; draw(`[data-flip="${i}"]`); onChange();
    });
    act('cut', (i) => { if (list[i].essential && ess.length === 1) return complain('Keep at least one essential requirement.'); list.splice(i, 1); draw('.req input'); onChange(); });
    $$('[data-name]', el).forEach((n) => { n.oninput = () => { list[n.dataset.name].name = n.value; onChange(); }; });
    if (focus) { const f = $(focus, el); (f?.disabled ? $('.req input', el) : f)?.focus(); }
  };
  draw();
}
