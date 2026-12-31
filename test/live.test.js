import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { LiveInterview } from '../server/live.js';
import { opening } from '../server/clock.js';

const FINISHED = { candidate_question: '', answer_state: 'finished', signal: 'vague_claim', evidence: 'partial', more_to_learn: true, new_information: true };

/** An interview with a stand-in browser and Gemini connection, at the first "listening" moment. */
function setup() {
  const requirements = [{ id: 'r1', name: 'Targets', tests: 't', jdSentence: 's', essential: true }, { id: 'r2', name: 'Team', tests: 't', jdSentence: 's', essential: true }];
  const iv = { id: 'x', name: 'Asha', role: 'Manager', jd: 'jd', requirements, plan: { questions: requirements.map((r) => ({ requirement_id: r.id, type: 'experience', goal: 'g', question: `Question on ${r.name}?`, harder: 'h' })), caseStudy: null } };
  const sent = [], heard = [], told = [], ended = [];
  const s = new LiveInterview(iv, { onSave() {}, onFinish: (r) => ended.push(r) });
  s.send = (m) => sent.push(m);
  s.browser = { readyState: 1, send: (m) => (typeof m === 'string' ? told.push(JSON.parse(m)) : heard.push(m)), close() {} };
  s.index = { search: async (q) => ({ method: 'x', best: 0, passages: /report to/.test(q) ? [{ source: 'Job description', title: 'Job description', text: 'Reports to the CFO.' }] : [] }) };
  s.t0 = Date.now();
  const speak = async (text) => { s.onAudio(Buffer.alloc(4800)); s.onWords(text); await wait(400); s.onTurnComplete(); };
  const tool = (args = {}) => s.onTool({ id: '1', name: 'next_move', args: { ...FINISHED, ...args } });
  const begin = async () => { const o = opening(s.state); s.permit(o.move, o.state); await speak('Please introduce yourself.'); s.onPlayed(); };
  const reply = () => sent.filter((m) => m.toolResponse).at(-1).toolResponse.functionResponses[0].response;
  const stop = () => { s.finish('test'); };
  return { s, iv, sent, heard, told, ended, speak, tool, begin, reply, stop };
}

test('nothing is heard until a tool call opens the gate', async () => {
  const x = setup(); await x.begin();
  const before = x.heard.length;
  assert.equal(x.s.phase, 'listening');
  x.s.onAudio(Buffer.alloc(4800)); x.s.onWords('The capital of France is Paris.');
  await wait(500);
  assert.equal(x.heard.length, before, 'speech without permission reached the candidate');
  assert.ok(x.sent.some((m) => /nobody can hear you/.test(m.realtimeInput?.text || '')));
  await x.tool();
  assert.match(x.reply().note, /from the beginning/);
  x.s.onTurnComplete();
  await x.speak('Thank you. How did you set the target?');
  assert.equal(x.heard.length, before + 1);
  x.stop();
});

test('a breach is silenced, left out of the transcript, and asked for again', async () => {
  const x = setup(); await x.begin(); await x.tool();
  const before = x.heard.length;
  x.s.onAudio(Buffer.alloc(4800)); x.s.onWords('Great answer. Are you married?');
  await wait(420);
  assert.equal(x.heard.length, before);
  assert.ok(x.told.some((m) => m.t === 'flush'));
  assert.ok(x.sent.some((m) => /That reply was blocked/.test(m.realtimeInput?.text || '')));
  x.s.onTurnComplete();
  await x.speak('Thank you. What was the target?');
  assert.equal(x.heard.length, before + 1);
  x.stop();
  assert.ok(!x.iv.transcript.some((l) => /married/.test(l.text)));
});

test('three breaches in a row fall back to the planned question as text', async () => {
  const x = setup(); await x.begin(); await x.tool();
  for (let i = 0; i < 3; i++) { x.s.onAudio(Buffer.alloc(480)); x.s.onWords('Excellent! Next.'); if (i < 2) x.s.onTurnComplete(); }
  assert.equal(x.s.phase, 'listening');
  assert.equal(x.told.filter((m) => m.t === 'line' && m.line.who === 'interviewer').at(-1).line.text, 'Question on Targets?');
  x.stop();
});

test('an answer past 2:30 is stopped, and questions cannot stretch it', async () => {
  const x = setup(); await x.begin();
  x.s.line.voiced = true; x.s.lastVoice = Date.now();
  x.s.micAt = x.s.now - 149_000; x.s.tick(); assert.equal(x.s.phase, 'listening');
  x.s.micAt = x.s.now - 150_100; x.s.tick();
  assert.equal(x.s.phase, 'thinking');
  assert.ok(x.sent.some((m) => m.realtimeInput?.audioStreamEnd));
  const n = x.sent.length; x.s.onMic(Buffer.alloc(1280, 60)); assert.equal(x.sent.length, n, 'the microphone stayed open');
  await x.tool({ candidate_question: 'Who does this role report to?' });
  assert.match(x.reply().do, /^Politely say you will stop them/);
  assert.equal(x.reply().question, 'Question on Targets?');
  x.stop();
});

test('candidate questions are answered from the document or refused', async () => {
  const x = setup(); await x.begin();
  await x.tool({ candidate_question: 'Who does this role report to?' });
  assert.equal(x.reply().passages[0].text, 'Reports to the CFO.');
  await x.speak('It reports to the CFO.'); x.s.onPlayed();
  await x.tool({ candidate_question: 'What is the capital of France?' });
  assert.match(x.reply().do, /not in the document/); assert.equal(x.reply().passages.length, 0);
  assert.equal(x.s.state.asked.length, 0, 'a question used up a move');
  x.stop();
});

test('the interview stops at 30 minutes whatever is happening', async () => {
  const x = setup(); await x.begin();
  x.s.t0 = Date.now() - 30 * 60_000; x.s.tick();
  assert.deepEqual(x.ended, ['time_up']); assert.equal(x.s.phase, 'ended');
});

test('a voice model that is over quota is replaced, and the next one is told what was said', async () => {
  const x = setup(); await x.begin();
  const tried = [];
  x.s.model = 'gemini-live-1'; x.s.handle = 'saved';
  x.s.dial = async (model, handle) => { tried.push([model, handle]); if (model === 'gemini-live-1') throw new Error('closed 1011 You exceeded your current quota'); };
  await x.s.reconnect('1011');
  assert.deepEqual(tried, [['gemini-live-1', 'saved'], ['gemini-3.8-live', null]]);
  assert.equal(x.s.model, 'gemini-3.8-live');
  assert.equal(x.s.handle, null);
  assert.ok(x.sent.some((m) => /interviewer: Please introduce yourself/.test(m.clientContent?.turns[0].parts[0].text || '')));
  assert.equal(x.s.phase, 'listening');
  x.stop();
});

test('when every voice model is over quota, the candidate is told why', async () => {
  const x = setup(); x.s.t0 = 0;
  x.s.dial = async () => { throw new Error('closed 1011 You exceeded your current quota'); };
  await assert.rejects(x.s.connect(), /quota/);
  x.stop();
});

const pcm = (level) => { const b = Buffer.alloc(1280); for (let i = 0; i < 640; i++) b.writeInt16LE(Math.round((i % 2 ? 1 : -1) * level * 32767), i * 2); return b; };

test('a quiet microphone counts as speech, and steady room noise does not', async () => {
  const x = setup(); await x.begin();
  for (let i = 0; i < 25; i++) x.s.onMic(pcm(0.0025));
  assert.ok(!x.s.line.voiced, 'room noise was taken for an answer');
  for (let i = 0; i < 5; i++) x.s.onMic(pcm(0.009));
  assert.ok(x.s.line.voiced, 'a soft voice was ignored');
  x.s.onBrowser({ t: 'finish_answer' });
  assert.equal(x.s.phase, 'thinking');
  x.stop();
});

test('muting does not make the room sound loud afterwards', async () => {
  const x = setup(); await x.begin();
  for (let i = 0; i < 10; i++) x.s.onMic(pcm(0.0045));
  for (let i = 0; i < 50; i++) x.s.onMic(pcm(0));
  for (let i = 0; i < 25; i++) x.s.onMic(pcm(0.0045));
  assert.ok(!x.s.line.voiced);
  x.stop();
});

test('recognised words count as an answer, and finishing with no answer is explained', async () => {
  const x = setup(); await x.begin();
  const n = x.told.length;
  x.s.onBrowser({ t: 'finish_answer' });
  assert.equal(x.s.phase, 'listening');
  assert.deepEqual(x.told.slice(n).map((m) => m.t), ['state', 'notice']);
  x.s.onHeard('I led the team.');
  x.s.onBrowser({ t: 'finish_answer' });
  assert.equal(x.s.phase, 'thinking');
  x.stop();
});

test('someone who is typing is not hurried as if silent, but the answer limit still holds', async () => {
  const x = setup(); await x.begin();
  const silent = () => x.sent.some((m) => /has been silent/.test(m.realtimeInput?.text || ''));
  x.s.micAt = x.s.now - 25_000;
  x.s.onBrowser({ t: 'typing' }); x.s.tick();
  assert.ok(!silent());
  x.s.typingAt = Date.now() - 20_000; x.s.tick();
  assert.ok(silent());
  x.s.onBrowser({ t: 'typing' }); x.s.micAt = x.s.now - 150_100; x.s.tick();
  assert.equal(x.s.phase, 'thinking');
  x.stop();
});

test('a reply that began without permission does not cause the long wait', async () => {
  const x = setup(); await x.begin();
  const reminded = () => x.sent.some((m) => /has stopped speaking/.test(m.realtimeInput?.text || ''));
  x.s.line.voiced = true; x.s.lastVoice = Date.now() - 4000;
  x.s.onAudio(Buffer.alloc(480));
  await x.tool({ answer_state: 'unfinished' });
  x.s.tick(); assert.ok(reminded());
  x.stop();
  const y = setup(); await y.begin();
  y.s.line.voiced = true; y.s.lastVoice = Date.now() - 4000;
  await y.tool({ answer_state: 'unfinished' });
  y.s.tick(); assert.ok(!y.sent.some((m) => /has stopped speaking/.test(m.realtimeInput?.text || '')), 'a thinking pause was cut short');
  y.stop();
});

test('pressing "I have finished" is final, even if the model thinks the answer is unfinished', async () => {
  const x = setup(); await x.begin();
  x.s.line.voiced = true; x.s.lastVoice = Date.now();
  x.s.onBrowser({ t: 'finish_answer' });
  assert.equal(x.s.phase, 'thinking');
  await x.tool({ answer_state: 'unfinished' });
  assert.equal(x.s.phase, 'thinking', 'the candidate was sent back to listening');
  assert.ok(x.s.grant, 'the interviewer was not allowed to reply');
  x.stop();
});
