// headless_run.mjs -- loads a test page in headless Chrome and prints its
// PASS/FAIL verdict (tests set document.title to PASS or FAIL).
// Usage: node tests/headless_run.mjs <url-path> [timeout-seconds]
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const page = process.argv[2] || 'tests/unit.html';
const TIMEOUT = (+process.argv[3] || 120) * 1000;
// world.html / cars.html are render checks: reaching title READY means they passed
const READY_OK = /world\.html|cars\.html/.test(page);
const prof = mkdtempSync(join(tmpdir(), 'solrush-run-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',
  ['--headless=new', '--remote-debugging-port=9339', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist',
    '--autoplay-policy=no-user-gesture-required', '--window-size=1280,800', `--user-data-dir=${prof}`, 'about:blank'],
  { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pending = new Map(); const logs = [];
function send(method, params = {}) { const i = ++id; ws.send(JSON.stringify({ id: i, method, params })); return new Promise((r, j) => pending.set(i, { r, j })); }
async function ev(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}

let url;
for (let i = 0; i < 50 && !url; i++) {
  try { url = (await (await fetch('http://127.0.0.1:9339/json')).json()).find((x) => x.type === 'page')?.webSocketDebuggerUrl; } catch (_) {}
  if (!url) await sleep(200);
}
if (!url) { console.error('FAIL  no chrome'); chrome.kill(); process.exit(1); }
ws = new WebSocket(url); await new Promise((r) => (ws.onopen = r));
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { const p = pending.get(d.id); pending.delete(d.id); d.error ? p.j(new Error(JSON.stringify(d.error))) : p.r(d.result); }
  if (d.method === 'Runtime.exceptionThrown') logs.push('EXC ' + d.params.exceptionDetails.exception?.description);
  if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') logs.push('error ' + d.params.args.map((a) => a.value ?? a.description).join(' '));
};
await send('Page.enable'); await send('Runtime.enable');
await send('Page.navigate', { url: 'http://localhost:8765/' + page });

const t0 = Date.now();
let title = '';
while (Date.now() - t0 < TIMEOUT) {
  try { title = await ev('document.title'); if (title === 'PASS' || title === 'FAIL' || (READY_OK && title === 'READY')) break; } catch (_) {}
  await sleep(300);
}
if (title !== 'PASS' && title !== 'FAIL' && !(READY_OK && title === 'READY')) { console.log(`FAIL  ${page} (timeout after ${TIMEOUT / 1000}s, title "${title}")`); }
else {
  console.log(`${title}  ${page}`);
  try { const r = await ev('window.RESULTS'); if (Array.isArray(r)) for (const x of r) if (x && x.ok === false) console.log('  FAILED: ' + (x.name || x.id || JSON.stringify(x).slice(0, 120)) + (x.extra ? ' -- ' + x.extra : '')); } catch (_) {}
}
if (logs.length) console.log('  console/exceptions:', logs.slice(0, 6).join(' | ').slice(0, 500));
chrome.kill();
chrome.on('exit', () => { try { rmSync(prof, { recursive: true, force: true }); } catch (_) {} });
process.exit(title === 'PASS' || (READY_OK && title === 'READY') ? 0 : 1);
