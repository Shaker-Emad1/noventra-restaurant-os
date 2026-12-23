// Screenshot driver: Chrome DevTools Protocol over the built-in WebSocket.
// usage: node shots.mjs <baseUrl> <cookieValue> <outDir> <route1,route2,...> [width] [height]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [base, cookie, outDir, routesArg, wArg, hArg] = process.argv.slice(2);
const width = Number(wArg || 1440), height = Number(hArg || 900);
const routes = (routesArg || 'pos').split(',');
fs.mkdirSync(outDir, { recursive: true });

const chrome = spawn('google-chrome', [
  '--headless=new', '--remote-debugging-port=9333', '--no-sandbox', '--disable-gpu',
  '--hide-scrollbars', '--force-device-scale-factor=1', '--disable-dev-shm-usage',
  '--no-first-run', '--host-resolver-rules=MAP noventra-restaurant-os.runasp.net 188.40.211.7', '--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable', '--user-data-dir=/tmp/chrome-profile-' + Date.now(), 'about:blank'
], { stdio: 'ignore' });

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function targets() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch('http://127.0.0.1:9333/json/list');
      const list = await r.json();
      const page = list.find(t => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page;
    } catch { }
    await sleep(300);
  }
  throw new Error('chrome did not start');
}

const page = await targets();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

let id = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
};
function send(method, params = {}) {
  const mid = ++id;
  ws.send(JSON.stringify({ id: mid, method, params }));
  return new Promise((res) => pending.set(mid, res));
}

await send('Page.enable');
await send('Network.enable');
await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
await send('Network.setCookie', { name: 'noventra_auth', value: cookie, domain: process.env.COOKIE_DOMAIN || '127.0.0.1', path: '/', httpOnly: true });

for (const route of routes) {
  const url = `${base}/#${route}`;
  await send('Page.navigate', { url });
  await sleep(2200);
  if (process.env.SNIPPET) {
    await send('Runtime.evaluate', { expression: process.env.SNIPPET, awaitPromise: true });
    await sleep(1500);
  }
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  if (!shot.result?.data) { console.log('FAIL', route, JSON.stringify(shot).slice(0, 200)); continue; }
  const file = path.join(outDir, `${route}-${width}.png`);
  fs.writeFileSync(file, Buffer.from(shot.result.data, 'base64'));
  console.log('saved', file, fs.statSync(file).size);
}
ws.close();
chrome.kill('SIGKILL');
process.exit(0);
