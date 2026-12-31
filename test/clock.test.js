import test from 'node:test';
import assert from 'node:assert/strict';
import { createState, opening, nextMove, freeMinutes, unasked, RULES } from '../server/clock.js';

const make = (ess, opt, withCase) => {
  const requirements = Array.from({ length: ess + opt }, (_, i) => ({ id: `r${i + 1}`, essential: i < ess }));
  const types = ['experience', 'knowledge', 'scenario'];
  return createState({ requirements, questions: requirements.map((r, i) => ({ requirement_id: r.id, type: types[i % 3] })), caseStudy: withCase && ess > 1 ? { requirement_ids: ['r1', 'r2'] } : null });
};
const FULL = { evidence: 'partial', more_to_learn: true, new_information: true, signal: 'strong_answer' };

function run(state, duration, review) {
  let { move, state: s } = opening(state), used = 0; const log = [];
  for (let i = 0; i < 60; i++) {
    used += duration(move.limit); log.push({ ...move, end: used });
    if (move.type === 'close') return { s, log, used };
    ({ move, state: s } = nextMove(s, used, review(), ['probe', 'harder'].includes(move.type)));
  }
  throw new Error('never closed');
}
const check = ({ s, log, used }) => {
  assert.equal(unasked(s).length, 0, 'an essential requirement was skipped');
  const questioning = log.filter((m) => !['invite_questions', 'close'].includes(m.type)).at(-1).end;
  assert.ok(questioning <= RULES.questioning + 1e-9, `questioning ended at ${questioning}`);
  assert.ok(used <= RULES.total + 1e-9, `closed at ${used}`);
};

test('longest possible answers: every essential asked, questioning ends by minute 28', () => {
  for (let e = 1; e <= 6; e++) for (let o = 0; o <= 5; o++) for (const c of [true, false]) check(run(make(e, o, c), (l) => l, () => FULL));
});

test('100,000 random interviews keep the promise', () => {
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  for (let i = 0; i < 100_000; i++) {
    const e = 1 + Math.floor(Math.random() * 6), o = Math.floor(Math.random() * (12 - e));
    check(run(make(e, o, Math.random() < 0.6), (l) => l * Math.random() ** 0.5, () => ({ evidence: pick(['none', 'partial', 'sufficient']), more_to_learn: Math.random() < 0.7, new_information: Math.random() < 0.6, signal: pick(['strong_answer', 'vague_claim']) })));
  }
});

test('a probe needs three free minutes', () => {
  const s = { ...make(2, 0), asked: ['r1'], current: 'r1' };
  assert.equal(nextMove(s, 28 - 3 - 3, FULL).move.type, 'harder');
  assert.equal(nextMove(s, 28 - 3 - 2.9, FULL).move.type, 'ask');
});

test('two probes in a row that add nothing stop the probing', () => {
  const dry = { evidence: 'partial', more_to_learn: true, new_information: false, signal: 'vague_claim' };
  let s = { ...make(2, 0), asked: ['r1'], current: 'r1' };
  let r = nextMove(s, 4, dry, true); assert.equal(r.move.type, 'probe');
  r = nextMove(r.state, 5, dry, true); assert.equal(r.move.type, 'ask');
});

test('a case needs a minute and a half beyond both reservations', () => {
  const s = make(2, 0, true);
  const over = { evidence: 'none', more_to_learn: false };
  assert.equal(nextMove(s, 28 - 6 - 1.5, over).move.type, 'case_start');
  assert.equal(nextMove(s, 28 - 6 - 1.4, over).move.type, 'ask');
  assert.equal(freeMinutes(s, 10), 12);
});

test('the introduction is never probed', () => assert.equal(nextMove(make(2, 0), 3, FULL).move.type, 'ask'));

test('finishes early when the evidence is sufficient', () => {
  const r = run(make(3, 0), () => 1.5, () => ({ evidence: 'sufficient', more_to_learn: true, new_information: true }));
  assert.ok(r.used < 10); check(r);
});
