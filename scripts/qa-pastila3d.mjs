// 3D QA для /games/pastila3d/ (headless Chrome + CDP)
// Запуск: pnpm build && node scripts/qa-pastila3d.mjs

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = 'dist';
const OUT = 'qa-out/pastila3d';
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const HTTP_PORT = 8124;
const PORT = 9353;
fs.mkdirSync(OUT, { recursive: true });

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  let p = decodeURIComponent(u.pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(path.normalize(ROOT)) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(HTTP_PORT, '127.0.0.1', r));

const proc = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, '--window-size=1280,720',
  '--no-first-run', '--no-default-browser-check', '--mute-audio', '--hide-scrollbars',
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  `--user-data-dir=${process.env.TEMP || '.'}/pastila3d-prof`, 'about:blank',
], { stdio: 'ignore' });

const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws = null;
const finish = () => {
  try { ws && ws.close(); } catch {}
  try { server.close(); } catch {}
  try { proc.kill(); } catch {}
};

let list = null;
for (let i = 0; i < 40; i++) {
  await sleep(300);
  try { list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (list.find(t => t.type === 'page')) break; } catch {}
}
const page = list && list.find(t => t.type === 'page');
if (!page) { console.error('No Chrome page'); finish(); process.exit(1); }
ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const errors = [];
ws.onmessage = ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
  if (m.method === 'Runtime.exceptionThrown') {
    const d = m.params.exceptionDetails;
    errors.push('EXCEPTION: ' + (d.exception?.description || d.text || '').slice(0, 400));
  }
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
    errors.push('CONSOLE: ' + (m.params.args || []).map(a => a.value ?? '').join(' ').slice(0, 400));
  }
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
    errors.push('LOG: ' + m.params.entry.text + ' ' + (m.params.entry.url || ''));
  }
};
await new Promise(r => ws.onopen = r);
const send = (method, params = {}) => new Promise(res => {
  const i = ++id;
  pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
});
const evalJS = async expr => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error('eval failed: ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text));
  return r.result?.result?.value;
};
const shot = async name => {
  const s = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(`${OUT}/${name}.png`, Buffer.from(s.result.data, 'base64'));
};
const checks = [];
const check = (name, ok, extra = '') => {
  checks.push({ name, ok: !!ok });
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== '' ? ' — ' + JSON.stringify(extra) : ''));
};

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `http://127.0.0.1:${HTTP_PORT}/games/pastila3d/?qa=${Date.now()}` });
  let loaded = false;
  for (let i = 0; i < 80; i++) {
    await sleep(250);
    if (await evalJS('!!window.__dbg3d')) { loaded = true; break; }
  }
  check('3D scene booted (__dbg3d)', loaded);
  const canvasSize = await evalJS('(() => { const c = document.getElementById("game3d-canvas"); const r = c.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; })()');
  check('canvas fills 16:9 area', canvasSize.w > 600 && canvasSize.h > 300, canvasSize);
  await shot('01_start');

  await evalJS('__dbg3d.start(); true');
  await sleep(400);
  check('game started', await evalJS('__dbg3d.isStarted() === true'));

  const hud = await evalJS('(() => ({ chips: document.querySelectorAll("#game3d-hud .game3d-chip").length, money: document.querySelector("#game3d-hud .game3d-chip[data-key=money] .val")?.textContent }))()');
  check('HUD shows 8 resource chips with money 50', hud.chips === 8 && hud.money === '50', hud);
  await evalJS('__dbg3d.add("apples", 2); true');
  const hud2 = await evalJS('document.querySelector("#game3d-hud .game3d-chip[data-key=apples] .val")?.textContent');
  check('HUD updates when resources change', hud2 === '2', hud2);

  // ходьба вперёд
  const before = await evalJS('({ x: __dbg3d.player.x, z: __dbg3d.player.z })');
  await evalJS('__dbg3d.teleport(0, 12, 0); __dbg3d.setKey("w", true); true');
  let moved = false;
  for (let i = 0; i < 20; i++) {
    await sleep(200);
    if ((await evalJS('__dbg3d.player.z')) < 11) { moved = true; break; }
  }
  await evalJS('__dbg3d.setKey("w", false); true');
  const after = await evalJS('({ x: __dbg3d.player.x, z: __dbg3d.player.z })');
  check('W moves the player forward', moved, { before, after });
  await shot('02_walk');

  // коллизия: идём в стену мукомольни
  await evalJS('__dbg3d.teleport(0, -18, 0); __dbg3d.setKey("w", true); true');
  await sleep(1400);
  await evalJS('__dbg3d.setKey("w", false); true');
  const wall = await evalJS('({ z: __dbg3d.player.z, hit: __dbg3d.hitAt(0, -26) })');
  check('mill wall blocks the player', wall.z > -21.6 && wall.hit.includes('mill'), wall);
  await shot('03_mill');

  // прыжок и гравитация
  await evalJS('__dbg3d.teleport(0, 0, 0); __dbg3d.setKey(" ", true); true');
  await sleep(200);
  const jumpY = await evalJS('__dbg3d.player.y');
  await evalJS('__dbg3d.setKey(" ", false); true');
  let landY = -1;
  for (let i = 0; i < 20; i++) {
    await sleep(200);
    landY = await evalJS('__dbg3d.player.y');
    if (landY === 0) break;
  }
  check('space jumps and gravity lands', jumpY > 0.2 && landY === 0, { jumpY, landY });

  // подсказка взаимодействия у двери мукомольни
  await evalJS('__dbg3d.teleport(0, -18, 0); __dbg3d.setLook(0, 0); true');
  await sleep(350);
  const nearPrompt = await evalJS('__dbg3d.prompt()');
  check('door prompt appears when aiming at the mill', nearPrompt === 'Мукомольня', nearPrompt);
  await shot('04_door_prompt');
  // вход в мукомольню и выход
  await evalJS('__dbg3d.interact(); true');
  await sleep(700);
  check('entered the mill interior', (await evalJS('__dbg3d.inside()')) === 'mill');
  const insideToast = await evalJS('document.getElementById("game3d-toast")?.textContent || ""');
  check('entering shows the interior toast', /Внутри/.test(insideToast), insideToast);
  await shot('04_mill_inside');
  await evalJS('__dbg3d.setLook(Math.PI, 0); true');
  await sleep(350);
  const exitPrompt = await evalJS('__dbg3d.prompt()');
  check('exit door prompt inside the mill', exitPrompt === 'Выйти во двор', exitPrompt);
  await evalJS('__dbg3d.interact(); true');
  await sleep(700);
  check('exited back to the yard', (await evalJS('__dbg3d.inside()')) === null);

  // вход в мануфактуру и пекарню
  await evalJS('__dbg3d.teleport(-28, -13, 0); __dbg3d.setLook(0, 0); true');
  await sleep(350);
  await evalJS('__dbg3d.interact(); true');
  await sleep(700);
  check('entered the manufactory interior', (await evalJS('__dbg3d.inside()')) === 'manufacture');
  await shot('05_manufactory_inside');
  await evalJS('__dbg3d.exit(); true');
  await sleep(700);
  await evalJS('__dbg3d.teleport(27, -13, 0); __dbg3d.setLook(0, 0); true');
  await sleep(350);
  await evalJS('__dbg3d.interact(); true');
  await sleep(700);
  check('entered the bakery interior', (await evalJS('__dbg3d.inside()')) === 'bakery');
  await shot('06_bakery_inside');
  await evalJS('__dbg3d.exit(); true');
  await sleep(700);

  // поворот и вид на пекарню
  await evalJS('__dbg3d.teleport(14, -8, -0.9); true');
  await sleep(250);
  await shot('05_bakery_view');

  // лавка улучшений и трава
  await evalJS('__dbg3d.teleport(14, 20, 0); true');
  await sleep(250);
  await shot('06_shop');
  await evalJS('__dbg3d.teleport(-30, 22, 0.5); true');
  await sleep(250);
  await shot('07_orchard');

  // мобильный вид
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: true });
  await send('Page.navigate', { url: `http://127.0.0.1:${HTTP_PORT}/games/pastila3d/?mobile=${Date.now()}` });
  for (let i = 0; i < 80; i++) {
    await sleep(250);
    if (await evalJS('!!window.__dbg3d')) break;
  }
  await evalJS('__dbg3d.start(); true');
  await sleep(300);
  const mSize = await evalJS('(() => { const r = document.getElementById("game3d-canvas").getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; })()');
  check('mobile canvas fits viewport', mSize.w <= 844 && mSize.h <= 390, mSize);
  await shot('05_mobile');

  console.log('\n=== ERRORS (' + errors.length + ') ===');
  for (const e of errors) console.log(e);
  const failed = checks.filter(c => !c.ok);
  console.log('\n=== SUMMARY: ' + (checks.length - failed.length) + '/' + checks.length + ' passed, errors: ' + errors.length + ' ===');
  finish();
  process.exit(failed.length || errors.length ? 2 : 0);
} catch (e) {
  console.error('QA SCRIPT ERROR:', e);
  console.log('errors:', errors);
  try { await shot('zz_error'); } catch {}
  finish();
  process.exit(1);
}
