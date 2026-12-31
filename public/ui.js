// Small helpers shared by every screen.
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const put = (v) => (v == null || v === false ? '' : v instanceof Safe ? v.s : Array.isArray(v) ? v.map(put).join('') : String(v).replace(/[&<>"']/g, (c) => ESC[c]));
/** Template tag that escapes every value, so transcript and JD text can never become markup. */
export const html = (parts, ...values) => new Safe(parts.reduce((out, p, i) => out + p + (i < values.length ? put(values[i]) : ''), ''));

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const render = (el, markup) => { el.innerHTML = put(markup); return el; };
export const say = (text) => { $('#live-region').textContent = text; };

export async function api(path, body) {
  let res;
  try { res = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); }
  catch { throw new Error('Could not reach the server. Check that it is still running, then try again.'); }
  const json = await res.json().catch(() => null);
  if (!json) throw new Error('The interview server is not answering. It may be restarting, or this link may have only the pages and no server. Wait a minute, then try again.');
  if (!res.ok) throw Object.assign(new Error(json.error || 'Something went wrong. Try again.'), { status: res.status });
  return json;
}

/** Runs an action from a button: disables it, shows progress, and puts any error beside it. */
export async function busy(button, label, run) {
  const old = button.innerHTML;
  const holder = button.closest('form, .actions, section') || button.parentElement;
  $('.error', holder)?.remove();
  button.disabled = true; button.setAttribute('aria-busy', 'true'); button.textContent = label;
  try { return await run(); }
  catch (e) {
    const p = document.createElement('p');
    p.className = 'error'; p.setAttribute('role', 'alert'); p.textContent = e.message;
    (button.closest('.actions') || button).after(p);
    p.scrollIntoView({ block: 'nearest' });
  } finally { button.removeAttribute('aria-busy'); if (button.isConnected) { button.disabled = false; button.innerHTML = old; } }
}

const store = (area) => ({
  get(k, fallback) { try { return JSON.parse(area().getItem(k)) ?? fallback; } catch { return fallback; } },
  set(k, v) { try { area().setItem(k, JSON.stringify(v)); } catch { /* private mode: the page still works for this visit */ } },
});
export const session = store(() => sessionStorage);
export const local = store(() => localStorage);

export const mmss = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export const day = (v) => new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

export const ZONES = {
  red: { name: 'Red zone', mark: '▼', hint: 'Where you went wrong' },
  grey: { name: 'Grey zone', mark: '◆', hint: 'Partial, vague or inconsistent evidence' },
  green: { name: 'Green zone', mark: '▲', hint: 'Strong and well supported' },
  none: { name: 'Not assessed', mark: '–', hint: 'Never counts against you' },
};
export const zoneTag = (z, score) => html`<span class="tag ${z}"><span aria-hidden="true">${ZONES[z].mark}</span> ${ZONES[z].name}${score ? html` · ${score}/5` : ''}</span>`;

const TOTAL = 30;
/** The 30-minute strip. The same drawing plans, tracks and reviews an interview. */
export function strip(blocks, { marks = [], now = null, label }) {
  const pc = (min) => `${(Math.min(TOTAL, Math.max(0, min)) / TOTAL) * 100}%`;
  return html`<div class="strip" role="img" aria-label="${label}">
    <div class="strip-track">${blocks.filter((b) => b.min > 0.01).map((b) => html`<span class="b ${b.kind}" style="left:${pc(b.at)};width:${pc(b.min)}" title="${b.title || ''}">${b.text || ''}</span>`)}
    ${now != null ? html`<i class="now" style="left:${pc(now)}"></i>` : ''}</div>
    ${marks.map((m) => html`<i class="mark ${m.kind}" style="left:${pc(m.at)}" title="${m.title}"></i>`)}
    <div class="strip-scale" aria-hidden="true"><span>0</span><span>10</span><span>20</span><span>30 min</span></div>
  </div>`;
}
/** Lays blocks end to end. */
export const lay = (list) => { let at = 0; return list.map((b) => { const x = { ...b, at }; at += b.min; return x; }); };

/** The blocks of a finished interview, each coloured by the zone of its requirement. */
export function played(iv) {
  const item = Object.fromEntries((iv.report?.items || []).map((i) => [i.id, i]));
  return (iv.segments || []).map((s) => ({ at: s.start / 60000, min: (s.end - s.start) / 60000, kind: s.id ? item[s.id]?.zone || 'none' : 'spent', title: `${mmss(s.start)} ${s.id ? item[s.id]?.name || '' : s.section}` }));
}

/** Grey shapes in the layout of a page, shown while its data loads. */
export const skeleton = () => html`<div class="skeleton" role="status"><span class="sr">Loading</span><i class="k-title"></i><i class="k-line"></i><i class="k-strip"></i><i class="k-block"></i><i class="k-block"></i></div>`;
