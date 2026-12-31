let ctx;
const context = async () => { ctx ??= new AudioContext(); if (ctx.state === 'suspended') await ctx.resume(); return ctx; };

/** Opens the microphone. onChunk gets 16 kHz PCM, onLevel gets loudness from 0 to 1. */
export async function openMic({ onChunk = () => {}, onLevel = () => {} }) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot use a microphone here. Open the page in Chrome, Edge or Safari, or type your answers.');
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }); }
  catch (e) {
    throw new Error(e.name === 'NotFoundError' ? 'No microphone was found. Connect one and test again, or type your answers.' : 'The microphone is blocked. Allow it in the address bar and test again, or type your answers.');
  }
  const ac = await context();
  await ac.audioWorklet.addModule('/mic-worklet.js');
  const source = ac.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ac, 'mic', { numberOfOutputs: 0 });
  node.port.onmessage = ({ data }) => { onChunk(data.pcm); onLevel(data.level); };
  source.connect(node);
  return { close() { source.disconnect(); node.port.onmessage = null; stream.getTracks().forEach((t) => t.stop()); } };
}

/** Plays the interviewer's 24 kHz speech without gaps, and reports when it has finished. */
export async function openPlayer(onDone) {
  const ac = await context();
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
