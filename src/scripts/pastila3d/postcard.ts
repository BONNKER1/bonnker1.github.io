// Открытка победителя для 3D-игры: фирменный крем, пастила, антоновка и QR
// в официальный магазин мануфактуры (https://belevpastila.com/).
// Рисование портировано из 2D-версии (public/games/pastila.html).

export const STORE_URL = 'https://belevpastila.com/';
export const GAME_URL = 'https://bonnker1.github.io/games/pastila3d/';
export const PC_W = 880;
export const PC_H = 462;

const TAU = Math.PI * 2;

const BRAND = {
  cream: '#FFF6E2',
  creamFill: '#FFF3D8',
  gold: '#C99A2E',
  goldLight: '#F2D27A',
  goldDark: '#8A611E',
  leaf: '#9CCB8A',
  appleLight: '#D7EB8E',
  crustLight: '#F0BE78',
  crust: '#E09A4C',
  crustDark: '#B96D2A',
};

// QR-код на https://belevpastila.com/ (тот же, что в 2D-версии)
const QR_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAWgAAAFoAQMAAABAK/OWAAAABlBMVEX/+OgfSzLmDENLAAAACXBIWXMAAA7EAAAOxAGVKw4bAAABlklEQVR4nO3aTY6DMAwFYKMusuQIHCVHg6PlKByhSxYID7bzQymIUo00I+U9dUGTrzsrNhQiBEGQv0rPOXFhIj8TNTw2ZWuGhr6j00Wn2sleIPKL/OC5R9AVa7+CRXTLPElV0UN+M4qWiwka+lXnwoKG/m2deho0dNEWO6s0oZxVOwRdreYcqSrHgxMdridqaOgzvU3LB4unga5Jx56mVUWxhdlCrqoJGrpnOVu6Reg66tidF+nsk8psPZGgoW/p/aRkO1aGOlEP7vj5IHRNmh46QJeqIhcXOn6fqKGr1VpBqX/JVy0iH/X6sfMJGvpzbeW17oyUS87Ppae1clYNBA0tWp8P2kRtWWTNmtxbB4SuVWu2M7L928mxrfXQ0F/o1NMc7/JMt2LQVett0tEUKPY0PbyGYwxdle5LAeXNOPs0BzMyNPQnOl28vsETNjV4/pQIuibtubxrcd0BoaETmbfPkW0BGvpbbWteX0m2tBfvhUFXoy1dmX2sp6UMR/fz0LXpvBqryhaCPlvOgYa+oxEEQf57fgBa8N32kDZf7wAAAABJRU5ErkJggg==';

export interface PostcardStats {
  totalEarned: number;
  money: number;
  pastilaTotal: number;
  berryPastila: number;
  served: number;
  apples: number;
}

function rrCtx(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function textOn(
  g: CanvasRenderingContext2D,
  str: string,
  x: number,
  y: number,
  font: string,
  fill: string,
  align: CanvasTextAlign = 'center',
) {
  g.save();
  g.font = font;
  g.textAlign = align;
  g.textBaseline = 'alphabetic';
  g.fillStyle = fill;
  g.fillText(str, x, y);
  g.restore();
}

function trackedText(
  g: CanvasRenderingContext2D,
  str: string,
  x: number,
  y: number,
  font: string,
  fill: string,
  spacing = 2,
  align: 'center' | 'left' | 'right' = 'center',
) {
  g.save();
  g.font = font;
  g.fillStyle = fill;
  g.textBaseline = 'alphabetic';
  const chars = Array.from(str);
  const widths: number[] = [];
  let total = 0;
  for (const ch of chars) {
    const w = g.measureText(ch).width;
    widths.push(w);
    total += w + spacing;
  }
  total -= spacing;
  let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  g.textAlign = 'left';
  for (let i = 0; i < chars.length; i++) {
    g.fillText(chars[i], cx, y);
    cx += widths[i] + spacing;
  }
  g.restore();
}

function drawPlaid(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, step = 32, alpha = 0.1) {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  for (let px = x; px <= x + w + step; px += step) {
    g.strokeStyle = 'rgba(168,120,58,' + alpha.toFixed(3) + ')';
    g.lineWidth = Math.round((px - x) / step) % 4 === 0 ? 2 : 1;
    g.beginPath();
    g.moveTo(px, y);
    g.lineTo(px, y + h);
    g.stroke();
  }
  for (let py = y; py <= y + h + step; py += step) {
    g.strokeStyle = 'rgba(168,120,58,' + alpha.toFixed(3) + ')';
    g.lineWidth = Math.round((py - y) / step) % 4 === 0 ? 2 : 1;
    g.beginPath();
    g.moveTo(x, py);
    g.lineTo(x + w, py);
    g.stroke();
  }
  g.restore();
}

function drawCornerFlourish(g: CanvasRenderingContext2D, x: number, y: number, sx: number, sy: number, s: number) {
  g.save();
  g.translate(x, y);
  g.scale(sx * s, sy * s);
  g.strokeStyle = BRAND.gold;
  g.fillStyle = BRAND.gold;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(6, 84);
  g.bezierCurveTo(10, 46, 46, 10, 84, 6);
  g.stroke();
  g.lineWidth = 1.8;
  g.beginPath();
  g.moveTo(16, 90);
  g.bezierCurveTo(18, 58, 58, 18, 90, 16);
  g.stroke();
  g.lineWidth = 2.4;
  g.beginPath();
  g.moveTo(34, 34);
  g.bezierCurveTo(20, 38, 20, 58, 36, 56);
  g.bezierCurveTo(48, 54, 46, 38, 34, 40);
  g.stroke();
  g.beginPath();
  g.moveTo(46, 28);
  g.bezierCurveTo(56, 20, 68, 20, 74, 24);
  g.bezierCurveTo(66, 32, 54, 34, 46, 28);
  g.closePath();
  g.fill();
  g.beginPath();
  g.arc(22, 22, 3, 0, TAU);
  g.fill();
  g.restore();
}

function drawOrnamentFrame(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, inset = 20, s = 0.9) {
  g.save();
  g.strokeStyle = BRAND.gold;
  g.lineWidth = 3;
  rrCtx(g, x + inset, y + inset, w - inset * 2, h - inset * 2, 14);
  g.stroke();
  g.strokeStyle = 'rgba(201,154,46,0.75)';
  g.lineWidth = 1.2;
  rrCtx(g, x + inset + 8, y + inset + 8, w - inset * 2 - 16, h - inset * 2 - 16, 10);
  g.stroke();
  const c = inset + 8;
  drawCornerFlourish(g, x + c, y + c, 1, 1, s);
  drawCornerFlourish(g, x + w - c, y + c, -1, 1, s);
  drawCornerFlourish(g, x + c, y + h - c, 1, -1, s);
  drawCornerFlourish(g, x + w - c, y + h - c, -1, -1, s);
  g.restore();
}

function drawEmblem(g: CanvasRenderingContext2D, cx: number, cy: number, w: number, h: number) {
  g.save();
  g.shadowColor = 'rgba(40,20,5,0.32)';
  g.shadowBlur = 10;
  g.shadowOffsetY = 3;
  const eg = g.createLinearGradient(0, cy - h / 2, 0, cy + h / 2);
  eg.addColorStop(0, '#2E7D50');
  eg.addColorStop(1, '#16432F');
  g.beginPath();
  g.ellipse(cx, cy, w / 2, h / 2, 0, 0, TAU);
  g.fillStyle = eg;
  g.fill();
  g.restore();
  g.save();
  g.strokeStyle = BRAND.goldLight;
  g.lineWidth = Math.max(2, h * 0.04);
  g.beginPath();
  g.ellipse(cx, cy, w / 2 - 2, h / 2 - 2, 0, 0, TAU);
  g.stroke();
  g.strokeStyle = 'rgba(255,246,226,0.5)';
  g.lineWidth = 1;
  g.beginPath();
  g.ellipse(cx, cy, w / 2 - 8, h / 2 - 8, 0, 0, TAU);
  g.stroke();
  g.fillStyle = BRAND.leaf;
  g.beginPath();
  g.ellipse(cx - w / 2 + 22, cy, 11, 4, -0.7, 0, TAU);
  g.fill();
  g.beginPath();
  g.ellipse(cx + w / 2 - 22, cy, 11, 4, 0.7, 0, TAU);
  g.fill();
  g.fillStyle = BRAND.appleLight;
  g.beginPath();
  g.arc(cx - w / 2 + 34, cy, 4.5, 0, TAU);
  g.fill();
  g.beginPath();
  g.arc(cx + w / 2 - 34, cy, 4.5, 0, TAU);
  g.fill();
  const fs1 = Math.max(11, h * 0.27);
  const fs2 = Math.max(7.5, h * 0.16);
  textOn(g, 'БЕЛЁВСКАЯ', cx, cy - h * 0.05, 'bold ' + fs1 + 'px Georgia, serif', '#FFF6E2');
  trackedText(g, 'ПАСТИЛЬНАЯ МАНУФАКТУРА', cx, cy + h * 0.27, 'bold ' + fs2 + 'px Georgia, serif', '#F2D27A', Math.max(0.5, fs2 * 0.08));
  g.restore();
}

function drawLaceDoily(g: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number) {
  g.save();
  g.fillStyle = 'rgba(255,250,238,0.92)';
  g.beginPath();
  g.ellipse(cx, cy, rx, ry, 0, 0, TAU);
  g.fill();
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * TAU;
    g.beginPath();
    g.arc(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, Math.max(4, rx * 0.055), 0, TAU);
    g.fill();
  }
  g.strokeStyle = 'rgba(190,160,120,0.4)';
  g.lineWidth = 1.2;
  g.beginPath();
  g.ellipse(cx, cy, rx * 0.82, ry * 0.78, 0, 0, TAU);
  g.stroke();
  g.restore();
}

function drawAntonovka(g: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  g.save();
  g.translate(cx, cy);
  g.fillStyle = 'rgba(30,15,5,0.22)';
  g.beginPath();
  g.ellipse(4, r * 0.9, r * 0.9, r * 0.22, 0, 0, TAU);
  g.fill();
  const ag = g.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r * 1.15);
  ag.addColorStop(0, '#DDF0A0');
  ag.addColorStop(0.45, '#9FCB4A');
  ag.addColorStop(1, '#5E8C25');
  g.beginPath();
  g.moveTo(0, -r * 0.72);
  g.bezierCurveTo(r * 0.75, -r * 0.98, r * 1.08, -r * 0.12, r * 0.84, r * 0.44);
  g.bezierCurveTo(r * 0.64, r * 0.96, r * 0.2, r * 1.0, 0, r * 0.86);
  g.bezierCurveTo(-r * 0.2, r * 1.0, -r * 0.64, r * 0.96, -r * 0.84, r * 0.44);
  g.bezierCurveTo(-r * 1.08, -r * 0.12, -r * 0.75, -r * 0.98, 0, -r * 0.72);
  g.closePath();
  g.fillStyle = ag;
  g.fill();
  g.strokeStyle = 'rgba(70,105,25,0.5)';
  g.lineWidth = Math.max(1.2, r * 0.035);
  g.stroke();
  g.strokeStyle = 'rgba(80,120,30,0.28)';
  g.lineWidth = Math.max(1, r * 0.03);
  g.beginPath();
  g.moveTo(-r * 0.28, -r * 0.5);
  g.bezierCurveTo(-r * 0.62, 0, -r * 0.45, r * 0.55, -r * 0.12, r * 0.8);
  g.stroke();
  g.beginPath();
  g.moveTo(r * 0.28, -r * 0.5);
  g.bezierCurveTo(r * 0.62, 0, r * 0.45, r * 0.55, r * 0.12, r * 0.8);
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.3)';
  g.beginPath();
  g.ellipse(-r * 0.38, -r * 0.3, r * 0.2, r * 0.32, -0.5, 0, TAU);
  g.fill();
  g.fillStyle = 'rgba(70,100,25,0.55)';
  g.beginPath();
  g.ellipse(0, -r * 0.68, r * 0.22, r * 0.08, 0, 0, TAU);
  g.fill();
  g.strokeStyle = '#6B4A2A';
  g.lineWidth = Math.max(2, r * 0.09);
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(0, -r * 0.66);
  g.quadraticCurveTo(r * 0.08, -r * 0.95, r * 0.2, -r * 1.12);
  g.stroke();
  g.save();
  g.translate(r * 0.3, -r * 1.0);
  g.rotate(-0.45);
  const lg = g.createLinearGradient(-r * 0.4, 0, r * 0.4, 0);
  lg.addColorStop(0, '#6FA83A');
  lg.addColorStop(1, '#9CCB5A');
  g.fillStyle = lg;
  g.beginPath();
  g.moveTo(-r * 0.42, 0);
  g.bezierCurveTo(-r * 0.15, -r * 0.32, r * 0.22, -r * 0.28, r * 0.5, 0);
  g.bezierCurveTo(r * 0.22, r * 0.25, -r * 0.15, r * 0.22, -r * 0.42, 0);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.35)';
  g.lineWidth = Math.max(1, r * 0.025);
  g.beginPath();
  g.moveTo(-r * 0.38, 0);
  g.lineTo(r * 0.44, 0);
  g.stroke();
  g.restore();
  g.fillStyle = 'rgba(255,255,220,0.35)';
  for (const d of [[-0.15, 0.1], [0.22, -0.05], [0.32, 0.3], [-0.3, 0.42], [0.05, 0.5]]) {
    g.beginPath();
    g.arc(d[0] * r, d[1] * r, Math.max(0.8, r * 0.03), 0, TAU);
    g.fill();
  }
  g.restore();
}

function drawPastilaHero(g: CanvasRenderingContext2D, cx: number, cy: number, s: number) {
  g.save();
  g.translate(cx, cy);
  g.scale(s, s);
  const sh = g.createRadialGradient(6, 92, 10, 6, 92, 200);
  sh.addColorStop(0, 'rgba(30,15,5,0.34)');
  sh.addColorStop(1, 'rgba(30,15,5,0)');
  g.fillStyle = sh;
  g.beginPath();
  g.ellipse(6, 92, 205, 36, 0, 0, TAU);
  g.fill();

  const xL = -160;
  const xR = 160;
  const yT = -34;
  const yB = 72;
  const dx = 46;
  const dy = -44;
  const cTop = BRAND.crustLight;
  const cMid = BRAND.crust;
  const cDark = BRAND.crustDark;
  const outline = 'rgba(90,46,18,0.74)';

  // верхняя грань
  g.beginPath();
  g.moveTo(xL, yT);
  g.lineTo(xL + dx, yT + dy);
  g.lineTo(xR + dx, yT + dy);
  g.lineTo(xR, yT);
  g.closePath();
  const tg = g.createLinearGradient(0, yT + dy, 0, yT);
  tg.addColorStop(0, cTop);
  tg.addColorStop(1, cMid);
  g.fillStyle = tg;
  g.fill();
  g.save();
  g.clip();
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 86; i++) {
    const u = rnd();
    const v = rnd();
    g.fillStyle = 'rgba(255,255,255,' + (0.32 + rnd() * 0.55).toFixed(2) + ')';
    g.beginPath();
    g.arc(xL + v * (xR - xL) + u * dx, yT + u * dy, 1.2 + rnd() * 2.3, 0, TAU);
    g.fill();
  }
  g.strokeStyle = 'rgba(255,255,255,0.22)';
  g.lineWidth = 2;
  for (let i = 0; i < 4; i++) {
    const u = 0.15 + i * 0.2;
    g.beginPath();
    g.moveTo(xL + 24 + u * dx, yT + u * dy + 2);
    g.lineTo(xR - 30 + u * dx, yT + u * dy - 8);
    g.stroke();
  }
  g.restore();

  // боковая грань
  g.beginPath();
  g.moveTo(xR, yT);
  g.lineTo(xR + dx, yT + dy);
  g.lineTo(xR + dx, yB + dy);
  g.lineTo(xR, yB);
  g.closePath();
  const sg = g.createLinearGradient(xR, 0, xR + dx, 0);
  sg.addColorStop(0, cMid);
  sg.addColorStop(1, cDark);
  g.fillStyle = sg;
  g.fill();
  const Hf = yB - yT;
  const gapH = Hf * 0.115;
  const crustH = (Hf - 2 * gapH) / 3;
  g.save();
  g.clip();
  for (const off of [crustH, crustH * 2 + gapH]) {
    g.fillStyle = 'rgba(250,232,200,0.86)';
    g.beginPath();
    g.moveTo(xR, yT + off);
    g.lineTo(xR + dx, yT + dy + off);
    g.lineTo(xR + dx, yT + dy + off + gapH);
    g.lineTo(xR, yT + off + gapH);
    g.closePath();
    g.fill();
  }
  g.restore();

  // передняя грань
  rrCtx(g, xL, yT, xR - xL, yB - yT, 12);
  const fg = g.createLinearGradient(0, yT, 0, yB);
  fg.addColorStop(0, cTop);
  fg.addColorStop(0.45, cMid);
  fg.addColorStop(1, cDark);
  g.fillStyle = fg;
  g.fill();
  g.save();
  rrCtx(g, xL, yT, xR - xL, yB - yT, 12);
  g.clip();
  for (const off of [crustH, crustH * 2 + gapH]) {
    g.fillStyle = BRAND.creamFill;
    g.fillRect(xL, yT + off, xR - xL, gapH);
    g.fillStyle = 'rgba(150,95,40,0.2)';
    g.fillRect(xL, yT + off, xR - xL, 3);
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.fillRect(xL, yT + off + gapH - 2, xR - xL, 2);
  }
  let sd2 = 19;
  const rnd2 = () => (sd2 = (sd2 * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 48; i++) {
    g.fillStyle = rnd2() < 0.5 ? 'rgba(120,60,20,0.15)' : 'rgba(255,235,190,0.22)';
    g.beginPath();
    g.arc(xL + 12 + rnd2() * (xR - xL - 24), yT + 8 + rnd2() * (yB - yT - 16), 1 + rnd2() * 1.8, 0, TAU);
    g.fill();
  }
  g.fillStyle = 'rgba(255,240,200,0.35)';
  g.fillRect(xL, yT, xR - xL, 4);
  g.restore();

  g.strokeStyle = outline;
  g.lineWidth = 3;
  g.lineJoin = 'round';
  rrCtx(g, xL, yT, xR - xL, yB - yT, 12);
  g.stroke();
  g.beginPath();
  g.moveTo(xL, yT);
  g.lineTo(xL + dx, yT + dy);
  g.lineTo(xR + dx, yT + dy);
  g.lineTo(xR + dx, yB + dy);
  g.lineTo(xR, yB);
  g.stroke();
  for (const sp of [[-70, -58, 2.6], [30, -66, 2.2], [104, -50, 2.4], [-24, -42, 1.8]]) {
    g.fillStyle = 'rgba(255,255,255,0.92)';
    g.beginPath();
    g.arc(sp[0], sp[1], sp[2], 0, TAU);
    g.fill();
  }
  g.restore();
}

function renderPostcard(g: CanvasRenderingContext2D, stats: PostcardStats, qrImg: HTMLImageElement | null) {
  const w = PC_W;
  const h = PC_H;
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#FFF9EA');
  bg.addColorStop(0.55, '#F8ECD3');
  bg.addColorStop(1, '#EAD2A6');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  drawPlaid(g, 0, 0, w, h, 34, 0.08);
  const glow = g.createRadialGradient(w * 0.33, h * 0.42, 20, w * 0.33, h * 0.42, 440);
  glow.addColorStop(0, 'rgba(255,253,244,0.6)');
  glow.addColorStop(1, 'rgba(255,253,244,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, w, h);
  drawOrnamentFrame(g, 0, 0, w, h, 12, 0.78);

  // левая часть: эмблема, титул, заработанное
  drawEmblem(g, 294, 62, 286, 72);
  textOn(g, 'ПАСТИЛЬНЫЙ МАГНАТ', 294, 136, 'bold 36px Georgia, serif', '#3E2412');
  textOn(g, 'Я испёк(ла) пастилу по рецепту 1888 года!', 294, 160, 'italic 16px Georgia, serif', '#6B4A2E');

  rrCtx(g, 44, 178, 504, 82, 14);
  const eg = g.createLinearGradient(0, 178, 0, 260);
  eg.addColorStop(0, '#2E7D50');
  eg.addColorStop(1, '#163F2B');
  g.fillStyle = eg;
  g.fill();
  g.strokeStyle = BRAND.goldLight;
  g.lineWidth = 2;
  g.stroke();
  trackedText(g, 'ЗАРАБОТАНО', 64, 204, 'bold 11px Georgia, serif', BRAND.goldLight, 1.6, 'left');
  textOn(g, Math.floor(stats.totalEarned) + ' ₽', 64, 244, 'bold 34px Georgia, serif', '#FFF6E2', 'left');
  textOn(g, 'Пастилы: ' + stats.pastilaTotal, 530, 214, 'bold 14px Georgia, serif', '#FFF6E2', 'right');
  textOn(g, 'Покупателей: ' + stats.served, 530, 238, 'bold 14px Georgia, serif', '#FFF6E2', 'right');

  // натюрморт: салфетка, антоновка и большой брусок пастилы
  drawLaceDoily(g, 250, 388, 184, 32);
  drawAntonovka(g, 480, 356, 42);
  drawAntonovka(g, 524, 390, 24);
  drawPastilaHero(g, 242, 350, 0.8);
  textOn(g, 'Антоновка · берёзовые дрова · медный противень', 294, 435, 'italic 13px Georgia, serif', '#7A5638');

  // правая часть: карточка с QR в официальный магазин
  const qx = 594;
  const qy = 38;
  const qw = 228;
  const qh = 286;
  g.save();
  g.shadowColor = 'rgba(40,20,5,0.24)';
  g.shadowBlur = 14;
  g.shadowOffsetY = 5;
  rrCtx(g, qx, qy, qw, qh, 16);
  g.fillStyle = '#FFF8E8';
  g.fill();
  g.restore();
  rrCtx(g, qx, qy, qw, qh, 16);
  g.strokeStyle = BRAND.gold;
  g.lineWidth = 2.2;
  g.stroke();
  rrCtx(g, qx + 6, qy + 6, qw - 12, qh - 12, 11);
  g.strokeStyle = 'rgba(31,91,60,0.3)';
  g.lineWidth = 1.2;
  g.stroke();
  const qrX = qx + (qw - 180) / 2;
  const qrY = qy + 20;
  if (qrImg && qrImg.naturalWidth) {
    g.save();
    g.imageSmoothingEnabled = false;
    g.drawImage(qrImg, qrX, qrY, 180, 180);
    g.restore();
  } else {
    rrCtx(g, qrX, qrY, 180, 180, 8);
    g.fillStyle = 'rgba(31,91,60,0.08)';
    g.fill();
    textOn(g, 'QR', qrX + 90, qrY + 102, 'bold 28px Georgia, serif', 'rgba(31,91,60,0.4)');
  }
  textOn(g, 'Магазин мануфактуры', qx + qw / 2, 274, 'bold 15px Georgia, serif', '#1F5B3C');
  textOn(g, 'belevpastila.com', qx + qw / 2, 297, '13px "Segoe UI", sans-serif', '#7A5638');

  const bx = qx + qw / 2;
  textOn(g, 'Хочешь так же?', bx, 354, 'bold 17px Georgia, serif', '#3E2412');
  textOn(g, 'Сыграй в «Белёвскую пастилу»:', bx, 375, '12.5px "Segoe UI", sans-serif', '#6B4A2E');
  textOn(g, 'bonnker1.github.io/games/pastila3d/', bx, 394, 'bold 11px "Segoe UI", sans-serif', '#1F5B3C');
  textOn(g, 'и загляни за настоящей пастилой', bx, 416, 'italic 12.5px Georgia, serif', '#7A5638');
}

let qrImg: HTMLImageElement | null = null;
let qrPromise: Promise<boolean> | null = null;

function loadQr(): Promise<boolean> {
  if (qrPromise) return qrPromise;
  qrPromise = new Promise<boolean>((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(false);
      return;
    }
    const img = new Image();
    img.onload = () => {
      qrImg = img;
      resolve(true);
    };
    img.onerror = () => resolve(false);
    img.src = QR_DATA_URL;
  });
  return qrPromise;
}

export async function drawPostcard(canvas: HTMLCanvasElement, stats: PostcardStats): Promise<boolean> {
  canvas.width = PC_W;
  canvas.height = PC_H;
  const g = canvas.getContext('2d');
  if (!g) return false;
  const hasQr = await loadQr();
  g.clearRect(0, 0, PC_W, PC_H);
  renderPostcard(g, stats, hasQr && qrImg && qrImg.naturalWidth ? qrImg : null);
  canvas.dataset.ready = '1';
  canvas.dataset.qr = hasQr && qrImg && qrImg.naturalWidth ? '1' : '0';
  return canvas.dataset.qr === '1';
}

export function downloadPostcard(canvas: HTMLCanvasElement, filename = 'belevskaya-pastila-magnat.png'): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const clickUrl = (url: string, revoke: boolean) => {
      try {
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        if (revoke) window.setTimeout(() => URL.revokeObjectURL(url), 5000);
        resolve(true);
      } catch {
        resolve(false);
      }
    };
    try {
      if (canvas.toBlob) {
        canvas.toBlob((blob) => {
          if (blob) clickUrl(URL.createObjectURL(blob), true);
          else clickUrl(canvas.toDataURL('image/png'), false);
        }, 'image/png');
      } else {
        clickUrl(canvas.toDataURL('image/png'), false);
      }
    } catch {
      resolve(false);
    }
  });
}

export async function shareResult(stats: PostcardStats): Promise<string | null> {
  const money = Math.floor(stats.money);
  const text =
    'Я заработал(а) ' + money + ' ₽ и стал(а) ПАСТИЛЬНЫМ МАГНАТОМ в игре «Белёвская пастила 3D»! ' +
    'Испеки свою пастилу по рецепту 1888 года:';
  try {
    if (navigator.share) {
      await navigator.share({ title: 'Белёвская пастила — Пастильный магнат', text, url: GAME_URL });
      return 'Спасибо, что делишься игрой!';
    }
  } catch (e) {
    if (e && (e as { name?: string }).name === 'AbortError') return null;
  }
  const full = text + ' ' + GAME_URL;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(full);
      return 'Ссылка на игру скопирована!';
    }
  } catch {
    /* переходим к запасному способу */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = full;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const legacyCopy = (document as unknown as { execCommand?: (cmd: string) => boolean }).execCommand;
    const ok = typeof legacyCopy === 'function' ? legacyCopy.call(document, 'copy') : false;
    document.body.removeChild(ta);
    return ok ? 'Ссылка на игру скопирована!' : 'Ссылка на игру: ' + GAME_URL;
  } catch {
    return 'Ссылка на игру: ' + GAME_URL;
  }
}
