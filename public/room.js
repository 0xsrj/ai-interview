// The interview room: consent and one-click start, then the live call.
import { html, render, $, api, mmss, strip, say } from './ui.js';
import { openMic, openPlayer, warmAudio, micProblem } from './audio.js';

const HELP = {
  blocked: ['Your microphone is blocked', 'Click the icon beside the web address, allow the microphone, then try again. On a Mac, also check System Settings, Privacy & Security, Microphone.'],
  missing: ['No microphone was found', 'Connect a microphone or headset, then try again.'],
  busy: ['Another app is using your microphone', 'Close other calls or recording apps, then try again.'],
  unsupported: ['This browser cannot use a microphone here', 'Open this page in Chrome, Edge or Safari, or type your answers.'],
  failed: ['The microphone did not start', 'Try again, or type your answers.'],
  silent: ['We cannot hear you yet', 'Check that the right microphone is selected and is not muted. You can also type your answers.'],
};
const help = (code) => html`<strong>${HELP[code][0]}.</strong> ${HELP[code][1]}`;
const QUIET = 0.002;       // below this for a while means a dead or muted microphone, not a quiet voice
const QUIET_MS = 6000;

export async function roomView(main, id) {
  let iv = await api(`/api/interviews/${id}`);
  if (['assessing', 'done', 'report_failed', 'empty'].includes(iv.status)) { location.replace(`#/report/${id}`); return; }
  const rejoin = iv.status === 'live';
  let mic = null, left = false, busy = false, chosen = null, poll, hangUp;

  const consent = html`<section class="panel stack consent"><h2 id="consent-title">What you agree to</h2>
    <ul class="tight"><li>Your voice is sent to Google Gemini so it can understand and answer you. On Google’s free plan, Google may use it to improve its products.</li><li>A written transcript is saved with your report. The audio is not saved.</li>
    <li>${iv.mode === 'assigned' ? html`<strong>${iv.staff} at your college will see your transcript and report.</strong>` : 'Only you see the report.'}</li><li>The interviewer is an AI. It does not decide whether anyone is hired.</li></ul></section>`;
  const live = html`<div class="mic-live" id="mic-live" hidden><span>Microphone on</span><div class="meter" role="img" aria-label="Microphone level"><i></i></div></div><div class="mic-help" id="mic-help" role="alert" hidden></div>`;

  render(main, rejoin
    ? html`<div class="ready"><div class="head"><h1>Your interview is still running</h1><p>The clock has not stopped. Rejoin now to carry on from the last question.</p></div><section class="panel stack">${live}<p id="start-status" role="status"></p><div class="start-actions"><button class="primary" id="start">Rejoin with microphone</button><button class="quiet" id="type">Rejoin and type</button></div></section></div>`
    : html`<div class="ready"><div class="head"><h1>Ready when you are</h1><p>${iv.role}. A spoken interview of up to 30 minutes.</p></div>
      <div class="two"><div class="stack">${consent}
        <section class="panel stack"><p>By starting, with your microphone or by typing, you agree to the points above.</p>${live}<p id="start-status" role="status"></p>
          <div class="start-actions"><button class="primary" id="start" aria-describedby="consent-title">Agree and start with microphone</button><button class="quiet" id="type" aria-describedby="consent-title">Agree and type my answers instead</button></div></section></div>
      <aside class="panel stack sticky"><h2>What to expect</h2><ul class="tight"><li>One question at a time. Answers can be up to 2 minutes 30 seconds.</li><li>Take a moment to think. Ask for a question to be repeated whenever you need it.</li><li>Follow-up questions are normal. Needing one is not a weakness.</li><li>Headphones and a quiet room help.</li></ul></aside></div></div>`);

  const startButton = $('#start', main), typeButton = $('#type', main), status = $('#start-status', main), helpBox = $('#mic-help', main), bar = $('.meter i', main);
  const showHelp = (code) => { helpBox.hidden = !code; if (code) render(helpBox, help(code)); };
  const planned = () => rejoin || iv.planned;
  const failed = () => !rejoin && iv.status === 'plan_failed';

  const paint = () => {
    if (left) return;
    startButton.disabled = typeButton.disabled = busy || !!chosen;
    if (failed()) {
      render(status, html`<span class="error">Your questions could not be prepared. ${iv.error}</span> <button class="quiet" id="retry">Try again</button>`);
      $('#retry', main).onclick = async (e) => {
        e.currentTarget.disabled = true;
        try { iv = await api(`/api/interviews/${id}/plan`, {}); } catch (err) { iv.error = err.message; }
        paint(); watch();
      };
    } else if (busy) status.textContent = 'Allow the microphone if your browser asks.';
    else if (chosen) status.textContent = planned() ? 'Connecting to the interviewer.' : 'You are set. The interview starts by itself as soon as your questions are ready.';
    else status.textContent = rejoin ? '' : planned() ? 'Your questions are ready.' : 'Preparing your questions. You can start now, and the interview begins when they are ready.';
  };
  const watch = () => {
    clearTimeout(poll);
    if (left || planned() || failed()) return;
    poll = setTimeout(async () => {
      try { iv = await api(`/api/interviews/${id}`); } catch { /* retried on the next pass */ }
      if (left) return;
      paint(); begin(); watch();
    }, 1000);
  };

  /** Runs once a way of answering is chosen and the questions exist. */
  async function begin() {
    if (left || !chosen || !planned() || hangUp) return;
    const typing = chosen === 'type', stream = mic;
    hangUp = () => {};           // claims the start, so a second call cannot begin another
    mic = null;                  // the call owns the stream from here
    let off;
    try { off = await call(main, iv, typing, stream); }
    catch (e) { console.warn('[call]', e.message); stream?.close(); hangUp = chosen = null; if (!left) { $('#mic-live', main).hidden = true; showHelp('failed'); paint(); } return; }
    if (left) off(); else hangUp = off;
  }

  startButton.onclick = async () => {
    if (busy || chosen) return;
    busy = true; showHelp(null);
    const opening = openMic();   // first, while the browser still counts this as a click
    paint();
    try {
      const opened = await opening;
      if (left) return opened.close();
      mic = opened; chosen = 'mic';
      let heardAt = performance.now();
      $('#mic-live', main).hidden = false;
      mic.onLevel = (l) => {
        bar.style.width = `${Math.min(100, l * 500)}%`;
        if (l > QUIET) { heardAt = performance.now(); if (!helpBox.hidden) showHelp(null); } else if (performance.now() - heardAt > QUIET_MS && helpBox.hidden) showHelp('silent');
      };
      mic.onLost = () => { mic = null; if (left || hangUp) return; chosen = null; $('#mic-live', main).hidden = true; showHelp('missing'); paint(); };
    } catch (e) {
      if (left) return;
      console.warn('[mic]', e.name, e.message);
      showHelp(micProblem(e)); startButton.textContent = rejoin ? 'Try the microphone again' : 'Agree and try the microphone again';
    } finally { busy = false; paint(); }
    begin();
  };
  typeButton.onclick = () => { if (busy || chosen) return; chosen = 'type'; showHelp(null); paint(); begin(); };

  if (navigator.mediaDevices?.getUserMedia) warmAudio().catch(() => {}); // a failure is reported when the button is pressed
  paint(); watch();
  return () => { left = true; clearTimeout(poll); mic?.close(); mic = null; hangUp?.(); };
}

const PHASE = { connecting: 'Connecting to the interviewer', speaking: 'Interviewer is speaking', listening: 'Your turn', thinking: 'Interviewer is thinking' };

/** Runs the live call. `mic` is the stream the start screen already opened, or null when typing. */
async function call(main, iv, typing, mic) {
  let ws, over = false, phase = 'connecting', micLevel = 0, answerStart = null, cap = null, clock = null, clockAt = 0, tries = 0, frame;
  let muted = false, held = null, quietSince = 0, finished = false, typedAt = 0;
  const send = (m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };
  // Words spoken while the server is still opening the turn are kept and sent the moment it does.
  const player = await openPlayer(() => { held = []; send({ t: 'played' }); });

  document.body.classList.add('room');
  render(main, html`<div class="stack"><div class="row between"><div><h1 class="sr">Interview for ${iv.role}</h1><strong>${iv.role}</strong><div class="muted small" id="section">Getting ready</div></div><div class="clock" role="timer"><span id="used">0:00</span> <span class="muted small">of 30:00</span></div></div><div id="strip"></div></div>
    <div class="stage"><div class="who" id="who" role="status" data-phase="connecting">${PHASE.connecting}</div><p class="question" id="question" aria-live="polite"></p><canvas id="trace" height="96" role="img" aria-label="Sound levels: interviewer above the line, you below it"></canvas><div><p class="muted small" id="answer-time">&nbsp;</p><p class="answer" id="answer"></p></div><div class="mic-help" id="call-help" role="alert" hidden></div></div>
    <div class="controls"><form class="typebox" id="typebox" hidden><label for="typed" class="sr">Your answer</label><textarea id="typed" rows="3" maxlength="4000" placeholder="Type your answer here"></textarea><div class="actions"><button class="primary" disabled id="send">Send answer</button></div></form>
      <button class="primary" id="finish" disabled>I have finished my answer</button><button class="mute" id="mute" aria-pressed="false">Mute</button><button id="toggle">Type instead</button><button class="end" id="end">End interview</button></div>
    <dialog id="confirm" aria-labelledby="ct"><div class="stack"><h2 id="ct">End the interview now?</h2><p>You will get a report on what you covered. Requirements that were not asked about will show as not assessed.</p><div class="row"><button class="danger" id="yes">End interview</button><button id="no">Keep going</button></div></div></dialog>`);

  const helpBox = $('#call-help', main);
  let helpCode = null;
  const showHelp = (code, text) => { helpCode = code; helpBox.hidden = !code; if (code) render(helpBox, text || help(code)); };

  // ---------- microphone ----------

  const pcmOut = (pcm) => { if (ws?.readyState === 1) ws.send(pcm); };
  function useMic(m) {
    mic = m; quietSince = performance.now();
    m.onLevel = (l) => {
      micLevel = l;
      if (l > QUIET || muted || typing || phase !== 'listening') { quietSince = performance.now(); if (helpCode === 'silent' && l > QUIET) showHelp(null); }
      else if (!helpCode && performance.now() - quietSince > QUIET_MS) showHelp('silent');
    };
    m.onChunk = (pcm) => {
      if (typing || finished) return;
      if (phase !== 'speaking') return pcmOut(pcm);
      if (held && held.length < 50) held.push(pcm); // at most two seconds
    };
    m.onLost = async () => { // unplugged: move to whichever microphone is left
      mic = null; micLevel = 0;
      if (over || typing) return;
      if (await startMic()) say('Your microphone was disconnected. We switched to another one.');
    };
    m.muted = muted || typing;
  }
  let opening = null;
  function startMic() {
    return (opening ??= openMic().then((m) => {
      if (over) { m.close(); return false; }
      useMic(m); showHelp(null); return true;
    }).catch((e) => {
      if (!over) { console.warn('[mic]', e.name, e.message); showHelp(micProblem(e)); setTyping(true); }
      return false;
    }).finally(() => { opening = null; }));
  }
  const label = () => {
    $('#who').textContent = phase === 'listening' && muted && !typing ? 'Your turn. You are muted' : finished ? 'Got it. Interviewer is thinking' : PHASE[phase];
    $('#who').dataset.phase = finished ? 'thinking' : phase;
  };
  const setMuted = (v) => { muted = v; if (mic) mic.muted = muted || typing; $('#mute').setAttribute('aria-pressed', String(muted)); if (phase !== 'connecting') label(); };
  function setTyping(v) {
    typing = v;
    $('#typebox').hidden = !v; $('#finish').hidden = v; $('#mute').hidden = v;
    $('#toggle').textContent = v ? 'Speak instead' : 'Type instead';
    if (mic) mic.muted = muted || typing;
    if (v) { send({ t: 'typing' }); $('#typed').focus(); }
    quietSince = performance.now();
    if (phase !== 'connecting') label();
  }

  // ---------- server messages ----------

  const drawStrip = () => {
    if (!clock) return;
    const used = clock.used / 60000, R = 3, blocks = [{ at: 0, min: used, kind: 'spent' }];
    for (let i = 0; i < clock.reserved; i++) blocks.push({ at: 28 - R * (clock.reserved - i), min: R, kind: 'reserved' });
    blocks.push({ at: 28, min: 2, kind: 'closing' });
    render($('#strip'), html`${strip(blocks, { now: used, label: `${mmss(clock.used)} used. ${clock.reserved} of ${clock.essential} essential questions still have reserved time.` })}`);
  };
  const show = (s) => {
    const before = phase;
    phase = s.phase; answerStart = s.answerStart; cap = s.answerCap; clock = s.clock; clockAt = performance.now(); finished = false;
    $('#section').textContent = clock.section || 'Getting ready';
    label();
    const mine = phase === 'listening';
    $('#finish').disabled = !mine; $('#send').disabled = !mine;
    if (mine) {
      if (before === 'speaking') $('#answer').textContent = ''; // a pause inside one answer keeps its words on screen
      if (held && !typing) held.forEach(pcmOut);
      quietSince = performance.now();
      if (typing) $('#typed').focus();
    }
    if (helpCode === 'notice') showHelp(null);
    if (phase !== 'speaking' || before !== 'speaking') held = null;
    drawStrip();
  };
  const connect = () => {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/interview/${iv.id}`);
    ws.binaryType = 'arraybuffer';
    ws.onmessage = ({ data }) => {
      if (over) return;
      if (typeof data !== 'string') return player.push(data);
      tries = 0;
      const m = JSON.parse(data);
      if (m.t === 'state') show(m);
      else if (m.t === 'clock') { clock = m.clock; clockAt = performance.now(); drawStrip(); }
      else if (m.t === 'line') { const el = m.line.who === 'interviewer' ? $('#question') : $('#answer'); el.textContent = m.line.text; if (m.line.who === 'candidate') el.scrollTop = el.scrollHeight; }
      else if (m.t === 'transcript') { const q = m.lines.filter((l) => l.who === 'interviewer').at(-1); if (q) $('#question').textContent = q.text; }
      else if (m.t === 'spoken') player.end();
      else if (m.t === 'flush') player.flush();
      else if (m.t === 'notice') showHelp('notice', m.text);
      else if (m.t === 'ended') { stop(); location.hash = `#/report/${iv.id}`; }
      else if (m.t === 'error') { stop(); document.body.classList.remove('room'); render(main, html`<div class="empty"><h1>The interview did not start</h1><p>${m.text}</p><button class="primary" id="again">Go back and try again</button></div>`); $('#again').onclick = () => location.reload(); }
    };
    ws.onclose = (e) => {
      if (over) return;
      if (e.code === 4000 || ++tries > 10) { stop(); location.hash = `#/report/${iv.id}`; return; }
      $('#who').textContent = 'Reconnecting'; $('#who').dataset.phase = 'connecting'; setTimeout(() => { if (!over) connect(); }, 1500);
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
    if (phase === 'listening' && !finished && answerStart != null && cap) {
      const spent = clock.used + (performance.now() - clockAt) - answerStart, left = cap - spent;
      if (typing && $('#typed').value.trim() && performance.now() - typedAt > 5000) { typedAt = performance.now(); send({ t: 'typing' }); } // an unsent draft is not silence
      if (typing && left < 1500 && $('#typed').value.trim()) $('#typebox').requestSubmit(); // send what is written before the limit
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
  // The screen answers the click at once. The server confirms, or says that it heard nothing.
  const finish = () => { finished = true; $('#finish').disabled = $('#send').disabled = true; showHelp(null); label(); };
  $('#finish').onclick = () => { if (phase !== 'listening' || finished) return; send({ t: 'finish_answer' }); finish(); };
  $('#mute').onclick = () => setMuted(!muted);
  $('#toggle').onclick = async () => {
    if (!typing) return setTyping(true);
    showHelp(null); setTyping(false);
    if (!mic) await startMic();
  };
  $('#typebox').onsubmit = (e) => { e.preventDefault(); const text = $('#typed').value.trim(); if (text && phase === 'listening' && !finished) { send({ t: 'typed', text }); $('#typed').value = ''; finish(); } };
  $('#typed').oninput = () => { if (performance.now() - typedAt > 2000) { typedAt = performance.now(); send({ t: 'typing' }); } };
  $('#typed').onkeydown = (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) $('#typebox').requestSubmit(); };
  $('#end').onclick = () => $('#confirm').showModal();
  $('#no').onclick = () => $('#confirm').close();
  $('#yes').onclick = () => { $('#confirm').close(); if (ws?.readyState === 1) send({ t: 'end' }); else { stop(); location.hash = `#/report/${iv.id}`; } };
  if (mic?.open) useMic(mic); else { mic = null; if (!typing) startMic(); }
  setTyping(typing);
  connect(); draw(0);
  return () => { stop(); document.body.classList.remove('room'); };
}
