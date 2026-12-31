// Job description form and requirement editor, shared by students and colleges.
import { html, render, $, $$, api, strip, lay, say } from './ui.js';
import { SAMPLES } from './samples.js';

const MAX = 6;
const STEPS = { pdf: 'Reading the PDF', file: 'Reading the file', analyse: 'Finding the requirements' };
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
// A file dropped beside the form would otherwise replace the whole page.
for (const type of ['dragover', 'drop']) addEventListener(type, (e) => { if (hasFiles(e) && $('.jd-start')) e.preventDefault(); });

async function readFile(f) {
  if (!f.size) throw new Error('This file is empty. Choose another file, or paste the text instead.');
  if (f.size > 10_000_000) throw new Error('This file is over 10 MB. Paste the text instead.');
  if (/\.(txt|md)$/i.test(f.name)) return { text: await f.text() };
  if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') throw new Error('Use a PDF or text file. You can save a Word document as a PDF, or paste its text.');
  const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = () => no(new Error('This file could not be opened. Try again, or paste the text instead.')); r.readAsDataURL(f); });
  return api('/api/pdf', { data });
}

/** Asks for a JD and calls onReady(analysis) once the system has understood it. A file or a sample needs no second click. */
export function jdForm(el, { button = 'Read this job description', onReady }) {
  render(el, html`<div class="jd-start"><form class="stack" id="jd-form">
      <div><input type="file" id="file" accept=".pdf,.txt,.md,application/pdf,text/plain" class="sr" tabindex="-1" aria-hidden="true">
        <button type="button" class="drop" id="upload"><svg class="drop-icon" viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M12 18v-6M9.5 14.5 12 12l2.5 2.5"/></svg><strong>Upload the job description PDF</strong><small>Drop it here or click to choose. PDF or text, up to 10 MB.</small><span class="file-chip" id="chip" hidden></span></button></div>
      <div id="jd-status" hidden></div>
      <p class="or"><span>or paste the text</span></p>
      <div class="jd-paste"><label for="jd">Job description</label><textarea id="jd" rows="8" placeholder="Paste the full text of the job advert"></textarea></div>
      <div class="row actions"><button class="primary" id="read">${button}</button></div></form>
    <section class="tight" style="margin-top:32px"><h2 style="font-size:18px">Or start with a sample</h2><div class="samples">${SAMPLES.map((s, i) => html`<button type="button" data-s="${i}">${s.label}<small>${s.field}</small></button>`)}</div></section></div>`);
  const box = $('#jd', el), status = $('#jd-status', el), main = $('#read', el), drop = $('#upload', el), chip = $('#chip', el), picker = $('#file', el);
  let run = 0; // only the newest run may change the page

  const show = (markup) => { status.hidden = !markup; render(status, markup || ''); if (markup) status.scrollIntoView({ block: 'nearest' }); };
  const settle = () => { main.disabled = false; drop.classList.remove('busy'); drop.removeAttribute('aria-busy'); };
  const cancel = () => { run++; settle(); show(); };
  const name = (text) => { chip.hidden = !text; chip.textContent = text || ''; };
  const progress = (steps, now) => {
    show(html`<ol class="steps-live">${steps.map((s, i) => html`<li class="${i < now ? 'done' : i === now ? 'now' : ''}" ${i === now ? html`aria-current="step"` : ''}>${STEPS[s]}</li>`)}</ol><button type="button" class="quiet" id="stop">Cancel</button>`);
    $('#stop', status).onclick = () => { cancel(); box.focus(); };
    say(STEPS[steps[now]]);
  };
  const fail = (message, label, again) => {
    show(html`<div class="note tight"><p class="error" role="alert" style="margin:0">${message}</p>${label ? html`<div class="row actions"><button type="button" id="again">${label}</button></div>` : ''}</div>`);
    if (label) $('#again', status).onclick = again;
  };

  /** Runs the steps for one job description. A newer run, an edit or leaving the page makes this one stop quietly. */
  async function start({ file, extra = {} } = {}) {
    const mine = ++run, live = () => mine === run && box.isConnected;
    const steps = file ? [/\.(txt|md)$/i.test(file.name) ? 'file' : 'pdf', 'analyse'] : ['analyse'];
    let shortened = false, reading = !!file;
    main.disabled = true; drop.classList.add('busy'); drop.setAttribute('aria-busy', 'true');
    try {
      if (file) {
        name(file.name); progress(steps, 0);
        const got = await readFile(file);
        if (!live()) return;
        if (!got.text.trim()) throw new Error('This file has no text in it. Choose another file, or paste the text instead.');
        shortened = got.shortened || got.text.length > 20_000;
        box.value = got.text.slice(0, 20_000); box.scrollTop = 0; reading = false;
      }
      if (!box.value.trim()) { box.focus(); return fail('Upload a job description, paste one, or choose a sample.'); }
      progress(steps, steps.length - 1);
      const a = await api('/api/analyse', { jd: box.value, ...extra });
      if (!live()) return;
      if (a.status === 'ok') { say('The job description is ready.'); show(); return await onReady(a); }
      ask(a, extra, shortened);
    } catch (e) {
      if (!live()) return;
      if (reading) { name(''); fail(e.message, 'Choose another file', () => picker.click()); } else fail(e.message, 'Try again', () => start({ extra }));
    } finally { if (mine === run) settle(); }
  }

  function ask(a, extra, shortened) {
    const cut = shortened ? html`<p class="small">Only the first part of this long file was read. If the job description comes later, paste that part below.</p>` : '';
    if (a.status === 'multiple_roles' && a.roles.length) {
      show(html`<div class="note tight"><p><strong>This advert covers several roles.</strong> Which one is the interview for?</p><div class="row actions">${a.roles.map((r) => html`<button type="button" data-role="${r}">${r}</button>`)}</div>${cut}</div>`);
      $$('[data-role]', status).forEach((b) => { b.onclick = () => start({ extra: { ...extra, role: b.dataset.role } }); });
      $('[data-role]', status).focus();
    } else if (a.status === 'not_management') {
      show(html`<div class="note tight"><p><strong>We could not find a management role here.</strong> ${a.reason}</p><p>Upload a different file, or edit the text below. The role should manage people, money, a market or a process.</p>${cut}</div>`);
    } else {
      show(html`<div class="note stack"><p><strong>We need a little more to go on.</strong> ${a.reason}</p>
        <div><label for="d-role">Role and level</label><input id="d-role" placeholder="Assistant marketing manager, 2 years of experience"></div>
        <div><label for="d-resp">Main responsibilities</label><textarea id="d-resp" rows="3" placeholder="What the person is responsible for, and any targets"></textarea></div><div class="actions"><button type="button" id="d-go">Continue</button></div>${cut}</div>`);
      const role = $('#d-role', status), resp = $('#d-resp', status);
      role.focus();
      $('#d-go', status).onclick = () => {
        const empty = [role, resp].find((x) => !x.value.trim());
        if (empty) return empty.focus();
        start({ extra: { ...extra, details: `Role and level: ${role.value}\nResponsibilities: ${resp.value}` } });
      };
    }
    say('More information is needed.');
  }

  $('#jd-form', el).onsubmit = (e) => { e.preventDefault(); const more = $('#d-go', status); if (more) more.click(); else if (!main.disabled) start(); };
  box.oninput = () => { name(''); if (main.disabled || !status.hidden) cancel(); };
  const take = (f) => { if (f) start({ file: f }); };
  drop.onclick = () => picker.click();
  picker.onchange = () => { const f = picker.files[0]; picker.value = ''; take(f); };
  const area = $('.jd-start', el);
  area.ondragover = (e) => { if (hasFiles(e)) { e.preventDefault(); drop.classList.add('over'); } };
  area.ondragleave = (e) => { if (!area.contains(e.relatedTarget)) drop.classList.remove('over'); };
  area.ondrop = (e) => { if (hasFiles(e)) { e.preventDefault(); drop.classList.remove('over'); take(e.dataTransfer.files[0]); } };
  $$('[data-s]', el).forEach((b) => { b.onclick = () => { name(''); box.value = SAMPLES[b.dataset.s].jd; box.scrollTop = 0; start(); }; });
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
    const row = ({ r, i }, n, all) => html`<li class="req"><textarea rows="1" data-name="${i}" maxlength="80" aria-label="Requirement name">${r.name}</textarea><p class="src">“${r.jdSentence}”${r.why?.length ? html` <span class="why">${r.why.join(', ')}</span>` : ''}</p>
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
    act('cut', (i) => { if (list[i].essential && ess.length === 1) return complain('Keep at least one essential requirement.'); list.splice(i, 1); draw('.req textarea'); onChange(); });
    $$('[data-name]', el).forEach((n) => {
      n.oninput = () => { if (/\n/.test(n.value)) n.value = n.value.replace(/\s*\n\s*/g, ' '); list[n.dataset.name].name = n.value; onChange(); };
      n.onkeydown = (e) => { if (e.key === 'Enter') e.preventDefault(); };
    });
    if (focus) { const f = $(focus, el); (f?.disabled ? $('.req textarea', el) : f)?.focus(); }
  };
  draw();
}
