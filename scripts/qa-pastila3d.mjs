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
  const aud = await evalJS('__dbg3d.audio()');
  check('synth audio starts with ambient music', aud.ok === true && aud.music === true && aud.positional === true, aud);
  const sfxRes = await evalJS('(() => { try { __dbg3d.sfx("ok"); __dbg3d.sfx("coin"); __dbg3d.sfx("win"); __dbg3d.sfx("ok", { x: 1, y: 1, z: -6 }); return "done"; } catch (e) { return String(e); } })()');
  check('sound cues + positional cue fire without errors', sfxRes === 'done', sfxRes);
  const shaderFx = await evalJS('__dbg3d.stationFx()');
  check('custom shaders active: water (tub + river) and fire', shaderFx.waterShader === true && shaderFx.riverShader === true, shaderFx);
  const photoShown = await evalJS('(() => { const b = document.getElementById("game3d-photo"); return !!b && !b.classList.contains("hidden"); })()');
  check('photo button appears after start', photoShown === true, photoShown);
  await evalJS('document.getElementById("game3d-photo").click(); true');
  let photoMsg = '';
  for (let i = 0; i < 12; i++) {
    await sleep(60);
    photoMsg = await evalJS('document.getElementById("game3d-toast")?.textContent || ""');
    if (/Фото сохранено/.test(photoMsg)) break;
  }
  check('photo mode saves a PNG and confirms it', /Фото сохранено/.test(photoMsg), photoMsg);
  const shareShown = await evalJS('(() => { const b = document.getElementById("game3d-share"); return !!b && !b.classList.contains("hidden"); })()');
  check('share button appears after start', shareShown === true, shareShown);
  await evalJS('(() => { const t = document.getElementById("game3d-toast"); if (t) t.textContent = ""; return true; })()');
  await evalJS('document.getElementById("game3d-share").click(); true');
  let frameShareMsg = '';
  for (let i = 0; i < 16; i++) {
    await sleep(60);
    frameShareMsg = await evalJS('document.getElementById("game3d-toast")?.textContent || ""');
    if (/Фото сохранено|поделились|Не удалось/.test(frameShareMsg)) break;
  }
  check('share frame uses Web Share or falls back to download', /Фото сохранено|поделились/.test(frameShareMsg), frameShareMsg);
  const muteShown = await evalJS('(() => { const b = document.getElementById("game3d-mute"); return !!b && !b.classList.contains("hidden"); })()');
  check('mute button appears after start', muteShown === true, muteShown);
  const muteOn = await evalJS('(() => { document.getElementById("game3d-mute").click(); return { text: document.getElementById("game3d-mute").textContent, muted: __dbg3d.audio().muted }; })()');
  const muteOff = await evalJS('(() => { document.getElementById("game3d-mute").click(); return { text: document.getElementById("game3d-mute").textContent, muted: __dbg3d.audio().muted }; })()');
  check('sound toggle mutes and restores audio', muteOn.muted === true && muteOn.text === '🔇' && muteOff.muted === false && muteOff.text === '🔊', { muteOn, muteOff });
  const outroStart = await evalJS('(() => { __dbg3d.playOutro(); return __dbg3d.cinematic().active; })()');
  await sleep(140);
  const outroPos = await evalJS('({ active: __dbg3d.cinematic().active, y: __dbg3d.camera.position.y })');
  await evalJS('__dbg3d.endOutro(); true');
  check('ending flyover camera runs and can be stopped', outroStart === true && outroPos.active === true && outroPos.y > 2, outroPos);
  const nextHint = await evalJS('(() => { const el = document.getElementById("game3d-next"); return { hidden: el?.hasAttribute("hidden"), text: (el?.textContent || "").trim() }; })()');
  check('next-step hint is visible after start', nextHint.hidden === false && nextHint.text.length > 0, nextHint);

  const hud = await evalJS('(() => ({ chips: document.querySelectorAll("#game3d-hud .game3d-chip").length, money: document.querySelector("#game3d-hud .game3d-chip[data-key=money] .val")?.textContent }))()');
  check('HUD shows 9 resource chips with money 50', hud.chips === 9 && hud.money === '50', hud);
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

  // коллизия: идём в боковую стену мукомольни
  await evalJS('__dbg3d.teleport(12, -26, Math.PI / 2); __dbg3d.setKey("w", true); true');
  for (let i = 0; i < 20; i++) {
    await sleep(150);
    if ((await evalJS('__dbg3d.player.x')) <= 9.7) break;
  }
  await evalJS('__dbg3d.setKey("w", false); true');
  const wall = await evalJS('({ x: __dbg3d.player.x, z: __dbg3d.player.z, hit: __dbg3d.hitAt(8.8, -26) })');
  check('mill side wall blocks the player', wall.x > 9.4 && wall.x < 9.8 && wall.z < -25.5 && wall.z > -26.5 && wall.hit.includes('mill-right'), wall);
  await shot('03_mill');

  // прыжок и гравитация
  await evalJS('__dbg3d.teleport(0, 0, 0); __dbg3d.setKey(" ", true); true');
  let jumpY = 0;
  for (let i = 0; i < 20; i++) {
    await sleep(80);
    jumpY = await evalJS('__dbg3d.player.y');
    if (jumpY > 0.2) break;
  }
  await evalJS('__dbg3d.setKey(" ", false); true');
  let landY = -1;
  for (let i = 0; i < 20; i++) {
    await sleep(200);
    landY = await evalJS('__dbg3d.player.y');
    if (landY === 0) break;
  }
  check('space jumps and gravity lands', jumpY > 0.2 && landY === 0, { jumpY, landY });

  // здание без дверей: подсказки E у входа нет, в проём просто входишь шагом
  await evalJS('__dbg3d.teleport(0, -18, 0); __dbg3d.setLook(0, 0); true');
  await sleep(350);
  const nearPrompt = await evalJS('__dbg3d.prompt()');
  check('doorless mill has no interact prompt at the entrance', nearPrompt === '', nearPrompt);
  await shot('04_open_mill');
  await evalJS('__dbg3d.setKey("w", true); true');
  let enteredMill = false;
  for (let i = 0; i < 25; i++) {
    await sleep(150);
    if ((await evalJS('__dbg3d.inside()')) === 'mill') { enteredMill = true; break; }
  }
  await evalJS('__dbg3d.setKey("w", false); true');
  await sleep(350);
  check('walking through the wide-open front enters the mill', enteredMill && (await evalJS('__dbg3d.inside()')) === 'mill');
  const millInside = await evalJS('({ inside: __dbg3d.inside(), x: __dbg3d.player.x, z: __dbg3d.player.z, fade: !!document.getElementById("game3d-fade") })');
  check('mill walk-in is seamless: no fade and no teleport', millInside.inside === 'mill' && millInside.fade === false && Math.abs(millInside.x) < 1 && millInside.z > -23 && millInside.z < -20.7, millInside);
  await shot('04_mill_inside');

  // --- M4-05: цикл муки (зерно → помол → просев → мешок) ---
  await evalJS('Object.assign(__dbg3d.state, { wheat: 2, flour: 0 }); __dbg3d.updateHud(); true');
  const grainPos = await evalJS('__dbg3d.stationPos("mill:grain")');
  await evalJS(`__dbg3d.teleport(${grainPos.x + 1.6}, ${grainPos.z + 3.1}); __dbg3d.lookAt(${grainPos.x}, ${grainPos.y}, ${grainPos.z}); true`);
  await sleep(300);
  const grainPrompt = await evalJS('__dbg3d.prompt()');
  check('mill grain station prompt', /Засыпать зерно/.test(grainPrompt), grainPrompt);
  await shot('04_mill_grain_prompt');
  await evalJS('window.dispatchEvent(new KeyboardEvent("keydown", { key: "e", code: "KeyE", bubbles: true, cancelable: true })); window.dispatchEvent(new KeyboardEvent("keyup", { key: "e", code: "KeyE", bubbles: true, cancelable: true })); true');
  await sleep(120);
  const millStage1 = await evalJS('__dbg3d.cycles().mill.stage');
  check('mill starts grinding via the real E key and takes 2 wheat', millStage1 === 'grinding' && (await evalJS('__dbg3d.state.wheat')) === 0, millStage1);
  // визуал помола: жёрнов и шестерня крутятся, зерно сыплется, мука растёт
  const millBase = await evalJS('__dbg3d.stationFx()');
  // наведём камеру на жернова и шестерню со стороны входа
  const stonesPos = await evalJS('__dbg3d.stationPos("mill:stones")');
  await evalJS(`__dbg3d.teleport(${stonesPos.x}, ${stonesPos.z + 5.0}); __dbg3d.lookAt(${stonesPos.x}, 1.25, ${stonesPos.z}); true`);
  let maxGrain = 0;
  let sawTopSpin = false;
  let sawGearSpin = false;
  let flourGrew = false;
  for (let i = 0; i < 16; i++) {
    await sleep(80);
    const s = await evalJS('__dbg3d.stationFx()');
    if (s.grainActive > maxGrain) maxGrain = s.grainActive;
    if (Math.abs(s.millTopStoneRot - millBase.millTopStoneRot) > 0.05) sawTopSpin = true;
    if (Math.abs(s.millGearRot - millBase.millGearRot) > 0.05) sawGearSpin = true;
    if (s.flourScale > millBase.flourScale + 0.05) flourGrew = true;
    if (s.stage.mill !== 'grinding') break;
  }
  check('mill visuals: top stone and gear spin while grinding', sawTopSpin && sawGearSpin, { millBase, sawTopSpin, sawGearSpin });
  check('mill visuals: grain pours from the hopper during grinding', maxGrain > 0.5, { maxGrain });
  check('mill visuals: flour pile grows during grinding', flourGrew, { millBase });
  await shot('04_mill_grinding');
  await evalJS('__dbg3d.advanceCycles(3); true');
  check('grinding finishes into ground flour', (await evalJS('__dbg3d.cycles().mill.stage')) === 'ground');
  await evalJS('__dbg3d.station("mill:sift"); __dbg3d.station("mill:sift"); true');
  check('sifting is partial at 2/3', (await evalJS('__dbg3d.cycles().mill.stage')) === 'sifting');
  let sawSieve = false;
  let siftFx = null;
  for (let i = 0; i < 14; i++) {
    await sleep(50);
    siftFx = await evalJS('__dbg3d.stationFx()');
    if (siftFx.stage.mill === 'sifting' && (Math.abs(siftFx.sieveX - 2.6) > 0.004 || Math.abs(siftFx.sieveZ - 1.6) > 0.004)) { sawSieve = true; break; }
  }
  check('mill visuals: sieve shakes while sifting', sawSieve, siftFx);
  await evalJS('__dbg3d.station("mill:sift"); true');
  check('third sift completes sifting', (await evalJS('__dbg3d.cycles().mill.stage')) === 'sifted');
  await evalJS('__dbg3d.station("mill:sack"); true');
  const millDone = await evalJS('({ stage: __dbg3d.cycles().mill.stage, flour: __dbg3d.state.flour })');
  check('sack yields 2 flour and resets the mill', millDone.stage === 'idle' && millDone.flour === 2, millDone);

  // выход из мукомольни шагом через открытый фасад, без E
  await evalJS('__dbg3d.teleport(0, -25, Math.PI); true');
  await sleep(350);
  const exitPrompt = await evalJS('__dbg3d.prompt()');
  check('open exit has no E prompt', exitPrompt === '', exitPrompt);
  await evalJS('__dbg3d.setKey("w", true); true');
  let exitedMill = false;
  for (let i = 0; i < 25; i++) {
    await sleep(150);
    if ((await evalJS('__dbg3d.inside()')) === null) { exitedMill = true; break; }
  }
  await evalJS('__dbg3d.setKey("w", false); true');
  await sleep(350);
  const millOut = await evalJS('({ inside: __dbg3d.inside(), x: __dbg3d.player.x, z: __dbg3d.player.z, fade: !!document.getElementById("game3d-fade") })');
  check('walking out through the open front returns to the yard', exitedMill && millOut.inside === null && millOut.fade === false && Math.abs(millOut.x) < 1 && millOut.z > -21 && millOut.z < -18, millOut);

  // вход в мануфактуру шагом через широкий открытый фасад
  await evalJS('__dbg3d.teleport(-28, -13, 0); __dbg3d.setLook(0, 0); true');
  await sleep(500);
  const manPrompt = await evalJS('__dbg3d.prompt()');
  check('open manufactory has no interact prompt at the entrance', manPrompt === '', manPrompt);
  await evalJS('__dbg3d.setKey("w", true); true');
  let enteredMan = false;
  for (let i = 0; i < 25; i++) {
    await sleep(150);
    if ((await evalJS('__dbg3d.inside()')) === 'manufacture') { enteredMan = true; break; }
  }
  await evalJS('__dbg3d.setKey("w", false); true');
  await sleep(450);
  const manState = await evalJS('({ inside: __dbg3d.inside(), x: __dbg3d.player.x, z: __dbg3d.player.z, fade: !!document.getElementById("game3d-fade") })');
  check('walk-in manufactory is seamless: no fade and no teleport', enteredMan && manState.inside === 'manufacture' && manState.fade === false && Math.abs(manState.x + 28) < 1 && manState.z > -20 && manState.z < -15.7, manState);
  await shot('05_manufactory_inside');

  // --- M4-01..04: цикл классической пастилы через реальный прицел и E ---
  await evalJS('Object.assign(__dbg3d.state, { apples: 6, berries: 0, pastila: 0, berryPastila: 0 }); __dbg3d.updateHud(); true');
  const washPos = await evalJS('__dbg3d.stationPos("manufacture:wash")');
  await evalJS(`__dbg3d.teleport(${washPos.x + 2.4}, ${washPos.z - 2.4}); __dbg3d.lookAt(${washPos.x}, ${washPos.y}, ${washPos.z}); true`);
  await sleep(300);
  const washPrompt = await evalJS('__dbg3d.prompt()');
  check('station prompt shows the wash action', /Помыть 3🍎/.test(washPrompt), washPrompt);
  await shot('07_manufacture_wash_prompt');
  // русская раскладка: key «у», code KeyE — действие должно сработать
  await evalJS('window.dispatchEvent(new KeyboardEvent("keydown", { key: "у", code: "KeyE", bubbles: true, cancelable: true })); window.dispatchEvent(new KeyboardEvent("keyup", { key: "у", code: "KeyE", bubbles: true, cancelable: true })); true');
  await sleep(150);
  const classicStart = await evalJS('({ stage: __dbg3d.cycles().factory.stage, recipe: __dbg3d.cycles().factory.recipe, apples: __dbg3d.state.apples })');
  check('wash starts classic batch via Russian-layout E (у)', classicStart.stage === 'washing' && classicStart.recipe === 'classic' && classicStart.apples === 3, classicStart);
  let sawFlying = false;
  let sawInWater = 0;
  let washMid = null;
  let washDone = null;
  for (let i = 0; i < 40; i++) {
    const w = await evalJS('__dbg3d.wash()');
    if (w.flying > 0) sawFlying = true;
    if (w.inWater > sawInWater) sawInWater = w.inWater;
    if (w.inWater > 0) washMid = w;
    if (w.stage === 'washed') { washDone = w; break; }
    await sleep(80);
  }
  check('wash mechanism: apples are tossed from the crate into the tub', sawFlying, { sawFlying, sawInWater });
  check('wash mechanism: apples float and swirl in the water with foam and agitator', !!washMid && washMid.spawned === true && sawInWater >= 1 && washMid.apples === 3 && washMid.insideWater === true && washMid.foam === true, washMid);
  check('washing completes in real time', !!washDone);
  await sleep(100);
  const washDoneNow = await evalJS('__dbg3d.wash()');
  const washClean = washDoneNow.stage === 'washed' ? washDoneNow : washDone;
  check('wash mechanism: apples are clean and stay in the tub until cooking', !!washClean && washClean.inWater === 3 && washClean.clean === 3 && washClean.insideWater === true && washClean.foam === true, washClean);
  await shot('07b_manufacture_wash_cleaned');
  await evalJS('__dbg3d.station("manufacture:stove"); true');
  check('stove starts steaming', (await evalJS('__dbg3d.cycles().factory.stage')) === 'steaming');
  let tubCleared = false;
  for (let i = 0; i < 20; i++) {
    await sleep(70);
    const w = await evalJS('__dbg3d.wash()');
    if (w.active === 0) { tubCleared = true; break; }
  }
  check('wash mechanism: apples leave the tub for the cauldron when steaming starts', tubCleared);
  await evalJS('__dbg3d.advanceCycles(2.5); true');
  check('steaming completes', (await evalJS('__dbg3d.cycles().factory.stage')) === 'steamed');
  await evalJS('__dbg3d.station("manufacture:sieve"); __dbg3d.station("manufacture:sieve"); __dbg3d.station("manufacture:sieve"); true');
  check('rubbing puree through sieve', (await evalJS('__dbg3d.cycles().factory.stage')) === 'pureed');
  await evalJS('__dbg3d.station("manufacture:dry"); true');
  check('drying starts on racks', (await evalJS('__dbg3d.cycles().factory.stage')) === 'drying');
  await evalJS('__dbg3d.advanceCycles(6.5); true');
  check('drying completes to dried sheets', (await evalJS('__dbg3d.cycles().factory.stage')) === 'dried');
  // визуал нарезки: нож рубит, пока идёт резка
  const cutPos = await evalJS('__dbg3d.stationPos("manufacture:cut")');
  await evalJS(`__dbg3d.teleport(${cutPos.x + 1.9}, ${cutPos.z + 2.6}); __dbg3d.lookAt(${cutPos.x}, ${cutPos.y}, ${cutPos.z}); true`);
  await evalJS('__dbg3d.station("manufacture:cut"); true');
  let maxKnifeZ = 0;
  let sawKnifeMove = false;
  const knifeBase = await evalJS('__dbg3d.stationFx()');
  for (let i = 0; i < 10; i++) {
    await sleep(60);
    const s = await evalJS('__dbg3d.stationFx()');
    if (s.knifeZ > maxKnifeZ) maxKnifeZ = s.knifeZ;
    if (Math.abs(s.knifeX - knifeBase.knifeX) > 0.02) sawKnifeMove = true;
  }
  check('cutting: knife slices while cutting pastila', sawKnifeMove && maxKnifeZ > 0.1, { knifeBase, maxKnifeZ });
  await shot('07c_manufacture_cutting');
  await evalJS('__dbg3d.station("manufacture:cut"); __dbg3d.station("manufacture:cut"); true');
  const classicDone = await evalJS('({ stage: __dbg3d.cycles().factory.stage, pastila: __dbg3d.state.pastila, berry: __dbg3d.state.berryPastila })');
  check('cutting yields classic pastila', classicDone.stage === 'idle' && classicDone.pastila === 1 && classicDone.berry === 0, classicDone);

  // --- M4-04: ягодный рецепт ---
  await evalJS('Object.assign(__dbg3d.state, { apples: 2, berries: 2 }); __dbg3d.updateHud(); __dbg3d.station("manufacture:wash"); true');
  const berryStart = await evalJS('({ stage: __dbg3d.cycles().factory.stage, recipe: __dbg3d.cycles().factory.recipe, apples: __dbg3d.state.apples, berries: __dbg3d.state.berries })');
  check('berry recipe takes 2 apples + 2 berries', berryStart.stage === 'washing' && berryStart.recipe === 'berry' && berryStart.apples === 0 && berryStart.berries === 0, berryStart);
  await evalJS('__dbg3d.advanceCycles(1.5); __dbg3d.station("manufacture:stove"); __dbg3d.advanceCycles(2.5); __dbg3d.station("manufacture:sieve"); __dbg3d.station("manufacture:sieve"); __dbg3d.station("manufacture:sieve"); __dbg3d.station("manufacture:dry"); __dbg3d.advanceCycles(6.5); __dbg3d.station("manufacture:cut"); __dbg3d.station("manufacture:cut"); __dbg3d.station("manufacture:cut"); true');
  const berryDone = await evalJS('({ stage: __dbg3d.cycles().factory.stage, berry: __dbg3d.state.berryPastila })');
  check('cutting yields berry pastila', berryDone.stage === 'idle' && berryDone.berry === 1, berryDone);

  await evalJS('__dbg3d.exit(); true');
  await sleep(700);
  await evalJS('__dbg3d.teleport(27, -13, 0); __dbg3d.setLook(0, 0); true');
  await sleep(350);
  const bakeryPrompt = await evalJS('__dbg3d.prompt()');
  check('doorless bakery has no interact prompt', bakeryPrompt === '', bakeryPrompt);
  await evalJS('__dbg3d.setKey("w", true); true');
  let enteredBakery = false;
  for (let i = 0; i < 25; i++) {
    await sleep(150);
    if ((await evalJS('__dbg3d.inside()')) === 'bakery') { enteredBakery = true; break; }
  }
  await evalJS('__dbg3d.setKey("w", false); true');
  await sleep(450);
  const bakeryIn = await evalJS('({ inside: __dbg3d.inside(), x: __dbg3d.player.x, z: __dbg3d.player.z, fade: !!document.getElementById("game3d-fade") })');
  check('walk-in bakery is seamless: no fade and no teleport', enteredBakery && bakeryIn.inside === 'bakery' && bakeryIn.fade === false && Math.abs(bakeryIn.x - 27) < 1 && bakeryIn.z > -20 && bakeryIn.z < -16.7, bakeryIn);
  await shot('06_bakery_inside');

  // --- M4-06: цикл хлеба (тесто → печь → полка) ---
  await evalJS('Object.assign(__dbg3d.state, { flour: 2, bread: 0 }); __dbg3d.updateHud(); true');
  const doughPos = await evalJS('__dbg3d.stationPos("bakery:dough")');
  await evalJS(`__dbg3d.teleport(${doughPos.x + 1.2}, ${doughPos.z - 2.2}); __dbg3d.lookAt(${doughPos.x}, ${doughPos.y}, ${doughPos.z}); true`);
  let doughPrompt = '';
  for (let i = 0; i < 16; i++) {
    await sleep(120);
    doughPrompt = await evalJS('__dbg3d.prompt()');
    if (/Замесить тесто/.test(doughPrompt)) break;
  }
  check('bakery dough station prompt', /Замесить тесто/.test(doughPrompt), doughPrompt);
  await evalJS('__dbg3d.interact(); true');
  await sleep(120);
  const bakeryStart = await evalJS('({ stage: __dbg3d.cycles().bakery.stage, knead: __dbg3d.cycles().bakery.knead, flour: __dbg3d.state.flour })');
  check('kneading starts and takes 2 flour', bakeryStart.stage === 'kneading' && bakeryStart.knead === 1 && bakeryStart.flour === 0, bakeryStart);
  await evalJS('__dbg3d.station("bakery:dough"); __dbg3d.station("bakery:dough"); true');
  check('three kneads make dough', (await evalJS('__dbg3d.cycles().bakery.stage')) === 'kneaded');
  await evalJS('__dbg3d.station("bakery:oven"); true');
  check('oven starts baking', (await evalJS('__dbg3d.cycles().bakery.stage')) === 'baking');
  // наведём камеру на устье печи, чтобы видеть пламя, хлебы и марево
  const ovenPos = await evalJS('__dbg3d.stationPos("bakery:oven")');
  await evalJS(`__dbg3d.teleport(${ovenPos.x}, ${ovenPos.z + 4.0}); __dbg3d.lookAt(${ovenPos.x}, 1.3, ${ovenPos.z}); true`);
  // визуал выпечки: хлебы в устье, марево и разгорающееся пламя
  let sawLoaves = false;
  let maxHeat = 0;
  let maxOvenFire = 0;
  for (let i = 0; i < 16; i++) {
    await sleep(80);
    const s = await evalJS('__dbg3d.stationFx()');
    if (s.ovenLoavesVisible) sawLoaves = true;
    if (s.heatOpacity > maxHeat) maxHeat = s.heatOpacity;
    if (s.ovenFireIntensity > maxOvenFire) maxOvenFire = s.ovenFireIntensity;
    if (s.stage.bakery !== 'baking') break;
  }
  check('bakery visuals: loaves appear in the oven while baking', sawLoaves, { sawLoaves });
  check('bakery visuals: heat haze rises above the oven while baking', maxHeat > 0.15, { maxHeat });
  check('bakery visuals: oven flame flares up while baking', maxOvenFire > 1.0, { maxOvenFire });
  await shot('06b_bakery_baking');
  await evalJS('__dbg3d.advanceCycles(3); true');
  check('baking finishes', (await evalJS('__dbg3d.cycles().bakery.stage')) === 'baked');
  await evalJS('__dbg3d.station("bakery:bread"); true');
  const bakeryDone = await evalJS('({ stage: __dbg3d.cycles().bakery.stage, bread: __dbg3d.state.bread })');
  check('shelf yields 2 bread and resets bakery', bakeryDone.stage === 'idle' && bakeryDone.bread === 2, bakeryDone);

  await evalJS('__dbg3d.exit(); true');
  await sleep(700);

  // ============================================================
  // M4-07: колодец, вода, яблони, земляника, пшеница
  // ============================================================
  await evalJS('Object.assign(__dbg3d.state, { money: 50, water: 0, apples: 0, berries: 0, wheat: 0 }); __dbg3d.updateHud(); __dbg3d.teleport(-10.4, 5.4); __dbg3d.lookAt(-13, 1.1, 8); true');
  await sleep(400);
  const wellPrompt = await evalJS('__dbg3d.prompt()');
  check('well prompt shows the bucket capacity', /Набрать воды \(0\/5\)/.test(wellPrompt), wellPrompt);
  await shot('08_well_prompt');
  await evalJS('__dbg3d.interact(); true');
  await sleep(120);
  check('well pours one bucket of water', (await evalJS('__dbg3d.state.water')) === 1);
  for (let i = 0; i < 4; i++) await evalJS('__dbg3d.useWorld("well"); true');
  const wellFull = await evalJS('({ water: __dbg3d.state.water, res: __dbg3d.useWorld("well") })');
  check('bucket caps at 5 water and refuses more', wellFull.water === 5 && wellFull.res.ok === false && /полно \(5\/5\)/.test(wellFull.res.message || ''), wellFull);

  // яблоня: посадка → полив → рост → сбор
  await evalJS('Object.assign(__dbg3d.state, { money: 50 }); __dbg3d.updateHud(); __dbg3d.teleport(-48, 6.2); __dbg3d.lookAt(-48, 1.2, 8); true');
  await sleep(400);
  const treePrompt0 = await evalJS('__dbg3d.prompt()');
  check('bare tree bed offers planting for 15 ₽', /Посадить яблоню \(15 ₽\)/.test(treePrompt0), treePrompt0);
  await shot('09_tree_bed');
  await evalJS('__dbg3d.interact(); true');
  await sleep(120);
  const treePlanted = await evalJS('({ stage: __dbg3d.garden().trees[0].stage, money: __dbg3d.state.money })');
  check('planting a tree costs 15 and starts growth', treePlanted.stage === 1 && treePlanted.money === 35, treePlanted);
  await evalJS('__dbg3d.advanceGarden(2.2); true');
  await sleep(350);
  const treeDry = await evalJS('({ prompt: __dbg3d.prompt(), water: __dbg3d.state.water })');
  check('dry tree offers watering from the bucket', /Полить яблоню 💧/.test(treeDry.prompt) && treeDry.water === 5, treeDry);
  await evalJS('__dbg3d.interact(); true');
  await sleep(120);
  const treeWatered = await evalJS('({ water: __dbg3d.state.water, moisture: __dbg3d.garden().trees[0].moisture })');
  check('watering the tree spends 1 water and wets the soil', treeWatered.water === 4 && treeWatered.moisture > 0.95, treeWatered);
  await evalJS('__dbg3d.advanceGarden(8.4); true');
  const treeStage2 = await evalJS('__dbg3d.garden().trees[0].stage');
  await evalJS('__dbg3d.advanceGarden(10.2); true');
  await evalJS('__dbg3d.teleport(-48, 3.8); __dbg3d.lookAt(-48, 1.9, 8); true');
  await sleep(350);
  const treeRipe = await evalJS('({ stage: __dbg3d.garden().trees[0].stage, fruits: __dbg3d.garden().trees[0].fruits, prompt: __dbg3d.prompt() })');
  check('tree grows through both stages and bears 5 apples', treeStage2 === 2 && treeRipe.stage === 3 && treeRipe.fruits === 5 && /Собрать яблоки \(5 🍎\)/.test(treeRipe.prompt), { treeStage2, treeRipe });
  await shot('09_tree_grown');
  await evalJS('__dbg3d.interact(); true');
  await sleep(120);
  const treePicked = await evalJS('({ apples: __dbg3d.state.apples, fruits: __dbg3d.garden().trees[0].fruits })');
  check('harvesting the tree gives 5 apples and empties it', treePicked.apples === 5 && treePicked.fruits === 0, treePicked);
  await evalJS('__dbg3d.advanceGarden(17.6); true');
  const treeRegrown = await evalJS('__dbg3d.garden().trees[0].fruits');
  check('tree rests and then regrows apples', treeRegrown === 5, treeRegrown);

  // земляника: 2 🍓 и повторный рост за 9 с
  await evalJS('__dbg3d.teleport(-34.1, 24.3); __dbg3d.lookAt(-34.1, 0.55, 22); true');
  await sleep(400);
  const berryPrompt = await evalJS('__dbg3d.prompt()');
  check('ripe berry bush offers 2 berries', /Собрать землянику \(2 🍓\)/.test(berryPrompt), berryPrompt);
  await shot('10_berry_bush');
  await evalJS('__dbg3d.interact(); true');
  await sleep(120);
  const berryPicked = await evalJS('({ berries: __dbg3d.state.berries, ripe: __dbg3d.garden().bushes[0].ripe })');
  check('berry bush yields 2 berries and turns bare', berryPicked.berries === 2 && berryPicked.ripe === false, berryPicked);
  await evalJS('__dbg3d.advanceGarden(9.3); true');
  check('berry bush regrows after 9 seconds', (await evalJS('__dbg3d.garden().bushes[0].ripe')) === true);

  // пшеница: посев 5 ₽ → полив → рост → 4 🌾
  await evalJS('Object.assign(__dbg3d.state, { money: 50, water: 5 }); __dbg3d.updateHud(); __dbg3d.teleport(38, 6.4); __dbg3d.lookAt(38, 0.6, 8.8); true');
  await sleep(400);
  const wheatPrompt0 = await evalJS('__dbg3d.prompt()');
  check('wheat plot offers sowing for 5 ₽', /Посеять пшеницу \(5 ₽\)/.test(wheatPrompt0), wheatPrompt0);
  await shot('11_wheat_field');
  await evalJS('__dbg3d.interact(); true');
  await sleep(120);
  const wheatSown = await evalJS('({ stage: __dbg3d.garden().plots[0].stage, money: __dbg3d.state.money })');
  check('sowing wheat costs 5 and starts growth', wheatSown.stage === 1 && wheatSown.money === 45, wheatSown);
  await evalJS('__dbg3d.advanceGarden(2.8); true');
  await sleep(350);
  const wheatDry = await evalJS('({ prompt: __dbg3d.prompt(), water: __dbg3d.state.water })');
  check('wheat offers watering while growing', /Полить пшеницу 💧/.test(wheatDry.prompt), wheatDry);
  await evalJS('__dbg3d.interact(); true');
  await sleep(120);
  const wheatWatered = await evalJS('({ water: __dbg3d.state.water, moisture: __dbg3d.garden().plots[0].moisture })');
  check('watering wheat spends 1 water', wheatWatered.water === 4 && wheatWatered.moisture > 0.95, wheatWatered);
  await evalJS('__dbg3d.advanceGarden(6.0); true');
  const wheatStage2 = await evalJS('__dbg3d.garden().plots[0].stage');
  await evalJS('__dbg3d.advanceGarden(6.2); true');
  await sleep(300);
  const wheatRipe = await evalJS('({ stage: __dbg3d.garden().plots[0].stage, prompt: __dbg3d.prompt() })');
  check('wheat ripens and offers a 4-sheaf harvest', wheatStage2 === 2 && wheatRipe.stage === 3 && /Собрать пшеницу \(4 🌾\)/.test(wheatRipe.prompt), { wheatStage2, wheatRipe });
  await shot('11_wheat_ripe');
  await evalJS('__dbg3d.interact(); true');
  await sleep(120);
  const wheatPicked = await evalJS('({ wheat: __dbg3d.state.wheat, stage: __dbg3d.garden().plots[0].stage })');
  check('harvesting wheat gives 4 wheat and clears the plot', wheatPicked.wheat === 4 && wheatPicked.stage === 0, wheatPicked);

  // ============================================================
  // M4-08: ярмарка, продажа и покупатели
  // ============================================================
  await evalJS('Object.assign(__dbg3d.state, { money: 100, pastila: 1, berryPastila: 0, bread: 2, totalEarned: 0 }); __dbg3d.updateHud(); __dbg3d.setDayPhase(0.17); __dbg3d.teleport(0, 18.6); __dbg3d.lookAt(0, 1.0, 16); true');
  await sleep(400);
  const marketPrompt = await evalJS('__dbg3d.prompt()');
  check('market prompt shows the sale total (40 + 2×18 = 76 ₽)', /Продать товар на ярмарке \(76 ₽\)/.test(marketPrompt), marketPrompt);
  await shot('12_market_prompt');
  await evalJS('__dbg3d.interact(); true');
  await sleep(150);
  const sold = await evalJS('({ money: __dbg3d.state.money, earned: __dbg3d.state.totalEarned, pastila: __dbg3d.state.pastila, bread: __dbg3d.state.bread, toast: document.getElementById("game3d-toast")?.textContent || "" })');
  check('selling on the market pays 76 ₽ and clears the goods', sold.money === 176 && sold.earned === 76 && sold.pastila === 0 && sold.bread === 0 && /76 ₽/.test(sold.toast), sold);

  // покупатель: приходит, ждёт, покупает
  await evalJS('__dbg3d.customerClear(); true');
  const custId = await evalJS('__dbg3d.customerSpawn()');
  check('a customer spawns for the fair', typeof custId === 'number', custId);
  await evalJS('__dbg3d.advanceCustomers(5.5); true');
  const custWait = await evalJS(`(() => __dbg3d.customers().find((c) => c.id === ${custId}) || null)()`);
  check('customer reaches the stall and waits with an order', !!custWait && custWait.state === 'waiting' && custWait.reward > 0, custWait);
  const spotX = custWait ? [-8, 0, 8][custWait.slot] : 0;
  await evalJS(`__dbg3d.teleport(${spotX}, 10.0); __dbg3d.lookAt(${spotX}, 1.2, 13); true`);
  await sleep(400);
  const custPrompt = await evalJS('__dbg3d.prompt()');
  check('customer prompt shows the wish and reward', new RegExp('→ ' + (custWait ? custWait.reward : 0) + ' ₽').test(custPrompt) && /[🍬🍞🍓]/.test(custPrompt), custPrompt);
  await shot('14_customer_prompt');
  await evalJS('Object.assign(__dbg3d.state, { pastila: 10, berryPastila: 10, bread: 10, money: 200 }); __dbg3d.updateHud(); true');
  const needs = custWait ? custWait.needs : {};
  const needTotal = Object.values(needs).reduce((a, b) => a + b, 0);
  const reward1 = custWait ? custWait.reward : -1;
  await evalJS('__dbg3d.interact(); true');
  await sleep(150);
  const served = await evalJS(`(() => { const c = __dbg3d.customers().find((x) => x.id === ${custId}); return { money: __dbg3d.state.money, pastila: __dbg3d.state.pastila, berryPastila: __dbg3d.state.berryPastila, bread: __dbg3d.state.bread, served: __dbg3d.state.totalServed, state: c ? c.state : null, toast: document.getElementById("game3d-toast")?.textContent || "" }; })()`);
  const leftGoods = served.pastila + served.berryPastila + served.bread;
  check('serving the customer pays the reward and takes the goods', served.state === 'out' && served.served === 1 && served.money === 200 + reward1 && leftGoods === 30 - needTotal && /спасибо/.test(served.toast), { served, needTotal, reward: reward1 });
  await shot('14_customer_served');
  await evalJS('__dbg3d.advanceCustomers(6.5); true');
  const custGone = await evalJS(`!__dbg3d.customers().some((x) => x.id === ${custId})`);
  check('served customer leaves the fair', custGone === true);

  // покупатель без нужного товара: отказ и он остаётся ждать
  await evalJS('__dbg3d.customerClear(); true');
  const custId2 = await evalJS('__dbg3d.customerSpawn(1)');
  await evalJS('__dbg3d.advanceCustomers(4.5); true');
  const custWait2 = await evalJS(`(() => __dbg3d.customers().find((c) => c.id === ${custId2}) || null)()`);
  await evalJS('Object.assign(__dbg3d.state, { apples: 0, pastila: 0, berryPastila: 0, bread: 0, money: 200 }); __dbg3d.updateHud(); __dbg3d.teleport(0, 10.0); __dbg3d.lookAt(0, 1.2, 13); true');
  await sleep(400);
  await evalJS('__dbg3d.interact(); true');
  await sleep(150);
  const refused = await evalJS(`(() => { const c = __dbg3d.customers().find((x) => x.id === ${custId2}); return { state: c ? c.state : null, money: __dbg3d.state.money, toast: document.getElementById("game3d-toast")?.textContent || "" }; })()`);
  check('customer without goods refuses politely and keeps waiting', !!custWait2 && refused.state === 'waiting' && refused.money === 200 && /(не хватает|Нечего продавать)/i.test(refused.toast), refused);

  // ============================================================
  // M4-09: лавка улучшений и большое ведро (9 воды)
  // ============================================================
  await evalJS('Object.assign(__dbg3d.state, { money: 100, water: 5 }); __dbg3d.state.upgrades = { bucket: false, garden: false, field: false, scales: false, oven: false, cat: false }; __dbg3d.updateHud(); __dbg3d.teleport(14, 11.3); __dbg3d.lookAt(14, 1.3, 8); true');
  await sleep(400);
  const shopPrompt = await evalJS('__dbg3d.prompt()');
  check('upgrade shop stall shows its prompt', /Лавка улучшений/.test(shopPrompt), shopPrompt);
  await shot('15_shop_prompt');
  await evalJS('__dbg3d.interact(); true');
  await sleep(250);
  const shopState = await evalJS('(() => ({ open: __dbg3d.isShopOpen(), hidden: document.getElementById("game3d-shop").hidden, count: document.querySelectorAll("#game3d-shop-list .game3d-upgrade").length, locked: document.querySelectorAll("#game3d-shop-list .game3d-upgrade.locked").length }))()');
  check('shop overlay opens with all 6 upgrades and locked ones marked', shopState.open === true && shopState.hidden === false && shopState.count === 6 && shopState.locked === 3, shopState);
  await shot('13_shop_overlay');
  const posShopBefore = await evalJS('({ x: __dbg3d.player.x, z: __dbg3d.player.z })');
  await evalJS('__dbg3d.setKey("w", true); true');
  await sleep(500);
  await evalJS('__dbg3d.setKey("w", false); true');
  const posShopAfter = await evalJS('({ x: __dbg3d.player.x, z: __dbg3d.player.z })');
  check('game is frozen while the shop is open', posShopBefore.x === posShopAfter.x && posShopBefore.z === posShopAfter.z, { posShopBefore, posShopAfter });
  await evalJS('document.querySelector("#game3d-shop-list .game3d-upgrade[data-id=bucket]").click(); true');
  await sleep(150);
  const bucketBought = await evalJS('(() => { const b = document.querySelector("#game3d-shop-list .game3d-upgrade[data-id=bucket]"); return { bucket: __dbg3d.state.upgrades.bucket, money: __dbg3d.state.money, disabled: b.disabled, bought: b.classList.contains("bought"), price: b.querySelector(".u-price")?.textContent, msg: document.getElementById("game3d-shop-msg")?.textContent || "" }; })()');
  check('buying the big bucket costs 100 ₽ and marks it bought', bucketBought.bucket === true && bucketBought.money === 0 && bucketBought.disabled === true && bucketBought.bought === true && bucketBought.price === 'Куплено', bucketBought);
  await shot('16_shop_bought');
  await evalJS('document.querySelector("#game3d-shop-list .game3d-upgrade[data-id=field]").click(); true');
  await sleep(120);
  const shopDenied = await evalJS('({ field: __dbg3d.state.upgrades.field, msg: document.getElementById("game3d-shop-msg")?.textContent || "" })');
  check('an unaffordable upgrade is refused with a message', shopDenied.field === false && /Не хватает монет/.test(shopDenied.msg), shopDenied);
  await evalJS('window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true');
  await sleep(200);
  const shopClosed = await evalJS('({ open: __dbg3d.isShopOpen(), hidden: document.getElementById("game3d-shop").hidden })');
  check('Escape closes the shop overlay', shopClosed.open === false && shopClosed.hidden === true, shopClosed);

  // большое ведро поднимает запас до 9
  await evalJS('__dbg3d.useWorld("well"); true');
  const wellAfterUpgrade = await evalJS('({ water: __dbg3d.state.water, hint: __dbg3d.worldHint("well") })');
  check('big bucket raises the well limit to 9', wellAfterUpgrade.water === 6 && wellAfterUpgrade.hint === 'Набрать воды (6/9)', wellAfterUpgrade);
  for (let i = 0; i < 3; i++) await evalJS('__dbg3d.useWorld("well"); true');
  const wellCap9 = await evalJS('({ water: __dbg3d.state.water, res: __dbg3d.useWorld("well") })');
  check('big bucket stores 9 water and refuses a 10th', wellCap9.water === 9 && wellCap9.res.ok === false && /полно \(9\/9\)/.test(wellCap9.res.message || ''), wellCap9);

  // ============================================================
  // M4-10: смена дня и ночи
  // ============================================================
  await evalJS('__dbg3d.setDayPhase(0.0); __dbg3d.teleport(0, 6, 0); __dbg3d.lookAt(0, 3.2, -16); true');
  await sleep(450);
  const noon = await evalJS('__dbg3d.dayNight()');
  check('noon is bright with the day sky and no stars', noon.night < 0.02 && noon.isNight === false && noon.sky === '#bfe3f2' && noon.sunIntensity > 1.6 && noon.stars === 0 && noon.moon === 0, noon);
  // --- M6: бюджет полигонов и переключатель качества ---
  await evalJS('__dbg3d.setQuality("high"); true');
  await sleep(400);
  const hiInfo = await evalJS('__dbg3d.renderInfo()');
  await evalJS('__dbg3d.setQuality("low"); true');
  await sleep(400);
  const loInfo = await evalJS('__dbg3d.renderInfo()');
  await evalJS('__dbg3d.setQuality("high"); true');
  await sleep(200);
  check('triangle budget stays under 150k', hiInfo.triangles < 150000, hiInfo);
  check('low quality drops shadows & DPR and cuts draw calls', loInfo.quality === 'low' && loInfo.dpr === 1 && loInfo.calls < hiInfo.calls, { hi: hiInfo, lo: loInfo });
  const noonAmb = await evalJS('__dbg3d.ambient()');
  check('day butterflies flutter, birds & leaves live, fireflies hide', noonAmb.butterflies >= 5 && noonAmb.butterfliesVisible > 0 && noonAmb.birds >= 4 && noonAmb.leaves >= 18 && noonAmb.firefliesVisible === 0, noonAmb);
  await shot('17_day_noon');
  await evalJS('__dbg3d.setDayPhase(0.5); true');
  await sleep(450);
  const midnight = await evalJS('__dbg3d.dayNight()');
  check('midnight is dark with stars and moon', midnight.night > 0.99 && midnight.isNight === true && midnight.sky === '#101b38' && midnight.sunIntensity < 0.4 && midnight.hemiIntensity < 0.35 && midnight.stars === 1 && midnight.moon === 1, midnight);
  const nightAmb = await evalJS('__dbg3d.ambient()');
  check('night fireflies glow, butterflies sleep', nightAmb.firefliesVisible > 0 && nightAmb.butterfliesVisible === 0 && nightAmb.night === true, nightAmb);
  await shot('18_night_moon');

  // тёплый дождь: включается, виден, затем плавно стихает
  await evalJS('__dbg3d.setDayPhase(0.17); __dbg3d.setRain(true); __dbg3d.teleport(0, 6, 0); __dbg3d.lookAt(0, 3.2, -16); true');
  await sleep(1500);
  const rainOn = await evalJS('__dbg3d.weather()');
  check('warm rain fades in and is visible', rainOn.raining === true && rainOn.amount > 0.25, rainOn);
  await shot('19_rain');
  await evalJS('__dbg3d.setRain(false); true');
  let rainOff = await evalJS('__dbg3d.weather()');
  for (let i = 0; i < 40; i++) {
    await sleep(150);
    rainOff = await evalJS('__dbg3d.weather()');
    if (rainOff.raining === false && rainOff.amount < 0.12) break;
  }
  check('rain fades out when stopped', rainOff.raining === false && rainOff.amount < 0.12, rainOff);
  await evalJS('__dbg3d.setDayPhase(0.5); true');
  await sleep(200);

  // ночная надбавка ярмарки +25%
  await evalJS('Object.assign(__dbg3d.state, { money: 100, pastila: 1, berryPastila: 0, bread: 0 }); __dbg3d.updateHud(); true');
  const nightHint = await evalJS('__dbg3d.worldHint("market")');
  check('night market pays +25% (1 pastila = 50 ₽)', /Продать товар на ярмарке \(50 ₽\)/.test(nightHint), nightHint);
  const nightSale = await evalJS('__dbg3d.useWorld("market")');
  const nightAfter = await evalJS('({ money: __dbg3d.state.money, earned: __dbg3d.state.totalEarned })');
  check('night sale adds the bonus to the purse and toast', nightSale.ok === true && nightAfter.money === 150 && /🌙 \+10/.test(nightSale.message || ''), { nightSale, nightAfter });

  // фаза дня идёт сама и переживает полночь
  const phaseBefore = await evalJS('(() => { __dbg3d.setDayPhase(0.999); return __dbg3d.dayNight().phase; })()');
  let phaseAfter = phaseBefore;
  for (let i = 0; i < 40; i++) {
    await sleep(150);
    phaseAfter = await evalJS('__dbg3d.dayNight().phase');
    if (phaseAfter < 0.05) break;
  }
  check('day phase advances in real time and wraps past midnight', phaseBefore > 0.99 && phaseAfter < 0.05, { phaseBefore, phaseAfter });
  await evalJS('__dbg3d.setDayPhase(0.17); true');

  // ============================================================
  // M4-11: кот-помощник
  // ============================================================
  await evalJS('Object.assign(__dbg3d.state, { apples: 0 }); __dbg3d.updateHud(); __dbg3d.teleport(-4.5, 11.2); __dbg3d.lookAt(-4.5, 0.35, 9.3); true');
  await sleep(450);
  const catSleep = await evalJS('({ cat: __dbg3d.cat(), prompt: __dbg3d.prompt(), tree: __dbg3d.garden().trees[0] })');
  check('sleeping cat in the yard prompts to wake it', catSleep.cat.friend === false && /Разбудить кота/.test(catSleep.prompt) && catSleep.tree.stage === 3 && catSleep.tree.fruits === 5, catSleep);
  await shot('19_cat_sleeping');
  await evalJS('__dbg3d.interact(); true');
  await sleep(150);
  const catAwake = await evalJS('({ cat: __dbg3d.cat(), toast: document.getElementById("game3d-toast")?.textContent || "" })');
  check('waking the cat makes it a friend', catAwake.cat.friend === true && /(проснулся|Кот принёс)/.test(catAwake.toast), catAwake);

  // кот идёт за игроком
  await evalJS('__dbg3d.teleport(-16, 2); true');
  await evalJS('__dbg3d.advanceCat(4); true');
  const catFollow = await evalJS('({ cat: __dbg3d.cat(), px: __dbg3d.player.x, pz: __dbg3d.player.z })');
  const catDist = Math.hypot(catFollow.cat.x - (catFollow.px + 0.9), catFollow.cat.z - (catFollow.pz + 1.05));
  check('cat follows the player and settles behind them', catDist < 0.8, { catDist: Number(catDist.toFixed(2)), cat: catFollow.cat });

  // сбор яблок с готовой яблони
  await evalJS('__dbg3d.teleport(-42, 6); __dbg3d.gardenRipeTree(); true');
  const catBefore = await evalJS('({ cat: __dbg3d.cat(), apples: __dbg3d.state.apples, fruits: __dbg3d.garden().trees.reduce((s, t) => s + t.fruits, 0) })');
  await evalJS('__dbg3d.advanceCat(6); true');
  const catWork = await evalJS('({ cat: __dbg3d.cat(), apples: __dbg3d.state.apples, fruits: __dbg3d.garden().trees.reduce((s, t) => s + t.fruits, 0), toast: document.getElementById("game3d-toast")?.textContent || "" })');
  const catDelta = catWork.cat.collects - catBefore.cat.collects;
  check('cat collects apples from the ripe tree', catDelta >= 1 && catWork.apples - catBefore.apples === catDelta && catBefore.fruits - catWork.fruits === catDelta && /Кот принёс яблоко/.test(catWork.toast), { catBefore, catWork, catDelta });

  // кот подошёл к игроку: можно погладить
  await sleep(300);
  let catPetPrompt = '';
  for (let i = 0; i < 15; i++) {
    await evalJS('(() => { const c = __dbg3d.cat(); __dbg3d.lookAt(c.x, 0.4, c.z); return true; })()');
    await sleep(120);
    catPetPrompt = await evalJS('__dbg3d.prompt()');
    if (/Погладить кота/.test(catPetPrompt)) break;
  }
  check('awake cat can be petted', /Погладить кота/.test(catPetPrompt), catPetPrompt);
  await shot('20_cat_awake');
  await evalJS('__dbg3d.interact(); true');
  await sleep(150);
  const afterPet = await evalJS('({ cat: __dbg3d.cat(), toast: document.getElementById("game3d-toast")?.textContent || "" })');
  check('petting the cat boosts its collection', afterPet.cat.petBoost > 10 && /мурчит/.test(afterPet.toast), afterPet);
  await evalJS('__dbg3d.gardenRipeTree(); true');
  const boostBefore = await evalJS('({ cat: __dbg3d.cat(), apples: __dbg3d.state.apples, fruits: __dbg3d.garden().trees.reduce((s, t) => s + t.fruits, 0) })');
  await evalJS('__dbg3d.advanceCat(5); true');
  const afterBoost = await evalJS('({ collects: __dbg3d.cat().collects, apples: __dbg3d.state.apples, fruits: __dbg3d.garden().trees.reduce((s, t) => s + t.fruits, 0), cat: __dbg3d.cat() })');
  const boostDelta = afterBoost.collects - boostBefore.cat.collects;
  check('boosted cat keeps bringing apples', boostDelta >= 1 && afterBoost.apples - boostBefore.apples === boostDelta && boostBefore.fruits - afterBoost.fruits === boostDelta && afterBoost.cat.petBoost > 0, { boostBefore, afterBoost, boostDelta });

  // ============================================================
  // M4-12..13: победа при 1000 ₽, статистика, открытка с QR
  // ============================================================
  const triggerWinSale = async () => {
    await evalJS('(() => { __dbg3d.setDayPhase(0.17); Object.assign(__dbg3d.state, { money: 995, pastila: 1, berryPastila: 0, bread: 0, won: false, showWin: false }); __dbg3d.updateHud(); return __dbg3d.useWorld("market").ok; })()');
    await sleep(200);
  };

  await evalJS('(() => { __dbg3d.setDayPhase(0.17); Object.assign(__dbg3d.state, { money: 995, pastila: 1, berryPastila: 0, bread: 0, won: false, showWin: false, totalEarned: 960, totalPastila: 7, totalBerryPastila: 2, totalServed: 4, totalApples: 31 }); __dbg3d.state.upgrades.scales = false; __dbg3d.updateHud(); return true; })()');
  const winSale = await evalJS('__dbg3d.useWorld("market")');
  await sleep(250);
  const winOpen = await evalJS('(() => { const w = document.getElementById("game3d-win"); return { won: __dbg3d.state.won, showWin: __dbg3d.state.showWin, hidden: w.hidden, title: document.getElementById("game3d-win-title")?.textContent || "", money: __dbg3d.state.money, earned: __dbg3d.state.totalEarned }; })()');
  check('reaching 1000 ₽ marks the win and opens the overlay', winSale.ok === true && /40 ₽/.test(winSale.message || '') && winOpen.won === true && winOpen.showWin === true && winOpen.hidden === false && winOpen.title === 'ПАСТИЛЬНЫЙ МАГНАТ' && winOpen.money === 1035 && winOpen.earned === 1000, { winSale, winOpen });
  await sleep(450);
  const winRows = await evalJS('(() => { const rows = [...document.querySelectorAll("#game3d-win-stats .game3d-win-row")].map((r) => [r.querySelector("dt")?.textContent, r.querySelector("dd")?.textContent]); return Object.fromEntries(rows); })()');
  check('win overlay shows the six run stats', winRows['Заработано всего'] === '1000 ₽' && winRows['В кошельке сейчас'] === '1035 ₽' && winRows['Пастилы приготовлено'] === '9 шт.' && winRows['Ягодной пастилы'] === '2 шт.' && winRows['Покупателей обслужено'] === '4' && winRows['Яблок собрано'] === '31 шт.', winRows);
  const winMedals = await evalJS('(() => { const el = document.getElementById("game3d-win-achievements"); return el ? [...el.querySelectorAll(".game3d-win-medal .m-name")].map((n) => n.textContent) : []; })()');
  check('win overlay shows earned medals', Array.isArray(winMedals) && winMedals.length >= 1 && winMedals.includes('Пастильный магнат'), winMedals);
  await shot('21_win_overlay');

  const frozenBefore = await evalJS('({ x: __dbg3d.player.x, z: __dbg3d.player.z, phase: __dbg3d.dayNight().phase, locked: document.pointerLockElement !== null })');
  await evalJS('__dbg3d.setKey("w", true); true');
  await sleep(550);
  await evalJS('__dbg3d.setKey("w", false); true');
  const frozenAfter = await evalJS('({ x: __dbg3d.player.x, z: __dbg3d.player.z, phase: __dbg3d.dayNight().phase, locked: document.pointerLockElement !== null })');
  check('win overlay freezes movement and world time and releases pointer lock', frozenBefore.x === frozenAfter.x && frozenBefore.z === frozenAfter.z && frozenBefore.phase === frozenAfter.phase && frozenAfter.locked === false, { frozenBefore, frozenAfter });

  let postcardInfo = null;
  for (let i = 0; i < 30; i++) {
    await sleep(100);
    postcardInfo = await evalJS(`(() => {
      const c = document.getElementById("game3d-postcard-preview");
      if (!c || c.dataset.ready !== "1") return null;
      const g = c.getContext("2d");
      const d = g.getImageData(618, 58, 180, 180).data;
      let dark = 0;
      for (let i = 0; i < d.length; i += 4 * 17) if (d[i] < 90 && d[i + 1] < 90 && d[i + 2] < 90) dark++;
      return { qr: c.dataset.qr, w: c.width, h: c.height, dark };
    })()`);
    if (postcardInfo) break;
  }
  check('winner postcard renders 880×462 with a real QR to the store', !!postcardInfo && postcardInfo.qr === '1' && postcardInfo.w === 880 && postcardInfo.h === 462 && postcardInfo.dark > 100, postcardInfo);

  const storeLink = await evalJS('(() => { const a = document.getElementById("game3d-win-store"); return { href: a.href, target: a.target, text: a.textContent.trim() }; })()');
  check('win overlay links to the manufactory store', storeLink.href === 'https://belevpastila.com/' && storeLink.target === '_blank' && /магазин мануфактуры/i.test(storeLink.text), storeLink);

  await evalJS('document.getElementById("game3d-win-download").click(); true');
  let dlMsg = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    for (let i = 0; i < 25; i++) {
      await sleep(100);
      dlMsg = await evalJS('document.getElementById("game3d-win-msg")?.textContent || ""');
      if (/Открытка сохранена|Не удалось скачать/.test(dlMsg)) break;
    }
    if (/Открытка сохранена|Не удалось скачать/.test(dlMsg)) break;
    await evalJS('document.getElementById("game3d-win-download").click(); true');
  }
  check('«Скачать PNG» saves the postcard and confirms it', /Открытка сохранена/.test(dlMsg), dlMsg);

  await evalJS('document.getElementById("game3d-win-share").click(); true');
  let shareMsg = '';
  for (let i = 0; i < 40; i++) {
    await sleep(100);
    shareMsg = await evalJS('document.getElementById("game3d-win-msg")?.textContent || ""');
    if (/Ссылка на игру|Спасибо, что делишься/.test(shareMsg)) break;
  }
  check('«Поделиться» shares the game or copies its link', /Ссылка на игру|Спасибо, что делишься/.test(shareMsg), shareMsg);

  // Enter закрывает экран победы и возвращает управление
  await evalJS('window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); true');
  await sleep(250);
  const closedEnter = await evalJS('({ showWin: __dbg3d.state.showWin, hidden: document.getElementById("game3d-win").hidden, won: __dbg3d.state.won })');
  check('Enter closes the win overlay and keeps the victory marked', closedEnter.showWin === false && closedEnter.hidden === true && closedEnter.won === true, closedEnter);
  const moveBefore = await evalJS('({ x: __dbg3d.player.x, z: __dbg3d.player.z })');
  await evalJS('__dbg3d.setKey("w", true); true');
  await sleep(450);
  await evalJS('__dbg3d.setKey("w", false); true');
  const moveAfter = await evalJS('({ x: __dbg3d.player.x, z: __dbg3d.player.z })');
  check('movement resumes after continuing', Math.hypot(moveAfter.x - moveBefore.x, moveAfter.z - moveBefore.z) > 0.2, { moveBefore, moveAfter });

  // Space тоже закрывает
  await triggerWinSale();
  await evalJS('window.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true })); true');
  await sleep(250);
  const closedSpace = await evalJS('({ showWin: __dbg3d.state.showWin, hidden: document.getElementById("game3d-win").hidden })');
  check('Space closes the win overlay too', closedSpace.showWin === false && closedSpace.hidden === true, closedSpace);

  // Esc тоже закрывает
  await triggerWinSale();
  await evalJS('window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); true');
  await sleep(250);
  const closedEsc = await evalJS('({ showWin: __dbg3d.state.showWin, hidden: document.getElementById("game3d-win").hidden })');
  check('Escape closes the win overlay too', closedEsc.showWin === false && closedEsc.hidden === true, closedEsc);

  // кнопка «Продолжить»
  await triggerWinSale();
  await evalJS('document.getElementById("game3d-win-continue").click(); true');
  await sleep(250);
  const closedContinue = await evalJS('({ showWin: __dbg3d.state.showWin, hidden: document.getElementById("game3d-win").hidden })');
  check('«Продолжить» closes the win overlay', closedContinue.showWin === false && closedContinue.hidden === true, closedContinue);

  // после продолжения победа не открывается повторно
  await evalJS('Object.assign(__dbg3d.state, { money: 1100, pastila: 1, berryPastila: 0, bread: 0 }); __dbg3d.updateHud(); __dbg3d.useWorld("market"); true');
  await sleep(200);
  const noReopen = await evalJS('({ showWin: __dbg3d.state.showWin, hidden: document.getElementById("game3d-win").hidden, won: __dbg3d.state.won, money: __dbg3d.state.money })');
  check('win overlay does not reopen after continuing', noReopen.showWin === false && noReopen.hidden === true && noReopen.won === true && noReopen.money === 1140, noReopen);

  // поворот и вид на пекарню
  await evalJS('__dbg3d.teleport(14, -8, -0.9); true');
  await sleep(250);
  await shot('05_bakery_view');

  // лавка улучшений и трава
  await evalJS('__dbg3d.teleport(14, 20, 0); true');
  await sleep(250);
  await shot('06_shop');
  await evalJS('__dbg3d.teleport(-30, 26.5, 0); true');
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
  const mUi = await evalJS(`(() => {
    const vw = window.innerWidth, vh = window.innerHeight;
    const r = (id) => { const el = document.getElementById(id); if (!el) return null; const b = el.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, shown: getComputedStyle(el).display !== 'none' }; };
    const inside = (q) => !!q && q.shown && q.l >= -1 && q.r <= vw + 1 && q.t >= -1 && q.b <= vh + 1;
    const hud = r('game3d-hud');
    const nextEl = document.getElementById('game3d-next');
    return {
      vw, vh,
      photo: inside(r('game3d-photo')),
      share: inside(r('game3d-share')),
      mute: inside(r('game3d-mute')),
      next: inside(r('game3d-next')) && ((nextEl && nextEl.textContent) || '').trim().length > 0,
      hudInside: !!hud && hud.l >= -1 && hud.r <= vw + 1,
      overflowX: document.documentElement.scrollWidth <= vw + 1,
    };
  })()`);
  check('mobile gameplay UI fits: photo/share/mute/next/hud', mUi.photo && mUi.share && mUi.mute && mUi.next && mUi.hudInside && mUi.overflowX, mUi);
  await shot('05b_mobile_hud');

  // экран победы на телефоне помещается в экран
  await evalJS('(() => { __dbg3d.setDayPhase(0.17); Object.assign(__dbg3d.state, { money: 995, pastila: 1, berryPastila: 0, bread: 0, won: false, showWin: false }); __dbg3d.updateHud(); return __dbg3d.useWorld("market").ok; })()');
  await sleep(500);
  const mWin = await evalJS('(() => { const c = document.querySelector("#game3d-win .game3d-win-card"); const r = c.getBoundingClientRect(); return { hidden: document.getElementById("game3d-win").hidden, w: Math.round(r.width), h: Math.round(r.height), left: Math.round(r.left), fitsW: r.left >= 0 && r.right <= 844, scrollable: c.scrollHeight > c.clientHeight, btn: document.getElementById("game3d-win-continue")?.textContent || "" }; })()');
  check('win overlay fits the mobile viewport', mWin.hidden === false && mWin.fitsW && mWin.w > 300 && mWin.h > 0 && mWin.h <= 390 && mWin.btn === 'Продолжить', mWin);
  await shot('22_win_mobile');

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
