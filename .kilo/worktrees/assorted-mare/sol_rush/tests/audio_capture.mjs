// Usage (with play.bat running):  node tests/audio_capture.mjs <output-folder>
// Plays the real game in headless Chrome, taps everything the game sends to the
// speakers and writes WAV files: menu music, a race start + acceleration with
// engine only, and the race with music. Prints level / clipping / pitch stats.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const OUT = process.argv[2] || mkdtempSync(join(tmpdir(), 'solrush-audio-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=9336', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist',
  '--autoplay-policy=no-user-gesture-required', '--window-size=1024,600', `--user-data-dir=${OUT}/prof4`, 'about:blank'], { stdio: 'ignore' });
const KEEP_WAVS = !!process.argv[2];   // temp profile + WAVs go to the OS temp dir and are wiped on exit
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pending = new Map(); const logs = [];
function send(method, params = {}) { const i = ++id; ws.send(JSON.stringify({ id: i, method, params })); return new Promise((r) => pending.set(i, r)); }
async function ev(expr) { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(expr.slice(0, 60) + ' -> ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; }
async function waitFor(expr, ms = 60000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await ev(expr)) return true; } catch (_) {} await sleep(100); } return false; }

// tap every connection to the speakers into a recorder
const TAP = `(() => {
  if (!localStorage.getItem('solRush.save.v1')) localStorage.setItem('solRush.save.v1', JSON.stringify({ tutorialDone: true, settings: { music: true, sfx: true, quality: 'low', padThrottle: 'trigger', rumble: true, deadzone: 0.15 } }));
  window.__rec = { on: false, buf: [], sr: 0 };
  const orig = AudioNode.prototype.connect;
  const taps = new WeakMap();
  AudioNode.prototype.connect = function (dst, ...a) {
    if (dst instanceof AudioDestinationNode) {
      const ctx = this.context;
      let sp = taps.get(ctx);
      if (!sp) {
        sp = ctx.createScriptProcessor(4096, 1, 1);
        const z = ctx.createGain(); z.gain.value = 0; orig.call(sp, z); orig.call(z, ctx.destination);
        sp.onaudioprocess = (e) => { if (__rec.on) { __rec.sr = ctx.sampleRate; __rec.buf.push(new Float32Array(e.inputBuffer.getChannelData(0))); } };
        taps.set(ctx, sp);
      }
      orig.call(this, sp);
    }
    return orig.call(this, dst, ...a);
  };
})();`;

function stats(name, f, sr) {
  let peak = 0, sum = 0, clip = 0, nan = 0;
  for (const x of f) { if (!Number.isFinite(x)) { nan++; continue; } const a = Math.abs(x); peak = Math.max(peak, a); sum += x * x; if (a > 0.98) clip++; }
  const rms = Math.sqrt(sum / f.length);
  // loudness per second (to spot silence / drops)
  const secs = []; for (let s = 0; s + sr <= f.length; s += sr) { let q = 0; for (let i = s; i < s + sr; i++) q += f[i] * f[i]; secs.push(Math.sqrt(q / sr)); }
  console.log(`${name}: ${(f.length / sr).toFixed(1)} s  peak ${peak.toFixed(2)}  rms ${rms.toFixed(3)}  clipped ${(clip / f.length * 100).toFixed(2)}%  NaN ${nan}  quietest second rms ${Math.min(...secs).toFixed(3)}`);
  return secs;
}
function wav(path, f, sr) {
  const b = Buffer.alloc(44 + f.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + f.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(f.length * 2, 40);
  for (let i = 0; i < f.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round((Number.isFinite(f[i]) ? f[i] : 0) * 32767))), 44 + i * 2);
  writeFileSync(path, b);
}
// dominant low pitch (autocorrelation) of a window -> tracks the engine firing frequency
function pitch(f, sr, at) {
  const N = 4096, s = Math.floor(at * sr); if (s + N * 2 > f.length) return 0;
  let best = 0, bl = 0;
  for (let lag = Math.floor(sr / 700); lag < sr / 40; lag++) { let c = 0; for (let i = 0; i < N; i++) c += f[s + i] * f[s + i + lag]; if (c > best) { best = c; bl = lag; } }
  return bl ? sr / bl : 0;
}
async function take(name, fn) {
  await ev('(__rec.buf = [], __rec.on = true, 1)');
  const info = await fn();
  await ev('(__rec.on = false, 1)');
  const n = await ev('__rec.buf.length'), sr = await ev('__rec.sr');
  const parts = [];
  for (let i = 0; i < n; i += 40) parts.push(...(await ev(`__rec.buf.slice(${i}, ${i + 40}).map((a) => Array.from(a, (x) => Math.round(x * 1e4) / 1e4))`)));
  const f = Float32Array.from(parts.flat());
  wav(`${OUT}/${name}.wav`, f, sr);
  return { f, sr, info, secs: stats(name, f, sr) };
}

(async () => {
  let url; for (let i = 0; i < 50 && !url; i++) { try { url = (await (await fetch('http://127.0.0.1:9336/json')).json()).find((x) => x.type === 'page')?.webSocketDebuggerUrl; } catch (_) {} await sleep(200); }
  ws = new WebSocket(url); await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result || {}); pending.delete(d.id); }
    if (d.method === 'Runtime.exceptionThrown') logs.push('EXC ' + d.params.exceptionDetails.exception?.description); };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: TAP });
  await send('Page.navigate', { url: 'http://localhost:8765/index.html' });
  await waitFor(`document.getElementById('title').classList.contains('show')`);
  await ev(`document.getElementById('btnStart').click(), 1`);
  await sleep(500);
  console.log('audio context running:', !(await ev(`import('/js/audio.js').then((m) => m.Audio.suspended)`)));
  await take('menu_music', () => sleep(20000));
  // engine only: music off
  await ev(`(SR_DEBUG.go('settings'), [...Array(10)].forEach(() => document.querySelector('.vol[data-k=music] button[data-d="-1"]').click()), SR_DEBUG.go('menu'), 1)`);   // music volume -> 0
  await ev(`SR_DEBUG.startEvent(0), 1`);
  await waitFor(`SR_DEBUG.mode === 'race'`, 120000);
  await ev(`SR_DEBUG.autopilot = true`);
  const eng = await take('race_engine_only', async () => {
    const log = []; const t0 = Date.now();
    while (Date.now() - t0 < 26000) { log.push([(Date.now() - t0) / 1000, await ev(`[SR_DEBUG.race.state, document.getElementById('hGear').textContent, Math.round(SR_DEBUG.race.player.speed * 4.5)].join(' ')`)]); await sleep(1000); }
    return log;
  });
  console.log('engine kind:', await ev(`import('/js/audio.js').then((m) => m.Audio.engineKind)`));
  console.log('time  state/gear/kmh   engine pitch Hz');
  for (const [t, s] of eng.info) console.log(`${t.toFixed(0).padStart(3)}s  ${s.padEnd(16)}  ${pitch(eng.f, eng.sr, t).toFixed(0)}`);
  // race with music
  await ev(`([...Array(6)].forEach(() => document.querySelector('.vol[data-k=music] button[data-d="1"]').click()), 1)`);   // music volume back up
  await ev(`SR_DEBUG.startEvent(0), 1`);
  await waitFor(`SR_DEBUG.mode === 'race'`, 120000);
  await ev(`SR_DEBUG.autopilot = true`);
  await take('race_with_music', () => sleep(25000));
  console.log(logs.length ? 'JS errors: ' + logs.join(' | ') : 'no JS errors');
  chrome.kill();
  if (!KEEP_WAVS) { try { chrome.on('exit', () => rmSync(OUT, { recursive: true, force: true })); } catch (_) {} } else console.log('WAV files in ' + OUT);
  process.exit(0);
})();
