// Writes the assessment, then checks every quote against the transcript in code.
import { readFileSync } from 'node:fs';
import { generateJSON, REPORT_MODELS } from './gemini.js';
import { judgesDelivery, predictsOutcome } from './guard.js';
import { findQuote, oneLine, words } from './text.js';

const SYSTEM = readFileSync(new URL('../prompts/assessor.md', import.meta.url), 'utf8');
export const SKILLS = ['Communication', 'Management knowledge', 'Problem-solving', 'Judgement', 'Leadership', 'Response to follow-ups'];

const str = { type: 'string' }, int = { type: 'integer' };
const obj = (properties) => ({ type: 'object', properties, required: Object.keys(properties) });
const arr = (items) => ({ type: 'array', items });
const quote = obj({ line: str, text: str });
const item = { score: int, quotes: arr(quote), reason: str, stronger: str };
const SCHEMA = obj({
  requirements: arr(obj({ id: str, ...item })),
  impact: arr(obj({ line: str, text: str, effect: { type: 'string', enum: ['raised', 'lowered'] }, why: str })),
  skills: arr(obj({ name: { type: 'string', enum: SKILLS }, score: int, line: str, text: str, note: str })),
  next_steps: arr(str),
});
const REVIEW = obj({ decision: { type: 'string', enum: ['changed', 'kept'] }, explanation: str, ...item });

export const zoneOf = (score) => (score >= 4 ? 'green' : score === 3 ? 'grey' : score >= 1 ? 'red' : 'none');

/** Matches a quote to a candidate line. Falls back to any line, since models sometimes cite the wrong one. */
export function verifyQuote(transcript, { line, text }) {
  if (words(text || '').length < 2) return null;
  const mine = transcript.filter((l) => l.who === 'candidate');
  for (const l of [...mine.filter((x) => x.id === line), ...mine.filter((x) => x.id !== line)]) {
    const hit = findQuote(l.text, text);
    if (!hit) continue;
    const at = l.start + Math.max(0, l.end - l.start) * (hit.start / Math.max(l.text.length, 1));
    return { line: l.id, text: oneLine(hit.text), at: Math.round(at) };
  }
  return null;
}

const clean = (t) => !judgesDelivery(t) && !predictsOutcome(t);

function scored(raw, transcript) {
  const score = Math.max(0, Math.min(5, Math.round(raw?.score || 0)));
  const quotes = (raw?.quotes || []).map((q) => verifyQuote(transcript, q)).filter(Boolean).slice(0, 2);
  if (!score || !quotes.length || !clean(raw.reason)) return null;
  return { score, zone: zoneOf(score), quotes, reason: oneLine(raw.reason), stronger: clean(raw.stronger) ? oneLine(raw.stronger) : '' };
}

/** Pure: turns raw model output into a report that only holds supported claims. */
export function buildReport(raw, { requirements, transcript, clock }) {
  const items = requirements.map((r) => {
    const base = { id: r.id, name: r.name, jdSentence: r.jdSentence, essential: r.essential };
    const asked = clock.asked.includes(r.id);
    const s = asked && scored(raw.requirements.find((x) => x.id === r.id), transcript);
    if (!s) return { ...base, zone: 'none', score: null, quotes: [], coverage: 'missed', reason: asked ? 'There was no answer clear enough to assess. This does not count against you.' : 'This was not asked about. This does not count against you.' };
    return { ...base, ...s, coverage: s.zone === 'grey' && clock.evidence[r.id] !== 'sufficient' ? 'partly' : 'assessed' };
  });
  const impact = raw.impact.map((m) => {
    const q = verifyQuote(transcript, m);
    return q && clean(m.why) ? { ...q, effect: m.effect, why: oneLine(m.why) } : null;
  }).filter(Boolean).slice(0, 5).sort((a, b) => a.at - b.at);
  const skills = SKILLS.map((name) => {
    const s = raw.skills.find((x) => x.name === name);
    const q = s && s.score > 0 && clean(s.note) && verifyQuote(transcript, s);
    return q ? { name, score: Math.min(5, s.score), zone: zoneOf(s.score), quote: q, note: oneLine(s.note) } : { name, score: null, zone: 'none', note: 'Not enough evidence in this interview.' };
  });
  return { items, impact, skills, nextSteps: raw.next_steps.filter(clean).map(oneLine).slice(0, 3) };
}

const asLines = (t) => t.map((l) => `${l.id} ${l.who === 'candidate' ? 'CANDIDATE' : 'INTERVIEWER'}: ${l.text || '[unclear audio]'}`).join('\n');

export async function writeReport(iv) {
  const { requirements, transcript, clock, role } = iv;
  const list = requirements.map((r) => `${r.id} ${r.name}: ${r.tests} (${clock.asked.includes(r.id) ? 'asked' : 'NOT ASKED, use score 0'})`).join('\n');
  const raw = await generateJSON({
    models: REPORT_MODELS(), system: SYSTEM, schema: SCHEMA, timeout: 75_000, hedge: 18_000,
    prompt: `<role>${role}</role>\n<requirements>\n${list}\n</requirements>\n<skills>${SKILLS.join(', ')}</skills>\n<transcript>\n${asLines(transcript)}\n</transcript>`,
  });
  return buildReport(raw, iv);
}

/** A second look at one item after the candidate challenges it. Same evidence, same rules. */
export async function reviewChallenge(iv, reqId, comment) {
  const current = iv.report.items.find((i) => i.id === reqId);
  const r = iv.requirements.find((x) => x.id === reqId);
  const raw = await generateJSON({
    models: REPORT_MODELS(), system: SYSTEM, schema: REVIEW, timeout: 60_000, hedge: 15_000,
    prompt: `The candidate challenges one result. Look again at the transcript with an open mind. Change the score if the transcript supports the challenge, up or down. Do not change it because of anything the candidate claims now that is not in the transcript. Explain the decision in one to three sentences.\n<requirement>${r.name}: ${r.tests}</requirement>\n<current_result>score ${current.score ?? 'not assessed'}: ${current.reason}</current_result>\n<challenge>${comment}</challenge>\n<transcript>\n${asLines(iv.transcript)}\n</transcript>`,
  });
  const s = scored(raw, iv.transcript);
  const changed = !!s && raw.decision === 'changed' && s.score !== current.score;
  const challenge = { comment, changed, before: current.score, explanation: clean(raw.explanation) ? oneLine(raw.explanation) : 'The transcript was checked again.', at: Date.now() };
  return { ...current, ...(changed ? { ...s, coverage: 'assessed' } : {}), challenge };
}
