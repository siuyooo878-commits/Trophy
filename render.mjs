// Headless frame renderer for Trophy_Active_Protection_Full_Film.html  (resumable, shardable)
// usage: node render.mjs [--w 1080] [--h 1920] [--fps 30] [--mb 6] [--test 10] [--shard 0/1] [--html file.html]
import puppeteer from 'puppeteer';
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

const A = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, r) => (v.startsWith('--') ? [...a, [v.slice(2), r[i + 1] && !r[i + 1].startsWith('--') ? r[i + 1] : true]] : a), []));
const W = +(A.w || 1080), H = +(A.h || 1920), FPS = +(A.fps || 30), MB = +(A.mb || 6), HTML = A.html || 'Trophy_Active_Protection_Full_Film.html';
const [sk, sn] = (A.shard || '0/1').split('/').map(Number);
const dir = `frames_${W}x${H}_${FPS}fps`; fs.mkdirSync(dir, { recursive: true });

const browser = await puppeteer.launch({
  headless: 'new', protocolTimeout: 0,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
});
const page = await browser.newPage();
page.on('pageerror', e => console.error('PAGE ERROR', e.message));
await page.setViewport({ width: 540, height: 960 });
await page.goto(pathToFileURL(path.resolve(HTML)).href + `?w=540&h=960`, { waitUntil: 'load', timeout: 0 });
console.log('waiting for scene init (SwiftShader can take a minute)…');
await page.waitForFunction(() => { try { return !!AUD.sfx && !!S && !!S.inst; } catch (e) { return false; } }, { timeout: 0, polling: 1000 });

const info = await page.evaluate((w, h) => { setRes(w, h); window.__cv = document.createElement('canvas'); __cv.width = w; __cv.height = h; window.__x = __cv.getContext('2d'); return { END, gl: gl.getParameter(gl.RENDERER) }; }, W, H);
console.log('renderer:', info.gl, '| duration:', info.END);
const N = Math.ceil(info.END * FPS), limit = A.test ? Math.min(N, +A.test) : N;

// audio (narration + SFX mix, same graph as the in-page exporter), once
const wavPath = 'audio.wav';
if (!fs.existsSync(wavPath) && sk === 0) {
  const b64 = await page.evaluate(async () => {
    const oc = new OfflineAudioContext(2, Math.ceil(END * SR), SR); wireMix(oc, oc.destination, 0, END, AUD.vn, AUD.ve); const o = await oc.startRendering();
    const L = o.getChannelData(0), R = o.getChannelData(1), s = new Int16Array(L.length * 2);
    for (let i = 0; i < L.length; i++) { s[2 * i] = Math.max(-1, Math.min(1, L[i])) * 32767; s[2 * i + 1] = Math.max(-1, Math.min(1, R[i])) * 32767; }
    let bin = ''; const u8 = new Uint8Array(s.buffer); for (let i = 0; i < u8.length; i += 32768) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 32768)); return btoa(bin);
  });
  const pcm = Buffer.from(b64, 'base64'), hd = Buffer.alloc(44);
  hd.write('RIFF', 0); hd.writeUInt32LE(36 + pcm.length, 4); hd.write('WAVEfmt ', 8); hd.writeUInt32LE(16, 16); hd.writeUInt16LE(1, 20); hd.writeUInt16LE(2, 22); hd.writeUInt32LE(48000, 24); hd.writeUInt32LE(48000 * 4, 28); hd.writeUInt16LE(4, 32); hd.writeUInt16LE(16, 34); hd.write('data', 36); hd.writeUInt32LE(pcm.length, 40);
  fs.writeFileSync(wavPath, Buffer.concat([hd, pcm])); console.log('wrote audio.wav');
}

const t0 = Date.now(); let done = 0;
for (let n = sk; n < limit; n += sn) {
  const f = path.join(dir, String(n).padStart(5, '0') + '.png'); if (fs.existsSync(f)) continue;   // resume
  const url = await page.evaluate((n, FPS, MB) => { renderFilm(Math.min(END, n / FPS), MB, 0.5 / FPS); __x.clearRect(0, 0, __cv.width, __cv.height); __x.drawImage(canvas, 0, 0); __x.drawImage(hudC, 0, 0); return __cv.toDataURL('image/png'); }, n, FPS, MB);
  fs.writeFileSync(f, Buffer.from(url.split(',')[1], 'base64')); done++;
  if (done % 5 === 0 || n + sn >= limit) { const el = (Date.now() - t0) / 1000, per = el / done; console.log(`frame ${n}/${N}  ${per.toFixed(1)} s/frame  ETA ${(per * (limit - n) / sn / 3600).toFixed(2)} h`); }
}
await browser.close();
console.log(A.test ? 'test done' : 'frames done. next: ffmpeg step (see README)');
