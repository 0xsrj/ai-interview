// Microphone capture and interviewer playback. One audio context is shared by both.
let ctx, worklet;

function context() {
  if (!ctx || ctx.state === 'closed') { ctx = new AudioContext({ latencyHint: 'interactive' }); worklet = null; }
  return ctx;
}
const wake = () => { if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') return Promise.race([ctx.resume().catch(() => {}), new Promise((ok) => setTimeout(ok, 1500))]); }; // resume can wait forever without a click
// Phones and laptops pause audio after a call, a lock screen or a tab switch. Any return to the page restarts it.
for (const e of ['pointerdown', 'keydown']) addEventListener(e, wake);
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });

/** Loads the microphone code before it is needed, so the first click has nothing to wait for. */
export function warmAudio() {
  const ac = context();
  worklet ??= ac.audioWorklet.addModule('/mic-worklet.js').catch((e) => { worklet = null; throw e; });
  return worklet;
}

/** Turns a browser error into a code the screen can explain. */
export function micProblem(e) {
  if (e?.code && typeof e.code === 'string') return e.code;
  switch (e?.name) {
    case 'NotAllowedError': case 'SecurityError': return 'blocked';
    case 'NotFoundError': case 'OverconstrainedError': return 'missing';
    case 'NotReadableError': case 'AbortError': return 'busy';
    default: return 'failed';
  }
}

/**
 * Opens the microphone. Call it directly from a click, before any other wait: some browsers insist on that.
 * The handlers can be replaced later, so one stream serves both the start screen and the call.
 */
export async function openMic({ onChunk = null, onLevel = null, onLost = null } = {}) {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('No microphone support'), { code: 'unsupported' });
  const ac = context();
  const awake = wake(), loaded = warmAudio();
  loaded.catch(() => {}); // reported below, once the stream can be closed too
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  const track = stream.getAudioTracks()[0];
  try { await loaded; await awake; } catch (e) { track.stop(); throw e; }

  const source = ac.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ac, 'mic', { numberOfInputs: 1, numberOfOutputs: 1 });
  const silent = ac.createGain(); silent.gain.value = 0;
  // Some browsers only run a node that leads to the speakers, so it does, at zero volume.
  source.connect(node).connect(silent).connect(ac.destination);

  const mic = {
    onChunk, onLevel, onLost, open: true,
    get muted() { return !track.enabled; },
    set muted(v) { track.enabled = !v; },
    close() {
      if (!mic.open) return;
      mic.open = false; node.port.onmessage = null; track.onended = null;
      source.disconnect(); node.disconnect(); silent.disconnect(); track.stop();
    },
  };
  node.port.onmessage = ({ data }) => { mic.onLevel?.(data.level); mic.onChunk?.(data.pcm); };
  track.onended = () => { mic.close(); mic.onLost?.(); };
  return mic;
}

/** Plays the interviewer's 24 kHz speech without gaps, and reports when it has finished. */
export async function openPlayer(onDone) {
  const ac = context();
  await wake();
  const meter = ac.createAnalyser(); meter.fftSize = 512; meter.connect(ac.destination);
  const wave = new Float32Array(meter.fftSize);
  const playing = new Set();
  let at = 0, ending = false;
  const settle = () => { if (ending && !playing.size) { ending = false; onDone(); } };
  return {
    push(buffer) {
      const pcm = new Int16Array(buffer);
      if (!pcm.length) return;
      const audio = ac.createBuffer(1, pcm.length, 24000), ch = audio.getChannelData(0);
      for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
      const s = ac.createBufferSource(); s.buffer = audio; s.connect(meter);
      at = Math.max(at, ac.currentTime + 0.08); s.start(at); at += audio.duration;
      playing.add(s); s.onended = () => { playing.delete(s); settle(); };
    },
    end() { ending = true; settle(); },
    flush() { ending = false; at = 0; for (const s of playing) { s.onended = null; s.stop(); } playing.clear(); },
    level() { meter.getFloatTimeDomainData(wave); let sum = 0; for (const x of wave) sum += x * x; return Math.sqrt(sum / wave.length); },
    close() { this.flush(); meter.disconnect(); },
  };
}
