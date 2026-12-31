// Turns a job description into ranked requirements, then into a question plan.
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { generateJSON, readPdf, REPORT_MODELS } from './gemini.js';
import { RULES } from './clock.js';
import { isProtected } from './guard.js';
import { findQuote, oneLine } from './text.js';

const prompt = (f) => readFileSync(new URL(`../prompts/${f}`, import.meta.url), 'utf8');
const str = { type: 'string' }, int = { type: 'integer' }, bool = { type: 'boolean' };
const obj = (properties) => ({ type: 'object', properties, required: Object.keys(properties) });
const arr = (items) => ({ type: 'array', items });

// ---------- PDF files ----------

const PDF_BYTES = 10_000_000, PDF_PAGES = 20, PDF_MS = 10_000;
export const JD_CHARS = 20_000;
const refuse = (status, message) => Object.assign(new Error(message), { status });
const BROKEN = 'This PDF is damaged and cannot be opened. Export it again, or paste the text instead.';

/** Checks an upload before anything tries to parse it. Returns the bytes. */
export function pdfBytes(base64) {
  const bytes = Buffer.from(String(base64 || ''), 'base64');
  if (!bytes.length) throw refuse(422, 'This file is empty. Choose another file, or paste the text instead.');
  if (bytes.length > PDF_BYTES) throw refuse(413, 'This file is over 10 MB. Paste the text instead.');
  // The PDF format allows a little other data before the header.
  if (bytes.subarray(0, 1024).includes('%PDF-')) return bytes;
  const word = bytes.subarray(0, 2).toString('latin1') === 'PK' || bytes.readUInt8(0) === 0xd0;
  throw refuse(422, word ? 'This looks like a Word document, not a PDF. Save it as a PDF, or paste the text instead.' : 'This file is not a PDF, even though its name may say so. Choose another file, or paste the text instead.');
}

// Runs apart from the server, because a hostile or huge file must not stall a live interview.
const EXTRACT = `
const { parentPort, workerData: d } = require('node:worker_threads');
import(d.lib).then(async ({ getDocumentProxy }) => {
  const pdf = await getDocumentProxy(d.bytes, { verbosity: 0, maxImageSize: 16777216 });
  const pages = [];
  for (let n = 1; n <= Math.min(pdf.numPages, d.max); n++) {
    const { items } = await (await pdf.getPage(n)).getTextContent();
    pages.push(items.map((x) => (x.str || '') + (x.hasEOL ? '\\n' : '')).join(''));
  }
  parentPort.postMessage({ pages, total: pdf.numPages });
}).catch((e) => parentPort.postMessage({ failed: e.name, message: e.message }));`;

/** The text stored in a PDF, one string per page, and the page count. A scan has no text. */
export function pdfText(bytes) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(EXTRACT, { eval: true, workerData: { bytes: new Uint8Array(bytes), lib: import.meta.resolve('unpdf'), max: PDF_PAGES }, resourceLimits: { maxOldGenerationSizeMb: 256 } });
    const end = (fn, value) => { clearTimeout(timer); worker.terminate(); fn(value); };
    const timer = setTimeout(() => end(reject, refuse(422, 'This PDF took too long to open. Paste the text instead.')), PDF_MS);
    worker.once('error', () => end(reject, refuse(422, BROKEN)));
    worker.once('message', (m) => {
      if (m.pages) return end(resolve, { pages: m.pages.map((t) => t.trim()), total: m.total });
      end(reject, refuse(422, m.failed === 'PasswordException' ? 'This PDF is locked with a password. Save a copy without the password, or paste the text instead.' : BROKEN));
    });
  });
}

/** False for a scan, or when the PDF's fonts hide which letters it uses. */
export function readable(pages) {
  const all = pages.join(''), solid = all.replace(/\s/g, '');
  const real = solid.match(/[\p{L}\p{M}\p{N}\p{P}\p{Sc}]/gu)?.length || 0;
  const filled = pages.filter((t) => t.length > 40).length;
  return real >= 80 && real / solid.length > 0.85 && filled >= pages.length / 2;
}

/** Reads a PDF here when it holds text, which takes milliseconds. Gemini reads only scans. */
export async function readJobPdf(base64, ocr = readPdf) {
  const bytes = pdfBytes(base64);
  const { pages, total } = await pdfText(bytes);
  let text = pages.filter(Boolean).join('\n\n');
  const scanned = !readable(pages);
  if (scanned) {
    const seen = await ocr(bytes.toString('base64'));
    if (seen.replace(/\s/g, '').length > text.replace(/\s/g, '').length || !text) text = seen;
  }
  if (!text) throw refuse(422, 'We could not find any text in this PDF. Try a clearer copy, or paste the text instead.');
  return { text: text.slice(0, JD_CHARS), scanned, shortened: text.length > JD_CHARS || total > pages.length };
}

// ---------- analysis ----------

const ANALYSIS = obj({
  status: { type: 'string', enum: ['ok', 'too_short', 'not_management', 'multiple_roles'] },
  status_reason: str, roles_found: arr(str),
  role: str, function: str, seniority: str, industry: str, ignored: arr(str),
  requirements: arr(obj({ name: str, tests: str, jd_sentence: str, central: bool, mandatory: bool, tied_to_target: bool, mentions: int })),
});

/** Ranks requirements and splits them into essential and optional. Pure, so it can be tested. */
export function rankRequirements(raw, jd) {
  const seen = new Set();
  const kept = [];
  for (const r of raw) {
    const name = oneLine(r.name);
    if (!name || seen.has(name.toLowerCase()) || isProtected(name)) continue;
    const hit = findQuote(jd, r.jd_sentence);
    if (!hit) continue; // no supporting sentence in the JD, so it is not a requirement of this role
    seen.add(name.toLowerCase());
    const early = 1 - hit.start / Math.max(jd.length, 1);
    kept.push({
      name, tests: oneLine(r.tests), jdSentence: oneLine(hit.text), central: !!r.central,
      score: (r.central ? 4 : 0) + (r.mandatory ? 4 : 0) + (r.tied_to_target ? 3 : 0) + Math.min(r.mentions || 1, 3) + 2 * early,
      why: [r.mandatory && 'mandatory', r.tied_to_target && 'tied to a target', r.mentions > 1 && 'repeated'].filter(Boolean),
    });
  }
  kept.sort((a, b) => b.score - a.score);
  let left = RULES.maxEssential;
  const anyCore = kept.some((r) => r.central || r.why.includes('mandatory'));
  return kept.slice(0, 11).map((r, i) => {
    const core = anyCore ? r.central || r.why.includes('mandatory') : i < 3;
    const essential = core && left > 0;
    if (essential) left--;
    return { id: `r${i + 1}`, name: r.name, tests: r.tests, jdSentence: r.jdSentence, why: r.why, essential };
  }).sort((a, b) => b.essential - a.essential);
}

// The same text gives the same answer at once, so a repeated sample or a second click costs nothing.
const analysed = new Map();
export function analyseOnce(jd, options = {}, run = analyseJD) {
  const key = JSON.stringify([jd, options.chosenRole || '', options.details || '']);
  if (!analysed.has(key)) {
    analysed.set(key, run(jd, options).catch((e) => { analysed.delete(key); throw e; }));
    if (analysed.size > 100) analysed.delete(analysed.keys().next().value);
  }
  return analysed.get(key);
}

export async function analyseJD(jd, { chosenRole = '', details = '' } = {}) {
  const words = jd.trim().split(/\s+/).length;
  if (words < 12 && !details) return { status: 'too_short', reason: 'This is too short to build an interview from.', roles: [] };
  const text = details ? `${jd}\n\n${details}` : jd;
  const a = await generateJSON({
    system: prompt('jd-analyst.md'), schema: ANALYSIS,
    prompt: `${chosenRole ? `<chosen_role>${chosenRole}</chosen_role>\n` : ''}<job_description>\n${text}\n</job_description>`,
  });
  if (a.status !== 'ok') return { status: a.status, reason: oneLine(a.status_reason), roles: a.roles_found.map(oneLine).slice(0, 8) };
  const requirements = rankRequirements(a.requirements, text);
  if (requirements.length < 2) return { status: 'too_short', reason: 'We could not find enough responsibilities to test.', roles: [] };
  return { status: 'ok', jd: text, role: oneLine(a.role), function: oneLine(a.function), seniority: oneLine(a.seniority), industry: oneLine(a.industry), ignored: a.ignored.map(oneLine), requirements };
}

/** Checks a list edited by the user before it is allowed to drive an interview. */
export function cleanRequirements(list) {
  let left = RULES.maxEssential;
  const out = (Array.isArray(list) ? list : []).slice(0, 11).map((r, i) => {
    const essential = !!r.essential && left > 0;
    if (essential) left--;
    return { id: `r${i + 1}`, name: oneLine(r.name).slice(0, 80), tests: oneLine(r.tests).slice(0, 300), jdSentence: oneLine(r.jdSentence).slice(0, 600), why: [], essential };
  }).filter((r) => r.name && !isProtected(r.name));
  if (!out.some((r) => r.essential)) throw Object.assign(new Error('Keep at least one essential requirement.'), { status: 400 });
  return out;
}

const PLAN = obj({
  questions: arr(obj({ requirement_id: str, type: { type: 'string', enum: ['experience', 'knowledge', 'scenario'] }, goal: str, question: str, harder: str })),
  case: { ...obj({ title: str, requirement_ids: arr(str), briefing: str, decision: str, first_question: str, second_question: str, check: str }), type: ['object', 'null'] },
});

export async function writePlan({ jd, role, requirements, resume = '' }) {
  const list = requirements.map((r) => `${r.id} [${r.essential ? 'ESSENTIAL' : 'optional'}] ${r.name}: ${r.tests}`).join('\n');
  const p = await generateJSON({
    models: REPORT_MODELS(), system: prompt('plan-writer.md'), schema: PLAN, hedge: 20_000,
    prompt: `<role>${role}</role>\n<requirements>\n${list}\n</requirements>\n<job_description>\n${jd}\n</job_description>\n<resume>\n${resume || 'None supplied'}\n</resume>`,
  });
  return checkPlan(p, requirements);
}

/** Guarantees one question per requirement and drops a case that breaks the rules. */
export function checkPlan(p, requirements) {
  const questions = requirements.map((r) => {
    const q = (p.questions || []).find((x) => x.requirement_id === r.id);
    return q ? { requirement_id: r.id, type: q.type, goal: oneLine(q.goal), question: oneLine(q.question), harder: oneLine(q.harder) }
      : { requirement_id: r.id, type: 'experience', goal: r.tests, question: `Tell me about a time you had to show ${r.name.toLowerCase()}. What did you do?`, harder: 'What would you do with half the time?' };
  });
  const essential = new Set(requirements.filter((r) => r.essential).map((r) => r.id));
  const c = p.case;
  const ids = [...new Set(c?.requirement_ids || [])];
  const ok = c && ids.length === 2 && ids.every((id) => essential.has(id)) && /\d/.test(c.briefing) && c.decision && c.first_question && c.second_question;
  return {
    questions,
    caseStudy: ok ? { title: oneLine(c.title), requirement_ids: ids, briefing: oneLine(c.briefing), decision: oneLine(c.decision), first_question: oneLine(c.first_question), second_question: oneLine(c.second_question), check: oneLine(c.check) } : null,
  };
}
