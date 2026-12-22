// Снимки для проверки: node tools/shots.mjs имя:вид:час:погода[:секунды] ...
import { createRequire } from 'node:module'; import { execSync } from 'node:child_process';
const { chromium } = createRequire(process.env.PW + '/')('playwright-core');
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=gl', '--ignore-gpu-blocklist', '--enable-gpu'] });
const [w, h] = (process.env.SIZE || '1200x667').split('x').map(Number); const p = await b.newPage({ viewport: { width: w, height: h } });
p.on('pageerror', (e) => console.log('ОШИБКА', e.message)); p.on('console', (m) => m.type() === 'error' && !/404/.test(m.text()) && console.log('консоль', m.text()));
await p.goto('http://127.0.0.1:8214/#still'); await p.waitForFunction(() => document.body.classList.contains('ready')); await p.waitForTimeout(400);
for (const a of process.argv.slice(2)) { const [n, v, t, we, s = 7] = a.split(':');
  await p.evaluate(([v, t, we, s]) => { const d = window.diorama; d.S.run = false; d.S.t = +t; d.S.weather = +we; if (v[0] === '@') { const [y, pi, di, x, yy, z] = v.slice(1).split(',').map(Number); d.go('all'); Object.assign(d.G, { yaw: y, pitch: pi, dist: di }); d.G.tg.set(x || 0, yy || 0, z || 0); } else d.go(v); for (let i = 0; i < s * 20; i++) d.step(0.05); d.draw(); }, [v, t, we, s]);
  await p.waitForTimeout(1200); await p.evaluate(() => { window.diorama.step(0.001); window.diorama.draw(); }); await p.screenshot({ path: `${process.env.OUT}/${n}.jpg`, quality: 86, type: 'jpeg' }); }
await b.close();
