// Проверка управления: node tools/check.mjs [адрес]
import { createRequire } from 'node:module'; const { chromium } = createRequire(process.env.PW + '/')('playwright-core');
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=gl', '--ignore-gpu-blocklist'] }); const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(process.argv[2] || 'http://127.0.0.1:8214/'); await p.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 }); await p.waitForTimeout(3000);
const ok = (n, v) => console.log(v ? 'ок  ' : 'НЕТ ', n), S = (f) => p.evaluate(f); const t0 = await S(() => diorama.S.t), s0 = await S(() => diorama.train.s); await p.waitForTimeout(1500);
ok('время идёт', (await S(() => diorama.S.t)) > t0); ok('поезд едет', (await S(() => diorama.train.s)) > s0);
await p.click('#play'); const t1 = await S(() => diorama.S.t); await p.waitForTimeout(500); ok('время остановлено', (await S(() => diorama.S.t)) === t1);
const bx = await p.locator('#time').boundingBox(); await p.mouse.click(bx.x + bx.width * 0.75, bx.y + 20); await p.waitForTimeout(300); ok('шкала двигает время к 18:00', Math.abs((await S(() => diorama.S.t)) - 18) < 0.4);
const y0 = await S(() => diorama.G.yaw); await p.mouse.move(640, 300); await p.mouse.down(); await p.mouse.move(740, 320, { steps: 5 }); await p.mouse.up(); ok('макет крутится', Math.abs((await S(() => diorama.G.yaw)) - y0) > 0.3);
await p.click('[data-v=tree]'); await p.waitForTimeout(3500); await p.mouse.move(640, 330); await p.waitForTimeout(200); const tip = await p.textContent('#tip'); await p.mouse.click(640, 330); ok('клик по ёлке («' + tip + '»)', await S(() => diorama.S.flip[5] === true));
await p.click('[data-w="2"]'); ok('метель', await S(() => diorama.S.weather === 2)); await p.click('#sound'); ok('звук', (await p.textContent('#sound')) === 'Звук включён'); await p.waitForTimeout(1500);
await p.click('[data-v=ride]'); await p.waitForTimeout(1000); await p.keyboard.press('Escape'); ok('Escape возвращает общий вид', await S(() => diorama.S.view === 'all'));
const f = await S(async () => { let n = 0; const t = performance.now(); await new Promise((r) => { const q = () => { n++; performance.now() - t < 3000 ? requestAnimationFrame(q) : r(); }; q(); }); return [Math.round(n / 3), diorama.info().lv]; }); console.log('кадров в секунду', f[0], 'чёткость', f[1]); console.log('ошибки:', errs.length ? errs : 'нет'); await b.close();
