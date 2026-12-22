import esbuild from 'esbuild'; import fs from 'node:fs'; import { fileURLToPath } from 'node:url';
const u = (p) => new URL(p, import.meta.url), F = '../node_modules/@fontsource/';
const js = (await esbuild.build({ entryPoints: [fileURLToPath(u('../src/main.js'))], bundle: true, minify: true, format: 'esm', write: false, loader: { '.json': 'json' }, target: 'es2022' })).outputFiles[0].text.replaceAll('</script', '<\\/script');
const face = (fam, w, pkg, sub, range) => `@font-face{font-family:"${fam}";font-weight:${w};font-display:swap;src:url(data:font/woff2;base64,${fs.readFileSync(u(`${F}${pkg}/files/${pkg}-${sub}-${w}-normal.woff2`)).toString('base64')}) format("woff2");unicode-range:${range}}`;
const CY = 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116', LA = 'U+0000-00FF,U+2000-206F';
const fonts = [['Commissioner', 400, 'commissioner'], ['Commissioner', 500, 'commissioner'], ['Noto Serif Display', 300, 'noto-serif-display'], ['Noto Serif Display', 400, 'noto-serif-display']].flatMap(([f, w, p]) => [face(f, w, p, 'cyrillic', CY), face(f, w, p, 'latin', LA)]).join('\n');
let h = fs.readFileSync(u('../src/index.html'), 'utf8');
h = h.replace('/*FONTS*/', () => fonts).replace('/*BIN*/', () => fs.readFileSync(u('../data/world.bin')).toString('base64')).replace('/*JS*/', () => js);
fs.mkdirSync(u('../dist/'), { recursive: true }); fs.writeFileSync(u('../dist/index.html'), h); console.log('dist/index.html', (h.length / 1e6).toFixed(1), 'МБ, js', (js.length / 1e3).toFixed(0), 'КБ');
