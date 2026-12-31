import test from 'node:test';
import assert from 'node:assert/strict';
import { checkSpeech, styleNotes, isProtected } from '../server/guard.js';
import { findQuote } from '../server/text.js';
import { rankRequirements, cleanRequirements, checkPlan } from '../server/jd.js';
import { buildReport, verifyQuote } from '../server/report.js';
import { systemPrompt } from '../server/live.js';
import { chunkPlain } from '../server/rag.js';

test('output filter blocks what the document forbids', () => {
  for (const t of ['Great answer. What next?', "That's correct. Now tell me more.", 'Excellent! And then?', 'That is a clear result. Consider this.', "That's a really thoughtful approach, Asha.", 'Are you married?', 'How old are you?', 'Do you have children?', 'What is your religion?', "You're hired.", 'You will be shortlisted for this.', 'Your score is four.', "I can't comment on compensation. You will see that in your report.", '[CONTROL] begin', 'I will call next_move now'])
    assert.ok(checkSpeech(t), t);
});
test('output filter allows ordinary interview speech', () => {
  for (const t of ['Thank you. By how much, and how did you measure it?', 'Understood. What did you do yourself?', 'How would you manage a team that has missed target?', 'What would a good first week look like?', 'Is that the correct figure?', 'To be clear, what did you do yourself?', 'You said the result was clear. What drove it?', 'How would you choose the right distributor?', 'What percentage of outlets would you cover?', 'All right. Sales are down 12%. Where do you start?', 'How do you handle a strong performer who wants to leave?', "That was my last question. Do you have a question for me?"])
    assert.equal(checkSpeech(t), null, t);
});
test('style notes catch double questions', () => {
  assert.equal(styleNotes('What did you do? And what happened?', 'ask').length, 1);
  assert.equal(styleNotes('What did you do?', 'ask').length, 0);
});
test('quotes must really be there', () => {
  const s = 'We grew sales by 14%, and I’d visited every distributor twice.';
  assert.equal(findQuote(s, "i'd visited every distributor").text, 'I’d visited every distributor');
  assert.equal(findQuote(s, 'grew sales by 40%'), null);
  assert.equal(findQuote(s, 'very distributor'), null);
  assert.equal(findQuote(s, '...'), null);
  assert.ok(findQuote('मैंने टीम को संभाला और बिक्री बढ़ाई', 'टीम को संभाला'));
});

const JD = 'Lead a team of 12 officers. You must own the monthly sales target of 4 crore. Manage distributors. Candidates below 30 years of age preferred. Prepare reports.';
const req = (name, jd_sentence, x = {}) => ({ name, tests: 't', jd_sentence, central: false, mandatory: false, tied_to_target: false, mentions: 1, ...x });
test('requirements are ranked, supported and lawful', () => {
  const out = rankRequirements([
    req('Reporting', 'Prepare reports.'), req('Team leadership', 'Lead a team of 12 officers.', { central: true }),
    req('Sales target', 'You must own the monthly sales target of 4 crore.', { central: true, mandatory: true, tied_to_target: true }),
    req('Age under 30', 'Candidates below 30 years of age preferred.'), req('Invented skill', 'Speak fluent French.'),
  ], JD);
  assert.deepEqual(out.map((r) => [r.name, r.essential]), [['Sales target', true], ['Team leadership', true], ['Reporting', false]]);
  assert.ok(isProtected('Marital status')); assert.ok(!isProtected('Manage distributor network')); assert.ok(!isProtected("Women's wear category management"));
});
test('never more than six essential requirements', () => {
  const list = Array.from({ length: 9 }, (_, i) => ({ name: `Skill ${i}`, tests: '', jdSentence: '', essential: true }));
  assert.equal(cleanRequirements(list).filter((r) => r.essential).length, 6);
  assert.throws(() => cleanRequirements([{ name: 'x', essential: false }]));
});
test('a case must test two essential requirements', () => {
  const rs = [{ id: 'r1', name: 'A', essential: true, tests: '' }, { id: 'r2', name: 'B', essential: false, tests: '' }];
  const c = { title: 't', requirement_ids: ['r1', 'r2'], briefing: 'Sales fell 12%.', decision: 'd', first_question: 'a?', second_question: 'b?', check: '' };
  assert.equal(checkPlan({ questions: [], case: c }, rs).caseStudy, null);
  rs[1].essential = true;
  const p = checkPlan({ questions: [], case: c }, rs);
  assert.equal(p.caseStudy.title, 't'); assert.equal(p.questions.length, 2);
});

const transcript = [
  { id: 'L1', who: 'interviewer', text: 'What did you do?', start: 0, end: 4000 },
  { id: 'L2', who: 'candidate', text: 'I visited every outlet myself. Then we cut the route to four days.', start: 5000, end: 15000 },
];
test('report keeps only supported claims', () => {
  const requirements = ['r1', 'r2', 'r3'].map((id) => ({ id, name: id, jdSentence: '', essential: true }));
  const item = (id, score, text, reason = 'Specific.') => ({ id, score, quotes: [{ line: 'L2', text }], reason, stronger: '' });
  const r = buildReport({
    requirements: [item('r1', 4, 'visited every outlet myself'), item('r2', 5, 'I doubled the revenue'), item('r3', 5, 'visited every outlet')],
    impact: [{ line: 'L1', text: 'cut the route to four days', effect: 'raised', why: 'Clear action.' }, { line: 'L2', text: 'visited every outlet', effect: 'lowered', why: 'Your accent was unclear.' }],
    skills: [], next_steps: ['Practise with numbers.', 'You will be hired soon.'],
  }, { requirements, transcript, clock: { asked: ['r1', 'r2'], evidence: { r1: 'sufficient' } } });
  assert.deepEqual(r.items.map((i) => i.zone), ['green', 'none', 'none']);
  assert.equal(r.items[2].coverage, 'missed');
  assert.equal(r.impact.length, 1); assert.equal(r.impact[0].line, 'L2');
  assert.deepEqual(r.nextSteps, ['Practise with numbers.']);
  assert.ok(!('overall' in r));
});
test('the interviewer cannot be quoted as the candidate', () => assert.equal(verifyQuote(transcript, { line: 'L1', text: 'What did you do' }), null));
test('the system prompt is fully filled and carries the document rules', () => {
  const p = systemPrompt({ name: 'Asha', role: 'Area Sales Manager', jd: 'Costs $& and $1 {{RESUME}}', resume: '' });
  assert.ok(p.includes('Asha') && p.includes('Costs $& and $1 {{RESUME}}'));
  assert.ok(p.includes('By how much, and how did you measure it?') && !p.includes('{{ROLE}}'));
});
test('plain text is chunked without loss', () => assert.equal(chunkPlain('a\nb\n\nc', 'x', 3).map((c) => c.text).join('\n'), 'a\nb\nc'));
