// The interview room: consent and sound check, then the live call.
import { html, render, $, api, busy, mmss, strip, say } from './ui.js';
import { openMic, openPlayer } from './audio.js';

export async function roomView(main, id) {
  let iv = await api(`/api/interviews/${id}`);
  if (['assessing', 'done', 'report_failed', 'empty'].includes(iv.status)) { location.replace(`#/report/${id}`); return; }
  if (iv.status === 'live') {
    let off;
    render(main, html`<div class="empty"><h1>Your interview is still running</h1><p>The clock has not stopped. Rejoin now to carry on from the last question.</p><div class="row actions" style="justify-content:center"><button class="primary" id="back">Rejoin with microphone</button><button id="back-type">Rejoin and type</button></div></div>`);
    for (const [sel, type] of [['#back', false], ['#back-type', true]]) $(sel).onclick = (e) => busy(e.currentTarget, 'Rejoining', async () => { off = await call(main, iv, type); });
    return () => off?.();
  }
  let mic = null, heard = false, typing = false, gone = false, poll;
  const leave = () => { gone = true; clearTimeout(poll); mic?.close(); mic = null; };

  render(main, html`<div class="head"><h1>Before you start</h1><p>${iv.role}. The interview is spoken, and lasts up to 30 minutes.</p></div>
    <div class="two"><div class="stack">
      <section class="panel stack"><h2>Sound check</h2>
        <p class="muted">Use headphones in a quiet room if you can. Say a sentence and watch the bar move.</p>
        <div class="meter" role="img" aria-label="Microphone level"><i></i></div><p id="mic-status" role="status">Your microphone has not been tested.</p>
        <div class="row actions"><button id="test">Test microphone</button><button id="type" class="quiet">I will type my answers</button></div></section>
      <section class="panel stack"><h2>Your consent</h2>
        <ul class="tight"><li>Your voice is sent to Google Gemini so it can understand and answer you. On Google’s free plan, Google may use it to improve its products.</li><li>A written transcript is saved with your report. The audio is not saved.</li>
        <li>${iv.mode === 'assigned' ? html`<strong>${iv.staff} at your college will see your transcript and report.</strong>` : 'Only you see the report.'}</li><li>The interviewer is an AI. It does not decide whether anyone is hired.</li></ul>
        <label class="check"><input type="checkbox" id="consent"> <span>I understand and agree to take part.</span></label></section>
    </div><aside class="panel stack sticky"><h2>What to expect</h2>
      <ul class="tight"><li>One question at a time. Answers can be up to 2 minutes 30 seconds.</li><li>Take a moment to think. Ask for a question to be repeated whenever you need it.</li><li>Follow-up questions are normal. Needing one is not a weakness.</li></ul>
      <p id="plan-status" role="status"></p><div class="actions"><button class="primary" id="start" disabled>Start the interview</button></div></aside></div>`);

  const ready = () => {
    $('#start').disabled = !((heard || typing) && $('#consent').checked && iv.planned);
    render($('#plan-status'), iv.planned ? 'Your questions are ready.' : iv.status === 'plan_failed' ? html`<span class="error">Your questions could not be prepared. ${iv.error}</span> <button class="quiet" id="retry">Try again</button>` : 'Preparing your questions. This takes up to 30 seconds.');
    $('#retry')?.addEventListener('click', async () => { iv = await api(`/api/interviews/${id}/plan`, {}); ready(); watch(); });
  };
  const watch = () => { if (!gone && iv.status === 'planning') poll = setTimeout(async () => { try { iv = await api(`/api/interviews/${id}`); } catch { /* retried on the next pass */ } if (!gone) { ready(); watch(); } }, 1500); };
  ready(); watch();
  $('#consent').onchange = ready;
  $('#type').onclick = () => { typing = true; $('#mic-status').textContent = 'You will type your answers. The interviewer still speaks aloud.'; ready(); };
  $('#test').onclick = (e) => busy(e.currentTarget, 'Listening', async () => {
    mic?.close(); heard = false; let loud = 0;
    $('#mic-status').textContent = 'Say something now.';
    mic = await openMic({ onLevel: (l) => { const bar = $('.meter i'); if (!bar) return; bar.style.width = `${Math.min(100, l * 500)}%`; if (l > 0.012 && ++loud > 8 && !heard) { heard = true; typing = false; $('#mic-status').textContent = 'We can hear you clearly.'; ready(); } } });
  });
  $('#start').onclick = (e) => busy(e.currentTarget, 'Starting', async () => {
    mic?.close(); mic = null; gone = true; clearTimeout(poll);
    stopCall = await call(main, iv, typing);
  });
  let stopCall;
  return () => { leave(); stopCall?.(); };
}

const PHASE = { connecting: 'Connecting to the interviewer', speaking: 'Interviewer is speaking', listening: 'Your turn', thinking: 'Interviewer is thinking' };

async function call(main, iv, typing) {
  let ws, mic, over = false, phase = 'connecting', micLevel = 0, answerStart = null, cap = null, clock = null, clockAt = 0, tries = 0, frame;
  const player = await openPlayer(() => send({ t: 'played' }));
  const send = (m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };
  if (!typing) mic = await openMic({ onChunk: (pcm) => { if (phase !== 'speaking' && ws?.readyState === 1) ws.send(pcm); }, onLevel: (l) => { micLevel = l; } });

  document.body.classList.add('room');
  render(main, html`<div class="stack"><div class="row between"><div><h1 class="sr">Interview for ${iv.role}</h1><strong>${iv.role}</strong><div class="muted small" id="section">Getting ready</div></div><div class="clock" role="timer"><span id="used">0:00</span> <span class="muted small">of 30:00</span></div></div><div id="strip"></div></div>
    <div class="stage"><div class="who" id="who" role="status" data-phase="connecting">${PHASE.connecting}</div><p class="question" id="question" aria-live="polite"></p><canvas id="trace" height="96" role="img" aria-label="Sound levels: interviewer above the line, you below it"></canvas><div><p class="muted small" id="answer-time">&nbsp;</p><p class="answer" id="answer"></p></div></div>
    <div class="controls"><form class="typebox" id="typebox" ${typing ? '' : 'hidden'}><label for="typed" class="sr">Your answer</label><textarea id="typed" rows="3" placeholder="Type your answer here"></textarea><div class="actions"><button class="primary" disabled id="send">Send answer</button></div></form>
      <button class="primary" id="finish" disabled ${typing ? 'hidden' : ''}>I have finished my answer</button><button id="toggle" ${typing ? 'hidden' : ''}>Type instead</button><button class="end" id="end">End interview</button></div>
    <dialog id="confirm" aria-labelledby="ct"><div class="stack"><h2 id="ct">End the interview now?</h2><p>You will get a report on what you covered. Requirements that were not asked about will show as not assessed.</p><div class="row"><button class="danger" id="yes">End interview</button><button id="no">Keep going</button></div></div></dialog>`);

  const drawStrip = () => {
    if (!clock) return;
    const used = clock.used / 60000, R = 3, blocks = [{ at: 0, min: used, kind: 'spent' }];
    for (let i = 0; i < clock.reserved; i++) blocks.push({ at: 28 - R * (clock.reserved - i), min: R, kind: 'reserved' });
    blocks.push({ at: 28, min: 2, kind: 'closing' });
    render($('#strip'), html`${strip(blocks, { now: used, label: `${mmss(clock.used)} used. ${clock.reserved} of ${clock.essential} essential questions still have reserved time.` })}`);
  };
  const show = (s) => {
    phase = s.phase; answerStart = s.answerStart; cap = s.answerCap; clock = s.clock; clockAt = performance.now();
    $('#who').textContent = PHASE[phase]; $('#who').dataset.phase = phase; $('#section').textContent = clock.section || 'Getting ready';
    const mine = phase === 'listening';
    $('#finish').disabled = !mine; $('#send').disabled = !mine; if (mine) { $('#answer').textContent = ''; if (!$('#typebox').hidden) $('#typed').focus(); }
    drawStrip();
  };
  const connect = () => {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/interview/${iv.id}`);
    ws.binaryType = 'arraybuffer';
    ws.onmessage = ({ data }) => {
      if (typeof data !== 'string') return player.push(data);
      tries = 0;
      const m = JSON.parse(data);
      if (m.t === 'state') show(m);
      else if (m.t === 'clock') { clock = m.clock; clockAt = performance.now(); drawStrip(); }
      else if (m.t === 'line') { const el = m.line.who === 'interviewer' ? $('#question') : $('#answer'); el.textContent = m.line.text; if (m.line.who === 'candidate') el.scrollTop = el.scrollHeight; }
      else if (m.t === 'transcript') { const q = m.lines.filter((l) => l.who === 'interviewer').at(-1); if (q) $('#question').textContent = q.text; }
      else if (m.t === 'spoken') player.end();
      else if (m.t === 'flush') player.flush();
      else if (m.t === 'notice') say(m.text);
      else if (m.t === 'ended') { stop(); location.hash = `#/report/${iv.id}`; }
      else if (m.t === 'error') { stop(); document.body.classList.remove('room'); render(main, html`<div class="empty"><h1>The interview did not start</h1><p>${m.text}</p><button class="primary" id="again">Go back and try again</button></div>`); $('#again').onclick = () => location.reload(); }
    };
    ws.onclose = (e) => {
      if (over) return;
      if (e.code === 4000 || ++tries > 10) { stop(); location.hash = `#/report/${iv.id}`; return; }
      $('#who').textContent = 'Reconnecting'; setTimeout(() => { if (!over) connect(); }, 1500);
    };
  };

  const canvas = $('#trace'), g = canvas.getContext('2d'), history = [];
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let last = 0;
  const draw = (t) => {
    if (over) return;
    frame = requestAnimationFrame(draw);
    if (clock) $('#used').textContent = mmss(clock.used + (performance.now() - clockAt));
    if (t - last < (calm ? 500 : 60)) return;
    last = t;
    if (phase === 'listening' && answerStart != null && cap) {
      const spent = clock.used + (performance.now() - clockAt) - answerStart, left = cap - spent;
      $('#answer-time').textContent = left < 30_000 ? `${mmss(left)} left for this answer` : `${mmss(spent)} so far`;
    } else $('#answer-time').innerHTML = '&nbsp;';
    const w = canvas.clientWidth, h = 96, dpr = devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = h * dpr; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    history.push(phase === 'speaking' ? [player.level(), 0] : [0, phase === 'listening' ? micLevel : 0]);
    const step = 6, count = Math.floor(w / step);
    while (history.length > count) history.shift();
    history.forEach(([up, down], i) => {
      const x = w - (history.length - i) * step, a = Math.min(44, up * 190), b = Math.min(44, down * 260);
      g.fillStyle = '#33425a'; g.fillRect(x, 47, 3, 2);
      if (a > 1) { g.fillStyle = '#6b8bff'; g.fillRect(x, 47 - a, 3, a); }
      if (b > 1) { g.fillStyle = '#f0a92b'; g.fillRect(x, 49, 3, b); }
    });
  };

  function stop() { if (over) return; over = true; cancelAnimationFrame(frame); mic?.close(); player.close(); removeEventListener('beforeunload', warn); ws?.close(); }
  const warn = (e) => e.preventDefault();
  addEventListener('beforeunload', warn);
  $('#finish').onclick = () => send({ t: 'finish_answer' });
  $('#toggle').onclick = (e) => { const box = $('#typebox'); box.hidden = !box.hidden; $('#finish').hidden = !box.hidden; e.currentTarget.textContent = box.hidden ? 'Type instead' : 'Speak instead'; if (!box.hidden) $('#typed').focus(); };
  $('#typebox').onsubmit = (e) => { e.preventDefault(); const text = $('#typed').value.trim(); if (text && phase === 'listening') { send({ t: 'typed', text }); $('#typed').value = ''; } };
  $('#typed').onkeydown = (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) $('#typebox').requestSubmit(); };
  $('#end').onclick = () => $('#confirm').showModal();
  $('#no').onclick = () => $('#confirm').close();
  $('#yes').onclick = () => { $('#confirm').close(); if (ws?.readyState === 1) send({ t: 'end' }); else { stop(); location.hash = `#/report/${iv.id}`; } };
  connect(); draw(0);
  return () => { stop(); document.body.classList.remove('room'); };
}
