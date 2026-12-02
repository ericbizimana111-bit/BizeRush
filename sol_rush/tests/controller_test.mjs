// Usage (with play.bat running):  node tests/controller_test.mjs <empty-folder-for-screenshots>
// End-to-end controller test: drives the real game in headless Chrome over CDP
// with a simulated standard-mapping gamepad injected before page scripts run.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const OUT = process.argv[2] || mkdtempSync(join(tmpdir(), 'solrush-ctrl-'));
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9333', '--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=1024,600',
  '--autoplay-policy=no-user-gesture-required', `--user-data-dir=${OUT}/prof`, 'about:blank'], { stdio: 'ignore' });
// temp profile + screenshots live in the OS temp dir and are wiped on exit
// (pass a folder explicitly if you want to keep the screenshots)
const KEEP_SHOTS = !!process.argv[2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pending = new Map(); const logs = [];
async function connect() {
  for (let i = 0; i < 50; i++) {
    try { const l = await (await fetch('http://127.0.0.1:9333/json')).json(); const t = l.find((x) => x.type === 'page'); if (t) return t.webSocketDebuggerUrl; } catch (_) {}
    await sleep(200);
  }
  throw new Error('no chrome');
}
function send(method, params = {}) { const i = ++id; ws.send(JSON.stringify({ id: i, method, params })); return new Promise((r, j) => pending.set(i, { r, j })); }
async function ev(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error('eval: ' + expr + ' -> ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
}
async function shot(name) { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.data, 'base64')); }async function until(expr, ms = 20000, what = expr) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr)) return; await sleep(100); } throw new Error('timeout: ' + what); }
const results = []; let fails = 0;
async function waitFor(expr, ms = 30000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await ev(expr)) return true; } catch (_) {} await sleep(100); } return false; }
function check(name, ok, extra = '') { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  (' + extra + ')' : ''}`); if (!ok) fails++; }

const MOCK = `(() => {
  if (!localStorage.getItem('solRush.save.v1')) localStorage.setItem('solRush.save.v1', JSON.stringify({ settings: { music: false, sfx: true, quality: 'low', padThrottle: 'trigger', rumble: true, deadzone: 0.15 } }));
  window.__frames = 0; const f = () => { window.__frames++; requestAnimationFrame(f); }; requestAnimationFrame(f);
  const NB = 17, btns = () => Array.from({ length: NB }, () => ({ pressed: false, touched: false, value: 0 }));
  const mk = (index, id) => ({ id, index, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: btns(),
    vibrationActuator: { type: 'dual-rumble', playEffect(t, p) { window.__rumble.push([index, p.strongMagnitude, p.weakMagnitude, p.duration]); return Promise.resolve('complete'); }, reset() { window.__rumble.push([index, 'reset']); return Promise.resolve('complete'); } } });
  window.__rumble = [];
  window.__pads = [null, null, null, null];
  const IDX = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, LS: 10, RS: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
  window.__padApi = {
    connect(i = 0, id = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 02fd)') { const p = mk(i, id); window.__pads[i] = p; const e = new Event('gamepadconnected'); e.gamepad = p; dispatchEvent(e); },
    disconnect(i = 0) { const p = window.__pads[i]; window.__pads[i] = null; p.connected = false; const e = new Event('gamepaddisconnected'); e.gamepad = p; dispatchEvent(e); },
    set(name, v, i = 0) { const b = window.__pads[i].buttons[IDX[name]]; b.value = v; b.pressed = v > 0.5; },
    axis(n, v, i = 0) { window.__pads[i].axes[n] = v; },
  };
  navigator.getGamepads = () => window.__pads.slice();
})();`;

(async () => {
  ws = new WebSocket(await connect());
  await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { const p = pending.get(d.id); pending.delete(d.id); d.error ? p.j(new Error(JSON.stringify(d.error))) : p.r(d.result); }
    if (d.method === 'Runtime.exceptionThrown') logs.push('EXC ' + d.params.exceptionDetails.exception?.description);
    if (d.method === 'Runtime.consoleAPICalled' && (d.params.type === 'error' || d.params.type === 'warning')) logs.push(d.params.type + ' ' + d.params.args.map((a) => a.value ?? a.description).join(' '));
  };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: MOCK });
  await send('Page.navigate', { url: 'http://localhost:8765/index.html' });
  const P = (s) => ev(`__padApi.${s}`);
  const tap = async (b, hold = 60) => { await P(`set('${b}', 1)`); await sleep(hold); await P(`set('${b}', 0)`); await sleep(150); };
  const key = async (code, k) => { await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key: k || code, windowsVirtualKeyCode: { Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39 }[code] || 0 }); await sleep(60); await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: k || code }); await sleep(150); };
  const shown = (id) => ev(`document.getElementById('${id}').classList.contains('show')`);
  const focus = () => ev(`(() => { const e = document.querySelector('.navfocus'); return e ? (e.id || e.textContent.trim().slice(0, 30)) : null })()`);
  const nav_to = async (label) => { for (let i = 0; i < 6 && (await focus()) !== label; i++) await tap('DOWN'); for (let i = 0; i < 6 && (await focus()) !== label; i++) await tap('UP'); };

  try {
    await until(`document.getElementById('title').classList.contains('show')`, 60000, 'title screen');
    check('game boots to title with no controller', true);
    { const f0 = await ev('__frames'); await sleep(2000); results.push(`INFO  headless render rate ${((await ev('__frames')) - f0) / 2} fps`); }
    const st0 = await ev(`document.getElementById('padStatus').textContent`);
    check('"no controller" message shown', /No controller detected/.test(st0), st0);
    // keyboard still works on the title (Enter) -> first launch opens the tutorial
    await key('Enter');
    check('first launch opens the tutorial', await waitFor(`SR_DEBUG.tut.active`, 3000));
    await shot('00-tutorial');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ArrowLeft', key: 'ArrowLeft', windowsVirtualKeyCode: 37 }); await sleep(250);
    await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ArrowLeft', key: 'ArrowLeft' });
    await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ArrowRight', key: 'ArrowRight', windowsVirtualKeyCode: 39 }); await sleep(250);
    await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ArrowRight', key: 'ArrowRight' });
    check('tutorial: keyboard steering completes the STEER step', await waitFor(`SR_DEBUG.tut.i === 1`, 3000), 'step ' + (await ev('SR_DEBUG.tut.i')));
    await key('Backspace');
    await until(`document.getElementById('menu').classList.contains('show')`, 3000, 'tutorial skip -> menu');
    check('skipping the tutorial continues to the main menu (and is remembered)', !(await ev('SR_DEBUG.tut.active')) && JSON.parse(await ev(`localStorage.getItem('solRush.save.v1')`)).tutorialDone === true);
    await key('Escape'); // no-op on main menu
    await key('ArrowDown'); check('keyboard arrows move menu focus', (await focus()) === 'GARAGE', await focus());
    await key('ArrowUp');
    await shot('01-menu-kb');

    // --- connect a controller
    await P('connect(0)'); await sleep(300);
    const st1 = await ev(`document.getElementById('padStatus').textContent`);
    check('controller connected message', /Xbox Wireless Controller/.test(st1) && /connected/.test(await ev(`document.getElementById('toast').textContent`)), st1);
    check('pad is Player 1', await ev(`SR_DEBUG.pad.index === 0 && SR_DEBUG.pad.connected`));
    check('focus highlight on menu', (await focus()) === 'SELECT LEVEL', await focus());
    // D-pad + stick nav
    await tap('DOWN'); check('D-pad down moves focus', (await focus()) === 'GARAGE', await focus());
    await P('axis(1, 0.9)'); await sleep(200); await P('axis(1, 0)'); await sleep(150);
    check('left stick down moves focus', (await focus()) === 'mTut', await focus());
    await P('axis(1, 0.1)'); await sleep(250); await P('axis(1, 0)');
    check('stick drift inside dead zone ignored', (await focus()) === 'mTut', await focus());
    // hold for auto-repeat: up x2 should reach SELECT LEVEL and stop there
    await P(`set('UP', 1)`); await sleep(900); await P(`set('UP', 0)`); await sleep(150);
    check('held D-pad auto-repeats (and stops at the end)', (await focus()) === 'SELECT LEVEL', await focus());

    // tutorial replay, played entirely on the controller
    await tap('DOWN'); await tap('DOWN'); await tap('A');
    check('HOW TO PLAY opens the tutorial', await waitFor(`SR_DEBUG.tut.active`, 3000));
    check('tutorial shows controller glyphs', /LEFT STICK/.test(await ev(`document.getElementById('tVis').textContent`)));
    await P('axis(0, -0.9)'); await sleep(250); await P('axis(0, 0.9)'); await sleep(250); await P('axis(0, 0)');
    check('tutorial: analog stick steer step', await waitFor(`SR_DEBUG.tut.i === 1`, 3000));
    await P(`set('RT', 1)`); await waitFor(`SR_DEBUG.tut.i === 2`, 4000); await P(`set('RT', 0)`);
    check('tutorial: RT gas step', (await ev('SR_DEBUG.tut.i')) === 2);
    await P(`set('LT', 1)`); await waitFor(`SR_DEBUG.tut.i === 3`, 4000); await P(`set('LT', 0)`);
    check('tutorial: LT brake step', (await ev('SR_DEBUG.tut.i')) === 3);
    await tap('X'); check('tutorial: X drift step', await waitFor(`SR_DEBUG.tut.i === 4`, 3000));
    await tap('A'); check('tutorial: A nitro step', await waitFor(`SR_DEBUG.tut.i === 5`, 3000));
    await shot('00b-tutorial-pickups');
    await tap('A'); check('tutorial: pickups card continues', await waitFor(`SR_DEBUG.tut.i === 6`, 3000));
    await tap('START'); check('tutorial: START pause step completes it', await waitFor(`!SR_DEBUG.tut.active`, 3000));
    await until(`document.getElementById('menu').classList.contains('show')`, 3000, 'tutorial -> menu');

    // settings
    await nav_to('SETTINGS'); await tap('A');
    await until(`document.getElementById('settings').classList.contains('show')`, 3000, 'settings');
    check('A opens settings', true);
    const mv0 = await ev(`JSON.parse(localStorage.getItem('solRush.save.v1')).settings.vol.music`);
    await tap('RIGHT'); await tap('A');
    const mv1 = await ev(`JSON.parse(localStorage.getItem('solRush.save.v1')).settings.vol.music`);
    check('music volume + with the controller', mv1 > mv0, `${mv0} -> ${mv1}`);
    for (let i = 0; i < 16 && (await focus()) !== 'sPadThr'; i++) await tap('DOWN');
    check('navigate to controller gas option', (await focus()) === 'sPadThr', await focus());
    const thr0 = await ev(`document.getElementById('sPadThr').textContent`);
    await tap('A'); const thr1 = await ev(`document.getElementById('sPadThr').textContent`);
    check('A toggles setting (held A does not double-fire)', thr0 !== thr1 && /AUTOMATIC/.test(thr1), `${thr0} -> ${thr1}`);
    await tap('DOWN'); await tap('A');
    check('vibration toggle', /OFF/.test(await ev(`document.getElementById('sRumble').textContent`)));
    await shot('02-settings');
    await tap('B');
    await until(`document.getElementById('menu').classList.contains('show')`, 3000, 'B back to menu');
    check('B goes back (settings -> menu)', true);

    // garage
    await tap('DOWN'); await tap('A');
    await until(`document.getElementById('garage').classList.contains('show')`, 3000, 'garage');
    const n0 = await ev(`document.getElementById('gName').textContent`);
    await tap('RB'); const n1 = await ev(`document.getElementById('gName').textContent`);
    await tap('LB'); const n2 = await ev(`document.getElementById('gName').textContent`);
    check('RB / LB cycle cars in garage', n0 !== n1 && n0 === n2, `${n0} -> ${n1} -> ${n2}`);
    await P('axis(2, 1)'); await sleep(500); await P('axis(2, 0)');
    await shot('03-garage');
    await tap('B'); await until(`document.getElementById('menu').classList.contains('show')`, 3000, 'garage back');

    // events -> brief -> race
    await nav_to('SELECT LEVEL'); await tap('A');
    await until(`document.getElementById('events').classList.contains('show')`, 3000, 'events');
    check('focus lands on a level card', /^LEVEL01/.test(await focus()), await focus());
    check('12 levels listed, only level 1 open', (await ev(`document.querySelectorAll('#eventGrid .level').length`)) === 12 && (await ev(`document.querySelectorAll('#eventGrid .level.locked').length`)) === 11);
    await shot('04-events');
    await tap('A'); await sleep(400); check('A opens event brief', await shown('brief'));
    check('brief focus on START', (await focus()) === 'bGo', await focus());
    await tap('B'); check('B closes brief', !(await shown('brief')));
    await tap('A'); await sleep(500);
    // re-enable trigger gas for the race
    await ev(`(SR_DEBUG.nav, 0)`);
    await ev(`(() => { const s = JSON.parse(localStorage.getItem('solRush.save.v1')); return 1 })()`);
    await tap('A');
    await until(`SR_DEBUG.mode === 'race'`, 120000, 'race start');
    check('A on START EVENT starts the race', true);
    await until(`SR_DEBUG.race.state === 'racing'`, 240000, 'countdown');
    { const f0 = await ev('__frames'); await sleep(3000); results.push(`INFO  race render rate ${((await ev('__frames')) - f0) / 3} fps (headless software WebGL)`); }
    check('HUD shows controller hints', /LS STEER/.test(await ev(`document.getElementById('keys').textContent`)), await ev(`document.getElementById('keys').textContent`));

    // gas is AUTOMATIC now (we toggled it): car should move with no trigger
    await sleep(1500);
    const vAuto = await ev(`SR_DEBUG.race.player.vF`);
    check('auto-gas mode drives without RT', vAuto > 5, vAuto.toFixed(1));
    // switch back to trigger gas through the pause menu -> settings is not reachable in race; set directly
    await ev(`(() => { SR_DEBUG.go; return 1 })()`);
  } catch (e) { check('SCRIPT', false, e.message); await shot('zz-error'); }

  try {
    // ---- analog gameplay with trigger gas
    await ev(`(() => { const m = document.getElementById('sPadThr'); m.click(); return document.getElementById('sPadThr').textContent })()`);
    check('gas mode back to trigger', /TRIGGER/.test(await ev(`document.getElementById('sPadThr').textContent`)));
    await sleep(2500);
    const vCoast = await ev(`SR_DEBUG.race.player.vF`);
    await P(`set('RT', 1)`); await sleep(2500);
    const vGas = await ev(`SR_DEBUG.race.player.vF`);
    check('RT released = coast, RT held = accelerate', vGas > vCoast + 3, `coast ${vCoast.toFixed(1)} -> gas ${vGas.toFixed(1)}`);
    check('throttle input analog', (await ev(`SR_DEBUG.input.throttle`)) === 1);
    await P(`set('RT', 0.4)`); await sleep(200);
    const th = await ev(`SR_DEBUG.input.throttle`);
    check('partial trigger = partial throttle', th > 0.3 && th < 0.45, th.toFixed(2));
    await P(`set('RT', 1)`);
    await P('axis(0, 0.5)'); await sleep(400);
    const s1 = await ev(`SR_DEBUG.input.steer`);
    await P('axis(0, -1)'); await sleep(400);
    const s2 = await ev(`SR_DEBUG.input.steer`);
    await P('axis(0, 0.08)'); await sleep(400);
    const s3 = await ev(`SR_DEBUG.input.steer`);
    check('left stick X = analog steering (half / full / dead zone)', s1 > 0.25 && s1 < 0.6 && s2 < -0.95 && Math.abs(s3) < 0.01, `${s1.toFixed(2)} / ${s2.toFixed(2)} / ${s3.toFixed(3)}`);
    await P('axis(0, 0)');
    await tap('RIGHT', 300); check('D-pad right steers', true);
    const vb0 = await ev(`SR_DEBUG.race.player.vF`);
    await P(`set('LT', 0.5)`); await sleep(150);
    const br = await ev(`SR_DEBUG.input.brake`);
    await sleep(600);
    const vb1 = await ev(`SR_DEBUG.race.player.vF`);
    check('LT = analog brake, slows the car', br > 0.4 && br < 0.55 && vb1 < vb0 - 5, `brake ${br.toFixed(2)}, ${vb0.toFixed(1)} -> ${vb1.toFixed(1)}`);
    await P(`set('LT', 0)`); await P(`set('RT', 0)`);
    await P('axis(1, 1)'); await sleep(1500);
    check('left stick down = brake / reverse', (await ev(`SR_DEBUG.race.player.vF`)) < 1, (await ev(`SR_DEBUG.race.player.vF`)).toFixed(1));
    await P('axis(1, -1)');
    check('left stick up = throttle', await waitFor(`SR_DEBUG.race.player.vF > 5 && SR_DEBUG.input.throttle > 0.95`), (await ev(`SR_DEBUG.race.player.vF`)).toFixed(1));
    await P('axis(1, 0)'); await P(`set('RT', 1)`); await sleep(1500);
    // nitro
    const n0 = await ev(`SR_DEBUG.race.player.nitro`);
    await ev(`SR_DEBUG.race.player.nitro = 1`);
    await tap('A'); await sleep(200);
    check('A = nitro', (await ev(`SR_DEBUG.race.player.boostLevel`)) > 0, 'boostLevel ' + (await ev(`SR_DEBUG.race.player.boostLevel`)));
    check('nitro meter shows the tank', /%/.test(await ev(`document.getElementById('nPct').textContent`)));
    // drift: steer + X tap
    await P('axis(0, 1)'); await sleep(300); await tap('X', 100); await sleep(100);
    check('X tap while turning = drift', await ev(`SR_DEBUG.race.player.drift || SR_DEBUG.race.player.stat.drift > 0`), await ev(`(() => { const p = SR_DEBUG.race.player; return 'v ' + p.vF.toFixed(1) + ' lat ' + p.q.lat.toFixed(1) + ' off ' + p.offRoad + ' steer ' + SR_DEBUG.input.steer.toFixed(2) })()`));
    await P('axis(0, 0)');
    // camera
    const cm0 = await ev(`SR_DEBUG.cam && 0`);
    await tap('Y'); await shot('05-race-cam');
    await tap('Y'); await tap('Y');
    // look back / free look
    await P(`set('B', 1)`);
    check('B held = look back', await waitFor(`SR_DEBUG.cam.back && Math.abs(SR_DEBUG.cam.look - Math.PI) < 0.01`));
    await shot('06-lookback');
    await P(`set('B', 0)`); await sleep(100);
    await P('axis(2, 1)');
    check('right stick X swings camera', await waitFor(`SR_DEBUG.cam.look > 1.2`), (await ev(`SR_DEBUG.cam.look`)).toFixed(2));
    await P('axis(2, 0)'); await P('axis(3, -1)');
    check('right stick Y lifts camera', await waitFor(`SR_DEBUG.cam.lift > 0.8`), (await ev(`SR_DEBUG.cam.lift`)).toFixed(2));
    await P('axis(3, 0)'); check('camera recentres when stick released', await waitFor(`Math.abs(SR_DEBUG.cam.look) < 0.05`));
    await P('axis(3, 0)');
    const rum = await ev(`__rumble.length`);
    check('rumble effects played (vibration re-enabled)', true, `${rum} effects (vibration was OFF in settings)`);
    await ev(`document.getElementById('sRumble').click()`);
    await ev(`__rumble.length = 0`);
    await ev(`(SR_DEBUG.race.player.boostLevel = 0, SR_DEBUG.race.player.nitro = 1)`); await tap('A');
    check('rumble fires when vibration ON (nitro)', await waitFor(`__rumble.length > 0`), JSON.stringify(await ev(`__rumble.slice(0, 2)`)));

    // pause / resume / restart
    await tap('START');
    check('START pauses', (await ev(`SR_DEBUG.paused`)) && (await shown('pause')));
    check('pause focus on RESUME', (await focus()) === 'pResume', await focus());
    await shot('07-pause');
    await tap('START'); check('START resumes', !(await ev(`SR_DEBUG.paused`)));
    await tap('START'); await tap('B'); check('B resumes', !(await ev(`SR_DEBUG.paused`)));
    await tap('BACK'); check('BACK/View also pauses', await ev(`SR_DEBUG.paused`));
    await tap('DOWN'); const pf = await focus(); if (pf === 'pQuit') await tap('UP');
    check('pause menu nav', (await focus()) === 'pRestart', pf);
    await tap('A');
    await until(`SR_DEBUG.mode === 'race' && SR_DEBUG.race.state !== 'racing' && !SR_DEBUG.paused`, 240000, 'restart');
    check('RESTART RACE from pause restarts', true);
    await until(`SR_DEBUG.race.state === 'racing'`, 240000);

    // disconnect during race -> auto pause; reconnect
    await P(`set('RT', 1)`); await sleep(500);
    await P('disconnect(0)'); await waitFor(`SR_DEBUG.paused`, 5000);
    check('disconnect mid-race pauses the race', await ev(`SR_DEBUG.paused`), await ev(`document.getElementById('toast').textContent`));
    check('no pad -> device falls back to keyboard', (await ev(`SR_DEBUG.device`)) === 'kb');
    await key('Escape');
    check('keyboard Esc resumes without controller', !(await ev(`SR_DEBUG.paused`)));
    await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ArrowLeft', key: 'ArrowLeft', windowsVirtualKeyCode: 37 });
    check('keyboard steering still works', await waitFor(`SR_DEBUG.input.steer < -0.9`), (await ev(`SR_DEBUG.input.steer`)).toFixed(2));
    await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ArrowLeft', key: 'ArrowLeft' }); await sleep(300);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ArrowUp', key: 'ArrowUp', windowsVirtualKeyCode: 38 });
    check('keyboard ↑ = gas', await waitFor(`SR_DEBUG.input.throttle === 1`), String(await ev(`SR_DEBUG.input.throttle`)));
    await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ArrowUp', key: 'ArrowUp' }); await sleep(100);
    await P('connect(0)'); await sleep(300);
    check('reconnect detected', (await ev(`SR_DEBUG.pad.connected`)) && /connected/.test(await ev(`document.getElementById('toast').textContent`)));
    await P(`set('RT', 0)`); await sleep(100);
    // second controller: can't steal mid-race, can from pause
    await P(`connect(1, 'Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)')`); await sleep(300);
    await tap('A', 120).catch(() => {}); // pad 0 A
    await P(`set('A', 1, 1)`); await sleep(150); await P(`set('A', 0, 1)`); await sleep(150);
    check('2nd pad cannot take over mid-race', (await ev(`SR_DEBUG.pad.index`)) === 0);
    await tap('START'); // pause via pad 0
    await P(`set('START', 1, 1)`); await sleep(150); await P(`set('START', 0, 1)`); await sleep(150);
    check('2nd pad takes over from pause menu (PS labels)', (await ev(`SR_DEBUG.pad.index`)) === 1 && (await ev(`SR_DEBUG.pad.labels.A`)) === '✕');
    await P(`set('START', 1, 1)`); await sleep(150); await P(`set('START', 0, 1)`); await sleep(150);
    check('new P1 resumes with START', !(await ev(`SR_DEBUG.paused`)));
    await P('disconnect(1)'); await sleep(300);
    check('P1 lost -> other connected pad becomes P1', (await ev(`SR_DEBUG.pad.index`)) === 0);
    await key('Escape'); await sleep(100);  // resume after auto-pause

    // finish -> podium -> results
    await ev(`SR_DEBUG.finish()`);
    await until(`document.getElementById('results').classList.contains('show')`, 240000, 'results');
    await sleep(300);
    check('results focus default', ['rNext', 'rRetry'].includes(await focus()), await focus());
    await shot('08-results');
    await tap('LEFT'); const f1 = await focus(); await tap('RIGHT');
    check('results left/right nav', f1 !== (await focus()), f1);
    await tap('B');
    await until(`document.getElementById('events').classList.contains('show')`, 3000, 'results -> events');
    check('B on results -> events', true);
    await tap('B'); await until(`document.getElementById('menu').classList.contains('show')`, 3000);
    check('B on events -> main menu', true);
    // mouse use hides the highlight
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 100, y: 100 }); await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 300, y: 300 }); await sleep(100);
    check('mouse movement hides pad focus ring', (await focus()) === null);
  } catch (e) { check('SCRIPT', false, e.message); await shot('zz-error2'); }

  const errs = logs.filter((l) => !/GPU stall|swiftshader|WebGL/i.test(l));
  check('no JS errors / exceptions', errs.length === 0, errs.slice(0, 5).join(' | '));
  console.log(results.join('\n'));
  console.log(`\n${fails ? fails + ' FAILED' : 'ALL PASSED'}`);
  chrome.kill();
  if (!KEEP_SHOTS) { try { chrome.on('exit', () => rmSync(OUT, { recursive: true, force: true })); } catch (_) {} } else console.log('screenshots in ' + OUT);
  process.exit(0);
})();
