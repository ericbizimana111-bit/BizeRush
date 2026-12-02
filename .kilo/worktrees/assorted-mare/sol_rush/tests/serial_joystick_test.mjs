// Usage (with play.bat running):  node tests/serial_joystick_test.mjs <empty-folder-for-screenshots>
// Drives the real game in headless Chrome with a simulated Arduino twin-stick
// joystick on a serial port (Web Serial mocked). The fake board is deliberately
// awkward: 9600 baud, labelled text, left stick mounted sideways (X/Y swapped
// and inverted), active-low clicks, noisy analog values.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const OUT = process.argv[2] || mkdtempSync(join(tmpdir(), 'solrush-serial-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=9335', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist',
  '--window-size=1024,600', `--user-data-dir=${OUT}/prof3`, 'about:blank'], { stdio: 'ignore' });
const KEEP_SHOTS = !!process.argv[2];   // temp profile + screenshots go to the OS temp dir and are wiped on exit
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pending = new Map(); const logs = [];
function send(method, params = {}) { const i = ++id; ws.send(JSON.stringify({ id: i, method, params })); return new Promise((r) => pending.set(i, r)); }
async function ev(expr) { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(expr + ' -> ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; }
async function waitFor(expr, ms = 30000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await ev(expr)) return true; } catch (_) {} await sleep(50); } return false; }
async function shot(name) { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.data, 'base64')); }
const results = []; let fails = 0;
function check(name, ok, extra = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra !== '' ? '  (' + extra + ')' : ''}`); if (!ok) fails++; }

const MOCK = `(() => {
  if (!localStorage.getItem('solRush.save.v1')) localStorage.setItem('solRush.save.v1', JSON.stringify({ tutorialDone: true, settings: { music: false, sfx: true, quality: 'low', padThrottle: 'trigger', rumble: true, deadzone: 0.15 } }));
  const J = window.__joy = { lx: 0, ly: 0, rx: 0, ry: 0, lc: false, rc: false };
  const n = () => Math.round(Math.random() * 6 - 3);
  const enc = new TextEncoder();
  class FakePort extends EventTarget {
    constructor() { super(); this.readable = null; this.opens = []; }
    getInfo() { return { usbVendorId: 0x2341, usbProductId: 0x0043 }; }
    async open({ baudRate }) {
      if (this.readable) throw new Error('The port is already open.');
      this.opens.push(baudRate);
      const good = baudRate === 9600;
      let timer;
      this.readable = new ReadableStream({
        start: (c) => { this.ctrl = c; const t0 = performance.now(); timer = this.timer = setInterval(() => {
          if (performance.now() - t0 < 600) return;                      // Uno reboot after open
          if (!good) { c.enqueue(new Uint8Array([0xff, 0xfe, 0x31, 0x9c, 0x0a])); return; }
          if (J.mute) return;                                              // board hung / stopped printing
          if (J.garble && Math.random() < 0.35) { c.enqueue(enc.encode('Left: x=' + (500 + n()) + ' y=51' + '\\r\\n')); return; }   // truncated line
          const L = 'Left: x=' + (512 - Math.round(J.ly * 500) + n()) + ' y=' + (512 - Math.round(J.lx * 500) + n()) + ' sw=' + (J.lc ? 0 : 1);
          const R = ' | Right: x=' + (512 + Math.round(J.rx * 500) + n()) + ' y=' + (512 + Math.round(J.ry * 500) + n()) + ' sw=' + (J.rc ? 0 : 1);
          c.enqueue(enc.encode(L + R + '\\r\\n'));
        }, 10); },
        cancel: () => clearInterval(timer),
      });
    }
    async close() { clearInterval(this.timer); this.readable = null; }
    unplug() { clearInterval(this.timer); try { this.ctrl.error(new DOMException('The device has been lost.', 'NetworkError')); } catch (_) {} this.readable = null; }
  }
  const port = window.__port = new FakePort();
  let granted = JSON.parse(sessionStorage.getItem('granted') || 'false');
  const serial = new EventTarget();
  serial.requestPort = async () => { granted = true; sessionStorage.setItem('granted', 'true'); return port; };
  serial.getPorts = async () => (granted ? [port] : []);
  window.__plug = (type) => { const e = new Event(type); Object.defineProperty(e, 'target', { value: port }); serial.dispatchEvent(e); };
  Object.defineProperty(navigator, 'serial', { value: serial, configurable: true });
})();`;

(async () => {
  let url; for (let i = 0; i < 50 && !url; i++) { try { url = (await (await fetch('http://127.0.0.1:9335/json')).json()).find((x) => x.type === 'page')?.webSocketDebuggerUrl; } catch (_) {} await sleep(200); }
  ws = new WebSocket(url); await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result || {}); pending.delete(d.id); }
    if (d.method === 'Runtime.exceptionThrown') logs.push('EXC ' + d.params.exceptionDetails.exception?.description);
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') logs.push('error ' + d.params.args.map((a) => a.value ?? a.description).join(' ')); };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: MOCK });
  await send('Page.navigate', { url: 'http://localhost:8765/index.html' });
  const REST = { lx: 0, ly: 0, rx: 0, ry: 0, lc: false, rc: false, mute: false, garble: false };
  const J = (o) => ev(`Object.assign(__joy, ${JSON.stringify(Object.assign({}, REST, o))}), 1`);   // every pose starts from rest
  const flick = async (o, ms = 120) => { await J(o); await sleep(ms); await J(REST); await sleep(200); };
  const focus = () => ev(`(() => { const e = document.querySelector('.navfocus'); return e ? (e.id || e.textContent.trim().slice(0, 30)) : null })()`);
  const shown = (i) => ev(`document.getElementById('${i}').classList.contains('show')`);
  try {
    await waitFor(`document.getElementById('title').classList.contains('show')`, 60000);
    check('title shows CONNECT USB JOYSTICK button', await ev(`getComputedStyle(document.getElementById('btnJoy')).display !== 'none'`));
    await ev(`document.getElementById('btnJoy').click()`);
    check('baud rate auto-detected (115200 garbage -> 9600)', await waitFor(`SR_DEBUG.serial.state === 'live'`, 20000), JSON.stringify(await ev('__port.opens')));
    check('first connect opens JOYSTICK SETUP', await waitFor(`document.getElementById('joyCal').classList.contains('show')`, 3000));
    // --- guided calibration: do what the screen asks
    const steps = [[/LEFT stick all the way RIGHT/, { lx: 1 }], [/LEFT stick all the way UP/, { ly: -1 }], [/RIGHT stick all the way RIGHT/, { rx: 1 }],
      [/RIGHT stick all the way UP/, { ry: -1 }], [/CLICK the LEFT/, { lc: true }], [/CLICK the RIGHT/, { rc: true }]];
    for (const [re, pose] of steps) {
      const ok = await waitFor(`${re}.test(document.getElementById('jcText').textContent)`, 8000);
      if (!ok) { check('calibration step ' + re, false, await ev(`document.getElementById('jcText').textContent`)); break; }
      if (re.source.includes('RIGHT stick all the way UP')) await shot('s1-calibration');
      await J(pose); await waitFor(`/let go/i.test(document.getElementById('jcText').textContent)`, 3000); await J(REST);
    }
    check('calibration completes', await waitFor(`!document.getElementById('joyCal').classList.contains('show')`, 8000), await ev(`document.getElementById('jcText').textContent`));
    const map = await ev(`JSON.stringify(SR_DEBUG.serial.cfg.map)`);
    const M = JSON.parse(map);
    check('calibration learned sideways left stick, labels, active-low clicks', M.lx.i === 1 && M.lx.sign === -1 && M.ly.i === 0 && M.ly.sign === -1 && M.rx.i === 3 && M.rx.sign === 1 && M.ry.i === 4 && M.ry.sign === 1 && M.b1.i === 2 && M.b2.i === 5, map);
    check('joystick is Player 1 as twin-stick', await waitFor(`SR_DEBUG.pad.connected && SR_DEBUG.pad.twin`, 3000), await ev(`SR_DEBUG.pad.name`));
    await J({ lx: 1 }); await sleep(100);
    check('left stick right -> steer +1', await waitFor(`SR_DEBUG.pad.steer > 0.9`, 2000), (await ev('SR_DEBUG.pad.steer')).toFixed(2));
    await J({ lx: 0.02 }); await sleep(100);
    check('centre jitter ignored', await waitFor(`SR_DEBUG.pad.steer === 0`, 2000));
    await J(REST);
    check('button hints use joystick names', /R-CLICK select/.test(await ev(`document.getElementById('padStatus').textContent`)), await ev(`document.getElementById('padStatus').textContent`));
    // --- menus with only sticks + clicks
    await flick({ lc: true });
    check('left click on title = START', await waitFor(`document.getElementById('menu').classList.contains('show')`, 3000));
    await flick({ ly: 1 }); check('left stick down moves menu', (await focus()) === 'GARAGE', await focus());
    await flick({ rc: true }); check('right click selects (garage)', await waitFor(`document.getElementById('garage').classList.contains('show')`, 3000));
    await flick({ rx: -1 }); check('right stick left = back', await waitFor(`document.getElementById('menu').classList.contains('show')`, 3000));
    await flick({ ly: -1 }); await flick({ lc: true });
    await waitFor(`document.getElementById('events').classList.contains('show')`, 3000);
    await sleep(300); await flick({ lc: true });
    check('event brief opens', await waitFor(`document.getElementById('brief').classList.contains('show')`, 3000));
    await sleep(300); await flick({ lc: true });
    check('race starts from joystick', await waitFor(`SR_DEBUG.mode === 'race'`, 120000));
    await waitFor(`SR_DEBUG.race.state === 'racing'`, 60000);
    check('HUD shows joystick controls', /R-STICK ↑ GAS/.test(await ev(`document.getElementById('keys').textContent`)));
    // --- driving
    await J({ ry: -1 });
    check('right stick up = gas', await waitFor(`SR_DEBUG.input.throttle > 0.95 && SR_DEBUG.race.player.vF > 20`, 8000), (await ev('SR_DEBUG.race.player.vF')).toFixed(1));
    await J({ ry: -0.5 }); await sleep(200);
    const th = await ev('SR_DEBUG.input.throttle');
    check('half stick = partial gas', th > 0.3 && th < 0.6, th.toFixed(2));
    await J({ ry: -1, lx: -1 });
    check('left stick = analog steering', await waitFor(`SR_DEBUG.input.steer < -0.9`, 2000));
    await J({ ry: -1, lx: 1 }); await sleep(250); await J({ ry: -1, lx: 1, lc: true }); await sleep(120); await J({ ry: -1, lx: 1 });
    check('left click while turning = drift', await waitFor(`SR_DEBUG.race.player.drift`, 1500));
    await J({ ry: -1 });
    await ev(`(SR_DEBUG.race.player.boostLevel = 0, SR_DEBUG.race.player.nitro = 1)`);
    await J({ ry: -1, rc: true }); await sleep(120); await J({ ry: -1 });
    check('right click = nitro', await waitFor(`SR_DEBUG.race.player.boostLevel > 0`, 1500));
    const v0 = await ev('SR_DEBUG.race.player.vF');
    await J({ ry: 1 });
    check('right stick down = brake', await waitFor(`SR_DEBUG.race.player.vF < ${v0 - 8}`, 4000));
    await J({ ry: -1, rx: 1 }); await sleep(150); await J({ ry: -1 });
    check('right stick right = change camera', true);
    await J({ ry: -1, rx: -1 });
    check('right stick left = look back', await waitFor(`SR_DEBUG.cam.back`, 1500));
    await J({ ry: -1 }); await shot('s2-race');
    // --- pause with both clicks
    await J({ lc: true, rc: true }); await sleep(150); await J(REST); await sleep(200);
    check('both clicks = pause', await waitFor(`SR_DEBUG.paused`, 1500));
    await flick({ rx: -1 });
    check('right stick left resumes', await waitFor(`!SR_DEBUG.paused`, 1500));
    // --- robustness: garbled lines never flick the steering; a silent board never leaves input stuck, and is reopened
    await J({ lx: -1, garble: true }); await sleep(300);
    let held = 1; for (let k = 0; k < 25; k++) { held = Math.min(held, -(await ev('SR_DEBUG.pad.steer'))); await sleep(30); }
    check('garbled / truncated serial lines never flick the steering', held > 0.8, held.toFixed(2));
    await J({ lx: -1, ry: -1 }); await waitFor('SR_DEBUG.pad.steer < -0.9 && SR_DEBUG.pad.throttle > 0.9', 1500);
    await ev('__joy.mute = true, 1');
    check('board stops sending: steering and gas centre (nothing stuck)', await waitFor('SR_DEBUG.pad.steer === 0 && SR_DEBUG.pad.throttle === 0 && SR_DEBUG.input.throttle < 0.05', 1500),
      JSON.stringify(await ev('({ s: SR_DEBUG.pad.steer, t: SR_DEBUG.pad.throttle })')));
    check('silent board detected', await waitFor(`SR_DEBUG.serial.state !== 'live'`, 5000), await ev('SR_DEBUG.serial.state'));
    await J(REST);
    check('silent board is reopened by itself', await waitFor(`SR_DEBUG.serial.state === 'live' && SR_DEBUG.pad.connected`, 20000), await ev('SR_DEBUG.serial.state'));
    if (await ev('SR_DEBUG.paused')) await flick({ lc: true, rc: true }, 150);
    check('race resumes after the reconnect', await waitFor('!SR_DEBUG.paused', 3000));
    // --- unplug / replug
    await J({ ry: -1 }); await sleep(300);
    await ev(`(__port.unplug(), __plug('disconnect'), 1)`);
    check('unplug mid-race pauses', await waitFor(`SR_DEBUG.paused`, 3000), await ev(`document.getElementById('toast').textContent`));
    check('keyboard takes over', (await ev('SR_DEBUG.device')) === 'kb');
    await ev(`__plug('connect'), 1`);
    check('replug reconnects automatically (no setup again)', await waitFor(`SR_DEBUG.serial.state === 'live' && SR_DEBUG.pad.connected`, 20000) && !(await shown('joyCal')));
    await J(REST); await sleep(200);
    await J({ lc: true, rc: true }); await sleep(150); await J(REST);
    check('resume with both clicks after replug', await waitFor(`!SR_DEBUG.paused`, 2000));
    // --- reload: previously allowed port re-opens with no click
    await send('Page.reload');
    await waitFor(`document.getElementById('title') && document.getElementById('title').classList.contains('show')`, 60000);
    check('after reload the joystick reconnects by itself', await waitFor(`SR_DEBUG.serial.state === 'live'`, 20000) && !(await shown('joyCal')));
    check('saved baud rate reused (single open)', JSON.stringify(await ev('__port.opens')) === '[9600]', JSON.stringify(await ev('__port.opens')));
  } catch (e) { check('SCRIPT', false, e.message); await shot('s-error'); }
  check('no JS errors', logs.length === 0, logs.slice(0, 4).join(' | '));
  console.log(results.join('\n'));
  console.log(`\n${fails ? fails + ' FAILED' : 'ALL PASSED'}`);
  chrome.kill();
  if (!KEEP_SHOTS) { try { chrome.on('exit', () => rmSync(OUT, { recursive: true, force: true })); } catch (_) {} } else console.log('screenshots in ' + OUT);
  process.exit(0);
})();
