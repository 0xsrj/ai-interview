// Converts the microphone to 16 kHz, 16-bit mono in 40 ms pieces.
class Mic extends AudioWorkletProcessor {
  constructor() { super(); this.step = sampleRate / 16000; this.sum = 0; this.n = 0; this.edge = this.step; this.out = new Int16Array(640); this.len = 0; this.energy = 0; }
  process([input]) {
    const ch = input[0];
    if (!ch) return true;
    for (const x of ch) {
      this.sum += x; this.n++;
      if (this.n < this.edge) continue;
      const v = Math.max(-1, Math.min(1, this.sum / this.n));
      this.edge += this.step - this.n; this.sum = 0; this.n = 0;
      this.out[this.len++] = v < 0 ? v * 32768 : v * 32767; this.energy += v * v;
      if (this.len === 640) {
        const pcm = this.out.slice();
        this.port.postMessage({ pcm: pcm.buffer, level: Math.sqrt(this.energy / 640) }, [pcm.buffer]);
        this.len = 0; this.energy = 0;
      }
    }
    return true;
  }
}
registerProcessor('mic', Mic);
