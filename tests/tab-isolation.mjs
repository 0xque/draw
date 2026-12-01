import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core');
const root = resolve('public');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = createServer(async (req, res) => {
  try {
    let file = resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
    if ((await stat(file)).isDirectory()) file = resolve(file, 'index.html');
    res.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream');
    res.end(await readFile(file));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', error => { errors.push(error.message); console.log('page error', error.message); });
const sockets = new Map();
const saved = new Map();
await page.routeWebSocket(/wss:\/\/sync\.querencia\.art\/room\//, ws => {
  const room = new URL(ws.url()).pathname.split('/').at(-1);
  sockets.set(room, ws);
  ws.send(JSON.stringify({ type: 'snapshot', elements: saved.get(room) || [], files: {}, members: [], stickers: [], comments: [] }));
  ws.onMessage(raw => {
    const msg = JSON.parse(raw);
    if (msg.type === 'patch') {
      const map = new Map((saved.get(room) || []).map(e => [e.id, e]));
      for (const e of msg.elements) map.set(e.id, e);
      saved.set(room, [...map.values()]);
    }
  });
});
const storage = () => page.evaluate(() => JSON.parse(localStorage.getItem('excalidraw-tabs-data')));
const scene = async id => (await storage()).tabs.find(t => t.id === id).elements.filter(e => !e.isDeleted);
const active = async () => (await storage()).currentTabId;
const until = async (fn, label) => {
  for (let i = 0; i < 100; i++) { if (await fn()) return; await page.waitForTimeout(50); }
  throw new Error('Timed out: ' + label);
};
const select = async id => { if (await active() !== id) await page.locator('[data-tab-id="'+id+'"] [data-testid=tab-title]').click(); await until(async () => await active() === id, 'active tab '+id); await page.waitForTimeout(350); };
const draw = async (key, x, y) => {
  await page.mouse.click(key==='2'?520:600,79);
  await page.waitForTimeout(80);
  await page.mouse.move(x,y); await page.mouse.down(); await page.mouse.move(x+110,y+75,{steps:15}); await page.mouse.up();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
};
try {
  await page.goto(url);
  await page.locator('canvas').first().waitFor();
  await page.waitForTimeout(700);
  const a = await active();
  await draw('2', 420, 300);
  await until(async () => (await scene(a)).length === 1, 'first board saves rectangle');
  const aId = (await scene(a))[0].id;
  await page.getByTestId('new-tab-button').click();
  await page.waitForTimeout(600);
  const b = await active();
  assert.notEqual(a,b);
  assert.equal((await scene(b)).length,0);
  await draw('4', 560, 350);
  await until(async () => (await scene(b)).length === 1,'second board saves ellipse');
  const bId = (await scene(b))[0].id;
  assert.notEqual(aId,bId);
  for (let i=0;i<4;i++) { await select(a); await select(b); }
  assert.deepEqual((await scene(a)).map(e=>e.id),[aId]);
  assert.deepEqual((await scene(b)).map(e=>e.id),[bId]);
  await page.reload(); await page.waitForTimeout(800);
  assert.deepEqual((await scene(a)).map(e=>e.id),[aId]);
  assert.deepEqual((await scene(b)).map(e=>e.id),[bId]);
  console.log('PASS independent scenes, tab switching, reload');
  await page.getByRole('button',{name:'Share live'}).click();
  await until(async()=>page.getByRole('button',{name:/Live/}).count(),'room status');
  await until(async()=>[...saved.values()].some(es=>es.some(e=>e.id===bId)), 'existing board published');
  const firstRoom = new URL(page.url()).hash.slice(6);
  assert.match(firstRoom,/^[a-f0-9]{32}$/);
  await select(a);
  assert.equal(new URL(page.url()).hash,'#local');
  assert.equal(await page.getByRole('button',{name:'Share live'}).count(),1);
  assert.deepEqual((await scene(a)).map(e=>e.id),[aId]);
  await page.getByRole('button',{name:'Share live'}).click();
  await until(async()=>[...saved.values()].some(es=>es.some(e=>e.id===aId)), 'second room receives own board');
  const secondRoom = new URL(page.url()).hash.slice(6);
  assert.notEqual(firstRoom,secondRoom);
  assert.deepEqual(saved.get(firstRoom).map(e=>e.id),[bId]);
  assert.deepEqual(saved.get(secondRoom).map(e=>e.id),[aId]);
  await select(b);
  assert.equal(new URL(page.url()).hash,'#room='+firstRoom);
  await page.reload(); await page.waitForTimeout(800);
  assert.equal(await active(),b);
  assert.deepEqual((await scene(b)).map(e=>e.id),[bId]);
  assert.deepEqual((await scene(a)).map(e=>e.id),[aId]);
  console.log('PASS each tab has separate room and invite link; room reload retains board');
  await page.getByTestId('new-tab-button').click(); await page.waitForTimeout(600);
  const c = await active(); assert.equal((await scene(c)).length,0);
  assert.equal(new URL(page.url()).hash,'#local');
  assert.equal(await page.getByRole('button',{name:'Share live'}).count(),1);
  assert.equal(await page.getByRole('button',{name:'＋ Comment'}).count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS new private tab has no shared-room overlays; no browser errors');
} catch (error) {
  console.log('storage', JSON.stringify(await storage()));
  await page.screenshot({ path: '/tmp/draw-sync-test-failure.png' });
  throw error;
} finally {
  await browser.close();
  await new Promise(r=>server.close(r));
}

