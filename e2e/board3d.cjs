// One-device game on the 3D board: roll, tap a highlighted square, watch the standee hop.
const { chromium } = require('playwright');
const out = process.argv[2] || '.';
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => m.type() === 'warning' && errs.push('warn: ' + m.text()));
  await p.goto('http://localhost:4173/');
  await p.click('text=لعبة على جهاز واحد');
  for (const s of ['قرمز', 'كهرمان', 'لؤلؤ']) await p.click(`.card:has-text("${s}")`);
  await p.click('.actions button.primary');
  await p.click('.modal button.primary'); // curtain
  await p.waitForSelector('canvas.board3d', { timeout: 15000 });
  await p.waitForTimeout(1500);
  await p.screenshot({ path: out + '/3d-start.png' });
  await p.click('button:has-text("ارمِ النرد")');
  await p.waitForFunction(() => document.querySelector('canvas.board3d').view.highlights.length > 0);
  await p.waitForTimeout(500);
  await p.screenshot({ path: out + '/3d-highlights.png' });
  // Tap the farthest highlighted square.
  const spot = await p.evaluate(() => {
    const c = document.querySelector('canvas.board3d'); const v = c.view;
    const hs = v.highlights.filter((h) => !('room' in h));
    const h = hs[hs.length - 1];
    const V = v.ring.position.constructor;
    const s = new V(h.x + 0.5 - 12, 0, h.y + 0.5 - 12).project(v.camera);
    const r = c.getBoundingClientRect();
    return { x: r.left + (s.x + 1) / 2 * r.width, y: r.top + (1 - s.y) / 2 * r.height, h };
  });
  console.log('tap', spot.h);
  await p.mouse.click(spot.x, spot.y);
  await p.waitForTimeout(250);
  await p.screenshot({ path: out + '/3d-hop.png' });
  await p.waitForTimeout(2000);
  const moved = await p.evaluate((h) => { const v = document.querySelector('canvas.board3d').view; const s = v.getState(); const t = s.tokens[s.players[s.turn].suspect]; return JSON.stringify(t) === JSON.stringify(h); }, spot.h);
  console.log('token moved to tapped square:', moved);
  await p.screenshot({ path: out + '/3d-after.png' });
  await p.click('.board-toggle');
  await p.waitForTimeout(300);
  console.log('toggle to 2D:', await p.evaluate(() => !document.querySelector('canvas.board3d') && !!document.querySelector('canvas.board')));
  console.log('errors', errs);
  await b.close();
})();
