// engine-worklet.js -- the V8 engine as an AudioWorklet processor: every
// cylinder firing in turn through an exhaust pipe and a muffler, so the sound
// follows the revs exactly. AudioWorkletGlobalScope: no main-thread APIs.
//
// Parameters arrive as messages: { rpm (0..1 rev counter), load (0..1), cam? }
//   - "rpm" is the rev counter fraction; firing frequency is derived from the
//     simulated revs: idle ~ 800 rpm .. redline ~ 8600 rpm, V8 fires 4 times
//     per revolution.
const SR = 44100 / 44100; // (unused, keeps the file standalone)

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

class V8Engine extends AudioWorkletProcessor {
  constructor() {
    super();
    this.rpm = 0.12;             // 0..1 across idle..redline
    this.load = 0.3;             // throttle / exhaust brightness
    this.blip = 0;               // start-line rev blips
    this.bang = 0;               // upshift pop / limiter crackle energy
    this.phase = 0;              // crank angle 0..1
    this.noise = 0;
    this.port.onmessage = (e) => {
      const d = e.data;
      if (d.rpm != null) this.rpm = clamp(+d.rpm, 0, 1);
      if (d.load != null) this.load = clamp(+d.load, 0, 1);
      if (d.blip != null) this.blip = +d.blip;
      if (d.bang) this.bang = Math.min(1, this.bang + +d.bang);
    };
  }

  static get parameterDescriptors() { return []; }

  process(inputs, outputs) {
    const out = outputs[0][0];
    if (!out) return true;
    const n = out.length;
    const IDLE = 800, RED = 8600;
    const rpmHz = (IDLE + this.rpm * (RED - IDLE)) / 60;   // crank revolutions / s
    const fire = rpmHz * 4;                                // V8: 4 firing events per rev
    const dph = fire / sampleRate;
    const load = clamp(this.load + this.blip * 0.8, 0, 1.1);
    for (let i = 0; i < n; i++) {
      this.phase += dph;
      if (this.phase > 1) this.phase -= Math.floor(this.phase);
      // ring-down pulse per firing event: an exhaust pop shaped by load
      const t = this.phase;
      const pulse = Math.exp(-t * (9 + 14 * (1 - load))) * (0.55 + 0.75 * load);
      // rough cylinder-to-cylinder variation keeps it alive
      const wob = 0.9 + 0.2 * Math.sin(this.phase * 4 + Math.sin(this.phase * 13) * 2);
      let v = Math.sin(t * 6.2831853) * pulse * wob;
      v += Math.sin(t * 12.56637) * pulse * 0.5 * (0.4 + load);         // harmonics
      v += Math.sin(t * 25.13) * pulse * 0.22;
      // intake / exhaust hiss: filtered noise scaled by throttle (a rate filter)
      this.noise = this.noise * 0.93 + (Math.random() * 2 - 1) * 0.07;
      v += this.noise * (0.02 + 0.16 * load);
      // upshift pops / limiter crackles decay out
      if (this.bang > 0.001) { v += (Math.random() * 2 - 1) * this.bang * 0.5; this.bang *= 0.985; }
      out[i] = v * 0.8;
    }
    return true;
  }
}

registerProcessor('v8-engine', V8Engine);
